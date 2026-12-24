import assert from "node:assert/strict";
import test from "node:test";
import { calculateB2PartSize, isOwnedB2ObjectKey, b2DistributionType, validateB2DistributionObject } from "../supabase/functions/_shared/b2-object-validation.mjs";

const ownerId = "11111111-1111-4111-8111-111111111111";
const submissionId = "22222222-2222-4222-8222-222222222222";
const objectId = "33333333-3333-4333-8333-333333333333";
const objectKey = `publishers/${ownerId}/${submissionId}/${objectId}`;

function peHeader() {
  const bytes = new Uint8Array(128);
  bytes[0] = 0x4d;
  bytes[1] = 0x5a;
  new DataView(bytes.buffer).setUint32(0x3c, 64, true);
  bytes.set([0x50, 0x45, 0x00, 0x00], 64);
  return bytes;
}

test("accepts a private object key scoped to the exact publisher and submission", () => {
  assert.equal(isOwnedB2ObjectKey(objectKey, ownerId, submissionId), true);
  assert.equal(isOwnedB2ObjectKey(objectKey, "44444444-4444-4444-8444-444444444444", submissionId), false);
  assert.equal(isOwnedB2ObjectKey(objectKey, ownerId, "44444444-4444-4444-8444-444444444444"), false);
  assert.equal(isOwnedB2ObjectKey(`${objectKey}/extra`, ownerId, submissionId), false);
});

test("plans uniform resumable parts for files above the old limit and a 5 GiB upload", () => {
  const defaultPart = 64 * 1024 * 1024;
  const overLegacyLimit = 60 * 1024 * 1024;
  const fiveGiB = 5 * 1024 ** 3;
  assert.equal(calculateB2PartSize(overLegacyLimit, defaultPart), defaultPart);
  assert.equal(Math.ceil(overLegacyLimit / defaultPart), 1);
  assert.equal(calculateB2PartSize(fiveGiB, defaultPart), defaultPart);
  assert.equal(Math.ceil(fiveGiB / defaultPart), 80);
  assert.throws(() => calculateB2PartSize(0, defaultPart), /invalid/);
});

test("validates server-observed PE signature, size, content type and ETag", () => {
  const result = validateB2DistributionObject({
    fileName: "setup.exe",
    expectedSize: 128,
    actualSize: 128,
    contentType: "application/x-msdownload",
    etag: '"b2-etag-123"',
    expectedEtag: '"b2-etag-123"',
    firstBytes: peHeader(),
    lastBytes: new Uint8Array(),
  });
  assert.deepEqual(result, { contentType: "application/x-msdownload", etag: '"b2-etag-123"' });
});

test("rejects unsupported extensions and content that does not match the extension", () => {
  assert.throws(() => b2DistributionType("setup.dmg"), /Unsupported file extension/);
  assert.throws(() => validateB2DistributionObject({
    fileName: "setup.exe", expectedSize: 4, actualSize: 4,
    contentType: "application/x-msdownload", etag: "etag", firstBytes: new Uint8Array([1, 2, 3, 4]), lastBytes: new Uint8Array(),
  }), /contents do not match/);
});

test("rejects mismatched size, MIME metadata and changed ETag", () => {
  const common = {
    fileName: "archive.zip", expectedSize: 4, actualSize: 4,
    contentType: "application/zip", etag: "etag-a", expectedEtag: "etag-a",
    firstBytes: new Uint8Array([0x50, 0x4b, 0x03, 0x04]), lastBytes: new Uint8Array(),
  };
  assert.throws(() => validateB2DistributionObject({ ...common, actualSize: 5 }), /size does not match/);
  assert.throws(() => validateB2DistributionObject({ ...common, contentType: "application/octet-stream" }), /content type/);
  assert.throws(() => validateB2DistributionObject({ ...common, etag: "etag-b" }), /no longer matches/);
});
