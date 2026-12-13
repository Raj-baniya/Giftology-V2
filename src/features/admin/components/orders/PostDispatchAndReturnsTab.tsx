import { useMemo, useState } from 'react';
import {
  AlertCircle,
  ClipboardCheck,
  History,
  RotateCcw,
  Truck,
} from 'lucide-react';
import { Badge, Button, Input, Modal, Textarea } from '@/design-system';
import { formatINR } from '@/lib/formatters';
import { useAuth } from '@/app/providers/AuthProvider';
import { useToast } from '@/app/providers/ToastProvider';
import {
  recordReturnInspection,
  triggerRazorpayRefund,
  updateOrderFulfillment,
  type AdminOrderRecord,
  type AdminReturnRequestRecord,
  type ReturnInspectionCondition,
  type ReturnInspectionResolution,
} from '@/services/admin/adminOrderService';
import { formatDateTime, resolveOrderRecipientName } from './orderFormatters';

export interface PostDispatchAndReturnsTabProps {
  orders: AdminOrderRecord[];
  onMutated: () => Promise<void> | void;
}

type PostDispatchSubFilter = 'all' | 'dispatched' | 'ndr' | 'delivered' | 'returns_refunds';

const OPERATIONS_REFUND_LIMIT_INR = 2500;

export function PostDispatchAndReturnsTab({
  orders,
  onMutated,
}: PostDispatchAndReturnsTabProps) {
  const { role } = useAuth();
  const { showToast } = useToast();

  const canManageFulfillment = role === 'super_admin' || role === 'operations';
  const canProcessRefund = role === 'super_admin' || role === 'operations';

  const [subFilter, setSubFilter] = useState<PostDispatchSubFilter>('all');

  // Timeline modal state
  const [timelineOrder, setTimelineOrder] = useState<AdminOrderRecord | null>(null);

  // NDR Triage modal state
  const [ndrOrder, setNdrOrder] = useState<AdminOrderRecord | null>(null);
  const [ndrTargetStatus, setNdrTargetStatus] = useState<'ndr' | 'dispatched' | 'delivered'>('ndr');
  const [ndrTag, setNdrTag] = useState('Customer unavailable — re-attempt requested');
  const [ndrNotes, setNdrNotes] = useState('');
  const [isSavingNdr, setIsSavingNdr] = useState(false);

  // Return inspection modal state
  const [inspectTarget, setInspectTarget] = useState<{
    order: AdminOrderRecord;
    ret: AdminReturnRequestRecord;
  } | null>(null);
  const [inspectionCondition, setInspectionCondition] =
    useState<ReturnInspectionCondition>('intact');
  const [inspectionResolution, setInspectionResolution] =
    useState<ReturnInspectionResolution>('inspected');
  const [inspectionNotes, setInspectionNotes] = useState('');
  const [isSavingInspection, setIsSavingInspection] = useState(false);

  // Refund modal state
  const [refundOrder, setRefundOrder] = useState<AdminOrderRecord | null>(null);
  const [refundAmount, setRefundAmount] = useState('');
  const [refundReason, setRefundReason] = useState('');
  const [restockInventory, setRestockInventory] = useState(false);
  const [isRefunding, setIsRefunding] = useState(false);

  const filteredOrders = useMemo(() => {
    switch (subFilter) {
      case 'dispatched':
        return orders.filter((o) => o.fulfillment_status === 'dispatched');
      case 'ndr':
        return orders.filter((o) => o.fulfillment_status === 'ndr');
      case 'delivered':
        return orders.filter((o) => o.fulfillment_status === 'delivered');
      case 'returns_refunds':
        return orders.filter(
          (o) =>
            o.fulfillment_status === 'returned' ||
            o.returnRequests.length > 0 ||
            o.refunds.length > 0 ||
            o.status === 'refunded',
        );
      default:
        return orders;
    }
  }, [orders, subFilter]);

  const openNdrModal = (order: AdminOrderRecord) => {
    setNdrOrder(order);
    setNdrTargetStatus(order.fulfillment_status === 'ndr' ? 'dispatched' : 'ndr');
    setNdrTag(
      order.shipment?.ndr_status ?? 'Customer unavailable — re-attempt requested',
    );
    setNdrNotes('');
  };

  const handleSaveNdr = async () => {
    if (!ndrOrder || !canManageFulfillment) return;
    setIsSavingNdr(true);
    try {
      await updateOrderFulfillment({
        orderId: ndrOrder.id,
        fulfillmentStatus: ndrTargetStatus,
        awbCode: ndrOrder.shipment?.awb_code ?? null,
        courierName: ndrOrder.shipment?.courier_name ?? null,
        ndrStatus: ndrTargetStatus === 'ndr' ? ndrTag.trim() : null,
        notes: ndrNotes.trim() || `NDR triage -> ${ndrTargetStatus}: ${ndrTag.trim()}`,
      });
      showToast({
        title: 'Shipment status updated',
        description: `Order #${ndrOrder.order_number} updated to ${ndrTargetStatus}.`,
        variant: 'success',
      });
      setNdrOrder(null);
      await onMutated();
    } catch (err) {
      showToast({
        title: 'NDR update failed',
        description: err instanceof Error ? err.message : 'Unable to update NDR status.',
        variant: 'error',
      });
    } finally {
      setIsSavingNdr(false);
    }
  };

  const openInspectModal = (order: AdminOrderRecord, ret: AdminReturnRequestRecord) => {
    setInspectTarget({ order, ret });
    setInspectionCondition(ret.inspection_condition ?? 'intact');
    setInspectionResolution(
      ret.status === 'refunded' || ret.status === 'rejected' ? ret.status : 'inspected',
    );
    setInspectionNotes(ret.notes ?? '');
  };

  const handleSaveInspection = async () => {
    if (!inspectTarget || !canManageFulfillment) return;
    setIsSavingInspection(true);
    try {
      await recordReturnInspection({
        returnId: inspectTarget.ret.id,
        condition: inspectionCondition,
        resolution: inspectionResolution,
        notes: inspectionNotes.trim() || null,
      });
      showToast({
        title: 'Return inspection recorded',
        description: `Return for #${inspectTarget.order.order_number} marked ${inspectionResolution}.`,
        variant: 'success',
      });
      setInspectTarget(null);
      await onMutated();
    } catch (err) {
      showToast({
        title: 'Inspection save failed',
        description: err instanceof Error ? err.message : 'Unable to save inspection.',
        variant: 'error',
      });
    } finally {
      setIsSavingInspection(false);
    }
  };

  const getRefundSummary = (order: AdminOrderRecord) => {
    const capturedPayment = order.payments.find(
      (p) => (p.status === 'captured' || p.status === 'refunded') && p.provider_payment_id,
    );
    const capturedAmount = capturedPayment ? capturedPayment.amount : order.total_amount;
    const refundedAmount = order.refunds
      .filter((r) => r.status === 'processed' || r.status === 'pending')
      .reduce((sum, r) => sum + r.amount, 0);
    const remaining = Math.max(0, Math.round((capturedAmount - refundedAmount) * 100) / 100);
    return {
      hasCapturedPayment: Boolean(capturedPayment),
      providerPaymentId: capturedPayment?.provider_payment_id ?? null,
      capturedAmount,
      refundedAmount,
      remaining,
    };
  };

  const openRefundModal = (order: AdminOrderRecord) => {
    const summary = getRefundSummary(order);
    setRefundOrder(order);
    setRefundAmount(summary.remaining > 0 ? String(summary.remaining) : '');
    setRefundReason('');
    setRestockInventory(false);
  };

  const handleSubmitRefund = async () => {
    if (!refundOrder || !canProcessRefund) return;
    const numericAmount = Number(refundAmount);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      showToast({
        title: 'Invalid refund amount',
        description: 'Enter a valid amount greater than ₹0.',
        variant: 'error',
      });
      return;
    }

    if (role === 'operations' && numericAmount > OPERATIONS_REFUND_LIMIT_INR) {
      showToast({
        title: 'Amount exceeds Operations cap',
        description: `Operations staff can refund up to ${formatINR(OPERATIONS_REFUND_LIMIT_INR)}. Escalate to Super Admin.`,
        variant: 'error',
      });
      return;
    }

    if (!refundReason.trim()) {
      showToast({
        title: 'Reason required',
        description: 'Provide a mandatory operational reason for audit compliance.',
        variant: 'error',
      });
      return;
    }

    setIsRefunding(true);
    try {
      const result = await triggerRazorpayRefund({
        orderId: refundOrder.id,
        amount: numericAmount,
        reason: refundReason.trim(),
        restock: restockInventory,
      });
      showToast({
        title: 'Razorpay refund processed',
        description: `Refund ${result.providerRefundId} (${result.paymentStatus}).`,
        variant: 'success',
      });
      setRefundOrder(null);
      await onMutated();
    } catch (err) {
      showToast({
        title: 'Refund failed',
        description: err instanceof Error ? err.message : 'Unable to process refund.',
        variant: 'error',
      });
    } finally {
      setIsRefunding(false);
    }
  };

  const refundSummary = refundOrder ? getRefundSummary(refundOrder) : null;

  return (
    <div className="space-y-4">
      {/* Sub-filter Pills */}
      <div className="flex flex-wrap items-center gap-2 rounded-sm border border-[#E2E8F0] bg-white px-4 py-3">
        {(
          [
            { id: 'all', label: `All (${orders.length})` },
            {
              id: 'dispatched',
              label: `Dispatched (${orders.filter((o) => o.fulfillment_status === 'dispatched').length})`,
            },
            {
              id: 'ndr',
              label: `NDR Triage (${orders.filter((o) => o.fulfillment_status === 'ndr').length})`,
            },
            {
              id: 'delivered',
              label: `Delivered (${orders.filter((o) => o.fulfillment_status === 'delivered').length})`,
            },
            {
              id: 'returns_refunds',
              label: `Returns & Refunds (${orders.filter((o) => o.fulfillment_status === 'returned' || o.returnRequests.length > 0 || o.refunds.length > 0).length})`,
            },
          ] as Array<{ id: PostDispatchSubFilter; label: string }>
        ).map((pill) => {
          const active = subFilter === pill.id;
          return (
            <button
              key={pill.id}
              type="button"
              onClick={() => setSubFilter(pill.id)}
              className={[
                'min-h-[36px] rounded-sm border px-3 text-xs font-medium tabular-nums transition-colors',
                active
                  ? 'border-[#0F172A] bg-[#0F172A] text-white'
                  : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#0F172A] hover:bg-slate-100',
              ].join(' ')}
            >
              {pill.label}
            </button>
          );
        })}
      </div>

      {filteredOrders.length === 0 ? (
        <div className="rounded-sm border border-[#E2E8F0] bg-white px-6 py-12 text-center">
          <p className="text-sm font-semibold text-[#0F172A]">
            No orders match this post-dispatch filter
          </p>
        </div>
      ) : (
        <>
          {/* Desktop Table */}
          <div className="hidden overflow-x-auto rounded-sm border border-[#E2E8F0] bg-white lg:block">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="sticky top-0 z-10 border-b border-[#E2E8F0] bg-[#F8FAFC] text-[11px] uppercase tracking-wider text-slate-600">
                <tr>
                  <th className="px-4 py-3 font-semibold">Order</th>
                  <th className="px-4 py-3 font-semibold">Shipment / AWB</th>
                  <th className="px-4 py-3 font-semibold">Status & Returns</th>
                  <th className="px-4 py-3 text-right font-semibold">Paid / Refunded</th>
                  <th className="px-4 py-3 text-right font-semibold">Operations</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {filteredOrders.map((order) => {
                  const summary = getRefundSummary(order);
                  const latestReturn = order.returnRequests[0] ?? null;

                  return (
                    <tr key={order.id} className="hover:bg-[#F8FAFC]/80">
                      <td className="px-4 py-3 align-top">
                        <p className="font-semibold text-[#0F172A] tabular-nums">
                          #{order.order_number}
                        </p>
                        <p className="mt-0.5 text-[11px] text-slate-600">
                          {resolveOrderRecipientName(order)}
                        </p>
                        <p className="text-[11px] text-slate-500 tabular-nums">
                          {formatDateTime(order.created_at)}
                        </p>
                      </td>
                      <td className="px-4 py-3 align-top">
                        {order.shipment ? (
                          <div className="space-y-0.5">
                            <p className="font-mono text-xs font-medium text-[#0F172A]">
                              {order.shipment.awb_code ?? 'No AWB'}
                            </p>
                            <p className="text-[11px] text-slate-600">
                              {order.shipment.courier_name ?? order.shipment.provider}
                            </p>
                            {order.shipment.ndr_status && (
                              <Badge className="mt-1 border-amber-300 bg-amber-50 text-[11px] text-amber-800">
                                NDR: {order.shipment.ndr_status}
                              </Badge>
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-400">No shipment record</span>
                        )}
                      </td>
                      <td className="px-4 py-3 align-top">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge
                            variant={
                              order.fulfillment_status === 'delivered'
                                ? 'trust'
                                : order.fulfillment_status === 'ndr'
                                  ? 'brand'
                                  : 'subtle'
                            }
                          >
                            {order.fulfillment_status.replace(/_/g, ' ')}
                          </Badge>
                          {latestReturn && (
                            <Badge className="border-slate-300 bg-slate-100 text-slate-800">
                              Return: {latestReturn.status}
                            </Badge>
                          )}
                        </div>
                        {latestReturn && (
                          <p className="mt-1 text-[11px] text-slate-600">
                            Reason: {latestReturn.reason}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right align-top tabular-nums">
                        <p className="font-semibold text-[#0F172A]">
                          {formatINR(order.total_amount)}
                        </p>
                        {summary.refundedAmount > 0 && (
                          <p className="text-[11px] font-medium text-red-700">
                            Refunded: {formatINR(summary.refundedAmount)}
                          </p>
                        )}
                        <p className="text-[11px] text-slate-500">
                          {order.payment_status.replace(/_/g, ' ')}
                        </p>
                      </td>
                      <td className="px-4 py-3 align-top">
                        <div className="flex flex-wrap justify-end gap-2">
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => setTimelineOrder(order)}
                          >
                            <History className="h-3.5 w-3.5" aria-hidden="true" />
                            Timeline
                          </Button>
                          {canManageFulfillment && (
                            <Button
                              variant="subtle"
                              size="sm"
                              onClick={() => openNdrModal(order)}
                            >
                              <Truck className="h-3.5 w-3.5" aria-hidden="true" />
                              NDR / Status
                            </Button>
                          )}
                          {canManageFulfillment && latestReturn && (
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => openInspectModal(order, latestReturn)}
                            >
                              <ClipboardCheck className="h-3.5 w-3.5" aria-hidden="true" />
                              Inspect Return
                            </Button>
                          )}
                          {canProcessRefund &&
                            summary.hasCapturedPayment &&
                            summary.remaining > 0 && (
                              <Button
                                variant="primary"
                                size="sm"
                                onClick={() => openRefundModal(order)}
                              >
                                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                                Refund
                              </Button>
                            )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile / Handheld Cards */}
          <div className="grid gap-3 lg:hidden">
            {filteredOrders.map((order) => {
              const summary = getRefundSummary(order);
              const latestReturn = order.returnRequests[0] ?? null;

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
                      <p className="text-xs text-slate-600">{resolveOrderRecipientName(order)}</p>
                    </div>
                    <div className="text-right tabular-nums">
                      <p className="text-sm font-semibold text-[#0F172A]">
                        {formatINR(order.total_amount)}
                      </p>
                      {summary.refundedAmount > 0 && (
                        <p className="text-[11px] text-red-700">
                          -{formatINR(summary.refundedAmount)}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    <Badge variant="subtle">{order.fulfillment_status.replace(/_/g, ' ')}</Badge>
                    {order.shipment?.awb_code && (
                      <Badge variant="default" className="font-mono">
                        {order.shipment.awb_code}
                      </Badge>
                    )}
                    {latestReturn && <Badge variant="brand">Return: {latestReturn.status}</Badge>}
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <Button variant="secondary" size="sm" onClick={() => setTimelineOrder(order)}>
                      Timeline
                    </Button>
                    {canManageFulfillment && (
                      <Button variant="subtle" size="sm" onClick={() => openNdrModal(order)}>
                        NDR / Status
                      </Button>
                    )}
                    {canManageFulfillment && latestReturn && (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => openInspectModal(order, latestReturn)}
                      >
                        Inspect
                      </Button>
                    )}
                    {canProcessRefund && summary.hasCapturedPayment && summary.remaining > 0 && (
                      <Button variant="primary" size="sm" onClick={() => openRefundModal(order)}>
                        Refund
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}

      {/* Order Status History Timeline Modal */}
      <Modal
        isOpen={Boolean(timelineOrder)}
        onClose={() => setTimelineOrder(null)}
        title={`Order Audit Timeline · #${timelineOrder?.order_number ?? ''}`}
        description="Chronological transitions recorded in order_status_history."
        maxWidthClass="max-w-xl"
      >
        {timelineOrder && (
          <div className="space-y-3">
            {timelineOrder.statusHistory.length === 0 ? (
              <p className="text-xs text-slate-500">No status history entries recorded yet.</p>
            ) : (
              <ol className="relative space-y-4 border-l border-[#E2E8F0] pl-5">
                {timelineOrder.statusHistory.map((entry) => (
                  <li key={entry.id} className="relative">
                    <span className="absolute -left-[25px] top-1 h-2.5 w-2.5 rounded-full border-2 border-white bg-[#0F172A]" />
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs font-semibold text-[#0F172A]">
                        {entry.from_status ? `${entry.from_status} → ` : ''}
                        {entry.to_status}
                      </p>
                      <span className="text-[11px] text-slate-500 tabular-nums">
                        {formatDateTime(entry.created_at)}
                      </span>
                    </div>
                    {entry.notes && (
                      <p className="mt-1 text-xs text-slate-600">{entry.notes}</p>
                    )}
                  </li>
                ))}
              </ol>
            )}
          </div>
        )}
      </Modal>

      {/* NDR Triage & Status Modal */}
      <Modal
        isOpen={Boolean(ndrOrder)}
        onClose={() => setNdrOrder(null)}
        title={`NDR & Courier Triage · #${ndrOrder?.order_number ?? ''}`}
        description="Log failed delivery instructions, schedule re-attempt, or mark delivered."
        maxWidthClass="max-w-lg"
      >
        <div className="space-y-3">
          <div>
            <p className="mb-1.5 text-xs font-medium text-[#0F172A]">Target Fulfilment Stage</p>
            <div className="grid grid-cols-3 gap-2">
              {(['ndr', 'dispatched', 'delivered'] as const).map((statusOption) => (
                <button
                  key={statusOption}
                  type="button"
                  onClick={() => setNdrTargetStatus(statusOption)}
                  className={[
                    'min-h-[40px] rounded-sm border px-2 text-xs font-medium uppercase tracking-wide',
                    ndrTargetStatus === statusOption
                      ? 'border-[#0F172A] bg-[#0F172A] text-white'
                      : 'border-[#E2E8F0] bg-white text-[#0F172A] hover:bg-[#F8FAFC]',
                  ].join(' ')}
                >
                  {statusOption}
                </button>
              ))}
            </div>
          </div>

          {ndrTargetStatus === 'ndr' && (
            <Input
              label="NDR Reason / Courier Code"
              value={ndrTag}
              onChange={(e) => setNdrTag(e.target.value)}
              required
            />
          )}

          <Textarea
            label="Landmark / Recipient Contact Instructions"
            value={ndrNotes}
            onChange={(e) => setNdrNotes(e.target.value)}
            placeholder="e.g., Recipient confirmed availability after 5 PM near Gate 2"
            rows={3}
          />

          <div className="flex justify-end gap-2 border-t border-[#E2E8F0] pt-3">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setNdrOrder(null)}
              disabled={isSavingNdr}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              isLoading={isSavingNdr}
              onClick={() => void handleSaveNdr()}
            >
              Update Fulfilment
            </Button>
          </div>
        </div>
      </Modal>

      {/* Return Inspection Modal */}
      <Modal
        isOpen={Boolean(inspectTarget)}
        onClose={() => setInspectTarget(null)}
        title={`Workshop Return Inspection · #${inspectTarget?.order.order_number ?? ''}`}
        description="Log physical condition upon receipt in the workshop."
        maxWidthClass="max-w-lg"
      >
        <div className="space-y-4">
          <div>
            <p className="mb-1.5 text-xs font-medium text-[#0F172A]">Physical Condition</p>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { value: 'intact', label: 'Intact' },
                  { value: 'damaged_in_transit', label: 'Damaged in Transit' },
                  { value: 'opened_seals', label: 'Opened Seals' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setInspectionCondition(opt.value)}
                  className={[
                    'min-h-[42px] rounded-sm border px-2 text-xs font-medium',
                    inspectionCondition === opt.value
                      ? 'border-[#0F172A] bg-[#0F172A] text-white'
                      : 'border-[#E2E8F0] bg-white text-[#0F172A] hover:bg-[#F8FAFC]',
                  ].join(' ')}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <p className="mb-1.5 text-xs font-medium text-[#0F172A]">Inspection Resolution</p>
            <div className="grid grid-cols-3 gap-2">
              {(['inspected', 'refunded', 'rejected'] as const).map((res) => (
                <button
                  key={res}
                  type="button"
                  onClick={() => setInspectionResolution(res)}
                  className={[
                    'min-h-[42px] rounded-sm border px-2 text-xs font-medium capitalize',
                    inspectionResolution === res
                      ? 'border-[#0F172A] bg-[#0F172A] text-white'
                      : 'border-[#E2E8F0] bg-white text-[#0F172A] hover:bg-[#F8FAFC]',
                  ].join(' ')}
                >
                  {res}
                </button>
              ))}
            </div>
          </div>

          <Textarea
            label="Inspection Notes"
            value={inspectionNotes}
            onChange={(e) => setInspectionNotes(e.target.value)}
            placeholder="Describe packaging seal state, engraving condition, or damage details."
            rows={3}
          />

          <div className="flex justify-end gap-2 border-t border-[#E2E8F0] pt-3">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setInspectTarget(null)}
              disabled={isSavingInspection}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              isLoading={isSavingInspection}
              onClick={() => void handleSaveInspection()}
            >
              Save Inspection
            </Button>
          </div>
        </div>
      </Modal>

      {/* Server-Side Razorpay Refund Modal */}
      <Modal
        isOpen={Boolean(refundOrder)}
        onClose={() => setRefundOrder(null)}
        title={`Process Razorpay Refund · #${refundOrder?.order_number ?? ''}`}
        description="Executes server-side Razorpay refund and writes an immutable entry to the refunds ledger."
        maxWidthClass="max-w-lg"
      >
        {refundOrder && refundSummary && (
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-2 rounded-sm border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-xs tabular-nums">
              <div>
                <p className="text-slate-500">Captured</p>
                <p className="font-semibold text-[#0F172A]">
                  {formatINR(refundSummary.capturedAmount)}
                </p>
              </div>
              <div>
                <p className="text-slate-500">Already Refunded</p>
                <p className="font-semibold text-red-700">
                  {formatINR(refundSummary.refundedAmount)}
                </p>
              </div>
              <div>
                <p className="text-slate-500">Remaining</p>
                <p className="font-semibold text-emerald-700">
                  {formatINR(refundSummary.remaining)}
                </p>
              </div>
            </div>

            {role === 'operations' && (
              <div className="flex items-start gap-2 rounded-sm border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  Operations role refund ceiling is{' '}
                  <strong className="tabular-nums">
                    {formatINR(OPERATIONS_REFUND_LIMIT_INR)}
                  </strong>
                  . Higher refunds require Super Admin execution.
                </span>
              </div>
            )}

            <Input
              label="Refund Amount (INR)"
              type="number"
              min="1"
              step="0.01"
              max={refundSummary.remaining}
              value={refundAmount}
              onChange={(e) => setRefundAmount(e.target.value)}
              required
            />

            <Textarea
              label="Operational Reason (Mandatory for Audit)"
              value={refundReason}
              onChange={(e) => setRefundReason(e.target.value)}
              placeholder="e.g., Damaged ceramic mug in transit (AWB claim filed)"
              rows={2}
              required
            />

            <label className="flex cursor-pointer items-center gap-2 text-xs text-[#0F172A]">
              <input
                type="checkbox"
                checked={restockInventory}
                onChange={(e) => setRestockInventory(e.target.checked)}
                className="h-4 w-4 rounded-sm border-slate-300"
              />
              Restock capped limited-edition items (`track_inventory = true` only)
            </label>

            <div className="flex justify-end gap-2 border-t border-[#E2E8F0] pt-3">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setRefundOrder(null)}
                disabled={isRefunding}
              >
                Cancel
              </Button>
              <Button
                variant="primary"
                size="sm"
                isLoading={isRefunding}
                onClick={() => void handleSubmitRefund()}
              >
                Execute Razorpay Refund
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
