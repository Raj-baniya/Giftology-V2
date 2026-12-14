-- =============================================================================
-- Giftology 2.0 — Automated RLS & Privacy Boundary Verification Test
-- Run inside a rolled-back transaction against local/staging PostgreSQL:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/rls_boundary_test.sql
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. Seed Test Identities (Customer A, Customer B, Super Admin)
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  v_cust_a UUID := '11111111-1111-4111-8111-111111111111';
  v_cust_b UUID := '22222222-2222-4222-8222-222222222222';
  v_admin  UUID := '33333333-3333-4333-8333-333333333333';
  v_cat_id UUID;
  v_prod_active UUID;
  v_prod_draft UUID;
  v_order_b UUID;
  v_conv_a UUID;
BEGIN
  INSERT INTO auth.users (id, email) VALUES
    (v_cust_a, 'cust_a@test.giftology'),
    (v_cust_b, 'cust_b@test.giftology'),
    (v_admin,  'admin@test.giftology')
  ON CONFLICT (id) DO NOTHING;

  -- Promote admin via superuser session (before switching roles)
  UPDATE public.profiles SET role = 'super_admin' WHERE id = v_admin;

  INSERT INTO public.settings (key, value, is_public) VALUES
    ('test_public_setting', '"ok"'::jsonb, true),
    ('test_private_secret', '"hidden"'::jsonb, false)
  ON CONFLICT (key) DO NOTHING;

  INSERT INTO public.categories (name, slug, is_active)
  VALUES ('RLS Test Cat', 'rls-test-cat', true)
  RETURNING id INTO v_cat_id;

  INSERT INTO public.products (title, slug, category_id, status)
  VALUES ('Active Test Gift', 'active-test-gift', v_cat_id, 'active')
  RETURNING id INTO v_prod_active;

  INSERT INTO public.product_variants (product_id, label, sku, price, is_available, track_inventory)
  VALUES (v_prod_active, 'Standard', 'RLS-ACTIVE-01', 499.00, true, false);

  INSERT INTO public.products (title, slug, category_id, status)
  VALUES ('Draft Secret Gift', 'draft-secret-gift', v_cat_id, 'draft')
  RETURNING id INTO v_prod_draft;

  INSERT INTO public.product_variants (product_id, label, sku, price, is_available, track_inventory)
  VALUES (v_prod_draft, 'Standard', 'RLS-DRAFT-01', 999.00, true, false);

  INSERT INTO public.orders (order_number, user_id, subtotal_amount, total_amount, status)
  VALUES ('ORD-RLS-B', v_cust_b, 999.00, 999.00, 'paid')
  RETURNING id INTO v_order_b;

  INSERT INTO public.support_conversations (ticket_code, customer_id, guest_token, status)
  VALUES ('ENQ-RLS1', v_cust_a, 'guest-tok-a', 'awaiting_owner')
  RETURNING id INTO v_conv_a;

  INSERT INTO public.support_messages (conversation_id, sender_type, content, raw_owner_instruction) VALUES
    (v_conv_a, 'customer', 'Can you engrave 20 mugs?', NULL),
    (v_conv_a, 'owner_instruction', 'SECRET: cost is 120, tell 380', 'SECRET: cost is 120, tell 380'),
    (v_conv_a, 'internal_note', 'VIP bulk lead — handle carefully', 'internal check'),
    (v_conv_a, 'ai', 'We can craft 20 engraved mugs at Rs 380 each.', NULL),
    (v_conv_a, 'owner_direct', 'We have reserved your brass engraving slot.', NULL);
END $$;

-- -----------------------------------------------------------------------------
-- 2. Verify ANON Boundaries
-- -----------------------------------------------------------------------------
SET LOCAL ROLE anon;
SELECT set_config('request.jwt.claims', '{"role":"anon"}', true);

DO $$
DECLARE
  v_cnt INT;
BEGIN
  -- Draft product must be invisible to anon
  SELECT count(*) INTO v_cnt FROM public.products WHERE slug = 'draft-secret-gift';
  ASSERT v_cnt = 0, 'FAIL: anon saw draft product';

  -- Active product must be visible to anon
  SELECT count(*) INTO v_cnt FROM public.products WHERE slug = 'active-test-gift';
  ASSERT v_cnt = 1, 'FAIL: anon could not see active product';

  -- Private settings must be hidden from anon
  SELECT count(*) INTO v_cnt FROM public.settings WHERE key = 'test_private_secret';
  ASSERT v_cnt = 0, 'FAIL: anon saw private setting';

  -- Profiles, orders, support_messages must be invisible to anon
  SELECT count(*) INTO v_cnt FROM public.profiles;
  ASSERT v_cnt = 0, 'FAIL: anon saw profiles';

  SELECT count(*) INTO v_cnt FROM public.orders;
  ASSERT v_cnt = 0, 'FAIL: anon saw orders';

  SELECT count(*) INTO v_cnt FROM public.support_messages;
  ASSERT v_cnt = 0, 'FAIL: anon saw support_messages';
END $$;

RESET ROLE;

-- -----------------------------------------------------------------------------
-- 3. Verify CUSTOMER A Boundaries (Cross-Tenant & Self-Escalation & Support Privacy)
-- -----------------------------------------------------------------------------
SET LOCAL ROLE authenticated;
SELECT set_config(
  'request.jwt.claims',
  '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}',
  true
);

DO $$
DECLARE
  v_cnt INT;
  v_blocked BOOLEAN := false;
BEGIN
  -- Cannot read Customer B's profile or orders
  SELECT count(*) INTO v_cnt FROM public.profiles WHERE id = '22222222-2222-4222-8222-222222222222';
  ASSERT v_cnt = 0, 'FAIL: Customer A read Customer B profile';

  SELECT count(*) INTO v_cnt FROM public.orders WHERE order_number = 'ORD-RLS-B';
  ASSERT v_cnt = 0, 'FAIL: Customer A read Customer B order';

  -- Support privacy: Customer A sees customer/ai/owner_direct/system, NEVER owner_instruction or internal_note
  SELECT count(*) INTO v_cnt
  FROM public.support_messages
  WHERE sender_type IN ('owner_instruction', 'internal_note');
  ASSERT v_cnt = 0, 'FAIL: Customer A saw owner_instruction or internal_note!';

  SELECT count(*) INTO v_cnt
  FROM public.support_messages
  WHERE sender_type IN ('customer', 'ai', 'owner_direct', 'system');
  ASSERT v_cnt = 3, 'FAIL: Customer A could not read own public support dialogue';

  -- Confirm Customer A's profile row exists before testing self-escalation
  -- so a 0-row no-op UPDATE can never silently bypass the trigger check
  SELECT count(*) INTO v_cnt
  FROM public.profiles
  WHERE id = '11111111-1111-4111-8111-111111111111';
  ASSERT v_cnt = 1, 'FAIL: Customer A profile row missing before self-escalation check';

  -- Self-escalation guard on profiles.role
  BEGIN
    UPDATE public.profiles
    SET role = 'super_admin'
    WHERE id = '11111111-1111-4111-8111-111111111111';
  EXCEPTION WHEN insufficient_privilege THEN
    v_blocked := true;
  END;
  ASSERT v_blocked, 'FAIL: Customer A self-escalated profiles.role!';

  -- Self-escalation guard on profiles.loyalty_points_balance
  v_blocked := false;
  BEGIN
    UPDATE public.profiles
    SET loyalty_points_balance = 999999
    WHERE id = '11111111-1111-4111-8111-111111111111';
  EXCEPTION WHEN insufficient_privilege THEN
    v_blocked := true;
  END;
  ASSERT v_blocked, 'FAIL: Customer A modified own loyalty_points_balance!';
END $$;

RESET ROLE;

-- -----------------------------------------------------------------------------
-- 4. Verify ADMIN Boundaries
-- -----------------------------------------------------------------------------
SET LOCAL ROLE authenticated;
SELECT set_config(
  'request.jwt.claims',
  '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}',
  true
);

DO $$
DECLARE
  v_cnt INT;
BEGIN
  SELECT count(*) INTO v_cnt FROM public.products WHERE slug = 'draft-secret-gift';
  ASSERT v_cnt = 1, 'FAIL: Admin could not see draft product';

  SELECT count(*) INTO v_cnt FROM public.orders WHERE order_number = 'ORD-RLS-B';
  ASSERT v_cnt = 1, 'FAIL: Admin could not see Customer B order';

  SELECT count(*) INTO v_cnt
  FROM public.support_messages
  WHERE sender_type = 'owner_instruction';
  ASSERT v_cnt = 1, 'FAIL: Admin could not see owner_instruction';
END $$;

ROLLBACK;
