const MAX_FILE_BYTES = 50 * 1024 * 1024;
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

export async function validateUploadedFile(fileName: string, bytes: Uint8Array) {
  const extension = fileName.split(".").at(-1)?.toLowerCase() ?? "";
  const rule = signatures[extension];
  if (!rule) throw new Error("Unsupported file extension. Upload .exe, .msi, .zip, .7z, .rar or .msix files only.");
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_FILE_BYTES) throw new Error("File is empty or exceeds the 50 MiB per-file limit.");
  if (!rule.matches(bytes)) throw new Error(`The file contents do not match the .${extension} extension.`);
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  const sha256 = [...new Uint8Array(hash)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return { sha256, byteSize: bytes.byteLength, contentType: rule.contentType };
}

export function safeOriginalFilename(name: string) {
  return name.length > 0 && name.length <= 240 && !/[\\/\u0000-\u001f]/.test(name) && !name.startsWith(".");
}
