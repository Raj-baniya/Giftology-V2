import { supabaseClient } from '@/services/supabaseClient';
import { isStaffRole, type StaffRole } from '@/features/admin/lib/rbac';

export interface StaffProfile {
  id: string;
  email: string | null;
  fullName: string | null;
  role: StaffRole;
}

export interface StaffSignInResult {
  profile: StaffProfile | null;
  error: string | null;
}

/**
 * Fetches the authenticated user's profile and verifies they hold a canonical staff role.
 * Returns null if unauthenticated, offline, or a customer account.
 */
export async function fetchCurrentStaffProfile(): Promise<StaffProfile | null> {
  try {
    const {
      data: { user },
      error: authError,
    } = await supabaseClient.auth.getUser();

    if (authError || !user) {
      return null;
    }

    const { data, error } = await supabaseClient
      .from('profiles')
      .select('id, email, full_name, role')
      .eq('id', user.id)
      .maybeSingle();

    if (error || !data || !isStaffRole(data.role)) {
      return null;
    }

    return {
      id: data.id,
      email: data.email ?? user.email ?? null,
      fullName: data.full_name ?? null,
      role: data.role,
    };
  } catch {
    return null;
  }
}

/**
 * Authenticates a staff operator via email & password and validates staff RBAC role.
 * Immediately signs out non-staff accounts to prevent customer sessions in /admin.
 */
export async function signInStaffWithPassword(
  email: string,
  password: string
): Promise<StaffSignInResult> {
  const cleanEmail = email.trim();
  if (!cleanEmail || !password) {
    return {
      profile: null,
      error: 'Enter both your staff email address and password.',
    };
  }

  try {
    const { data, error } = await supabaseClient.auth.signInWithPassword({
      email: cleanEmail,
      password,
    });

    if (error || !data.user) {
      return {
        profile: null,
        error: error?.message ?? 'Invalid staff credentials.',
      };
    }

    const { data: profileRow, error: profileError } = await supabaseClient
      .from('profiles')
      .select('id, email, full_name, role')
      .eq('id', data.user.id)
      .maybeSingle();

    if (profileError) {
      return {
        profile: null,
        error: 'Unable to verify staff role. Please try again.',
      };
    }

    if (!profileRow || !isStaffRole(profileRow.role)) {
      await supabaseClient.auth.signOut().catch(() => undefined);
      return {
        profile: null,
        error:
          'Access denied: this account does not hold Giftology staff permissions.',
      };
    }

    return {
      profile: {
        id: profileRow.id,
        email: profileRow.email ?? data.user.email ?? cleanEmail,
        fullName: profileRow.full_name ?? null,
        role: profileRow.role,
      },
      error: null,
    };
  } catch {
    return {
      profile: null,
      error: 'Authentication service is currently unreachable.',
    };
  }
}

/**
 * Signs out the current staff operator cleanly.
 */
export async function signOutStaff(): Promise<void> {
  try {
    await supabaseClient.auth.signOut();
  } catch {
    // Graceful no-op when offline
  }
}
