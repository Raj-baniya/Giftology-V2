export const RESTRICTED_LOGISTICS_PATH_TOKENS = [
  'shiprocket',
  'kartrocket',
  'sr',
  'kr',
] as const;

export const WHATSAPP_TEMPLATES = [
  'gift_order_confirmed',
  'gift_dispatched',
  'gift_out_for_delivery',
  'gift_delivered',
  'gift_recipient_claimed',
  'support_reply_ready',
  'ndr_action_required',
] as const;

export type WHATSAPP_TEMPLATES = (typeof WHATSAPP_TEMPLATES)[number];

export type NormalizedLogisticsMilestone =
  | 'dispatched'
  | 'in_transit'
  | 'out_for_delivery'
  | 'delivered'
  | 'ndr'
  | 'returned'
  | 'pending';

const RESTRICTED_PRICE_KEY_REGEX =
  /price|amount|total|subtotal|discount|tax|shipping|invoice|gst|fee|paid|inr|currency|rupee/i;

const MONETARY_SPAN_REGEX =
  /(?:₹|INR|Rs\.?)\s*[\d,]+(?:\.\d{1,2})?(?:\s*\/\s*piece)?/gi;

const MONETARY_TOKEN_REGEX = /₹|\bINR\b|\bRs\.?(?=\s|$|\d)|\/\s*piece/gi;

const INVOICE_URL_REGEX =
  /https?:\/\/[^\s]*invoice[^\s]*|\/orders\/[^\s]*\/invoice[^\s]*/gi;

const textEncoder = new TextEncoder();

/**
 * Validates that a logistics webhook URL or path ends cleanly in `/logistics-tracking-hook`
 * and does not leak restricted carrier names or abbreviations (`shiprocket`, `kartrocket`, `sr`, `kr`).
 */
export function isValidTrackingWebhookPath(urlOrPath: string): boolean {
  if (typeof urlOrPath !== 'string') {
    return false;
  }

  const trimmed = urlOrPath.trim();
  if (!trimmed) {
    return false;
  }

  let pathname: string;
  try {
    const parsed = /^https?:\/\//i.test(trimmed)
      ? new URL(trimmed)
      : new URL(trimmed.startsWith('/') ? trimmed : `/${trimmed}`, 'https://local.invalid');
    pathname = parsed.pathname;
  } catch {
    return false;
  }

  const normalizedPath = pathname.replace(/\/+$/, '').toLowerCase();
  if (!normalizedPath.endsWith('/logistics-tracking-hook')) {
    return false;
  }

  if (
    normalizedPath.includes('shiprocket') ||
    normalizedPath.includes('kartrocket')
  ) {
    return false;
  }

  const segments = normalizedPath.split('/').filter(Boolean);
  if (segments.length === 0 || segments[segments.length - 1] !== 'logistics-tracking-hook') {
    return false;
  }

  for (const segment of segments) {
    const subTokens = segment.split(/[^a-z0-9]+/).filter(Boolean);
    for (const token of subTokens) {
      if (token === 'sr' || token === 'kr') {
        return false;
      }
    }
  }

  return true;
}

/**
 * Constant-time byte comparison for logistics webhook `x-api-key` verification.
 */
export function verifyLogisticsApiKeyWithExpected(
  headerKey: string | null,
  expectedSecret: string | undefined,
): boolean {
  const actual = typeof headerKey === 'string' ? headerKey.trim() : '';
  const expected = typeof expectedSecret === 'string' ? expectedSecret.trim() : '';

  if (!actual || !expected) {
    return false;
  }

  const actualBytes = textEncoder.encode(actual);
  const expectedBytes = textEncoder.encode(expected);
  if (actualBytes.length !== expectedBytes.length) {
    return false;
  }

  let diff = 0;
  for (let i = 0; i < actualBytes.length; i += 1) {
    diff |= actualBytes[i]! ^ expectedBytes[i]!;
  }

  return diff === 0;
}

/**
 * Strips monetary symbols, INR/Rs amounts, `/piece` rates, and invoice URLs
 * from text intended for gift recipients.
 */
export function scrubMonetaryText(value: string): string {
  return value
    .replace(INVOICE_URL_REGEX, '')
    .replace(MONETARY_SPAN_REGEX, '')
    .replace(MONETARY_TOKEN_REGEX, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/**
 * Sanitizes template parameters, enforcing absolute gift price-privacy when
 * `opts.isRecipientMessage` is true by dropping monetary keys and scrubbing
 * currency amounts and invoice links from all remaining values.
 */
export function sanitizeTemplateParamsForRecipient(
  params: Record<string, string | number | boolean | null | undefined>,
  opts: { isRecipientMessage: boolean },
): Record<string, string> {
  const result: Record<string, string> = {};

  for (const [key, rawValue] of Object.entries(params)) {
    if (rawValue === null || rawValue === undefined) {
      continue;
    }

    const stringValue = String(rawValue).trim();

    if (opts.isRecipientMessage) {
      if (RESTRICTED_PRICE_KEY_REGEX.test(key)) {
        continue;
      }

      const scrubbed = scrubMonetaryText(stringValue);
      if (!scrubbed && stringValue.length > 0) {
        continue;
      }

      result[key] = scrubbed;
    } else {
      result[key] = stringValue;
    }
  }

  return result;
}

const EXACT_STATUS_MAP: Record<string, NormalizedLogisticsMilestone> = {
  PICKED_UP: 'dispatched',
  SHIPPED: 'dispatched',
  MANIFESTED: 'dispatched',
  DISPATCHED: 'dispatched',
  PICKUP_DONE: 'dispatched',
  AWB_ASSIGNED: 'dispatched',
  IN_TRANSIT: 'in_transit',
  REACHED_AT_DESTINATION_HUB: 'in_transit',
  SHIPMENT_IN_TRANSIT: 'in_transit',
  OUT_FOR_DELIVERY: 'out_for_delivery',
  OFD: 'out_for_delivery',
  DELIVERED: 'delivered',
  UNDELIVERED: 'ndr',
  ATTEMPTED_FAILED: 'ndr',
  NDR: 'ndr',
  FAILED_DELIVERY: 'ndr',
  DELIVERY_ATTEMPTED: 'ndr',
  CUSTOMER_NOT_AVAILABLE: 'ndr',
  RTO: 'returned',
  RETURNED: 'returned',
  RTO_DELIVERED: 'returned',
  RTO_INITIATED: 'returned',
  RTO_IN_TRANSIT: 'returned',
};

/**
 * Normalizes raw carrier tracking statuses into canonical Giftology logistics milestones.
 */
export function normalizeCarrierStatus(rawStatus: string): NormalizedLogisticsMilestone {
  const normalized = (typeof rawStatus === 'string' ? rawStatus : '')
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, '_');

  if (!normalized) {
    return 'pending';
  }

  const exactMatch = EXACT_STATUS_MAP[normalized];
  if (exactMatch) {
    return exactMatch;
  }

  // Order matters: check RTO and NDR/UNDELIVERED before DELIVERED.
  if (normalized.includes('RTO') || normalized.includes('RETURN')) {
    return 'returned';
  }
  if (
    normalized.includes('UNDELIVERED') ||
    normalized.includes('NDR') ||
    normalized.includes('FAILED')
  ) {
    return 'ndr';
  }
  if (normalized.includes('OUT_FOR_DELIVERY')) {
    return 'out_for_delivery';
  }
  if (normalized.includes('DELIVERED')) {
    return 'delivered';
  }
  if (normalized.includes('IN_TRANSIT')) {
    return 'in_transit';
  }
  if (
    normalized.includes('PICKED_UP') ||
    normalized.includes('SHIPPED') ||
    normalized.includes('MANIFEST') ||
    normalized.includes('DISPATCH')
  ) {
    return 'dispatched';
  }

  return 'pending';
}
