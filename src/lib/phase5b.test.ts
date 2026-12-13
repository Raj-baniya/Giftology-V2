import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeSha256Hex,
  detectMagicBytesMime,
} from '../features/admin/auto-list/lib/preflightValidator.ts';
import { parseFilenameMetadata } from '../features/admin/auto-list/lib/filenamePriceParser.ts';
import {
  parseCsvManifestText,
  resolveManifestEntry,
} from '../features/admin/auto-list/lib/manifestParser.ts';
import {
  reconcileVisionOutputWithTaxonomy,
  type LiveTaxonomy,
} from '../features/admin/auto-list/lib/visionReconciler.ts';

describe('Phase 5B Pre-Flight Magic-Byte & SHA-256 Validator', () => {
  it('accepts valid JPEG, PNG, and WebP magic bytes and rejects spoofed or empty buffers', () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const webp = new Uint8Array([
      0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
    ]);
    const spoofedText = new TextEncoder().encode('<html>not an image</html>');
    const empty = new Uint8Array([]);

    assert.equal(detectMagicBytesMime(jpeg), 'image/jpeg');
    assert.equal(detectMagicBytesMime(png), 'image/png');
    assert.equal(detectMagicBytesMime(webp), 'image/webp');
    assert.equal(detectMagicBytesMime(spoofedText), null);
    assert.equal(detectMagicBytesMime(empty), null);
  });

  it('computes deterministic SHA-256 hex digest for deduplication', async () => {
    const bytes = new TextEncoder().encode('giftology-studio-sample-asset');
    const h1 = await computeSha256Hex(bytes);
    const h2 = await computeSha256Hex(bytes);
    assert.equal(h1, h2);
    assert.match(h1, /^[0-9a-f]{64}$/);
  });
});

describe('Phase 5B Filename & CSV Manifest Price Parsing', () => {
  it('extracts explicit prices from filenames and returns null when absent', () => {
    const withPrice = parseFilenameMetadata('Heart_Ceramic_Mug_499.jpg');
    assert.equal(withPrice.price, 499);

    const withInr = parseFilenameMetadata('Birthday_Hamper_INR1299/front.jpg');
    assert.equal(withInr.price, 1299);

    const withSkuAndPrice = parseFilenameMetadata('Mug_SKU-042_599.webp');
    assert.equal(withSkuAndPrice.price, 599);
    assert.equal(withSkuAndPrice.sku, 'SKU-042');

    const noPrice = parseFilenameMetadata('Walnut_Desk_Organizer_Front.jpg');
    assert.equal(noPrice.price, null);
  });

  it('parses CSV price manifest rows and resolves by filename, folder, or SKU', () => {
    const csv = [
      'filename,folder_name,sku,price,compare_at_price,weight_grams',
      'ceramic_mug.jpg,,GFT-MUG-01,499,649,320',
      ',Birthday_Hamper,GFT-HMP-02,1299,1599,850',
    ].join('\n');

    const rows = parseCsvManifestText(csv);
    assert.equal(rows.length, 2);

    const hitByFile = resolveManifestEntry(rows, 'ceramic_mug.jpg', null, null);
    assert.equal(hitByFile?.price, 499);
    assert.equal(hitByFile?.compareAtPrice, 649);
    assert.equal(hitByFile?.weightGrams, 320);

    const hitByFolder = resolveManifestEntry(rows, 'angle1.jpg', 'Birthday_Hamper', null);
    assert.equal(hitByFolder?.price, 1299);
    assert.equal(hitByFolder?.sku, 'GFT-HMP-02');
  });
});

describe('Phase 5B Vision Taxonomy Reconciler & Zero-Guessing Price Guard', () => {
  const taxonomy: LiveTaxonomy = {
    categories: [{ id: '11111111-1111-4111-8111-111111111111', name: 'Keepsakes', slug: 'keepsakes' }],
    subcategories: [
      {
        id: '22222222-2222-4222-8222-222222222222',
        category_id: '11111111-1111-4111-8111-111111111111',
        name: 'Mugs',
        slug: 'mugs',
      },
    ],
    giftTags: [{ slug: 'birthday', label: 'Birthday', group_type: 'occasion' }],
    collections: [{ slug: 'under-999', title: 'Under 999' }],
  };

  it('rejects hallucinated taxonomy IDs, strips AI-guessed prices, and flags needs_input without requiring stock_quantity', () => {
    const reconciled = reconcileVisionOutputWithTaxonomy(
      {
        title: 'Pastel Ceramic Keepsake Mug',
        slug: 'pastel-ceramic-keepsake-mug',
        category_id: '99999999-9999-4999-8999-999999999999', // Hallucinated
        subcategory_id: '88888888-8888-4888-8888-888888888888', // Hallucinated
        short_description: 'Hand-glazed pastel ceramic mug.',
        long_description: 'Thoughtful ceramic keepsake crafted for daily rituals.',
        bullet_points: ['Stoneware clay', 'Microwave safe'],
        gift_tag_slugs: [
          { slug: 'birthday', relevance_weight: 9 },
          { slug: 'invented-fake-tag', relevance_weight: 10 },
        ],
        suggested_collection_slugs: ['under-999', 'fake-collection'],
        is_personalizable: false,
        personalization_schema: {},
        is_hamper_eligible: true,
        dimensions_care: { material: 'Ceramic' },
        variants: [{ label: 'Standard', attributes: {}, price: 799, sku: 'AI-GUESS-1' }],
        seo_title: 'Pastel Ceramic Mug',
        seo_description: 'Gift a pastel ceramic mug.',
        confidence_score: 0.91,
      },
      taxonomy,
      null, // No CSV or filename price
    );

    // Zero-Guessing Price Guard: AI's guessed 799 is stripped
    assert.equal(reconciled.base_price, null);
    assert.equal(reconciled.variants[0]?.price, null);
    // Always-Available Stock Policy: never requires stock_quantity
    assert.equal(reconciled.variants[0]?.is_available, true);
    assert.equal(reconciled.variants[0]?.track_inventory, false);
    assert.equal(reconciled.missing_required_fields.includes('stock_quantity'), false);
    // Hallucinated taxonomy dropped
    assert.equal(reconciled.category_id, null);
    assert.equal(reconciled.subcategory_id, null);
    assert.deepEqual(reconciled.suggested_tag_slugs, [{ slug: 'birthday', relevance_weight: 9 }]);
    assert.deepEqual(reconciled.suggested_collection_slugs, ['under-999']);
    assert.equal(reconciled.review_status, 'needs_input');
    assert.equal(reconciled.missing_required_fields.includes('price'), true);
    assert.equal(reconciled.missing_required_fields.includes('category_id'), true);
  });

  it('marks item ready when valid taxonomy and explicit filename/CSV price are provided', () => {
    const reconciled = reconcileVisionOutputWithTaxonomy(
      {
        title: 'Pastel Ceramic Keepsake Mug',
        slug: 'pastel-ceramic-keepsake-mug',
        category_id: '11111111-1111-4111-8111-111111111111',
        subcategory_id: '22222222-2222-4222-8222-222222222222',
        short_description: 'Hand-glazed pastel ceramic mug.',
        long_description: 'Thoughtful ceramic keepsake crafted for daily rituals.',
        bullet_points: ['Stoneware clay'],
        gift_tag_slugs: [{ slug: 'birthday', relevance_weight: 8 }],
        suggested_collection_slugs: ['under-999'],
        is_personalizable: false,
        personalization_schema: {},
        is_hamper_eligible: true,
        dimensions_care: {},
        variants: [{ label: 'Standard', attributes: {}, price: 999 }],
        seo_title: 'Pastel Ceramic Mug',
        seo_description: 'Gift a pastel ceramic mug.',
        confidence_score: 0.94,
      },
      taxonomy,
      { price: 499, compare_at_price: 649, sku: 'GFT-MUG-499', weight_grams: 320 },
    );

    assert.equal(reconciled.base_price, 499);
    assert.equal(reconciled.variants[0]?.price, 499);
    assert.equal(reconciled.variants[0]?.is_available, true);
    assert.equal(reconciled.variants[0]?.track_inventory, false);
    assert.equal(reconciled.review_status, 'ready');
    assert.deepEqual(reconciled.missing_required_fields, []);
  });
});
