import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  OFFLINE_THRESHOLD_MS,
  buildSupportDeepLink,
  detectEscalationTripwire,
  filterCustomerVisibleMessages as filterServerVisibleMessages,
  normalizePolishedFallback,
  shouldSendOfflineNotification,
} from '../../supabase/functions/_shared/supportGuardrails.ts';
import {
  filterCustomerSafeMessages,
  parseSupportMessageContent,
} from '../features/support/lib/supportMessageParser.ts';
import {
  isPdpPath,
  shouldSuppressSupportLauncher,
} from '../features/support/lib/supportVisibility.ts';

describe('Phase 5E Escalation Tripwire Guardrails', () => {
  it('escalates discount, waiver, off-policy delivery, refund/cancel, bulk/logo, and human requests', () => {
    assert.equal(
      detectEscalationTripwire('Can you give me 20% discount if I buy today?').category,
      'discount',
    );
    assert.equal(
      detectEscalationTripwire('Please waive shipping charges for my order').category,
      'waiver',
    );
    assert.equal(
      detectEscalationTripwire('Can you guarantee delivery by the 18th at midnight?').escalate,
      true,
    );
    assert.equal(
      detectEscalationTripwire('Please cancel my order and refund the money').category,
      'refund_or_cancel',
    );
    assert.equal(
      detectEscalationTripwire('Need 30 units with our company logo engraved').category,
      'bulk_or_custom',
    );
    assert.equal(
      detectEscalationTripwire('Let me talk to the owner directly').category,
      'human_request',
    );
  });

  it('keeps routine product, SLA, and policy inquiries in Tier 1 AI handling', () => {
    assert.equal(
      detectEscalationTripwire('Is the Walnut Desk Organizer available for pincode 400063?').escalate,
      false,
    );
    assert.equal(
      detectEscalationTripwire('What is your refund policy on personalized gifts?').escalate,
      false,
    );
    assert.equal(
      detectEscalationTripwire('How do I apply a coupon code at checkout?').escalate,
      false,
    );
  });
});

describe('Phase 5E Customer Privacy Boundary & Payload Parsing', () => {
  it('strips owner_instruction, internal_note, and raw_owner_instruction completely', () => {
    const rawThread = [
      {
        id: 'm1',
        sender_type: 'customer',
        content: 'Need 30 desk organizers by Friday',
        raw_owner_instruction: null,
      },
      {
        id: 'm2',
        sender_type: 'owner_instruction',
        content: 'tell her 380/pc and ask for 50% advance',
        raw_owner_instruction: 'tell her 380/pc and ask for 50% advance',
      },
      {
        id: 'm3',
        sender_type: 'internal_note',
        content: 'Margin is tight, do not go below 360',
        raw_owner_instruction: 'Margin is tight, do not go below 360',
      },
      {
        id: 'm4',
        sender_type: 'ai',
        content: 'We can customize all 30 units at ₹380 per piece with a 50% advance.',
        raw_owner_instruction: null,
      },
      {
        id: 'm5',
        sender_type: 'owner_direct',
        content: 'Confirmed! Dispatching from Mumbai studio.',
        raw_owner_instruction: null,
      },
    ];

    const clientVisible = filterCustomerSafeMessages(rawThread);
    const serverVisible = filterServerVisibleMessages(rawThread);

    assert.equal(clientVisible.length, 3);
    assert.equal(serverVisible.length, 3);
    assert.deepEqual(
      clientVisible.map((m) => m.sender_type),
      ['customer', 'ai', 'owner_direct'],
    );
    for (const msg of [...clientVisible, ...serverVisible]) {
      assert.equal('raw_owner_instruction' in msg, false);
    }
  });

  it('extracts structured ProductCard payloads and sanitizes prose safely', () => {
    const aiReply = [
      'Here is our keepsake organizer crafted to order:',
      '```json',
      JSON.stringify({
        type: 'component_payload',
        component: 'ProductCard',
        props: {
          product_id: 'prod-123',
          name: 'Custom Engraved Walnut Desk Organizer',
          price: 1450,
          image_url: 'https://cdn.giftology.store/walnut.webp',
          deep_link: '/products/custom-engraved-walnut-desk-organizer',
        },
      }),
      '```',
      'Let me know if you want engraving help! <script>alert(1)</script>',
    ].join('\n');

    const segments = parseSupportMessageContent(aiReply);
    const cards = segments.filter((s) => s.type === 'product_card');
    const textJoined = segments
      .filter((s) => s.type === 'text')
      .map((s) => s.text)
      .join(' ');

    assert.equal(cards.length, 1);
    assert.equal(cards[0]?.props.product_id, 'prod-123');
    assert.equal(cards[0]?.props.price, 1450);
    assert.equal(/<script>/i.test(textJoined), false);
  });
});

describe('Phase 5E Launcher Visibility & Offline Notification Threshold', () => {
  it('suppresses launcher on checkout, admin, unwrap/claim, or active Razorpay modal and allows catalog/PDP', () => {
    assert.equal(
      shouldSuppressSupportLauncher({ pathname: '/checkout', isRazorpayModalOpen: false }),
      true,
    );
    assert.equal(
      shouldSuppressSupportLauncher({ pathname: '/admin/support', isRazorpayModalOpen: false }),
      true,
    );
    assert.equal(
      shouldSuppressSupportLauncher({ pathname: '/unwrap/abc', isRazorpayModalOpen: false }),
      true,
    );
    assert.equal(
      shouldSuppressSupportLauncher({ pathname: '/shop', isRazorpayModalOpen: true }),
      true,
    );
    assert.equal(
      shouldSuppressSupportLauncher({ pathname: '/products/walnut-organizer', isRazorpayModalOpen: false }),
      false,
    );
    assert.equal(isPdpPath('/products/walnut-organizer'), true);
    assert.equal(isPdpPath('/shop'), false);
  });

  it('triggers offline fallback strictly > 2 minutes and formats deep links cleanly', () => {
    const nowMs = Date.parse('2026-12-14T10:00:00.000Z');
    const atExactly2Min = new Date(nowMs - OFFLINE_THRESHOLD_MS).toISOString();
    const over2Min = new Date(nowMs - OFFLINE_THRESHOLD_MS - 1000).toISOString();

    assert.equal(shouldSendOfflineNotification(atExactly2Min, nowMs), false);
    assert.equal(shouldSendOfflineNotification(over2Min, nowMs), true);

    const deepLink = buildSupportDeepLink('https://giftology.store/', 'ENQ-1042', 'gst_abc');
    assert.equal(deepLink, 'https://giftology.store/shop?supportTicket=ENQ-1042&token=gst_abc');

    const polished = normalizePolishedFallback('tell her 380/piece for 30 qty', {
      customerName: 'Aditi',
      ticketCode: 'ENQ-1042',
    });
    assert.match(polished, /₹380 per piece/);
    assert.match(polished, /30 units/);
    assert.match(polished, /ENQ-1042/);
  });
});
