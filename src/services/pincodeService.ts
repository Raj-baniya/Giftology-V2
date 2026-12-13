import { isValidIndianPincode } from '@/lib/pincodeSla';
import { supabaseClient } from '@/services/supabaseClient';

export const PINCODE_STORAGE_KEY = 'giftology_pincode_context';

/**
 * Reads the persisted 6-digit Indian pincode from localStorage safely.
 */
export function getStoredPincode(): string | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return null;
    }
    const raw = window.localStorage.getItem(PINCODE_STORAGE_KEY);
    if (!raw) return null;
    const trimmed = raw.trim();
    return isValidIndianPincode(trimmed) ? trimmed : null;
  } catch {
    return null;
  }
}

/**
 * Persists a validated 6-digit Indian pincode to localStorage safely.
 */
export function saveStoredPincode(pincode: string): void {
  const trimmed = pincode.trim();
  if (!isValidIndianPincode(trimmed)) return;

  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return;
    }
    window.localStorage.setItem(PINCODE_STORAGE_KEY, trimmed);
  } catch {
    // Ignore storage quota / private-browsing errors cleanly
  }
}

/**
 * Fetches `profiles.default_shipping_pincode` for the authenticated user.
 * Returns null gracefully when Supabase is unconfigured or offline.
 */
export async function fetchUserPincode(userId: string): Promise<string | null> {
  if (!userId) return null;

  try {
    const { data, error } = await supabaseClient
      .from('profiles')
      .select('default_shipping_pincode')
      .eq('id', userId)
      .maybeSingle();

    if (error || !data?.default_shipping_pincode) {
      return null;
    }

    const pin = data.default_shipping_pincode.trim();
    return isValidIndianPincode(pin) ? pin : null;
  } catch {
    return null;
  }
}

/**
 * Syncs `profiles.default_shipping_pincode` for the authenticated user.
 * Fails gracefully without throwing unhandled promise rejections.
 */
export async function syncUserPincode(userId: string, pincode: string): Promise<void> {
  const trimmed = pincode.trim();
  if (!userId || !isValidIndianPincode(trimmed)) return;

  try {
    await supabaseClient
      .from('profiles')
      .update({ default_shipping_pincode: trimmed })
      .eq('id', userId);
  } catch {
    // Graceful no-op when local Supabase is not running or network is offline
  }
}

export type StaffOrCustomerRole =
  | 'customer'
  | 'super_admin'
  | 'operations'
  | 'catalog_manager'
  | 'support';

export interface UserProfileContext {
  role: StaffOrCustomerRole;
  fullName: string | null;
  defaultShippingPincode: string | null;
}

const VALID_ROLES = new Set<StaffOrCustomerRole>([
  'customer',
  'super_admin',
  'operations',
  'catalog_manager',
  'support',
]);

/**
 * Loads minimal authenticated profile metadata (`role`, `full_name`, `default_shipping_pincode`)
 * via the service layer so UI providers make zero raw DB calls.
 */
export async function fetchUserAuthProfile(
  userId: string
): Promise<UserProfileContext | null> {
  if (!userId) return null;

  try {
    const { data, error } = await supabaseClient
      .from('profiles')
      .select('role, full_name, default_shipping_pincode')
      .eq('id', userId)
      .maybeSingle();

    if (error || !data) {
      return null;
    }

    const role = VALID_ROLES.has(data.role as StaffOrCustomerRole)
      ? (data.role as StaffOrCustomerRole)
      : 'customer';

    const pin = data.default_shipping_pincode?.trim() ?? null;

    return {
      role,
      fullName: data.full_name,
      defaultShippingPincode: pin && isValidIndianPincode(pin) ? pin : null,
    };
  } catch {
    return null;
  }
}
