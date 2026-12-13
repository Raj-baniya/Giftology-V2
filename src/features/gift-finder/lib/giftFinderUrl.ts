export interface GiftFinderCriteria {
  recipient: string | null;
  occasion: string | null;
  interests: string[];
  minPrice: number | null;
  maxPrice: number | null;
  urgencyDays: number | null;
  q: string | null;
  showResults: boolean;
}

export interface BudgetBand {
  id: string;
  label: string;
  caption: string;
  minPrice: number;
  maxPrice: number | null;
}

export interface UrgencyOption {
  id: string;
  label: string;
  caption: string;
  urgencyDays: number | null;
}

export interface BaselineStepOption {
  slug: string;
  label: string;
  caption: string;
}

export const BUDGET_BANDS: ReadonlyArray<BudgetBand> = [
  {
    id: 'under-500',
    label: 'Under ₹500',
    caption: 'Thoughtful tokens & entry keepsakes',
    minPrice: 0,
    maxPrice: 500,
  },
  {
    id: '500-1500',
    label: '₹500–₹1,500',
    caption: 'Most-loved everyday gifting range',
    minPrice: 500,
    maxPrice: 1500,
  },
  {
    id: '1500-3500',
    label: '₹1,500–₹3,500',
    caption: 'Signature boxes & personalized sets',
    minPrice: 1500,
    maxPrice: 3500,
  },
  {
    id: '3500-plus',
    label: '₹3,500+',
    caption: 'Heirloom luxury & grand curated hampers',
    minPrice: 3500,
    maxPrice: null,
  },
];

export const URGENCY_OPTIONS: ReadonlyArray<UrgencyOption> = [
  {
    id: 'tomorrow',
    label: 'Tomorrow (1d)',
    caption: 'Same-day & next-day express dispatch',
    urgencyDays: 1,
  },
  {
    id: 'within-3-days',
    label: 'Within 3 Days (3d)',
    caption: 'Fast workshop crafting & priority courier',
    urgencyDays: 3,
  },
  {
    id: 'flexible',
    label: 'Flexible',
    caption: 'Includes bespoke & deeply personalized pieces',
    urgencyDays: null,
  },
];

export const BASELINE_RECIPIENT_OPTIONS: ReadonlyArray<BaselineStepOption> = [
  { slug: 'partner', label: 'Partner', caption: 'Spouse, fiancée, boyfriend or girlfriend' },
  { slug: 'best-friend', label: 'Best Friend', caption: 'Your day-one confidant & inner circle' },
  { slug: 'parents', label: 'Parents', caption: 'Mom, dad & elders you cherish' },
  { slug: 'colleague', label: 'Colleague', caption: 'Teammates, mentors & warm work gestures' },
  { slug: 'kids', label: 'Kids', caption: 'Playful keepsakes for little celebrants' },
];

export const BASELINE_OCCASION_OPTIONS: ReadonlyArray<BaselineStepOption> = [
  { slug: 'birthday', label: 'Birthday', caption: 'Make another year unforgettable' },
  { slug: 'anniversary', label: 'Anniversary', caption: 'Milestones & shared stories' },
  { slug: 'wedding', label: 'Wedding', caption: 'Heirloom wishes for a new chapter' },
  { slug: 'housewarming', label: 'Housewarming', caption: 'Warmth for their new sanctuary' },
  { slug: 'just-because', label: 'Just Because', caption: 'Unannounced moments of appreciation' },
];

function normalizeSlug(raw: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim().toLowerCase();
  return trimmed.length > 0 ? trimmed : null;
}

function parseNonNegativeNumber(raw: string | null): number | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  return Math.round(parsed);
}

function parsePositiveInt(raw: string | null): number | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed <= 0) return null;
  return Math.floor(parsed);
}

function parseInterests(raw: string | null): string[] {
  if (!raw) return [];
  const seen = new Set<string>();
  const result: string[] = [];

  for (const part of raw.split(',')) {
    const slug = normalizeSlug(part);
    if (slug && !seen.has(slug)) {
      seen.add(slug);
      result.push(slug);
    }
  }

  return result;
}

/**
 * Parses `/gift-finder` query parameters into normalized criteria.
 * Accepts canonical snake_case (`min_price`, `max_price`, `urgency_days`)
 * as well as camelCase params (`minPrice`, `maxPrice`, `q`) emitted by SearchOverlay.
 */
export function parseGiftFinderSearchParams(
  input: URLSearchParams | string,
): GiftFinderCriteria {
  const params =
    typeof input === 'string'
      ? new URLSearchParams(input.startsWith('?') ? input.slice(1) : input)
      : input;

  const recipient = normalizeSlug(params.get('recipient'));
  const occasion = normalizeSlug(params.get('occasion'));
  const interests = parseInterests(params.get('interests'));

  let minPrice =
    parseNonNegativeNumber(params.get('min_price')) ??
    parseNonNegativeNumber(params.get('minPrice'));
  let maxPrice =
    parseNonNegativeNumber(params.get('max_price')) ??
    parseNonNegativeNumber(params.get('maxPrice'));

  if (minPrice !== null && maxPrice !== null && minPrice > maxPrice) {
    const swapped = minPrice;
    minPrice = maxPrice;
    maxPrice = swapped;
  }

  const urgencyDays =
    parsePositiveInt(params.get('urgency_days')) ??
    parsePositiveInt(params.get('urgencyDays'));

  const rawQuery = params.get('q');
  const q = rawQuery && rawQuery.trim().length > 0 ? rawQuery.trim() : null;
  const showResults = params.get('results') === '1';

  return {
    recipient,
    occasion,
    interests,
    minPrice,
    maxPrice,
    urgencyDays,
    q,
    showResults,
  };
}

/**
 * Serializes Gift Finder criteria into canonical URLSearchParams
 * (`recipient`, `occasion`, `interests`, `min_price`, `max_price`, `urgency_days`).
 */
export function serializeGiftFinderSearchParams(
  criteria: GiftFinderCriteria,
): URLSearchParams {
  const params = new URLSearchParams();

  if (criteria.recipient) {
    params.set('recipient', criteria.recipient);
  }
  if (criteria.occasion) {
    params.set('occasion', criteria.occasion);
  }
  if (criteria.interests.length > 0) {
    params.set('interests', criteria.interests.join(','));
  }
  if (criteria.minPrice !== null) {
    params.set('min_price', String(Math.max(0, Math.round(criteria.minPrice))));
  }
  if (criteria.maxPrice !== null) {
    params.set('max_price', String(Math.max(0, Math.round(criteria.maxPrice))));
  }
  if (criteria.urgencyDays !== null) {
    params.set('urgency_days', String(Math.max(1, Math.floor(criteria.urgencyDays))));
  }
  if (criteria.q) {
    params.set('q', criteria.q);
  }

  const hasFilterParams =
    criteria.recipient !== null ||
    criteria.occasion !== null ||
    criteria.interests.length > 0 ||
    criteria.minPrice !== null ||
    criteria.maxPrice !== null ||
    criteria.urgencyDays !== null ||
    criteria.q !== null;

  if (!hasFilterParams && criteria.showResults) {
    params.set('results', '1');
  }

  return params;
}

/**
 * Returns true if the user arrived with pre-populated criteria or explicitly
 * completed/skipped through to the Results View.
 */
export function hasGiftFinderCriteria(criteria: GiftFinderCriteria): boolean {
  return (
    criteria.recipient !== null ||
    criteria.occasion !== null ||
    criteria.interests.length > 0 ||
    criteria.minPrice !== null ||
    criteria.maxPrice !== null ||
    criteria.urgencyDays !== null ||
    criteria.q !== null ||
    criteria.showResults
  );
}

export function findMatchingBudgetBand(
  minPrice: number | null,
  maxPrice: number | null,
): BudgetBand | null {
  if (minPrice === null && maxPrice === null) return null;
  const normalizedMin = minPrice ?? 0;

  for (const band of BUDGET_BANDS) {
    if (band.minPrice === normalizedMin && band.maxPrice === maxPrice) {
      return band;
    }
  }
  return null;
}

function formatCompactINR(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(amount);
}

export function formatBudgetLabel(
  minPrice: number | null,
  maxPrice: number | null,
): string | null {
  const matched = findMatchingBudgetBand(minPrice, maxPrice);
  if (matched) return matched.label;

  if (minPrice !== null && maxPrice !== null) {
    return `${formatCompactINR(minPrice)}–${formatCompactINR(maxPrice)}`;
  }
  if (maxPrice !== null) {
    return `Under ${formatCompactINR(maxPrice)}`;
  }
  if (minPrice !== null && minPrice > 0) {
    return `${formatCompactINR(minPrice)}+`;
  }
  return null;
}

export function formatSlugLabel(slug: string): string {
  return slug
    .split(/[-_]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}
