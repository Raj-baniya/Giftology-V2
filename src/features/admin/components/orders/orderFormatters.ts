import type {
  AdminOrderItemRecord,
  AdminOrderRecord,
} from '@/services/admin/adminOrderService';
import type { PackingSlipInput } from '@/features/admin/lib/packingSlip';

function readString(
  record: Record<string, unknown> | null | undefined,
  keys: string[],
): string | null {
  if (!record) return null;
  for (const key of keys) {
    const val = record[key];
    if (typeof val === 'string' && val.trim().length > 0) {
      return val.trim();
    }
  }
  return null;
}

export function resolveOrderRecipientName(order: AdminOrderRecord): string {
  return (
    readString(order.giftClaim ? { name: order.giftClaim.recipient_name } : null, ['name']) ??
    readString(order.shipping_address_snapshot, ['recipient_name', 'name']) ??
    readString(order.recipient_contact, ['recipient_name', 'name']) ??
    order.personalizations.find((p) => p.recipient_name)?.recipient_name ??
    order.buyer_name ??
    'Recipient'
  );
}

export function resolveOrderRecipientPhone(order: AdminOrderRecord): string | null {
  return (
    order.giftClaim?.recipient_phone ??
    readString(order.shipping_address_snapshot, ['recipient_phone', 'phone']) ??
    readString(order.recipient_contact, ['recipient_phone', 'phone']) ??
    order.buyer_phone ??
    null
  );
}

export function resolveOrderSenderName(order: AdminOrderRecord): string | null {
  return (
    readString(order.recipient_contact, ['sender_name']) ??
    order.personalizations.find((p) => p.sender_name)?.sender_name ??
    order.unwrapCard?.sender_name ??
    order.buyer_name ??
    null
  );
}

export function resolveOrderGiftMessage(order: AdminOrderRecord): string | null {
  const fromPersonalization = order.personalizations.find((p) => p.gift_message)?.gift_message;
  if (fromPersonalization) return fromPersonalization;
  if (order.unwrapCard?.message_text) return order.unwrapCard.message_text;

  for (const item of order.items) {
    const hamper = item.hamper_config;
    if (hamper && typeof hamper.finishing_touches === 'object' && hamper.finishing_touches !== null) {
      const ft = hamper.finishing_touches as Record<string, unknown>;
      if (typeof ft.personal_note === 'string' && ft.personal_note.trim()) {
        return ft.personal_note.trim();
      }
    }
  }

  return order.notes;
}

export function formatShortDate(isoOrDate: string | null | undefined): string {
  if (!isoOrDate) return '—';
  const parsed = new Date(isoOrDate);
  if (Number.isNaN(parsed.getTime())) return isoOrDate;
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(parsed);
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(parsed);
}

export function getAgeHours(iso: string): number {
  const ts = new Date(iso).getTime();
  if (Number.isNaN(ts)) return 0;
  return Math.max(0, Math.floor((Date.now() - ts) / 3_600_000));
}

function extractHamperComponents(item: AdminOrderItemRecord) {
  const cfg = item.hamper_config;
  if (!cfg) return { isHamper: false, boxTitle: null, components: [] };

  const boxObj =
    cfg.box && typeof cfg.box === 'object' && !Array.isArray(cfg.box)
      ? (cfg.box as Record<string, unknown>)
      : null;

  const boxTitle =
    (typeof cfg.template_title === 'string' && cfg.template_title.trim()) ||
    (boxObj && typeof boxObj.title === 'string' && boxObj.title.trim()) ||
    'Custom Gift Box';

  const rawItems = Array.isArray(cfg.items) ? cfg.items : [];
  const components = rawItems
    .map((entry) => {
      if (!entry || typeof entry !== 'object') return null;
      const obj = entry as Record<string, unknown>;
      const title =
        (typeof obj.title === 'string' && obj.title.trim()) ||
        (typeof obj.product_title === 'string' && obj.product_title.trim()) ||
        'Hamper Item';
      return {
        title,
        quantity: Number(obj.quantity ?? 1),
        variantLabel:
          typeof obj.variant_label === 'string' && obj.variant_label.trim()
            ? obj.variant_label.trim()
            : 'Standard',
      };
    })
    .filter((c): c is { title: string; quantity: number; variantLabel: string } => c !== null);

  return {
    isHamper: true,
    boxTitle,
    components,
  };
}

function buildItemPersonalizationNote(item: AdminOrderItemRecord): string | null {
  const parts: string[] = [];
  const p = item.personalization;
  if (p) {
    if (p.recipient_name) parts.push(`To: ${p.recipient_name}`);
    const customEntries = Object.entries(p.custom_fields ?? {}).filter(
      ([, v]) => v !== null && v !== undefined && String(v).trim().length > 0,
    );
    for (const [k, v] of customEntries) {
      parts.push(`${k.replace(/_/g, ' ')}: ${String(v)}`);
    }
    if (p.photo_storage_path) {
      parts.push('Photo print attached (approved)');
    }
  } else if (item.personalization_snapshot) {
    for (const [k, v] of Object.entries(item.personalization_snapshot)) {
      if (v !== null && v !== undefined && String(v).trim().length > 0) {
        parts.push(`${k.replace(/_/g, ' ')}: ${String(v)}`);
      }
    }
  }
  return parts.length > 0 ? parts.join(' · ') : null;
}

export function orderToPackingSlipInput(order: AdminOrderRecord): PackingSlipInput {
  const addr = order.shipping_address_snapshot;
  const street1 = readString(addr, ['street_line_1', 'address_line_1', 'line1']);
  const city = readString(addr, ['city']);
  const state = readString(addr, ['state']);
  const pincode = readString(addr, ['pincode', 'postal_code']);

  return {
    orderId: order.id,
    orderNumber: order.order_number,
    createdAt: order.created_at,
    scheduledDeliveryDate: order.scheduled_delivery_date,
    deliverySlot: order.delivery_slot,
    hidePriceOnInvoice: order.hide_price_on_invoice,
    isGift: order.is_gift,
    isAddresslessGift: order.is_addressless_gift,
    recipientName: resolveOrderRecipientName(order),
    recipientPhone: resolveOrderRecipientPhone(order),
    senderName: resolveOrderSenderName(order),
    shippingAddress:
      street1 && city && state && pincode
        ? {
            streetLine1: street1,
            streetLine2: readString(addr, ['street_line_2', 'address_line_2', 'line2']),
            landmark: readString(addr, ['landmark']),
            city,
            state,
            pincode,
            country: readString(addr, ['country']) ?? 'India',
          }
        : null,
    giftMessage: resolveOrderGiftMessage(order),
    items: order.items.map((item) => {
      const hamper = extractHamperComponents(item);
      return {
        id: item.id,
        title: item.product_title_snapshot,
        variantLabel: readString(item.variant_snapshot, ['label']) ?? 'Standard',
        sku: readString(item.variant_snapshot, ['sku']),
        quantity: item.quantity,
        unitPrice: item.unit_price_snapshot,
        isHamper: hamper.isHamper,
        hamperBoxTitle: hamper.boxTitle,
        hamperComponents: hamper.components,
        personalizationNotes: buildItemPersonalizationNote(item),
      };
    }),
    subtotalAmount: order.subtotal_amount,
    discountAmount: order.discount_amount,
    shippingAmount: order.shipping_amount,
    taxAmount: order.tax_amount,
    totalAmount: order.total_amount,
    unwrapToken: order.unwrapCard?.token ?? null,
  };
}
