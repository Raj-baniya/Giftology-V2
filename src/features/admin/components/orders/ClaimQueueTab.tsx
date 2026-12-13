import { useState } from 'react';
import { BellRing, Clock, Copy, MapPin, Send } from 'lucide-react';
import { Badge, Button, Input, Modal } from '@/design-system';
import { formatINR } from '@/lib/formatters';
import { useAuth } from '@/app/providers/AuthProvider';
import { useToast } from '@/app/providers/ToastProvider';
import {
  overrideClaimAddress,
  resendClaimNotification,
  type AdminOrderRecord,
} from '@/services/admin/adminOrderService';
import {
  formatDateTime,
  formatShortDate,
  getAgeHours,
  resolveOrderRecipientName,
  resolveOrderRecipientPhone,
} from './orderFormatters';

export interface ClaimQueueTabProps {
  orders: AdminOrderRecord[];
  onMutated: () => Promise<void> | void;
}

interface OverrideFormState {
  recipientName: string;
  phone: string;
  streetLine1: string;
  streetLine2: string;
  landmark: string;
  city: string;
  state: string;
  pincode: string;
  deliveryDate: string;
}

const INITIAL_OVERRIDE_FORM: OverrideFormState = {
  recipientName: '',
  phone: '',
  streetLine1: '',
  streetLine2: '',
  landmark: '',
  city: '',
  state: '',
  pincode: '',
  deliveryDate: '',
};

export function ClaimQueueTab({ orders, onMutated }: ClaimQueueTabProps) {
  const { role } = useAuth();
  const { showToast } = useToast();

  const canManageClaims =
    role === 'super_admin' || role === 'operations' || role === 'support';

  const [resendingClaimId, setResendingClaimId] = useState<string | null>(null);
  const [overrideOrder, setOverrideOrder] = useState<AdminOrderRecord | null>(null);
  const [form, setForm] = useState<OverrideFormState>(INITIAL_OVERRIDE_FORM);
  const [isSubmittingOverride, setIsSubmittingOverride] = useState(false);

  const openOverrideModal = (order: AdminOrderRecord) => {
    setOverrideOrder(order);
    setForm({
      recipientName: resolveOrderRecipientName(order),
      phone: resolveOrderRecipientPhone(order) ?? '',
      streetLine1: '',
      streetLine2: '',
      landmark: '',
      city: '',
      state: '',
      pincode: '',
      deliveryDate: order.scheduled_delivery_date ?? '',
    });
  };

  const handleCopyClaimUrl = async (claimToken: string) => {
    const origin =
      typeof window !== 'undefined' && window.location?.origin
        ? window.location.origin
        : 'https://giftology.in';
    const url = `${origin}/claim/${encodeURIComponent(claimToken)}`;
    try {
      await navigator.clipboard.writeText(url);
      showToast({
        title: 'Claim link copied',
        description: url,
        variant: 'success',
      });
    } catch {
      showToast({
        title: 'Copy failed',
        description: url,
        variant: 'error',
      });
    }
  };

  const handleResendReminder = async (order: AdminOrderRecord) => {
    if (!order.giftClaim || !canManageClaims) return;
    setResendingClaimId(order.giftClaim.id);
    try {
      await resendClaimNotification({
        claimId: order.giftClaim.id,
        channel: 'whatsapp',
      });
      showToast({
        title: 'Reminder logged & dispatched',
        description: `Sent claim reminder for #${order.order_number}.`,
        variant: 'success',
      });
      await onMutated();
    } catch (err) {
      showToast({
        title: 'Reminder failed',
        description: err instanceof Error ? err.message : 'Unable to send reminder.',
        variant: 'error',
      });
    } finally {
      setResendingClaimId(null);
    }
  };

  const handleSubmitOverride = async () => {
    if (!overrideOrder?.giftClaim || !canManageClaims) return;
    if (
      !form.streetLine1.trim() ||
      !form.city.trim() ||
      !form.state.trim() ||
      !form.pincode.trim() ||
      form.phone.trim().length < 10
    ) {
      showToast({
        title: 'Incomplete address or phone',
        description: 'Enter street, city, state, pincode, and a valid 10-digit phone.',
        variant: 'error',
      });
      return;
    }

    setIsSubmittingOverride(true);
    try {
      await overrideClaimAddress({
        claimId: overrideOrder.giftClaim.id,
        address: {
          recipient_name: form.recipientName.trim() || 'Recipient',
          street_line_1: form.streetLine1.trim(),
          street_line_2: form.streetLine2.trim() || undefined,
          landmark: form.landmark.trim() || undefined,
          city: form.city.trim(),
          state: form.state.trim(),
          pincode: form.pincode.trim(),
          country: 'India',
        },
        phone: form.phone.trim(),
        deliveryDate: form.deliveryDate.trim() || null,
      });

      showToast({
        title: 'Claim address overridden',
        description: `Order #${overrideOrder.order_number} moved to Ready to Pack.`,
        variant: 'success',
      });
      setOverrideOrder(null);
      await onMutated();
    } catch (err) {
      showToast({
        title: 'Override failed',
        description: err instanceof Error ? err.message : 'Could not save override address.',
        variant: 'error',
      });
    } finally {
      setIsSubmittingOverride(false);
    }
  };

  if (orders.length === 0) {
    return (
      <div className="rounded-sm border border-[#E2E8F0] bg-white px-6 py-12 text-center">
        <p className="text-sm font-semibold text-[#0F172A]">No unclaimed addressless gifts</p>
        <p className="mt-1 text-xs text-slate-500">
          All addressless gift orders have been claimed by recipients or overridden by support.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Desktop High-Density Table */}
      <div className="hidden overflow-x-auto rounded-sm border border-[#E2E8F0] bg-white lg:block">
        <table className="w-full border-collapse text-left text-xs">
          <thead className="sticky top-0 z-10 border-b border-[#E2E8F0] bg-[#F8FAFC] text-[11px] uppercase tracking-wider text-slate-600">
            <tr>
              <th className="px-4 py-3 font-semibold">Order</th>
              <th className="px-4 py-3 font-semibold">Buyer / Recipient</th>
              <th className="px-4 py-3 font-semibold">Claim Status & SLA</th>
              <th className="px-4 py-3 font-semibold">Expires</th>
              <th className="px-4 py-3 text-right font-semibold">Value</th>
              <th className="px-4 py-3 text-right font-semibold">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E2E8F0]">
            {orders.map((order) => {
              const claim = order.giftClaim;
              const ageHours = getAgeHours(order.created_at);
              const isOverdue = ageHours >= 48 && claim?.status !== 'claimed';
              const isExpired =
                claim?.status === 'expired' ||
                (claim?.expires_at ? new Date(claim.expires_at).getTime() <= Date.now() : false);

              return (
                <tr key={order.id} className="hover:bg-[#F8FAFC]/80">
                  <td className="px-4 py-3 align-top">
                    <p className="font-semibold text-[#0F172A] tabular-nums">
                      #{order.order_number}
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                      {formatDateTime(order.created_at)}
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-600">
                      {order.items.length} item{order.items.length === 1 ? '' : 's'}
                    </p>
                  </td>
                  <td className="px-4 py-3 align-top">
                    <p className="font-medium text-[#0F172A]">
                      To: {resolveOrderRecipientName(order)}
                    </p>
                    <p className="text-[11px] text-slate-600 tabular-nums">
                      {resolveOrderRecipientPhone(order) ?? 'No recipient phone yet'}
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      Buyer: {order.buyer_name ?? order.buyer_email ?? 'Guest'}
                    </p>
                  </td>
                  <td className="px-4 py-3 align-top">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {isExpired ? (
                        <Badge className="border-red-200 bg-red-50 text-red-700">Expired</Badge>
                      ) : (
                        <Badge variant="subtle">Awaiting Claim</Badge>
                      )}
                      {isOverdue && (
                        <Badge className="border-amber-300 bg-amber-50 text-amber-800 tabular-nums">
                          <Clock className="h-3 w-3" aria-hidden="true" />
                          &gt;48h Overdue ({ageHours}h)
                        </Badge>
                      )}
                    </div>
                    {claim && (
                      <p className="mt-1 font-mono text-[11px] text-slate-500">
                        /claim/{claim.claim_token.slice(0, 12)}…
                      </p>
                    )}
                  </td>
                  <td className="px-4 py-3 align-top text-slate-700 tabular-nums">
                    {claim ? formatShortDate(claim.expires_at) : '—'}
                  </td>
                  <td className="px-4 py-3 text-right align-top font-semibold text-[#0F172A] tabular-nums">
                    {formatINR(order.total_amount)}
                  </td>
                  <td className="px-4 py-3 align-top">
                    <div className="flex flex-wrap justify-end gap-2">
                      {claim && (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => void handleCopyClaimUrl(claim.claim_token)}
                        >
                          <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                          Copy Link
                        </Button>
                      )}
                      {claim && canManageClaims && (
                        <>
                          <Button
                            variant="subtle"
                            size="sm"
                            isLoading={resendingClaimId === claim.id}
                            onClick={() => void handleResendReminder(order)}
                          >
                            <BellRing className="h-3.5 w-3.5" aria-hidden="true" />
                            Resend
                          </Button>
                          <Button
                            variant="primary"
                            size="sm"
                            onClick={() => openOverrideModal(order)}
                          >
                            <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                            Override Address
                          </Button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Responsive Warehouse Cards (Mobile / Handheld) */}
      <div className="grid gap-3 lg:hidden">
        {orders.map((order) => {
          const claim = order.giftClaim;
          const ageHours = getAgeHours(order.created_at);
          const isOverdue = ageHours >= 48 && claim?.status !== 'claimed';
          const isExpired =
            claim?.status === 'expired' ||
            (claim?.expires_at ? new Date(claim.expires_at).getTime() <= Date.now() : false);

          return (
            <div
              key={order.id}
              className="space-y-3 rounded-sm border border-[#E2E8F0] bg-white p-4"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold text-[#0F172A] tabular-nums">
                    #{order.order_number}
                  </p>
                  <p className="text-xs text-slate-500 tabular-nums">
                    {formatDateTime(order.created_at)}
                  </p>
                </div>
                <span className="text-sm font-semibold text-[#0F172A] tabular-nums">
                  {formatINR(order.total_amount)}
                </span>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {isExpired ? (
                  <Badge className="border-red-200 bg-red-50 text-red-700">Expired</Badge>
                ) : (
                  <Badge variant="subtle">Awaiting Claim</Badge>
                )}
                {isOverdue && (
                  <Badge className="border-amber-300 bg-amber-50 text-amber-800 tabular-nums">
                    &gt;48h Overdue ({ageHours}h)
                  </Badge>
                )}
              </div>

              <div className="text-xs text-slate-700">
                <p>
                  <span className="font-medium">Recipient:</span>{' '}
                  {resolveOrderRecipientName(order)}
                </p>
                <p className="tabular-nums">
                  <span className="font-medium">Phone:</span>{' '}
                  {resolveOrderRecipientPhone(order) ?? 'Pending'}
                </p>
                {claim && (
                  <p className="tabular-nums">
                    <span className="font-medium">Expires:</span>{' '}
                    {formatShortDate(claim.expires_at)}
                  </p>
                )}
              </div>

              {claim && (
                <div className="flex flex-wrap gap-2 pt-1">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => void handleCopyClaimUrl(claim.claim_token)}
                  >
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    Copy Link
                  </Button>
                  {canManageClaims && (
                    <>
                      <Button
                        variant="subtle"
                        size="sm"
                        isLoading={resendingClaimId === claim.id}
                        onClick={() => void handleResendReminder(order)}
                      >
                        <Send className="h-3.5 w-3.5" aria-hidden="true" />
                        Resend
                      </Button>
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => openOverrideModal(order)}
                      >
                        <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                        Override
                      </Button>
                    </>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Manual Address Override Modal */}
      <Modal
        isOpen={Boolean(overrideOrder)}
        onClose={() => setOverrideOrder(null)}
        title={`Manual Address Override · #${overrideOrder?.order_number ?? ''}`}
        description="Phone-in support override: marks gift claim as claimed and advances order to Ready to Pack."
        maxWidthClass="max-w-xl"
      >
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Input
              label="Recipient Name"
              value={form.recipientName}
              onChange={(e) => setForm((f) => ({ ...f, recipientName: e.target.value }))}
              required
            />
            <Input
              label="Recipient Phone (10+ digits)"
              value={form.phone}
              onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
              placeholder="9876543210"
              required
            />
          </div>
          <Input
            label="Street Address Line 1"
            value={form.streetLine1}
            onChange={(e) => setForm((f) => ({ ...f, streetLine1: e.target.value }))}
            required
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <Input
              label="Street Address Line 2 (Optional)"
              value={form.streetLine2}
              onChange={(e) => setForm((f) => ({ ...f, streetLine2: e.target.value }))}
            />
            <Input
              label="Landmark (Optional)"
              value={form.landmark}
              onChange={(e) => setForm((f) => ({ ...f, landmark: e.target.value }))}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <Input
              label="City"
              value={form.city}
              onChange={(e) => setForm((f) => ({ ...f, city: e.target.value }))}
              required
            />
            <Input
              label="State"
              value={form.state}
              onChange={(e) => setForm((f) => ({ ...f, state: e.target.value }))}
              required
            />
            <Input
              label="Pincode"
              value={form.pincode}
              onChange={(e) => setForm((f) => ({ ...f, pincode: e.target.value }))}
              required
            />
          </div>
          <Input
            label="Preferred Delivery Date (Optional)"
            type="date"
            value={form.deliveryDate}
            onChange={(e) => setForm((f) => ({ ...f, deliveryDate: e.target.value }))}
          />

          <div className="flex justify-end gap-2 border-t border-[#E2E8F0] pt-4">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setOverrideOrder(null)}
              disabled={isSubmittingOverride}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              isLoading={isSubmittingOverride}
              onClick={() => void handleSubmitOverride()}
            >
              Save Address & Move to Pack
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
