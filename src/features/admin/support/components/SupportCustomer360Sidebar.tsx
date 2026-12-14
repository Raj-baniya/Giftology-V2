import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Check,
  Copy,
  ExternalLink,
  Gift,
  Mail,
  Package,
  Phone,
  ShieldAlert,
  ShoppingBag,
  Sparkles,
  User,
} from 'lucide-react';
import { useToast } from '@/app/providers';
import { Skeleton } from '@/design-system';
import { formatINR } from '@/lib/formatters';
import {
  looksMaskedPii,
  type AdminSupportConversation,
  type AdminSupportCustomer360,
} from '@/services/admin/adminSupportService';

export interface SupportCustomer360SidebarProps {
  customer360: AdminSupportCustomer360 | null;
  conversation: AdminSupportConversation | null;
  isLoading?: boolean;
}

function formatShortDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function formatOrderStatus(status: string): string {
  return status.replace(/_/g, ' ');
}

export function SupportCustomer360Sidebar({
  customer360,
  conversation,
  isLoading = false,
}: SupportCustomer360SidebarProps) {
  const { showToast } = useToast();
  const [copiedField, setCopiedField] = useState<'email' | 'phone' | null>(
    null,
  );

  const handleCopy = async (field: 'email' | 'phone', value: string | null) => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(field);
      showToast({
        title: `${field === 'email' ? 'Email' : 'Phone'} copied`,
        variant: 'success',
        durationMs: 2000,
      });
      window.setTimeout(() => {
        setCopiedField((prev) => (prev === field ? null : prev));
      }, 1800);
    } catch {
      showToast({
        title: 'Clipboard copy unavailable',
        description: 'Copy directly from the field text.',
        variant: 'error',
      });
    }
  };

  if (!conversation) {
    return (
      <aside
        aria-label="Customer 360 sidebar"
        className="flex h-full flex-col items-center justify-center rounded-sm border border-[#E2E8F0] bg-[#F8FAFC] p-6 text-center"
      >
        <User className="h-8 w-8 text-slate-300" aria-hidden="true" />
        <p className="mt-2 text-sm font-semibold text-[#0F172A]">
          Customer 360
        </p>
        <p className="mt-1 text-xs text-slate-500">
          Select a ticket from the triage queue to inspect customer LTV, contact
          details, and order history.
        </p>
      </aside>
    );
  }

  if (isLoading && !customer360) {
    return (
      <aside
        aria-label="Customer 360 sidebar"
        className="space-y-3 rounded-sm border border-[#E2E8F0] bg-[#F8FAFC] p-3.5"
      >
        <Skeleton className="h-5 w-32 bg-slate-200" />
        <Skeleton className="h-20 w-full bg-slate-200" />
        <div className="grid grid-cols-2 gap-2">
          <Skeleton className="h-16 w-full bg-slate-200" />
          <Skeleton className="h-16 w-full bg-slate-200" />
        </div>
        <Skeleton className="h-32 w-full bg-slate-200" />
      </aside>
    );
  }

  const displayName =
    customer360?.customer_name ||
    conversation.customer_name ||
    `Guest · ${conversation.guest_token.slice(0, 6).toUpperCase()}`;
  const displayEmail =
    customer360?.customer_email ?? conversation.customer_email;
  const displayPhone =
    customer360?.customer_phone ?? conversation.customer_phone;
  const isPiiMasked =
    Boolean(customer360?.is_pii_masked) ||
    looksMaskedPii(displayEmail) ||
    looksMaskedPii(displayPhone);

  const ltv = customer360?.ltv ?? 0;
  const totalOrders = customer360?.total_orders ?? 0;
  const selfOrders = customer360?.self_orders ?? 0;
  const giftOrders = customer360?.gift_orders ?? 0;
  const loyaltyPoints = customer360?.loyalty_points_balance ?? null;
  const contextProduct = customer360?.context_product ?? null;
  const contextOrder = customer360?.context_order ?? null;
  const recentOrders = customer360?.recent_orders ?? [];

  return (
    <aside
      aria-label="Customer 360 intelligence"
      className="flex h-full flex-col overflow-y-auto rounded-sm border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 space-y-3.5"
    >
      {/* Identity & Contact Card */}
      <section className="rounded-sm border border-[#E2E8F0] bg-white p-3 space-y-2.5">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              Customer 360
            </p>
            <h2 className="mt-0.5 truncate text-sm font-bold text-[#0F172A]">
              {displayName}
            </h2>
            <p className="text-[11px] text-slate-500">
              {customer360?.customer_id ? 'Registered Profile' : 'Guest Session'}
            </p>
          </div>
          {loyaltyPoints !== null && (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-sm border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-amber-900">
              <Sparkles className="h-3 w-3" aria-hidden="true" />
              <span>{loyaltyPoints} pts</span>
            </span>
          )}
        </div>

        {/* Email & Phone with 1-click Copy */}
        <div className="space-y-1.5 pt-1 border-t border-[#E2E8F0]">
          <div className="flex items-center justify-between gap-2 rounded-sm bg-[#F8FAFC] px-2.5 py-1.5 border border-[#E2E8F0]">
            <div className="flex min-w-0 items-center gap-2">
              <Mail
                className="h-3.5 w-3.5 shrink-0 text-slate-400"
                aria-hidden="true"
              />
              <span className="truncate text-xs text-[#0F172A]">
                {displayEmail || 'No email on file'}
              </span>
            </div>
            {displayEmail && (
              <button
                type="button"
                onClick={() => void handleCopy('email', displayEmail)}
                aria-label="Copy customer email"
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-sm border border-[#E2E8F0] bg-white text-slate-600 hover:bg-slate-100 hover:text-[#0F172A]"
              >
                {copiedField === 'email' ? (
                  <Check
                    className="h-3.5 w-3.5 text-emerald-600"
                    aria-hidden="true"
                  />
                ) : (
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                )}
              </button>
            )}
          </div>

          <div className="flex items-center justify-between gap-2 rounded-sm bg-[#F8FAFC] px-2.5 py-1.5 border border-[#E2E8F0]">
            <div className="flex min-w-0 items-center gap-2">
              <Phone
                className="h-3.5 w-3.5 shrink-0 text-slate-400"
                aria-hidden="true"
              />
              <span className="truncate text-xs tabular-nums text-[#0F172A]">
                {displayPhone || 'No phone on file'}
              </span>
            </div>
            {displayPhone && (
              <button
                type="button"
                onClick={() => void handleCopy('phone', displayPhone)}
                aria-label="Copy customer phone"
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-sm border border-[#E2E8F0] bg-white text-slate-600 hover:bg-slate-100 hover:text-[#0F172A]"
              >
                {copiedField === 'phone' ? (
                  <Check
                    className="h-3.5 w-3.5 text-emerald-600"
                    aria-hidden="true"
                  />
                ) : (
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                )}
              </button>
            )}
          </div>
        </div>

        {isPiiMasked && (
          <div className="flex items-start gap-2 rounded-sm border border-amber-200 bg-amber-50 px-2.5 py-2 text-[11px] text-amber-900">
            <ShieldAlert
              className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700"
              aria-hidden="true"
            />
            <span>
              Customer PII is masked for your staff role. Full contact details
              are restricted to Super Admin / authorized unmasking.
            </span>
          </div>
        )}
      </section>

      {/* LTV & Order Breakdown */}
      <section className="grid grid-cols-2 gap-2">
        <div className="rounded-sm border border-[#E2E8F0] bg-white p-2.5">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
            Customer LTV
          </p>
          <p className="mt-1 text-base font-bold tabular-nums text-[#0F172A]">
            {formatINR(ltv)}
          </p>
        </div>

        <div className="rounded-sm border border-[#E2E8F0] bg-white p-2.5">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
            Total Orders
          </p>
          <p className="mt-1 text-base font-bold tabular-nums text-[#0F172A]">
            {totalOrders}
          </p>
        </div>

        <div className="col-span-2 rounded-sm border border-[#E2E8F0] bg-white p-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs text-slate-600">
            <ShoppingBag className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
            <span>Self Orders:</span>
            <strong className="tabular-nums text-[#0F172A]">{selfOrders}</strong>
          </div>
          <span className="text-slate-300" aria-hidden="true">
            |
          </span>
          <div className="flex items-center gap-1.5 text-xs text-slate-600">
            <Gift className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
            <span>Gift Orders:</span>
            <strong className="tabular-nums text-[#0F172A]">{giftOrders}</strong>
          </div>
        </div>
      </section>

      {/* Linked Context Product / Order */}
      {(contextProduct || contextOrder) && (
        <section className="rounded-sm border border-[#E2E8F0] bg-white p-3 space-y-2.5">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
            Conversation Context
          </p>

          {contextProduct && (
            <div className="flex items-center gap-2.5 rounded-sm border border-[#E2E8F0] bg-[#F8FAFC] p-2">
              {contextProduct.image_url ? (
                <img
                  src={contextProduct.image_url}
                  alt={contextProduct.title}
                  className="h-10 w-10 shrink-0 rounded-sm border border-[#E2E8F0] object-cover"
                />
              ) : (
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-sm border border-[#E2E8F0] bg-white text-slate-400">
                  <Package className="h-4 w-4" aria-hidden="true" />
                </div>
              )}
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-semibold text-[#0F172A]">
                  {contextProduct.title}
                </p>
                <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                  <span className="truncate">
                    {contextProduct.same_day_eligible
                      ? 'Same-day eligible'
                      : contextProduct.delivery_sla_days
                        ? `${contextProduct.delivery_sla_days}-day SLA`
                        : contextProduct.slug}
                  </span>
                  {contextProduct.base_price !== null && (
                    <span className="font-semibold tabular-nums text-[#0F172A]">
                      {formatINR(contextProduct.base_price)}
                    </span>
                  )}
                </div>
              </div>
            </div>
          )}

          {contextOrder && (
            <div className="rounded-sm border border-[#E2E8F0] bg-[#F8FAFC] p-2.5 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-xs font-bold tabular-nums text-[#0F172A]">
                  #{contextOrder.order_number}
                </span>
                <span className="font-semibold text-xs tabular-nums text-[#0F172A]">
                  {formatINR(contextOrder.total_amount)}
                </span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1">
                  <span className="rounded-sm border border-[#E2E8F0] bg-white px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-700">
                    {formatOrderStatus(contextOrder.status)}
                  </span>
                  {contextOrder.fulfillment_status && (
                    <span className="rounded-sm border border-sky-200 bg-sky-50 px-1.5 py-0.5 text-[10px] font-medium capitalize text-sky-800">
                      {formatOrderStatus(contextOrder.fulfillment_status)}
                    </span>
                  )}
                </div>
                <Link
                  to={`/admin/orders?q=${encodeURIComponent(contextOrder.order_number)}`}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0F172A] hover:underline"
                >
                  <span>Inspect Order</span>
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </Link>
              </div>
            </div>
          )}
        </section>
      )}

      {/* Recent 5 Orders Mini Timeline */}
      <section className="rounded-sm border border-[#E2E8F0] bg-white p-3 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
            Recent Orders (Last 5)
          </p>
          <Link
            to="/admin/orders"
            className="text-[11px] font-semibold text-slate-600 hover:text-[#0F172A] hover:underline"
          >
            All Orders
          </Link>
        </div>

        {recentOrders.length === 0 ? (
          <p className="rounded-sm border border-dashed border-[#E2E8F0] bg-[#F8FAFC] px-3 py-4 text-center text-xs text-slate-500">
            No order history linked to this customer yet.
          </p>
        ) : (
          <ol className="space-y-2">
            {recentOrders.slice(0, 5).map((order) => (
              <li
                key={order.id}
                className="rounded-sm border border-[#E2E8F0] bg-[#F8FAFC] p-2.5 space-y-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <Link
                    to={`/admin/orders?q=${encodeURIComponent(order.order_number)}`}
                    className="inline-flex items-center gap-1 font-mono text-xs font-bold tabular-nums text-[#0F172A] hover:underline"
                  >
                    <span>#{order.order_number}</span>
                    <ExternalLink className="h-3 w-3 text-slate-400" aria-hidden="true" />
                  </Link>
                  <span className="text-xs font-bold tabular-nums text-[#0F172A]">
                    {formatINR(order.total_amount)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                  <div className="flex flex-wrap items-center gap-1">
                    <span className="rounded-sm border border-[#E2E8F0] bg-white px-1.5 py-0.5 text-[10px] font-medium capitalize text-slate-700">
                      {formatOrderStatus(order.status)}
                    </span>
                    {order.fulfillment_status && (
                      <span className="rounded-sm border border-sky-200 bg-sky-50 px-1.5 py-0.5 text-[10px] font-medium capitalize text-sky-800">
                        {formatOrderStatus(order.fulfillment_status)}
                      </span>
                    )}
                    {order.payment_status && (
                      <span className="rounded-sm border border-slate-200 bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium capitalize text-slate-600">
                        {formatOrderStatus(order.payment_status)}
                      </span>
                    )}
                    {order.is_gift && (
                      <span className="inline-flex items-center gap-0.5 rounded-sm border border-rose-200 bg-rose-50 px-1.5 py-0.5 text-[10px] font-medium text-rose-700">
                        <Gift className="h-2.5 w-2.5" aria-hidden="true" />
                        Gift
                      </span>
                    )}
                  </div>
                  <span className="shrink-0 tabular-nums">
                    {formatShortDate(order.created_at)}
                  </span>
                </div>
              </li>
            ))}
          </ol>
        )}
      </section>
    </aside>
  );
}
