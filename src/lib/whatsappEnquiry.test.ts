import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCustomerToOwnerWhatsAppUrl,
  buildOwnerToCustomerFollowUpUrl,
  draftItemsToEnquirySnapshot,
  isValidWhatsAppPhone,
  normalizeWhatsAppDigits,
} from './whatsappEnquiry.ts';
import type { BagDraftItem } from '../features/cart-checkout/store/bagDraftStore.ts';

describe('WhatsApp Phone Digit Normalization & Validation', () => {
  it('normalizes 10-digit Indian mobile numbers, 0-prefixed numbers, and +91 formatted inputs', () => {
    assert.equal(normalizeWhatsAppDigits('9876543210'), '919876543210');
    assert.equal(normalizeWhatsAppDigits('09876543210'), '919876543210');
    assert.equal(normalizeWhatsAppDigits('+91 98765-43210'), '919876543210');
    assert.equal(normalizeWhatsAppDigits('447911123456'), '447911123456');
    assert.equal(normalizeWhatsAppDigits(''), '');

    assert.equal(isValidWhatsAppPhone('+91 98765 43210'), true);
    assert.equal(isValidWhatsAppPhone('9876543210'), true);
    assert.equal(isValidWhatsAppPhone('12345'), false);
  });
});

describe('Customer-to-Owner & Owner-to-Customer wa.me URL Builders', () => {
  it('builds a clean wa.me enquiry URL for a single personalized product', () => {
    const url = buildCustomerToOwnerWhatsAppUrl('+91 98200-11223', {
      enquiryCode: 'ENQ-WA-A1B2C3',
      customerName: 'Rohan Mehta',
      estimatedTotal: 1299,
      note: 'Need by Friday evening',
      items: [
        {
          product_id: 'prod-1',
          product_title: 'Walnut Engraved Desk Clock',
          variant_id: 'var-1',
          variant_label: 'Warm Walnut',
          quantity: 1,
          unit_price: 1299,
          image_url: null,
          personalization: {
            recipient_name: 'Vikram',
            custom_fields: { engraving_text: 'Happy 40th' },
            qr_video_enabled: true,
          },
        },
      ],
    });

    assert.ok(url.startsWith('https://wa.me/919820011223?text='));
    const decoded = decodeURIComponent(url.split('?text=')[1] ?? '');
    assert.ok(decoded.includes('ENQ-WA-A1B2C3'));
    assert.ok(decoded.includes('Rohan Mehta'));
    assert.ok(decoded.includes('Walnut Engraved Desk Clock (Warm Walnut) × 1'));
    assert.ok(decoded.includes('For: Vikram'));
    assert.ok(decoded.includes('Engraving: "Happy 40th"'));
    assert.ok(decoded.includes('QR Video Greeting Card'));
    assert.ok(decoded.includes('Estimated Total: ₹1,299'));
    assert.ok(decoded.includes('Note: Need by Friday evening'));
  });

  it('builds a multi-item cart snapshot and wa.me URL including custom hampers', () => {
    const draftItems: BagDraftItem[] = [
      {
        id: 'd1',
        item_type: 'standard',
        product_id: 'p1',
        product_title: 'Ceramic Keepsake Mug',
        product_slug: 'ceramic-keepsake-mug',
        variant_id: 'v1',
        variant_label: 'Ivory 350ml',
        unit_price: 499,
        quantity: 2,
        image_url: null,
        line_total: 998,
      },
      {
        id: 'd2',
        item_type: 'custom_hamper',
        hamper_template_id: 'h1',
        box_name: 'Signature Linen Box',
        base_price: 350,
        slot_items: [
          { product_id: 'p2', variant_id: 'v2', title: 'Scented Candle', price: 450 },
          { product_id: 'p3', variant_id: 'v3', title: 'Artisan Truffles', price: 400 },
        ],
        finishing_touches: {
          ribbon_color: 'Terracotta',
          card_id: 'c1',
          card_title: 'Letterpress Card',
          personal_note: 'Congratulations!',
          qr_video_enabled: false,
          addons_total: 50,
        },
        bundle_discount_applied: 50,
        final_calculated_price: 1200,
        quantity: 1,
        image_url: null,
        line_total: 1200,
      },
    ];

    const snapshot = draftItemsToEnquirySnapshot(draftItems);
    assert.equal(snapshot.length, 2);
    assert.equal(snapshot[1]?.product_title, 'Signature Linen Box');

    const url = buildCustomerToOwnerWhatsAppUrl('', {
      customerName: 'Meera',
      items: snapshot,
      estimatedTotal: 2198,
    });

    assert.ok(url.startsWith('https://wa.me/?text='));
    const decoded = decodeURIComponent(url.split('?text=')[1] ?? '');
    assert.ok(decoded.includes('1. Ceramic Keepsake Mug (Ivory 350ml) × 2'));
    assert.ok(decoded.includes('2. Signature Linen Box'));
    assert.ok(decoded.includes('Estimated Total: ₹2,198'));
  });

  it('builds a clean owner-to-customer follow-up WhatsApp URL', () => {
    const url = buildOwnerToCustomerFollowUpUrl('9876501234', {
      customerName: 'Ananya',
      enquiryCode: 'ENQ-WA-998877',
      items: [
        {
          product_id: 'p1',
          product_title: 'Brass Compass',
          variant_id: 'v1',
          variant_label: 'Antique',
          quantity: 1,
          unit_price: 1499,
          image_url: null,
        },
      ],
    });

    assert.ok(url.startsWith('https://wa.me/919876501234?text='));
    const decoded = decodeURIComponent(url.split('?text=')[1] ?? '');
    assert.ok(decoded.includes('Hi Ananya'));
    assert.ok(decoded.includes('ENQ-WA-998877'));
    assert.ok(decoded.includes('Brass Compass (×1)'));
  });
});
