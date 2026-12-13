-- =============================================================================
-- Giftology 2.0 — 0012: Admin Catalog, CRM, Review Moderation & Settings RPCs
-- Audited SECURITY DEFINER RPCs with strict defense-in-depth RBAC.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Supporting CRM Read Policy for Gift Reminders (Support / Ops / Super Admin)
-- -----------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'gift_reminders'
      AND policyname = 'gift_reminders_staff_read'
  ) THEN
    CREATE POLICY "gift_reminders_staff_read" ON public.gift_reminders
      FOR SELECT USING (
        public.has_staff_role('support')
        OR public.has_staff_role('operations')
      );
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 2. admin_toggle_variant_availability
--    1-click Available/Paused toggle without touching stock_quantity.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_toggle_variant_availability(
  p_variant_id UUID,
  p_is_available BOOLEAN
)
RETURNS BOOLEAN
SECURITY DEFINER
SET search_path = public
LANGUAGE plpgsql AS $$
DECLARE
  v_before JSONB;
  v_after JSONB;
  v_next_available BOOLEAN := COALESCE(p_is_available, false);
BEGIN
  IF NOT public.has_staff_role('catalog_manager') THEN
    RAISE EXCEPTION 'Forbidden: requires catalog_manager or super_admin role'
      USING ERRCODE = '42501';
  END IF;

  SELECT to_jsonb(pv)
  INTO v_before
  FROM public.product_variants pv
  WHERE pv.id = p_variant_id
  FOR UPDATE;

  IF v_before IS NULL THEN
    RAISE EXCEPTION 'Product variant not found' USING ERRCODE = 'P0002';
  END IF;

  UPDATE public.product_variants
  SET is_available = v_next_available,
      updated_at = now()
  WHERE id = p_variant_id
  RETURNING to_jsonb(product_variants.*) INTO v_after;

  PERFORM public.log_admin_activity(
    'toggle_variant_availability',
    'product_variants',
    p_variant_id,
    v_before,
    v_after,
    jsonb_build_object(
      'product_id', v_after -> 'product_id',
      'sku', v_after -> 'sku',
      'is_available', v_next_available
    )
  );

  RETURN v_next_available;
END;
$$;

-- -----------------------------------------------------------------------------
-- 3. admin_adjust_loyalty_points
--    Audited manual loyalty balance adjustment with mandatory reason.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_adjust_loyalty_points(
  p_user_id UUID,
  p_delta INTEGER,
  p_reason TEXT
)
RETURNS INTEGER
SECURITY DEFINER
SET search_path = public
LANGUAGE plpgsql AS $$
DECLARE
  v_clean_reason TEXT := btrim(COALESCE(p_reason, ''));
  v_prev_balance INTEGER;
  v_new_balance INTEGER;
BEGIN
  IF NOT (public.has_staff_role('operations') OR public.has_staff_role('super_admin')) THEN
    RAISE EXCEPTION 'Forbidden: requires operations or super_admin role'
      USING ERRCODE = '42501';
  END IF;

  IF p_delta IS NULL OR p_delta = 0 THEN
    RAISE EXCEPTION 'Points delta must be a non-zero integer' USING ERRCODE = '22023';
  END IF;

  IF v_clean_reason = '' THEN
    RAISE EXCEPTION 'Adjustment reason is required' USING ERRCODE = '22023';
  END IF;

  SELECT loyalty_points_balance
  INTO v_prev_balance
  FROM public.profiles
  WHERE id = p_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Customer profile not found' USING ERRCODE = 'P0002';
  END IF;

  v_new_balance := GREATEST(0, v_prev_balance + p_delta);

  UPDATE public.profiles
  SET loyalty_points_balance = v_new_balance,
      updated_at = now()
  WHERE id = p_user_id;

  INSERT INTO public.loyalty_transactions (
    user_id,
    order_id,
    points_delta,
    transaction_type,
    description,
    actor_id
  )
  VALUES (
    p_user_id,
    NULL,
    p_delta,
    'admin_adjustment',
    v_clean_reason,
    auth.uid()
  );

  PERFORM public.log_admin_activity(
    'adjust_loyalty_points',
    'profiles',
    p_user_id,
    jsonb_build_object('loyalty_points_balance', v_prev_balance),
    jsonb_build_object('loyalty_points_balance', v_new_balance),
    jsonb_build_object('delta', p_delta, 'reason', v_clean_reason)
  );

  RETURN v_new_balance;
END;
$$;

-- -----------------------------------------------------------------------------
-- 4. admin_moderate_review
--    Approve/reject/reset reviews and enforce is_verified_purchase from order_item_id.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_moderate_review(
  p_review_id UUID,
  p_status TEXT
)
RETURNS BOOLEAN
SECURITY DEFINER
SET search_path = public
LANGUAGE plpgsql AS $$
DECLARE
  v_clean_status TEXT := lower(btrim(COALESCE(p_status, '')));
  v_before JSONB;
  v_after JSONB;
BEGIN
  IF NOT (public.has_staff_role('support') OR public.has_staff_role('catalog_manager')) THEN
    RAISE EXCEPTION 'Forbidden: requires support, catalog_manager, or super_admin role'
      USING ERRCODE = '42501';
  END IF;

  IF v_clean_status NOT IN ('pending', 'approved', 'rejected') THEN
    RAISE EXCEPTION 'Invalid moderation status: %', p_status USING ERRCODE = '22023';
  END IF;

  SELECT to_jsonb(r)
  INTO v_before
  FROM public.reviews r
  WHERE r.id = p_review_id
  FOR UPDATE;

  IF v_before IS NULL THEN
    RAISE EXCEPTION 'Review not found' USING ERRCODE = 'P0002';
  END IF;

  UPDATE public.reviews
  SET moderation_status = v_clean_status,
      is_verified_purchase = (order_item_id IS NOT NULL)
  WHERE id = p_review_id
  RETURNING to_jsonb(reviews.*) INTO v_after;

  PERFORM public.log_admin_activity(
    'moderate_review',
    'reviews',
    p_review_id,
    v_before,
    v_after,
    jsonb_build_object(
      'product_id', v_after -> 'product_id',
      'moderation_status', v_clean_status,
      'is_verified_purchase', v_after -> 'is_verified_purchase'
    )
  );

  RETURN true;
END;
$$;

-- -----------------------------------------------------------------------------
-- 5. admin_upsert_setting
--    Super-admin only upsert for public/private store operational settings.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_upsert_setting(
  p_key TEXT,
  p_value JSONB,
  p_is_public BOOLEAN DEFAULT false
)
RETURNS UUID
SECURITY DEFINER
SET search_path = public
LANGUAGE plpgsql AS $$
DECLARE
  v_clean_key TEXT := btrim(COALESCE(p_key, ''));
  v_is_public BOOLEAN := COALESCE(p_is_public, false);
  v_before JSONB;
  v_after JSONB;
  v_setting_id UUID;
BEGIN
  IF NOT public.has_staff_role('super_admin') THEN
    RAISE EXCEPTION 'Forbidden: requires super_admin role'
      USING ERRCODE = '42501';
  END IF;

  IF v_clean_key = '' THEN
    RAISE EXCEPTION 'Setting key is required' USING ERRCODE = '22023';
  END IF;

  SELECT to_jsonb(s)
  INTO v_before
  FROM public.settings s
  WHERE s.key = v_clean_key
  FOR UPDATE;

  INSERT INTO public.settings (key, value, is_public, updated_at)
  VALUES (v_clean_key, COALESCE(p_value, '{}'::jsonb), v_is_public, now())
  ON CONFLICT (key) DO UPDATE
    SET value = EXCLUDED.value,
        is_public = EXCLUDED.is_public,
        updated_at = now()
  RETURNING id, to_jsonb(settings.*) INTO v_setting_id, v_after;

  PERFORM public.log_admin_activity(
    CASE WHEN v_before IS NULL THEN 'create_setting' ELSE 'update_setting' END,
    'settings',
    v_setting_id,
    v_before,
    v_after,
    jsonb_build_object('key', v_clean_key, 'is_public', v_is_public)
  );

  RETURN v_setting_id;
END;
$$;

-- -----------------------------------------------------------------------------
-- 6. Explicit Function Execute Grants
-- -----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.admin_toggle_variant_availability(UUID, BOOLEAN) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_toggle_variant_availability(UUID, BOOLEAN) TO authenticated;

REVOKE ALL ON FUNCTION public.admin_adjust_loyalty_points(UUID, INTEGER, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_adjust_loyalty_points(UUID, INTEGER, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.admin_moderate_review(UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_moderate_review(UUID, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.admin_upsert_setting(TEXT, JSONB, BOOLEAN) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_upsert_setting(TEXT, JSONB, BOOLEAN) TO authenticated;
