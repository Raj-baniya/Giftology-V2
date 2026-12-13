-- =============================================================================
-- Giftology 2.0 — 0008: Transactional Cart Merge, Coupon Validation,
--                       Atomic Order Creation & Reservation, Payment Settlement,
--                       and Expired Reservation Cleanup Cron
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Schema Alignment for Custom Hampers, Cart Attribution & Order Add-ons
-- -----------------------------------------------------------------------------
ALTER TABLE public.cart_items
  ALTER COLUMN product_id DROP NOT NULL;

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS cart_id UUID REFERENCES public.carts(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS order_addons_snapshot JSONB NOT NULL DEFAULT '[]'::jsonb;

CREATE INDEX IF NOT EXISTS idx_orders_cart_id
  ON public.orders(cart_id)
  WHERE cart_id IS NOT NULL;

-- -----------------------------------------------------------------------------
-- 2. Helper: Resolve Effective Hamper Bundle Discount Rate (Matches UI Spec)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._compute_hamper_discount_rate(
  p_item_count INTEGER,
  p_template_discount_pct NUMERIC
)
RETURNS NUMERIC
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public
AS $$
DECLARE
  v_base_rate NUMERIC := 0.05;
  v_template_rate NUMERIC := 0;
BEGIN
  IF p_item_count IS NULL OR p_item_count < 3 THEN
    RETURN 0;
  END IF;

  IF p_item_count >= 5 THEN
    v_base_rate := 0.15;
  ELSIF p_item_count = 4 THEN
    v_base_rate := 0.10;
  END IF;

  IF p_template_discount_pct IS NOT NULL AND p_template_discount_pct > 0 THEN
    v_template_rate := CASE
      WHEN p_template_discount_pct > 1 THEN p_template_discount_pct / 100.0
      ELSE p_template_discount_pct
    END;
    v_template_rate := LEAST(1.0, GREATEST(0.0, v_template_rate));
  END IF;

  IF v_template_rate <= 0.15 THEN
    RETURN v_base_rate;
  END IF;

  IF p_item_count >= 5 THEN
    RETURN LEAST(1.0, ROUND(v_template_rate, 3));
  ELSIF p_item_count = 4 THEN
    RETURN LEAST(1.0, GREATEST(v_base_rate, ROUND(v_template_rate * (2.0 / 3.0), 3)));
  ELSE
    RETURN LEAST(1.0, GREATEST(v_base_rate, ROUND(v_template_rate * (1.0 / 3.0), 3)));
  END IF;
END;
$$;

-- -----------------------------------------------------------------------------
-- 3. RPC: merge_guest_cart(p_guest_token TEXT) RETURNS UUID
--    Atomically merges an anonymous guest cart + personalizations into the
--    authenticated user's active cart and deletes the orphaned guest cart.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.merge_guest_cart(
  p_guest_token TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_guest_token TEXT := NULLIF(BTRIM(COALESCE(p_guest_token, '')), '');
  v_user_cart_id UUID;
  v_guest_cart_id UUID;
  v_guest_coupon TEXT;
  v_item RECORD;
  v_matching_item_id UUID;
  v_has_personalization BOOLEAN;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required to merge guest cart' USING ERRCODE = '42501';
  END IF;

  SELECT id
  INTO v_user_cart_id
  FROM public.carts
  WHERE user_id = v_user_id
    AND status = 'active'
  ORDER BY updated_at DESC
  LIMIT 1
  FOR UPDATE;

  IF v_guest_token IS NOT NULL THEN
    SELECT id, coupon_code
    INTO v_guest_cart_id, v_guest_coupon
    FROM public.carts
    WHERE guest_token = v_guest_token
      AND user_id IS NULL
      AND status = 'active'
    ORDER BY updated_at DESC
    LIMIT 1
    FOR UPDATE;
  END IF;

  -- Nothing to merge: ensure user has an active cart and return it
  IF v_guest_cart_id IS NULL THEN
    IF v_user_cart_id IS NULL THEN
      INSERT INTO public.carts (user_id, status)
      VALUES (v_user_id, 'active')
      RETURNING id INTO v_user_cart_id;
    END IF;
    RETURN v_user_cart_id;
  END IF;

  -- Create user active cart if missing so orphaned guest cart can always be deleted
  IF v_user_cart_id IS NULL THEN
    INSERT INTO public.carts (user_id, status, coupon_code)
    VALUES (v_user_id, 'active', v_guest_coupon)
    RETURNING id INTO v_user_cart_id;
  ELSIF v_guest_coupon IS NOT NULL THEN
    UPDATE public.carts
    SET coupon_code = COALESCE(coupon_code, v_guest_coupon),
        updated_at = now()
    WHERE id = v_user_cart_id;
  END IF;

  FOR v_item IN
    SELECT *
    FROM public.cart_items
    WHERE cart_id = v_guest_cart_id
    ORDER BY created_at ASC
  LOOP
    SELECT EXISTS (
      SELECT 1
      FROM public.gift_personalizations gp
      WHERE gp.cart_item_id = v_item.id
    ) INTO v_has_personalization;

    v_matching_item_id := NULL;

    -- Aggregate identical unpersonalized standard items
    IF v_item.hamper_config IS NULL AND NOT v_has_personalization THEN
      SELECT ci.id
      INTO v_matching_item_id
      FROM public.cart_items ci
      WHERE ci.cart_id = v_user_cart_id
        AND ci.product_id IS NOT DISTINCT FROM v_item.product_id
        AND ci.variant_id IS NOT DISTINCT FROM v_item.variant_id
        AND ci.hamper_config IS NULL
        AND NOT EXISTS (
          SELECT 1
          FROM public.gift_personalizations gp2
          WHERE gp2.cart_item_id = ci.id
        )
      ORDER BY ci.created_at ASC
      LIMIT 1
      FOR UPDATE;
    END IF;

    IF v_matching_item_id IS NOT NULL THEN
      UPDATE public.cart_items
      SET quantity = quantity + v_item.quantity,
          updated_at = now()
      WHERE id = v_matching_item_id;

      DELETE FROM public.cart_items
      WHERE id = v_item.id;
    ELSE
      -- Moving cart_item preserves its ID and keeps linked gift_personalizations intact
      UPDATE public.cart_items
      SET cart_id = v_user_cart_id,
          updated_at = now()
      WHERE id = v_item.id;
    END IF;
  END LOOP;

  DELETE FROM public.carts
  WHERE id = v_guest_cart_id;

  UPDATE public.carts
  SET updated_at = now()
  WHERE id = v_user_cart_id;

  RETURN v_user_cart_id;
END;
$$;

REVOKE ALL ON FUNCTION public.merge_guest_cart(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.merge_guest_cart(TEXT) TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 4. RPC: validate_coupon(p_code TEXT, p_subtotal NUMERIC, p_user_id UUID)
--    Server-side coupon validation & discount calculation.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.validate_coupon(
  p_code TEXT,
  p_subtotal NUMERIC,
  p_user_id UUID DEFAULT NULL
)
RETURNS TABLE (
  valid BOOLEAN,
  coupon_id UUID,
  discount_amount NUMERIC,
  message TEXT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_code TEXT := UPPER(BTRIM(COALESCE(p_code, '')));
  v_subtotal NUMERIC := GREATEST(COALESCE(p_subtotal, 0), 0);
  v_jwt_role TEXT := COALESCE(auth.role(), current_setting('request.jwt.claim.role', true), '');
  v_effective_user_id UUID;
  v_coupon public.coupons%ROWTYPE;
  v_user_redemptions INTEGER := 0;
  v_discount NUMERIC := 0.00;
  v_msg TEXT;
BEGIN
  IF v_code = '' THEN
    RETURN QUERY SELECT false, NULL::UUID, 0.00::NUMERIC, 'Please enter a coupon code.'::TEXT;
    RETURN;
  END IF;

  -- Prevent authenticated users from probing another user's per-user redemption count
  IF v_jwt_role = 'service_role' OR current_user IN ('postgres', 'supabase_admin') THEN
    v_effective_user_id := COALESCE(p_user_id, auth.uid());
  ELSE
    v_effective_user_id := auth.uid();
  END IF;

  SELECT *
  INTO v_coupon
  FROM public.coupons
  WHERE UPPER(code) = v_code
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN QUERY SELECT false, NULL::UUID, 0.00::NUMERIC, 'Coupon code not recognized.'::TEXT;
    RETURN;
  END IF;

  IF NOT v_coupon.is_active THEN
    RETURN QUERY SELECT false, NULL::UUID, 0.00::NUMERIC, 'This coupon is currently inactive.'::TEXT;
    RETURN;
  END IF;

  IF v_coupon.starts_at IS NOT NULL AND now() < v_coupon.starts_at THEN
    RETURN QUERY SELECT false, NULL::UUID, 0.00::NUMERIC, 'This coupon is not active yet.'::TEXT;
    RETURN;
  END IF;

  IF v_coupon.expires_at IS NOT NULL AND now() > v_coupon.expires_at THEN
    RETURN QUERY SELECT false, NULL::UUID, 0.00::NUMERIC, 'This coupon has expired.'::TEXT;
    RETURN;
  END IF;

  IF v_coupon.usage_limit IS NOT NULL AND v_coupon.usage_count >= v_coupon.usage_limit THEN
    RETURN QUERY SELECT false, NULL::UUID, 0.00::NUMERIC, 'This coupon has reached its maximum usage limit.'::TEXT;
    RETURN;
  END IF;

  IF v_effective_user_id IS NOT NULL AND v_coupon.per_user_limit IS NOT NULL THEN
    SELECT COUNT(*)::INTEGER
    INTO v_user_redemptions
    FROM public.coupon_redemptions cr
    WHERE cr.coupon_id = v_coupon.id
      AND cr.user_id = v_effective_user_id;

    IF v_user_redemptions >= v_coupon.per_user_limit THEN
      RETURN QUERY SELECT false, NULL::UUID, 0.00::NUMERIC, 'You have already redeemed this coupon the maximum number of times.'::TEXT;
      RETURN;
    END IF;
  END IF;

  IF v_subtotal < v_coupon.min_order_amount THEN
    RETURN QUERY SELECT
      false,
      NULL::UUID,
      0.00::NUMERIC,
      format('Add ₹%s more to unlock this coupon (minimum ₹%s).',
        ROUND(v_coupon.min_order_amount - v_subtotal, 0),
        ROUND(v_coupon.min_order_amount, 0)
      );
    RETURN;
  END IF;

  IF v_coupon.discount_type = 'percentage' THEN
    v_discount := ROUND((v_subtotal * v_coupon.discount_value) / 100.0, 2);
    IF v_coupon.max_discount_amount IS NOT NULL THEN
      v_discount := LEAST(v_discount, v_coupon.max_discount_amount);
    END IF;
    v_discount := LEAST(v_discount, v_subtotal);
    v_msg := format('Coupon %s applied — ₹%s saved.', v_coupon.code, ROUND(v_discount, 2));
  ELSIF v_coupon.discount_type = 'flat' THEN
    v_discount := LEAST(v_coupon.discount_value, v_subtotal);
    v_msg := format('Coupon %s applied — ₹%s off.', v_coupon.code, ROUND(v_discount, 2));
  ELSIF v_coupon.discount_type = 'free_shipping' THEN
    v_discount := 0.00;
    v_msg := format('Coupon %s applied — Free express shipping unlocked.', v_coupon.code);
  ELSE
    RETURN QUERY SELECT false, NULL::UUID, 0.00::NUMERIC, 'Unsupported coupon type.'::TEXT;
    RETURN;
  END IF;

  RETURN QUERY SELECT true, v_coupon.id, v_discount, v_msg;
END;
$$;

REVOKE ALL ON FUNCTION public.validate_coupon(TEXT, NUMERIC, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.validate_coupon(TEXT, NUMERIC, UUID) TO anon, authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 5. RPC: create_order_with_reservation(p_payload JSONB)
--    Strictly server-authoritative transactional order builder.
--    Ignores all client prices/totals. Enforces Always-Available Stock Policy.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_order_with_reservation(
  p_payload JSONB
)
RETURNS TABLE (
  order_id UUID,
  order_number TEXT,
  total_amount NUMERIC
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := NULLIF(p_payload ->> 'user_id', '')::UUID;
  v_guest_token TEXT := NULLIF(BTRIM(COALESCE(p_payload ->> 'guest_token', '')), '');
  v_cart_id UUID := NULLIF(p_payload ->> 'cart_id', '')::UUID;
  v_guest_email TEXT := NULLIF(BTRIM(COALESCE(p_payload ->> 'guest_email', '')), '');
  v_guest_phone TEXT := NULLIF(BTRIM(COALESCE(p_payload ->> 'guest_phone', '')), '');
  v_delivery_mode TEXT := COALESCE(NULLIF(BTRIM(p_payload ->> 'delivery_mode'), ''), 'self');
  v_is_gift BOOLEAN := COALESCE((p_payload ->> 'is_gift')::BOOLEAN, false);
  v_send_to_recipient BOOLEAN;
  v_hide_price_on_invoice BOOLEAN;
  v_is_addressless_gift BOOLEAN;
  v_scheduled_delivery_date DATE := NULLIF(p_payload ->> 'scheduled_delivery_date', '')::DATE;
  v_delivery_slot TEXT := NULLIF(BTRIM(COALESCE(p_payload ->> 'delivery_slot', '')), '');
  v_coupon_code TEXT := NULLIF(BTRIM(COALESCE(p_payload ->> 'coupon_code', '')), '');
  v_requested_loyalty INTEGER := GREATEST(COALESCE((p_payload ->> 'loyalty_points_to_redeem')::INTEGER, 0), 0);
  v_shipping_address JSONB := p_payload -> 'shipping_address';
  v_recipient_contact JSONB := p_payload -> 'recipient_contact';
  v_notes TEXT := NULLIF(BTRIM(COALESCE(p_payload ->> 'notes', '')), '');

  v_items_json JSONB := p_payload -> 'items';
  v_order_addon_ids UUID[] := ARRAY[]::UUID[];
  v_order_addons_snapshot JSONB := '[]'::JSONB;
  v_order_addons_total NUMERIC := 0.00;

  v_free_shipping_threshold NUMERIC := 999.00;
  v_standard_shipping_fee NUMERIC := 99.00;
  v_loyalty_point_value NUMERIC := 1.00;
  v_gst_rate NUMERIC := 0.18;

  v_subtotal NUMERIC := 0.00;
  v_coupon_id UUID := NULL;
  v_coupon_discount NUMERIC := 0.00;
  v_is_free_shipping_coupon BOOLEAN := false;
  v_loyalty_points_used INTEGER := 0;
  v_loyalty_discount NUMERIC := 0.00;
  v_profile_points INTEGER := 0;
  v_discount_amount NUMERIC := 0.00;
  v_shipping_amount NUMERIC := 0.00;
  v_tax_amount NUMERIC := 0.00;
  v_total_amount NUMERIC := 0.00;

  v_order_id UUID;
  v_order_number TEXT;
  v_attempt INTEGER := 0;
  v_date_prefix TEXT;

  -- Item loop vars
  v_item JSONB;
  v_item_type TEXT;
  v_qty INTEGER;
  v_variant_id UUID;
  v_variant RECORD;
  v_pers JSONB;
  v_addon_ids UUID[];
  v_addon_id UUID;
  v_addon RECORD;
  v_item_addons_total NUMERIC;
  v_unit_price NUMERIC;
  v_line_total NUMERIC;
  v_line_tax NUMERIC;
  v_order_item_id UUID;
  v_addon_match_count INTEGER := 0;

  -- Hamper loop vars
  v_hamper_cfg JSONB;
  v_template_id UUID;
  v_template RECORD;
  v_slot_items JSONB;
  v_slot_count INTEGER;
  v_slot JSONB;
  v_slot_variant_id UUID;
  v_slot_variant RECORD;
  v_slots_subtotal NUMERIC;
  v_hamper_discount_rate NUMERIC;
  v_hamper_discount NUMERIC;
  v_finishing JSONB;
  v_card_id UUID;
  v_card_type TEXT;
  v_qr_enabled BOOLEAN;
  v_qr_addon_id UUID;
  v_qr_addon_price NUMERIC := 0.00;
  v_finishing_addons_total NUMERIC;
  v_rebuilt_slots JSONB;
  v_rebuilt_hamper_cfg JSONB;

  -- Reservation accumulation map: { "<variant_id>": qty }
  v_reservations_needed JSONB := '{}'::JSONB;
  v_res_variant_id UUID;
  v_res_qty INTEGER;
  v_locked_variant RECORD;

  -- Temp staging for order_items & personalizations
  v_staged_items JSONB := '[]'::JSONB;
  v_staged JSONB;
  v_coupon_res RECORD;
BEGIN
  IF p_payload IS NULL THEN
    RAISE EXCEPTION 'Order payload is required' USING ERRCODE = '22023';
  END IF;

  IF v_user_id IS NULL AND v_guest_token IS NULL THEN
    RAISE EXCEPTION 'Either authenticated user_id or guest_token is required' USING ERRCODE = '22023';
  END IF;

  IF v_delivery_mode NOT IN ('direct', 'self', 'addressless') THEN
    RAISE EXCEPTION 'Invalid delivery_mode: %', v_delivery_mode USING ERRCODE = '22023';
  END IF;

  v_is_addressless_gift := (v_delivery_mode = 'addressless')
    OR COALESCE((p_payload ->> 'is_addressless_gift')::BOOLEAN, false);
  v_send_to_recipient := (v_delivery_mode IN ('direct', 'addressless'))
    OR COALESCE((p_payload ->> 'send_to_recipient')::BOOLEAN, false);
  v_hide_price_on_invoice := CASE
    WHEN v_delivery_mode IN ('direct', 'addressless') THEN true
    ELSE COALESCE((p_payload ->> 'hide_price_on_invoice')::BOOLEAN, v_is_gift)
  END;

  IF v_is_addressless_gift THEN
    v_is_gift := true;
    v_shipping_address := NULL;
  END IF;

  -- Load items from cart if items array was not supplied explicitly
  IF v_items_json IS NULL OR jsonb_typeof(v_items_json) <> 'array' OR jsonb_array_length(v_items_json) = 0 THEN
    IF v_cart_id IS NULL THEN
      SELECT c.id INTO v_cart_id
      FROM public.carts c
      WHERE c.status = 'active'
        AND (
          (v_user_id IS NOT NULL AND c.user_id = v_user_id)
          OR (v_user_id IS NULL AND c.guest_token = v_guest_token)
        )
      ORDER BY c.updated_at DESC
      LIMIT 1;
    END IF;

    IF v_cart_id IS NOT NULL THEN
      SELECT COALESCE(
        jsonb_agg(
          jsonb_build_object(
            'item_type', CASE WHEN ci.hamper_config IS NOT NULL THEN 'custom_hamper' ELSE 'standard' END,
            'product_id', ci.product_id,
            'variant_id', ci.variant_id,
            'quantity', ci.quantity,
            'hamper_config', ci.hamper_config,
            'personalization', (
              SELECT jsonb_build_object(
                'recipient_name', gp.recipient_name,
                'sender_name', gp.sender_name,
                'gift_message', gp.gift_message,
                'photo_storage_path', gp.photo_storage_path,
                'addon_ids', to_jsonb(gp.addon_ids),
                'custom_fields', gp.custom_fields
              )
              FROM public.gift_personalizations gp
              WHERE gp.cart_item_id = ci.id
              ORDER BY gp.created_at DESC
              LIMIT 1
            )
          )
        ),
        '[]'::JSONB
      )
      INTO v_items_json
      FROM public.cart_items ci
      WHERE ci.cart_id = v_cart_id;
    END IF;
  END IF;

  IF v_items_json IS NULL OR jsonb_typeof(v_items_json) <> 'array' OR jsonb_array_length(v_items_json) = 0 THEN
    RAISE EXCEPTION 'Cannot create an order with an empty bag' USING ERRCODE = 'P0001';
  END IF;

  -- Read authoritative settings with safe defaults
  SELECT COALESCE(NULLIF(value #>> '{}', '')::NUMERIC, 999.00)
  INTO v_free_shipping_threshold
  FROM public.settings
  WHERE key = 'free_shipping_threshold_inr';
  v_free_shipping_threshold := COALESCE(v_free_shipping_threshold, 999.00);

  SELECT COALESCE(NULLIF(value #>> '{}', '')::NUMERIC, 99.00)
  INTO v_standard_shipping_fee
  FROM public.settings
  WHERE key = 'standard_shipping_fee_inr';
  v_standard_shipping_fee := COALESCE(v_standard_shipping_fee, 99.00);

  SELECT COALESCE(NULLIF(value #>> '{}', '')::NUMERIC, 1.00)
  INTO v_loyalty_point_value
  FROM public.settings
  WHERE key = 'loyalty_point_value_inr';
  v_loyalty_point_value := GREATEST(COALESCE(v_loyalty_point_value, 1.00), 0.01);

  -- Parse & validate order-level add-ons (if any)
  IF jsonb_typeof(p_payload -> 'order_addon_ids') = 'array' THEN
    SELECT COALESCE(ARRAY_AGG(DISTINCT x::UUID), ARRAY[]::UUID[])
    INTO v_order_addon_ids
    FROM jsonb_array_elements_text(p_payload -> 'order_addon_ids') AS x
    WHERE NULLIF(BTRIM(x), '') IS NOT NULL;

    IF COALESCE(array_length(v_order_addon_ids, 1), 0) > 0 THEN
      FOR v_addon IN
        SELECT id, type, title, price, is_active
        FROM public.gift_addons
        WHERE id = ANY(v_order_addon_ids)
      LOOP
        IF NOT v_addon.is_active THEN
          RAISE EXCEPTION 'Selected gift add-on (%) is no longer available', v_addon.title USING ERRCODE = 'P0001';
        END IF;
        v_order_addons_total := v_order_addons_total + v_addon.price;
        v_order_addons_snapshot := v_order_addons_snapshot || jsonb_build_array(
          jsonb_build_object(
            'id', v_addon.id,
            'type', v_addon.type,
            'title', v_addon.title,
            'price', v_addon.price
          )
        );
      END LOOP;

      IF jsonb_array_length(v_order_addons_snapshot) <> array_length(v_order_addon_ids, 1) THEN
        RAISE EXCEPTION 'One or more selected order gift add-ons were not found' USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END IF;

  v_subtotal := ROUND(v_order_addons_total, 2);

  -- Evaluate every line item from authoritative DB records
  FOR v_item IN SELECT * FROM jsonb_array_elements(v_items_json)
  LOOP
    v_item_type := COALESCE(
      NULLIF(BTRIM(v_item ->> 'item_type'), ''),
      CASE WHEN jsonb_typeof(v_item -> 'hamper_config') = 'object' THEN 'custom_hamper' ELSE 'standard' END
    );
    v_qty := COALESCE((v_item ->> 'quantity')::INTEGER, 1);

    IF v_qty <= 0 OR v_qty > 100 THEN
      RAISE EXCEPTION 'Invalid item quantity: %', v_qty USING ERRCODE = '22023';
    END IF;

    v_pers := v_item -> 'personalization';
    v_addon_ids := ARRAY[]::UUID[];
    v_item_addons_total := 0.00;

    IF jsonb_typeof(v_pers) = 'object' AND jsonb_typeof(v_pers -> 'addon_ids') = 'array' THEN
      SELECT COALESCE(ARRAY_AGG(DISTINCT x::UUID), ARRAY[]::UUID[])
      INTO v_addon_ids
      FROM jsonb_array_elements_text(v_pers -> 'addon_ids') AS x
      WHERE NULLIF(BTRIM(x), '') IS NOT NULL;
    END IF;

    IF v_item_type = 'custom_hamper' THEN
      v_hamper_cfg := CASE
        WHEN jsonb_typeof(v_item -> 'hamper_config') = 'object' THEN v_item -> 'hamper_config'
        ELSE v_item
      END;
      IF jsonb_typeof(v_hamper_cfg) <> 'object' THEN
        RAISE EXCEPTION 'Custom hamper item missing hamper_config' USING ERRCODE = '22023';
      END IF;

      v_template_id := NULLIF(v_hamper_cfg ->> 'hamper_template_id', '')::UUID;
      IF v_template_id IS NULL THEN
        RAISE EXCEPTION 'Custom hamper missing hamper_template_id' USING ERRCODE = '22023';
      END IF;

      SELECT *
      INTO v_template
      FROM public.hamper_templates
      WHERE id = v_template_id;

      IF NOT FOUND OR NOT v_template.is_active THEN
        RAISE EXCEPTION 'Selected hamper box template is unavailable' USING ERRCODE = 'P0001';
      END IF;

      v_slot_items := v_hamper_cfg -> 'slot_items';
      IF jsonb_typeof(v_slot_items) <> 'array' THEN
        RAISE EXCEPTION 'Custom hamper slot_items must be an array' USING ERRCODE = '22023';
      END IF;

      v_slot_count := jsonb_array_length(v_slot_items);
      IF v_slot_count < v_template.min_items OR v_slot_count > v_template.max_items THEN
        RAISE EXCEPTION 'Custom hamper requires between % and % items (received %)',
          v_template.min_items, v_template.max_items, v_slot_count USING ERRCODE = 'P0001';
      END IF;

      v_slots_subtotal := 0.00;
      v_rebuilt_slots := '[]'::JSONB;

      FOR v_slot IN SELECT * FROM jsonb_array_elements(v_slot_items)
      LOOP
        v_slot_variant_id := NULLIF(v_slot ->> 'variant_id', '')::UUID;
        IF v_slot_variant_id IS NULL THEN
          RAISE EXCEPTION 'Hamper slot item missing variant_id' USING ERRCODE = '22023';
        END IF;

        SELECT
          pv.id AS variant_id,
          pv.product_id,
          pv.label AS variant_label,
          pv.sku,
          pv.price,
          pv.is_available,
          pv.track_inventory,
          p.title AS product_title,
          p.status AS product_status,
          p.is_hamper_eligible
        INTO v_slot_variant
        FROM public.product_variants pv
        JOIN public.products p ON p.id = pv.product_id
        WHERE pv.id = v_slot_variant_id;

        IF NOT FOUND THEN
          RAISE EXCEPTION 'Hamper item variant % not found', v_slot_variant_id USING ERRCODE = 'P0001';
        END IF;

        IF v_slot_variant.product_status <> 'active' OR NOT v_slot_variant.is_available THEN
          RAISE EXCEPTION 'Hamper item "%" is currently unavailable', v_slot_variant.product_title USING ERRCODE = 'P0001';
        END IF;

        IF NOT v_slot_variant.is_hamper_eligible THEN
          RAISE EXCEPTION 'Product "%" is not hamper-eligible', v_slot_variant.product_title USING ERRCODE = 'P0001';
        END IF;

        v_slots_subtotal := v_slots_subtotal + v_slot_variant.price;
        v_rebuilt_slots := v_rebuilt_slots || jsonb_build_array(
          jsonb_build_object(
            'product_id', v_slot_variant.product_id,
            'variant_id', v_slot_variant.variant_id,
            'title', v_slot_variant.product_title,
            'variant_label', v_slot_variant.variant_label,
            'sku', v_slot_variant.sku,
            'price', v_slot_variant.price
          )
        );

        -- Accumulate reservation only when track_inventory = true
        IF v_slot_variant.track_inventory THEN
          v_reservations_needed := jsonb_set(
            v_reservations_needed,
            ARRAY[v_slot_variant.variant_id::TEXT],
            to_jsonb(COALESCE((v_reservations_needed ->> v_slot_variant.variant_id::TEXT)::INTEGER, 0) + v_qty),
            true
          );
        END IF;
      END LOOP;

      v_hamper_discount_rate := public._compute_hamper_discount_rate(v_slot_count, v_template.bundle_discount_pct);
      v_hamper_discount := ROUND(v_slots_subtotal * v_hamper_discount_rate, 2);

      -- Finishing touches & add-ons for hamper
      v_finishing := COALESCE(v_hamper_cfg -> 'finishing_touches', '{}'::JSONB);
      v_card_id := NULLIF(BTRIM(COALESCE(v_finishing ->> 'card_id', '')), '')::UUID;
      v_card_type := NULL;
      v_qr_enabled := COALESCE((v_finishing ->> 'qr_video_enabled')::BOOLEAN, false);
      v_qr_addon_id := NULL;
      v_qr_addon_price := 0.00;
      v_finishing_addons_total := 0.00;

      IF v_card_id IS NOT NULL THEN
        SELECT id, type, title, price, is_active
        INTO v_addon
        FROM public.gift_addons
        WHERE id = v_card_id;

        IF NOT FOUND OR NOT v_addon.is_active THEN
          RAISE EXCEPTION 'Selected hamper greeting card is unavailable' USING ERRCODE = 'P0001';
        END IF;

        v_card_type := v_addon.type;
        v_finishing_addons_total := v_finishing_addons_total + v_addon.price;
        IF v_card_type = 'qr_video_card' THEN
          v_qr_enabled := true;
        END IF;
      END IF;

      -- Add QR video card surcharge if enabled and not already billed via card_id
      IF v_qr_enabled AND COALESCE(v_card_type, '') <> 'qr_video_card' THEN
        SELECT id, price
        INTO v_qr_addon_id, v_qr_addon_price
        FROM public.gift_addons
        WHERE type = 'qr_video_card' AND is_active = true
        ORDER BY price ASC
        LIMIT 1;

        IF v_qr_addon_id IS NOT NULL THEN
          v_finishing_addons_total := v_finishing_addons_total + v_qr_addon_price;
          IF NOT (v_qr_addon_id = ANY(v_addon_ids)) THEN
            v_addon_ids := array_append(v_addon_ids, v_qr_addon_id);
          END IF;
        END IF;
      END IF;

      -- Also price any extra personalization add-ons not already counted
      IF COALESCE(array_length(v_addon_ids, 1), 0) > 0 THEN
        FOR v_addon IN
          SELECT id, price, is_active
          FROM public.gift_addons
          WHERE id = ANY(v_addon_ids)
        LOOP
          IF NOT v_addon.is_active THEN
            RAISE EXCEPTION 'Selected gift add-on is unavailable' USING ERRCODE = 'P0001';
          END IF;
          IF v_addon.id IS DISTINCT FROM v_card_id AND v_addon.id IS DISTINCT FROM v_qr_addon_id THEN
            v_item_addons_total := v_item_addons_total + v_addon.price;
          END IF;
        END LOOP;
      END IF;

      v_unit_price := GREATEST(
        0.00,
        ROUND(v_template.base_price + v_slots_subtotal - v_hamper_discount + v_finishing_addons_total + v_item_addons_total, 2)
      );
      v_line_total := ROUND(v_unit_price * v_qty, 2);
      v_line_tax := ROUND((v_line_total * v_gst_rate) / (1.0 + v_gst_rate), 2);
      v_subtotal := v_subtotal + v_line_total;

      v_rebuilt_hamper_cfg := jsonb_build_object(
        'item_type', 'custom_hamper',
        'hamper_template_id', v_template.id,
        'box_name', v_template.title,
        'base_price', v_template.base_price,
        'slot_items', v_rebuilt_slots,
        'bundle_discount_rate', v_hamper_discount_rate,
        'bundle_discount_applied', v_hamper_discount,
        'finishing_touches', jsonb_build_object(
          'ribbon_color', COALESCE(v_finishing ->> 'ribbon_color', 'Eucalyptus Green'),
          'card_id', v_card_id,
          'personal_note', LEFT(COALESCE(v_finishing ->> 'personal_note', ''), 500),
          'qr_video_enabled', v_qr_enabled,
          'addons_total', ROUND(v_finishing_addons_total, 2)
        ),
        'final_calculated_price', v_unit_price
      );

      v_staged_items := v_staged_items || jsonb_build_array(
        jsonb_build_object(
          'product_id', NULL,
          'variant_id', NULL,
          'quantity', v_qty,
          'product_title_snapshot', v_template.title || ' — Custom Hamper',
          'variant_snapshot', jsonb_build_object(
            'item_type', 'custom_hamper',
            'template_slug', v_template.slug,
            'slot_count', v_slot_count
          ),
          'unit_price_snapshot', v_unit_price,
          'tax_amount', v_line_tax,
          'personalization_snapshot', CASE WHEN jsonb_typeof(v_pers) = 'object' THEN v_pers ELSE NULL END,
          'hamper_config', v_rebuilt_hamper_cfg,
          'addon_ids', to_jsonb(v_addon_ids)
        )
      );
    ELSE
      -- Standard item
      v_variant_id := NULLIF(v_item ->> 'variant_id', '')::UUID;
      IF v_variant_id IS NULL THEN
        RAISE EXCEPTION 'Standard order item missing variant_id' USING ERRCODE = '22023';
      END IF;

      SELECT
        pv.id AS variant_id,
        pv.product_id,
        pv.label AS variant_label,
        pv.sku,
        pv.price,
        pv.is_available,
        pv.track_inventory,
        pv.attributes,
        p.title AS product_title,
        p.status AS product_status
      INTO v_variant
      FROM public.product_variants pv
      JOIN public.products p ON p.id = pv.product_id
      WHERE pv.id = v_variant_id;

      IF NOT FOUND THEN
        RAISE EXCEPTION 'Product variant % not found', v_variant_id USING ERRCODE = 'P0001';
      END IF;

      -- Always-Available Stock Policy: reject ONLY on inactive product or unavailable variant
      IF v_variant.product_status <> 'active' OR NOT v_variant.is_available THEN
        RAISE EXCEPTION 'Item "%" (%) is currently unavailable', v_variant.product_title, v_variant.variant_label USING ERRCODE = 'P0001';
      END IF;

      -- Auto-attach QR video card add-on if qr_video_enabled is set on personalization
      IF jsonb_typeof(v_pers) = 'object'
         AND COALESCE((v_pers ->> 'qr_video_enabled')::BOOLEAN, (v_pers -> 'custom_fields' ->> 'qr_video_enabled')::BOOLEAN, false)
      THEN
        SELECT id
        INTO v_qr_addon_id
        FROM public.gift_addons
        WHERE type = 'qr_video_card' AND is_active = true
        ORDER BY price ASC
        LIMIT 1;

        IF v_qr_addon_id IS NOT NULL AND NOT (v_qr_addon_id = ANY(v_addon_ids)) THEN
          v_addon_ids := array_append(v_addon_ids, v_qr_addon_id);
        END IF;
        v_pers := jsonb_set(
          v_pers,
          '{custom_fields}',
          COALESCE(v_pers -> 'custom_fields', '{}'::JSONB) || jsonb_build_object('qr_video_enabled', true),
          true
        );
      END IF;

      -- Price item-level gift add-ons strictly from DB
      IF COALESCE(array_length(v_addon_ids, 1), 0) > 0 THEN
        SELECT COALESCE(SUM(price), 0.00), COUNT(*)::INTEGER
        INTO v_item_addons_total, v_addon_match_count
        FROM public.gift_addons
        WHERE id = ANY(v_addon_ids)
          AND is_active = true;

        IF v_addon_match_count <> array_length(v_addon_ids, 1) THEN
          RAISE EXCEPTION 'One or more selected gift add-ons are unavailable' USING ERRCODE = 'P0001';
        END IF;
      END IF;

      v_unit_price := ROUND(v_variant.price + v_item_addons_total, 2);
      v_line_total := ROUND(v_unit_price * v_qty, 2);
      v_line_tax := ROUND((v_line_total * v_gst_rate) / (1.0 + v_gst_rate), 2);
      v_subtotal := v_subtotal + v_line_total;

      IF v_variant.track_inventory THEN
        v_reservations_needed := jsonb_set(
          v_reservations_needed,
          ARRAY[v_variant.variant_id::TEXT],
          to_jsonb(COALESCE((v_reservations_needed ->> v_variant.variant_id::TEXT)::INTEGER, 0) + v_qty),
          true
        );
      END IF;

      v_staged_items := v_staged_items || jsonb_build_array(
        jsonb_build_object(
          'product_id', v_variant.product_id,
          'variant_id', v_variant.variant_id,
          'quantity', v_qty,
          'product_title_snapshot', v_variant.product_title,
          'variant_snapshot', jsonb_build_object(
            'label', v_variant.variant_label,
            'sku', v_variant.sku,
            'base_price', v_variant.price,
            'addons_total', v_item_addons_total,
            'attributes', v_variant.attributes
          ),
          'unit_price_snapshot', v_unit_price,
          'tax_amount', v_line_tax,
          'personalization_snapshot', CASE WHEN jsonb_typeof(v_pers) = 'object' THEN v_pers ELSE NULL END,
          'hamper_config', NULL,
          'addon_ids', to_jsonb(v_addon_ids)
        )
      );
    END IF;
  END LOOP;

  -- Lock & reserve stock ONLY for variants with track_inventory = true (sorted deterministically to prevent deadlocks)
  FOR v_res_variant_id, v_res_qty IN
    SELECT key::UUID, value::INTEGER
    FROM jsonb_each_text(v_reservations_needed)
    ORDER BY key ASC
  LOOP
    SELECT id, label, stock_quantity, reserved_quantity, is_available, track_inventory
    INTO v_locked_variant
    FROM public.product_variants
    WHERE id = v_res_variant_id
    FOR UPDATE;

    IF NOT FOUND OR NOT v_locked_variant.is_available THEN
      RAISE EXCEPTION 'Limited-edition item is no longer available' USING ERRCODE = 'P0001';
    END IF;

    IF v_locked_variant.track_inventory THEN
      IF (v_locked_variant.stock_quantity - v_locked_variant.reserved_quantity) < v_res_qty THEN
        RAISE EXCEPTION 'Insufficient stock remaining for limited-edition variant %', v_locked_variant.label USING ERRCODE = 'P0001';
      END IF;

      UPDATE public.product_variants
      SET reserved_quantity = reserved_quantity + v_res_qty,
          updated_at = now()
      WHERE id = v_res_variant_id;
    END IF;
  END LOOP;

  -- Authoritative coupon validation
  IF v_coupon_code IS NOT NULL THEN
    SELECT *
    INTO v_coupon_res
    FROM public.validate_coupon(v_coupon_code, v_subtotal, v_user_id);

    IF NOT v_coupon_res.valid THEN
      RAISE EXCEPTION '%', v_coupon_res.message USING ERRCODE = 'P0001';
    END IF;

    v_coupon_id := v_coupon_res.coupon_id;
    v_coupon_discount := COALESCE(v_coupon_res.discount_amount, 0.00);

    SELECT (discount_type = 'free_shipping')
    INTO v_is_free_shipping_coupon
    FROM public.coupons
    WHERE id = v_coupon_id;
  END IF;

  -- Authoritative loyalty points validation
  IF v_requested_loyalty > 0 THEN
    IF v_user_id IS NULL THEN
      RAISE EXCEPTION 'Sign in to redeem loyalty points' USING ERRCODE = 'P0001';
    END IF;

    SELECT loyalty_points_balance
    INTO v_profile_points
    FROM public.profiles
    WHERE id = v_user_id
    FOR UPDATE;

    IF NOT FOUND OR v_profile_points < v_requested_loyalty THEN
      RAISE EXCEPTION 'Insufficient loyalty points balance' USING ERRCODE = 'P0001';
    END IF;

    v_loyalty_discount := LEAST(
      ROUND(v_requested_loyalty * v_loyalty_point_value, 2),
      GREATEST(0.00, ROUND(v_subtotal - v_coupon_discount, 2))
    );
    v_loyalty_points_used := FLOOR(v_loyalty_discount / v_loyalty_point_value)::INTEGER;
    v_loyalty_discount := ROUND(v_loyalty_points_used * v_loyalty_point_value, 2);
  END IF;

  v_discount_amount := ROUND(v_coupon_discount + v_loyalty_discount, 2);

  -- Shipping calculation
  IF v_subtotal >= v_free_shipping_threshold OR v_is_free_shipping_coupon THEN
    v_shipping_amount := 0.00;
  ELSE
    v_shipping_amount := ROUND(v_standard_shipping_fee, 2);
  END IF;

  v_total_amount := GREATEST(0.00, ROUND(v_subtotal - v_discount_amount + v_shipping_amount, 2));
  IF v_total_amount < 1.00 THEN
    RAISE EXCEPTION 'Payable order total must be at least ₹1.00' USING ERRCODE = 'P0001';
  END IF;

  -- Inclusive GST component embedded in MRP & shipping
  v_tax_amount := ROUND((v_total_amount * v_gst_rate) / (1.0 + v_gst_rate), 2);

  -- Generate unique GFT-YYYYMMDD-XXXX order_number
  v_date_prefix := to_char(now() AT TIME ZONE 'Asia/Kolkata', 'YYYYMMDD');
  v_attempt := 0;
  LOOP
    v_attempt := v_attempt + 1;
    v_order_number := 'GFT-' || v_date_prefix || '-' || UPPER(SUBSTRING(encode(gen_random_bytes(3), 'hex') FROM 1 FOR 4));
    EXIT WHEN NOT EXISTS (SELECT 1 FROM public.orders o WHERE o.order_number = v_order_number);
    IF v_attempt >= 15 THEN
      RAISE EXCEPTION 'Unable to allocate unique order number' USING ERRCODE = 'P0001';
    END IF;
  END LOOP;

  -- Insert authoritative order row
  INSERT INTO public.orders (
    order_number,
    user_id,
    guest_token,
    guest_email,
    guest_phone,
    cart_id,
    status,
    payment_status,
    fulfillment_status,
    is_gift,
    send_to_recipient,
    hide_price_on_invoice,
    is_addressless_gift,
    scheduled_delivery_date,
    delivery_slot,
    subtotal_amount,
    discount_amount,
    shipping_amount,
    tax_amount,
    total_amount,
    coupon_id,
    loyalty_points_used,
    shipping_address_snapshot,
    recipient_contact,
    order_addons_snapshot,
    notes
  )
  VALUES (
    v_order_number,
    v_user_id,
    v_guest_token,
    v_guest_email,
    v_guest_phone,
    v_cart_id,
    'pending_payment',
    'pending',
    'pending',
    v_is_gift,
    v_send_to_recipient,
    v_hide_price_on_invoice,
    v_is_addressless_gift,
    v_scheduled_delivery_date,
    v_delivery_slot,
    ROUND(v_subtotal, 2),
    v_discount_amount,
    v_shipping_amount,
    v_tax_amount,
    v_total_amount,
    v_coupon_id,
    v_loyalty_points_used,
    v_shipping_address,
    v_recipient_contact,
    v_order_addons_snapshot,
    v_notes
  )
  RETURNING id INTO v_order_id;

  -- Insert immutable order_items & gift_personalizations
  FOR v_staged IN SELECT * FROM jsonb_array_elements(v_staged_items)
  LOOP
    INSERT INTO public.order_items (
      order_id,
      product_id,
      variant_id,
      quantity,
      product_title_snapshot,
      variant_snapshot,
      unit_price_snapshot,
      tax_amount,
      personalization_snapshot,
      hamper_config
    )
    VALUES (
      v_order_id,
      NULLIF(v_staged ->> 'product_id', '')::UUID,
      NULLIF(v_staged ->> 'variant_id', '')::UUID,
      (v_staged ->> 'quantity')::INTEGER,
      v_staged ->> 'product_title_snapshot',
      v_staged -> 'variant_snapshot',
      (v_staged ->> 'unit_price_snapshot')::NUMERIC,
      (v_staged ->> 'tax_amount')::NUMERIC,
      v_staged -> 'personalization_snapshot',
      v_staged -> 'hamper_config'
    )
    RETURNING id INTO v_order_item_id;

    v_pers := v_staged -> 'personalization_snapshot';
    SELECT COALESCE(ARRAY_AGG(x::UUID), ARRAY[]::UUID[])
    INTO v_addon_ids
    FROM jsonb_array_elements_text(COALESCE(v_staged -> 'addon_ids', '[]'::JSONB)) AS x;

    IF (jsonb_typeof(v_pers) = 'object') OR COALESCE(array_length(v_addon_ids, 1), 0) > 0 THEN
      INSERT INTO public.gift_personalizations (
        cart_item_id,
        order_item_id,
        recipient_name,
        sender_name,
        gift_message,
        photo_storage_path,
        addon_ids,
        custom_fields,
        proof_status
      )
      VALUES (
        NULL,
        v_order_item_id,
        NULLIF(BTRIM(COALESCE(v_pers ->> 'recipient_name', '')), ''),
        NULLIF(BTRIM(COALESCE(v_pers ->> 'sender_name', '')), ''),
        NULLIF(BTRIM(COALESCE(v_pers ->> 'gift_message', '')), ''),
        NULLIF(BTRIM(COALESCE(v_pers ->> 'photo_storage_path', '')), ''),
        COALESCE(v_addon_ids, ARRAY[]::UUID[]),
        COALESCE(v_pers -> 'custom_fields', '{}'::JSONB),
        'pending'
      );
    END IF;
  END LOOP;

  -- Insert 15-minute stock_reservations strictly for track_inventory = true variants
  FOR v_res_variant_id, v_res_qty IN
    SELECT key::UUID, value::INTEGER
    FROM jsonb_each_text(v_reservations_needed)
    ORDER BY key ASC
  LOOP
    INSERT INTO public.stock_reservations (
      order_id,
      variant_id,
      quantity,
      expires_at,
      status
    )
    VALUES (
      v_order_id,
      v_res_variant_id,
      v_res_qty,
      now() + interval '15 minutes',
      'active'
    );
  END LOOP;

  -- Initial status history entry
  INSERT INTO public.order_status_history (
    order_id,
    from_status,
    to_status,
    actor_id,
    notes
  )
  VALUES (
    v_order_id,
    NULL,
    'pending_payment',
    v_user_id,
    'Order initialized with server-validated pricing'
  );

  RETURN QUERY SELECT v_order_id, v_order_number, v_total_amount;
END;
$$;

REVOKE ALL ON FUNCTION public.create_order_with_reservation(JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_order_with_reservation(JSONB) TO service_role;

-- -----------------------------------------------------------------------------
-- 6. RPC: settle_paid_order(p_order_id UUID, p_provider_payment_id TEXT, p_payment_method TEXT)
--    Idempotent payment settlement, inventory commit, coupon/loyalty ledger,
--    cart cleanup, and gift_claims / gift_unwrap_cards issuance.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.settle_paid_order(
  p_order_id UUID,
  p_provider_payment_id TEXT,
  p_payment_method TEXT DEFAULT NULL
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order public.orders%ROWTYPE;
  v_fulfillment_status TEXT := 'pending';
  v_has_proof_items BOOLEAN := false;
  v_has_qr_card BOOLEAN := false;
  v_res RECORD;
  v_coupon_discount NUMERIC := 0.00;
  v_profile_balance INTEGER := 0;
  v_redeem_pts INTEGER := 0;
  v_earned_pts INTEGER := 0;
  v_cart_id UUID;
  v_recipient_name TEXT;
  v_recipient_phone TEXT;
  v_sender_name TEXT;
  v_message_text TEXT;
  v_qr_addon_ids UUID[];
  v_claim_token TEXT;
  v_unwrap_token TEXT;
BEGIN
  IF p_order_id IS NULL THEN
    RAISE EXCEPTION 'p_order_id is required' USING ERRCODE = '22023';
  END IF;

  SELECT *
  INTO v_order
  FROM public.orders
  WHERE id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order % not found', p_order_id USING ERRCODE = 'P0002';
  END IF;

  -- Idempotency guard: return immediately if already settled
  IF v_order.payment_status = 'captured' OR v_order.status = 'paid' THEN
    RETURN true;
  END IF;

  -- Determine initial fulfillment status
  IF v_order.is_addressless_gift THEN
    v_fulfillment_status := 'awaiting_claim';
  ELSE
    SELECT EXISTS (
      SELECT 1
      FROM public.order_items oi
      JOIN public.gift_personalizations gp ON gp.order_item_id = oi.id
      WHERE oi.order_id = p_order_id
        AND (
          gp.photo_storage_path IS NOT NULL
          OR (gp.custom_fields IS NOT NULL AND gp.custom_fields <> '{}'::JSONB)
        )
    ) INTO v_has_proof_items;

    v_fulfillment_status := CASE WHEN v_has_proof_items THEN 'proof_review' ELSE 'pending' END;
  END IF;

  -- Transition order state
  UPDATE public.orders
  SET status = 'paid',
      payment_status = 'captured',
      fulfillment_status = v_fulfillment_status,
      updated_at = now()
  WHERE id = p_order_id;

  -- Update payment ledger (or insert if webhook arrived before payment row existed)
  UPDATE public.payments
  SET provider_payment_id = COALESCE(NULLIF(BTRIM(p_provider_payment_id), ''), provider_payment_id),
      method = COALESCE(NULLIF(BTRIM(p_payment_method), ''), method),
      status = 'captured',
      updated_at = now()
  WHERE order_id = p_order_id;

  IF NOT FOUND THEN
    INSERT INTO public.payments (
      order_id,
      provider,
      provider_payment_id,
      amount,
      currency,
      method,
      status
    )
    VALUES (
      p_order_id,
      'razorpay',
      NULLIF(BTRIM(p_provider_payment_id), ''),
      v_order.total_amount,
      'INR',
      NULLIF(BTRIM(p_payment_method), ''),
      'captured'
    )
    ON CONFLICT (provider_payment_id) DO UPDATE
      SET status = 'captured',
          method = COALESCE(EXCLUDED.method, public.payments.method),
          updated_at = now();
  END IF;

  -- Commit active stock reservations & write inventory sale ledger
  FOR v_res IN
    SELECT *
    FROM public.stock_reservations
    WHERE order_id = p_order_id
      AND status = 'active'
    ORDER BY variant_id ASC
    FOR UPDATE
  LOOP
    PERFORM 1
    FROM public.product_variants
    WHERE id = v_res.variant_id
    FOR UPDATE;

    UPDATE public.product_variants
    SET stock_quantity = GREATEST(0, stock_quantity - v_res.quantity),
        reserved_quantity = GREATEST(0, reserved_quantity - v_res.quantity),
        updated_at = now()
    WHERE id = v_res.variant_id;

    UPDATE public.stock_reservations
    SET status = 'committed'
    WHERE id = v_res.id;

    INSERT INTO public.inventory_transactions (
      variant_id,
      delta,
      reason,
      reference_id,
      actor_id,
      notes
    )
    VALUES (
      v_res.variant_id,
      -v_res.quantity,
      'sale',
      p_order_id,
      v_order.user_id,
      format('Captured payment %s for order %s', COALESCE(p_provider_payment_id, 'n/a'), v_order.order_number)
    );
  END LOOP;

  -- Record coupon redemption & increment usage_count idempotently
  IF v_order.coupon_id IS NOT NULL THEN
    v_coupon_discount := GREATEST(0.00, ROUND(v_order.discount_amount - v_order.loyalty_points_used, 2));

    INSERT INTO public.coupon_redemptions (
      coupon_id,
      order_id,
      user_id,
      discount_applied
    )
    VALUES (
      v_order.coupon_id,
      p_order_id,
      v_order.user_id,
      v_coupon_discount
    )
    ON CONFLICT (coupon_id, order_id) DO NOTHING;

    IF FOUND THEN
      UPDATE public.coupons
      SET usage_count = usage_count + 1,
          updated_at = now()
      WHERE id = v_order.coupon_id;
    END IF;
  END IF;

  -- Settle loyalty points ledger & profile balance for authenticated buyers
  IF v_order.user_id IS NOT NULL THEN
    SELECT loyalty_points_balance
    INTO v_profile_balance
    FROM public.profiles
    WHERE id = v_order.user_id
    FOR UPDATE;

    IF FOUND THEN
      IF v_order.loyalty_points_used > 0 AND NOT EXISTS (
        SELECT 1
        FROM public.loyalty_transactions
        WHERE order_id = p_order_id
          AND transaction_type = 'redeemed'
      ) THEN
        v_redeem_pts := LEAST(v_profile_balance, v_order.loyalty_points_used);
        IF v_redeem_pts > 0 THEN
          v_profile_balance := v_profile_balance - v_redeem_pts;
          INSERT INTO public.loyalty_transactions (
            user_id,
            order_id,
            points_delta,
            transaction_type,
            description
          )
          VALUES (
            v_order.user_id,
            p_order_id,
            -v_redeem_pts,
            'redeemed',
            format('Redeemed on order %s', v_order.order_number)
          );
        END IF;
      END IF;

      -- Award 1 loyalty point per ₹100 paid
      v_earned_pts := FLOOR(v_order.total_amount / 100.0)::INTEGER;
      IF v_earned_pts > 0 AND NOT EXISTS (
        SELECT 1
        FROM public.loyalty_transactions
        WHERE order_id = p_order_id
          AND transaction_type = 'earned'
      ) THEN
        v_profile_balance := v_profile_balance + v_earned_pts;
        INSERT INTO public.loyalty_transactions (
          user_id,
          order_id,
          points_delta,
          transaction_type,
          description
        )
        VALUES (
          v_order.user_id,
          p_order_id,
          v_earned_pts,
          'earned',
          format('Earned from order %s', v_order.order_number)
        );
      END IF;

      UPDATE public.profiles
      SET loyalty_points_balance = v_profile_balance,
          updated_at = now()
      WHERE id = v_order.user_id;
    END IF;
  END IF;

  -- Clear initiating cart
  v_cart_id := v_order.cart_id;
  IF v_cart_id IS NULL THEN
    SELECT c.id
    INTO v_cart_id
    FROM public.carts c
    WHERE c.status = 'active'
      AND (
        (v_order.user_id IS NOT NULL AND c.user_id = v_order.user_id)
        OR (v_order.user_id IS NULL AND v_order.guest_token IS NOT NULL AND c.guest_token = v_order.guest_token)
      )
    ORDER BY c.updated_at DESC
    LIMIT 1;
  END IF;

  IF v_cart_id IS NOT NULL THEN
    DELETE FROM public.cart_items
    WHERE cart_id = v_cart_id;

    UPDATE public.carts
    SET status = 'converted',
        updated_at = now()
    WHERE id = v_cart_id;
  END IF;

  -- Extract recipient / sender / gift note metadata for claim & unwrap records
  SELECT
    COALESCE(
      NULLIF(BTRIM(v_order.recipient_contact ->> 'name'), ''),
      NULLIF(BTRIM(v_order.recipient_contact ->> 'recipient_name'), ''),
      NULLIF(BTRIM(v_order.shipping_address_snapshot ->> 'recipient_name'), ''),
      (
        SELECT NULLIF(BTRIM(gp.recipient_name), '')
        FROM public.order_items oi
        JOIN public.gift_personalizations gp ON gp.order_item_id = oi.id
        WHERE oi.order_id = p_order_id AND NULLIF(BTRIM(gp.recipient_name), '') IS NOT NULL
        ORDER BY gp.created_at ASC
        LIMIT 1
      )
    ),
    COALESCE(
      NULLIF(BTRIM(v_order.recipient_contact ->> 'phone'), ''),
      NULLIF(BTRIM(v_order.recipient_contact ->> 'recipient_phone'), ''),
      NULLIF(BTRIM(v_order.shipping_address_snapshot ->> 'recipient_phone'), '')
    ),
    COALESCE(
      NULLIF(BTRIM(v_order.recipient_contact ->> 'sender_name'), ''),
      (
        SELECT NULLIF(BTRIM(gp.sender_name), '')
        FROM public.order_items oi
        JOIN public.gift_personalizations gp ON gp.order_item_id = oi.id
        WHERE oi.order_id = p_order_id AND NULLIF(BTRIM(gp.sender_name), '') IS NOT NULL
        ORDER BY gp.created_at ASC
        LIMIT 1
      ),
      (
        SELECT NULLIF(BTRIM(p.full_name), '')
        FROM public.profiles p
        WHERE p.id = v_order.user_id
      )
    ),
    COALESCE(
      (
        SELECT NULLIF(BTRIM(gp.gift_message), '')
        FROM public.order_items oi
        JOIN public.gift_personalizations gp ON gp.order_item_id = oi.id
        WHERE oi.order_id = p_order_id AND NULLIF(BTRIM(gp.gift_message), '') IS NOT NULL
        ORDER BY gp.created_at ASC
        LIMIT 1
      ),
      (
        SELECT NULLIF(BTRIM(oi.hamper_config -> 'finishing_touches' ->> 'personal_note'), '')
        FROM public.order_items oi
        WHERE oi.order_id = p_order_id
          AND oi.hamper_config IS NOT NULL
          AND NULLIF(BTRIM(oi.hamper_config -> 'finishing_touches' ->> 'personal_note'), '') IS NOT NULL
        ORDER BY oi.created_at ASC
        LIMIT 1
      ),
      v_order.notes
    )
  INTO v_recipient_name, v_recipient_phone, v_sender_name, v_message_text;

  -- Issue 7-day addressless gift claim token if applicable
  IF v_order.is_addressless_gift AND NOT EXISTS (
    SELECT 1 FROM public.gift_claims gc WHERE gc.order_id = p_order_id
  ) THEN
    v_claim_token := encode(gen_random_bytes(24), 'hex');
    INSERT INTO public.gift_claims (
      order_id,
      claim_token,
      recipient_name,
      recipient_phone,
      expires_at,
      status
    )
    VALUES (
      p_order_id,
      v_claim_token,
      v_recipient_name,
      v_recipient_phone,
      now() + interval '7 days',
      'pending'
    );
  END IF;

  -- Issue QR Digital Unwrap Card token if any item, hamper, or order add-on has QR video/audio card
  SELECT COALESCE(ARRAY_AGG(id), ARRAY[]::UUID[])
  INTO v_qr_addon_ids
  FROM public.gift_addons
  WHERE type = 'qr_video_card';

  SELECT (
    EXISTS (
      SELECT 1
      FROM public.order_items oi
      JOIN public.gift_personalizations gp ON gp.order_item_id = oi.id
      WHERE oi.order_id = p_order_id
        AND (
          (COALESCE(array_length(v_qr_addon_ids, 1), 0) > 0 AND gp.addon_ids && v_qr_addon_ids)
          OR COALESCE((gp.custom_fields ->> 'qr_video_enabled')::BOOLEAN, false)
        )
    )
    OR EXISTS (
      SELECT 1
      FROM public.order_items oi
      WHERE oi.order_id = p_order_id
        AND oi.hamper_config IS NOT NULL
        AND (
          COALESCE((oi.hamper_config -> 'finishing_touches' ->> 'qr_video_enabled')::BOOLEAN, false)
          OR (
            COALESCE(array_length(v_qr_addon_ids, 1), 0) > 0
            AND NULLIF(oi.hamper_config -> 'finishing_touches' ->> 'card_id', '')::UUID = ANY(v_qr_addon_ids)
          )
        )
    )
    OR EXISTS (
      SELECT 1
      FROM jsonb_array_elements(COALESCE(v_order.order_addons_snapshot, '[]'::JSONB)) AS oa
      WHERE oa ->> 'type' = 'qr_video_card'
    )
  ) INTO v_has_qr_card;

  IF v_has_qr_card AND NOT EXISTS (
    SELECT 1 FROM public.gift_unwrap_cards guc WHERE guc.order_id = p_order_id
  ) THEN
    v_unwrap_token := encode(gen_random_bytes(24), 'hex');
    INSERT INTO public.gift_unwrap_cards (
      order_id,
      token,
      media_type,
      theme,
      message_text,
      sender_name,
      recipient_name
    )
    VALUES (
      p_order_id,
      v_unwrap_token,
      'animated_note',
      'editorial_warm',
      v_message_text,
      v_sender_name,
      v_recipient_name
    );
  END IF;

  -- Append order status history
  INSERT INTO public.order_status_history (
    order_id,
    from_status,
    to_status,
    actor_id,
    notes
  )
  VALUES (
    p_order_id,
    v_order.status,
    'paid',
    v_order.user_id,
    format('Payment captured (%s) via %s', COALESCE(p_provider_payment_id, 'n/a'), COALESCE(p_payment_method, 'razorpay'))
  );

  -- Create in-app confirmation notification for authenticated user
  IF v_order.user_id IS NOT NULL THEN
    INSERT INTO public.notifications (
      user_id,
      channel,
      title,
      body,
      link_url
    )
    VALUES (
      v_order.user_id,
      'in_app',
      format('Order %s confirmed', v_order.order_number),
      format('Thank you for gifting with Giftology! Your order of ₹%s is now confirmed.', ROUND(v_order.total_amount, 2)),
      format('/orders/%s/confirmation', p_order_id)
    );
  END IF;

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.settle_paid_order(UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.settle_paid_order(UUID, TEXT, TEXT) TO service_role;

-- -----------------------------------------------------------------------------
-- 7. RPC: release_expired_reservations() RETURNS INTEGER
--    Releases expired 15-minute stock holds & marks abandoned pending orders expired.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.release_expired_reservations()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_released_count INTEGER := 0;
  v_res RECORD;
  v_ord RECORD;
BEGIN
  -- 1. Release expired active stock reservations
  FOR v_res IN
    SELECT sr.id, sr.order_id, sr.variant_id, sr.quantity
    FROM public.stock_reservations sr
    WHERE sr.status = 'active'
      AND sr.expires_at <= now()
    ORDER BY sr.variant_id ASC, sr.created_at ASC
    FOR UPDATE OF sr SKIP LOCKED
  LOOP
    PERFORM 1
    FROM public.product_variants pv
    WHERE pv.id = v_res.variant_id
    FOR UPDATE;

    UPDATE public.stock_reservations
    SET status = 'released'
    WHERE id = v_res.id;

    UPDATE public.product_variants
    SET reserved_quantity = GREATEST(0, reserved_quantity - v_res.quantity),
        updated_at = now()
    WHERE id = v_res.variant_id;

    INSERT INTO public.inventory_transactions (
      variant_id,
      delta,
      reason,
      reference_id,
      notes
    )
    VALUES (
      v_res.variant_id,
      v_res.quantity,
      'reservation_release',
      v_res.order_id,
      'Released expired checkout stock reservation'
    );

    v_released_count := v_released_count + 1;
  END LOOP;

  -- 2. Mark unpaid pending_payment orders as expired once reservations lapse or > 30 mins old
  FOR v_ord IN
    SELECT o.id, o.status
    FROM public.orders o
    WHERE o.status = 'pending_payment'
      AND o.payment_status IN ('pending', 'failed')
      AND NOT EXISTS (
        SELECT 1
        FROM public.stock_reservations sr_active
        WHERE sr_active.order_id = o.id
          AND sr_active.status = 'active'
      )
      AND (
        EXISTS (
          SELECT 1
          FROM public.stock_reservations sr_rel
          WHERE sr_rel.order_id = o.id
            AND sr_rel.status = 'released'
        )
        OR o.created_at <= now() - interval '30 minutes'
      )
    FOR UPDATE OF o SKIP LOCKED
  LOOP
    UPDATE public.orders
    SET status = 'expired',
        updated_at = now()
    WHERE id = v_ord.id;

    UPDATE public.payments
    SET status = 'failed',
        updated_at = now()
    WHERE order_id = v_ord.id
      AND status = 'created';

    INSERT INTO public.order_status_history (
      order_id,
      from_status,
      to_status,
      notes
    )
    VALUES (
      v_ord.id,
      v_ord.status,
      'expired',
      'Unpaid order expired after checkout window elapsed'
    );
  END LOOP;

  RETURN v_released_count;
END;
$$;

REVOKE ALL ON FUNCTION public.release_expired_reservations() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.release_expired_reservations() TO service_role;

-- -----------------------------------------------------------------------------
-- 8. Guarded pg_cron Schedule (Every 5 Minutes)
-- -----------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'release-expired-reservations') THEN
      PERFORM cron.unschedule('release-expired-reservations');
    END IF;

    PERFORM cron.schedule(
      'release-expired-reservations',
      '*/5 * * * *',
      'SELECT public.release_expired_reservations();'
    );
  END IF;
EXCEPTION
  WHEN OTHERS THEN
    RAISE NOTICE 'pg_cron scheduling skipped: %', SQLERRM;
END $$;
