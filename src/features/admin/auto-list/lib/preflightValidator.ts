export type AllowedImageMime = 'image/jpeg' | 'image/png' | 'image/webp';

export interface ValidatedIntakeImage {
  file: File;
  mimeType: AllowedImageMime;
  width: number;
  height: number;
  sha256: string;
  relativePath: string;
  previewUrl: string;
}

export interface PreflightRejection {
  fileName: string;
  reason: string;
}

const MIN_DIMENSION_PX = 600;
const MAGIC_HEADER_BYTES = 16;

/**
 * Inspects raw file header bytes to determine whether the payload is a genuine
 * JPEG, PNG, or WebP image. Never trusts file extensions or browser MIME types.
 */
export function detectMagicBytesMime(bytes: Uint8Array): AllowedImageMime | null {
  // JPEG: FF D8 FF
  if (
    bytes.length >= 3 &&
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff
  ) {
    return 'image/jpeg';
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'image/png';
  }

  // WebP: RIFF....WEBP (bytes 0..3 = "RIFF", bytes 8..11 = "WEBP")
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }

  return null;
}

/**
 * Computes a lowercase hexadecimal SHA-256 digest using Web Crypto API.
 * Pure (zero DOM dependencies) so both browser and Node tests can execute it.
 */
export async function computeSha256Hex(
  input: ArrayBuffer | Uint8Array,
): Promise<string> {
  if (!globalThis.crypto?.subtle) {
    throw new Error('Web Crypto subtle.digest is unavailable in this runtime.');
  }

  let buffer: ArrayBuffer;
  if (input instanceof Uint8Array) {
    const copy = new Uint8Array(input.byteLength);
    copy.set(input);
    buffer = copy.buffer;
  } else {
    buffer = input;
  }

  const hashBuffer = await globalThis.crypto.subtle.digest('SHA-256', buffer);
  const hashBytes = new Uint8Array(hashBuffer);
  let hex = '';
  for (let i = 0; i < hashBytes.length; i += 1) {
    const byte = hashBytes[i] ?? 0;
    hex += byte.toString(16).padStart(2, '0');
  }
  return hex;
}

async function readImageDimensions(
  file: File,
  previewUrl: string,
): Promise<{ width: number; height: number }> {
  if (typeof globalThis.createImageBitmap === 'function') {
    const bitmap = await globalThis.createImageBitmap(file);
    try {
      return { width: bitmap.width, height: bitmap.height };
    } finally {
      bitmap.close();
    }
  }

  if (typeof Image !== 'undefined') {
    return await new Promise<{ width: number; height: number }>(
      (resolve, reject) => {
        const img = new Image();
        img.onload = () => {
          resolve({ width: img.naturalWidth, height: img.naturalHeight });
        };
        img.onerror = () => {
          reject(new Error('Image payload could not be decoded.'));
        };
        img.src = previewUrl;
      },
    );
  }

  throw new Error('No image decoder available in this environment.');
}

function getRelativePath(file: File): string {
  const withRel = file as File & { webkitRelativePath?: string };
  if (
    typeof withRel.webkitRelativePath === 'string' &&
    withRel.webkitRelativePath.trim().length > 0
  ) {
    return withRel.webkitRelativePath.trim();
  }
  return file.name;
}

/**
 * Runs zero-token client-side pre-flight validation on raw image files:
 * 1. Rejects 0-byte files
 * 2. Validates real JPEG/PNG/WebP magic bytes
 * 3. Decodes image and rejects corrupted files or dimensions < 600px on either axis
 * 4. Computes SHA-256 hash for zero-token deduplication
 */
export async function validateIntakeImageFiles(
  files: File[],
): Promise<{ accepted: ValidatedIntakeImage[]; rejected: PreflightRejection[] }> {
  const accepted: ValidatedIntakeImage[] = [];
  const rejected: PreflightRejection[] = [];

  for (const file of files) {
    if (file.size === 0) {
      rejected.push({
        fileName: file.name,
        reason: 'Empty 0-byte file.',
      });
      continue;
    }

    let headerBytes: Uint8Array;
    try {
      const headerSlice = await file.slice(0, MAGIC_HEADER_BYTES).arrayBuffer();
      headerBytes = new Uint8Array(headerSlice);
    } catch {
      rejected.push({
        fileName: file.name,
        reason: 'Unable to read file header bytes.',
      });
      continue;
    }

    const mimeType = detectMagicBytesMime(headerBytes);
    if (!mimeType) {
      rejected.push({
        fileName: file.name,
        reason:
          'Invalid file signature. Only genuine JPEG, PNG, or WebP images are accepted.',
      });
      continue;
    }

    const typedBlob = new Blob([file], { type: mimeType });
    const previewUrl = URL.createObjectURL(typedBlob);

    let width = 0;
    let height = 0;
    try {
      const dims = await readImageDimensions(file, previewUrl);
      width = dims.width;
      height = dims.height;
    } catch {
      URL.revokeObjectURL(previewUrl);
      rejected.push({
        fileName: file.name,
        reason: 'Corrupted or unreadable image payload.',
      });
      continue;
    }

    if (width < MIN_DIMENSION_PX || height < MIN_DIMENSION_PX) {
      URL.revokeObjectURL(previewUrl);
      rejected.push({
        fileName: file.name,
        reason: `Image too small (${width}x${height}px). Minimum ${MIN_DIMENSION_PX}px on both axes is required.`,
      });
      continue;
    }

    try {
      const fullBuffer = await file.arrayBuffer();
      const sha256 = await computeSha256Hex(fullBuffer);
      accepted.push({
        file,
        mimeType,
        width,
        height,
        sha256,
        relativePath: getRelativePath(file),
        previewUrl,
      });
    } catch {
      URL.revokeObjectURL(previewUrl);
      rejected.push({
        fileName: file.name,
        reason: 'Failed to compute SHA-256 fingerprint.',
      });
    }
  }

  return { accepted, rejected };
}
