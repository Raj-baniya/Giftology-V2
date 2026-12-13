import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateHamperTotals,
  computeHamperDiscountRate,
  customHamperPayloadSchema,
} from './hamperPricing.ts';

describe('hamperPricing — tier discounts, totals & Zod schema', () => {
  it('computes tier bundle discounts cleanly (3=5%, 4=10%, 5+=15%)', () => {
    assert.equal(computeHamperDiscountRate(0), 0);
    assert.equal(computeHamperDiscountRate(2), 0);
    assert.equal(computeHamperDiscountRate(3), 0.05);
    assert.equal(computeHamperDiscountRate(4), 0.1);
    assert.equal(computeHamperDiscountRate(5), 0.15);
    assert.equal(computeHamperDiscountRate(6), 0.15);
  });

  it('scales cleanly when template bundle_discount_pct exceeds 15%', () => {
    assert.equal(computeHamperDiscountRate(3, 10), 0.05);
    assert.equal(computeHamperDiscountRate(5, 10), 0.15);
    assert.equal(computeHamperDiscountRate(3, 24), 0.08);
    assert.equal(computeHamperDiscountRate(4, 24), 0.16);
    assert.equal(computeHamperDiscountRate(5, 24), 0.24);
  });

  it('calculates itemized hamper totals accurately', () => {
    const totals = calculateHamperTotals({
      basePrice: 349,
      slotItems: [{ price: 450 }, { price: 890 }, { price: 320 }],
      addonsTotal: 228,
      templateMaxDiscountPct: 10,
    });

    assert.equal(totals.itemsSubtotal, 1660);
    assert.equal(totals.discountRate, 0.05);
    assert.equal(totals.discountAmount, 83);
    assert.equal(totals.addonsTotal, 228);
    assert.equal(totals.finalPrice, 2154);
  });

  it('validates consolidated customHamperPayloadSchema payload', () => {
    const valid = customHamperPayloadSchema.safeParse({
      item_type: 'custom_hamper',
      hamper_template_id: '8c7d3d2e-5f1b-4f9e-9d22-11a52b34a981',
      box_name: 'Matte Noir Keepsake Box',
      base_price: 349,
      slot_items: [
        {
          product_id: 'a1b2c3d4-0001-4000-8000-000000000001',
          variant_id: 'a1b2c3d4-0001-4000-8000-000000000011',
          title: 'Amber & Cedarwood Candle',
          price: 799,
          image_url: '/images/seed/amber-candle.webp',
        },
      ],
      finishing_touches: {
        ribbon_color: 'Eucalyptus Green',
        card_id: null,
        card_title: null,
        personal_note: 'Happy Housewarming!',
        qr_video_enabled: true,
        addons_total: 149,
      },
      bundle_discount_applied: 0,
      final_calculated_price: 1297,
    });

    assert.equal(valid.success, true);

    const invalid = customHamperPayloadSchema.safeParse({
      item_type: 'custom_hamper',
      hamper_template_id: 'not-a-uuid',
      box_name: '',
      base_price: -10,
      slot_items: [],
      finishing_touches: {
        ribbon_color: '',
        card_id: null,
        personal_note: 'a'.repeat(501),
        qr_video_enabled: false,
        addons_total: 0,
      },
      bundle_discount_applied: 2,
      final_calculated_price: 0,
    });

    assert.equal(invalid.success, false);
  });
});
