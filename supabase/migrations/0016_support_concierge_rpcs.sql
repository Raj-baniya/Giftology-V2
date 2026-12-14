-- =============================================================================
-- Giftology 2.0 — 0016: AI Support Concierge, Rate Limiting & Admin 360 RPCs (Phase 5E)
-- Security: SECURITY DEFINER with search_path = public, strict rate limits,
--           customer-visible message isolation (never exposes owner_instruction,
--           internal_note, raw_owner_instruction, or draft_owner_reply),
--           PII masking for catalog_manager, and immutable admin audit logs.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Additive Columns & Indexes on support_conversations
-- -----------------------------------------------------------------------------
ALTER TABLE public.support_conversations
  ADD COLUMN IF NOT EXISTS priority TEXT NOT NULL DEFAULT 'normal'
    CHECK (priority IN ('normal', 'high', 'urgent')),
  ADD COLUMN IF NOT EXISTS escalated_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS draft_owner_reply TEXT,
  ADD COLUMN IF NOT EXISTS resolved_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS metadata JSONB NOT NULL DEFAULT '{}'::jsonb;

CREATE INDEX IF NOT EXISTS idx_support_conv_status_escalated
  ON public.support_conversations(status, escalated_at DESC);

CREATE INDEX IF NOT EXISTS idx_support_conv_guest_updated
  ON public.support_conversations(guest_token, updated_at DESC);

-- -----------------------------------------------------------------------------
-- 2. Support Rate Limits Table (Default-Deny RLS)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.support_rate_limits (
  guest_token TEXT PRIMARY KEY,
  window_start TIMESTAMPTZ NOT NULL DEFAULT now(),
  message_count INTEGER NOT NULL DEFAULT 0 CHECK (message_count >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.support_rate_limits ENABLE ROW LEVEL SECURITY;

-- -----------------------------------------------------------------------------
-- 3. Atomic Sliding/Hourly Rate Limiter (service_role only)
-- -----------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.check_and_increment_support_rate_limit(TEXT, INT);
CREATE OR REPLACE FUNCTION public.check_and_increment_support_rate_limit(
  p_guest_token TEXT,
  p_max_per_hour INT DEFAULT 20
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_jwt_role TEXT := COALESCE(auth.role(), current_setting('request.jwt.claim.role', true), '');
  v_guest_key TEXT := NULLIF(BTRIM(COALESCE(p_guest_token, '')), '');
  v_max INT := GREATEST(COALESCE(p_max_per_hour, 20), 1);
  v_now TIMESTAMPTZ := now();
  v_window_start TIMESTAMPTZ;
  v_new_count INT;
BEGIN
  IF NOT (
    v_jwt_role = 'service_role'
    OR current_user IN ('postgres', 'supabase_admin')
  ) THEN
    RAISE EXCEPTION 'Forbidden: service_role privileges required'
      USING ERRCODE = '42501';
  END IF;

  IF v_guest_key IS NULL OR char_length(v_guest_key) > 128 THEN
    RAISE EXCEPTION 'Valid p_guest_token is required'
      USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.support_rate_limits (guest_token, window_start, message_count, updated_at)
  VALUES (v_guest_key, v_now, 1, v_now)
  ON CONFLICT (guest_token)
  DO UPDATE SET
    window_start = CASE
      WHEN public.support_rate_limits.window_start <= (v_now - INTERVAL '1 hour') THEN v_now
      ELSE public.support_rate_limits.window_start
    END,
    message_count = CASE
      WHEN public.support_rate_limits.window_start <= (v_now - INTERVAL '1 hour') THEN 1
      ELSE public.support_rate_limits.message_count + 1
    END,
    updated_at = v_now
  WHERE public.support_rate_limits.window_start <= (v_now - INTERVAL '1 hour')
     OR public.support_rate_limits.message_count < v_max
  RETURNING message_count, window_start INTO v_new_count, v_window_start;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'allowed', true,
      'remaining', GREATEST(0, v_max - v_new_count),
      'reset_at', v_window_start + INTERVAL '1 hour'
    );
  END IF;

  SELECT srl.window_start
  INTO v_window_start
  FROM public.support_rate_limits srl
  WHERE srl.guest_token = v_guest_key;

  RETURN jsonb_build_object(
    'allowed', false,
    'remaining', 0,
    'reset_at', COALESCE(v_window_start, v_now) + INTERVAL '1 hour'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.check_and_increment_support_rate_limit(TEXT, INT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.check_and_increment_support_rate_limit(TEXT, INT) TO service_role;

-- -----------------------------------------------------------------------------
-- 4. Bounded Read-Only Concierge RPCs
-- -----------------------------------------------------------------------------

-- 4A. get_product_concierge_info(p_product_id)
CREATE OR REPLACE FUNCTION public.get_product_concierge_info(
  p_product_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_product public.products%ROWTYPE;
  v_primary_image_url TEXT;
  v_variants JSONB := '[]'::jsonb;
BEGIN
  IF p_product_id IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT *
  INTO v_product
  FROM public.products p
  WHERE p.id = p_product_id
    AND p.status = 'active';

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  SELECT pm.url
  INTO v_primary_image_url
  FROM public.product_media pm
  WHERE pm.product_id = v_product.id
    AND pm.media_type = 'image'
  ORDER BY pm.is_primary DESC, pm.sort_order ASC, pm.created_at ASC
  LIMIT 1;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', pv.id,
        'label', pv.label,
        'price', pv.price,
        'compare_at_price', pv.compare_at_price,
        'is_available', pv.is_available,
        'track_inventory', pv.track_inventory,
        'attributes', pv.attributes,
        'availability_label', CASE WHEN pv.is_available THEN 'Available · Ready to Craft & Ship' ELSE 'Paused' END
      )
      ORDER BY pv.price ASC, pv.created_at ASC
    ),
    '[]'::jsonb
  )
  INTO v_variants
  FROM public.product_variants pv
  WHERE pv.product_id = v_product.id
    AND pv.is_available = true
    AND (pv.track_inventory = false OR (pv.stock_quantity - pv.reserved_quantity) > 0);

  RETURN jsonb_build_object(
    'id', v_product.id,
    'title', v_product.title,
    'slug', v_product.slug,
    'short_description', v_product.short_description,
    'long_description', v_product.long_description,
    'bullet_points', v_product.bullet_points,
    'is_personalizable', v_product.is_personalizable,
    'personalization_schema', v_product.personalization_schema,
    'delivery_sla_days', v_product.delivery_sla_days,
    'same_day_eligible', v_product.same_day_eligible,
    'is_hamper_eligible', v_product.is_hamper_eligible,
    'dimensions_care', v_product.dimensions_care,
    'primary_image_url', v_primary_image_url,
    'variants', v_variants
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_product_concierge_info(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_product_concierge_info(UUID) TO anon, authenticated, service_role;

-- 4B. get_pincode_sla(p_pincode)
CREATE OR REPLACE FUNCTION public.get_pincode_sla(
  p_pincode TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_pin TEXT := BTRIM(COALESCE(p_pincode, ''));
  v_prefix TEXT;
  v_hub_city TEXT;
  v_same_day_cutoff_str TEXT := '14:00';
  v_next_day_cutoff_str TEXT := '18:00';
  v_free_shipping_threshold NUMERIC(10,2) := 999.00;
  v_same_day_cutoff TIME := TIME '14:00:00';
  v_next_day_cutoff TIME := TIME '18:00:00';
  v_ist_time TIME := (now() AT TIME ZONE 'Asia/Kolkata')::TIME;
  v_is_same_day_metro BOOLEAN := false;
  v_is_next_day_metro BOOLEAN := false;
  v_tier TEXT := 'standard_express';
  v_estimated_days_min INT := 2;
  v_estimated_days_max INT := 4;
  v_dispatch_label TEXT := '2–4 business days';
  v_setting_row RECORD;
  v_raw_val TEXT;
BEGIN
  IF v_pin !~ '^[1-9][0-9]{5}$' THEN
    RETURN jsonb_build_object(
      'is_valid', false,
      'pincode', v_pin,
      'error', 'Please provide a valid 6-digit Indian pincode (cannot start with 0).'
    );
  END IF;

  FOR v_setting_row IN
    SELECT s.key, s.value
    FROM public.settings s
    WHERE s.is_public = true
      AND s.key IN ('same_day_cutoff_time', 'next_day_cutoff_time', 'free_shipping_threshold_inr')
  LOOP
    v_raw_val := NULL;
    IF jsonb_typeof(v_setting_row.value) = 'object' THEN
      v_raw_val := COALESCE(
        v_setting_row.value ->> 'value',
        v_setting_row.value ->> 'time',
        v_setting_row.value ->> 'amount'
      );
    ELSE
      v_raw_val := v_setting_row.value #>> '{}';
    END IF;

    v_raw_val := NULLIF(BTRIM(COALESCE(v_raw_val, '')), '');

    IF v_setting_row.key = 'same_day_cutoff_time' AND v_raw_val ~ '^\d{1,2}:\d{2}(:\d{2})?$' THEN
      v_same_day_cutoff_str := substring(v_raw_val FROM '^\d{1,2}:\d{2}');
      v_same_day_cutoff := v_raw_val::TIME;
    ELSIF v_setting_row.key = 'next_day_cutoff_time' AND v_raw_val ~ '^\d{1,2}:\d{2}(:\d{2})?$' THEN
      v_next_day_cutoff_str := substring(v_raw_val FROM '^\d{1,2}:\d{2}');
      v_next_day_cutoff := v_raw_val::TIME;
    ELSIF v_setting_row.key = 'free_shipping_threshold_inr' AND v_raw_val ~ '^\d+(\.\d+)?$' THEN
      v_free_shipping_threshold := v_raw_val::NUMERIC(10,2);
    END IF;
  END LOOP;

  v_prefix := substr(v_pin, 1, 3);
  v_is_same_day_metro := v_prefix IN ('400', '560', '110', '122', '201');
  v_is_next_day_metro := v_prefix IN ('411', '500', '600', '700', '380');

  v_hub_city := CASE v_prefix
    WHEN '400' THEN 'Mumbai'
    WHEN '560' THEN 'Bengaluru'
    WHEN '110' THEN 'New Delhi'
    WHEN '122' THEN 'Gurugram'
    WHEN '201' THEN 'Noida · NCR'
    WHEN '411' THEN 'Pune'
    WHEN '500' THEN 'Hyderabad'
    WHEN '600' THEN 'Chennai'
    WHEN '700' THEN 'Kolkata'
    WHEN '380' THEN 'Ahmedabad'
    WHEN '160' THEN 'Chandigarh'
    WHEN '226' THEN 'Lucknow'
    WHEN '302' THEN 'Jaipur'
    WHEN '462' THEN 'Bhopal'
    WHEN '682' THEN 'Kochi'
    WHEN '751' THEN 'Bhubaneswar'
    ELSE 'India'
  END;

  IF v_is_same_day_metro AND v_ist_time < v_same_day_cutoff THEN
    v_tier := 'same_day';
    v_estimated_days_min := 0;
    v_estimated_days_max := 0;
    v_dispatch_label := 'Same-day delivery';
  ELSIF v_is_same_day_metro OR v_is_next_day_metro THEN
    v_tier := 'next_day';
    v_estimated_days_min := 1;
    v_estimated_days_max := 2;
    v_dispatch_label := 'Tomorrow dispatch (1–2 days)';
  ELSE
    v_tier := 'standard_express';
    v_estimated_days_min := 2;
    v_estimated_days_max := 4;
    v_dispatch_label := '2–4 business days';
  END IF;

  RETURN jsonb_build_object(
    'is_valid', true,
    'pincode', v_pin,
    'tier', v_tier,
    'tier_label', CASE v_tier
      WHEN 'same_day' THEN 'Same-Day'
      WHEN 'next_day' THEN 'Next-Day'
      ELSE 'Standard Express 2-4 Days'
    END,
    'hub_city', v_hub_city,
    'estimated_days_min', v_estimated_days_min,
    'estimated_days_max', v_estimated_days_max,
    'dispatch_target_label', v_dispatch_label,
    'same_day_cutoff_time', v_same_day_cutoff_str,
    'next_day_cutoff_time', v_next_day_cutoff_str,
    'free_shipping_threshold_inr', v_free_shipping_threshold,
    'is_before_same_day_cutoff', (v_ist_time < v_same_day_cutoff),
    'is_before_next_day_cutoff', (v_ist_time < v_next_day_cutoff)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_pincode_sla(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_pincode_sla(TEXT) TO anon, authenticated, service_role;

-- 4C. lookup_order_status(p_order_number, p_auth_last4)
CREATE OR REPLACE FUNCTION public.lookup_order_status(
  p_order_number TEXT,
  p_auth_last4 TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_jwt_role TEXT := COALESCE(auth.role(), current_setting('request.jwt.claim.role', true), '');
  v_is_service BOOLEAN := (v_jwt_role = 'service_role' OR current_user IN ('postgres', 'supabase_admin'));
  v_order_num TEXT := NULLIF(BTRIM(COALESCE(p_order_number, '')), '');
  v_auth_raw TEXT := NULLIF(BTRIM(COALESCE(p_auth_last4, '')), '');
  v_auth_digits TEXT := regexp_replace(COALESCE(p_auth_last4, ''), '\D', '', 'g');
  v_order public.orders%ROWTYPE;
  v_profile_email TEXT;
  v_profile_phone TEXT;
  v_authorized BOOLEAN := false;
  v_shipment RECORD;
  v_milestones JSONB := '[]'::jsonb;
BEGIN
  IF v_order_num IS NULL THEN
    RETURN jsonb_build_object(
      'found', false,
      'authorized', false,
      'verification_required', true,
      'message', 'Order number is required.'
    );
  END IF;

  SELECT *
  INTO v_order
  FROM public.orders o
  WHERE upper(o.order_number) = upper(v_order_num)
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'found', false,
      'authorized', false,
      'verification_required', true,
      'message', 'Unable to verify that order number. Please confirm your order number and phone last 4 digits or email prefix.'
    );
  END IF;

  IF auth.uid() IS NOT NULL AND v_order.user_id = auth.uid() THEN
    v_authorized := true;
  ELSIF v_is_service AND v_auth_raw IS NOT NULL THEN
    IF v_order.user_id IS NOT NULL THEN
      SELECT p.email, p.phone
      INTO v_profile_email, v_profile_phone
      FROM public.profiles p
      WHERE p.id = v_order.user_id;
    END IF;

    IF char_length(v_auth_digits) = 4 THEN
      IF (
        right(regexp_replace(COALESCE(v_order.guest_phone, ''), '\D', '', 'g'), 4) = v_auth_digits
        OR right(regexp_replace(COALESCE(v_order.recipient_contact ->> 'phone', ''), '\D', '', 'g'), 4) = v_auth_digits
        OR right(regexp_replace(COALESCE(v_order.shipping_address_snapshot ->> 'phone', ''), '\D', '', 'g'), 4) = v_auth_digits
        OR right(regexp_replace(COALESCE(v_order.shipping_address_snapshot ->> 'recipient_phone', ''), '\D', '', 'g'), 4) = v_auth_digits
        OR right(regexp_replace(COALESCE(v_profile_phone, ''), '\D', '', 'g'), 4) = v_auth_digits
      ) THEN
        v_authorized := true;
      END IF;
    END IF;

    IF NOT v_authorized AND char_length(v_auth_raw) >= 4 THEN
      IF (
        (v_order.guest_email IS NOT NULL AND lower(v_order.guest_email) LIKE lower(v_auth_raw) || '%')
        OR (v_order.recipient_contact ->> 'email' IS NOT NULL AND lower(v_order.recipient_contact ->> 'email') LIKE lower(v_auth_raw) || '%')
        OR (v_profile_email IS NOT NULL AND lower(v_profile_email) LIKE lower(v_auth_raw) || '%')
      ) THEN
        v_authorized := true;
      END IF;
    END IF;
  END IF;

  IF NOT v_authorized THEN
    RETURN jsonb_build_object(
      'found', false,
      'authorized', false,
      'verification_required', true,
      'message', 'Please provide the last 4 digits of your phone number or at least the first 4 characters of your order email to check order status.'
    );
  END IF;

  SELECT s.tracking_url, s.courier_name, s.awb_code, s.status AS shipment_status
  INTO v_shipment
  FROM public.shipments s
  WHERE s.order_id = v_order.id
  ORDER BY s.updated_at DESC, s.created_at DESC
  LIMIT 1;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'from_status', osh.from_status,
        'to_status', osh.to_status,
        'notes', osh.notes,
        'created_at', osh.created_at
      )
      ORDER BY osh.created_at ASC
    ),
    '[]'::jsonb
  )
  INTO v_milestones
  FROM public.order_status_history osh
  WHERE osh.order_id = v_order.id;

  -- Strict PII minimization: NEVER return street address, phone, or email
  RETURN jsonb_build_object(
    'found', true,
    'authorized', true,
    'order_number', v_order.order_number,
    'status', v_order.status,
    'fulfillment_status', v_order.fulfillment_status,
    'scheduled_delivery_date', v_order.scheduled_delivery_date,
    'tracking_url', v_shipment.tracking_url,
    'courier_name', v_shipment.courier_name,
    'awb_code', v_shipment.awb_code,
    'milestones', v_milestones
  );
END;
$$;

REVOKE ALL ON FUNCTION public.lookup_order_status(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.lookup_order_status(TEXT, TEXT) TO authenticated, service_role;

-- 4D. search_support_faqs(p_query, p_limit)
DROP FUNCTION IF EXISTS public.search_support_faqs(TEXT, INT);
CREATE OR REPLACE FUNCTION public.search_support_faqs(
  p_query TEXT,
  p_limit INT DEFAULT 5
)
RETURNS TABLE (
  id UUID,
  slug TEXT,
  title TEXT,
  category TEXT,
  content TEXT,
  relevance DOUBLE PRECISION
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_query TEXT := NULLIF(BTRIM(COALESCE(p_query, '')), '');
  v_limit INT := LEAST(GREATEST(COALESCE(p_limit, 5), 1), 15);
  v_tsquery TSQUERY;
  v_escaped_like TEXT;
BEGIN
  IF v_query IS NULL THEN
    RETURN QUERY
    SELECT
      kb.id,
      kb.slug,
      kb.title,
      kb.category,
      kb.content,
      1.0::DOUBLE PRECISION AS relevance
    FROM public.support_knowledge_base kb
    WHERE kb.is_public = true
    ORDER BY kb.updated_at DESC
    LIMIT v_limit;
    RETURN;
  END IF;

  v_tsquery := websearch_to_tsquery('english', v_query);
  v_escaped_like := regexp_replace(v_query, '([%_\\])', '\\\1', 'g');

  RETURN QUERY
  SELECT
    kb.id,
    kb.slug,
    kb.title,
    kb.category,
    kb.content,
    (
      CASE
        WHEN kb.search_vector IS NOT NULL AND kb.search_vector @@ v_tsquery
          THEN ts_rank_cd(kb.search_vector, v_tsquery)::DOUBLE PRECISION * 10.0
        ELSE 0.0
      END
      + GREATEST(similarity(kb.title, v_query), 0.0)::DOUBLE PRECISION * 5.0
      + GREATEST(similarity(kb.content, v_query), 0.0)::DOUBLE PRECISION * 2.0
      + CASE
          WHEN kb.title ILIKE ('%' || v_escaped_like || '%') ESCAPE '\' THEN 3.0
          WHEN kb.content ILIKE ('%' || v_escaped_like || '%') ESCAPE '\' THEN 1.5
          ELSE 0.0
        END
    )::DOUBLE PRECISION AS relevance
  FROM public.support_knowledge_base kb
  WHERE kb.is_public = true
    AND (
      (kb.search_vector IS NOT NULL AND kb.search_vector @@ v_tsquery)
      OR similarity(kb.title, v_query) >= 0.15
      OR similarity(kb.content, v_query) >= 0.10
      OR kb.title ILIKE ('%' || v_escaped_like || '%') ESCAPE '\'
      OR kb.content ILIKE ('%' || v_escaped_like || '%') ESCAPE '\'
    )
  ORDER BY relevance DESC, kb.updated_at DESC
  LIMIT v_limit;
END;
$$;

REVOKE ALL ON FUNCTION public.search_support_faqs(TEXT, INT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.search_support_faqs(TEXT, INT) TO anon, authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 5. Customer-Safe Conversation Reader (Strict Owner-Instruction Isolation)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.support_get_customer_conversation(
  p_ticket_code TEXT DEFAULT NULL,
  p_conversation_id UUID DEFAULT NULL,
  p_guest_token TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ticket_code TEXT := NULLIF(BTRIM(COALESCE(p_ticket_code, '')), '');
  v_guest_token TEXT := COALESCE(
    NULLIF(BTRIM(COALESCE(p_guest_token, '')), ''),
    NULLIF(BTRIM(COALESCE(public.request_header('x-guest-token'), '')), '')
  );
  v_conv public.support_conversations%ROWTYPE;
  v_messages JSONB := '[]'::jsonb;
BEGIN
  IF p_conversation_id IS NOT NULL THEN
    SELECT *
    INTO v_conv
    FROM public.support_conversations sc
    WHERE sc.id = p_conversation_id
      AND (
        (auth.uid() IS NOT NULL AND sc.customer_id = auth.uid())
        OR (v_guest_token IS NOT NULL AND sc.guest_token = v_guest_token)
      )
      AND (v_ticket_code IS NULL OR upper(sc.ticket_code) = upper(v_ticket_code))
    LIMIT 1;
  ELSIF v_ticket_code IS NOT NULL THEN
    SELECT *
    INTO v_conv
    FROM public.support_conversations sc
    WHERE upper(sc.ticket_code) = upper(v_ticket_code)
      AND (
        (auth.uid() IS NOT NULL AND sc.customer_id = auth.uid())
        OR (v_guest_token IS NOT NULL AND sc.guest_token = v_guest_token)
      )
    LIMIT 1;
  ELSE
    SELECT *
    INTO v_conv
    FROM public.support_conversations sc
    WHERE (
      (auth.uid() IS NOT NULL AND sc.customer_id = auth.uid())
      OR (v_guest_token IS NOT NULL AND sc.guest_token = v_guest_token)
    )
    ORDER BY sc.updated_at DESC
    LIMIT 1;
  END IF;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'conversation', NULL,
      'messages', '[]'::jsonb
    );
  END IF;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', sm.id,
        'conversation_id', sm.conversation_id,
        'sender_type', sm.sender_type,
        'content', sm.content,
        'metadata', sm.metadata,
        'created_at', sm.created_at
      )
      ORDER BY sm.created_at ASC
    ),
    '[]'::jsonb
  )
  INTO v_messages
  FROM public.support_messages sm
  WHERE sm.conversation_id = v_conv.id
    AND sm.sender_type IN ('customer', 'ai', 'owner_direct', 'system');

  -- NEVER expose draft_owner_reply, ai_summary, telegram_message_id,
  -- raw_owner_instruction, owner_instruction, or internal_note.
  RETURN jsonb_build_object(
    'conversation', jsonb_build_object(
      'id', v_conv.id,
      'ticket_code', v_conv.ticket_code,
      'status', v_conv.status,
      'priority', v_conv.priority,
      'customer_id', v_conv.customer_id,
      'customer_name', v_conv.customer_name,
      'context_product_id', v_conv.context_product_id,
      'context_order_id', v_conv.context_order_id,
      'last_customer_msg_at', v_conv.last_customer_msg_at,
      'last_owner_reply_at', v_conv.last_owner_reply_at,
      'last_seen_at', v_conv.last_seen_at,
      'escalated_at', v_conv.escalated_at,
      'resolved_at', v_conv.resolved_at,
      'created_at', v_conv.created_at,
      'updated_at', v_conv.updated_at
    ),
    'messages', v_messages
  );
END;
$$;

REVOKE ALL ON FUNCTION public.support_get_customer_conversation(TEXT, UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.support_get_customer_conversation(TEXT, UUID, TEXT) TO anon, authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 6. Admin Support 360, Status & Customer Presence Heartbeat RPCs
-- -----------------------------------------------------------------------------

-- 6A. admin_get_support_customer_360(p_conversation_id)
CREATE OR REPLACE FUNCTION public.admin_get_support_customer_360(
  p_conversation_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_jwt_role TEXT := COALESCE(auth.role(), current_setting('request.jwt.claim.role', true), '');
  v_caller_role TEXT;
  v_mask_pii BOOLEAN := false;
  v_conv public.support_conversations%ROWTYPE;
  v_ltv_inr NUMERIC(12,2) := 0;
  v_total_orders INT := 0;
  v_self_orders INT := 0;
  v_gift_orders INT := 0;
  v_recent_orders JSONB := '[]'::jsonb;
  v_context_product JSONB := NULL;
  v_context_order JSONB := NULL;
  v_phone TEXT;
  v_email TEXT;
  v_loyalty_points INT := NULL;
BEGIN
  IF NOT (
    public.is_admin()
    OR v_jwt_role = 'service_role'
    OR current_user IN ('postgres', 'supabase_admin')
  ) THEN
    RAISE EXCEPTION 'Forbidden: admin privileges required'
      USING ERRCODE = '42501';
  END IF;

  IF auth.uid() IS NOT NULL THEN
    SELECT p.role INTO v_caller_role
    FROM public.profiles p
    WHERE p.id = auth.uid();
  END IF;

  v_mask_pii := (COALESCE(v_caller_role, '') = 'catalog_manager');

  SELECT *
  INTO v_conv
  FROM public.support_conversations sc
  WHERE sc.id = p_conversation_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Support conversation not found'
      USING ERRCODE = 'P0002';
  END IF;

  IF v_conv.customer_id IS NOT NULL THEN
    SELECT p.loyalty_points_balance
    INTO v_loyalty_points
    FROM public.profiles p
    WHERE p.id = v_conv.customer_id;
  END IF;

  SELECT
    COALESCE(SUM(o.total_amount) FILTER (
      WHERE o.status NOT IN ('pending_payment', 'cancelled', 'expired', 'refunded')
    ), 0)::NUMERIC(12,2),
    COUNT(*)::INT,
    COUNT(*) FILTER (WHERE o.is_gift = false)::INT,
    COUNT(*) FILTER (WHERE o.is_gift = true)::INT
  INTO v_ltv_inr, v_total_orders, v_self_orders, v_gift_orders
  FROM public.orders o
  WHERE (
    (v_conv.customer_id IS NOT NULL AND o.user_id = v_conv.customer_id)
    OR (NULLIF(BTRIM(COALESCE(v_conv.guest_token, '')), '') IS NOT NULL AND o.guest_token = v_conv.guest_token)
    OR (NULLIF(BTRIM(COALESCE(v_conv.customer_email, '')), '') IS NOT NULL AND lower(COALESCE(o.guest_email, '')) = lower(v_conv.customer_email))
  );

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', ord.id,
        'order_number', ord.order_number,
        'status', ord.status,
        'payment_status', ord.payment_status,
        'fulfillment_status', ord.fulfillment_status,
        'total_amount', ord.total_amount,
        'is_gift', ord.is_gift,
        'scheduled_delivery_date', ord.scheduled_delivery_date,
        'created_at', ord.created_at
      )
      ORDER BY ord.created_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_recent_orders
  FROM (
    SELECT o.id, o.order_number, o.status, o.payment_status, o.fulfillment_status, o.total_amount, o.is_gift, o.scheduled_delivery_date, o.created_at
    FROM public.orders o
    WHERE (
      (v_conv.customer_id IS NOT NULL AND o.user_id = v_conv.customer_id)
      OR (NULLIF(BTRIM(COALESCE(v_conv.guest_token, '')), '') IS NOT NULL AND o.guest_token = v_conv.guest_token)
      OR (NULLIF(BTRIM(COALESCE(v_conv.customer_email, '')), '') IS NOT NULL AND lower(COALESCE(o.guest_email, '')) = lower(v_conv.customer_email))
    )
    ORDER BY o.created_at DESC
    LIMIT 5
  ) ord;

  IF v_conv.context_product_id IS NOT NULL THEN
    SELECT jsonb_build_object(
      'id', p.id,
      'title', p.title,
      'slug', p.slug,
      'status', p.status,
      'delivery_sla_days', p.delivery_sla_days,
      'same_day_eligible', p.same_day_eligible,
      'base_price', (
        SELECT MIN(pv.price)
        FROM public.product_variants pv
        WHERE pv.product_id = p.id AND pv.is_available = true
      ),
      'image_url', (
        SELECT pm.url
        FROM public.product_media pm
        WHERE pm.product_id = p.id AND pm.media_type = 'image'
        ORDER BY pm.is_primary DESC, pm.sort_order ASC
        LIMIT 1
      ),
      'primary_image_url', (
        SELECT pm.url
        FROM public.product_media pm
        WHERE pm.product_id = p.id AND pm.media_type = 'image'
        ORDER BY pm.is_primary DESC, pm.sort_order ASC
        LIMIT 1
      )
    )
    INTO v_context_product
    FROM public.products p
    WHERE p.id = v_conv.context_product_id;
  END IF;

  IF v_conv.context_order_id IS NOT NULL THEN
    SELECT jsonb_build_object(
      'id', o.id,
      'order_number', o.order_number,
      'status', o.status,
      'payment_status', o.payment_status,
      'fulfillment_status', o.fulfillment_status,
      'total_amount', o.total_amount,
      'is_gift', o.is_gift,
      'scheduled_delivery_date', o.scheduled_delivery_date,
      'created_at', o.created_at
    )
    INTO v_context_order
    FROM public.orders o
    WHERE o.id = v_conv.context_order_id;
  END IF;

  v_phone := NULLIF(BTRIM(COALESCE(v_conv.customer_phone, '')), '');
  v_email := NULLIF(BTRIM(COALESCE(v_conv.customer_email, '')), '');

  IF v_mask_pii THEN
    IF v_phone IS NOT NULL THEN
      v_phone := CASE WHEN char_length(v_phone) >= 4 THEN '***-' || right(v_phone, 4) ELSE '***' END;
    END IF;
    IF v_email IS NOT NULL AND position('@' IN v_email) > 1 THEN
      v_email := regexp_replace(v_email, '(^.).*(@.*$)', '\1***\2');
    ELSIF v_email IS NOT NULL THEN
      v_email := '***';
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'conversation_id', v_conv.id,
    'ticket_code', v_conv.ticket_code,
    'customer_id', v_conv.customer_id,
    'customer_name', v_conv.customer_name,
    'customer_phone', v_phone,
    'customer_email', v_email,
    'is_pii_masked', v_mask_pii,
    'ltv', v_ltv_inr,
    'total_orders', v_total_orders,
    'self_orders', v_self_orders,
    'gift_orders', v_gift_orders,
    'loyalty_points_balance', v_loyalty_points,
    'customer', jsonb_build_object(
      'customer_id', v_conv.customer_id,
      'name', v_conv.customer_name,
      'phone', v_phone,
      'email', v_email,
      'ltv_inr', v_ltv_inr,
      'total_orders', v_total_orders,
      'self_orders_count', v_self_orders,
      'gift_orders_count', v_gift_orders
    ),
    'recent_orders', v_recent_orders,
    'context_product', v_context_product,
    'context_order', v_context_order
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_get_support_customer_360(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_get_support_customer_360(UUID) TO authenticated, service_role;

-- 6B. admin_update_support_status(p_conversation_id, p_status, p_priority)
CREATE OR REPLACE FUNCTION public.admin_update_support_status(
  p_conversation_id UUID,
  p_status TEXT,
  p_priority TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_jwt_role TEXT := COALESCE(auth.role(), current_setting('request.jwt.claim.role', true), '');
  v_before public.support_conversations%ROWTYPE;
  v_after public.support_conversations%ROWTYPE;
  v_next_status TEXT := BTRIM(COALESCE(p_status, ''));
  v_next_priority TEXT := NULLIF(BTRIM(COALESCE(p_priority, '')), '');
BEGIN
  IF NOT (
    public.is_admin()
    OR v_jwt_role = 'service_role'
    OR current_user IN ('postgres', 'supabase_admin')
  ) THEN
    RAISE EXCEPTION 'Forbidden: admin privileges required'
      USING ERRCODE = '42501';
  END IF;

  IF v_next_status NOT IN ('ai_handling', 'awaiting_owner', 'owner_replied', 'resolved') THEN
    RAISE EXCEPTION 'Invalid support conversation status: %', v_next_status
      USING ERRCODE = '22023';
  END IF;

  IF v_next_priority IS NOT NULL AND v_next_priority NOT IN ('normal', 'high', 'urgent') THEN
    RAISE EXCEPTION 'Invalid support priority: %', v_next_priority
      USING ERRCODE = '22023';
  END IF;

  SELECT *
  INTO v_before
  FROM public.support_conversations sc
  WHERE sc.id = p_conversation_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Support conversation not found'
      USING ERRCODE = 'P0002';
  END IF;

  UPDATE public.support_conversations
  SET
    status = v_next_status,
    priority = COALESCE(v_next_priority, priority),
    resolved_at = CASE
      WHEN v_next_status = 'resolved' THEN COALESCE(resolved_at, now())
      ELSE NULL
    END,
    updated_at = now()
  WHERE id = p_conversation_id
  RETURNING * INTO v_after;

  PERFORM public.log_admin_activity(
    'update_support_status',
    'support_conversations',
    p_conversation_id,
    to_jsonb(v_before),
    to_jsonb(v_after),
    jsonb_build_object(
      'ticket_code', v_after.ticket_code,
      'from_status', v_before.status,
      'to_status', v_after.status,
      'priority', v_after.priority
    )
  );

  RETURN to_jsonb(v_after);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_update_support_status(UUID, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_update_support_status(UUID, TEXT, TEXT) TO authenticated, service_role;

-- 6C. support_touch_presence(p_conversation_id, p_guest_token)
CREATE OR REPLACE FUNCTION public.support_touch_presence(
  p_conversation_id UUID,
  p_guest_token TEXT DEFAULT NULL
)
RETURNS TIMESTAMPTZ
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_guest_token TEXT := COALESCE(
    NULLIF(BTRIM(COALESCE(p_guest_token, '')), ''),
    NULLIF(BTRIM(COALESCE(public.request_header('x-guest-token'), '')), '')
  );
  v_last_seen TIMESTAMPTZ;
BEGIN
  IF p_conversation_id IS NULL THEN
    RETURN NULL;
  END IF;

  UPDATE public.support_conversations sc
  SET last_seen_at = now()
  WHERE sc.id = p_conversation_id
    AND (
      (auth.uid() IS NOT NULL AND sc.customer_id = auth.uid())
      OR (v_guest_token IS NOT NULL AND sc.guest_token = v_guest_token)
    )
  RETURNING sc.last_seen_at INTO v_last_seen;

  RETURN v_last_seen;
END;
$$;

REVOKE ALL ON FUNCTION public.support_touch_presence(UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.support_touch_presence(UUID, TEXT) TO anon, authenticated, service_role;
