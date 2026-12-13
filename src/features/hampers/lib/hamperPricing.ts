import { z } from 'zod';
import type { HamperDimensionsSpec } from '@/services/hamperService';

export const hamperSlotItemSchema = z.object({
  product_id: z.string().uuid(),
  variant_id: z.string().uuid(),
  title: z.string().min(1),
  price: z.number().nonnegative(),
  image_url: z.string().nullable().optional(),
});

export const hamperFinishingTouchesSchema = z.object({
  ribbon_color: z.string().min(1),
  card_id: z.string().nullable(),
  card_title: z.string().nullable().optional(),
  personal_note: z.string().max(500),
  qr_video_enabled: z.boolean(),
  addons_total: z.number().nonnegative(),
});

export const customHamperPayloadSchema = z.object({
  item_type: z.literal('custom_hamper'),
  hamper_template_id: z.string().uuid(),
  box_name: z.string().min(1),
  base_price: z.number().nonnegative(),
  slot_items: z.array(hamperSlotItemSchema).min(1),
  finishing_touches: hamperFinishingTouchesSchema,
  bundle_discount_applied: z.number().min(0).max(1),
  final_calculated_price: z.number().nonnegative(),
});

export type CustomHamperPayload = z.infer<typeof customHamperPayloadSchema>;

export interface RibbonSwatch {
  name: string;
  hex: string;
  ringClass: string;
  description: string;
}

export const RIBBON_PALETTE: RibbonSwatch[] = [
  {
    name: 'Eucalyptus Green',
    hex: '#214E3E',
    ringClass: 'ring-[#214E3E]',
    description: 'Deep pine woven silk ribbon',
  },
  {
    name: 'Burnished Terracotta',
    hex: '#B45B3E',
    ringClass: 'ring-[#B45B3E]',
    description: 'Signature warm terracotta satin',
  },
  {
    name: 'Warm Champagne',
    hex: '#D8C3A5',
    ringClass: 'ring-[#B79D78]',
    description: 'Soft ivory-gold grosgrain',
  },
  {
    name: 'Midnight Charcoal',
    hex: '#191817',
    ringClass: 'ring-[#191817]',
    description: 'Matte charcoal tailored bow',
  },
  {
    name: 'Dusty Rose',
    hex: '#C48B82',
    ringClass: 'ring-[#C48B82]',
    description: 'Muted rosewater silk finish',
  },
];

export const NOTE_INSPIRATION_CHIPS: Array<{ label: string; copy: string }> = [
  {
    label: 'Birthday',
    copy: 'Wishing you a year filled with quiet joys, warm mornings, and moments worth keeping.',
  },
  {
    label: 'Anniversary',
    copy: 'Here is to every milestone we have shared and all the stories still waiting to unfold.',
  },
  {
    label: 'Housewarming',
    copy: 'May your new space always glow with warmth, laughter, and the comfort of home.',
  },
  {
    label: 'Just Because',
    copy: 'Saw these keepsakes and thought of you immediately. Hope this brings a smile today.',
  },
];

function roundCurrency(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 100) / 100;
}

function normalizeTemplateDiscountRate(templateMaxDiscountPct?: number): number {
  if (
    templateMaxDiscountPct === undefined ||
    !Number.isFinite(templateMaxDiscountPct) ||
    templateMaxDiscountPct <= 0
  ) {
    return 0;
  }
  const rawRate =
    templateMaxDiscountPct > 1 ? templateMaxDiscountPct / 100 : templateMaxDiscountPct;
  return Math.min(1, Math.max(0, rawRate));
}

/**
 * Computes the incremental tier bundle discount rate:
 * - < 3 items: 0
 * - 3 items: 0.05 (5%)
 * - 4 items: 0.10 (10%)
 * - 5+ items: 0.15 (15%)
 * When a template configures a higher `bundle_discount_pct` (above 15%),
 * tiers scale cleanly up to the template's max discount rate.
 */
export function computeHamperDiscountRate(
  itemCount: number,
  templateMaxDiscountPct?: number,
): number {
  if (!Number.isFinite(itemCount) || itemCount < 3) {
    return 0;
  }

  let baseRate = 0.05;
  if (itemCount >= 5) {
    baseRate = 0.15;
  } else if (itemCount === 4) {
    baseRate = 0.1;
  }

  const templateRate = normalizeTemplateDiscountRate(templateMaxDiscountPct);
  if (templateRate <= 0.15) {
    return baseRate;
  }

  if (itemCount >= 5) {
    return Math.min(1, Math.round(templateRate * 1000) / 1000);
  }
  if (itemCount === 4) {
    const scaled = Math.round(templateRate * (2 / 3) * 1000) / 1000;
    return Math.min(1, Math.max(baseRate, scaled));
  }
  const scaled = Math.round(templateRate * (1 / 3) * 1000) / 1000;
  return Math.min(1, Math.max(baseRate, scaled));
}

export interface CalculateHamperTotalsInput {
  basePrice: number;
  slotItems: ReadonlyArray<{ price: number }>;
  addonsTotal?: number;
  templateMaxDiscountPct?: number;
}

export interface HamperTotals {
  itemsSubtotal: number;
  discountRate: number;
  discountAmount: number;
  addonsTotal: number;
  finalPrice: number;
}

/**
 * Computes itemized hamper totals:
 * `finalPrice = basePrice + itemsSubtotal - discountAmount + addonsTotal`.
 */
export function calculateHamperTotals({
  basePrice,
  slotItems,
  addonsTotal = 0,
  templateMaxDiscountPct,
}: CalculateHamperTotalsInput): HamperTotals {
  const safeBase = Math.max(0, Number.isFinite(basePrice) ? basePrice : 0);
  const safeAddons = Math.max(0, Number.isFinite(addonsTotal) ? addonsTotal : 0);

  const itemsSubtotal = roundCurrency(
    slotItems.reduce(
      (sum, item) => sum + (Number.isFinite(item.price) && item.price > 0 ? item.price : 0),
      0,
    ),
  );

  const discountRate = computeHamperDiscountRate(slotItems.length, templateMaxDiscountPct);
  const discountAmount = roundCurrency(itemsSubtotal * discountRate);
  const finalPrice = Math.max(
    0,
    roundCurrency(safeBase + itemsSubtotal - discountAmount + safeAddons),
  );

  return {
    itemsSubtotal,
    discountRate,
    discountAmount,
    addonsTotal: roundCurrency(safeAddons),
    finalPrice,
  };
}

/**
 * Formats JSONB `dimensions_spec` into a clean editorial string.
 */
export function formatDimensionsSpec(spec: HamperDimensionsSpec): string {
  if (typeof spec.label === 'string' && spec.label.trim().length > 0) {
    return spec.label.trim();
  }
  const length = spec.length_cm;
  const width = spec.width_cm ?? spec.depth_cm;
  const height = spec.height_cm;
  if (
    typeof length === 'number' &&
    typeof width === 'number' &&
    typeof height === 'number'
  ) {
    return `${length} × ${width} × ${height} cm`;
  }
  if (typeof spec.material === 'string' && spec.material.trim().length > 0) {
    return spec.material.trim();
  }
  return 'Rigid Keepsake Box';
}
