export interface ParsedCaptionShorthand {
  title: string | null;
  price: number | null;
  sku: string | null;
}

export type SupportedImageMime = 'image/jpeg' | 'image/png' | 'image/webp';

const INR_PRICE_REPLY_RE =
  /^(?:(?:inr|rs\.?|₹)\s*)?(\d+(?:,\d{2,3})*(?:\.\d+)?)(?:\s*(?:\/-|inr|rs\.?|₹))?$/i;

/**
 * Parses a free-text INR price reply such as "499", "Rs 499", "Rs. 499",
 * "₹1,299.50", "499/-", or "INR 850".
 * Rejects negative numbers, zero, non-numeric chatter, and multi-number strings.
 * Returns a positive number rounded to 2 decimals, or null.
 */
export function parseInrPriceReply(text: string | null | undefined): number | null {
  if (typeof text !== 'string') {
    return null;
  }

  const trimmed = text.trim();
  if (!trimmed) {
    return null;
  }

  const match = INR_PRICE_REPLY_RE.exec(trimmed);
  if (!match || !match[1]) {
    return null;
  }

  const numericStr = match[1].replace(/,/g, '');
  const parsed = Number(numericStr);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return null;
  }

  const rounded = Math.round(parsed * 100) / 100;
  return rounded > 0 ? rounded : null;
}

/**
 * Parses Telegram caption shorthand in the format:
 *   [Title] | [Price] | [Optional SKU]
 * Never invents a price: if the second segment has no explicit valid positive INR number,
 * price is returned as null.
 */
export function parseCaptionShorthand(
  caption: string | null | undefined,
): ParsedCaptionShorthand {
  if (typeof caption !== 'string') {
    return { title: null, price: null, sku: null };
  }

  const trimmed = caption.trim();
  if (!trimmed) {
    return { title: null, price: null, sku: null };
  }

  const segments = trimmed.split('|').map((segment) => segment.trim());
  const rawTitle = segments[0] ?? '';
  const rawPrice = segments[1];
  const rawSku = segments[2] ?? '';

  const title = rawTitle.length > 0 ? rawTitle : null;
  const price = rawPrice !== undefined ? parseInrPriceReply(rawPrice) : null;
  const sku = rawSku.length > 0 ? rawSku : null;

  return { title, price, sku };
}

/**
 * Detects supported image MIME type strictly from binary magic bytes:
 * - JPEG: FF D8 FF
 * - PNG:  89 50 4E 47
 * - WebP: RIFF....WEBP
 */
export function detectMagicBytesMime(bytes: Uint8Array): SupportedImageMime | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }

  if (
    bytes.length >= 4 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return 'image/png';
  }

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
 * Computes lowercase SHA-256 hex digest using Web Crypto API.
 */
export async function computeSha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest('SHA-256', copy.buffer);
  const hashBytes = new Uint8Array(digest);
  let hex = '';
  for (let i = 0; i < hashBytes.length; i += 1) {
    const byte = hashBytes[i] ?? 0;
    hex += byte.toString(16).padStart(2, '0');
  }
  return hex;
}

/**
 * Converts a product title into a URL-safe kebab-case slug.
 */
export function slugifyProductTitle(title: string): string {
  const slug = title
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'gift-item';
}
