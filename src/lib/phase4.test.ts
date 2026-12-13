import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeHmacSha256Hex,
  rupeesToPaise,
  verifyHmacSha256Hex,
} from './razorpayCrypto.ts';
import {
  buildWhatsAppClaimShareUrl,
  checkoutStep1Schema,
  normalizeIndianPhone,
} from '../features/cart-checkout/lib/checkoutValidation.ts';

describe('razorpayCrypto — INR paise conversion & HMAC-SHA256 verification', () => {
  it('converts INR rupees to integer paise cleanly across floating-point edges', () => {
    assert.equal(rupeesToPaise(499.99), 49999);
    assert.equal(rupeesToPaise(19.99), 1999);
    assert.equal(rupeesToPaise(1450), 145000);
    assert.equal(rupeesToPaise(1), 100);
    assert.throws(() => rupeesToPaise(-5));
  });

  it('verifies valid Razorpay HMAC-SHA256 signatures and rejects tampered/malformed ones', async () => {
    const secret = 'rzp_test_secret_12345';
    const payload = 'order_Q123456789|pay_Q987654321';
    const validSig = await computeHmacSha256Hex(payload, secret);

    assert.equal(await verifyHmacSha256Hex(payload, secret, validSig), true);
    assert.equal(
      await verifyHmacSha256Hex('order_Q123456789|pay_TAMPERED', secret, validSig),
      false,
    );
    assert.equal(await verifyHmacSha256Hex(payload, 'wrong_secret', validSig), false);
    assert.equal(await verifyHmacSha256Hex(payload, secret, 'not-hex'), false);
  });
});

describe('checkoutValidation — 3 delivery modes & WhatsApp claim share URL', () => {
  it('normalizes +91 and 0-prefixed Indian mobile numbers', () => {
    assert.equal(normalizeIndianPhone('+91 98765-43210'), '9876543210');
    assert.equal(normalizeIndianPhone('09876543210'), '9876543210');
  });

  it('validates Mode A (direct), Mode B (self), and Mode C (addressless) cleanly', () => {
    const modeA = checkoutStep1Schema.safeParse({
      deliveryMode: 'direct',
      guestContact: { email: 'buyer@example.com', phone: '9876543210' },
      address: {
        fullName: 'Aditi Rao',
        phone: '9820011223',
        streetLine1: '402 Sea Breeze, Pali Hill',
        city: 'Mumbai',
        state: 'Maharashtra',
        pincode: '400050',
      },
      scheduledDeliveryDate: '2026-12-20',
      hidePriceOnInvoice: true,
      isGift: true,
    });
    assert.equal(modeA.success, true);

    const modeB = checkoutStep1Schema.safeParse({
      deliveryMode: 'self',
      guestContact: { email: 'buyer@example.com', phone: '9876543210' },
      address: {
        fullName: 'Raj Baniya',
        phone: '9876543210',
        streetLine1: '18 Indiranagar 100ft Rd',
        city: 'Bengaluru',
        state: 'Karnataka',
        pincode: '560038',
      },
      scheduledDeliveryDate: '2026-12-20',
      hidePriceOnInvoice: false,
      isGift: false,
    });
    assert.equal(modeB.success, true);

    // Mode C succeeds without street address
    const modeC = checkoutStep1Schema.safeParse({
      deliveryMode: 'addressless',
      guestContact: { email: 'buyer@example.com', phone: '9876543210' },
      addresslessRecipient: { recipientName: 'Kavya', recipientPhone: '' },
      scheduledDeliveryDate: '2026-12-22',
      hidePriceOnInvoice: true,
      isGift: true,
    });
    assert.equal(modeC.success, true);

    // Mode A without address must fail
    const invalidDirect = checkoutStep1Schema.safeParse({
      deliveryMode: 'direct',
      guestContact: { email: 'buyer@example.com', phone: '9876543210' },
      scheduledDeliveryDate: '2026-12-20',
      hidePriceOnInvoice: true,
      isGift: true,
    });
    assert.equal(invalidDirect.success, false);
  });

  it('builds pre-filled WhatsApp claim URL with token and zero pricing', () => {
    const url = buildWhatsAppClaimShareUrl({
      claimToken: 'clm_abc123',
      recipientName: 'Kavya',
      senderName: 'Raj',
      giftTitle: 'Walnut Desk Organizer',
      recipientPhone: '9876543210',
      siteUrl: 'https://giftology.store',
    });
    assert.match(url, /^https:\/\/wa\.me\/919876543210\?text=/);
    const decoded = decodeURIComponent(url.split('text=')[1] ?? '');
    assert.match(decoded, /https:\/\/giftology\.store\/claim\/clm_abc123/);
    assert.match(decoded, /no prices shown/i);
  });
});
