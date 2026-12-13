import { useMemo } from 'react';
import { Printer, ShieldCheck } from 'lucide-react';
import { Badge, Button, Modal } from '@/design-system';
import { formatINR } from '@/lib/formatters';
import type { AdminOrderRecord } from '@/services/admin/adminOrderService';
import { buildPackingSlipData } from '@/features/admin/lib/packingSlip';
import { formatShortDate, orderToPackingSlipInput } from './orderFormatters';

export interface PackingSlipPrintModalProps {
  order: AdminOrderRecord | null;
  onClose: () => void;
}

export function PackingSlipPrintModal({ order, onClose }: PackingSlipPrintModalProps) {
  const slip = useMemo(() => {
    if (!order) return null;
    return buildPackingSlipData(orderToPackingSlipInput(order));
  }, [order]);

  if (!order || !slip) {
    return null;
  }

  const handlePrint = () => {
    if (typeof window !== 'undefined') {
      window.print();
    }
  };

  return (
    <Modal
      isOpen={Boolean(order)}
      onClose={onClose}
      title={`Packing Slip · #${slip.orderNumber}`}
      description={
        slip.priceHidden
          ? 'Price-hidden gift slip active (hide_price_on_invoice = true)'
          : 'Standard itemized packing slip'
      }
      maxWidthClass="max-w-3xl"
    >
      <style>{`
        @media print {
          body * {
            visibility: hidden !important;
          }
          .admin-print-sheet,
          .admin-print-sheet * {
            visibility: visible !important;
          }
          .admin-print-sheet {
            position: fixed !important;
            left: 0 !important;
            top: 0 !important;
            width: 100% !important;
            background: #ffffff !important;
            color: #0f172a !important;
            padding: 12mm !important;
            border: none !important;
            box-shadow: none !important;
          }
          .admin-no-print {
            display: none !important;
          }
        }
      `}</style>

      <div className="space-y-4">
        <div className="admin-no-print flex flex-wrap items-center justify-between gap-3 rounded-sm border border-[#E2E8F0] bg-[#F8FAFC] px-4 py-3">
          <div className="flex items-center gap-2 text-xs font-medium text-[#0F172A]">
            <ShieldCheck className="h-4 w-4 text-emerald-700" aria-hidden="true" />
            {slip.priceHidden ? (
              <span>All monetary totals & unit prices are strictly stripped from this slip.</span>
            ) : (
              <span>Standard invoice pricing included on this slip.</span>
            )}
          </div>
          <Button size="sm" onClick={handlePrint}>
            <Printer className="h-4 w-4" aria-hidden="true" />
            Print A4 / A5 Slip
          </Button>
        </div>

        <div className="admin-print-sheet space-y-5 rounded-sm border border-[#E2E8F0] bg-white p-6 text-[#0F172A]">
          {/* Header */}
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#E2E8F0] pb-4">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
                Giftology Fulfilment Workshop
              </p>
              <h3 className="mt-1 text-xl font-semibold tracking-tight tabular-nums">
                Packing Slip #{slip.orderNumber}
              </h3>
              <p className="mt-0.5 text-xs text-slate-600 tabular-nums">
                Ordered: {formatShortDate(slip.createdAt)}
                {slip.scheduledDeliveryDate
                  ? ` · Target Delivery: ${formatShortDate(slip.scheduledDeliveryDate)}`
                  : ''}
                {slip.deliverySlot ? ` (${slip.deliverySlot})` : ''}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {slip.isGift && <Badge variant="brand">Gift Order</Badge>}
              {slip.priceHidden && <Badge variant="trust">Price-Hidden Slip</Badge>}
              {slip.unwrapToken && <Badge variant="subtle">QR Card Included</Badge>}
            </div>
          </div>

          {/* Address & Sender */}
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="rounded-sm border border-[#E2E8F0] bg-[#F8FAFC] p-3.5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Deliver To
              </p>
              <p className="mt-1 text-sm font-semibold text-[#0F172A]">{slip.recipientName}</p>
              {slip.recipientPhone && (
                <p className="text-xs text-slate-700 tabular-nums">Ph: {slip.recipientPhone}</p>
              )}
              {slip.shippingAddress ? (
                <div className="mt-1.5 text-xs leading-relaxed text-slate-700">
                  <p>{slip.shippingAddress.streetLine1}</p>
                  {slip.shippingAddress.streetLine2 && <p>{slip.shippingAddress.streetLine2}</p>}
                  {slip.shippingAddress.landmark && (
                    <p>Landmark: {slip.shippingAddress.landmark}</p>
                  )}
                  <p className="tabular-nums">
                    {slip.shippingAddress.city}, {slip.shippingAddress.state} —{' '}
                    {slip.shippingAddress.pincode}
                  </p>
                </div>
              ) : (
                <p className="mt-1.5 text-xs italic text-amber-700">
                  Address snapshot unavailable
                </p>
              )}
            </div>

            <div className="rounded-sm border border-[#E2E8F0] bg-[#F8FAFC] p-3.5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Gifting & Note Details
              </p>
              <p className="mt-1 text-xs text-slate-700">
                <span className="font-medium text-[#0F172A]">From:</span>{' '}
                {slip.senderName ?? 'Giftology Sender'}
              </p>
              {slip.giftMessage ? (
                <div className="mt-2 rounded-sm border border-dashed border-slate-300 bg-white p-2.5 text-xs italic text-slate-800">
                  “{slip.giftMessage}”
                </div>
              ) : (
                <p className="mt-2 text-xs text-slate-500">No printed gift card message.</p>
              )}
            </div>
          </div>

          {/* Line Items */}
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-y border-[#E2E8F0] bg-[#F8FAFC] text-[11px] uppercase tracking-wider text-slate-600">
                  <th className="px-3 py-2 font-semibold">Item & Assembly Spec</th>
                  <th className="px-3 py-2 font-semibold">SKU</th>
                  <th className="px-3 py-2 text-right font-semibold">Qty</th>
                  {!slip.priceHidden && (
                    <>
                      <th className="px-3 py-2 text-right font-semibold">Unit</th>
                      <th className="px-3 py-2 text-right font-semibold">Total</th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {slip.items.map((item) => (
                  <tr key={item.id} className="align-top">
                    <td className="px-3 py-2.5">
                      <p className="font-semibold text-[#0F172A]">
                        {item.title}{' '}
                        <span className="font-normal text-slate-500">({item.variantLabel})</span>
                      </p>
                      {item.isHamper && (
                        <div className="mt-1.5 rounded-sm border border-[#E2E8F0] bg-[#F8FAFC] p-2">
                          <p className="text-[11px] font-semibold text-slate-700">
                            Hamper Box: {item.hamperBoxTitle ?? 'Curated Box'}
                          </p>
                          {item.hamperComponents.length > 0 && (
                            <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[11px] text-slate-600">
                              {item.hamperComponents.map((comp, idx) => (
                                <li key={`${item.id}-comp-${idx}`}>
                                  {comp.quantity}× {comp.title} ({comp.variantLabel})
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      )}
                      {item.personalizationNotes && (
                        <p className="mt-1 text-[11px] font-medium text-slate-700">
                          Personalization: {item.personalizationNotes}
                        </p>
                      )}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-[11px] text-slate-600">
                      {item.sku ?? '—'}
                    </td>
                    <td className="px-3 py-2.5 text-right font-semibold tabular-nums">
                      {item.quantity}
                    </td>
                    {!slip.priceHidden && (
                      <>
                        <td className="px-3 py-2.5 text-right tabular-nums">
                          {item.unitPrice !== null ? formatINR(item.unitPrice) : '—'}
                        </td>
                        <td className="px-3 py-2.5 text-right font-semibold tabular-nums">
                          {item.lineTotal !== null ? formatINR(item.lineTotal) : '—'}
                        </td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {!slip.priceHidden && slip.orderTotal !== null && (
            <div className="flex justify-end border-t border-[#E2E8F0] pt-3">
              <div className="w-60 space-y-1 text-xs tabular-nums">
                <div className="flex justify-between text-slate-600">
                  <span>Subtotal</span>
                  <span>{formatINR(slip.subtotalAmount ?? 0)}</span>
                </div>
                {(slip.discountAmount ?? 0) > 0 && (
                  <div className="flex justify-between text-emerald-700">
                    <span>Discount</span>
                    <span>-{formatINR(slip.discountAmount ?? 0)}</span>
                  </div>
                )}
                <div className="flex justify-between text-slate-600">
                  <span>Shipping</span>
                  <span>{formatINR(slip.shippingAmount ?? 0)}</span>
                </div>
                <div className="flex justify-between border-t border-[#E2E8F0] pt-1.5 text-sm font-semibold text-[#0F172A]">
                  <span>Total Paid</span>
                  <span>{formatINR(slip.orderTotal)}</span>
                </div>
              </div>
            </div>
          )}

          {/* Assembly Instructions & QA */}
          <div className="grid gap-4 border-t border-[#E2E8F0] pt-4 sm:grid-cols-2">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Box Assembly Instructions
              </p>
              <ul className="mt-1.5 list-disc space-y-1 pl-4 text-xs text-slate-700">
                {slip.boxAssemblyInstructions.map((step, idx) => (
                  <li key={idx}>{step}</li>
                ))}
              </ul>
            </div>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Workshop QA Sign-Off
              </p>
              <ul className="mt-1.5 space-y-1.5 text-xs text-slate-700">
                {slip.qaCheckboxes.map((check, idx) => (
                  <li key={idx} className="flex items-start gap-2">
                    <span className="mt-0.5 inline-block h-3.5 w-3.5 shrink-0 rounded-[2px] border border-slate-500" />
                    <span>{check}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      </div>
    </Modal>
  );
}
