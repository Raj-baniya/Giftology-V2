import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Award,
  CalendarHeart,
  CheckCircle2,
  Eye,
  Gift,
  MessageSquareText,
  Search,
  ShieldCheck,
  Star,
  UserCheck,
  Users,
  XCircle,
} from 'lucide-react';
import { Badge, Button, Input, Modal, Skeleton, Textarea } from '@/design-system';
import { formatINR } from '@/lib/formatters';
import { useAuth } from '@/app/providers/AuthProvider';
import { useToast } from '@/app/providers/ToastProvider';
import {
  adjustCustomerLoyaltyPoints,
  fetchAdminCustomers,
  fetchAdminReviews,
  fetchCustomerDetail,
  moderateReview,
  type AdminCustomerSummary,
  type AdminReviewItem,
  type ReviewModerationStatus,
} from '@/services/admin/adminCrmService';

type CustomersTab = 'crm' | 'reviews';

export function AdminCustomersPage() {
  const { role } = useAuth();
  const { showToast } = useToast();
  const queryClient = useQueryClient();

  const canViewCrm =
    role === 'super_admin' || role === 'operations' || role === 'support';
  const canAdjustLoyalty = role === 'super_admin' || role === 'operations';
  const canModerateReviews =
    role === 'super_admin' || role === 'support' || role === 'catalog_manager';

  const [activeTab, setActiveTab] = useState<CustomersTab>(
    canViewCrm ? 'crm' : 'reviews',
  );
  const [customerSearch, setCustomerSearch] = useState('');
  const [reviewFilter, setReviewFilter] = useState<'all' | ReviewModerationStatus>(
    'all',
  );

  // Customer Detail & Loyalty Modal state
  const [inspectCustomer, setInspectCustomer] =
    useState<AdminCustomerSummary | null>(null);
  const [loyaltyCustomer, setLoyaltyCustomer] =
    useState<AdminCustomerSummary | null>(null);
  const [loyaltyDelta, setLoyaltyDelta] = useState<string>('100');
  const [loyaltyReason, setLoyaltyReason] = useState('');
  const [isAdjustingLoyalty, setIsAdjustingLoyalty] = useState(false);

  // Review Media Lightbox & busy id
  const [lightboxImageUrl, setLightboxImageUrl] = useState<string | null>(null);
  const [moderatingReviewId, setModeratingReviewId] = useState<string | null>(null);

  const customersQuery = useQuery({
    queryKey: ['admin', 'customers'],
    queryFn: fetchAdminCustomers,
    enabled: canViewCrm,
  });

  const customerDetailQuery = useQuery({
    queryKey: ['admin', 'customer-detail', inspectCustomer?.id],
    queryFn: () => fetchCustomerDetail(inspectCustomer!.id),
    enabled: Boolean(inspectCustomer?.id) && canViewCrm,
  });

  const reviewsQuery = useQuery({
    queryKey: ['admin', 'reviews', reviewFilter],
    queryFn: () => fetchAdminReviews(reviewFilter),
  });

  const filteredCustomers = useMemo(() => {
    const q = customerSearch.trim().toLowerCase();
    const list = customersQuery.data ?? [];
    if (!q) return list;
    return list.filter(
      (c) =>
        (c.full_name ?? '').toLowerCase().includes(q) ||
        (c.email ?? '').toLowerCase().includes(q) ||
        (c.phone ?? '').toLowerCase().includes(q),
    );
  }, [customersQuery.data, customerSearch]);

  const crmMetrics = useMemo(() => {
    const list = customersQuery.data ?? [];
    const totalLtv = list.reduce((sum, c) => sum + c.ltv, 0);
    const totalOrders = list.reduce((sum, c) => sum + c.total_orders, 0);
    const giftOrders = list.reduce((sum, c) => sum + c.gift_orders, 0);
    const totalReminders = list.reduce((sum, c) => sum + c.reminders_count, 0);
    return {
      customerCount: list.length,
      totalLtv,
      giftSharePct:
        totalOrders > 0 ? Math.round((giftOrders / totalOrders) * 100) : 0,
      totalReminders,
    };
  }, [customersQuery.data]);

  const handleAdjustLoyalty = async () => {
    if (!loyaltyCustomer || !canAdjustLoyalty) return;
    const delta = Math.round(Number(loyaltyDelta));
    if (!Number.isFinite(delta) || delta === 0) {
      showToast({ title: 'Enter a non-zero points delta', variant: 'error' });
      return;
    }
    if (!loyaltyReason.trim()) {
      showToast({ title: 'Adjustment reason is required', variant: 'error' });
      return;
    }

    setIsAdjustingLoyalty(true);
    try {
      const nextBalance = await adjustCustomerLoyaltyPoints(
        loyaltyCustomer.id,
        delta,
        loyaltyReason,
      );
      showToast({
        title: 'Loyalty balance updated',
        description: `New balance: ${nextBalance} pts (audit logged).`,
        variant: 'success',
      });
      setLoyaltyCustomer(null);
      setLoyaltyReason('');
      await queryClient.invalidateQueries({ queryKey: ['admin', 'customers'] });
      await queryClient.invalidateQueries({ queryKey: ['admin', 'customer-detail'] });
    } catch (err) {
      showToast({
        title: 'Loyalty adjustment failed',
        description: err instanceof Error ? err.message : 'Unexpected error',
        variant: 'error',
      });
    } finally {
      setIsAdjustingLoyalty(false);
    }
  };

  const handleModerateReview = async (
    review: AdminReviewItem,
    nextStatus: ReviewModerationStatus,
  ) => {
    if (!canModerateReviews) return;
    setModeratingReviewId(review.id);
    try {
      await moderateReview(review.id, nextStatus);
      showToast({
        title: `Review ${nextStatus}`,
        description: `Moderation updated for ${review.product_title}.`,
        variant: 'success',
      });
      await queryClient.invalidateQueries({ queryKey: ['admin', 'reviews'] });
    } catch (err) {
      showToast({
        title: 'Moderation failed',
        description: err instanceof Error ? err.message : 'Unexpected error',
        variant: 'error',
      });
    } finally {
      setModeratingReviewId(null);
    }
  };

  const previewNewBalance = useMemo(() => {
    if (!loyaltyCustomer) return 0;
    const delta = Math.round(Number(loyaltyDelta) || 0);
    return Math.max(0, loyaltyCustomer.loyalty_points_balance + delta);
  }, [loyaltyCustomer, loyaltyDelta]);

  return (
    <div className="min-h-full bg-[#F8FAFC] text-[#0F172A] space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E2E8F0] pb-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-widest text-slate-500">
            CRM, Loyalty & Reputation
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-[#0F172A]">
            Customers & Review Moderation
          </h1>
          <p className="text-xs text-slate-600 mt-0.5">
            Track customer LTV, self-vs-gift purchase behavior, audited loyalty credits, and verified buyer reviews.
          </p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setActiveTab('crm')}
          className={[
            'inline-flex min-h-[42px] items-center gap-2 rounded-sm border px-3.5 text-xs font-semibold transition-colors',
            activeTab === 'crm'
              ? 'border-[#0F172A] bg-[#0F172A] text-white'
              : 'border-[#E2E8F0] bg-white text-[#0F172A] hover:bg-slate-50',
          ].join(' ')}
        >
          <Users className="h-4 w-4" />
          <span>Customer CRM</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('reviews')}
          className={[
            'inline-flex min-h-[42px] items-center gap-2 rounded-sm border px-3.5 text-xs font-semibold transition-colors',
            activeTab === 'reviews'
              ? 'border-[#0F172A] bg-[#0F172A] text-white'
              : 'border-[#E2E8F0] bg-white text-[#0F172A] hover:bg-slate-50',
          ].join(' ')}
        >
          <MessageSquareText className="h-4 w-4" />
          <span>Review Moderation</span>
        </button>
      </div>

      {/* TAB 1: Customer CRM */}
      {activeTab === 'crm' && (
        <div className="space-y-4">
          {!canViewCrm ? (
            <div className="rounded-sm border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900">
              Customer PII & CRM records are restricted for role <strong>{role}</strong>. Switch to the Review Moderation tab to moderate product feedback.
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-sm border border-[#E2E8F0] bg-white p-3.5">
                  <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
                    Profiles
                  </p>
                  <p className="mt-1 text-2xl font-bold tabular-nums text-[#0F172A]">
                    {crmMetrics.customerCount}
                  </p>
                </div>
                <div className="rounded-sm border border-[#E2E8F0] bg-white p-3.5">
                  <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
                    Cumulative LTV
                  </p>
                  <p className="mt-1 text-2xl font-bold tabular-nums text-[#0F172A]">
                    {formatINR(crmMetrics.totalLtv)}
                  </p>
                </div>
                <div className="rounded-sm border border-[#E2E8F0] bg-white p-3.5">
                  <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
                    Gift Order Share
                  </p>
                  <p className="mt-1 text-2xl font-bold tabular-nums text-[#0F172A]">
                    {crmMetrics.giftSharePct}%
                  </p>
                </div>
                <div className="rounded-sm border border-[#E2E8F0] bg-white p-3.5">
                  <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
                    Stored Reminders
                  </p>
                  <p className="mt-1 text-2xl font-bold tabular-nums text-[#0F172A]">
                    {crmMetrics.totalReminders}
                  </p>
                </div>
              </div>

              <div className="relative max-w-md">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <Input
                  value={customerSearch}
                  onChange={(e) => setCustomerSearch(e.target.value)}
                  placeholder="Search customer name, email, or phone..."
                  className="pl-9"
                />
              </div>

              {customersQuery.isLoading && (
                <div className="space-y-3">
                  <Skeleton className="h-14 w-full" />
                  <Skeleton className="h-14 w-full" />
                </div>
              )}

              {customersQuery.error && (
                <div className="rounded-sm border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
                  Failed to load customers:{' '}
                  {customersQuery.error instanceof Error
                    ? customersQuery.error.message
                    : 'Unknown error'}
                </div>
              )}

              {!customersQuery.isLoading && !customersQuery.error && (
                <>
                  <div className="hidden overflow-x-auto rounded-sm border border-[#E2E8F0] bg-white lg:block">
                    <table className="w-full text-left text-xs">
                      <thead className="sticky top-0 border-b border-[#E2E8F0] bg-[#F8FAFC] uppercase tracking-wider text-slate-600">
                        <tr>
                          <th className="px-4 py-3 font-semibold">Customer</th>
                          <th className="px-4 py-3 font-semibold">Lifetime Value</th>
                          <th className="px-4 py-3 font-semibold">Orders (Self vs Gift)</th>
                          <th className="px-4 py-3 font-semibold">Reminders</th>
                          <th className="px-4 py-3 font-semibold">Loyalty Balance</th>
                          <th className="px-4 py-3 text-right font-semibold">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E2E8F0]">
                        {filteredCustomers.map((customer) => (
                          <tr key={customer.id} className="hover:bg-slate-50/70">
                            <td className="px-4 py-3">
                              <div className="flex items-center gap-2">
                                <span className="font-semibold text-sm text-[#0F172A]">
                                  {customer.full_name || 'Unnamed Customer'}
                                </span>
                                {customer.role !== 'customer' && (
                                  <Badge variant="brand">{customer.role}</Badge>
                                )}
                              </div>
                              <p className="text-slate-600">
                                {customer.email || '—'} · {customer.phone || 'No phone'}
                              </p>
                            </td>
                            <td className="px-4 py-3 tabular-nums font-bold text-sm text-[#0F172A]">
                              {formatINR(customer.ltv)}
                            </td>
                            <td className="px-4 py-3">
                              <div className="flex items-center gap-2 tabular-nums">
                                <span className="font-semibold text-[#0F172A]">
                                  {customer.total_orders} total
                                </span>
                                <span className="text-slate-400">·</span>
                                <span className="text-slate-600">
                                  Self: {customer.self_orders}
                                </span>
                                <span className="inline-flex items-center gap-1 rounded bg-[#F8ECE8] px-1.5 py-0.5 font-medium text-[#9D4E34]">
                                  <Gift className="h-3 w-3" />
                                  Gift: {customer.gift_orders}
                                </span>
                              </div>
                            </td>
                            <td className="px-4 py-3 tabular-nums">
                              <span className="inline-flex items-center gap-1 text-slate-700">
                                <CalendarHeart className="h-3.5 w-3.5 text-slate-400" />
                                {customer.reminders_count}
                              </span>
                            </td>
                            <td className="px-4 py-3 tabular-nums font-semibold text-[#0F172A]">
                              {customer.loyalty_points_balance} pts
                            </td>
                            <td className="px-4 py-3 text-right space-x-2">
                              <Button
                                variant="secondary"
                                size="sm"
                                onClick={() => setInspectCustomer(customer)}
                              >
                                <Eye className="h-3.5 w-3.5" />
                                Inspect
                              </Button>
                              {canAdjustLoyalty && (
                                <Button
                                  variant="primary"
                                  size="sm"
                                  onClick={() => {
                                    setLoyaltyCustomer(customer);
                                    setLoyaltyDelta('100');
                                    setLoyaltyReason('');
                                  }}
                                >
                                  <Award className="h-3.5 w-3.5" />
                                  Adjust Points
                                </Button>
                              )}
                            </td>
                          </tr>
                        ))}
                        {filteredCustomers.length === 0 && (
                          <tr>
                            <td
                              colSpan={6}
                              className="px-4 py-8 text-center text-sm text-slate-500"
                            >
                              No customers match your search.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>

                  {/* Mobile Customer Cards */}
                  <div className="space-y-3 lg:hidden">
                    {filteredCustomers.map((customer) => (
                      <div
                        key={customer.id}
                        className="rounded-sm border border-[#E2E8F0] bg-white p-4 space-y-2.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="font-semibold text-sm text-[#0F172A]">
                              {customer.full_name || 'Unnamed Customer'}
                            </p>
                            <p className="text-xs text-slate-600">
                              {customer.email || customer.phone || '—'}
                            </p>
                          </div>
                          <span className="font-bold tabular-nums text-sm text-[#0F172A]">
                            {formatINR(customer.ltv)}
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-2 text-xs tabular-nums">
                          <Badge variant="subtle">
                            Self {customer.self_orders} / Gift {customer.gift_orders}
                          </Badge>
                          <Badge variant="default">
                            {customer.reminders_count} reminders
                          </Badge>
                          <Badge variant="trust">
                            {customer.loyalty_points_balance} pts
                          </Badge>
                        </div>
                        <div className="flex gap-2 pt-1">
                          <Button
                            variant="secondary"
                            size="sm"
                            fullWidth
                            onClick={() => setInspectCustomer(customer)}
                          >
                            Inspect
                          </Button>
                          {canAdjustLoyalty && (
                            <Button
                              variant="primary"
                              size="sm"
                              fullWidth
                              onClick={() => {
                                setLoyaltyCustomer(customer);
                                setLoyaltyDelta('100');
                                setLoyaltyReason('');
                              }}
                            >
                              Adjust Points
                            </Button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </>
          )}
        </div>
      )}

      {/* TAB 2: Review Moderation */}
      {activeTab === 'reviews' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-1.5">
              {(['all', 'pending', 'approved', 'rejected'] as const).map((status) => (
                <button
                  key={status}
                  type="button"
                  onClick={() => setReviewFilter(status)}
                  className={[
                    'min-h-[36px] rounded-sm border px-3 text-xs font-semibold capitalize transition-colors',
                    reviewFilter === status
                      ? 'border-[#0F172A] bg-[#0F172A] text-white'
                      : 'border-[#E2E8F0] bg-white text-slate-700 hover:bg-slate-50',
                  ].join(' ')}
                >
                  {status}
                </button>
              ))}
            </div>
            {!canModerateReviews && (
              <Badge variant="subtle">Read-Only ({role})</Badge>
            )}
          </div>

          {reviewsQuery.isLoading && (
            <div className="space-y-3">
              <Skeleton className="h-28 w-full" />
              <Skeleton className="h-28 w-full" />
            </div>
          )}

          {reviewsQuery.error && (
            <div className="rounded-sm border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
              Failed to load reviews:{' '}
              {reviewsQuery.error instanceof Error
                ? reviewsQuery.error.message
                : 'Unknown error'}
            </div>
          )}

          {!reviewsQuery.isLoading && !reviewsQuery.error && (
            <div className="space-y-3">
              {(reviewsQuery.data ?? []).map((review) => {
                const isBusy = moderatingReviewId === review.id;
                const isVerified = review.order_item_id !== null;
                return (
                  <div
                    key={review.id}
                    className="rounded-sm border border-[#E2E8F0] bg-white p-4 space-y-3"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="inline-flex items-center gap-1 rounded-sm bg-[#0F172A] px-2 py-0.5 text-xs font-bold tabular-nums text-white">
                            <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                            {review.rating}/5
                          </span>
                          <span className="font-semibold text-sm text-[#0F172A]">
                            {review.product_title}
                          </span>
                          {isVerified ? (
                            <Badge variant="trust">
                              <ShieldCheck className="h-3.5 w-3.5" />
                              Verified Buyer
                            </Badge>
                          ) : (
                            <Badge variant="subtle">Unverified Submission</Badge>
                          )}
                          <Badge
                            variant={
                              review.moderation_status === 'approved'
                                ? 'trust'
                                : review.moderation_status === 'rejected'
                                  ? 'brand'
                                  : 'default'
                            }
                          >
                            {review.moderation_status}
                          </Badge>
                        </div>
                        <p className="text-xs text-slate-600">
                          By {review.customer_name || review.customer_email || 'Anonymous'}{' '}
                          · {new Date(review.created_at).toLocaleString('en-IN')}
                          {review.occasion_tag ? ` · Occasion: ${review.occasion_tag}` : ''}
                          {review.recipient_tag ? ` · For: ${review.recipient_tag}` : ''}
                        </p>
                      </div>

                      {canModerateReviews && (
                        <div className="flex items-center gap-2">
                          <Button
                            variant={
                              review.moderation_status === 'approved'
                                ? 'primary'
                                : 'secondary'
                            }
                            size="sm"
                            isLoading={isBusy}
                            onClick={() => void handleModerateReview(review, 'approved')}
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Approve
                          </Button>
                          <Button
                            variant="secondary"
                            size="sm"
                            isLoading={isBusy}
                            onClick={() => void handleModerateReview(review, 'rejected')}
                          >
                            <XCircle className="h-3.5 w-3.5 text-rose-600" />
                            Reject
                          </Button>
                        </div>
                      )}
                    </div>

                    {review.title && (
                      <p className="text-sm font-semibold text-[#0F172A]">
                        {review.title}
                      </p>
                    )}
                    {review.body && (
                      <p className="text-sm leading-relaxed text-slate-700">
                        {review.body}
                      </p>
                    )}

                    {review.media_urls.length > 0 && (
                      <div className="space-y-1.5 pt-1">
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                          Customer Media Inspection ({review.media_urls.length})
                        </p>
                        <div className="flex flex-wrap gap-2">
                          {review.media_urls.map((url, index) => (
                            <button
                              key={`${review.id}-media-${index}`}
                              type="button"
                              onClick={() => setLightboxImageUrl(url)}
                              className="h-16 w-16 overflow-hidden rounded-sm border border-[#E2E8F0] hover:ring-2 hover:ring-[#0F172A]"
                            >
                              <img
                                src={url}
                                alt={`Customer review upload ${index + 1}`}
                                className="h-full w-full object-cover"
                              />
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}

              {(reviewsQuery.data ?? []).length === 0 && (
                <div className="rounded-sm border border-[#E2E8F0] bg-white p-10 text-center text-sm text-slate-500">
                  No reviews in this moderation queue.
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Customer Detail Modal */}
      <Modal
        isOpen={Boolean(inspectCustomer)}
        onClose={() => setInspectCustomer(null)}
        title={
          inspectCustomer
            ? `Customer Profile — ${inspectCustomer.full_name || inspectCustomer.email || 'Guest'}`
            : 'Customer Profile'
        }
        maxWidthClass="max-w-3xl"
      >
        {inspectCustomer && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 rounded-sm border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-xs">
              <div>
                <p className="text-slate-500">LTV</p>
                <p className="font-bold tabular-nums text-sm text-[#0F172A]">
                  {formatINR(inspectCustomer.ltv)}
                </p>
              </div>
              <div>
                <p className="text-slate-500">Self vs Gift</p>
                <p className="font-semibold tabular-nums text-[#0F172A]">
                  {inspectCustomer.self_orders} Self / {inspectCustomer.gift_orders} Gift
                </p>
              </div>
              <div>
                <p className="text-slate-500">Reminders</p>
                <p className="font-semibold tabular-nums text-[#0F172A]">
                  {inspectCustomer.reminders_count}
                </p>
              </div>
              <div>
                <p className="text-slate-500">Loyalty</p>
                <p className="font-semibold tabular-nums text-[#0F172A]">
                  {inspectCustomer.loyalty_points_balance} pts
                </p>
              </div>
            </div>

            {customerDetailQuery.isLoading ? (
              <Skeleton className="h-32 w-full" />
            ) : (
              <div className="space-y-4">
                <div>
                  <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-600">
                    Order History ({customerDetailQuery.data?.orders.length ?? 0})
                  </h3>
                  <div className="max-h-48 overflow-y-auto divide-y divide-[#E2E8F0] rounded-sm border border-[#E2E8F0] text-xs">
                    {(customerDetailQuery.data?.orders ?? []).map((order) => (
                      <div
                        key={order.id}
                        className="flex items-center justify-between px-3 py-2"
                      >
                        <div>
                          <span className="font-mono font-semibold text-[#0F172A]">
                            #{order.order_number}
                          </span>
                          <span className="ml-2 text-slate-500">
                            {new Date(order.created_at).toLocaleDateString('en-IN')}
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <Badge variant={order.is_gift ? 'brand' : 'subtle'}>
                            {order.is_gift ? 'Gift Order' : 'Self Purchase'}
                          </Badge>
                          <Badge variant="default">{order.status}</Badge>
                          <span className="font-semibold tabular-nums">
                            {formatINR(order.total_amount)}
                          </span>
                        </div>
                      </div>
                    ))}
                    {(customerDetailQuery.data?.orders ?? []).length === 0 && (
                      <p className="p-4 text-center text-slate-500">No orders yet.</p>
                    )}
                  </div>
                </div>

                <div>
                  <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-600">
                    Gifting Reminders ({customerDetailQuery.data?.reminders.length ?? 0})
                  </h3>
                  <div className="max-h-40 overflow-y-auto divide-y divide-[#E2E8F0] rounded-sm border border-[#E2E8F0] text-xs">
                    {(customerDetailQuery.data?.reminders ?? []).map((rem) => (
                      <div
                        key={rem.id}
                        className="flex items-center justify-between px-3 py-2"
                      >
                        <div>
                          <span className="font-semibold text-[#0F172A]">
                            {rem.recipient_name}
                          </span>
                          <span className="ml-2 text-slate-600">
                            ({rem.occasion}
                            {rem.relationship ? ` · ${rem.relationship}` : ''})
                          </span>
                        </div>
                        <span className="tabular-nums text-slate-600">
                          {rem.event_date}
                        </span>
                      </div>
                    ))}
                    {(customerDetailQuery.data?.reminders ?? []).length === 0 && (
                      <p className="p-4 text-center text-slate-500">
                        No gift reminders saved.
                      </p>
                    )}
                  </div>
                </div>

                <div>
                  <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-600">
                    Loyalty Ledger (
                    {customerDetailQuery.data?.loyaltyTransactions.length ?? 0})
                  </h3>
                  <div className="max-h-40 overflow-y-auto divide-y divide-[#E2E8F0] rounded-sm border border-[#E2E8F0] text-xs">
                    {(customerDetailQuery.data?.loyaltyTransactions ?? []).map((tx) => (
                      <div
                        key={tx.id}
                        className="flex items-center justify-between px-3 py-2"
                      >
                        <div>
                          <span className="font-semibold text-[#0F172A]">
                            {tx.transaction_type}
                          </span>
                          {tx.description && (
                            <span className="ml-2 text-slate-600">
                              — {tx.description}
                            </span>
                          )}
                        </div>
                        <span
                          className={[
                            'font-bold tabular-nums',
                            tx.points_delta >= 0 ? 'text-emerald-700' : 'text-rose-700',
                          ].join(' ')}
                        >
                          {tx.points_delta >= 0 ? `+${tx.points_delta}` : tx.points_delta}
                        </span>
                      </div>
                    ))}
                    {(customerDetailQuery.data?.loyaltyTransactions ?? []).length === 0 && (
                      <p className="p-4 text-center text-slate-500">
                        No loyalty transactions recorded.
                      </p>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* Audited Loyalty Adjustment Modal */}
      <Modal
        isOpen={Boolean(loyaltyCustomer)}
        onClose={() => setLoyaltyCustomer(null)}
        title="Audited Loyalty Points Adjustment"
        description="Every manual credit or debit writes an immutable ledger row and admin_activity_logs entry."
      >
        {loyaltyCustomer && (
          <div className="space-y-4">
            <div className="rounded-sm border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-xs">
              <p className="font-semibold text-sm text-[#0F172A]">
                {loyaltyCustomer.full_name || loyaltyCustomer.email}
              </p>
              <p className="mt-1 tabular-nums text-slate-600">
                Current Balance: <strong>{loyaltyCustomer.loyalty_points_balance} pts</strong>{' '}
                → New Balance: <strong>{previewNewBalance} pts</strong>
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              {[100, 250, 500, -100, -250].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setLoyaltyDelta(String(preset))}
                  className="rounded-sm border border-[#E2E8F0] bg-white px-2.5 py-1 text-xs font-semibold tabular-nums hover:bg-slate-50"
                >
                  {preset > 0 ? `+${preset}` : preset}
                </button>
              ))}
            </div>

            <Input
              label="Points Delta (+ credit / - debit)"
              type="number"
              value={loyaltyDelta}
              onChange={(e) => setLoyaltyDelta(e.target.value)}
            />

            <Textarea
              label="Mandatory Audit Reason *"
              rows={2}
              value={loyaltyReason}
              onChange={(e) => setLoyaltyReason(e.target.value)}
              placeholder="e.g. Goodwill gesture for delayed courier handoff on #ORD-1042"
            />

            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setLoyaltyCustomer(null)}>
                Cancel
              </Button>
              <Button
                variant="primary"
                isLoading={isAdjustingLoyalty}
                onClick={() => void handleAdjustLoyalty()}
              >
                <UserCheck className="h-4 w-4" />
                Commit Adjustment
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Review Photo Inspection Lightbox */}
      <Modal
        isOpen={Boolean(lightboxImageUrl)}
        onClose={() => setLightboxImageUrl(null)}
        title="Customer Review Media Inspection"
        maxWidthClass="max-w-2xl"
      >
        {lightboxImageUrl && (
          <div className="flex justify-center bg-[#F8FAFC] p-2">
            <img
              src={lightboxImageUrl}
              alt="Full-resolution customer review photo"
              className="max-h-[70dvh] w-auto rounded-sm object-contain"
            />
          </div>
        )}
      </Modal>
    </div>
  );
}
