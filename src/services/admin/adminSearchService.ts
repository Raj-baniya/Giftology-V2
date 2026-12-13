import { supabaseClient } from '@/services/supabaseClient';

export interface AdminSearchOrderHit {
  id: string;
  order_number: string;
  status: string;
  fulfillment_status: string;
  total_amount: number;
  phone: string | null;
  created_at: string;
}

export interface AdminSearchSkuHit {
  variant_id: string;
  product_id: string;
  sku: string;
  label: string;
  product_title: string;
  price: number;
  is_available: boolean;
}

export interface AdminSearchShipmentHit {
  id: string;
  order_id: string;
  order_number: string;
  awb_code: string;
  courier_name: string | null;
  status: string;
}

export interface AdminSearchTicketHit {
  id: string;
  ticket_code: string;
  status: string;
  customer_name: string | null;
  customer_phone: string | null;
  ai_summary: string | null;
  updated_at: string;
}

export interface AdminGlobalSearchResult {
  orders: AdminSearchOrderHit[];
  skus: AdminSearchSkuHit[];
  shipments: AdminSearchShipmentHit[];
  tickets: AdminSearchTicketHit[];
}

type UntypedRpcClient = {
  rpc: (
    fn: string,
    args?: Record<string, unknown>
  ) => Promise<{ data: unknown; error: { message: string; code?: string } | null }>;
};

const EMPTY_SEARCH_RESULT: AdminGlobalSearchResult = {
  orders: [],
  skus: [],
  shipments: [],
  tickets: [],
};

function parseOrders(raw: unknown): AdminSearchOrderHit[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((entry): AdminSearchOrderHit | null => {
      if (!entry || typeof entry !== 'object') return null;
      const row = entry as Record<string, unknown>;
      if (typeof row.id !== 'string' || typeof row.order_number !== 'string') {
        return null;
      }
      return {
        id: row.id,
        order_number: row.order_number,
        status: String(row.status ?? 'pending_payment'),
        fulfillment_status: String(row.fulfillment_status ?? 'pending'),
        total_amount: Number(row.total_amount ?? 0),
        phone: typeof row.phone === 'string' ? row.phone : null,
        created_at: String(row.created_at ?? ''),
      };
    })
    .filter((item): item is AdminSearchOrderHit => item !== null);
}

function parseSkus(raw: unknown): AdminSearchSkuHit[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((entry): AdminSearchSkuHit | null => {
      if (!entry || typeof entry !== 'object') return null;
      const row = entry as Record<string, unknown>;
      if (
        typeof row.variant_id !== 'string' ||
        typeof row.product_id !== 'string' ||
        typeof row.sku !== 'string'
      ) {
        return null;
      }
      return {
        variant_id: row.variant_id,
        product_id: row.product_id,
        sku: row.sku,
        label: String(row.label ?? 'Standard'),
        product_title: String(row.product_title ?? ''),
        price: Number(row.price ?? 0),
        is_available: Boolean(row.is_available),
      };
    })
    .filter((item): item is AdminSearchSkuHit => item !== null);
}

function parseShipments(raw: unknown): AdminSearchShipmentHit[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((entry): AdminSearchShipmentHit | null => {
      if (!entry || typeof entry !== 'object') return null;
      const row = entry as Record<string, unknown>;
      if (
        typeof row.id !== 'string' ||
        typeof row.order_id !== 'string' ||
        typeof row.awb_code !== 'string'
      ) {
        return null;
      }
      return {
        id: row.id,
        order_id: row.order_id,
        order_number: String(row.order_number ?? ''),
        awb_code: row.awb_code,
        courier_name: typeof row.courier_name === 'string' ? row.courier_name : null,
        status: String(row.status ?? 'pending'),
      };
    })
    .filter((item): item is AdminSearchShipmentHit => item !== null);
}

function parseTickets(raw: unknown): AdminSearchTicketHit[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((entry): AdminSearchTicketHit | null => {
      if (!entry || typeof entry !== 'object') return null;
      const row = entry as Record<string, unknown>;
      if (typeof row.id !== 'string' || typeof row.ticket_code !== 'string') {
        return null;
      }
      return {
        id: row.id,
        ticket_code: row.ticket_code,
        status: String(row.status ?? 'ai_handling'),
        customer_name: typeof row.customer_name === 'string' ? row.customer_name : null,
        customer_phone: typeof row.customer_phone === 'string' ? row.customer_phone : null,
        ai_summary: typeof row.ai_summary === 'string' ? row.ai_summary : null,
        updated_at: String(row.updated_at ?? ''),
      };
    })
    .filter((item): item is AdminSearchTicketHit => item !== null);
}

/**
 * Queries `admin_global_search(p_query)` across order numbers, phone numbers,
 * variant SKUs, Shiprocket AWBs, and support tickets.
 */
export async function searchAdminEntities(
  query: string
): Promise<AdminGlobalSearchResult> {
  const cleanQuery = query.trim();
  if (cleanQuery.length < 2) {
    return EMPTY_SEARCH_RESULT;
  }

  try {
    const rpcClient = supabaseClient as unknown as UntypedRpcClient;
    const { data, error } = await rpcClient.rpc('admin_global_search', {
      p_query: cleanQuery,
    });

    if (error || !data || typeof data !== 'object') {
      return EMPTY_SEARCH_RESULT;
    }

    const row = data as Record<string, unknown>;
    return {
      orders: parseOrders(row.orders),
      skus: parseSkus(row.skus),
      shipments: parseShipments(row.shipments),
      tickets: parseTickets(row.tickets),
    };
  } catch {
    return EMPTY_SEARCH_RESULT;
  }
}
