import type { BagDraftItem } from '@/features/cart-checkout/store/bagDraftStore';

export interface EnquiryPersonalizationSnapshot {
  recipient_name?: string | null;
  sender_name?: string | null;
  gift_message?: string | null;
  addon_titles?: string[];
  qr_video_enabled?: boolean;
  custom_fields?: Record<string, unknown> | null;
}

export interface EnquirySnapshotItem {
  product_id: string | null;
  product_title: string;
  variant_id: string | null;
  variant_label: string;
  quantity: number;
  unit_price: number;
  image_url: string | null;
  personalization?: EnquiryPersonalizationSnapshot | null;
}

export interface CustomerToOwnerWhatsAppParams {
  enquiryCode?: string | null;
  customerName: string;
  items: EnquirySnapshotItem[];
  estimatedTotal: number;
  note?: string | null;
}

export interface OwnerToCustomerFollowUpParams {
  customerName?: string | null;
  items: EnquirySnapshotItem[];
  enquiryCode?: string | null;
}

function formatInrPlain(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.max(0, Math.round(amount)) : 0;
  return `₹${safe.toLocaleString('en-IN')}`;
}

/**
 * Normalizes a phone string into E.164 digits without a leading `+`.
 * Automatically prepends India country code `91` for 10-digit numbers
 * or `0`-prefixed 11-digit local mobile numbers.
 */
export function normalizeWhatsAppDigits(rawPhone: string | null | undefined): string {
  const digitsOnly = String(rawPhone ?? '').replace(/[^0-9]/g, '');
  if (!digitsOnly) return '';
  if (digitsOnly.length === 10) {
    return `91${digitsOnly}`;
  }
  if (digitsOnly.length === 11 && digitsOnly.startsWith('0')) {
    return `91${digitsOnly.slice(1)}`;
  }
  return digitsOnly;
}

/**
 * Validates that a phone input has between 10 and 15 digits.
 */
export function isValidWhatsAppPhone(rawPhone: string | null | undefined): boolean {
  const digits = String(rawPhone ?? '').replace(/[^0-9]/g, '');
  return digits.length >= 10 && digits.length <= 15;
}

/**
 * Converts client bag draft items (standard or custom hampers) into the JSONB
 * snapshot structure expected by `submit_whatsapp_enquiry` and admin views.
 */
export function draftItemsToEnquirySnapshot(
  items: readonly BagDraftItem[],
): EnquirySnapshotItem[] {
  return items.map((item) => {
    if (item.item_type === 'custom_hamper') {
      const slotTitles = item.slot_items.map((slot) => slot.title).join(', ');
      return {
        product_id: item.slot_items[0]?.product_id ?? null,
        product_title: item.box_name,
        variant_id: item.slot_items[0]?.variant_id ?? null,
        variant_label: `Custom Hamper (${item.slot_items.length} gifts${slotTitles ? `: ${slotTitles}` : ''})`,
        quantity: item.quantity,
        unit_price: item.final_calculated_price,
        image_url: item.image_url ?? null,
        personalization: {
          gift_message: item.finishing_touches.personal_note || null,
          qr_video_enabled: item.finishing_touches.qr_video_enabled,
          addon_titles: item.finishing_touches.card_title
            ? [item.finishing_touches.card_title]
            : [],
          custom_fields: {
            ribbon_color: item.finishing_touches.ribbon_color,
          },
        },
      };
    }

    const p = item.personalization;
    const personalization: EnquiryPersonalizationSnapshot | null = p
      ? {
          recipient_name: p.recipient_name ?? null,
          sender_name: p.sender_name ?? null,
          gift_message: p.gift_message ?? null,
          addon_titles: p.addon_titles ?? [],
          qr_video_enabled: Boolean(p.qr_video_enabled),
          custom_fields: p.custom_fields ?? null,
        }
      : null;

    return {
      product_id: item.product_id,
      product_title: item.product_title,
      variant_id: item.variant_id,
      variant_label: item.variant_label,
      quantity: item.quantity,
      unit_price: item.unit_price + (p?.addon_total ?? 0),
      image_url: item.image_url ?? null,
      personalization,
    };
  });
}

function summarizePersonalization(p: EnquiryPersonalizationSnapshot | null | undefined): string[] {
  if (!p) return [];
  const details: string[] = [];
  if (p.recipient_name) details.push(`For: ${p.recipient_name}`);
  if (p.sender_name) details.push(`From: ${p.sender_name}`);
  const engraving =
    p.custom_fields && typeof p.custom_fields.engraving_text === 'string'
      ? p.custom_fields.engraving_text.trim()
      : '';
  if (engraving) details.push(`Engraving: "${engraving}"`);
  if (p.gift_message) details.push(`Note: "${p.gift_message}"`);
  if (p.addon_titles && p.addon_titles.length > 0) {
    details.push(`Add-ons: ${p.addon_titles.join(', ')}`);
  }
  if (p.qr_video_enabled) details.push('QR Video Greeting Card');
  return details;
}

/**
 * Builds the `https://wa.me/...` deep link opened by a customer to message the Giftology studio.
 */
export function buildCustomerToOwnerWhatsAppUrl(
  ownerPhone: string | null | undefined,
  params: CustomerToOwnerWhatsAppParams,
): string {
  const digits = normalizeWhatsAppDigits(ownerPhone);
  const lines: string[] = [
    'Hi Giftology Team!',
    params.enquiryCode
      ? `My enquiry code is ${params.enquiryCode}.`
      : 'I would like to enquire about a gift order.',
    `Name: ${params.customerName.trim() || 'Guest'}`,
    '',
    'Selected items:',
  ];

  params.items.forEach((item, index) => {
    const lineAmount = item.unit_price * item.quantity;
    lines.push(
      `${index + 1}. ${item.product_title} (${item.variant_label}) × ${item.quantity} — ${formatInrPlain(lineAmount)}`,
    );
    const pDetails = summarizePersonalization(item.personalization);
    if (pDetails.length > 0) {
      lines.push(`   ${pDetails.join(' | ')}`);
    }
  });

  lines.push('');
  lines.push(`Estimated Total: ${formatInrPlain(params.estimatedTotal)}`);

  const cleanNote = params.note?.trim();
  if (cleanNote) {
    lines.push(`Note: ${cleanNote}`);
  }

  const encoded = encodeURIComponent(lines.join('\n'));
  return digits
    ? `https://wa.me/${digits}?text=${encoded}`
    : `https://wa.me/?text=${encoded}`;
}

/**
 * Builds the `https://wa.me/...` follow-up link clicked by the owner/admin inside `/admin/leads`.
 */
export function buildOwnerToCustomerFollowUpUrl(
  customerPhone: string | null | undefined,
  params: OwnerToCustomerFollowUpParams,
): string {
  const digits = normalizeWhatsAppDigits(customerPhone);
  const name = params.customerName?.trim() || 'there';
  const itemSummary =
    params.items.length > 0
      ? params.items
          .slice(0, 3)
          .map((item) => `${item.product_title} (×${item.quantity})`)
          .join(', ') +
        (params.items.length > 3 ? ` + ${params.items.length - 3} more` : '')
      : 'your Giftology selection';

  const lines: string[] = [
    `Hi ${name}, warm greetings from Giftology Studio!`,
    params.enquiryCode
      ? `Following up on your enquiry (${params.enquiryCode}) for ${itemSummary}.`
      : `We noticed ${itemSummary} in your Giftology bag and would love to help you personalize and deliver it.`,
    'Would you like to confirm customization or delivery details?',
  ];

  const encoded = encodeURIComponent(lines.join('\n'));
  return digits
    ? `https://wa.me/${digits}?text=${encoded}`
    : `https://wa.me/?text=${encoded}`;
}
