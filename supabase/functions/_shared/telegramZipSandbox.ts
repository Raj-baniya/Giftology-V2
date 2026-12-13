import {
  computeSha256Hex,
  detectMagicBytesMime,
} from './telegramIntakeParsers.ts';
import {
  MAX_ZIP_ARCHIVE_BYTES,
  MAX_ZIP_FILE_COUNT,
  MAX_ZIP_UNCOMPRESSED_BYTES,
  groupZipEntriesIntoProducts,
  isJunkZipEntry,
  isUnsafeZipPath,
  parseZipPricesCsv,
  validateZipArchiveLimits,
  type GroupedZipProduct,
  type ZipImageEntryInput,
  type ZipPriceOverride,
} from './telegramZipRules.ts';

export {
  MAX_ZIP_ARCHIVE_BYTES,
  MAX_ZIP_FILE_COUNT,
  MAX_ZIP_UNCOMPRESSED_BYTES,
  groupZipEntriesIntoProducts,
  isUnsafeZipPath,
  parseZipPricesCsv,
  validateZipArchiveLimits,
  type GroupedZipProduct,
  type ZipImageEntryInput,
  type ZipPriceOverride,
};

export interface ExtractedZipArchiveResult {
  products: GroupedZipProduct[];
  totalFilesScanned: number;
  totalImages: number;
  ignoredFiles: number;
  hasPricesCsv: boolean;
}

/**
 * Extracts and validates a Telegram ZIP archive in a strict sandbox:
 * - Rejects archives > 20 MB
 * - Checks path traversal (`../`, absolute paths, Windows drives, NUL bytes) before inflation
 * - Enforces <= 50 files and <= 100 MB uncompressed total
 * - Parses root `prices.csv` if present
 * - Verifies image magic bytes & computes SHA-256 hashes
 */
export async function extractTelegramZipArchive(
  zipBytes: Uint8Array,
): Promise<ExtractedZipArchiveResult> {
  if (zipBytes.byteLength === 0) {
    throw new Error('ZIP archive is empty.');
  }

  if (zipBytes.byteLength > MAX_ZIP_ARCHIVE_BYTES) {
    throw new Error(
      `ZIP archive exceeds maximum size of ${MAX_ZIP_ARCHIVE_BYTES / (1024 * 1024)} MB.`,
    );
  }

  const { unzipSync } = await import('npm:fflate@0.8.2');

  let preflightCount = 0;
  let preflightUncompressedBytes = 0;

  const unzipped = unzipSync(zipBytes, {
    filter: (file: { name: string; originalSize: number }) => {
      if (isUnsafeZipPath(file.name)) {
        throw new Error(`Unsafe ZIP entry path rejected: "${file.name}".`);
      }

      const normalized = file.name
        .trim()
        .replace(/\\/g, '/')
        .replace(/^\.\//, '')
        .replace(/^\/+/, '');

      if (isJunkZipEntry(normalized)) {
        return false;
      }

      preflightCount += 1;
      if (preflightCount > MAX_ZIP_FILE_COUNT) {
        throw new Error(
          `ZIP archive exceeds maximum allowed file count (${MAX_ZIP_FILE_COUNT}).`,
        );
      }

      const declaredSize =
        Number.isFinite(file.originalSize) && file.originalSize >= 0
          ? file.originalSize
          : 0;
      preflightUncompressedBytes += declaredSize;
      if (preflightUncompressedBytes > MAX_ZIP_UNCOMPRESSED_BYTES) {
        throw new Error(
          `ZIP archive exceeds maximum uncompressed size limit (${MAX_ZIP_UNCOMPRESSED_BYTES} bytes).`,
        );
      }

      return true;
    },
  }) as Record<string, Uint8Array>;

  const entryRecords = Object.entries(unzipped).map(([path, bytes]) => ({
    path,
    size: bytes.byteLength,
  }));

  const limitsCheck = validateZipArchiveLimits(entryRecords);
  if (!limitsCheck.ok) {
    throw new Error(limitsCheck.error ?? 'ZIP archive failed sandbox validation.');
  }

  let priceMap: Map<string, ZipPriceOverride> | undefined;
  let hasPricesCsv = false;
  let ignoredFiles = 0;
  const imageEntries: ZipImageEntryInput[] = [];

  for (const [rawPath, bytes] of Object.entries(unzipped)) {
    const normalizedPath = rawPath
      .trim()
      .replace(/\\/g, '/')
      .replace(/^\.\//, '')
      .replace(/^\/+/, '');

    if (isJunkZipEntry(normalizedPath)) {
      continue;
    }

    if (normalizedPath.toLowerCase() === 'prices.csv') {
      const csvText = new TextDecoder('utf-8').decode(bytes);
      priceMap = parseZipPricesCsv(csvText);
      hasPricesCsv = true;
      continue;
    }

    const mimeType = detectMagicBytesMime(bytes);
    if (!mimeType) {
      ignoredFiles += 1;
      continue;
    }

    const sha256 = await computeSha256Hex(bytes);
    imageEntries.push({
      path: normalizedPath,
      bytes,
      sha256,
      mimeType,
    });
  }

  const products = groupZipEntriesIntoProducts(imageEntries, priceMap);

  return {
    products,
    totalFilesScanned: entryRecords.length,
    totalImages: imageEntries.length,
    ignoredFiles,
    hasPricesCsv,
  };
}
