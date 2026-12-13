export interface ManifestRow {
  matchKey: string;
  price: number | null;
  compareAtPrice: number | null;
  sku: string | null;
  weightGrams: number | null;
}

const HEADER_ALIASES: Record<
  string,
  'filename' | 'folder_name' | 'sku' | 'price' | 'compare_at_price' | 'weight_grams'
> = {
  filename: 'filename',
  file_name: 'filename',
  file: 'filename',
  folder_name: 'folder_name',
  folder: 'folder_name',
  group: 'folder_name',
  sku: 'sku',
  price: 'price',
  mrp: 'compare_at_price',
  compare_at_price: 'compare_at_price',
  compare_at: 'compare_at_price',
  weight_grams: 'weight_grams',
  weight: 'weight_grams',
};

function parseCsvRecords(text: string): string[][] {
  const cleaned = text.replace(/^\uFEFF/, '');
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

function normalizeHeader(header: string): string {
  return header
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
}

function parsePositiveNumber(raw: string | undefined): number | null {
  if (!raw) return null;
  const cleaned = raw
    .replace(/^(?:inr|rs\.?|₹)\s*/i, '')
    .replace(/,/g, '')
    .trim();
  if (!cleaned) return null;

  const num = Number(cleaned);
  if (!Number.isFinite(num) || num <= 0) {
    return null;
  }
  return num;
}

function normalizeKey(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/\\/g, '/')
    .replace(/\s+/g, '_');
}

function stripExtension(value: string): string {
  return value.replace(/\.[a-z0-9]{2,5}$/i, '');
}

/**
 * Parses a UTF-8 CSV manifest mapping `filename`, `folder_name`, or `sku`
 * to authoritative `price`, `compare_at_price`, `sku`, and `weight_grams`.
 */
export function parseCsvManifestText(csvText: string): ManifestRow[] {
  const records = parseCsvRecords(csvText);
  const headerRow = records[0];
  if (!headerRow || records.length < 2) {
    return [];
  }

  const colIndex: Partial<
    Record<
      'filename' | 'folder_name' | 'sku' | 'price' | 'compare_at_price' | 'weight_grams',
      number
    >
  > = {};

  headerRow.forEach((rawHeader, idx) => {
    const canonical = HEADER_ALIASES[normalizeHeader(rawHeader)];
    if (canonical && colIndex[canonical] === undefined) {
      colIndex[canonical] = idx;
    }
  });

  const rows: ManifestRow[] = [];
  for (let i = 1; i < records.length; i += 1) {
    const record = records[i];
    if (!record) continue;

    const getCell = (
      col: keyof typeof colIndex,
    ): string => {
      const idx = colIndex[col];
      return idx !== undefined ? (record[idx] ?? '').trim() : '';
    };

    const filename = getCell('filename');
    const folderName = getCell('folder_name');
    const skuRaw = getCell('sku');
    const matchKey = filename || folderName || skuRaw;
    if (!matchKey) continue;

    rows.push({
      matchKey,
      price: parsePositiveNumber(getCell('price')),
      compareAtPrice: parsePositiveNumber(getCell('compare_at_price')),
      sku: skuRaw.length > 0 ? skuRaw : null,
      weightGrams: parsePositiveNumber(getCell('weight_grams')),
    });
  }

  return rows;
}

/**
 * Reads an uploaded price/SKU manifest file (CSV).
 */
export async function parsePriceManifestFile(
  file: File,
): Promise<ManifestRow[]> {
  const lowerName = file.name.toLowerCase();
  if (lowerName.endsWith('.xlsx') || lowerName.endsWith('.xls')) {
    throw new Error(
      'Binary XLSX workbooks require UTF-8 CSV export in browser-only mode. Please save the manifest as .csv and drop it again.',
    );
  }

  const text = await file.text();
  return parseCsvManifestText(text);
}

/**
 * Resolves the authoritative manifest entry for a staged product image/group
 * by checking exact/stem filename, folder name, and SKU.
 */
export function resolveManifestEntry(
  manifest: ManifestRow[],
  fileName: string,
  folderName?: string | null,
  sku?: string | null,
): ManifestRow | null {
  if (manifest.length === 0) return null;

  const baseFile = fileName.replace(/\\/g, '/').split('/').pop() ?? fileName;
  const normFile = normalizeKey(baseFile);
  const normFileStem = normalizeKey(stripExtension(baseFile));
  const normFolder = folderName ? normalizeKey(folderName) : null;
  const normSku = sku ? normalizeKey(sku) : null;

  // 1. Exact or stem filename match
  for (const row of manifest) {
    const rowKey = normalizeKey(row.matchKey);
    const rowStem = normalizeKey(stripExtension(row.matchKey));
    if (rowKey === normFile || (normFileStem.length > 0 && rowStem === normFileStem)) {
      return row;
    }
  }

  // 2. Folder/group name match
  if (normFolder) {
    for (const row of manifest) {
      const rowKey = normalizeKey(row.matchKey);
      const rowStem = normalizeKey(stripExtension(row.matchKey));
      if (rowKey === normFolder || rowStem === normFolder) {
        return row;
      }
    }
  }

  // 3. SKU match
  if (normSku) {
    for (const row of manifest) {
      const rowKey = normalizeKey(row.matchKey);
      const rowSku = row.sku ? normalizeKey(row.sku) : null;
      if (rowSku === normSku || rowKey === normSku) {
        return row;
      }
    }
  }

  return null;
}
