-- =============================================================================
-- Giftology 2.0 — 0015: Unified Telegram Command Center & Nonce RPCs (Phase 5D)
-- Security: SECURITY DEFINER with search_path = public, strict service_role /
--           has_staff_role('super_admin') / is_admin() RBAC guards, FOR UPDATE
--           atomic single-use callback nonces, PII email masking for non-super_admin,
--           and immutable admin_activity_logs auditing.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Reconcile & Extend Schema Safely
-- -----------------------------------------------------------------------------
ALTER TABLE public.product_intake_items
  ADD COLUMN IF NOT EXISTS awaiting_field TEXT,
  ADD COLUMN IF NOT EXISTS telegram_chat_id BIGINT,
  ADD COLUMN IF NOT EXISTS telegram_user_id BIGINT;

CREATE INDEX IF NOT EXISTS idx_intake_items_tg_awaiting
  ON public.product_intake_items(telegram_user_id, created_at DESC)
  WHERE awaiting_field IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_support_conv_tg_message
  ON public.support_conversations(telegram_message_id)
  WHERE telegram_message_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.telegram_callback_nonces (
  nonce UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  telegram_user_id BIGINT NOT NULL,
  action_type VARCHAR(64) NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_consumed BOOLEAN NOT NULL DEFAULT false,
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (now() + INTERVAL '15 minutes'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.telegram_callback_nonces
  ADD COLUMN IF NOT EXISTS telegram_user_id BIGINT,
  ADD COLUMN IF NOT EXISTS action_type VARCHAR(64),
  ADD COLUMN IF NOT EXISTS payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS is_consumed BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ NOT NULL DEFAULT (now() + INTERVAL '15 minutes');

-- -----------------------------------------------------------------------------
-- 2. issue_telegram_nonce(p_user_id, p_action_type, p_payload, p_ttl_minutes)
--    service_role only: issues single-use cryptographic UUID nonce for inline buttons.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.issue_telegram_nonce(
  p_user_id BIGINT,
  p_action_type TEXT,
  p_payload JSONB DEFAULT '{}'::jsonb,
  p_ttl_minutes INT DEFAULT 15
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_jwt_role TEXT := COALESCE(auth.role(), current_setting('request.jwt.claim.role', true), '');
  v_action_type TEXT := NULLIF(BTRIM(COALESCE(p_action_type, '')), '');
  v_ttl_minutes INT := LEAST(GREATEST(COALESCE(p_ttl_minutes, 15), 1), 1440);
  v_nonce UUID;
BEGIN
  IF NOT (
    v_jwt_role = 'service_role'
    OR current_user IN ('postgres', 'supabase_admin')
  ) THEN
    RAISE EXCEPTION 'Forbidden: service_role privileges required'
      USING ERRCODE = '42501';
  END IF;

  IF p_user_id IS NULL OR p_user_id <= 0 THEN
    RAISE EXCEPTION 'Valid p_user_id is required'
      USING ERRCODE = '22023';
  END IF;

  IF v_action_type IS NULL OR char_length(v_action_type) > 64 THEN
    RAISE EXCEPTION 'p_action_type must be 1..64 characters'
      USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.telegram_callback_nonces (
    telegram_user_id,
    action_type,
    payload,
    is_consumed,
    expires_at
  )
  VALUES (
    p_user_id,
    v_action_type::VARCHAR(64),
    COALESCE(p_payload, '{}'::jsonb),
    false,
    now() + make_interval(mins => v_ttl_minutes)
  )
  RETURNING nonce INTO v_nonce;

  RETURN v_nonce;
END;
$$;

REVOKE ALL ON FUNCTION public.issue_telegram_nonce(BIGINT, TEXT, JSONB, INT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.issue_telegram_nonce(BIGINT, TEXT, JSONB, INT) TO service_role;

-- -----------------------------------------------------------------------------
-- 3. consume_telegram_nonce(p_nonce, p_user_id)
--    service_role only: atomically locks and consumes a single-use nonce.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.consume_telegram_nonce(
  p_nonce UUID,
  p_user_id BIGINT
)
RETURNS TABLE (valid BOOLEAN, payload JSONB, action_type VARCHAR)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_jwt_role TEXT := COALESCE(auth.role(), current_setting('request.jwt.claim.role', true), '');
  v_row public.telegram_callback_nonces%ROWTYPE;
BEGIN
  IF NOT (
    v_jwt_role = 'service_role'
    OR current_user IN ('postgres', 'supabase_admin')
  ) THEN
    RAISE EXCEPTION 'Forbidden: service_role privileges required'
      USING ERRCODE = '42501';
  END IF;

  IF p_nonce IS NULL OR p_user_id IS NULL OR p_user_id <= 0 THEN
    RETURN QUERY SELECT false, NULL::JSONB, NULL::VARCHAR;
    RETURN;
  END IF;

  SELECT *
  INTO v_row
  FROM public.telegram_callback_nonces
  WHERE nonce = p_nonce
    AND telegram_user_id = p_user_id
    AND is_consumed = false
    AND expires_at > now()
  FOR UPDATE;

  IF FOUND THEN
    UPDATE public.telegram_callback_nonces
    SET is_consumed = true
    WHERE nonce = p_nonce;

    RETURN QUERY SELECT true, v_row.payload, v_row.action_type;
  ELSE
    RETURN QUERY SELECT false, NULL::JSONB, NULL::VARCHAR;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.consume_telegram_nonce(UUID, BIGINT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.consume_telegram_nonce(UUID, BIGINT) TO service_role;

-- -----------------------------------------------------------------------------
-- 4. admin_manage_telegram_user(p_action, p_telegram_user_id, p_profile_id, p_username, p_is_active)
--    super_admin only: links, toggles, or revokes Telegram staff operator access.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_manage_telegram_user(
  p_action TEXT,
  p_telegram_user_id BIGINT,
  p_profile_id UUID DEFAULT NULL,
  p_username TEXT DEFAULT NULL,
  p_is_active BOOLEAN DEFAULT true
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_action TEXT := LOWER(BTRIM(COALESCE(p_action, '')));
  v_username TEXT := NULLIF(REGEXP_REPLACE(BTRIM(COALESCE(p_username, '')), '^@+', ''), '');
  v_profile RECORD;
  v_before JSONB;
  v_existing public.telegram_authorized_users%ROWTYPE;
  v_row public.telegram_authorized_users%ROWTYPE;
BEGIN
  IF NOT public.has_staff_role('super_admin') THEN
    RAISE EXCEPTION 'Forbidden: super_admin role required'
      USING ERRCODE = '42501';
  END IF;

  IF v_action NOT IN ('link', 'toggle', 'revoke') THEN
    RAISE EXCEPTION 'Invalid p_action %. Expected link, toggle, or revoke.', p_action
      USING ERRCODE = '22023';
  END IF;

  IF p_telegram_user_id IS NULL OR p_telegram_user_id <= 0 THEN
    RAISE EXCEPTION 'Valid positive p_telegram_user_id is required'
      USING ERRCODE = '22023';
  END IF;

  IF v_action = 'link' THEN
    IF p_profile_id IS NULL THEN
      RAISE EXCEPTION 'p_profile_id is required for link action'
        USING ERRCODE = '22023';
    END IF;

    SELECT p.id, p.full_name, p.role, p.email
    INTO v_profile
    FROM public.profiles p
    WHERE p.id = p_profile_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Target staff profile not found'
        USING ERRCODE = 'P0002';
    END IF;

    IF v_profile.role NOT IN ('super_admin', 'operations', 'catalog_manager', 'support') THEN
      RAISE EXCEPTION 'Forbidden: target profile must hold a canonical staff role'
        USING ERRCODE = '42501';
    END IF;

    SELECT to_jsonb(t)
    INTO v_before
    FROM public.telegram_authorized_users t
    WHERE t.telegram_user_id = p_telegram_user_id
    FOR UPDATE;

    INSERT INTO public.telegram_authorized_users (
      telegram_user_id,
      profile_id,
      telegram_username,
      is_active,
      authorized_at
    )
    VALUES (
      p_telegram_user_id,
      p_profile_id,
      v_username,
      COALESCE(p_is_active, true),
      now()
    )
    ON CONFLICT (telegram_user_id) DO UPDATE
      SET profile_id = EXCLUDED.profile_id,
          telegram_username = COALESCE(EXCLUDED.telegram_username, public.telegram_authorized_users.telegram_username),
          is_active = EXCLUDED.is_active,
          authorized_at = now()
    RETURNING * INTO v_row;

    PERFORM public.log_admin_activity(
      'telegram_link_user',
      'telegram_authorized_users',
      v_row.id,
      v_before,
      to_jsonb(v_row),
      jsonb_build_object(
        'telegram_user_id', p_telegram_user_id,
        'profile_id', p_profile_id,
        'staff_role', v_profile.role
      )
    );

    RETURN jsonb_build_object(
      'action', v_action,
      'id', v_row.id,
      'telegram_user_id', v_row.telegram_user_id,
      'profile_id', v_row.profile_id,
      'staff_role', v_profile.role,
      'telegram_username', v_row.telegram_username,
      'is_active', v_row.is_active,
      'authorized_at', v_row.authorized_at
    );
  ELSIF v_action = 'toggle' THEN
    SELECT *
    INTO v_existing
    FROM public.telegram_authorized_users
    WHERE telegram_user_id = p_telegram_user_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Telegram operator mapping not found'
        USING ERRCODE = 'P0002';
    END IF;

    SELECT p.id, p.role
    INTO v_profile
    FROM public.profiles p
    WHERE p.id = v_existing.profile_id;

    IF COALESCE(p_is_active, NOT v_existing.is_active)
       AND (NOT FOUND OR v_profile.role NOT IN ('super_admin', 'operations', 'catalog_manager', 'support')) THEN
      RAISE EXCEPTION 'Forbidden: linked profile no longer holds a canonical staff role'
        USING ERRCODE = '42501';
    END IF;

    UPDATE public.telegram_authorized_users
    SET is_active = COALESCE(p_is_active, NOT v_existing.is_active),
        telegram_username = COALESCE(v_username, telegram_username)
    WHERE id = v_existing.id
    RETURNING * INTO v_row;

    PERFORM public.log_admin_activity(
      'telegram_toggle_user',
      'telegram_authorized_users',
      v_row.id,
      to_jsonb(v_existing),
      to_jsonb(v_row),
      jsonb_build_object(
        'telegram_user_id', p_telegram_user_id,
        'is_active', v_row.is_active
      )
    );

    RETURN jsonb_build_object(
      'action', v_action,
      'id', v_row.id,
      'telegram_user_id', v_row.telegram_user_id,
      'profile_id', v_row.profile_id,
      'staff_role', v_profile.role,
      'telegram_username', v_row.telegram_username,
      'is_active', v_row.is_active,
      'authorized_at', v_row.authorized_at
    );
  ELSE
    SELECT *
    INTO v_existing
    FROM public.telegram_authorized_users
    WHERE telegram_user_id = p_telegram_user_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Telegram operator mapping not found'
        USING ERRCODE = 'P0002';
    END IF;

    DELETE FROM public.telegram_authorized_users
    WHERE id = v_existing.id;

    PERFORM public.log_admin_activity(
      'telegram_revoke_user',
      'telegram_authorized_users',
      v_existing.id,
      to_jsonb(v_existing),
      NULL,
      jsonb_build_object(
        'telegram_user_id', p_telegram_user_id,
        'profile_id', v_existing.profile_id
      )
    );

    RETURN jsonb_build_object(
      'action', v_action,
      'id', v_existing.id,
      'telegram_user_id', v_existing.telegram_user_id,
      'profile_id', v_existing.profile_id,
      'telegram_username', v_existing.telegram_username,
      'is_active', false
    );
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_manage_telegram_user(TEXT, BIGINT, UUID, TEXT, BOOLEAN) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_manage_telegram_user(TEXT, BIGINT, UUID, TEXT, BOOLEAN) TO authenticated;

-- -----------------------------------------------------------------------------
-- 5. admin_get_telegram_command_status()
--    Admin-gated status payload for the Telegram Command Center UI.
--    Masks staff email PII for non-super_admin roles and hides staff_profiles dropdown.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_get_telegram_command_status()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_jwt_role TEXT := COALESCE(auth.role(), current_setting('request.jwt.claim.role', true), '');
  v_is_super_admin BOOLEAN := false;
  v_authorized_users JSONB := '[]'::jsonb;
  v_worker_heartbeats JSONB := '[]'::jsonb;
  v_webhook_health JSONB;
  v_alert_preferences JSONB;
  v_staff_profiles JSONB := '[]'::jsonb;
BEGIN
  IF NOT (
    public.is_admin()
    OR v_jwt_role = 'service_role'
    OR current_user IN ('postgres', 'supabase_admin')
  ) THEN
    RAISE EXCEPTION 'Forbidden: admin privileges required'
      USING ERRCODE = '42501';
  END IF;

  v_is_super_admin := (
    public.has_staff_role('super_admin')
    OR v_jwt_role = 'service_role'
    OR current_user IN ('postgres', 'supabase_admin')
  );

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', tau.id,
        'telegram_user_id', tau.telegram_user_id,
        'telegram_username', tau.telegram_username,
        'profile_id', tau.profile_id,
        'is_active', tau.is_active,
        'authorized_at', tau.authorized_at,
        'profile', jsonb_build_object(
          'id', p.id,
          'full_name', p.full_name,
          'role', p.role,
          'email', CASE
            WHEN v_is_super_admin THEN p.email
            WHEN p.email IS NOT NULL AND position('@' IN p.email) > 1
              THEN regexp_replace(p.email, '(^.).*(@.*$)', '\1***\2')
            ELSE NULL
          END
        )
      )
      ORDER BY tau.authorized_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_authorized_users
  FROM public.telegram_authorized_users tau
  JOIN public.profiles p ON p.id = tau.profile_id;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'worker_id', wh.worker_id,
        'worker_type', wh.worker_type,
        'status', wh.status,
        'last_seen_at', wh.last_seen_at,
        'is_online', (wh.last_seen_at >= now() - INTERVAL '30 seconds'),
        'metadata', wh.metadata
      )
      ORDER BY wh.last_seen_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_worker_heartbeats
  FROM public.worker_heartbeats wh;

  SELECT s.value
  INTO v_webhook_health
  FROM public.settings s
  WHERE s.key = 'telegram_webhook_health'
  LIMIT 1;

  SELECT s.value
  INTO v_alert_preferences
  FROM public.settings s
  WHERE s.key = 'telegram_alert_preferences'
  LIMIT 1;

  IF v_is_super_admin THEN
    SELECT COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'id', p.id,
          'full_name', p.full_name,
          'role', p.role
        )
        ORDER BY p.role ASC, COALESCE(p.full_name, '') ASC
      ),
      '[]'::jsonb
    )
    INTO v_staff_profiles
    FROM public.profiles p
    WHERE p.role IN ('super_admin', 'operations', 'catalog_manager', 'support');
  END IF;

  RETURN jsonb_build_object(
    'authorized_users', v_authorized_users,
    'worker_heartbeats', v_worker_heartbeats,
    'webhook_health', v_webhook_health,
    'alert_preferences', v_alert_preferences,
    'staff_profiles', v_staff_profiles
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_get_telegram_command_status() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_get_telegram_command_status() TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 6. telegram_get_operational_status(p_actor_profile_id)
--    service_role only: verifies canonical staff role and returns live IST KPIs.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.telegram_get_operational_status(
  p_actor_profile_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_jwt_role TEXT := COALESCE(auth.role(), current_setting('request.jwt.claim.role', true), '');
  v_actor_role TEXT;
  v_today_ist DATE := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_month_start_ist TIMESTAMPTZ := date_trunc('month', now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata';
  v_today_gross_revenue_inr NUMERIC(12,2) := 0;
  v_today_settled_orders INT := 0;
  v_pending_personalization_proofs INT := 0;
  v_unclaimed_addressless_gifts INT := 0;
  v_open_support_escalations INT := 0;
  v_active_automations_count INT := 0;
  v_ai_month_spend_usd NUMERIC(12,6) := 0;
  v_ai_monthly_cap_usd NUMERIC(12,2) := 25.00;
  v_cap_raw JSONB;
  v_cap_text TEXT;
BEGIN
  IF NOT (
    v_jwt_role = 'service_role'
    OR current_user IN ('postgres', 'supabase_admin')
  ) THEN
    RAISE EXCEPTION 'Forbidden: service_role privileges required'
      USING ERRCODE = '42501';
  END IF;

  IF p_actor_profile_id IS NULL THEN
    RAISE EXCEPTION 'p_actor_profile_id is required'
      USING ERRCODE = '22023';
  END IF;

  SELECT p.role
  INTO v_actor_role
  FROM public.profiles p
  WHERE p.id = p_actor_profile_id;

  IF NOT FOUND OR v_actor_role NOT IN ('super_admin', 'operations', 'catalog_manager', 'support') THEN
    RAISE EXCEPTION 'Forbidden: actor profile must hold a canonical staff role'
      USING ERRCODE = '42501';
  END IF;

  SELECT
    ROUND(COALESCE(SUM(o.total_amount + o.discount_amount), 0), 2),
    COUNT(*)::INT
  INTO v_today_gross_revenue_inr, v_today_settled_orders
  FROM public.orders o
  WHERE (o.created_at AT TIME ZONE 'Asia/Kolkata')::date = v_today_ist
    AND o.status NOT IN ('pending_payment', 'cancelled', 'expired');

  SELECT COUNT(*)::INT
  INTO v_pending_personalization_proofs
  FROM public.gift_personalizations gp
  JOIN public.order_items oi ON oi.id = gp.order_item_id
  JOIN public.orders o ON o.id = oi.order_id
  WHERE gp.proof_status = 'pending'
    AND o.status NOT IN ('cancelled', 'refunded', 'expired');

  SELECT COUNT(*)::INT
  INTO v_unclaimed_addressless_gifts
  FROM public.gift_claims gc
  WHERE gc.status = 'pending';

  SELECT COUNT(*)::INT
  INTO v_open_support_escalations
  FROM public.support_conversations sc
  WHERE sc.status = 'awaiting_owner';

  SELECT COUNT(*)::INT
  INTO v_active_automations_count
  FROM public.admin_automations aa
  WHERE aa.status = 'active';

  SELECT COALESCE(SUM(l.estimated_usd), 0)::NUMERIC(12,6)
  INTO v_ai_month_spend_usd
  FROM public.ai_usage_ledger l
  WHERE l.created_at >= v_month_start_ist;

  SELECT s.value
  INTO v_cap_raw
  FROM public.settings s
  WHERE s.key IN ('ai_monthly_finops_cap_usd', 'ai_monthly_budget_usd')
  ORDER BY CASE s.key WHEN 'ai_monthly_finops_cap_usd' THEN 1 ELSE 2 END
  LIMIT 1;

  IF v_cap_raw IS NOT NULL THEN
    v_cap_text := COALESCE(
      v_cap_raw ->> 'usd',
      v_cap_raw ->> 'cap_usd',
      v_cap_raw ->> 'budget_usd',
      v_cap_raw ->> 'limit_usd',
      v_cap_raw ->> 'amount',
      v_cap_raw ->> 'value',
      v_cap_raw #>> '{}'
    );
    IF v_cap_text IS NOT NULL AND BTRIM(v_cap_text) ~ '^[0-9]+(\.[0-9]+)?$' THEN
      v_ai_monthly_cap_usd := GREATEST(0, BTRIM(v_cap_text)::NUMERIC(12,2));
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'today_gross_revenue_inr', v_today_gross_revenue_inr,
    'today_settled_orders', v_today_settled_orders,
    'pending_personalization_proofs', v_pending_personalization_proofs,
    'unclaimed_addressless_gifts', v_unclaimed_addressless_gifts,
    'open_support_escalations', v_open_support_escalations,
    'active_automations_count', v_active_automations_count,
    'ai_month_spend_usd', ROUND(v_ai_month_spend_usd, 6),
    'ai_monthly_cap_usd', ROUND(v_ai_monthly_cap_usd, 2)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.telegram_get_operational_status(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.telegram_get_operational_status(UUID) TO service_role;
