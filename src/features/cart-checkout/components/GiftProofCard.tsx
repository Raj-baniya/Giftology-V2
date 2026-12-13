import { CheckCircle2, Gift, ImageIcon, Pencil, Sparkles, Video } from 'lucide-react';
import { Badge } from '@/design-system';
import type { BagDraftItem } from '@/features/cart-checkout/store/bagDraftStore';
import { formatINR } from '@/lib/formatters';

export interface GiftProofCardProps {
  item: BagDraftItem;
  onEditPersonalization: (item: BagDraftItem) => void;
}

export function GiftProofCard({ item, onEditPersonalization }: GiftProofCardProps) {
  const isHamper = item.item_type === 'custom_hamper';
  const title = isHamper ? item.box_name : item.product_title;

  const recipientName = !isHamper ? item.personalization?.recipient_name : undefined;
  const senderName = !isHamper ? item.personalization?.sender_name : undefined;
  const giftMessage = isHamper
    ? item.finishing_touches.personal_note
    : item.personalization?.gift_message;
  const photoUrl = !isHamper ? item.personalization?.photo_signed_url : null;
  const hasQrVideo = isHamper
    ? item.finishing_touches.qr_video_enabled
    : Boolean(item.personalization?.qr_video_enabled);
  const addonTitles = !isHamper ? item.personalization?.addon_titles ?? [] : [];

  return (
    <article className="rounded-sm border border-hairline bg-surface p-4 space-y-3">
      <div className="flex items-start gap-3.5">
        <div className="h-20 w-16 shrink-0 overflow-hidden rounded-sm border border-hairline bg-subtle">
          {item.image_url ? (
            <img src={item.image_url} alt={title} className="h-full w-full object-cover" />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-muted">
              <Gift className="h-5 w-5" aria-hidden="true" />
            </div>
          )}
        </div>

        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h4 className="font-serif text-base font-medium text-ink">{title}</h4>
              <p className="text-xs text-muted">
                {isHamper
                  ? `Custom Hamper · ${item.slot_items.length} curated gifts · Qty ${item.quantity}`
                  : `${item.variant_label} · Qty ${item.quantity}`}
              </p>
            </div>
            <span className="text-sm font-semibold text-ink tabular-nums">
              {formatINR(item.line_total)}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            <Badge variant="trust">
              <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
              Proof Ready
            </Badge>

            {hasQrVideo && (
              <Badge variant="brand">
                <Video className="h-3 w-3" aria-hidden="true" />
                QR Digital Unwrap Studio
              </Badge>
            )}

            {isHamper && (
              <Badge variant="subtle">
                Ribbon: {item.finishing_touches.ribbon_color}
              </Badge>
            )}

            {isHamper && item.finishing_touches.card_title && (
              <Badge variant="subtle">{item.finishing_touches.card_title}</Badge>
            )}

            {addonTitles.map((addonTitle) => (
              <Badge key={addonTitle} variant="subtle">
                {addonTitle}
              </Badge>
            ))}
          </div>
        </div>
      </div>

      {/* Custom Hamper Contents Preview */}
      {isHamper && item.slot_items.length > 0 && (
        <div className="rounded-sm border border-hairline bg-canvas px-3 py-2.5 space-y-1.5">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">
            Included Inside Hamper
          </p>
          <ul className="grid grid-cols-1 gap-1 sm:grid-cols-2">
            {item.slot_items.map((slot, index) => (
              <li
                key={`${slot.variant_id}-${index}`}
                className="flex items-center justify-between gap-2 text-xs text-ink"
              >
                <span className="truncate">• {slot.title}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Visual Personalization & Letterpress Proof Preview */}
      <div className="rounded-sm border border-hairline bg-subtle/40 p-3 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-ink">
            <Sparkles className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
            <span>Personalization &amp; Card Proof</span>
          </span>
          <button
            type="button"
            onClick={() => onEditPersonalization(item)}
            className="inline-flex min-h-[36px] items-center gap-1 rounded-sm px-2.5 text-xs font-medium text-brand hover:bg-surface transition-colors"
          >
            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Edit Note</span>
          </button>
        </div>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
          {photoUrl ? (
            <div className="shrink-0 space-y-1">
              <img
                src={photoUrl}
                alt={`Cropped personalization photo for ${title}`}
                className="h-20 w-20 rounded-sm border border-hairline bg-surface object-cover"
              />
              <span className="block text-[10px] text-center text-muted">
                Cropped Print Crop
              </span>
            </div>
          ) : (
            !isHamper && (
              <div className="hidden sm:flex h-16 w-16 shrink-0 items-center justify-center rounded-sm border border-dashed border-hairline bg-surface text-muted/60">
                <ImageIcon className="h-5 w-5" aria-hidden="true" />
              </div>
            )
          )}

          <div className="min-w-0 flex-1 rounded-sm border border-hairline bg-surface p-3 space-y-1">
            {recipientName ? (
              <p className="text-xs font-medium text-trust">
                To: {recipientName}
                {senderName ? ` · From: ${senderName}` : ''}
              </p>
            ) : (
              <p className="text-xs text-muted">
                No recipient name set yet — tap Edit Note to add one.
              </p>
            )}

            {giftMessage ? (
              <p className="font-serif text-sm italic leading-relaxed text-ink">
                “{giftMessage}”
              </p>
            ) : (
              <p className="text-xs text-muted">
                Standard Giftology keepsake card included (no custom note written).
              </p>
            )}
          </div>
        </div>
      </div>
    </article>
  );
}
