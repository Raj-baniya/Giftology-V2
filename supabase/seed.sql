-- =============================================================================
-- Giftology 2.0 — Local Development Seed (supabase/seed.sql)
-- Realistic dev catalog, tags, add-ons, hamper template, settings & FAQs.
-- Strictly DB seed data (never bundled or hardcoded in React components).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Public & Private Baseline Settings
-- -----------------------------------------------------------------------------
INSERT INTO public.settings (key, value, is_public) VALUES
  ('free_shipping_threshold_inr', '999'::jsonb, true),
  ('same_day_cutoff_ist', '"14:00"'::jsonb, true),
  ('brand_tagline', '"Make Every Moment Gift-Worthy"'::jsonb, true),
  ('support_whatsapp_display', '"+91 98200 00000"'::jsonb, true),
  ('ai_monthly_budget_usd', '50'::jsonb, false)
ON CONFLICT (key) DO NOTHING;

-- -----------------------------------------------------------------------------
-- 2. Categories & Subcategories
-- -----------------------------------------------------------------------------
INSERT INTO public.categories (name, slug, description, sort_order, is_active) VALUES
  ('Personalized Keepsakes', 'personalized-keepsakes', 'Engraved, monogrammed, and custom photo gifts crafted to order', 1, true),
  ('Curated Hampers', 'curated-hampers', 'Ready-to-gift keepsake boxes and artisanal assortments', 2, true),
  ('Home & Desk', 'home-and-desk', 'Warm wooden organizers, soy candles, and tactile decor pieces', 3, true),
  ('Gourmet & Brew', 'gourmet-and-brew', 'Artisanal coffee, matcha, cacao truffles, and ceramic serveware', 4, true)
ON CONFLICT (slug) DO NOTHING;

INSERT INTO public.subcategories (category_id, name, slug, sort_order, is_active)
SELECT c.id, v.name, v.slug, v.sort_order, true
FROM public.categories c
JOIN (VALUES
  ('personalized-keepsakes', 'Engraved Wood & Brass', 'engraved-wood-brass', 1),
  ('personalized-keepsakes', 'Custom Photo Frames', 'custom-photo-frames', 2),
  ('home-and-desk', 'Soy & Beeswax Candles', 'soy-beeswax-candles', 1),
  ('gourmet-and-brew', 'Single-Origin Coffee & Mugs', 'single-origin-coffee-mugs', 1)
) AS v(cat_slug, name, slug, sort_order)
  ON c.slug = v.cat_slug
ON CONFLICT (slug) DO NOTHING;

-- -----------------------------------------------------------------------------
-- 3. Gift Finder Taxonomy Tags
-- -----------------------------------------------------------------------------
INSERT INTO public.gift_tags (slug, label, group_type, sort_order) VALUES
  ('partner', 'Partner', 'recipient', 1),
  ('best-friend', 'Best Friend', 'recipient', 2),
  ('parents', 'Parents', 'recipient', 3),
  ('colleague', 'Colleague', 'recipient', 4),
  ('birthday', 'Birthday', 'occasion', 1),
  ('anniversary', 'Anniversary', 'occasion', 2),
  ('housewarming', 'Housewarming', 'occasion', 3),
  ('minimalist', 'Minimalist', 'personality', 1),
  ('sentimental', 'Sentimental', 'personality', 2),
  ('luxury', 'Luxury', 'personality', 3),
  ('coffee-lover', 'Coffee & Rituals', 'interest', 1),
  ('desk-sanctuary', 'Desk Sanctuary', 'interest', 2),
  ('same-day', 'Same-Day Dispatch', 'urgency', 1)
ON CONFLICT (slug) DO NOTHING;

-- -----------------------------------------------------------------------------
-- 4. Gift Add-Ons & Hamper Template
-- -----------------------------------------------------------------------------
INSERT INTO public.gift_addons (type, title, description, price) VALUES
  ('wrap', 'Warm Linen Gift Wrap & Wax Seal', 'Hand-wrapped linen paper finished with a burnished brass wax seal', 99.00),
  ('greeting_card', 'Gold-Foil Letterpress Card', 'Thick 350gsm cotton cardstock printed with your personal message', 79.00),
  ('qr_video_card', 'Digital QR Video Greeting Card', 'Record your video or voice unwrap right after checkout — zero rush', 149.00),
  ('ribbon', 'Terracotta Grosgrain Ribbon', 'Double-tied woven cotton ribbon finished with a keepsake tag', 49.00)
ON CONFLICT DO NOTHING;

INSERT INTO public.hamper_templates (slug, title, description, box_image_url, base_price, min_items, max_items, bundle_discount_pct) VALUES
  ('matte-noir-keepsake-box', 'Matte Noir Keepsake Box', 'Rigid matte charcoal magnetic box with linen inlay and satin ribbon', '/images/hampers/matte-noir.webp', 349.00, 3, 5, 10.00)
ON CONFLICT (slug) DO NOTHING;

-- -----------------------------------------------------------------------------
-- 5. Sample Always-Available Gifts (7 products: is_available = true, track_inventory = false)
-- -----------------------------------------------------------------------------
WITH seed_products (
  title, slug, cat_slug, short_description, bullet_points,
  is_featured, is_personalizable, personalization_schema,
  delivery_sla_days, same_day_eligible, is_hamper_eligible,
  variant_label, sku, price, compare_at_price, weight_grams, media_url, tag_slugs
) AS (
  VALUES
    (
      'Custom Engraved Walnut Desk Organizer',
      'custom-engraved-walnut-desk-organizer',
      'personalized-keepsakes',
      'Handcrafted solid walnut desk valet custom-engraved with recipient initials.',
      '["Solid seasoned Indian walnut", "Custom laser monogramming", "Arrives in linen keepsake sleeve"]'::jsonb,
      true, true,
      '{"enabled":true,"supports_text":true,"max_text_characters":24,"supports_photo":false}'::jsonb,
      2, false, true, 'Natural Walnut', 'GFT-WDO-01', 1450.00, 1799.00, 480,
      '/images/seed/walnut-organizer.webp', ARRAY['colleague','partner','desk-sanctuary','minimalist']
    ),
    (
      'Memory Brass & Teak Photo Frame',
      'memory-brass-teak-photo-frame',
      'personalized-keepsakes',
      'Heirloom brushed-brass and Burmese teak frame paired with archival print mounting.',
      '["Includes 300-DPI archival photo print", "Hand-brushed brass bezel", "Tabletop & wall mount ready"]'::jsonb,
      true, true,
      '{"enabled":true,"supports_text":true,"max_text_characters":40,"supports_photo":true,"photo_aspect_ratio":"4:5","min_resolution_dpi":300}'::jsonb,
      3, false, false, '4x5 Portrait Frame', 'GFT-BTF-01', 1299.00, 1599.00, 520,
      '/images/seed/brass-teak-frame.webp', ARRAY['partner','parents','anniversary','sentimental']
    ),
    (
      'Amber & Cedarwood Hand-Poured Soy Candle',
      'amber-cedarwood-soy-candle',
      'home-and-desk',
      'Small-batch 240g coconut-soy candle in a matte terracotta stoneware vessel.',
      '["48-hour clean slow burn", "IFRA-certified botanical oils", "Reusable ceramic planter jar"]'::jsonb,
      true, false, '{}'::jsonb,
      1, true, true, '240g Stoneware Jar', 'GFT-ACS-01', 799.00, 999.00, 390,
      '/images/seed/amber-candle.webp', ARRAY['best-friend','housewarming','minimalist','same-day']
    ),
    (
      'Monogrammed Full-Grain Passport & Luggage Set',
      'monogrammed-passport-luggage-set',
      'personalized-keepsakes',
      'Vegetable-tanned tan leather passport wallet and matching luggage tag embossed in gold foil.',
      '["Full-grain vegetable-tanned leather", "Blind or gold-foil monogram", "Packaged in rigid gift drawer box"]'::jsonb,
      true, true,
      '{"enabled":true,"supports_text":true,"max_text_characters":6,"supports_photo":false}'::jsonb,
      2, false, true, 'Warm Tan', 'GFT-PLS-01', 1899.00, 2299.00, 310,
      '/images/seed/leather-travel-set.webp', ARRAY['partner','birthday','anniversary','luxury']
    ),
    (
      'Chikmagalur Pour-Over Ritual Kit',
      'chikmagalur-pour-over-ritual-kit',
      'gourmet-and-brew',
      'Single-estate medium-roast coffee paired with a speckled stoneware dripper and mug.',
      '["250g freshly roasted Arabica", "Hand-thrown stoneware mug & dripper", "Brew guide card included"]'::jsonb,
      false, false, '{}'::jsonb,
      2, true, true, 'Standard Ritual Box', 'GFT-CPR-01', 1650.00, 1950.00, 740,
      '/images/seed/pour-over-kit.webp', ARRAY['best-friend','colleague','birthday','coffee-lover','same-day']
    ),
    (
      'Artisanal Kashmiri Saffron & Honey Trio',
      'kashmiri-saffron-honey-trio',
      'gourmet-and-brew',
      'Pampore saffron threads, raw forest multiflora honey, and roasted almond praline.',
      '["Lab-tested Grade A+ saffron", "Zero refined sugar", "Brass tasting spoon included"]'::jsonb,
      false, false, '{}'::jsonb,
      2, false, true, 'Tasting Trio Box', 'GFT-KSHT-01', 1350.00, 1650.00, 620,
      '/images/seed/saffron-honey-trio.webp', ARRAY['parents','housewarming','luxury']
    ),
    (
      'Linen-Bound Gratitude & Keepsake Journal',
      'linen-bound-gratitude-journal',
      'home-and-desk',
      'Foil-stamped Belgian linen hardcover notebook with 120gsm fountain-pen-friendly paper.',
      '["180 lay-flat archival pages", "Satin ribbon bookmark", "Optional inner cover dedication"]'::jsonb,
      false, true,
      '{"enabled":true,"supports_text":true,"max_text_characters":30,"supports_photo":false}'::jsonb,
      1, true, true, 'Warm Alabaster', 'GFT-LGJ-01', 649.00, 799.00, 340,
      '/images/seed/linen-journal.webp', ARRAY['best-friend','birthday','minimalist','sentimental','same-day']
    )
),
ins_products AS (
  INSERT INTO public.products (
    category_id, title, slug, short_description, bullet_points,
    status, is_featured, is_personalizable, personalization_schema,
    delivery_sla_days, same_day_eligible, is_hamper_eligible
  )
  SELECT
    c.id, sp.title, sp.slug, sp.short_description, sp.bullet_points,
    'active', sp.is_featured, sp.is_personalizable, sp.personalization_schema,
    sp.delivery_sla_days, sp.same_day_eligible, sp.is_hamper_eligible
  FROM seed_products sp
  JOIN public.categories c ON c.slug = sp.cat_slug
  ON CONFLICT (slug) DO NOTHING
  RETURNING id, slug
),
ins_variants AS (
  INSERT INTO public.product_variants (
    product_id, label, sku, price, compare_at_price,
    is_available, track_inventory, stock_quantity, weight_grams
  )
  SELECT
    ip.id, sp.variant_label, sp.sku, sp.price, sp.compare_at_price,
    true, false, 0, sp.weight_grams
  FROM ins_products ip
  JOIN seed_products sp ON sp.slug = ip.slug
  ON CONFLICT (sku) DO NOTHING
),
ins_media AS (
  INSERT INTO public.product_media (product_id, url, alt_text, media_type, is_primary, sort_order)
  SELECT ip.id, sp.media_url, sp.title, 'image', true, 0
  FROM ins_products ip
  JOIN seed_products sp ON sp.slug = ip.slug
)
INSERT INTO public.product_gift_tags (product_id, tag_id, relevance_weight)
SELECT ip.id, gt.id, 10
FROM ins_products ip
JOIN seed_products sp ON sp.slug = ip.slug
CROSS JOIN LATERAL unnest(sp.tag_slugs) AS t_slug
JOIN public.gift_tags gt ON gt.slug = t_slug
ON CONFLICT (product_id, tag_id) DO NOTHING;

-- -----------------------------------------------------------------------------
-- 6. Sample Support Knowledge Base FAQs (Phase 5E Tier 1 AI Grounding)
-- -----------------------------------------------------------------------------
INSERT INTO public.support_knowledge_base (slug, title, category, content, is_public) VALUES
  (
    'delivery-timelines-same-day',
    'Delivery Timelines & Same-Day Dispatch',
    'shipping',
    'Orders placed before 2:00 PM IST for same-day eligible gifts dispatch the same afternoon in Mumbai, Bengaluru, and Delhi NCR. Standard express delivery across India takes 2 to 4 business days.',
    true
  ),
  (
    'qr-digital-unwrap-how-it-works',
    'How QR Video & Voice Digital Unwrap Cards Work',
    'gifting',
    'Add a Digital QR Video Greeting Card during personalization or checkout. Immediately after payment confirmation, you can record a video or voice message without delaying shipment — we print the unique QR card inside your gift box.',
    true
  ),
  (
    'addressless-whatsapp-gifting',
    'Send a Gift Without Knowing the Recipient Address',
    'gifting',
    'Choose "Send via WhatsApp Link" at checkout. You pay upfront and receive a private claim link to share with the recipient, who enters their own delivery address and preferred date with all prices hidden.',
    true
  ),
  (
    'custom-engraving-and-photo-care',
    'Personalization Proofs & Care Instructions',
    'personalization',
    'Personalized keepsakes are crafted to order within 24–48 hours. Upload a high-resolution JPEG, PNG, or WebP photo (up to 5 MB); our studio verifies framing before engraving or archival printing.',
    true
  )
ON CONFLICT (slug) DO NOTHING;
