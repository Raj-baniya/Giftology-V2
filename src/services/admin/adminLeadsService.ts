import type { EnquirySnapshotItem } from '@/lib/whatsappEnquiry';
import { supabaseClient } from '@/services/supabaseClient';
import type { Json } from '@/types/database.types';

export type WhatsAppEnquiryStatus = 'new' | 'contacted' | 'converted' | 'closed';

export interface AdminWhatsAppEnquiry {
  id: string;
  enquiry_code: string;
  cart_id: string | null;
  user_id: string | null;
  guest_token: string | null;
  source: 'product_page' | 'cart_drawer' | 'checkout';
  customer_name: string;
  customer_phone: string;
  customer_note: string | null;
  items_snapshot: EnquirySnapshotItem[];
  estimated_total: number;
  status: WhatsAppEnquiryStatus;
  admin_notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface AdminActiveCartItemLead extends EnquirySnapshotItem {
  added_at?: string | null;
}

export interface AdminActiveCartLead {
  cart_id: string;
  user_id: string | null;
  guest_token: string | null;
  customer_name: string | null;
  customer_phone: string | null;
  customer_email: string | null;
  item_count: number;
  estimated_total: number;
  items: AdminActiveCartItemLead[];
  last_enquired_at: string | null;
  created_at: string;
  updated_at: string;
}

function toFiniteNumber(value: unknown, fallback = 0): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

function parseSnapshotItemRecord(item: Record<string, unknown>): EnquirySnapshotItem {
  return {
    product_id: typeof item.product_id === 'string' ? item.product_id : null,
    product_title:
      typeof item.product_title === 'string' ? item.product_title : 'Gift Item',
    variant_id: typeof item.variant_id === 'string' ? item.variant_id : null,
    variant_label:
      typeof item.variant_label === 'string' ? item.variant_label : 'Standard',
    quantity: Math.max(1, Math.round(toFiniteNumber(item.quantity, 1))),
    unit_price: toFiniteNumber(item.unit_price, 0),
    image_url: typeof item.image_url === 'string' ? item.image_url : null,
    personalization:
      item.personalization && typeof item.personalization === 'object'
        ? (item.personalization as EnquirySnapshotItem['personalization'])
        : null,
  };
}

function parseSnapshotItems(raw: Json | unknown): EnquirySnapshotItem[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(
      (item): item is Record<string, unknown> =>
        Boolean(item && typeof item === 'object' && !Array.isArray(item)),
    )
    .map(parseSnapshotItemRecord);
}

function parseActiveCartItems(raw: Json): AdminActiveCartItemLead[] {
  if (!Array.isArray(raw)) return [];
  const results: AdminActiveCartItemLead[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      continue;
    }
    const record = entry as Record<string, unknown>;
    results.push({
      ...parseSnapshotItemRecord(record),
      added_at: typeof record.added_at === 'string' ? record.added_at : null,
    });
  }
  return results;
}

export async function fetchAdminWhatsAppEnquiries(
  status?: WhatsAppEnquiryStatus | 'all' | null,
  limit = 100,
): Promise<AdminWhatsAppEnquiry[]> {
  const cleanStatus = !status || status === 'all' ? null : status;
  const { data, error } = await supabaseClient.rpc('admin_list_whatsapp_enquiries', {
    p_status: cleanStatus,
    p_limit: limit,
  });

  if (error) {
    throw new Error(error.message || 'Failed to load WhatsApp enquiries');
  }

  return (data ?? []).map((row) => ({
    id: row.id,
    enquiry_code: row.enquiry_code,
    cart_id: row.cart_id,
    user_id: row.user_id,
    guest_token: row.guest_token,
    source:
      row.source === 'product_page' ||
      row.source === 'cart_drawer' ||
      row.source === 'checkout'
        ? row.source
        : 'product_page',
    customer_name: row.customer_name,
    customer_phone: row.customer_phone,
    customer_note: row.customer_note,
    items_snapshot: parseSnapshotItems(row.items_snapshot),
    estimated_total: toFiniteNumber(row.estimated_total, 0),
    status:
      row.status === 'new' ||
      row.status === 'contacted' ||
      row.status === 'converted' ||
      row.status === 'closed'
        ? row.status
        : 'new',
    admin_notes: row.admin_notes,
    created_at: row.created_at,
    updated_at: row.updated_at,
  }));
}

export async function fetchAdminActiveCartLeads(
  limit = 100,
): Promise<AdminActiveCartLead[]> {
  const { data, error } = await supabaseClient.rpc('admin_list_active_cart_leads', {
    p_limit: limit,
  });

  if (error) {
    throw new Error(error.message || 'Failed to load live active carts');
  }

  return (data ?? []).map((row) => ({
    cart_id: row.cart_id,
    user_id: row.user_id,
    guest_token: row.guest_token,
    customer_name: row.customer_name,
    customer_phone: row.customer_phone,
    customer_email: row.customer_email,
    item_count: toFiniteNumber(row.item_count, 0),
    estimated_total: toFiniteNumber(row.estimated_total, 0),
    items: parseActiveCartItems(row.items),
    last_enquired_at: row.last_enquired_at,
    created_at: row.created_at,
    updated_at: row.updated_at,
  }));
}

export async function updateAdminWhatsAppEnquiry(
  enquiryId: string,
  status: WhatsAppEnquiryStatus,
  adminNotes?: string | null,
): Promise<boolean> {
  const { data, error } = await supabaseClient.rpc('admin_update_whatsapp_enquiry', {
    p_enquiry_id: enquiryId,
    p_status: status,
    p_admin_notes: adminNotes ?? null,
  });

  if (error) {
    throw new Error(error.message || 'Failed to update enquiry status');
  }

  return Boolean(data);
}
