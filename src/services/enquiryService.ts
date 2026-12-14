import { publicEnv } from '@/lib/env';
import {
  normalizeWhatsAppDigits,
  type EnquirySnapshotItem,
} from '@/lib/whatsappEnquiry';
import { getCartClient, getOrCreateGuestToken } from '@/services/cartService';
import { supabaseClient } from '@/services/supabaseClient';
import type { Json } from '@/types/database.types';

export type CheckoutMode = 'whatsapp_enquiry' | 'razorpay';
export type WhatsAppEnquirySource = 'product_page' | 'cart_drawer' | 'checkout';

export interface StorefrontCheckoutConfig {
  checkoutMode: CheckoutMode;
  whatsappBusinessNumber: string;
}

export interface SubmitWhatsAppEnquiryInput {
  source: WhatsAppEnquirySource;
  customerName: string;
  customerPhone: string;
  itemsSnapshot: EnquirySnapshotItem[];
  estimatedTotal: number;
  customerNote?: string | null;
  cartId?: string | null;
  userId?: string | null;
  guestToken?: string | null;
}

export interface SubmitWhatsAppEnquiryResult {
  id: string;
  enquiryCode: string;
  createdAt: string;
}

export interface EnquiryUserPrefill {
  fullName: string;
  phone: string;
}

function readStringSetting(value: Json | undefined): string {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return '';
}

/**
 * Fetches public storefront checkout configuration (`checkout_mode` and
 * `whatsapp_business_number`) with safe fallback to WhatsApp Enquiry Mode.
 */
export async function fetchStorefrontCheckoutConfig(): Promise<StorefrontCheckoutConfig> {
  const envFallbackPhone = normalizeWhatsAppDigits(publicEnv.VITE_WHATSAPP_NUMBER ?? '');
  try {
    const { data, error } = await supabaseClient
      .from('settings')
      .select('key, value')
      .in('key', ['checkout_mode', 'whatsapp_business_number'])
      .eq('is_public', true);

    if (error || !data) {
      return {
        checkoutMode: 'whatsapp_enquiry',
        whatsappBusinessNumber: envFallbackPhone,
      };
    }

    const map = new Map(data.map((row) => [row.key, row.value]));
    const rawMode = readStringSetting(map.get('checkout_mode'));
    const checkoutMode: CheckoutMode =
      rawMode === 'razorpay' ? 'razorpay' : 'whatsapp_enquiry';
    const dbPhone = normalizeWhatsAppDigits(
      readStringSetting(map.get('whatsapp_business_number')),
    );

    return {
      checkoutMode,
      whatsappBusinessNumber: dbPhone || envFallbackPhone,
    };
  } catch {
    return {
      checkoutMode: 'whatsapp_enquiry',
      whatsappBusinessNumber: envFallbackPhone,
    };
  }
}

/**
 * Loads the signed-in shopper's saved name & phone for quick WhatsApp enquiry prefill.
 */
export async function fetchEnquiryUserPrefill(
  userId: string | null | undefined,
): Promise<EnquiryUserPrefill> {
  if (!userId) {
    return { fullName: '', phone: '' };
  }
  try {
    const { data } = await supabaseClient
      .from('profiles')
      .select('full_name, phone')
      .eq('id', userId)
      .maybeSingle();

    return {
      fullName: data?.full_name?.trim() ?? '',
      phone: data?.phone?.trim() ?? '',
    };
  } catch {
    return { fullName: '', phone: '' };
  }
}

/**
 * Persists a customer WhatsApp enquiry lead via `submit_whatsapp_enquiry` RPC
 * before opening the WhatsApp chat link so leads are never lost if WhatsApp is closed.
 */
export async function submitWhatsAppEnquiry(
  input: SubmitWhatsAppEnquiryInput,
): Promise<SubmitWhatsAppEnquiryResult> {
  const guestToken = input.guestToken?.trim() || getOrCreateGuestToken();
  const client = getCartClient(input.userId, guestToken);

  const { data, error } = await client.rpc('submit_whatsapp_enquiry', {
    p_source: input.source,
    p_customer_name: input.customerName.trim(),
    p_customer_phone: input.customerPhone.trim(),
    p_items_snapshot: input.itemsSnapshot as unknown as Json,
    p_estimated_total: Math.max(0, Math.round(input.estimatedTotal * 100) / 100),
    p_customer_note: input.customerNote?.trim() || null,
    p_cart_id: input.cartId ?? null,
    p_guest_token: input.userId ? null : guestToken,
  });

  if (error) {
    throw new Error(error.message || 'Could not submit WhatsApp enquiry.');
  }

  const row = Array.isArray(data) ? data[0] : data;
  if (!row || typeof row.enquiry_code !== 'string') {
    throw new Error('Unexpected response when saving your WhatsApp enquiry.');
  }

  return {
    id: row.id,
    enquiryCode: row.enquiry_code,
    createdAt: row.created_at,
  };
}
