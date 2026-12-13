import { z } from 'zod';
import type { BagDraftItem } from '../store/bagDraftStore.ts';
import { isValidIndianPincode } from '../../../lib/pincodeSla.ts';

export type DeliveryMode = 'direct' | 'self' | 'addressless';

export const FREE_SHIPPING_THRESHOLD_INR = 999;
export const STANDARD_SHIPPING_FEE_INR = 79;
export const ESTIMATED_GST_RATE = 0.18;

const INDIAN_MOBILE_REGEX = /^[6-9]\d{9}$/;
const IST_OFFSET_MS = 330 * 60 * 1000;

export function normalizeIndianPhone(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) {
    return digits.slice(2);
  }
  if (digits.length === 11 && digits.startsWith('0')) {
    return digits.slice(1);
  }
  return digits.slice(0, 10);
}

export const guestContactSchema = z.object({
  email: z
    .string()
    .trim()
    .min(1, 'Email address is required for order updates & receipt.')
    .email('Please enter a valid email address.'),
  phone: z
    .string()
    .trim()
    .transform((value) => normalizeIndianPhone(value))
    .refine(
      (value) => INDIAN_MOBILE_REGEX.test(value),
      'Enter a valid 10-digit Indian mobile number (starting with 6–9).',
    ),
});

export const directOrSelfAddressSchema = z.object({
  fullName: z
    .string()
    .trim()
    .min(2, 'Full name must be at least 2 characters.')
    .max(100, 'Full name is too long.'),
  phone: z
    .string()
    .trim()
    .transform((value) => normalizeIndianPhone(value))
    .refine(
      (value) => INDIAN_MOBILE_REGEX.test(value),
      'Enter a valid 10-digit Indian mobile number for courier coordination.',
    ),
  streetLine1: z
    .string()
    .trim()
    .min(5, 'Please enter house/flat number and street address.')
    .max(180, 'Address line 1 is too long.'),
  streetLine2: z.string().trim().max(160).optional().default(''),
  landmark: z.string().trim().max(120).optional().default(''),
  city: z
    .string()
    .trim()
    .min(2, 'City is required.')
    .max(80, 'City name is too long.'),
  state: z
    .string()
    .trim()
    .min(2, 'State is required.')
    .max(80, 'State name is too long.'),
  pincode: z
    .string()
    .trim()
    .refine(
      (value) => isValidIndianPincode(value),
      'Enter a valid 6-digit Indian pincode.',
    ),
});

export const addresslessRecipientSchema = z.object({
  recipientName: z
    .string()
    .trim()
    .min(2, 'Please enter the recipient’s name for their surprise claim page.')
    .max(100, 'Recipient name is too long.'),
  recipientPhone: z
    .string()
    .trim()
    .optional()
    .default('')
    .transform((value) => (value ? normalizeIndianPhone(value) : ''))
    .refine(
      (value) => value === '' || INDIAN_MOBILE_REGEX.test(value),
      'If provided, enter a valid 10-digit Indian mobile number.',
    ),
});

export const checkoutStep1Schema = z
  .object({
    deliveryMode: z.enum(['direct', 'self', 'addressless']),
    guestContact: guestContactSchema,
    address: directOrSelfAddressSchema.optional(),
    addresslessRecipient: addresslessRecipientSchema.optional(),
    scheduledDeliveryDate: z
      .string()
      .trim()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'Please choose a valid delivery date.'),
    deliverySlot: z.string().trim().min(1).default('standard_day'),
    hidePriceOnInvoice: z.boolean(),
    isGift: z.boolean(),
    deliveryNote: z.string().trim().max(300).optional().default(''),
  })
  .superRefine((data, ctx) => {
    if (data.deliveryMode === 'addressless') {
      const parsed = addresslessRecipientSchema.safeParse(data.addresslessRecipient);
      if (!parsed.success) {
        for (const issue of parsed.error.issues) {
          ctx.addIssue({
            ...issue,
            path: ['addresslessRecipient', ...issue.path],
          });
        }
      }
    } else {
      const parsed = directOrSelfAddressSchema.safeParse(data.address);
      if (!parsed.success) {
        for (const issue of parsed.error.issues) {
          ctx.addIssue({
            ...issue,
            path: ['address', ...issue.path],
          });
        }
      }
    }
  });

export type GuestContactInput = z.infer<typeof guestContactSchema>;
export type DirectOrSelfAddressInput = z.infer<typeof directOrSelfAddressSchema>;
export type AddresslessRecipientInput = z.infer<typeof addresslessRecipientSchema>;
export type CheckoutStep1Values = z.infer<typeof checkoutStep1Schema>;

/**
 * Computes the earliest valid scheduled delivery date (`YYYY-MM-DD` in IST)
 * respecting the maximum crafting + transit SLA lead time across cart items.
 */
export function getMinimumDeliveryDate(
  maxSlaDays = 2,
  referenceDate: Date = new Date(),
): string {
  const safeLeadDays = Math.max(0, Math.min(30, Math.floor(maxSlaDays)));
  const istNow = new Date(referenceDate.getTime() + IST_OFFSET_MS);
  const istTarget = new Date(
    Date.UTC(
      istNow.getUTCFullYear(),
      istNow.getUTCMonth(),
      istNow.getUTCDate() + safeLeadDays,
    ),
  );
  const year = istTarget.getUTCFullYear();
  const month = String(istTarget.getUTCMonth() + 1).padStart(2, '0');
  const day = String(istTarget.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export interface OrderBreakdownEstimate {
  /** Client preview flag — authoritative pricing is calculated strictly server-side by `create_order_with_reservation`. */
  readonly isEstimate: true;
  itemsSubtotal: number;
  addonsTotal: number;
  merchandiseSubtotal: number;
  shippingAmount: number;
  freeShippingRemaining: number;
  couponDiscount: number;
  loyaltyDiscount: number;
  totalDiscount: number;
  taxableValue: number;
  estimatedGstAmount: number;
  estimatedTotal: number;
}

export interface EstimateOrderBreakdownOptions {
  orderAddonTotal?: number;
  loyaltyPointsToRedeem?: number;
  freeShippingCoupon?: boolean;
}

/**
 * CLIENT PREVIEW ONLY: Computes an illustrative INR price breakdown for display.
 * Authoritative totals, add-ons, coupons, loyalty points, GST, and shipping are
 * always computed server-side inside `create_order_with_reservation`.
 */
export function estimateOrderBreakdown(
  items: BagDraftItem[],
  discountAmount: number,
  deliveryMode: DeliveryMode,
  options: EstimateOrderBreakdownOptions = {},
): OrderBreakdownEstimate {
  let itemsSubtotal = 0;
  let itemAddonsTotal = 0;

  for (const item of items) {
    if (item.item_type === 'custom_hamper') {
      const addonPart = Math.max(0, item.finishing_touches.addons_total ?? 0);
      const baseAndSlots = Math.max(0, item.final_calculated_price - addonPart);
      itemsSubtotal += baseAndSlots * item.quantity;
      itemAddonsTotal += addonPart * item.quantity;
    } else {
      itemsSubtotal += item.unit_price * item.quantity;
      itemAddonsTotal += Math.max(0, item.personalization?.addon_total ?? 0) * item.quantity;
    }
  }

  const orderAddonTotal = Math.max(0, options.orderAddonTotal ?? 0);
  const addonsTotal = Math.round((itemAddonsTotal + orderAddonTotal) * 100) / 100;
  itemsSubtotal = Math.round(itemsSubtotal * 100) / 100;

  const merchandiseSubtotal = Math.round((itemsSubtotal + addonsTotal) * 100) / 100;
  const freeShippingRemaining = Math.max(
    0,
    Math.round((FREE_SHIPPING_THRESHOLD_INR - merchandiseSubtotal) * 100) / 100,
  );

  // Addressless orders still follow standard shipping threshold; recipient sets pincode on claim.
  const qualifiesForFreeShipping =
    merchandiseSubtotal === 0 ||
    merchandiseSubtotal >= FREE_SHIPPING_THRESHOLD_INR ||
    Boolean(options.freeShippingCoupon);

  const shippingAmount =
    deliveryMode === 'addressless'
      ? qualifiesForFreeShipping
        ? 0
        : STANDARD_SHIPPING_FEE_INR
      : qualifiesForFreeShipping
        ? 0
        : STANDARD_SHIPPING_FEE_INR;

  const couponDiscount = Math.min(
    merchandiseSubtotal,
    Math.max(0, Math.round(discountAmount * 100) / 100),
  );

  const remainingAfterCoupon = Math.max(0, merchandiseSubtotal - couponDiscount);
  const loyaltyDiscount = Math.min(
    remainingAfterCoupon,
    Math.max(0, Math.floor(options.loyaltyPointsToRedeem ?? 0)),
  );

  const totalDiscount = Math.round((couponDiscount + loyaltyDiscount) * 100) / 100;
  const netMerchandise = Math.max(0, merchandiseSubtotal - totalDiscount);

  const taxableValue =
    Math.round((netMerchandise / (1 + ESTIMATED_GST_RATE)) * 100) / 100;
  const estimatedGstAmount =
    Math.round((netMerchandise - taxableValue) * 100) / 100;
  const estimatedTotal = Math.round((netMerchandise + shippingAmount) * 100) / 100;

  return {
    isEstimate: true,
    itemsSubtotal,
    addonsTotal,
    merchandiseSubtotal,
    shippingAmount,
    freeShippingRemaining,
    couponDiscount,
    loyaltyDiscount,
    totalDiscount,
    taxableValue,
    estimatedGstAmount,
    estimatedTotal,
  };
}

export interface WhatsAppClaimShareInput {
  claimToken?: string;
  recipientName?: string;
  senderName?: string;
  giftTitle?: string;
  recipientPhone?: string;
  siteUrl?: string;
}

/**
 * Builds a pre-filled WhatsApp share URL for Mode C (addressless) gift claim links.
 */
export function buildWhatsAppClaimShareUrl(input: WhatsAppClaimShareInput): string {
  const envSiteUrl =
    typeof import.meta !== 'undefined' &&
    typeof import.meta.env === 'object' &&
    import.meta.env !== null &&
    typeof (import.meta.env as Record<string, unknown>).VITE_SITE_URL === 'string'
      ? ((import.meta.env as Record<string, unknown>).VITE_SITE_URL as string)
      : undefined;
  const origin =
    input.siteUrl ??
    envSiteUrl ??
    (typeof window !== 'undefined' ? window.location.origin : 'https://giftology.in');
  const cleanOrigin = origin.replace(/\/+$/, '');
  const claimPath = input.claimToken
    ? `/claim/${encodeURIComponent(input.claimToken)}`
    : '/claim/your-gift-link';
  const claimUrl = `${cleanOrigin}${claimPath}`;

  const greeting = input.recipientName?.trim()
    ? `Hi ${input.recipientName.trim()},`
    : 'Hi there,';
  const senderClause = input.senderName?.trim()
    ? `${input.senderName.trim()} sent you a surprise gift`
    : 'Someone special sent you a surprise gift';
  const itemClause = input.giftTitle?.trim() ? ` (${input.giftTitle.trim()})` : '';

  const text = `${greeting} ${senderClause}${itemClause} via Giftology! Tap to add your delivery address & preferred arrival date (no prices shown): ${claimUrl}`;

  const phoneDigits = input.recipientPhone
    ? normalizeIndianPhone(input.recipientPhone)
    : '';
  const phonePrefix = INDIAN_MOBILE_REGEX.test(phoneDigits) ? `91${phoneDigits}` : '';

  return phonePrefix
    ? `https://wa.me/${phonePrefix}?text=${encodeURIComponent(text)}`
    : `https://wa.me/?text=${encodeURIComponent(text)}`;
}
