import { formatCountdown } from './formatters.ts';

export type SlaTier = 'same_day' | 'next_day' | 'standard_express';

export interface PincodeSlaResult {
  pincode: string;
  isValid: boolean;
  tier: SlaTier;
  tierLabel: string;
  cityHint: string;
  cutoffHeadline: string;
  secondsRemaining: number;
  dispatchTargetLabel: string;
}

export const DEFAULT_PINCODE = '400063';

const INDIAN_PINCODE_REGEX = /^[1-9][0-9]{5}$/;
const IST_OFFSET_MS = 330 * 60 * 1000;
const SAME_DAY_CUTOFF_SECONDS = 14 * 3600; // 14:00 IST
const NEXT_DAY_CUTOFF_SECONDS = 18 * 3600; // 18:00 IST
const SECONDS_PER_DAY = 24 * 3600;

const SAME_DAY_PREFIXES: Record<string, string> = {
  '400': 'Mumbai',
  '560': 'Bengaluru',
  '110': 'New Delhi',
  '122': 'Gurugram',
  '201': 'Noida · NCR',
};

const NEXT_DAY_METRO_PREFIXES: Record<string, string> = {
  '411': 'Pune',
  '500': 'Hyderabad',
  '600': 'Chennai',
  '700': 'Kolkata',
  '380': 'Ahmedabad',
};

const REGIONAL_CITY_HINTS: Record<string, string> = {
  ...SAME_DAY_PREFIXES,
  ...NEXT_DAY_METRO_PREFIXES,
  '160': 'Chandigarh',
  '226': 'Lucknow',
  '302': 'Jaipur',
  '462': 'Bhopal',
  '682': 'Kochi',
  '751': 'Bhubaneswar',
};

/**
 * Validates a 6-digit Indian postal code (cannot start with 0).
 */
export function isValidIndianPincode(pin: string): boolean {
  return INDIAN_PINCODE_REGEX.test(pin.trim());
}

/**
 * Returns IST (Asia/Kolkata, UTC+5:30) seconds elapsed since midnight.
 */
function getIstSecondsSinceMidnight(now: Date): number {
  const istNow = new Date(now.getTime() + IST_OFFSET_MS);
  return (
    istNow.getUTCHours() * 3600 +
    istNow.getUTCMinutes() * 60 +
    istNow.getUTCSeconds()
  );
}

/**
 * Deterministically computes delivery SLA tier and live IST dispatch cutoff countdown
 * for an Indian pincode.
 */
export function computePincodeSla(
  pincode: string,
  now: Date = new Date()
): PincodeSlaResult {
  const normalized = pincode.trim();

  if (!isValidIndianPincode(normalized)) {
    return {
      pincode: normalized,
      isValid: false,
      tier: 'standard_express',
      tierLabel: 'Invalid Pincode',
      cityHint: 'India',
      cutoffHeadline: 'Enter a valid 6-digit Indian pincode',
      secondsRemaining: 0,
      dispatchTargetLabel: '2–4 business days',
    };
  }

  const prefix = normalized.slice(0, 3);
  const cityHint = REGIONAL_CITY_HINTS[prefix] ?? 'India';
  const istSeconds = getIstSecondsSinceMidnight(now);

  const isSameDayMetro = Object.prototype.hasOwnProperty.call(SAME_DAY_PREFIXES, prefix);
  const isNextDayMetro = Object.prototype.hasOwnProperty.call(
    NEXT_DAY_METRO_PREFIXES,
    prefix
  );

  if (isSameDayMetro && istSeconds < SAME_DAY_CUTOFF_SECONDS) {
    const secondsRemaining = SAME_DAY_CUTOFF_SECONDS - istSeconds;
    return {
      pincode: normalized,
      isValid: true,
      tier: 'same_day',
      tierLabel: 'Same-Day Dispatch',
      cityHint,
      cutoffHeadline: `Order within ${formatCountdown(secondsRemaining)} for Same-Day Dispatch`,
      secondsRemaining,
      dispatchTargetLabel: 'Same-day delivery',
    };
  }

  const secondsUntilNextBatch =
    istSeconds < NEXT_DAY_CUTOFF_SECONDS
      ? NEXT_DAY_CUTOFF_SECONDS - istSeconds
      : SECONDS_PER_DAY - istSeconds + NEXT_DAY_CUTOFF_SECONDS;

  if (isSameDayMetro || isNextDayMetro) {
    const targetPhrase =
      istSeconds < NEXT_DAY_CUTOFF_SECONDS ? 'Tomorrow Dispatch' : 'Next-Day Batch';
    return {
      pincode: normalized,
      isValid: true,
      tier: 'next_day',
      tierLabel: 'Next-Day Dispatch',
      cityHint,
      cutoffHeadline: `Order within ${formatCountdown(secondsUntilNextBatch)} for ${targetPhrase}`,
      secondsRemaining: secondsUntilNextBatch,
      dispatchTargetLabel: 'Tomorrow dispatch (1–2 days)',
    };
  }

  return {
    pincode: normalized,
    isValid: true,
    tier: 'standard_express',
    tierLabel: 'Express Pan-India',
    cityHint,
    cutoffHeadline: `Order within ${formatCountdown(secondsUntilNextBatch)} for Next Dispatch`,
    secondsRemaining: secondsUntilNextBatch,
    dispatchTargetLabel: '2–4 business days',
  };
}
