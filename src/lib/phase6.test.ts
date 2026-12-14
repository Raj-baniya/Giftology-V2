import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  WHATSAPP_TEMPLATES,
  isValidTrackingWebhookPath,
  normalizeCarrierStatus,
  sanitizeTemplateParamsForRecipient,
  verifyLogisticsApiKeyWithExpected,
} from '../../supabase/functions/_shared/logisticsRules.ts';
import {
  buildBreadcrumbJsonLd,
  buildOrganizationJsonLd,
  buildProductJsonLd,
  normalizeCanonicalUrl,
} from './seo.ts';
import { classifyPwaCacheStrategy } from './pwaCacheRules.ts';
import { scrubSensitiveTelemetry } from './monitoring.ts';

describe('Phase 6 Logistics Webhook Path Obfuscation, Auth & Carrier Mapping', () => {
  it('enforces obfuscated /functions/v1/logistics-tracking-hook path and rejects restricted carrier strings', () => {
    assert.equal(
      isValidTrackingWebhookPath('/functions/v1/logistics-tracking-hook'),
      true,
    );
    assert.equal(
      isValidTrackingWebhookPath('https://proj.supabase.co/functions/v1/logistics-tracking-hook'),
      true,
    );

    assert.equal(isValidTrackingWebhookPath('/functions/v1/shiprocket-hook'), false);
    assert.equal(isValidTrackingWebhookPath('/functions/v1/kartrocket-webhook'), false);
    assert.equal(isValidTrackingWebhookPath('/functions/v1/sr/logistics-tracking-hook'), false);
    assert.equal(isValidTrackingWebhookPath('/functions/v1/kr-logistics-tracking-hook'), false);
  });

  it('verifies x-api-key via constant-time match and normalizes Shiprocket milestones cleanly', () => {
    const secret = 'wh_sec_india_2026_abc';
    assert.equal(verifyLogisticsApiKeyWithExpected(secret, secret), true);
    assert.equal(verifyLogisticsApiKeyWithExpected('tampered', secret), false);
    assert.equal(verifyLogisticsApiKeyWithExpected(null, secret), false);
    assert.equal(verifyLogisticsApiKeyWithExpected(secret, undefined), false);

    assert.equal(normalizeCarrierStatus('PICKED_UP'), 'dispatched');
    assert.equal(normalizeCarrierStatus('OUT_FOR_DELIVERY'), 'out_for_delivery');
    assert.equal(normalizeCarrierStatus('DELIVERED'), 'delivered');
    assert.equal(normalizeCarrierStatus('UNDELIVERED'), 'ndr');
    assert.equal(normalizeCarrierStatus('ATTEMPTED_FAILED'), 'ndr');
    assert.equal(WHATSAPP_TEMPLATES.length, 7);
  });
});

describe('Phase 6 Strict Gift Price-Privacy WhatsApp Guardrail', () => {
  it('strips all INR prices, totals, discounts, and invoice URLs when isRecipientMessage = true', () => {
    const rawParams = {
      recipient_name: 'Ananya',
      sender_name: 'Rohan',
      awb_code: 'BD99182736IN',
      order_total: '₹1,450',
      price_inr: 1450,
      discount_amount: '₹200',
      invoice_url: 'https://giftology.store/orders/123/invoice',
      note: 'Surprise box worth ₹1,450 INR with invoice https://giftology.store/orders/123/invoice',
    };

    const forRecipient = sanitizeTemplateParamsForRecipient(rawParams, {
      isRecipientMessage: true,
    });

    assert.equal(forRecipient.recipient_name, 'Ananya');
    assert.equal(forRecipient.awb_code, 'BD99182736IN');
    assert.equal('order_total' in forRecipient, false);
    assert.equal('price_inr' in forRecipient, false);
    assert.equal('discount_amount' in forRecipient, false);
    assert.equal('invoice_url' in forRecipient, false);
    assert.equal(/₹|\bINR\b|1,450|https?:\/\//i.test(JSON.stringify(forRecipient)), false);

    const forBuyer = sanitizeTemplateParamsForRecipient(rawParams, {
      isRecipientMessage: false,
    });
    assert.equal(forBuyer.order_total, '₹1,450');
    assert.equal(forBuyer.invoice_url, 'https://giftology.store/orders/123/invoice');
  });
});

describe('Phase 6 SEO Canonicalization & JSON-LD Structured Data', () => {
  it('normalizes canonical URLs stripping trailing slashes and UTM/ephemeral params', () => {
    const clean = normalizeCanonicalUrl(
      'https://giftology.store/',
      '/products/walnut-organizer/',
      '?utm_source=ig&fbclid=123&sort=price_asc&recipient=best-friend',
    );
    assert.equal(
      clean,
      'https://giftology.store/products/walnut-organizer?recipient=best-friend',
    );

    assert.equal(
      normalizeCanonicalUrl('https://giftology.store', '/', '?source=pwa'),
      'https://giftology.store/',
    );
  });

  it('emits valid Organization, BreadcrumbList, and Product JSON-LD with INR & InStock', () => {
    const org = buildOrganizationJsonLd('https://giftology.store');
    assert.equal(org['@type'], 'Organization');
    assert.equal(org.name, 'Giftology');

    const crumbs = buildBreadcrumbJsonLd([
      { name: 'Home', url: 'https://giftology.store/' },
      { name: 'Walnut Desk Organizer', url: 'https://giftology.store/products/walnut-organizer' },
    ]);
    assert.equal(crumbs['@type'], 'BreadcrumbList');
    assert.equal(crumbs.itemListElement.length, 2);

    const productSchema = buildProductJsonLd({
      siteUrl: 'https://giftology.store',
      slug: 'walnut-organizer',
      name: 'Walnut Desk Organizer',
      description: 'Engraved walnut keepsake desk organizer.',
      imageUrls: ['https://cdn.giftology.store/walnut.webp'],
      sku: 'GFT-WDO-01',
      priceInr: 1450,
      isAvailable: true,
      ratingValue: 4.9,
      reviewCount: 18,
    });
    assert.equal(productSchema['@type'], 'Product');
    assert.equal(productSchema.offers.priceCurrency, 'INR');
    assert.equal(productSchema.offers.price, '1450');
    assert.equal(productSchema.offers.availability, 'https://schema.org/InStock');
    assert.equal(productSchema.aggregateRating?.ratingValue, 4.9);
  });
});

describe('Phase 6 Zero-Cache PWA Security Boundaries & Telemetry Scrubbing', () => {
  it('enforces NetworkOnly across all sensitive APIs, Razorpay, and /admin routes', () => {
    const networkOnlyUrls = [
      'https://proj.supabase.co/auth/v1/token',
      'https://proj.supabase.co/rest/v1/orders?select=*',
      'https://proj.supabase.co/rest/v1/carts?select=*',
      'https://proj.supabase.co/rest/v1/profiles?select=*',
      'https://proj.supabase.co/rest/v1/gift_personalizations?select=*',
      'https://proj.supabase.co/rest/v1/support_conversations?select=*',
      'https://proj.supabase.co/functions/v1/create-razorpay-order',
      'https://checkout.razorpay.com/v1/checkout.js',
      'https://api.razorpay.com/v1/orders',
      'https://giftology.store/admin',
      'https://giftology.store/admin/orders',
      'https://giftology.store/checkout',
    ];

    for (const url of networkOnlyUrls) {
      assert.equal(
        classifyPwaCacheStrategy(url),
        'NetworkOnly',
        `Expected NetworkOnly for ${url}`,
      );
    }

    assert.equal(
      classifyPwaCacheStrategy('https://giftology.store/assets/index-abc123.js'),
      'CacheFirst',
    );
    assert.equal(
      classifyPwaCacheStrategy('https://fonts.gstatic.com/s/fraunces/v31/font.woff2'),
      'CacheFirst',
    );
    assert.equal(
      classifyPwaCacheStrategy('https://proj.supabase.co/storage/v1/object/public/catalog-media/mug.webp'),
      'StaleWhileRevalidate',
    );
  });

  it('scrubs PII, emails, phones, and Bearer tokens from client telemetry', () => {
    const scrubbed = scrubSensitiveTelemetry(
      'Auth failed Bearer eyJhbGciOiJIUzI1NiJ9.abc.def for raj@example.com +91 9876543210 guest_token=gst_1234',
    );
    assert.equal(/raj@example\.com|9876543210|eyJhbGci|gst_1234/.test(scrubbed), false);
  });
});
