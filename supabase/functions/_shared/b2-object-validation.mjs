const FILE_TYPES = {
  exe: { contentType: "application/x-msdownload", extension: "exe" },
  msi: { contentType: "application/x-msi", extension: "msi" },
  zip: { contentType: "application/zip", extension: "zip" },
  msix: { contentType: "application/zip", extension: "msix" },
  "7z": { contentType: "application/x-7z-compressed", extension: "7z" },
  rar: { contentType: "application/vnd.rar", extension: "rar" },
};

export function calculateB2PartSize(fileSize, configuredPartSize) {
  const mebibyte = 1024 * 1024;
  const minimumPartSize = 5 * mebibyte;
  const maximumPartSize = 5 * 1024 ** 3;
  if (!Number.isSafeInteger(fileSize) || fileSize <= 0
    || !Number.isSafeInteger(configuredPartSize) || configuredPartSize < minimumPartSize || configuredPartSize > maximumPartSize) {
    throw new Error("The file size or configured B2 multipart part size is invalid.");
  }
  const partSize = Math.ceil(Math.max(configuredPartSize, fileSize / 10000) / mebibyte) * mebibyte;
  if (partSize > maximumPartSize || Math.ceil(fileSize / partSize) > 10000) {
    throw new Error("This file is too large for the configured multipart upload size.");
  }
  return partSize;
}

function starts(bytes, values, offset = 0) {
  return values.every((value, index) => bytes[offset + index] === value);
}

function isZip(bytes) {
  return starts(bytes, [0x50, 0x4b])
    && [0x03, 0x05, 0x07].includes(bytes[2])
    && [0x04, 0x06, 0x08].includes(bytes[3]);
}

export function b2DistributionType(fileName) {
  const extension = fileName.split(".").at(-1)?.toLowerCase() ?? "";
  const type = FILE_TYPES[extension];
  if (!type) throw new Error("Unsupported file extension. Upload .exe, .msi, .zip, .7z, .rar or .msix files only.");
  return type;
}

export function validateB2DistributionObject({
  fileName,
  expectedSize,
  actualSize,
  contentType,
  etag,
  expectedEtag,
  firstBytes,
  lastBytes,
}) {
  const type = b2DistributionType(fileName);
  if (!Number.isSafeInteger(expectedSize) || expectedSize <= 0 || actualSize !== expectedSize) {
    throw new Error("The completed object size does not match the selected file.");
  }
  if (!etag || (expectedEtag && etag !== expectedEtag)) {
    throw new Error("The completed object no longer matches the verified upload.");
  }
  if (contentType !== type.contentType) throw new Error("The stored content type does not match the file extension.");

  let signatureIsValid = false;
  if (type.extension === "exe") {
    if (starts(firstBytes, [0x4d, 0x5a]) && firstBytes.length >= 64) {
      const peOffset = new DataView(firstBytes.buffer, firstBytes.byteOffset, firstBytes.byteLength).getUint32(0x3c, true);
      signatureIsValid = peOffset + 4 <= firstBytes.length && starts(firstBytes, [0x50, 0x45, 0, 0], peOffset);
    }
  } else if (type.extension === "msi") {
    signatureIsValid = starts(firstBytes, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
  } else if (type.extension === "7z") {
    signatureIsValid = starts(firstBytes, [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c]);
  } else if (type.extension === "rar") {
    signatureIsValid = starts(firstBytes, [0x52, 0x61, 0x72, 0x21, 0x1a, 0x07]);
  } else if (type.extension === "zip") {
    signatureIsValid = isZip(firstBytes);
  } else if (type.extension === "msix") {
    const tailText = new TextDecoder("latin1").decode(lastBytes);
    signatureIsValid = isZip(firstBytes) && tailText.includes("AppxManifest.xml");
  }

  if (!signatureIsValid) throw new Error(`The file contents do not match the .${type.extension} extension.`);
  return { contentType: type.contentType, etag };
}

export function isOwnedB2ObjectKey(key, ownerId, submissionId) {
  return key.startsWith(`publishers/${ownerId}/${submissionId}/`)
    && /^publishers\/[0-9a-f-]{36}\/[0-9a-f-]{36}\/[0-9a-f-]{36}$/.test(key);
}
