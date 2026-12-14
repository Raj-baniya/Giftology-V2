import { useMemo, useState } from 'react';
import { PackageCheck, Printer, QrCode, Truck } from 'lucide-react';
import { Badge, Button, Input, Modal, Textarea } from '@/design-system';
import { formatINR } from '@/lib/formatters';
import { useAuth } from '@/app/providers/AuthProvider';
import { useToast } from '@/app/providers/ToastProvider';
import {
  createShiprocketShipment,
  updateOrderFulfillment,
  type AdminOrderRecord,
} from '@/services/admin/adminOrderService';
import { PackingSlipPrintModal } from './PackingSlipPrintModal';
import { QrGreetingSheetModal } from './QrGreetingSheetModal';
import {
  formatDateTime,
  formatShortDate,
  resolveOrderRecipientName,
} from './orderFormatters';

export interface ReadyToPackTabProps {
  orders: AdminOrderRecord[];
  onMutated: () => Promise<void> | void;
}

export function ReadyToPackTab({ orders, onMutated }: ReadyToPackTabProps) {
  const { role } = useAuth();
  const { showToast } = useToast();

  const canDispatch = role === 'super_admin' || role === 'operations';

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [slipOrder, setSlipOrder] = useState<AdminOrderRecord | null>(null);
  const [qrPrintOrders, setQrPrintOrders] = useState<AdminOrderRecord[]>([]);

  const [dispatchOrder, setDispatchOrder] = useState<AdminOrderRecord | null>(null);
  const [awbCode, setAwbCode] = useState('');
  const [courierName, setCourierName] = useState('BlueDart Air');
  const [dispatchNotes, setDispatchNotes] = useState('');
  const [isDispatching, setIsDispatching] = useState(false);
  const [isBulkDispatching, setIsBulkDispatching] = useState(false);

  const selectedOrders = useMemo(
    () => orders.filter((o) => selectedIds.includes(o.id)),
    [orders, selectedIds],
  );

  const printableSelectedQrCount = useMemo(
    () => selectedOrders.filter((o) => Boolean(o.unwrapCard?.token)).length,
    [selectedOrders],
  );

  const allSelected = orders.length > 0 && selectedIds.length === orders.length;

  const toggleSelectAll = () => {
    if (allSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(orders.map((o) => o.id));
    }
  };

  const toggleSelectOne = (orderId: string) => {
    setSelectedIds((prev) =>
      prev.includes(orderId) ? prev.filter((id) => id !== orderId) : [...prev, orderId],
    );
  };

  const openDispatchModal = (order: AdminOrderRecord) => {
    setDispatchOrder(order);
    setAwbCode(order.shipment?.awb_code ?? '');
    setCourierName(order.shipment?.courier_name ?? 'BlueDart Air');
    setDispatchNotes('');
  };

  const handleAutoCreateShipment = async () => {
    if (!dispatchOrder || !canDispatch) return;
    setIsDispatching(true);
    try {
      const created = await createShiprocketShipment({
        orderId: dispatchOrder.id,
        ...(awbCode.trim() ? { awbCode: awbCode.trim() } : {}),
        ...(courierName.trim() ? { courierName: courierName.trim() } : {}),
      });
      showToast({
        title: 'Shiprocket shipment created',
        description: `Order #${dispatchOrder.order_number} assigned AWB ${created.awbCode} (${created.courierName}).`,
        variant: 'success',
      });
      setDispatchOrder(null);
      setSelectedIds((prev) => prev.filter((id) => id !== dispatchOrder.id));
      await onMutated();
    } catch (err) {
      showToast({
        title: 'Auto-shipment failed',
        description: err instanceof Error ? err.message : 'Unable to create shipment.',
        variant: 'error',
      });
    } finally {
      setIsDispatching(false);
    }
  };

  const handleConfirmDispatch = async () => {
    if (!dispatchOrder || !canDispatch) return;
    if (!awbCode.trim() || !courierName.trim()) {
      showToast({
        title: 'AWB & Courier required',
        description: 'Enter a valid AWB tracking number and courier name.',
        variant: 'error',
      });
      return;
    }

    setIsDispatching(true);
    try {
      await updateOrderFulfillment({
        orderId: dispatchOrder.id,
        fulfillmentStatus: 'dispatched',
        awbCode: awbCode.trim(),
        courierName: courierName.trim(),
        notes: dispatchNotes.trim() || null,
      });
      showToast({
        title: 'Shipment dispatched',
        description: `Order #${dispatchOrder.order_number} assigned AWB ${awbCode.trim()}.`,
        variant: 'success',
      });
      setDispatchOrder(null);
      setSelectedIds((prev) => prev.filter((id) => id !== dispatchOrder.id));
      await onMutated();
    } catch (err) {
      showToast({
        title: 'Dispatch failed',
        description: err instanceof Error ? err.message : 'Unable to assign AWB.',
        variant: 'error',
      });
    } finally {
      setIsDispatching(false);
    }
  };

  const handleBulkDispatch = async () => {
    if (!canDispatch || selectedOrders.length === 0) return;
    setIsBulkDispatching(true);
    let successCount = 0;
    try {
      for (const order of selectedOrders) {
        await updateOrderFulfillment({
          orderId: order.id,
          fulfillmentStatus: 'dispatched',
          awbCode: order.shipment?.awb_code ?? `SR-${order.order_number}`,
          courierName: order.shipment?.courier_name ?? 'Shiprocket Express',
          notes: 'Batch workshop dispatch',
        });
        successCount += 1;
      }
      showToast({
        title: 'Bulk dispatch complete',
        description: `${successCount} order(s) transitioned to Dispatched.`,
        variant: 'success',
      });
      setSelectedIds([]);
      await onMutated();
    } catch (err) {
      showToast({
        title: 'Bulk dispatch partially failed',
        description: err instanceof Error ? err.message : 'Error during batch dispatch.',
        variant: 'error',
      });
      await onMutated();
    } finally {
      setIsBulkDispatching(false);
    }
  };

  if (orders.length === 0) {
    return (
      <div className="rounded-sm border border-[#E2E8F0] bg-white px-6 py-12 text-center">
        <p className="text-sm font-semibold text-[#0F172A]">Packing line is clear</p>
        <p className="mt-1 text-xs text-slate-500">
          Confirmed orders with approved proofs and valid addresses appear here for packing.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Batch Operations Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-sm border border-[#E2E8F0] bg-white px-4 py-3">
        <div className="flex items-center gap-3 text-xs text-slate-700">
          <label className="inline-flex cursor-pointer items-center gap-2 font-medium text-[#0F172A]">
            <input
              type="checkbox"
              checked={allSelected}
              onChange={toggleSelectAll}
              className="h-4 w-4 rounded-sm border-slate-300"
            />
            Select All ({orders.length})
          </label>
          {selectedIds.length > 0 && (
            <Badge variant="subtle" className="tabular-nums">
              {selectedIds.length} selected
            </Badge>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            disabled={printableSelectedQrCount === 0}
            onClick={() => setQrPrintOrders(selectedOrders)}
          >
            <QrCode className="h-4 w-4" aria-hidden="true" />
            Batch Print QR Sheet ({printableSelectedQrCount})
          </Button>
          {canDispatch && (
            <Button
              variant="primary"
              size="sm"
              disabled={selectedOrders.length === 0}
              isLoading={isBulkDispatching}
              onClick={() => void handleBulkDispatch()}
            >
              <PackageCheck className="h-4 w-4" aria-hidden="true" />
              Bulk Dispatch ({selectedOrders.length})
            </Button>
          )}
        </div>
      </div>

      {/* Desktop Packing Table */}
      <div className="hidden overflow-x-auto rounded-sm border border-[#E2E8F0] bg-white lg:block">
        <table className="w-full border-collapse text-left text-xs">
          <thead className="sticky top-0 z-10 border-b border-[#E2E8F0] bg-[#F8FAFC] text-[11px] uppercase tracking-wider text-slate-600">
            <tr>
              <th className="w-10 px-4 py-3">
                <span className="sr-only">Select</span>
              </th>
              <th className="px-4 py-3 font-semibold">Order & Delivery SLA</th>
              <th className="px-4 py-3 font-semibold">Recipient & City</th>
              <th className="px-4 py-3 font-semibold">Packing Spec</th>
              <th className="px-4 py-3 text-right font-semibold">Amount</th>
              <th className="px-4 py-3 text-right font-semibold">Print & Dispatch</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E2E8F0]">
            {orders.map((order) => {
              const isSelected = selectedIds.includes(order.id);
              const city =
                typeof order.shipping_address_snapshot?.city === 'string'
                  ? order.shipping_address_snapshot.city
                  : '—';
              const pincode =
                typeof order.shipping_address_snapshot?.pincode === 'string'
                  ? order.shipping_address_snapshot.pincode
                  : '';

              return (
                <tr key={order.id} className="hover:bg-[#F8FAFC]/80">
                  <td className="px-4 py-3 align-top">
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={() => toggleSelectOne(order.id)}
                      aria-label={`Select order ${order.order_number}`}
                      className="mt-0.5 h-4 w-4 rounded-sm border-slate-300"
                    />
                  </td>
                  <td className="px-4 py-3 align-top">
                    <p className="font-semibold text-[#0F172A] tabular-nums">
                      #{order.order_number}
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                      {formatDateTime(order.created_at)}
                    </p>
                    {order.scheduled_delivery_date && (
                      <p className="mt-1 text-[11px] font-medium text-emerald-700 tabular-nums">
                        Target: {formatShortDate(order.scheduled_delivery_date)}
                      </p>
                    )}
                  </td>
                  <td className="px-4 py-3 align-top">
                    <p className="font-medium text-[#0F172A]">
                      {resolveOrderRecipientName(order)}
                    </p>
                    <p className="text-[11px] text-slate-600 tabular-nums">
                      {city} {pincode ? `· ${pincode}` : ''}
                    </p>
                  </td>
                  <td className="px-4 py-3 align-top">
                    <div className="flex flex-wrap gap-1.5">
                      {order.hide_price_on_invoice && (
                        <Badge variant="trust" className="text-[11px]">
                          Price Hidden
                        </Badge>
                      )}
                      {order.unwrapCard ? (
                        <Badge variant="brand" className="text-[11px]">
                          QR Card
                        </Badge>
                      ) : (
                        <Badge variant="subtle" className="text-[11px]">
                          Standard
                        </Badge>
                      )}
                      {order.items.some((i) => Boolean(i.hamper_config)) && (
                        <Badge variant="subtle" className="text-[11px]">
                          Hamper
                        </Badge>
                      )}
                    </div>
                    <p className="mt-1 text-[11px] text-slate-600">
                      {order.items.map((i) => `${i.quantity}× ${i.product_title_snapshot}`).join(', ')}
                    </p>
                  </td>
                  <td className="px-4 py-3 text-right align-top font-semibold text-[#0F172A] tabular-nums">
                    {formatINR(order.total_amount)}
                  </td>
                  <td className="px-4 py-3 align-top">
                    <div className="flex flex-wrap justify-end gap-2">
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => setSlipOrder(order)}
                      >
                        <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                        Packing Slip
                      </Button>
                      {order.unwrapCard && (
                        <Button
                          variant="subtle"
                          size="sm"
                          onClick={() => setQrPrintOrders([order])}
                        >
                          <QrCode className="h-3.5 w-3.5" aria-hidden="true" />
                          QR Card
                        </Button>
                      )}
                      {canDispatch && (
                        <Button
                          variant="primary"
                          size="sm"
                          onClick={() => openDispatchModal(order)}
                        >
                          <Truck className="h-3.5 w-3.5" aria-hidden="true" />
                          Create Shipment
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

      {/* Handheld Packing Cards */}
      <div className="grid gap-3 lg:hidden">
        {orders.map((order) => {
          const isSelected = selectedIds.includes(order.id);
          return (
            <div
              key={order.id}
              className="space-y-3 rounded-sm border border-[#E2E8F0] bg-white p-4"
            >
              <div className="flex items-start justify-between gap-2">
                <label className="flex items-start gap-2.5">
                  <input
                    type="checkbox"
                    checked={isSelected}
                    onChange={() => toggleSelectOne(order.id)}
                    className="mt-1 h-4 w-4 rounded-sm border-slate-300"
                  />
                  <div>
                    <p className="text-sm font-semibold text-[#0F172A] tabular-nums">
                      #{order.order_number}
                    </p>
                    <p className="text-xs text-slate-600">{resolveOrderRecipientName(order)}</p>
                  </div>
                </label>
                <span className="text-sm font-semibold text-[#0F172A] tabular-nums">
                  {formatINR(order.total_amount)}
                </span>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {order.hide_price_on_invoice && <Badge variant="trust">Price Hidden</Badge>}
                {order.unwrapCard && <Badge variant="brand">QR Card</Badge>}
              </div>

              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" size="sm" onClick={() => setSlipOrder(order)}>
                  <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                  Slip
                </Button>
                {order.unwrapCard && (
                  <Button
                    variant="subtle"
                    size="sm"
                    onClick={() => setQrPrintOrders([order])}
                  >
                    <QrCode className="h-3.5 w-3.5" aria-hidden="true" />
                    QR
                  </Button>
                )}
                {canDispatch && (
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => openDispatchModal(order)}
                  >
                    <Truck className="h-3.5 w-3.5" aria-hidden="true" />
                    Dispatch
                  </Button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Printable Modals */}
      <PackingSlipPrintModal order={slipOrder} onClose={() => setSlipOrder(null)} />
      <QrGreetingSheetModal
        orders={qrPrintOrders}
        onClose={() => setQrPrintOrders([])}
      />

      {/* Assign Courier AWB / Create Shipment Modal */}
      <Modal
        isOpen={Boolean(dispatchOrder)}
        onClose={() => setDispatchOrder(null)}
        title={`Assign Courier AWB · #${dispatchOrder?.order_number ?? ''}`}
        description="Creates or updates the shipment record and marks the order as Dispatched."
        maxWidthClass="max-w-lg"
      >
        <div className="space-y-3">
          <Input
            label="Courier Partner"
            value={courierName}
            onChange={(e) => setCourierName(e.target.value)}
            placeholder="e.g., BlueDart Air / Delhivery Express"
            required
          />
          <Input
            label="AWB Tracking Code"
            value={awbCode}
            onChange={(e) => setAwbCode(e.target.value)}
            placeholder="e.g., BD892341209IN"
            required
          />
          <Textarea
            label="Dispatch Handover Note (Optional)"
            value={dispatchNotes}
            onChange={(e) => setDispatchNotes(e.target.value)}
            placeholder="Package weight, fragile seal or courier batch reference"
            rows={2}
          />
          <div className="flex flex-wrap justify-between gap-2 border-t border-[#E2E8F0] pt-3">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setDispatchOrder(null)}
              disabled={isDispatching}
            >
              Cancel
            </Button>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="secondary"
                size="sm"
                isLoading={isDispatching}
                onClick={() => void handleConfirmDispatch()}
              >
                Save Manual AWB
              </Button>
              <Button
                variant="primary"
                size="sm"
                isLoading={isDispatching}
                onClick={() => void handleAutoCreateShipment()}
              >
                Create Shiprocket Shipment
              </Button>
            </div>
          </div>
        </div>
      </Modal>
    </div>
  );
}
