import { supabaseClient } from '@/services/supabaseClient';

export interface ClaimGiftItemSummary {
  title: string;
  quantity: number;
  variant_label: string;
}

export interface GiftClaimDetails {
  status: 'pending' | 'claimed' | 'expired';
  expires_at: string;
  recipient_name: string | null;
  sender_name: string;
  item_titles: ClaimGiftItemSummary[];
  claimed_at: string | null;
  preferred_delivery_date: string | null;
  max_sla_days: number;
}

export interface ClaimAddressInput {
  recipient_name: string;
  street_line_1: string;
  street_line_2?: string;
  landmark?: string;
  city: string;
  state: string;
  pincode: string;
  country: string;
}

export interface SubmitGiftClaimResult {
  claim_id: string;
  status: 'claimed';
  preferred_delivery_date: string;
  claimed_at: string;
}

type UntypedRpcClient = {
  rpc: (
    fn: string,
    args?: Record<string, unknown>,
  ) => Promise<{ data: unknown; error: { message: string; code?: string } | null }>;
};

function parseItemTitles(raw: unknown): ClaimGiftItemSummary[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((entry): ClaimGiftItemSummary | null => {
      if (!entry || typeof entry !== 'object') return null;
      const obj = entry as Record<string, unknown>;
      const title = typeof obj.title === 'string' ? obj.title : '';
      if (!title) return null;
      return {
        title,
        quantity: Number(obj.quantity ?? 1),
        variant_label:
          typeof obj.variant_label === 'string' && obj.variant_label.trim()
            ? obj.variant_label
            : 'Standard',
      };
    })
    .filter((item): item is ClaimGiftItemSummary => item !== null);
}

/**
 * Loads zero-price surprise gift claim details for a recipient using `claim_token`.
 */
export async function getGiftClaimByToken(
  token: string,
): Promise<GiftClaimDetails | null> {
  const cleanToken = token.trim();
  if (!cleanToken) return null;

  const rpcClient = supabaseClient as unknown as UntypedRpcClient;
  const { data, error } = await rpcClient.rpc('get_gift_claim_by_token', {
    p_token: cleanToken,
  });

  if (error) {
    throw new Error(error.message || 'Could not load gift claim details');
  }

  const rows = Array.isArray(data) ? data : data ? [data] : [];
  const row = rows[0] as Record<string, unknown> | undefined;
  if (!row) {
    return null;
  }

  const rawStatus = String(row.status ?? 'pending');
  const status: GiftClaimDetails['status'] =
    rawStatus === 'claimed' || rawStatus === 'expired' ? rawStatus : 'pending';

  return {
    status,
    expires_at:
      typeof row.expires_at === 'string'
        ? row.expires_at
        : new Date().toISOString(),
    recipient_name:
      typeof row.recipient_name === 'string' ? row.recipient_name : null,
    sender_name:
      typeof row.sender_name === 'string' && row.sender_name.trim()
        ? row.sender_name
        : 'Someone special',
    item_titles: parseItemTitles(row.item_titles),
    claimed_at: typeof row.claimed_at === 'string' ? row.claimed_at : null,
    preferred_delivery_date:
      typeof row.preferred_delivery_date === 'string'
        ? row.preferred_delivery_date
        : null,
    max_sla_days: Number(row.max_sla_days ?? 3),
  };
}

/**
 * Submits recipient delivery address, contact phone, and preferred delivery date
 * for an addressless gift claim.
 */
export async function submitGiftClaim(input: {
  token: string;
  address: ClaimAddressInput;
  phone: string;
  preferredDate: string;
}): Promise<SubmitGiftClaimResult> {
  const cleanToken = input.token.trim();
  if (!cleanToken) {
    throw new Error('Missing gift claim token');
  }

  const rpcClient = supabaseClient as unknown as UntypedRpcClient;
  const { data, error } = await rpcClient.rpc('submit_gift_claim', {
    p_token: cleanToken,
    p_address: {
      recipient_name: input.address.recipient_name.trim(),
      street_line_1: input.address.street_line_1.trim(),
      street_line_2: input.address.street_line_2?.trim() || null,
      landmark: input.address.landmark?.trim() || null,
      city: input.address.city.trim(),
      state: input.address.state.trim(),
      pincode: input.address.pincode.trim(),
      country: input.address.country.trim() || 'India',
    },
    p_phone: input.phone.trim(),
    p_preferred_date: input.preferredDate,
  });

  if (error) {
    throw new Error(error.message || 'Could not claim your gift');
  }

  const rows = Array.isArray(data) ? data : data ? [data] : [];
  const row = rows[0] as Record<string, unknown> | undefined;

  return {
    claim_id: String(row?.claim_id ?? ''),
    status: 'claimed',
    preferred_delivery_date:
      typeof row?.preferred_delivery_date === 'string'
        ? row.preferred_delivery_date
        : input.preferredDate,
    claimed_at:
      typeof row?.claimed_at === 'string'
        ? row.claimed_at
        : new Date().toISOString(),
  };
}
