import {
  detectMagicBytesMime,
  parseInrPriceReply,
  type SupportedImageMime,
} from './telegramIntakeParsers.ts';

export const MAX_ZIP_ARCHIVE_BYTES = 20 * 1024 * 1024;
export const MAX_ZIP_FILE_COUNT = 50;
export const MAX_ZIP_UNCOMPRESSED_BYTES = 100 * 1024 * 1024;

export interface ZipPriceOverride {
  target: string;
  title: string | null;
  base_price: number | null;
  compare_at_price: number | null;
  sku: string | null;
  weight_grams: number | null;
}

export interface ZipImageEntryInput {
  path: string;
  bytes: Uint8Array;
  sha256: string;
  mimeType?: SupportedImageMime;
}

export interface GroupedZipProduct {
  groupKey: string;
  title: string;
  base_price: number | null;
  compare_at_price: number | null;
  sku: string | null;
  weight_grams: number | null;
  images: Array<{
    path: string;
    bytes: Uint8Array;
    sha256: string;
    mimeType: SupportedImageMime;
  }>;
}

type CsvColumnKey =
  | 'target'
  | 'title'
  | 'base_price'
  | 'compare_at_price'
  | 'sku'
  | 'weight_grams';

const CSV_HEADER_ALIASES: Record<string, CsvColumnKey> = {
  target: 'target',
  filename: 'target',
  file_name: 'target',
  file: 'target',
  folder: 'target',
  folder_name: 'target',
  name: 'target',
  title: 'title',
  product_title: 'title',
  base_price: 'base_price',
  price: 'base_price',
  compare_at_price: 'compare_at_price',
  mrp: 'compare_at_price',
  compare_at: 'compare_at_price',
  sku: 'sku',
  weight_grams: 'weight_grams',
  weight: 'weight_grams',
};

/**
 * Checks whether a ZIP entry path contains unsafe traversal or absolute/drive/NUL patterns.
 */
export function isUnsafeZipPath(entryPath: string): boolean {
  if (!entryPath || entryPath.includes('\0')) {
    return true;
  }

  if (entryPath.startsWith('/') || entryPath.startsWith('\\')) {
    return true;
  }

  if (/^[a-zA-Z]:/.test(entryPath)) {
    return true;
  }

  const segments = entryPath.split(/[\\/]/);
  for (const segment of segments) {
    if (segment === '..') {
      return true;
    }
  }

  return false;
}

/**
 * Validates archive entry paths, total file count (<= 50), and total uncompressed bytes (<= 100 MB).
 */
export function validateZipArchiveLimits(
  entries: Array<{ path: string; size: number }>,
): { ok: boolean; error?: string } {
  if (entries.length > MAX_ZIP_FILE_COUNT) {
    return {
      ok: false,
      error: `ZIP archive exceeds maximum allowed file count (${entries.length} > ${MAX_ZIP_FILE_COUNT}).`,
    };
  }

  let totalSize = 0;
  for (const entry of entries) {
    if (isUnsafeZipPath(entry.path)) {
      return {
        ok: false,
        error: `Unsafe ZIP entry path rejected: "${entry.path}".`,
      };
    }

    if (!Number.isFinite(entry.size) || entry.size < 0) {
      return {
        ok: false,
        error: `Invalid entry size for "${entry.path}".`,
      };
    }

    totalSize += entry.size;
    if (totalSize > MAX_ZIP_UNCOMPRESSED_BYTES) {
      return {
        ok: false,
        error: `ZIP archive exceeds maximum uncompressed size limit (${MAX_ZIP_UNCOMPRESSED_BYTES} bytes).`,
      };
    }
  }

  return { ok: true };
}

function parseCsvRecords(csvText: string): string[][] {
  const cleaned = csvText.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;

  for (let i = 0; i < cleaned.length; i += 1) {
    const ch = cleaned[i];
    if (ch === undefined) continue;

    if (inQuotes) {
      if (ch === '"') {
        const next = cleaned[i + 1];
        if (next === '"') {
          currentField += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        currentField += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      currentRow.push(currentField.trim());
      currentField = '';
    } else if (ch === '\r') {
      if (cleaned[i + 1] === '\n') {
        i += 1;
      }
      currentRow.push(currentField.trim());
      if (currentRow.some((cell) => cell.length > 0)) {
        rows.push(currentRow);
      }
      currentRow = [];
      currentField = '';
    } else if (ch === '\n') {
      currentRow.push(currentField.trim());
      if (currentRow.some((cell) => cell.length > 0)) {
        rows.push(currentRow);
      }
      currentRow = [];
      currentField = '';
    } else {
      currentField += ch;
    }
  }

  currentRow.push(currentField.trim());
  if (currentRow.some((cell) => cell.length > 0)) {
    rows.push(currentRow);
  }

  return rows;
}

export function normalizeTargetKey(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/\\/g, '/')
    .replace(/^\.\//, '')
    .replace(/^\/+|\/+$/g, '');
}

export function stripFileExtension(value: string): string {
  return value.replace(/\.[a-z0-9]{2,5}$/i, '');
}

function parsePositiveInteger(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const num = Number(trimmed);
  if (!Number.isFinite(num) || num <= 0) {
    return null;
  }
  return Math.round(num);
}

/**
 * Parses `prices.csv` columns into a normalized lowercase lookup map.
 */
export function parseZipPricesCsv(csvText: string): Map<string, ZipPriceOverride> {
  const result = new Map<string, ZipPriceOverride>();
  const records = parseCsvRecords(csvText);
  const headerRow = records[0];
  if (!headerRow || records.length < 2) {
    return result;
  }

  const colIndices: Partial<Record<CsvColumnKey, number[]>> = {};
  headerRow.forEach((rawHeader, index) => {
    const normalizedHeader = rawHeader.trim().toLowerCase().replace(/[\s-]+/g, '_');
    const canonical = CSV_HEADER_ALIASES[normalizedHeader];
    if (!canonical) return;
    const list = colIndices[canonical] ?? [];
    list.push(index);
    colIndices[canonical] = list;
  });

  const getFirstCell = (row: string[], key: CsvColumnKey): string => {
    const indices = colIndices[key];
    if (!indices) return '';
    for (const idx of indices) {
      const value = (row[idx] ?? '').trim();
      if (value.length > 0) {
        return value;
      }
    }
    return '';
  };

  for (let i = 1; i < records.length; i += 1) {
    const row = records[i];
    if (!row) continue;

    const targetRaw = getFirstCell(row, 'target');
    const skuRaw = getFirstCell(row, 'sku');
    const titleRaw = getFirstCell(row, 'title');
    const basePrice = parseInrPriceReply(getFirstCell(row, 'base_price'));
    const compareAtPrice = parseInrPriceReply(getFirstCell(row, 'compare_at_price'));
    const weightGrams = parsePositiveInteger(getFirstCell(row, 'weight_grams'));

    const normalizedTarget = normalizeTargetKey(targetRaw || skuRaw);
    if (!normalizedTarget) {
      continue;
    }

    const override: ZipPriceOverride = {
      target: normalizedTarget,
      title: titleRaw || null,
      base_price: basePrice,
      compare_at_price: compareAtPrice,
      sku: skuRaw || null,
      weight_grams: weightGrams,
    };

    const keysToRegister = new Set<string>([normalizedTarget]);
    const stem = stripFileExtension(normalizedTarget);
    if (stem) {
      keysToRegister.add(stem);
    }

    const targetIndices = colIndices.target ?? [];
    for (const idx of targetIndices) {
      const altTarget = normalizeTargetKey(row[idx] ?? '');
      if (altTarget) {
        keysToRegister.add(altTarget);
        const altStem = stripFileExtension(altTarget);
        if (altStem) keysToRegister.add(altStem);
      }
    }

    if (skuRaw) {
      keysToRegister.add(skuRaw.trim().toLowerCase());
    }

    for (const key of keysToRegister) {
      if (!result.has(key)) {
        result.set(key, override);
      }
    }
  }

  return result;
}

export function isJunkZipEntry(normalizedPath: string): boolean {
  if (!normalizedPath || normalizedPath.endsWith('/')) {
    return true;
  }
  const lower = normalizedPath.toLowerCase();
  if (lower.startsWith('__macosx/') || lower.includes('/__macosx/')) {
    return true;
  }
  const parts = normalizedPath.split('/');
  const basename = parts[parts.length - 1] ?? '';
  return basename === '.DS_Store' || basename.startsWith('._');
}

function deriveTitleFromGroupKey(groupKey: string, isFolder: boolean): string {
  const base = isFolder
    ? (groupKey.split('/').pop() ?? groupKey)
    : stripFileExtension(groupKey.split('/').pop() ?? groupKey);
  const cleaned = base.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  return cleaned || 'Untitled Gift Item';
}

function findPriceOverride(
  groupKey: string,
  imagePaths: string[],
  priceMap: Map<string, ZipPriceOverride> | undefined,
): ZipPriceOverride | undefined {
  if (!priceMap || priceMap.size === 0) {
    return undefined;
  }

  const normalizedGroup = normalizeTargetKey(groupKey);
  const groupStem = stripFileExtension(normalizedGroup);
  const groupTail = normalizedGroup.split('/').pop() ?? normalizedGroup;
  const groupTailStem = stripFileExtension(groupTail);

  const candidates = [normalizedGroup, groupStem, groupTail, groupTailStem];
  for (const key of candidates) {
    if (key && priceMap.has(key)) {
      return priceMap.get(key);
    }
  }

  for (const imgPath of imagePaths) {
    const normImg = normalizeTargetKey(imgPath);
    const baseImg = normImg.split('/').pop() ?? normImg;
    const baseStem = stripFileExtension(baseImg);
    for (const key of [normImg, baseImg, baseStem]) {
      if (key && priceMap.has(key)) {
        return priceMap.get(key);
      }
    }
  }

  return undefined;
}

/**
 * Groups ZIP image entries into product items:
 * - Subfolder paths (e.g. `MyFolder/img1.jpg`, `MyFolder/img2.jpg`) -> ONE multi-photo item (`groupKey: 'MyFolder'`).
 * - Root-level files (`mug.jpg`) -> individual 1-photo item (`groupKey: 'mug.jpg'`).
 * Merges matching `priceMap` overrides; `base_price` remains `null` unless explicitly provided.
 */
export function groupZipEntriesIntoProducts(
  imageEntries: ZipImageEntryInput[],
  priceMap?: Map<string, ZipPriceOverride>,
): GroupedZipProduct[] {
  const groups = new Map<
    string,
    {
      isFolder: boolean;
      images: Array<{
        path: string;
        bytes: Uint8Array;
        sha256: string;
        mimeType: SupportedImageMime;
      }>;
    }
  >();

  for (const entry of imageEntries) {
    const normalizedPath = entry.path
      .trim()
      .replace(/\\/g, '/')
      .replace(/^\.\//, '')
      .replace(/^\/+/, '');

    if (isJunkZipEntry(normalizedPath)) {
      continue;
    }

    const mimeType = entry.mimeType ?? detectMagicBytesMime(entry.bytes);
    if (!mimeType) {
      continue;
    }

    const parts = normalizedPath.split('/').filter(Boolean);
    if (parts.length === 0) {
      continue;
    }

    const isFolder = parts.length > 1;
    const groupKey = isFolder ? parts.slice(0, -1).join('/') : parts[0]!;

    const existing = groups.get(groupKey) ?? { isFolder, images: [] };
    existing.images.push({
      path: normalizedPath,
      bytes: entry.bytes,
      sha256: entry.sha256,
      mimeType,
    });
    groups.set(groupKey, existing);
  }

  const products: GroupedZipProduct[] = [];
  for (const [groupKey, group] of groups.entries()) {
    group.images.sort((a, b) => a.path.localeCompare(b.path));
    const override = findPriceOverride(
      groupKey,
      group.images.map((img) => img.path),
      priceMap,
    );

    products.push({
      groupKey,
      title: override?.title ?? deriveTitleFromGroupKey(groupKey, group.isFolder),
      base_price: override?.base_price ?? null,
      compare_at_price: override?.compare_at_price ?? null,
      sku: override?.sku ?? null,
      weight_grams: override?.weight_grams ?? null,
      images: group.images,
    });
  }

  products.sort((a, b) => a.groupKey.localeCompare(b.groupKey));
  return products;
}
