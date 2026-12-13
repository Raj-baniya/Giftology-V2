export interface ParsedSearchIntent {
  rawQuery: string;
  cleanedQuery: string;
  minPrice: number | null;
  maxPrice: number | null;
  detectedOccasion: string | null;
  detectedRecipient: string | null;
}

const CURRENCY_PREFIX = '(?:₹|rs\\.?|inr)\\s*';
const AMOUNT_TOKEN = '(\\d[\\d,]*(?:\\.\\d+)?)\\s*(k)?';

const OCCASION_RULES: ReadonlyArray<{ slug: string; pattern: RegExp }> = [
  { slug: 'birthday', pattern: /\b(?:birthdays?|b-?day)\b/i },
  { slug: 'anniversary', pattern: /\banniversar(?:y|ies)\b/i },
  { slug: 'housewarming', pattern: /\bhouse[-\s]?warming\b/i },
  { slug: 'wedding', pattern: /\b(?:weddings?|marriage)\b/i },
  { slug: 'valentine', pattern: /\bvalentine(?:'?s)?\b/i },
  { slug: 'diwali', pattern: /\b(?:diwali|deepavali)\b/i },
  { slug: 'rakhi', pattern: /\b(?:rakhi|rakshabandhan)\b/i },
  { slug: 'farewell', pattern: /\bfarewell\b/i },
  { slug: 'congratulations', pattern: /\b(?:congratulations|congrats)\b/i },
  { slug: 'apology', pattern: /\b(?:apology|sorry)\b/i },
];

const RECIPIENT_RULES: ReadonlyArray<{ slug: string; pattern: RegExp }> = [
  { slug: 'best-friend', pattern: /\b(?:best[-\s]?friends?|bff|bestie)\b/i },
  {
    slug: 'partner',
    pattern: /\b(?:partner|wife|husband|girlfriend|boyfriend|spouse|fianc[eé]e?)\b/i,
  },
  { slug: 'parents', pattern: /\b(?:parents?|mom|dad|mother|father|mummy|papa)\b/i },
  {
    slug: 'colleague',
    pattern: /\b(?:colleagues?|co[-\s]?workers?|coworkers?|boss|manager|teammates?)\b/i,
  },
  { slug: 'couples', pattern: /\bcouples?\b/i },
  { slug: 'friend', pattern: /\bfriends?\b/i },
  { slug: 'sibling', pattern: /\b(?:siblings?|sister|brother)\b/i },
];

function parseRupeeToken(rawNumber: string, kSuffix?: string): number | null {
  const normalized = Number(rawNumber.replace(/,/g, ''));
  if (!Number.isFinite(normalized) || normalized <= 0) {
    return null;
  }
  const value = kSuffix ? normalized * 1000 : normalized;
  return Math.round(value);
}

function detectSlug(
  input: string,
  rules: ReadonlyArray<{ slug: string; pattern: RegExp }>,
): string | null {
  for (const rule of rules) {
    if (rule.pattern.test(input)) {
      return rule.slug;
    }
  }
  return null;
}

function normalizeWhitespace(input: string): string {
  return input
    .replace(/\s{2,}/g, ' ')
    .replace(/^[\s,.;:–—-]+|[\s,.;:–—-]+$/g, '')
    .trim();
}

/**
 * Parses natural Indian gifting search queries into clean keywords, INR rupee
 * bounds (NOT paise), and Gift Finder clues (occasion & recipient).
 */
export function parseSearchIntent(rawQuery: string): ParsedSearchIntent {
  const raw = rawQuery ?? '';
  let working = raw;
  let minPrice: number | null = null;
  let maxPrice: number | null = null;

  // 1. Explicit "between X and Y" or "from X to Y"
  const betweenPattern = new RegExp(
    `\\b(?:between|from)\\s+(?:${CURRENCY_PREFIX})?${AMOUNT_TOKEN}\\s+(?:and|to|[-–—])\\s+(?:${CURRENCY_PREFIX})?${AMOUNT_TOKEN}(?:\\s*\\/-)?\\b`,
    'gi',
  );
  working = working.replace(
    betweenPattern,
    (match, n1: string, k1: string | undefined, n2: string, k2: string | undefined) => {
      const a = parseRupeeToken(n1, k1);
      const b = parseRupeeToken(n2, k2);
      if (a !== null && b !== null) {
        minPrice = Math.min(a, b);
        maxPrice = Math.max(a, b);
        return ' ';
      }
      return match;
    },
  );

  // 2. Numeric ranges like "500-1500" or "₹500 to ₹1,500"
  const rangePattern = new RegExp(
    `(?:(${CURRENCY_PREFIX}))?${AMOUNT_TOKEN}\\s*(?:to|[-–—])\\s*(?:(${CURRENCY_PREFIX}))?${AMOUNT_TOKEN}(?:\\s*\\/-)?`,
    'gi',
  );
  working = working.replace(
    rangePattern,
    (
      match,
      c1: string | undefined,
      n1: string,
      k1: string | undefined,
      c2: string | undefined,
      n2: string,
      k2: string | undefined,
    ) => {
      const a = parseRupeeToken(n1, k1);
      const b = parseRupeeToken(n2, k2);
      const hasCurrencyOrKeyword = Boolean(c1 || c2 || k1 || k2);
      // Guard against small non-budget ranges like "2-4 days" unless currency/k is explicit
      if (a !== null && b !== null && (hasCurrencyOrKeyword || (a >= 50 && b >= 50))) {
        if (minPrice === null) minPrice = Math.min(a, b);
        if (maxPrice === null) maxPrice = Math.max(a, b);
        return ' ';
      }
      return match;
    },
  );

  // 3. Upper-bound phrases: under / below / less than / within / upto / up to / max / budget
  const maxPattern = new RegExp(
    `\\b(?:under|below|less\\s+than|within|up\\s*to|upto|max(?:imum)?|budget(?:\\s+of)?)\\s+(?:${CURRENCY_PREFIX})?${AMOUNT_TOKEN}(?:\\s*\\/-)?`,
    'gi',
  );
  working = working.replace(
    maxPattern,
    (match, n1: string, k1: string | undefined) => {
      const val = parseRupeeToken(n1, k1);
      if (val !== null) {
        maxPrice = maxPrice === null ? val : Math.min(maxPrice, val);
        return ' ';
      }
      return match;
    },
  );

  // 4. Lower-bound phrases: above / over / more than / min / starting at|from
  const minPattern = new RegExp(
    `\\b(?:above|over|more\\s+than|min(?:imum)?|starting\\s+(?:at|from))\\s+(?:${CURRENCY_PREFIX})?${AMOUNT_TOKEN}(?:\\s*\\/-)?`,
    'gi',
  );
  working = working.replace(
    minPattern,
    (match, n1: string, k1: string | undefined) => {
      const val = parseRupeeToken(n1, k1);
      if (val !== null) {
        minPrice = minPrice === null ? val : Math.max(minPrice, val);
        return ' ';
      }
      return match;
    },
  );

  // Normalize if inverted constraints occurred
  if (minPrice !== null && maxPrice !== null && minPrice > maxPrice) {
    const tmp = minPrice;
    minPrice = maxPrice;
    maxPrice = tmp;
  }

  return {
    rawQuery: raw,
    cleanedQuery: normalizeWhitespace(working),
    minPrice,
    maxPrice,
    detectedOccasion: detectSlug(raw, OCCASION_RULES),
    detectedRecipient: detectSlug(raw, RECIPIENT_RULES),
  };
}

/**
 * Builds a pre-populated Gift Finder route from parsed search clues.
 */
export function buildGiftFinderUrl(parsed: ParsedSearchIntent): string {
  const params = new URLSearchParams();
  const queryClue = parsed.cleanedQuery || parsed.rawQuery.trim();

  if (queryClue) {
    params.set('q', queryClue);
  }
  if (parsed.minPrice !== null) {
    params.set('minPrice', String(parsed.minPrice));
  }
  if (parsed.maxPrice !== null) {
    params.set('maxPrice', String(parsed.maxPrice));
  }
  if (parsed.detectedOccasion) {
    params.set('occasion', parsed.detectedOccasion);
  }
  if (parsed.detectedRecipient) {
    params.set('recipient', parsed.detectedRecipient);
  }

  const qs = params.toString();
  return qs ? `/gift-finder?${qs}` : '/gift-finder';
}
