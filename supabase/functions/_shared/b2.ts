import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListPartsCommand,
  S3Client,
  UploadPartCommand,
} from "npm:@aws-sdk/client-s3@3.1185.0";
import { getSignedUrl } from "npm:@aws-sdk/s3-request-presigner@3.1185.0";
import { isOwnedB2ObjectKey, b2DistributionType, validateB2DistributionObject } from "./b2-object-validation.mjs";

export type B2Configuration = {
  region: string;
  bucket: string;
  endpoint: string;
  accessKeyId: string;
  secretAccessKey: string;
  maxFileBytes: number;
  maxSubmissionBytes: number;
  partBytes: number;
  sessionHours: number;
};

const MAX_B2_OBJECT_BYTES = 5 * 1024 ** 4 - 5 * 1024 ** 3;
const DEFAULT_MAX_FILE_BYTES = 5 * 1024 ** 3;
const DEFAULT_MAX_SUBMISSION_BYTES = 20 * 1024 ** 3;
const DEFAULT_PART_BYTES = 64 * 1024 ** 2;
const MIN_B2_PART_BYTES = 5 * 1024 ** 2;

function positiveInteger(value: string | undefined, fallback: number, max: number) {
  if (!value) return fallback;
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed <= 0 || parsed > max) throw new Error("A B2 upload limit is configured with an invalid value.");
  return parsed;
}

export function getB2Configuration(): B2Configuration {
  const region = Deno.env.get("B2_REGION")?.trim() ?? "";
  const bucket = Deno.env.get("B2_BUCKET_NAME")?.trim() ?? "";
  const endpoint = Deno.env.get("B2_ENDPOINT")?.trim().replace(/\/$/, "") ?? "";
  const accessKeyId = Deno.env.get("B2_APPLICATION_KEY_ID")?.trim() ?? "";
  const secretAccessKey = Deno.env.get("B2_APPLICATION_KEY")?.trim() ?? "";
  if (!region || !bucket || !endpoint || !accessKeyId || !secretAccessKey) throw new Error("B2 is not configured on the server.");
  if (!/^[a-z]{2}-[a-z]+-\d{3}$/.test(region) || !/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/i.test(bucket)) {
    throw new Error("The B2 region or bucket name is invalid.");
  }
  const endpointUrl = new URL(endpoint);
  if (endpointUrl.protocol !== "https:" || endpointUrl.hostname !== `s3.${region}.backblazeb2.com`
    || endpointUrl.pathname !== "/" || endpointUrl.search || endpointUrl.hash) {
    throw new Error("B2_ENDPOINT must be the HTTPS S3 endpoint for B2_REGION.");
  }
  const maxFileBytes = positiveInteger(Deno.env.get("B2_MAX_FILE_SIZE_BYTES"), DEFAULT_MAX_FILE_BYTES, MAX_B2_OBJECT_BYTES);
  const maxSubmissionBytes = positiveInteger(Deno.env.get("B2_MAX_SUBMISSION_SIZE_BYTES"), DEFAULT_MAX_SUBMISSION_BYTES, MAX_B2_OBJECT_BYTES);
  const partBytes = positiveInteger(Deno.env.get("B2_MULTIPART_PART_SIZE_BYTES"), DEFAULT_PART_BYTES, 5 * 1024 ** 3);
  if (partBytes < MIN_B2_PART_BYTES) throw new Error("Multipart part size must be at least 5 MiB.");
  return { region, bucket, endpoint, accessKeyId, secretAccessKey, maxFileBytes, maxSubmissionBytes, partBytes, sessionHours: 48 };
}

export function createB2Client(config: B2Configuration) {
  return new S3Client({
    endpoint: config.endpoint,
    region: config.region,
    forcePathStyle: true,
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
    credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey },
  });
}

export async function createB2MultipartUpload(client: S3Client, config: B2Configuration, input: {
  objectKey: string; filename: string; size: number; ownerId: string; submissionId: string; sessionId: string;
  fileKind?: "distribution" | "patch";
}) {
  const fileKind = input.fileKind ?? "distribution";
  const type = fileKind === "patch"
    ? (input.filename.toLowerCase().endsWith(".pwr") || input.filename.toLowerCase().endsWith(".sig")
      ? { contentType: "application/octet-stream" }
      : null)
    : b2DistributionType(input.filename);
  if (!type) throw new Error("Butler patch uploads must use .pwr or .sig files.");
  if (!Number.isSafeInteger(input.size) || input.size <= 0 || input.size > config.maxFileBytes) {
    throw new Error(`Files must be between 1 byte and ${formatBytes(config.maxFileBytes)}.`);
  }
  const response = await client.send(new CreateMultipartUploadCommand({
    Bucket: config.bucket,
    Key: input.objectKey,
    ContentType: type.contentType,
    CacheControl: "private, no-store",
    Metadata: {
      "publisher-id": input.ownerId,
      "submission-id": input.submissionId,
      "upload-session-id": input.sessionId,
      "file-kind": fileKind,
    },
  }));
  if (!response.UploadId) throw new Error("B2 did not return a multipart upload identifier.");
  return response.UploadId;
}

export async function signB2Parts(client: S3Client, config: B2Configuration, objectKey: string, uploadId: string, partNumbers: number[]) {
  return Promise.all(partNumbers.map(async (partNumber) => ({
    partNumber,
    url: await getSignedUrl(client, new UploadPartCommand({
      Bucket: config.bucket, Key: objectKey, UploadId: uploadId, PartNumber: partNumber,
    }), { expiresIn: 900 }),
  })));
}

export async function listAllB2Parts(client: S3Client, config: B2Configuration, objectKey: string, uploadId: string) {
  const parts: Array<{ PartNumber: number; ETag: string; Size: number }> = [];
  let marker: string | undefined;
  do {
    const page = await client.send(new ListPartsCommand({
      Bucket: config.bucket, Key: objectKey, UploadId: uploadId, PartNumberMarker: marker, MaxParts: 1000,
    }));
    for (const part of page.Parts ?? []) {
      if (typeof part.PartNumber === "number" && part.ETag && typeof part.Size === "number") {
        parts.push({ PartNumber: part.PartNumber, ETag: part.ETag, Size: part.Size });
      }
    }
    marker = page.IsTruncated ? page.NextPartNumberMarker : undefined;
  } while (marker !== undefined);
  return parts.sort((a, b) => a.PartNumber - b.PartNumber);
}

export async function completeB2MultipartUpload(client: S3Client, config: B2Configuration, objectKey: string, uploadId: string, parts: Array<{ PartNumber: number; ETag: string }>) {
  return await client.send(new CompleteMultipartUploadCommand({
    Bucket: config.bucket,
    Key: objectKey,
    UploadId: uploadId,
    MultipartUpload: { Parts: parts },
  }));
}

export async function abortB2MultipartUpload(client: S3Client, config: B2Configuration, objectKey: string, uploadId: string) {
  try {
    await client.send(new AbortMultipartUploadCommand({ Bucket: config.bucket, Key: objectKey, UploadId: uploadId }));
  } catch (error) {
    if (!isMissingUpload(error)) throw error;
  }
}

export async function deleteB2Object(client: S3Client, config: B2Configuration, objectKey: string) {
  await client.send(new DeleteObjectCommand({ Bucket: config.bucket, Key: objectKey }));
}

export async function headB2Object(client: S3Client, config: B2Configuration, objectKey: string) {
  return await client.send(new HeadObjectCommand({ Bucket: config.bucket, Key: objectKey }));
}

export async function validateB2Object(client: S3Client, config: B2Configuration, input: {
  key: string; ownerId: string; submissionId: string; sessionId?: string; filename: string;
  expectedSize: number; expectedEtag?: string | null; fileKind?: "distribution" | "patch";
}) {
  if (!isOwnedB2ObjectKey(input.key, input.ownerId, input.submissionId)) throw new Error("The B2 object key does not belong to this publisher and submission.");
  const head = await headB2Object(client, config, input.key);
  if (head.Metadata?.["publisher-id"] !== input.ownerId
    || head.Metadata?.["submission-id"] !== input.submissionId
    || (input.sessionId && head.Metadata?.["upload-session-id"] !== input.sessionId)
    || (input.fileKind === "patch" && head.Metadata?.["file-kind"] !== "patch")) {
    throw new Error("The uploaded object metadata does not match its authorized upload session.");
  }
  const byteSize = Number(head.ContentLength ?? 0);
  if (input.fileKind === "patch") {
    if (!input.filename.toLowerCase().endsWith(".pwr") && !input.filename.toLowerCase().endsWith(".sig")) {
      throw new Error("Butler patch files must use .pwr or .sig extensions.");
    }
    if (!byteSize || byteSize !== input.expectedSize || !head.ETag || (input.expectedEtag && input.expectedEtag !== head.ETag)
      || head.ContentType !== "application/octet-stream") {
      throw new Error("The uploaded Butler artifact does not match its verified upload metadata.");
    }
    return { byteSize, contentType: "application/octet-stream", etag: head.ETag };
  }
  const firstBytes = await readObjectRange(client, config, input.key, 0, Math.min(byteSize - 1, 1024 * 1024 - 1));
  const lastBytes = input.filename.toLowerCase().endsWith(".msix")
    ? await readObjectRange(client, config, input.key, Math.max(0, byteSize - 1024 * 1024), byteSize - 1)
    : new Uint8Array();
  const validated = validateB2DistributionObject({
    fileName: input.filename, expectedSize: input.expectedSize, actualSize: byteSize,
    contentType: head.ContentType ?? "", etag: head.ETag ?? "", expectedEtag: input.expectedEtag,
    firstBytes, lastBytes,
  });
  return { byteSize, contentType: validated.contentType, etag: validated.etag };
}

export async function signB2Download(client: S3Client, config: B2Configuration, objectKey: string, filename: string, expiresIn = 60) {
  return await getSignedUrl(client, new GetObjectCommand({
    Bucket: config.bucket,
    Key: objectKey,
    ResponseContentDisposition: `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`,
    ResponseCacheControl: "private, no-store",
  }), { expiresIn });
}

export function isMissingUpload(error: unknown) {
  const code = error && typeof error === "object" && "$metadata" in error ? String((error as { name?: unknown }).name ?? "") : "";
  return code === "NoSuchUpload" || code === "NotFound" || code === "NoSuchKey";
}

export function formatBytes(bytes: number) {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(bytes % 1024 ** 3 === 0 ? 0 : 1)} GiB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(0)} MiB`;
  return `${Math.floor(bytes / 1024)} KiB`;
}

async function readObjectRange(client: S3Client, config: B2Configuration, key: string, start: number, end: number) {
  if (end < start) throw new Error("The uploaded file is empty.");
  const result = await client.send(new GetObjectCommand({ Bucket: config.bucket, Key: key, Range: `bytes=${start}-${end}` }));
  if (!result.Body) throw new Error("B2 did not return the file signature bytes for validation.");
  return await result.Body.transformToByteArray();
}
