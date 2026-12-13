import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  Percent,
  Plus,
  Search,
  Tag,
  Trash2,
  Truck,
} from 'lucide-react';
import { Badge, Button, Input, Modal, Skeleton } from '@/design-system';
import { formatINR } from '@/lib/formatters';
import { useAuth } from '@/app/providers/AuthProvider';
import { useToast } from '@/app/providers/ToastProvider';
import {
  deleteCoupon,
  fetchAdminCoupons,
  toggleCouponActive,
  upsertCoupon,
  type AdminCoupon,
  type CouponDiscountType,
} from '@/services/admin/adminCrmService';

function toDatetimeLocalValue(iso: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const offsetMs = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offsetMs).toISOString().slice(0, 16);
}

function fromDatetimeLocalValue(local: string): string | null {
  if (!local.trim()) return null;
  const date = new Date(local);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString();
}

export function AdminMarketingPage() {
  const { role } = useAuth();
  const { showToast } = useToast();
  const queryClient = useQueryClient();

  const canManageCoupons = role === 'super_admin' || role === 'catalog_manager';

  const [searchCode, setSearchCode] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive' | 'expired'>('all');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingCoupon, setEditingCoupon] = useState<AdminCoupon | null>(null);
  const [code, setCode] = useState('');
  const [discountType, setDiscountType] = useState<CouponDiscountType>('percentage');
  const [discountValue, setDiscountValue] = useState('15');
  const [minOrderAmount, setMinOrderAmount] = useState('999');
  const [maxDiscountAmount, setMaxDiscountAmount] = useState('500');
  const [usageLimit, setUsageLimit] = useState('');
  const [perUserLimit, setPerUserLimit] = useState('1');
  const [startsAt, setStartsAt] = useState('');
  const [expiresAt, setExpiresAt] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [isSaving, setIsSaving] = useState(false);

  const { data: coupons = [], isLoading, error } = useQuery({
    queryKey: ['admin', 'coupons'],
    queryFn: fetchAdminCoupons,
  });

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ['admin', 'coupons'] });
  };

  const nowMs = Date.now();

  const filteredCoupons = useMemo(() => {
    const q = searchCode.trim().toLowerCase();
    return coupons.filter((c) => {
      const isExpired =
        c.expires_at !== null && new Date(c.expires_at).getTime() < nowMs;
      if (statusFilter === 'active' && (!c.is_active || isExpired)) return false;
      if (statusFilter === 'inactive' && c.is_active) return false;
      if (statusFilter === 'expired' && !isExpired) return false;
      if (q && !c.code.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [coupons, searchCode, statusFilter, nowMs]);

  const metrics = useMemo(() => {
    const activeCount = coupons.filter(
      (c) =>
        c.is_active &&
        (!c.expires_at || new Date(c.expires_at).getTime() >= nowMs),
    ).length;
    const totalRedemptions = coupons.reduce(
      (sum, c) => sum + c.redemption_count,
      0,
    );
    const totalDiscountSpend = coupons.reduce(
      (sum, c) => sum + c.total_discount_given,
      0,
    );
    return {
      totalCoupons: coupons.length,
      activeCount,
      totalRedemptions,
      totalDiscountSpend,
    };
  }, [coupons, nowMs]);

  const openModal = (coupon: AdminCoupon | null) => {
    setEditingCoupon(coupon);
    setCode(coupon?.code ?? '');
    setDiscountType(coupon?.discount_type ?? 'percentage');
    setDiscountValue(String(coupon?.discount_value ?? 15));
    setMinOrderAmount(String(coupon?.min_order_amount ?? 999));
    setMaxDiscountAmount(
      coupon?.max_discount_amount !== null && coupon?.max_discount_amount !== undefined
        ? String(coupon.max_discount_amount)
        : '',
    );
    setUsageLimit(
      coupon?.usage_limit !== null && coupon?.usage_limit !== undefined
        ? String(coupon.usage_limit)
        : '',
    );
    setPerUserLimit(
      coupon?.per_user_limit !== null && coupon?.per_user_limit !== undefined
        ? String(coupon.per_user_limit)
        : '1',
    );
    setStartsAt(toDatetimeLocalValue(coupon?.starts_at ?? null));
    setExpiresAt(toDatetimeLocalValue(coupon?.expires_at ?? null));
    setIsActive(coupon?.is_active ?? true);
    setModalOpen(true);
  };

  const handleSaveCoupon = async () => {
    if (!canManageCoupons) return;
    if (!code.trim()) {
      showToast({ title: 'Coupon code is required', variant: 'error' });
      return;
    }

    const numericValue = Number(discountValue);
    if (discountType !== 'free_shipping' && (!Number.isFinite(numericValue) || numericValue <= 0)) {
      showToast({
        title: 'Discount value must be greater than zero',
        variant: 'error',
      });
      return;
    }

    setIsSaving(true);
    try {
      await upsertCoupon({
        id: editingCoupon?.id,
        code,
        discount_type: discountType,
        discount_value: discountType === 'free_shipping' ? 1 : numericValue,
        min_order_amount: Number(minOrderAmount) || 0,
        max_discount_amount: maxDiscountAmount ? Number(maxDiscountAmount) : null,
        usage_limit: usageLimit ? Number(usageLimit) : null,
        per_user_limit: perUserLimit ? Number(perUserLimit) : null,
        starts_at: fromDatetimeLocalValue(startsAt),
        expires_at: fromDatetimeLocalValue(expiresAt),
        is_active: isActive,
      });
      showToast({
        title: editingCoupon ? 'Coupon updated' : 'Coupon created',
        description: `Promo code ${code.trim().toUpperCase()} saved & audit logged.`,
        variant: 'success',
      });
      setModalOpen(false);
      await refresh();
    } catch (err) {
      showToast({
        title: 'Failed to save coupon',
        description: err instanceof Error ? err.message : 'Unexpected error',
        variant: 'error',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggle = async (coupon: AdminCoupon) => {
    if (!canManageCoupons) return;
    try {
      await toggleCouponActive(coupon.id, !coupon.is_active);
      showToast({
        title: !coupon.is_active ? 'Coupon activated' : 'Coupon paused',
        description: `${coupon.code} updated.`,
        variant: 'success',
      });
      await refresh();
    } catch (err) {
      showToast({
        title: 'Toggle failed',
        description: err instanceof Error ? err.message : 'Unexpected error',
        variant: 'error',
      });
    }
  };

  const handleDelete = async (coupon: AdminCoupon) => {
    if (!canManageCoupons) return;
    try {
      await deleteCoupon(coupon.id);
      showToast({ title: `Coupon ${coupon.code} deleted`, variant: 'success' });
      await refresh();
    } catch (err) {
      showToast({
        title: 'Delete failed',
        description: err instanceof Error ? err.message : 'Unexpected error',
        variant: 'error',
      });
    }
  };

  return (
    <div className="min-h-full bg-[#F8FAFC] text-[#0F172A] space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E2E8F0] pb-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-widest text-slate-500">
            Growth & Promotions
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-[#0F172A]">
            Coupons & Promotions Studio
          </h1>
          <p className="text-xs text-slate-600 mt-0.5">
            Configure Percentage, Flat ₹, and Free Shipping rules with server-enforced redemption limits.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {!canManageCoupons && <Badge variant="subtle">Read-Only ({role})</Badge>}
          {canManageCoupons && (
            <Button variant="primary" onClick={() => openModal(null)}>
              <Plus className="h-4 w-4" />
              New Coupon
            </Button>
          )}
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-sm border border-[#E2E8F0] bg-white p-3.5">
          <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
            Total Promos
          </p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-[#0F172A]">
            {metrics.totalCoupons}
          </p>
        </div>
        <div className="rounded-sm border border-[#E2E8F0] bg-white p-3.5">
          <p className="text-[11px] font-medium uppercase tracking-wider text-emerald-700">
            Active Now
          </p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-emerald-700">
            {metrics.activeCount}
          </p>
        </div>
        <div className="rounded-sm border border-[#E2E8F0] bg-white p-3.5">
          <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
            Total Redemptions
          </p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-[#0F172A]">
            {metrics.totalRedemptions}
          </p>
        </div>
        <div className="rounded-sm border border-[#E2E8F0] bg-white p-3.5">
          <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
            Total Discount Spend
          </p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-[#0F172A]">
            {formatINR(metrics.totalDiscountSpend)}
          </p>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-sm border border-[#E2E8F0] bg-white p-3.5">
        <div className="relative flex-1 min-w-[220px] max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <Input
            value={searchCode}
            onChange={(e) => setSearchCode(e.target.value)}
            placeholder="Filter by promo code..."
            className="pl-9"
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {(['all', 'active', 'inactive', 'expired'] as const).map((status) => (
            <button
              key={status}
              type="button"
              onClick={() => setStatusFilter(status)}
              className={[
                'min-h-[36px] rounded-sm border px-3 text-xs font-semibold capitalize transition-colors',
                statusFilter === status
                  ? 'border-[#0F172A] bg-[#0F172A] text-white'
                  : 'border-[#E2E8F0] bg-[#F8FAFC] text-slate-700 hover:bg-slate-100',
              ].join(' ')}
            >
              {status}
            </button>
          ))}
        </div>
      </div>

      {isLoading && (
        <div className="space-y-3">
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-16 w-full" />
        </div>
      )}

      {error && (
        <div className="rounded-sm border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
          Failed to load coupons: {error instanceof Error ? error.message : 'Unknown error'}
        </div>
      )}

      {!isLoading && !error && (
        <div className="overflow-x-auto rounded-sm border border-[#E2E8F0] bg-white">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 border-b border-[#E2E8F0] bg-[#F8FAFC] uppercase tracking-wider text-slate-600">
              <tr>
                <th className="px-4 py-3 font-semibold">Code</th>
                <th className="px-4 py-3 font-semibold">Rule & Benefit</th>
                <th className="px-4 py-3 font-semibold">Min Order & Caps</th>
                <th className="px-4 py-3 font-semibold">Redemptions & Spend</th>
                <th className="px-4 py-3 font-semibold">Schedule</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 text-right font-semibold">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0]">
              {filteredCoupons.map((coupon) => {
                const isExpired =
                  coupon.expires_at !== null &&
                  new Date(coupon.expires_at).getTime() < nowMs;
                return (
                  <tr key={coupon.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3">
                      <span className="inline-flex items-center gap-1.5 rounded-sm border border-[#CBD5E1] bg-[#F8FAFC] px-2.5 py-1 font-mono text-xs font-bold tracking-wider text-[#0F172A]">
                        <Tag className="h-3 w-3" />
                        {coupon.code}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-semibold tabular-nums text-[#0F172A]">
                      {coupon.discount_type === 'percentage' && (
                        <span className="inline-flex items-center gap-1">
                          <Percent className="h-3.5 w-3.5 text-slate-500" />
                          {coupon.discount_value}% OFF
                          {coupon.max_discount_amount
                            ? ` (up to ${formatINR(coupon.max_discount_amount)})`
                            : ''}
                        </span>
                      )}
                      {coupon.discount_type === 'flat' && (
                        <span>{formatINR(coupon.discount_value)} Flat OFF</span>
                      )}
                      {coupon.discount_type === 'free_shipping' && (
                        <span className="inline-flex items-center gap-1 text-emerald-700">
                          <Truck className="h-3.5 w-3.5" />
                          Free Shipping
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 tabular-nums text-slate-600">
                      <p>Min: {formatINR(coupon.min_order_amount)}</p>
                      <p className="text-[11px]">
                        Per user: {coupon.per_user_limit ?? 'Unlimited'}
                      </p>
                    </td>
                    <td className="px-4 py-3 tabular-nums">
                      <p className="font-semibold text-[#0F172A]">
                        {coupon.redemption_count}
                        {coupon.usage_limit ? ` / ${coupon.usage_limit}` : ' uses'}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        Given: {formatINR(coupon.total_discount_given)}
                      </p>
                    </td>
                    <td className="px-4 py-3 tabular-nums text-slate-600">
                      <p>
                        Start:{' '}
                        {coupon.starts_at
                          ? new Date(coupon.starts_at).toLocaleDateString('en-IN')
                          : 'Immediate'}
                      </p>
                      <p className={isExpired ? 'font-semibold text-rose-600' : ''}>
                        End:{' '}
                        {coupon.expires_at
                          ? new Date(coupon.expires_at).toLocaleDateString('en-IN')
                          : 'No Expiry'}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      {isExpired ? (
                        <Badge variant="brand">Expired</Badge>
                      ) : (
                        <button
                          type="button"
                          disabled={!canManageCoupons}
                          onClick={() => void handleToggle(coupon)}
                          className={[
                            'inline-flex min-h-[30px] items-center gap-1 rounded-sm border px-2.5 text-xs font-semibold',
                            coupon.is_active
                              ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                              : 'border-slate-300 bg-slate-100 text-slate-600',
                          ].join(' ')}
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          {coupon.is_active ? 'Active' : 'Paused'}
                        </button>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right space-x-2">
                      {canManageCoupons && (
                        <>
                          <button
                            type="button"
                            onClick={() => openModal(coupon)}
                            className="font-semibold text-[#0F172A] underline"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDelete(coupon)}
                            className="inline-flex items-center font-semibold text-rose-600 hover:underline"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                );
              })}
              {filteredCoupons.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-sm text-slate-500">
                    No coupons match your filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Coupon Modal */}
      <Modal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingCoupon ? `Edit Coupon — ${editingCoupon.code}` : 'Create Promo Coupon'}
        maxWidthClass="max-w-xl"
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Input
              label="Coupon Code *"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder="GIFT20"
            />
            <div>
              <label className="mb-1.5 block text-sm font-medium text-[#0F172A]">
                Discount Type
              </label>
              <select
                value={discountType}
                onChange={(e) =>
                  setDiscountType(e.target.value as CouponDiscountType)
                }
                className="min-h-[44px] w-full rounded-sm border border-[#E2E8F0] bg-white px-3 text-sm text-[#0F172A]"
              >
                <option value="percentage">Percentage (%)</option>
                <option value="flat">Flat Amount (₹)</option>
                <option value="free_shipping">Free Shipping</option>
              </select>
            </div>
            {discountType !== 'free_shipping' && (
              <Input
                label={discountType === 'percentage' ? 'Discount (%)' : 'Discount (₹)'}
                type="number"
                min={1}
                max={discountType === 'percentage' ? 100 : undefined}
                value={discountValue}
                onChange={(e) => setDiscountValue(e.target.value)}
              />
            )}
            <Input
              label="Min Order Amount (₹)"
              type="number"
              min={0}
              value={minOrderAmount}
              onChange={(e) => setMinOrderAmount(e.target.value)}
            />
            {discountType === 'percentage' && (
              <Input
                label="Max Discount Cap (₹)"
                type="number"
                min={0}
                value={maxDiscountAmount}
                onChange={(e) => setMaxDiscountAmount(e.target.value)}
                placeholder="Optional cap"
              />
            )}
            <Input
              label="Total Usage Limit"
              type="number"
              min={1}
              value={usageLimit}
              onChange={(e) => setUsageLimit(e.target.value)}
              placeholder="Unlimited"
            />
            <Input
              label="Per-User Limit"
              type="number"
              min={1}
              value={perUserLimit}
              onChange={(e) => setPerUserLimit(e.target.value)}
              placeholder="1"
            />
            <Input
              label="Starts At"
              type="datetime-local"
              value={startsAt}
              onChange={(e) => setStartsAt(e.target.value)}
            />
            <Input
              label="Expires At"
              type="datetime-local"
              value={expiresAt}
              onChange={(e) => setExpiresAt(e.target.value)}
            />
          </div>

          <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-[#0F172A]">
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
              className="h-4 w-4 accent-[#0F172A]"
            />
            <span>Coupon is active and redeemable at checkout</span>
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              isLoading={isSaving}
              onClick={() => void handleSaveCoupon()}
            >
              {editingCoupon ? 'Save Coupon' : 'Create Coupon'}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
