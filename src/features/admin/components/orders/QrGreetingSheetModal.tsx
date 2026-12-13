import { useEffect, useState } from 'react';
import { Download, Printer, QrCode } from 'lucide-react';
import { Badge, Button, Modal, Skeleton } from '@/design-system';
import type { AdminOrderRecord } from '@/services/admin/adminOrderService';
import {
  generateQrDataUrl,
  generateQrSvg,
  generateUnwrapUrl,
} from '@/features/admin/lib/qrGenerator';
import {
  resolveOrderGiftMessage,
  resolveOrderRecipientName,
  resolveOrderSenderName,
} from './orderFormatters';

export interface QrGreetingSheetModalProps {
  orders: AdminOrderRecord[];
  onClose: () => void;
}

interface RenderedQrCard {
  orderId: string;
  orderNumber: string;
  recipientName: string;
  senderName: string | null;
  giftMessage: string | null;
  mediaType: string;
  unwrapUrl: string;
  svgMarkup: string;
  pngDataUrl: string;
}

export function QrGreetingSheetModal({ orders, onClose }: QrGreetingSheetModalProps) {
  const [cards, setCards] = useState<RenderedQrCard[]>([]);
  const [isGenerating, setIsGenerating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const isOpen = orders.length > 0;

  useEffect(() => {
    let active = true;

    async function buildCards() {
      const printableOrders = orders.filter((o) => Boolean(o.unwrapCard?.token));
      if (printableOrders.length === 0) {
        setCards([]);
        return;
      }

      setIsGenerating(true);
      setErrorMsg(null);
      try {
        const rendered = await Promise.all(
          printableOrders.map(async (order) => {
            const token = order.unwrapCard!.token;
            const unwrapUrl = generateUnwrapUrl(token);
            const [svgMarkup, pngDataUrl] = await Promise.all([
              generateQrSvg(unwrapUrl),
              generateQrDataUrl(unwrapUrl),
            ]);

            return {
              orderId: order.id,
              orderNumber: order.order_number,
              recipientName:
                order.unwrapCard?.recipient_name ?? resolveOrderRecipientName(order),
              senderName: order.unwrapCard?.sender_name ?? resolveOrderSenderName(order),
              giftMessage: order.unwrapCard?.message_text ?? resolveOrderGiftMessage(order),
              mediaType: order.unwrapCard?.media_type ?? 'animated_note',
              unwrapUrl,
              svgMarkup,
              pngDataUrl,
            };
          }),
        );

        if (active) {
          setCards(rendered);
        }
      } catch (err) {
        if (active) {
          setErrorMsg(err instanceof Error ? err.message : 'Failed to render QR cards.');
        }
      } finally {
        if (active) {
          setIsGenerating(false);
        }
      }
    }

    void buildCards();

    return () => {
      active = false;
    };
  }, [orders]);

  if (!isOpen) return null;

  const handlePrint = () => {
    if (typeof window !== 'undefined') {
      window.print();
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={`Dynamic QR Greeting Card Sheet (${cards.length})`}
      description="High-resolution vector QR cards pointing to /unwrap/:token for card-stock batch printing."
      maxWidthClass="max-w-4xl"
    >
      <style>{`
        @media print {
          body * {
            visibility: hidden !important;
          }
          .admin-qr-print-sheet,
          .admin-qr-print-sheet * {
            visibility: visible !important;
          }
          .admin-qr-print-sheet {
            position: fixed !important;
            left: 0 !important;
            top: 0 !important;
            width: 100% !important;
            background: #ffffff !important;
            padding: 10mm !important;
          }
          .admin-no-print {
            display: none !important;
          }
        }
      `}</style>

      <div className="space-y-4">
        <div className="admin-no-print flex flex-wrap items-center justify-between gap-3 rounded-sm border border-[#E2E8F0] bg-[#F8FAFC] px-4 py-3">
          <div className="flex items-center gap-2 text-xs text-slate-700">
            <QrCode className="h-4 w-4 text-[#0F172A]" aria-hidden="true" />
            <span>
              Cards generated: <strong className="tabular-nums">{cards.length}</strong> (A4 2-up
              card-stock grid)
            </span>
          </div>
          <Button size="sm" onClick={handlePrint} disabled={isGenerating || cards.length === 0}>
            <Printer className="h-4 w-4" aria-hidden="true" />
            Print QR Sheet
          </Button>
        </div>

        {isGenerating && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Skeleton className="h-64 w-full" />
            <Skeleton className="h-64 w-full" />
          </div>
        )}

        {errorMsg && (
          <div className="rounded-sm border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
            {errorMsg}
          </div>
        )}

        {!isGenerating && !errorMsg && cards.length === 0 && (
          <div className="rounded-sm border border-[#E2E8F0] bg-[#F8FAFC] px-4 py-8 text-center text-sm text-slate-600">
            None of the selected orders have a Digital Unwrap QR Card attached.
          </div>
        )}

        {!isGenerating && cards.length > 0 && (
          <div className="admin-qr-print-sheet grid gap-5 sm:grid-cols-2">
            {cards.map((card) => (
              <div
                key={card.orderId}
                className="flex flex-col justify-between rounded-sm border border-[#E2E8F0] bg-white p-5 text-[#0F172A] break-inside-avoid"
              >
                <div className="flex items-start justify-between gap-2 border-b border-[#E2E8F0] pb-3">
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-500">
                      Giftology Digital Unwrap
                    </p>
                    <p className="mt-0.5 text-sm font-semibold">
                      For {card.recipientName}
                    </p>
                    {card.senderName && (
                      <p className="text-xs text-slate-600">From {card.senderName}</p>
                    )}
                  </div>
                  <Badge variant="subtle" className="tabular-nums">
                    #{card.orderNumber}
                  </Badge>
                </div>

                <div className="my-4 flex flex-col items-center gap-3 text-center">
                  <div
                    className="rounded-sm border border-[#E2E8F0] bg-white p-2 [&>svg]:h-40 [&>svg]:w-40"
                    dangerouslySetInnerHTML={{ __html: card.svgMarkup }}
                  />
                  <p className="text-xs font-medium text-[#0F172A]">
                    Scan to unwrap your {card.mediaType.replace(/_/g, ' ')} message
                  </p>
                  {card.giftMessage && (
                    <p className="line-clamp-3 max-w-xs text-xs italic text-slate-600">
                      “{card.giftMessage}”
                    </p>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2 border-t border-[#E2E8F0] pt-3 text-[11px] text-slate-500">
                  <span className="truncate font-mono">{card.unwrapUrl}</span>
                  <a
                    href={card.pngDataUrl}
                    download={`qr-${card.orderNumber}.png`}
                    className="admin-no-print inline-flex shrink-0 items-center gap-1 font-medium text-[#0F172A] underline hover:text-brand"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    PNG
                  </a>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </Modal>
  );
}
