import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  canAccessRoute,
  canPerformAction,
  getPermittedRoutes,
  isStaffRole,
} from '../features/admin/lib/rbac.ts';
import { computeDispatchCutoffAlert } from '../features/admin/lib/dispatchSla.ts';
import { buildPackingSlipData } from '../features/admin/lib/packingSlip.ts';
import { generateQrSvg, generateUnwrapUrl } from '../features/admin/lib/qrGenerator.ts';

describe('Admin RBAC Matrix — Phase 5A defense-in-depth enforcement', () => {
  it('denies customer role across all admin routes and actions', () => {
    assert.equal(isStaffRole('customer'), false);
    assert.equal(canAccessRoute('customer', 'dashboard'), false);
    assert.equal(canAccessRoute('customer', 'orders'), false);
    assert.equal(canPerformAction('customer', 'toggle_availability'), false);
    assert.deepEqual(getPermittedRoutes('customer'), []);
  });

  it('grants super_admin full access and enforces role boundaries for operations, catalog_manager, and support', () => {
    assert.equal(canPerformAction('super_admin', 'refund_above_threshold'), true);
    assert.equal(canPerformAction('super_admin', 'bulk_delete_catalog'), true);

    // operations: warehouse & standard refunds OK; high-value refunds & catalog price edits denied
    assert.equal(canAccessRoute('operations', 'orders'), true);
    assert.equal(canPerformAction('operations', 'approve_proof'), true);
    assert.equal(canPerformAction('operations', 'refund_standard'), true);
    assert.equal(canPerformAction('operations', 'refund_above_threshold'), false);
    assert.equal(canPerformAction('operations', 'edit_catalog_prices'), false);

    // catalog_manager: catalog & merchandising OK; order triage & PII unmasking denied
    assert.equal(canAccessRoute('catalog_manager', 'catalog'), true);
    assert.equal(canPerformAction('catalog_manager', 'edit_catalog_prices'), true);
    assert.equal(canPerformAction('catalog_manager', 'toggle_availability'), true);
    assert.equal(canAccessRoute('catalog_manager', 'orders'), false);
    assert.equal(canPerformAction('catalog_manager', 'unmask_customer_pii'), false);

    // support: customer CRM, claims, reviews OK; bulk catalog delete & store settings denied
    assert.equal(canAccessRoute('support', 'customers'), true);
    assert.equal(canPerformAction('support', 'override_claim'), true);
    assert.equal(canPerformAction('support', 'moderate_review'), true);
    assert.equal(canPerformAction('support', 'bulk_delete_catalog'), false);
    assert.equal(canPerformAction('support', 'edit_store_settings'), false);
  });
});

describe('Packing Slip Sanitizer — hidePriceOnInvoice enforcement', () => {
  it('strips all monetary prices when hidePriceOnInvoice is true and retains them when false', () => {
    const baseInput = {
      orderId: 'ord-1234',
      orderNumber: 'GFT-20261213-A1B2',
      createdAt: '2026-12-13T08:00:00Z',
      scheduledDeliveryDate: '2026-12-14',
      deliverySlot: 'standard_day',
      isGift: true,
      recipientName: 'Aditi Rao',
      recipientPhone: '9876543210',
      shippingAddress: {
        streetLine1: '12 Pali Hill',
        city: 'Mumbai',
        state: 'Maharashtra',
        pincode: '400050',
      },
      giftMessage: 'Happy Birthday!',
      subtotalAmount: 1450,
      discountAmount: 0,
      shippingAmount: 0,
      taxAmount: 221.19,
      totalAmount: 1450,
      items: [
        {
          id: 'item-1',
          title: 'Walnut Desk Organizer',
          variantLabel: 'Natural Walnut',
          sku: 'GFT-WDO-01',
          quantity: 1,
          unitPrice: 1450,
          personalizationNotes: 'Engraved: Aditi',
        },
      ],
    };

    const hidden = buildPackingSlipData({ ...baseInput, hidePriceOnInvoice: true });
    assert.equal(hidden.priceHidden, true);
    assert.equal(hidden.orderTotal, null);
    assert.equal(hidden.subtotalAmount, null);
    assert.equal(hidden.taxAmount, null);
    assert.equal(hidden.items[0]?.unitPrice, null);
    assert.equal(hidden.items[0]?.lineTotal, null);
    assert.equal(JSON.stringify(hidden).includes('1450'), false);
    assert.equal(JSON.stringify(hidden).includes('221.19'), false);

    const visible = buildPackingSlipData({ ...baseInput, hidePriceOnInvoice: false });
    assert.equal(visible.priceHidden, false);
    assert.equal(visible.orderTotal, 1450);
    assert.equal(visible.items[0]?.unitPrice, 1450);
  });
});

describe('QR Generator & IST Dispatch Cutoff SLA', () => {
  it('generates valid SVG QR code pointing to /unwrap/:token', async () => {
    const url = generateUnwrapUrl('unw_tok_987', 'https://giftology.store');
    assert.equal(url, 'https://giftology.store/unwrap/unw_tok_987');
    const svg = await generateQrSvg(url);
    assert.match(svg.trim(), /^<svg[\s\S]*<\/svg>$/);
  });

  it('flags IST dispatch cutoff as urgent within 60 minutes of 14:00 IST', () => {
    // 13:20:00 IST = 07:50:00 UTC -> 40m before 14:00 IST
    const urgent = computeDispatchCutoffAlert(new Date('2026-12-13T07:50:00Z'));
    assert.equal(urgent.isUrgent, true);
    assert.equal(urgent.secondsRemaining, 40 * 60);

    // 10:00:00 IST = 04:30:00 UTC -> 4h before 14:00 IST
    const calm = computeDispatchCutoffAlert(new Date('2026-12-13T04:30:00Z'));
    assert.equal(calm.isUrgent, false);
    assert.equal(calm.secondsRemaining, 4 * 3600);
  });
});
