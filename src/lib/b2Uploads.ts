import { supabase } from "./supabase";

const DEFAULT_MAX_FILE_BYTES = 5 * 1024 ** 3;
const DEFAULT_MAX_SUBMISSION_BYTES = 20 * 1024 ** 3;

function publicLimit(name: "VITE_B2_MAX_FILE_SIZE_BYTES" | "VITE_B2_MAX_SUBMISSION_SIZE_BYTES", fallback: number) {
  const parsed = Number(import.meta.env[name]);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback;
}

export const MAX_B2_FILE_BYTES = publicLimit("VITE_B2_MAX_FILE_SIZE_BYTES", DEFAULT_MAX_FILE_BYTES);
export const MAX_B2_SUBMISSION_BYTES = publicLimit("VITE_B2_MAX_SUBMISSION_SIZE_BYTES", DEFAULT_MAX_SUBMISSION_BYTES);

export type B2UploadSession = {
  id: string;
  original_filename: string;
  expected_size: number;
  part_size: number;
  last_modified_ms: number;
  expires_at: string;
  completed_at?: string | null;
  supported_systems: string[];
  file_kind?: "distribution" | "patch";
};

export type B2UploadStatus = {
  b2Configured: boolean;
  maxFileBytes: number;
  maxSubmissionBytes: number;
};

export class B2UploadError extends Error {
  code?: string;
  constructor(message: string, code?: string) {
    super(message);
    this.name = "B2UploadError";
    this.code = code;
  }
}

type CreateReply = {
  sessionId: string;
  partSize: number;
  totalParts: number;
  uploadedParts: number[];
  resumed: boolean;
  completedObject?: boolean;
  alreadyUploaded?: boolean;
  file?: { id: string };
  supportedSystems?: string[];
};

async function b2Request<T>(payload: Record<string, unknown>): Promise<T> {
  if (!supabase) throw new B2UploadError("Supabase is not configured.");
  const { data, error } = await supabase.functions.invoke("b2-submission-upload", { body: payload });
  if (error) {
    if (error.context instanceof Response) {
      try {
        const body = await error.context.clone().json() as { error?: unknown; code?: unknown };
        const unavailableRoute = error.context.status === 404
          && (body.code === "NOT_FOUND" || typeof body.error !== "string");
        throw new B2UploadError(
          typeof body.error === "string" ? body.error : error.message,
          unavailableRoute ? "B2_FUNCTION_UNAVAILABLE" : typeof body.code === "string" ? body.code : undefined,
        );
      } catch (cause) {
        if (cause instanceof B2UploadError) throw cause;
        if (error.context.status === 404) {
          throw new B2UploadError("The B2 upload function has not been deployed yet.", "B2_FUNCTION_UNAVAILABLE");
        }
      }
    }
    throw new B2UploadError(error.message);
  }
  return data as T;
}

export async function listB2Uploads(submissionId: string) {
  return await b2Request<{ uploads: B2UploadSession[] }>({ action: "list", submissionId });
}

export async function getB2UploadStatus() {
  return await b2Request<B2UploadStatus>({ action: "status" });
}

export async function abortB2Upload(sessionId: string) {
  await b2Request({ action: "abort", sessionId });
}

export async function deleteB2File(fileId: string) {
  await b2Request({ action: "delete-file", fileId });
}

export async function resumeOrStartB2Upload(input: {
  file: File;
  submissionId: string;
  fileKind?: "distribution" | "patch";
  supportedSystems: string[];
  onSession: (session: { id: string; partSize: number; uploadedParts: number[]; supportedSystems: string[] }) => void;
  onProgress: (percent: number) => void;
}) {
  const created = await b2Request<CreateReply>({
    action: "create",
    submissionId: input.submissionId,
    filename: input.file.name,
    size: input.file.size,
    lastModifiedMs: input.file.lastModified,
    fileKind: input.fileKind ?? "distribution",
    supportedSystems: input.supportedSystems,
  });
  if (created.alreadyUploaded && created.file?.id) {
    input.onProgress(100);
    return { sessionId: "", fileId: created.file.id };
  }
  if (!created.sessionId) throw new B2UploadError("The upload session could not be resumed.");
  const supportedSystems = created.supportedSystems?.length ? created.supportedSystems : input.supportedSystems;
  input.onSession({ id: created.sessionId, partSize: created.partSize, uploadedParts: created.uploadedParts, supportedSystems });

  const totalParts = created.totalParts;
  const completed = new Set(created.completedObject
    ? Array.from({ length: totalParts }, (_, index) => index + 1)
    : created.uploadedParts);
  const partBytes = new Map<number, number>();
  for (const partNumber of completed) {
    const bytes = partNumber === totalParts
      ? input.file.size - created.partSize * (totalParts - 1)
      : created.partSize;
    partBytes.set(partNumber, bytes);
  }
  const reportProgress = () => {
    const sent = [...partBytes.values()].reduce((sum, value) => sum + value, 0);
    input.onProgress(Math.min(100, Math.floor(sent / input.file.size * 100)));
  };
  reportProgress();

  const pending = Array.from({ length: totalParts }, (_, index) => index + 1).filter((part) => !completed.has(part));
  let next = 0;
  let failure: unknown;
  const worker = async () => {
    while (next < pending.length && failure === undefined) {
      const partNumber = pending[next++];
      const start = (partNumber - 1) * created.partSize;
      const end = Math.min(input.file.size, start + created.partSize);
      const chunk = input.file.slice(start, end);
      let complete = false;
      for (let attempt = 0; attempt < 4 && !complete; attempt++) {
        try {
          // Refresh B2's authoritative part list after a network error. This
          // handles the case where B2 stored a part but the browser lost reply.
          const status = await b2Request<CreateReply>({
            action: "create",
            submissionId: input.submissionId,
            filename: input.file.name,
            size: input.file.size,
            lastModifiedMs: input.file.lastModified,
            fileKind: input.fileKind ?? "distribution",
            supportedSystems,
          });
          if (status.uploadedParts.includes(partNumber)) {
            completed.add(partNumber);
            partBytes.set(partNumber, chunk.size);
            reportProgress();
            complete = true;
            continue;
          }
          const signed = await b2Request<{ parts: Array<{ partNumber: number; url: string }> }>({
            action: "sign-parts", sessionId: created.sessionId, partNumbers: [partNumber],
          });
          const signedPart = signed.parts[0];
          if (!signedPart) throw new B2UploadError("A temporary upload permission could not be created for this file part.");
          await uploadPart(signedPart.url, chunk, (loaded) => {
            partBytes.set(partNumber, loaded);
            reportProgress();
          });
          completed.add(partNumber);
          partBytes.set(partNumber, chunk.size);
          reportProgress();
          complete = true;
        } catch (error) {
          if (attempt === 3) failure = error;
          else await new Promise((resolve) => setTimeout(resolve, 500 * (attempt + 1)));
        }
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(4, pending.length) }, () => worker()));
  if (failure !== undefined) throw failure;

  const { file } = await b2Request<{ file: { id: string } }>({ action: "complete", sessionId: created.sessionId });
  input.onProgress(100);
  return { sessionId: created.sessionId, fileId: file.id };
}

function uploadPart(url: string, blob: Blob, onProgress: (loaded: number) => void) {
  return new Promise<void>((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("PUT", url);
    request.upload.onprogress = (event) => onProgress(Math.min(blob.size, event.loaded));
    request.onload = () => {
      if (request.status >= 200 && request.status < 300) resolve();
      else reject(new Error(`Cloud storage returned HTTP ${request.status} for an upload part.`));
    };
    request.onerror = () => reject(new Error("Network error while uploading a file part. Retry the upload to resume."));
    request.onabort = () => reject(new Error("The upload was interrupted. Retry to resume from completed parts."));
    request.send(blob);
  });
}
