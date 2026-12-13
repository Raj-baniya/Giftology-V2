export interface ParsedFilenameMetadata {
  groupLabel: string;
  cleanTitleHint: string;
  price: number | null;
  sku: string | null;
}

const GENERIC_VIEW_NAMES = new Set([
  'front',
  'back',
  'side',
  'left',
  'right',
  'top',
  'bottom',
  'inside',
  'interior',
  'outside',
  'hero',
  'main',
  'primary',
  'detail',
  'macro',
  'closeup',
  'close_up',
  'angle',
  'view',
  'shot',
  'img',
  'image',
  'photo',
  'pic',
  'showcase',
  'packaging',
  'box',
]);

const CAMERA_PREFIX_RE = /^(?:img|dsc|pxl|vid|mvimg|screenshot|whatsapp)[-_ ]/i;
const SKU_RE = /(?:^|[^a-z0-9])(sku[-_]?[a-z0-9]+(?:-[a-z0-9]+)*)(?=$|[^a-z0-9])/i;
const CURRENCY_PRICE_RE =
  /(?:^|[\s_-])(?:inr|rs\.?|₹)\s*[-_.]?\s*(\d{2,6}(?:\.\d{1,2})?)(?=$|[\s_-])/i;
const TRAILING_BARE_PRICE_RE = /(?:^|[\s_-])(\d{2,5}(?:\.\d{1,2})?)$/;
const UNIT_NUMBER_RE = /^\d+(?:\.\d+)?(?:g|kg|ml|l|cm|mm|m|oz|pc|pcs|pack)$/i;
const DIMENSION_RE = /^\d+x\d+(?:x\d+)?$/i;
const VIEW_INDEX_RE = /^(?:v|ver|angle|view|shot|img|photo|pic)[-_]?\d{1,2}$/i;

function stripExtension(name: string): string {
  return name.replace(/\.[a-z0-9]{2,5}$/i, '');
}

function isGenericAngleStem(stem: string): boolean {
  const normalized = stem
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_')
    .replace(/^_+|_+$/g, '');

  if (!normalized) return true;
  if (/^\d{1,3}$/.test(normalized)) return true;

  const withoutIndex = normalized.replace(/[_-]?\d{1,2}$/, '');
  return (
    GENERIC_VIEW_NAMES.has(normalized) || GENERIC_VIEW_NAMES.has(withoutIndex)
  );
}

function extractSku(raw: string): { sku: string | null; remainder: string } {
  const match = SKU_RE.exec(raw);
  if (!match || !match[1]) {
    return { sku: null, remainder: raw };
  }

  const rawSku = match[1].toUpperCase();
  const normalizedSku = rawSku.startsWith('SKU-') || rawSku.startsWith('SKU_')
    ? rawSku.replace(/^SKU_/, 'SKU-')
    : `SKU-${rawSku.replace(/^SKU/i, '')}`;

  const idx = raw.toUpperCase().indexOf(rawSku);
  const remainder =
    idx >= 0
      ? `${raw.slice(0, idx)} ${raw.slice(idx + rawSku.length)}`
      : raw;

  return { sku: normalizedSku, remainder };
}

function extractExplicitPrice(raw: string): {
  price: number | null;
  remainder: string;
} {
  // 1. Explicit currency-prefixed price token (INR1299, Rs1450, Rs.1450, ₹999)
  const currencyMatch = CURRENCY_PRICE_RE.exec(raw);
  if (currencyMatch && currencyMatch[1]) {
    const parsed = Number.parseFloat(currencyMatch[1]);
    if (Number.isFinite(parsed) && parsed > 0) {
      const remainder = raw.replace(currencyMatch[0], ' ');
      return { price: parsed, remainder };
    }
  }

  // Never infer prices from camera/screenshot filenames (e.g. IMG_20261213_180000, DSC_0499)
  if (CAMERA_PREFIX_RE.test(raw.trim())) {
    return { price: null, remainder: raw };
  }

  // 2. Explicit trailing numeric price token (e.g. Ceramic_Mug_499 -> 499)
  // Avoid matching units (250g, 500ml), dimensions (4x6), view indices (v2, angle_1), or 6+ digit IDs
  const trimmed = raw.trim().replace(/[\s_-]+$/g, '');
  const tokens = trimmed.split(/[\s_-]+/).filter(Boolean);
  const lastToken = tokens[tokens.length - 1];
  if (!lastToken) {
    return { price: null, remainder: raw };
  }

  if (
    UNIT_NUMBER_RE.test(lastToken) ||
    DIMENSION_RE.test(lastToken) ||
    VIEW_INDEX_RE.test(lastToken)
  ) {
    return { price: null, remainder: raw };
  }

  const trailingMatch = TRAILING_BARE_PRICE_RE.exec(trimmed);
  if (trailingMatch && trailingMatch[1] && tokens.length >= 2) {
    const rawNum = trailingMatch[1];
    // Reject leading-zero codes like 042 unless currency-prefixed
    if (!rawNum.startsWith('0')) {
      const parsed = Number.parseFloat(rawNum);
      if (Number.isFinite(parsed) && parsed >= 10 && parsed <= 99999) {
        const remainder = trimmed.slice(
          0,
          trimmed.length - trailingMatch[0].length,
        );
        return { price: parsed, remainder };
      }
    }
  }

  return { price: null, remainder: raw };
}

function cleanHumanLabel(raw: string): string {
  return raw
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseSingleSegment(segment: string): {
  cleanLabel: string;
  price: number | null;
  sku: string | null;
} {
  const { sku, remainder: withoutSku } = extractSku(segment);
  const { price, remainder: withoutPrice } = extractExplicitPrice(withoutSku);
  const cleanLabel = cleanHumanLabel(withoutPrice);
  return { cleanLabel, price, sku };
}

/**
 * Extracts group label, human title hint, explicit price token, and SKU from
 * a filename or relative folder path.
 *
 * ZERO-GUESSING PRICE RULE: Returns `price: null` whenever no explicit price
 * token is present.
 */
export function parseFilenameMetadata(
  fileNameOrPath: string,
): ParsedFilenameMetadata {
  const normalizedPath = fileNameOrPath.replace(/\\/g, '/').trim();
  const segments = normalizedPath.split('/').filter(Boolean);
  const rawFileName = segments[segments.length - 1] ?? normalizedPath;
  const fileStem = stripExtension(rawFileName);
  const parentFolder =
    segments.length >= 2 ? (segments[segments.length - 2] ?? null) : null;

  const fileParsed = parseSingleSegment(fileStem);

  if (!parentFolder) {
    const label = fileParsed.cleanLabel || cleanHumanLabel(fileStem) || 'Untitled Product';
    return {
      groupLabel: label,
      cleanTitleHint: label,
      price: fileParsed.price,
      sku: fileParsed.sku,
    };
  }

  const parentParsed = parseSingleSegment(parentFolder);
  const parentHasProductTokens =
    parentParsed.price !== null || parentParsed.sku !== null;
  const fileIsGenericView = isGenericAngleStem(fileStem);

  // If the image sits inside a product-named subfolder (e.g. Birthday_Hamper_1299/front.jpg),
  // unify all views in that folder under the folder's groupLabel and metadata.
  const useParentAsGroup =
    parentHasProductTokens || fileIsGenericView || segments.length >= 3;

  const resolvedPrice = fileParsed.price ?? parentParsed.price;
  const resolvedSku = fileParsed.sku ?? parentParsed.sku;

  if (useParentAsGroup) {
    const folderLabel =
      parentParsed.cleanLabel || cleanHumanLabel(parentFolder) || 'Untitled Product';
    return {
      groupLabel: folderLabel,
      cleanTitleHint: folderLabel,
      price: resolvedPrice,
      sku: resolvedSku,
    };
  }

  const fileLabel =
    fileParsed.cleanLabel ||
    parentParsed.cleanLabel ||
    cleanHumanLabel(fileStem) ||
    'Untitled Product';

  return {
    groupLabel: fileLabel,
    cleanTitleHint: fileLabel,
    price: resolvedPrice,
    sku: resolvedSku,
  };
}
