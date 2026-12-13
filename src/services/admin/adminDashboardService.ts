import { supabaseClient } from '@/services/supabaseClient';

export type DashboardTimeframeDays = 7 | 30 | 90;

export interface DashboardSeriesPoint {
  day: string;
  revenue: number;
  orders: number;
}

export interface DashboardTopProduct {
  product_id: string;
  title: string;
  units_sold: number;
  revenue: number;
}

export interface DashboardTopOccasion {
  occasion: string;
  count: number;
}

export interface GiftFinderConversionMetrics {
  rate_pct: number;
  attributed_orders: number;
  total_orders: number;
}

export interface AdminDashboardMetrics {
  gross_revenue: number;
  net_revenue: number;
  orders_count: number;
  aov: number;
  abandoned_cart_recovery_count: number;
  pending_proofs_count: number;
  unclaimed_gifts_count: number;
  unclaimed_gifts_overdue_48h: number;
  pending_support_escalations_count: number;
  series: DashboardSeriesPoint[];
  top_products: DashboardTopProduct[];
  top_occasions: DashboardTopOccasion[];
  gift_finder_conversion: GiftFinderConversionMetrics;
  isOfflineFallback: boolean;
}

type UntypedRpcClient = {
  rpc: (
    fn: string,
    args?: Record<string, unknown>
  ) => Promise<{ data: unknown; error: { message: string; code?: string } | null }>;
};

function toNumber(value: unknown, fallback = 0): number {
  const num = Number(value);
  return Number.isFinite(num) ? num : fallback;
}

function buildEmptySeries(days: number): DashboardSeriesPoint[] {
  const istOffsetMs = 330 * 60 * 1000;
  const nowIst = new Date(Date.now() + istOffsetMs);
  const points: DashboardSeriesPoint[] = [];

  for (let i = days - 1; i >= 0; i -= 1) {
    const d = new Date(nowIst.getTime() - i * 86400 * 1000);
    const yyyy = d.getUTCFullYear();
    const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(d.getUTCDate()).padStart(2, '0');
    points.push({
      day: `${yyyy}-${mm}-${dd}`,
      revenue: 0,
      orders: 0,
    });
  }

  return points;
}

export function createFallbackDashboardMetrics(
  days: DashboardTimeframeDays
): AdminDashboardMetrics {
  return {
    gross_revenue: 0,
    net_revenue: 0,
    orders_count: 0,
    aov: 0,
    abandoned_cart_recovery_count: 0,
    pending_proofs_count: 0,
    unclaimed_gifts_count: 0,
    unclaimed_gifts_overdue_48h: 0,
    pending_support_escalations_count: 0,
    series: buildEmptySeries(days),
    top_products: [],
    top_occasions: [],
    gift_finder_conversion: {
      rate_pct: 0,
      attributed_orders: 0,
      total_orders: 0,
    },
    isOfflineFallback: true,
  };
}

function parseSeries(raw: unknown): DashboardSeriesPoint[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((entry): DashboardSeriesPoint | null => {
      if (!entry || typeof entry !== 'object') return null;
      const row = entry as Record<string, unknown>;
      const day = typeof row.day === 'string' ? row.day : '';
      if (!day) return null;
      return {
        day,
        revenue: toNumber(row.revenue),
        orders: Math.max(0, Math.round(toNumber(row.orders))),
      };
    })
    .filter((item): item is DashboardSeriesPoint => item !== null);
}

function parseTopProducts(raw: unknown): DashboardTopProduct[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((entry): DashboardTopProduct | null => {
      if (!entry || typeof entry !== 'object') return null;
      const row = entry as Record<string, unknown>;
      const productId = typeof row.product_id === 'string' ? row.product_id : '';
      const title = typeof row.title === 'string' ? row.title : '';
      if (!productId || !title) return null;
      return {
        product_id: productId,
        title,
        units_sold: Math.max(0, Math.round(toNumber(row.units_sold))),
        revenue: toNumber(row.revenue),
      };
    })
    .filter((item): item is DashboardTopProduct => item !== null);
}

function parseTopOccasions(raw: unknown): DashboardTopOccasion[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((entry): DashboardTopOccasion | null => {
      if (!entry || typeof entry !== 'object') return null;
      const row = entry as Record<string, unknown>;
      const occasion = typeof row.occasion === 'string' ? row.occasion : '';
      if (!occasion) return null;
      return {
        occasion,
        count: Math.max(0, Math.round(toNumber(row.count))),
      };
    })
    .filter((item): item is DashboardTopOccasion => item !== null);
}

function parseGiftFinderConversion(raw: unknown): GiftFinderConversionMetrics {
  if (typeof raw === 'number') {
    return {
      rate_pct: toNumber(raw),
      attributed_orders: 0,
      total_orders: 0,
    };
  }
  if (!raw || typeof raw !== 'object') {
    return { rate_pct: 0, attributed_orders: 0, total_orders: 0 };
  }
  const obj = raw as Record<string, unknown>;
  return {
    rate_pct: toNumber(obj.rate_pct),
    attributed_orders: Math.max(0, Math.round(toNumber(obj.attributed_orders))),
    total_orders: Math.max(0, Math.round(toNumber(obj.total_orders))),
  };
}

/**
 * Fetches live operational command dashboard metrics from `admin_get_dashboard_metrics(p_days)`.
 * Gracefully degrades to a zeroed offline shape when Supabase is unreachable or unconfigured.
 */
export async function fetchAdminDashboardMetrics(
  days: DashboardTimeframeDays = 30
): Promise<AdminDashboardMetrics> {
  try {
    const rpcClient = supabaseClient as unknown as UntypedRpcClient;
    const { data, error } = await rpcClient.rpc('admin_get_dashboard_metrics', {
      p_days: days,
    });

    if (error || !data || typeof data !== 'object') {
      return createFallbackDashboardMetrics(days);
    }

    const row = data as Record<string, unknown>;
    const parsedSeries = parseSeries(row.series);

    return {
      gross_revenue: toNumber(row.gross_revenue),
      net_revenue: toNumber(row.net_revenue),
      orders_count: Math.max(0, Math.round(toNumber(row.orders_count))),
      aov: toNumber(row.aov),
      abandoned_cart_recovery_count: Math.max(
        0,
        Math.round(toNumber(row.abandoned_cart_recovery_count))
      ),
      pending_proofs_count: Math.max(0, Math.round(toNumber(row.pending_proofs_count))),
      unclaimed_gifts_count: Math.max(0, Math.round(toNumber(row.unclaimed_gifts_count))),
      unclaimed_gifts_overdue_48h: Math.max(
        0,
        Math.round(toNumber(row.unclaimed_gifts_overdue_48h))
      ),
      pending_support_escalations_count: Math.max(
        0,
        Math.round(toNumber(row.pending_support_escalations_count))
      ),
      series: parsedSeries.length > 0 ? parsedSeries : buildEmptySeries(days),
      top_products: parseTopProducts(row.top_products),
      top_occasions: parseTopOccasions(row.top_occasions),
      gift_finder_conversion: parseGiftFinderConversion(row.gift_finder_conversion),
      isOfflineFallback: false,
    };
  } catch {
    return createFallbackDashboardMetrics(days);
  }
}
