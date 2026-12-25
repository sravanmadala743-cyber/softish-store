const MAX_FILE_BYTES = 50 * 1024 * 1024;
const MAX_BANNER_BYTES = 8 * 1024 * 1024;
const MAX_ICON_BYTES = 2 * 1024 * 1024;
const signatures: Record<string, { contentType: string; matches: (bytes: Uint8Array) => boolean }> = {
  exe: { contentType: "application/x-msdownload", matches: isPortableExecutable },
  msi: { contentType: "application/x-msi", matches: (bytes) => starts(bytes, [0xd0,0xcf,0x11,0xe0,0xa1,0xb1,0x1a,0xe1]) },
  zip: { contentType: "application/zip", matches: isZip },
  msix: { contentType: "application/zip", matches: isMsix },
  "7z": { contentType: "application/x-7z-compressed", matches: (bytes) => starts(bytes, [0x37,0x7a,0xbc,0xaf,0x27,0x1c]) },
  rar: { contentType: "application/vnd.rar", matches: (bytes) => starts(bytes, [0x52,0x61,0x72,0x21,0x1a,0x07]) },
};

function starts(bytes: Uint8Array, values: number[]) {
  return values.every((value, index) => bytes[index] === value);
}

function isZip(bytes: Uint8Array) {
  return starts(bytes, [0x50, 0x4b]) && (bytes[2] === 0x03 || bytes[2] === 0x05 || bytes[2] === 0x07) && (bytes[3] === 0x04 || bytes[3] === 0x06 || bytes[3] === 0x08);
}

function isMsix(bytes: Uint8Array) {
  if (!isZip(bytes)) return false;
  const tail = bytes.subarray(Math.max(0, bytes.length - 1024 * 1024));
  return new TextDecoder("latin1").decode(tail).includes("AppxManifest.xml");
}

function isPortableExecutable(bytes: Uint8Array) {
  if (!starts(bytes, [0x4d, 0x5a]) || bytes.length < 64) return false;
  const offset = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0x3c, true);
  return offset + 4 <= bytes.length && starts(bytes.subarray(offset), [0x50, 0x45, 0, 0]);
}

function isPng(bytes: Uint8Array) {
  return bytes.length >= 24
    && starts(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    && new TextDecoder().decode(bytes.subarray(12, 16)) === "IHDR";
}

function isJpeg(bytes: Uint8Array) {
  return starts(bytes, [0xff, 0xd8, 0xff]);
}

function isWebp(bytes: Uint8Array) {
  return bytes.length >= 12
    && new TextDecoder().decode(bytes.subarray(0, 4)) === "RIFF"
    && new TextDecoder().decode(bytes.subarray(8, 12)) === "WEBP";
}

async function sha256(bytes: Uint8Array) {
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  const hash = await crypto.subtle.digest("SHA-256", buffer);
  return [...new Uint8Array(hash)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function validateUploadedFile(fileName: string, bytes: Uint8Array) {
  const extension = fileName.split(".").at(-1)?.toLowerCase() ?? "";
  const rule = signatures[extension];
  if (!rule) throw new Error("Unsupported file extension. Upload .exe, .msi, .zip, .7z, .rar or .msix files only.");
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_FILE_BYTES) throw new Error("File is empty or exceeds the 50 MiB per-file limit.");
  if (!rule.matches(bytes)) throw new Error(`The file contents do not match the .${extension} extension.`);
  return { sha256: await sha256(bytes), byteSize: bytes.byteLength, contentType: rule.contentType };
}

export async function validateUploadedImage(fileName: string, bytes: Uint8Array, kind: "banner" | "icon" | "screenshot") {
  const extension = fileName.split(".").at(-1)?.toLowerCase() ?? "";
  const matches = extension === "png" ? isPng(bytes)
    : extension === "jpg" || extension === "jpeg" ? isJpeg(bytes)
    : extension === "webp" ? isWebp(bytes)
    : false;
  if (!matches) throw new Error("Artwork must be a valid PNG, JPEG or WebP image.");
  const maxBytes = kind === "icon" ? MAX_ICON_BYTES : MAX_BANNER_BYTES;
  if (bytes.byteLength > maxBytes) throw new Error(`A ${kind} image must be ${kind === "icon" ? "2" : "8"} MiB or smaller.`);
  return {
    sha256: await sha256(bytes),
    byteSize: bytes.byteLength,
    contentType: extension === "png" ? "image/png" : extension === "webp" ? "image/webp" : "image/jpeg",
  };
}

export function validateUploadedBanner(fileName: string, bytes: Uint8Array) {
  return validateUploadedImage(fileName, bytes, "banner");
}

export function safeOriginalFilename(name: string) {
  return name.length > 0 && name.length <= 240 && !/[\\/]/.test(name) &&
    !Array.from(name).some((character) => {
      const codePoint = character.codePointAt(0) ?? 0;
      return codePoint < 0x20 || codePoint === 0x7f;
    }) && !name.startsWith(".");
}
