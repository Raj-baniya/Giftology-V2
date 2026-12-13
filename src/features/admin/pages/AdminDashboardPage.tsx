import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Clock,
  FileImage,
  Gift,
  Headphones,
  ShoppingCart,
  RefreshCw,
  ArrowUpRight,
  AlertTriangle,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import { useAuth } from '@/app/providers';
import { Skeleton } from '@/design-system';
import { formatCountdown, formatINR } from '@/lib/formatters';
import { computeDispatchCutoffAlert } from '@/features/admin/lib/dispatchSla';
import { canAccessRoute } from '@/features/admin/lib/rbac';
import {
  createFallbackDashboardMetrics,
  fetchAdminDashboardMetrics,
  type DashboardSeriesPoint,
  type DashboardTimeframeDays,
} from '@/services/admin/adminDashboardService';

const TIMEFRAME_OPTIONS: readonly { days: DashboardTimeframeDays; label: string }[] = [
  { days: 7, label: '7d' },
  { days: 30, label: '30d' },
  { days: 90, label: '90d' },
];

function RevenueOrdersTrendChart({
  series,
  days,
}: {
  series: DashboardSeriesPoint[];
  days: DashboardTimeframeDays;
}) {
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);

  const chartStats = useMemo(() => {
    const safeSeries = series.length > 0 ? series : [];
    const maxRevenue = Math.max(...safeSeries.map((pt) => pt.revenue), 1);
    const totalRevenue = safeSeries.reduce((acc, pt) => acc + pt.revenue, 0);
    const totalOrders = safeSeries.reduce((acc, pt) => acc + pt.orders, 0);
    return { safeSeries, maxRevenue, totalRevenue, totalOrders };
  }, [series]);

  const { safeSeries, maxRevenue, totalRevenue, totalOrders } = chartStats;
  const activePoint =
    hoveredIndex !== null && safeSeries[hoveredIndex]
      ? safeSeries[hoveredIndex]
      : safeSeries[safeSeries.length - 1];

  const width = 760;
  const height = 220;
  const padX = 16;
  const padTop = 18;
  const padBottom = 26;
  const plotW = width - padX * 2;
  const plotH = height - padTop - padBottom;

  const points = safeSeries.map((pt, idx) => {
    const x =
      safeSeries.length > 1
        ? padX + (idx / (safeSeries.length - 1)) * plotW
        : padX + plotW / 2;
    const y = padTop + plotH - (pt.revenue / maxRevenue) * plotH;
    return { x, y, pt };
  });

  const linePath =
    points.length > 0
      ? points
          .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
          .join(' ')
      : '';

  const areaPath =
    points.length > 1
      ? `${linePath} L ${points[points.length - 1]!.x.toFixed(1)} ${(padTop + plotH).toFixed(1)} L ${points[0]!.x.toFixed(1)} ${(padTop + plotH).toFixed(1)} Z`
      : '';

  return (
    <section className="rounded-md border border-[#E2E8F0] bg-white p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <TrendingUp className="h-4 w-4 text-slate-500" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-[#0F172A]">
              Revenue & Order Velocity ({days}d IST)
            </h2>
          </div>
          <p className="text-xs text-slate-500 tabular-nums">
            Period Total: {formatINR(totalRevenue)} · {totalOrders} orders
          </p>
        </div>

        {activePoint && (
          <div className="rounded border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-1.5 text-right tabular-nums">
            <p className="text-[11px] font-medium text-slate-500">
              {activePoint.day}
            </p>
            <p className="text-xs font-semibold text-[#0F172A]">
              {formatINR(activePoint.revenue)} · {activePoint.orders} orders
            </p>
          </div>
        )}
      </div>

      {safeSeries.length === 0 ? (
        <div className="flex h-[220px] items-center justify-center rounded border border-dashed border-[#E2E8F0] bg-[#F8FAFC] text-xs text-slate-500">
          No trend data recorded in this window.
        </div>
      ) : (
        <div className="w-full overflow-hidden">
          <svg
            viewBox={`0 0 ${width} ${height}`}
            role="img"
            aria-label={`${days}-day revenue and order trend chart`}
            className="h-56 w-full select-none"
            onMouseLeave={() => setHoveredIndex(null)}
          >
            <defs>
              <linearGradient id="adminRevArea" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#0F172A" stopOpacity="0.18" />
                <stop offset="100%" stopColor="#0F172A" stopOpacity="0.01" />
              </linearGradient>
            </defs>

            {/* Horizontal grid lines */}
            {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
              const y = padTop + plotH * (1 - ratio);
              return (
                <line
                  key={ratio}
                  x1={padX}
                  x2={width - padX}
                  y1={y}
                  y2={y}
                  stroke="#E2E8F0"
                  strokeDasharray="3 3"
                  strokeWidth="1"
                />
              );
            })}

            {areaPath && <path d={areaPath} fill="url(#adminRevArea)" />}
            {linePath && (
              <path
                d={linePath}
                fill="none"
                stroke="#0F172A"
                strokeWidth="2"
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            )}

            {/* Hover hit zones + markers */}
            {points.map((p, idx) => {
              const colW = Math.max(plotW / Math.max(points.length, 1), 6);
              const isHighlighted = hoveredIndex === idx;
              return (
                <g key={p.pt.day}>
                  <rect
                    x={p.x - colW / 2}
                    y={padTop}
                    width={colW}
                    height={plotH}
                    fill="transparent"
                    onMouseEnter={() => setHoveredIndex(idx)}
                  />
                  {isHighlighted && (
                    <line
                      x1={p.x}
                      x2={p.x}
                      y1={padTop}
                      y2={padTop + plotH}
                      stroke="#94A3B8"
                      strokeDasharray="2 2"
                      strokeWidth="1"
                    />
                  )}
                  <circle
                    cx={p.x}
                    cy={p.y}
                    r={isHighlighted ? 4.5 : points.length <= 14 ? 3 : 0}
                    fill="#0F172A"
                    stroke="#FFFFFF"
                    strokeWidth="1.5"
                  />
                </g>
              );
            })}

            {/* Axis start/mid/end labels */}
            {safeSeries[0] && (
              <text
                x={padX}
                y={height - 6}
                fill="#64748B"
                fontSize="10"
                fontFamily="ui-monospace, SFMono-Regular, monospace"
              >
                {safeSeries[0].day}
              </text>
            )}
            {safeSeries[Math.floor(safeSeries.length / 2)] &&
              safeSeries.length > 2 && (
                <text
                  x={width / 2}
                  y={height - 6}
                  textAnchor="middle"
                  fill="#64748B"
                  fontSize="10"
                  fontFamily="ui-monospace, SFMono-Regular, monospace"
                >
                  {safeSeries[Math.floor(safeSeries.length / 2)]!.day}
                </text>
              )}
            {safeSeries[safeSeries.length - 1] && safeSeries.length > 1 && (
              <text
                x={width - padX}
                y={height - 6}
                textAnchor="end"
                fill="#64748B"
                fontSize="10"
                fontFamily="ui-monospace, SFMono-Regular, monospace"
              >
                {safeSeries[safeSeries.length - 1]!.day}
              </text>
            )}
          </svg>
        </div>
      )}
    </section>
  );
}

/**
 * Operational Command Dashboard prioritizing physical packing-desk SLAs,
 * personalization proofs, unclaimed addressless gifts, and revenue velocity.
 */
export function AdminDashboardPage() {
  const { role } = useAuth();
  const [timeframeDays, setTimeframeDays] = useState<DashboardTimeframeDays>(30);
  const [now, setNow] = useState<Date>(() => new Date());

  useEffect(() => {
    const intervalId = window.setInterval(() => {
      setNow(new Date());
    }, 1000);
    return () => {
      window.clearInterval(intervalId);
    };
  }, []);

  const slaAlert = useMemo(() => computeDispatchCutoffAlert(now), [now]);

  const { data, isLoading, isFetching, refetch } = useQuery({
    queryKey: ['admin', 'dashboard-metrics', timeframeDays],
    queryFn: () => fetchAdminDashboardMetrics(timeframeDays),
    staleTime: 30_000,
  });

  const metrics = data ?? createFallbackDashboardMetrics(timeframeDays);
  const canViewOrders = canAccessRoute(role, 'orders');
  const canViewSupport = canAccessRoute(role, 'support');

  return (
    <div className="space-y-5">
      {/* Page Header & Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-[#0F172A]">
            Operational Command Dashboard
          </h1>
          <p className="text-xs text-slate-500">
            Live IST workshop SLA triage, proof queues, and revenue metrics.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {metrics.isOfflineFallback && !isLoading && (
            <span className="inline-flex items-center rounded border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-medium text-amber-800">
              Offline / Local Fallback
            </span>
          )}

          <div
            role="group"
            aria-label="Analytics timeframe"
            className="inline-flex rounded-md border border-[#E2E8F0] bg-white p-0.5"
          >
            {TIMEFRAME_OPTIONS.map((opt) => {
              const active = timeframeDays === opt.days;
              return (
                <button
                  key={opt.days}
                  type="button"
                  onClick={() => setTimeframeDays(opt.days)}
                  aria-pressed={active}
                  className={[
                    'min-h-[34px] rounded px-3 text-xs font-medium transition-colors tabular-nums',
                    active
                      ? 'bg-[#0F172A] text-white'
                      : 'text-slate-600 hover:bg-[#F8FAFC] hover:text-[#0F172A]',
                  ].join(' ')}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => void refetch()}
            disabled={isFetching}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-md border border-[#E2E8F0] bg-white px-3 text-xs font-medium text-[#0F172A] transition-colors hover:bg-[#F8FAFC] disabled:opacity-60"
          >
            <RefreshCw
              className={['h-3.5 w-3.5', isFetching ? 'animate-spin' : ''].join(' ')}
              aria-hidden="true"
            />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Live IST Dispatch Cutoff SLA Banner */}
      <section
        aria-label="IST Dispatch Cutoff SLA Alert"
        className={[
          'flex flex-col gap-3 rounded-md border p-4 sm:flex-row sm:items-center sm:justify-between',
          slaAlert.isUrgent
            ? 'border-rose-300 bg-rose-50 text-rose-950'
            : 'border-[#E2E8F0] bg-white text-[#0F172A]',
        ].join(' ')}
      >
        <div className="flex items-start gap-3">
          <div
            className={[
              'flex h-10 w-10 shrink-0 items-center justify-center rounded-md border',
              slaAlert.isUrgent
                ? 'border-rose-300 bg-rose-100 text-rose-700'
                : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#0F172A]',
            ].join(' ')}
          >
            {slaAlert.isUrgent ? (
              <AlertTriangle className="h-5 w-5" aria-hidden="true" />
            ) : (
              <Clock className="h-5 w-5" aria-hidden="true" />
            )}
          </div>
          <div className="space-y-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Next Dispatch Cutoff
              </span>
              <span
                className={[
                  'rounded px-1.5 py-0.5 text-[11px] font-semibold',
                  slaAlert.isUrgent
                    ? 'bg-rose-600 text-white'
                    : 'bg-slate-100 text-slate-700',
                ].join(' ')}
              >
                {slaAlert.nextCutoffLabel}
              </span>
            </div>
            <p className="text-sm font-medium">{slaAlert.urgencyMessage}</p>
          </div>
        </div>

        <div className="flex items-center justify-between gap-4 sm:justify-end">
          <div className="text-left sm:text-right">
            <p className="text-[11px] uppercase tracking-wider text-slate-500">
              Time Remaining (IST)
            </p>
            <p
              className={[
                'text-2xl font-bold tracking-tight tabular-nums',
                slaAlert.isUrgent ? 'text-rose-700' : 'text-[#0F172A]',
              ].join(' ')}
            >
              {formatCountdown(slaAlert.secondsRemaining)}
            </p>
          </div>

          {canViewOrders && (
            <Link
              to="/admin/orders?tab=ready-to-pack"
              className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-md bg-[#0F172A] px-3.5 text-xs font-medium text-white transition-colors hover:bg-slate-800"
            >
              <span>Pack Queue</span>
              <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          )}
        </div>
      </section>

      {/* Real-Time Workshop Triage Cards */}
      <section aria-label="Operational bottlenecks" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-md border border-[#E2E8F0] bg-white p-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">
              Pending Proofs
            </span>
            <FileImage className="h-4 w-4 text-slate-400" aria-hidden="true" />
          </div>
          {isLoading ? (
            <Skeleton className="h-8 w-16 bg-slate-200" />
          ) : (
            <p className="text-2xl font-semibold text-[#0F172A] tabular-nums">
              {metrics.pending_proofs_count}
            </p>
          )}
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-500">Awaiting studio sign-off</span>
            {canViewOrders && (
              <Link
                to="/admin/orders?tab=proofs"
                className="font-medium text-[#0F172A] hover:underline"
              >
                Review →
              </Link>
            )}
          </div>
        </div>

        <div
          className={[
            'rounded-md border p-4 space-y-3',
            metrics.unclaimed_gifts_overdue_48h > 0
              ? 'border-amber-300 bg-amber-50/40'
              : 'border-[#E2E8F0] bg-white',
          ].join(' ')}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">
              Unclaimed Addressless Gifts
            </span>
            <Gift className="h-4 w-4 text-slate-400" aria-hidden="true" />
          </div>
          {isLoading ? (
            <Skeleton className="h-8 w-20 bg-slate-200" />
          ) : (
            <div className="flex items-baseline gap-2">
              <p className="text-2xl font-semibold text-[#0F172A] tabular-nums">
                {metrics.unclaimed_gifts_count}
              </p>
              {metrics.unclaimed_gifts_overdue_48h > 0 && (
                <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-semibold text-amber-800 tabular-nums">
                  {metrics.unclaimed_gifts_overdue_48h} &gt;48h
                </span>
              )}
            </div>
          )}
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-500">Pending recipient address</span>
            {canViewOrders && (
              <Link
                to="/admin/orders?tab=claims"
                className="font-medium text-[#0F172A] hover:underline"
              >
                Claims →
              </Link>
            )}
          </div>
        </div>

        <div className="rounded-md border border-[#E2E8F0] bg-white p-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">
              Support Escalations
            </span>
            <Headphones className="h-4 w-4 text-slate-400" aria-hidden="true" />
          </div>
          {isLoading ? (
            <Skeleton className="h-8 w-16 bg-slate-200" />
          ) : (
            <p className="text-2xl font-semibold text-[#0F172A] tabular-nums">
              {metrics.pending_support_escalations_count}
            </p>
          )}
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-500">Awaiting owner reply</span>
            {canViewSupport && (
              <Link
                to="/admin/support"
                className="font-medium text-[#0F172A] hover:underline"
              >
                Inbox →
              </Link>
            )}
          </div>
        </div>

        <div className="rounded-md border border-[#E2E8F0] bg-white p-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">
              Recovered Abandoned Carts
            </span>
            <ShoppingCart className="h-4 w-4 text-slate-400" aria-hidden="true" />
          </div>
          {isLoading ? (
            <Skeleton className="h-8 w-16 bg-slate-200" />
          ) : (
            <p className="text-2xl font-semibold text-[#0F172A] tabular-nums">
              {metrics.abandoned_cart_recovery_count}
            </p>
          )}
          <p className="text-xs text-slate-500 tabular-nums">
            Converted in {timeframeDays}d window
          </p>
        </div>
      </section>

      {/* Core Financial & Conversion KPIs (Today IST) */}
      <section aria-label="Financial performance" className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <div className="rounded-md border border-[#E2E8F0] bg-white p-4 space-y-1">
          <p className="text-xs font-medium text-slate-500">
            Today Gross Revenue
          </p>
          {isLoading ? (
            <Skeleton className="h-7 w-28 bg-slate-200" />
          ) : (
            <p className="text-xl font-semibold text-[#0F172A] tabular-nums">
              {formatINR(metrics.gross_revenue)}
            </p>
          )}
        </div>

        <div className="rounded-md border border-[#E2E8F0] bg-white p-4 space-y-1">
          <p className="text-xs font-medium text-slate-500">
            Today Net Revenue
          </p>
          {isLoading ? (
            <Skeleton className="h-7 w-28 bg-slate-200" />
          ) : (
            <p className="text-xl font-semibold text-[#0F172A] tabular-nums">
              {formatINR(metrics.net_revenue)}
            </p>
          )}
        </div>

        <div className="rounded-md border border-[#E2E8F0] bg-white p-4 space-y-1">
          <p className="text-xs font-medium text-slate-500">Today Orders</p>
          {isLoading ? (
            <Skeleton className="h-7 w-16 bg-slate-200" />
          ) : (
            <p className="text-xl font-semibold text-[#0F172A] tabular-nums">
              {metrics.orders_count}
            </p>
          )}
        </div>

        <div className="rounded-md border border-[#E2E8F0] bg-white p-4 space-y-1">
          <p className="text-xs font-medium text-slate-500">
            Average Order Value
          </p>
          {isLoading ? (
            <Skeleton className="h-7 w-24 bg-slate-200" />
          ) : (
            <p className="text-xl font-semibold text-[#0F172A] tabular-nums">
              {formatINR(metrics.aov)}
            </p>
          )}
        </div>

        <div className="rounded-md border border-[#E2E8F0] bg-white p-4 space-y-1">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-slate-500">
              Gift Finder Attribution
            </p>
            <Sparkles className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
          </div>
          {isLoading ? (
            <Skeleton className="h-7 w-20 bg-slate-200" />
          ) : (
            <div>
              <p className="text-xl font-semibold text-[#0F172A] tabular-nums">
                {metrics.gift_finder_conversion.rate_pct.toFixed(1)}%
              </p>
              <p className="text-[11px] text-slate-500 tabular-nums">
                {metrics.gift_finder_conversion.attributed_orders} /{' '}
                {metrics.gift_finder_conversion.total_orders} orders ({timeframeDays}d)
              </p>
            </div>
          )}
        </div>
      </section>

      {/* Revenue & Orders Trend Chart */}
      {isLoading ? (
        <Skeleton className="h-72 w-full bg-slate-200" />
      ) : (
        <RevenueOrdersTrendChart series={metrics.series} days={timeframeDays} />
      )}

      {/* Merchandising Attribution Tables */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <section className="lg:col-span-2 rounded-md border border-[#E2E8F0] bg-white overflow-hidden">
          <div className="border-b border-[#E2E8F0] px-4 py-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#0F172A]">
              Top Performing Products ({timeframeDays}d)
            </h2>
            <span className="text-[11px] font-medium text-slate-500">
              By Revenue
            </span>
          </div>
          <div className="max-h-80 overflow-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="sticky top-0 bg-[#F8FAFC] text-[11px] font-semibold uppercase tracking-wider text-slate-500 border-b border-[#E2E8F0]">
                <tr>
                  <th scope="col" className="px-4 py-2.5">
                    Product
                  </th>
                  <th scope="col" className="px-4 py-2.5 text-right">
                    Units
                  </th>
                  <th scope="col" className="px-4 py-2.5 text-right">
                    Revenue
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {metrics.top_products.length === 0 ? (
                  <tr>
                    <td
                      colSpan={3}
                      className="px-4 py-8 text-center text-slate-500"
                    >
                      No product sales recorded in the last {timeframeDays} days.
                    </td>
                  </tr>
                ) : (
                  metrics.top_products.map((prod) => (
                    <tr key={prod.product_id} className="hover:bg-[#F8FAFC]">
                      <td className="px-4 py-2.5 font-medium text-[#0F172A]">
                        {prod.title}
                      </td>
                      <td className="px-4 py-2.5 text-right text-slate-600 tabular-nums">
                        {prod.units_sold}
                      </td>
                      <td className="px-4 py-2.5 text-right font-semibold text-[#0F172A] tabular-nums">
                        {formatINR(prod.revenue)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>

        <section className="rounded-md border border-[#E2E8F0] bg-white overflow-hidden">
          <div className="border-b border-[#E2E8F0] px-4 py-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#0F172A]">
              Trending Occasions ({timeframeDays}d)
            </h2>
            <span className="text-[11px] font-medium text-slate-500">
              Units Tagged
            </span>
          </div>
          <div className="max-h-80 overflow-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="sticky top-0 bg-[#F8FAFC] text-[11px] font-semibold uppercase tracking-wider text-slate-500 border-b border-[#E2E8F0]">
                <tr>
                  <th scope="col" className="px-4 py-2.5">
                    Occasion
                  </th>
                  <th scope="col" className="px-4 py-2.5 text-right">
                    Count
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {metrics.top_occasions.length === 0 ? (
                  <tr>
                    <td
                      colSpan={2}
                      className="px-4 py-8 text-center text-slate-500"
                    >
                      No occasion tags attributed yet.
                    </td>
                  </tr>
                ) : (
                  metrics.top_occasions.map((occ) => (
                    <tr key={occ.occasion} className="hover:bg-[#F8FAFC]">
                      <td className="px-4 py-2.5 font-medium text-[#0F172A]">
                        {occ.occasion}
                      </td>
                      <td className="px-4 py-2.5 text-right font-semibold text-[#0F172A] tabular-nums">
                        {occ.count}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}
