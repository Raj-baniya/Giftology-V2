-- =============================================================================
-- Giftology 2.0 — 0004: Default-Deny RLS, RBAC Security Helpers,
--                       Anti-Escalation Triggers & Storage Buckets
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Enable RLS Across Every Public Table (57 tables — Default-Deny)
-- -----------------------------------------------------------------------------
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subcategories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_media ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_variants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.play_videos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.play_likes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.play_comments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.play_shares ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.gift_tags ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_gift_tags ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.collections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.collection_products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hamper_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gift_addons ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.carts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cart_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gift_personalizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gift_unwrap_cards ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gift_claims ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wishlists ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gift_reminders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.delivery_addresses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_reservations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_webhook_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.refunds ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shipments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.logistics_webhook_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_status_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.return_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.coupons ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.coupon_redemptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.loyalty_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_activity_logs ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.product_intake_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_intake_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_usage_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_automations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_automation_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_automation_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.telegram_authorized_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.telegram_media_buffer ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.telegram_callback_nonces ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.telegram_agent_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.worker_heartbeats ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.telegram_escalation_threads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_knowledge_base ENABLE ROW LEVEL SECURITY;

-- -----------------------------------------------------------------------------
-- 2. RBAC Helper Functions (SECURITY DEFINER, search_path pinned)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
SECURITY DEFINER
SET search_path = public
LANGUAGE plpgsql STABLE AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN false;
  END IF;
  RETURN EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid()
      AND role IN ('super_admin', 'operations', 'catalog_manager', 'support')
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.has_staff_role(required_role TEXT)
RETURNS BOOLEAN
SECURITY DEFINER
SET search_path = public
LANGUAGE plpgsql STABLE AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN false;
  END IF;
  RETURN EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid()
      AND (role = 'super_admin' OR role = required_role)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.request_header(header_name TEXT)
RETURNS TEXT
LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('request.headers', true)::jsonb ->> lower(header_name), '');
$$;

-- -----------------------------------------------------------------------------
-- 3. Profile Self-Escalation Guard (BEFORE UPDATE trigger)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.guard_profile_privileged_columns()
RETURNS TRIGGER
SECURITY DEFINER
SET search_path = public
LANGUAGE plpgsql AS $$
DECLARE
  v_jwt_role TEXT := coalesce(auth.role(), current_setting('request.jwt.claim.role', true), '');
BEGIN
  -- Allow trusted backend/service_role, superuser migrations/tests, or super_admin
  IF v_jwt_role = 'service_role'
     OR current_user IN ('postgres', 'supabase_admin')
     OR public.has_staff_role('super_admin') THEN
    RETURN NEW;
  END IF;

  IF NEW.role IS DISTINCT FROM OLD.role THEN
    RAISE EXCEPTION 'Forbidden: cannot modify profiles.role directly' USING ERRCODE = '42501';
  END IF;

  IF NEW.loyalty_points_balance IS DISTINCT FROM OLD.loyalty_points_balance THEN
    RAISE EXCEPTION 'Forbidden: cannot modify profiles.loyalty_points_balance directly' USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_profile_privileged_columns ON public.profiles;
CREATE TRIGGER trg_guard_profile_privileged_columns
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.guard_profile_privileged_columns();

-- -----------------------------------------------------------------------------
-- 4. Profiles & Customer Account Policies
-- -----------------------------------------------------------------------------
CREATE POLICY "profiles_select_own_or_admin" ON public.profiles
  FOR SELECT USING (auth.uid() = id OR public.is_admin());

CREATE POLICY "profiles_update_own_or_admin" ON public.profiles
  FOR UPDATE USING (auth.uid() = id OR public.is_admin())
  WITH CHECK (auth.uid() = id OR public.is_admin());

CREATE POLICY "delivery_addresses_own_or_admin" ON public.delivery_addresses
  FOR ALL USING (auth.uid() = user_id OR public.is_admin())
  WITH CHECK (auth.uid() = user_id OR public.is_admin());

CREATE POLICY "wishlists_own" ON public.wishlists
  FOR ALL USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "gift_reminders_own" ON public.gift_reminders
  FOR ALL USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "loyalty_transactions_own_or_admin" ON public.loyalty_transactions
  FOR SELECT USING (auth.uid() = user_id OR public.is_admin());

CREATE POLICY "loyalty_transactions_admin_insert" ON public.loyalty_transactions
  FOR INSERT WITH CHECK (public.is_admin());

CREATE POLICY "notifications_own_read" ON public.notifications
  FOR SELECT USING (auth.uid() = user_id OR public.is_admin());

CREATE POLICY "notifications_own_update" ON public.notifications
  FOR UPDATE USING (auth.uid() = user_id OR public.is_admin())
  WITH CHECK (auth.uid() = user_id OR public.is_admin());

CREATE POLICY "notifications_admin_insert" ON public.notifications
  FOR INSERT WITH CHECK (public.is_admin());

-- -----------------------------------------------------------------------------
-- 5. Public Storefront Catalog, Discovery, Reviews, Play & Public Settings
-- -----------------------------------------------------------------------------
CREATE POLICY "categories_public_read" ON public.categories
  FOR SELECT USING (is_active = true OR public.is_admin());
CREATE POLICY "categories_admin_write" ON public.categories
  FOR ALL USING (public.has_staff_role('catalog_manager'))
  WITH CHECK (public.has_staff_role('catalog_manager'));

CREATE POLICY "subcategories_public_read" ON public.subcategories
  FOR SELECT USING (is_active = true OR public.is_admin());
CREATE POLICY "subcategories_admin_write" ON public.subcategories
  FOR ALL USING (public.has_staff_role('catalog_manager'))
  WITH CHECK (public.has_staff_role('catalog_manager'));

CREATE POLICY "products_public_read" ON public.products
  FOR SELECT USING (status = 'active' OR public.is_admin());
CREATE POLICY "products_admin_write" ON public.products
  FOR ALL USING (public.has_staff_role('catalog_manager') OR public.has_staff_role('operations'))
  WITH CHECK (public.has_staff_role('catalog_manager') OR public.has_staff_role('operations'));

CREATE POLICY "product_media_public_read" ON public.product_media
  FOR SELECT USING (
    public.is_admin()
    OR EXISTS (SELECT 1 FROM public.products p WHERE p.id = product_media.product_id AND p.status = 'active')
  );
CREATE POLICY "product_media_admin_write" ON public.product_media
  FOR ALL USING (public.has_staff_role('catalog_manager'))
  WITH CHECK (public.has_staff_role('catalog_manager'));

CREATE POLICY "product_variants_public_read" ON public.product_variants
  FOR SELECT USING (
    public.is_admin()
    OR EXISTS (SELECT 1 FROM public.products p WHERE p.id = product_variants.product_id AND p.status = 'active')
  );
CREATE POLICY "product_variants_admin_write" ON public.product_variants
  FOR ALL USING (public.has_staff_role('catalog_manager') OR public.has_staff_role('operations'))
  WITH CHECK (public.has_staff_role('catalog_manager') OR public.has_staff_role('operations'));

CREATE POLICY "gift_tags_public_read" ON public.gift_tags
  FOR SELECT USING (is_active = true OR public.is_admin());
CREATE POLICY "gift_tags_admin_write" ON public.gift_tags
  FOR ALL USING (public.has_staff_role('catalog_manager'))
  WITH CHECK (public.has_staff_role('catalog_manager'));

CREATE POLICY "product_gift_tags_public_read" ON public.product_gift_tags
  FOR SELECT USING (
    public.is_admin()
    OR EXISTS (SELECT 1 FROM public.products p WHERE p.id = product_gift_tags.product_id AND p.status = 'active')
  );
CREATE POLICY "product_gift_tags_admin_write" ON public.product_gift_tags
  FOR ALL USING (public.has_staff_role('catalog_manager'))
  WITH CHECK (public.has_staff_role('catalog_manager'));

CREATE POLICY "collections_public_read" ON public.collections
  FOR SELECT USING (is_active = true OR public.is_admin());
CREATE POLICY "collections_admin_write" ON public.collections
  FOR ALL USING (public.has_staff_role('catalog_manager'))
  WITH CHECK (public.has_staff_role('catalog_manager'));

CREATE POLICY "collection_products_public_read" ON public.collection_products
  FOR SELECT USING (
    public.is_admin()
    OR (
      EXISTS (SELECT 1 FROM public.collections c WHERE c.id = collection_products.collection_id AND c.is_active = true)
      AND EXISTS (SELECT 1 FROM public.products p WHERE p.id = collection_products.product_id AND p.status = 'active')
    )
  );
CREATE POLICY "collection_products_admin_write" ON public.collection_products
  FOR ALL USING (public.has_staff_role('catalog_manager'))
  WITH CHECK (public.has_staff_role('catalog_manager'));

CREATE POLICY "hamper_templates_public_read" ON public.hamper_templates
  FOR SELECT USING (is_active = true OR public.is_admin());
CREATE POLICY "hamper_templates_admin_write" ON public.hamper_templates
  FOR ALL USING (public.has_staff_role('catalog_manager'))
  WITH CHECK (public.has_staff_role('catalog_manager'));

CREATE POLICY "gift_addons_public_read" ON public.gift_addons
  FOR SELECT USING (is_active = true OR public.is_admin());
CREATE POLICY "gift_addons_admin_write" ON public.gift_addons
  FOR ALL USING (public.has_staff_role('catalog_manager'))
  WITH CHECK (public.has_staff_role('catalog_manager'));

CREATE POLICY "reviews_public_or_own_read" ON public.reviews
  FOR SELECT USING (
    moderation_status = 'approved'
    OR (auth.uid() IS NOT NULL AND auth.uid() = user_id)
    OR public.is_admin()
  );
CREATE POLICY "reviews_auth_insert" ON public.reviews
  FOR INSERT WITH CHECK (
    auth.uid() IS NOT NULL
    AND auth.uid() = user_id
    AND moderation_status = 'pending'
    AND is_verified_purchase = false
  );
CREATE POLICY "reviews_admin_write" ON public.reviews
  FOR ALL USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE POLICY "settings_public_read" ON public.settings
  FOR SELECT USING (is_public = true OR public.is_admin());
CREATE POLICY "settings_admin_write" ON public.settings
  FOR ALL USING (public.has_staff_role('super_admin'))
  WITH CHECK (public.has_staff_role('super_admin'));

CREATE POLICY "play_videos_public_read" ON public.play_videos
  FOR SELECT USING (is_active = true OR public.is_admin());
CREATE POLICY "play_videos_admin_write" ON public.play_videos
  FOR ALL USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE POLICY "play_likes_public_read" ON public.play_likes
  FOR SELECT USING (true);
CREATE POLICY "play_likes_auth_write" ON public.play_likes
  FOR ALL USING (auth.uid() = user_id OR public.is_admin())
  WITH CHECK (auth.uid() = user_id OR public.is_admin());

CREATE POLICY "play_comments_public_read" ON public.play_comments
  FOR SELECT USING (
    moderation_status = 'approved'
    OR (auth.uid() IS NOT NULL AND auth.uid() = user_id)
    OR public.is_admin()
  );
CREATE POLICY "play_comments_auth_insert" ON public.play_comments
  FOR INSERT WITH CHECK (auth.uid() IS NOT NULL AND auth.uid() = user_id);
CREATE POLICY "play_comments_admin_write" ON public.play_comments
  FOR ALL USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE POLICY "play_shares_insert" ON public.play_shares
  FOR INSERT WITH CHECK (user_id IS NULL OR auth.uid() = user_id);
CREATE POLICY "play_shares_admin_read" ON public.play_shares
  FOR SELECT USING (public.is_admin());

CREATE POLICY "support_kb_public_read" ON public.support_knowledge_base
  FOR SELECT USING (is_public = true OR public.is_admin());
CREATE POLICY "support_kb_admin_write" ON public.support_knowledge_base
  FOR ALL USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- -----------------------------------------------------------------------------
-- 6. Cart, Orders, Personalizations, Unwrap, Claims & Payments Policies
-- -----------------------------------------------------------------------------
CREATE POLICY "carts_owner_all" ON public.carts
  FOR ALL USING (
    (auth.uid() IS NOT NULL AND auth.uid() = user_id)
    OR (guest_token IS NOT NULL AND guest_token = public.request_header('x-guest-token'))
    OR public.is_admin()
  )
  WITH CHECK (
    (auth.uid() IS NOT NULL AND auth.uid() = user_id)
    OR (guest_token IS NOT NULL AND guest_token = public.request_header('x-guest-token'))
    OR public.is_admin()
  );

CREATE POLICY "cart_items_owner_all" ON public.cart_items
  FOR ALL USING (
    public.is_admin()
    OR EXISTS (
      SELECT 1 FROM public.carts c
      WHERE c.id = cart_items.cart_id
        AND (
          (auth.uid() IS NOT NULL AND c.user_id = auth.uid())
          OR (c.guest_token IS NOT NULL AND c.guest_token = public.request_header('x-guest-token'))
        )
    )
  )
  WITH CHECK (
    public.is_admin()
    OR EXISTS (
      SELECT 1 FROM public.carts c
      WHERE c.id = cart_items.cart_id
        AND (
          (auth.uid() IS NOT NULL AND c.user_id = auth.uid())
          OR (c.guest_token IS NOT NULL AND c.guest_token = public.request_header('x-guest-token'))
        )
    )
  );

CREATE POLICY "orders_owner_read" ON public.orders
  FOR SELECT USING (
    (auth.uid() IS NOT NULL AND auth.uid() = user_id)
    OR (guest_token IS NOT NULL AND guest_token = public.request_header('x-guest-token'))
    OR public.is_admin()
  );
CREATE POLICY "orders_admin_write" ON public.orders
  FOR ALL USING (public.has_staff_role('operations') OR public.has_staff_role('support'))
  WITH CHECK (public.has_staff_role('operations') OR public.has_staff_role('support'));

CREATE POLICY "order_items_owner_read" ON public.order_items
  FOR SELECT USING (
    public.is_admin()
    OR EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.id = order_items.order_id
        AND (
          (auth.uid() IS NOT NULL AND o.user_id = auth.uid())
          OR (o.guest_token IS NOT NULL AND o.guest_token = public.request_header('x-guest-token'))
        )
    )
  );
CREATE POLICY "order_items_admin_write" ON public.order_items
  FOR ALL USING (public.has_staff_role('operations'))
  WITH CHECK (public.has_staff_role('operations'));

CREATE POLICY "gift_personalizations_owner_all" ON public.gift_personalizations
  FOR ALL USING (
    public.is_admin()
    OR EXISTS (
      SELECT 1 FROM public.cart_items ci
      JOIN public.carts c ON c.id = ci.cart_id
      WHERE ci.id = gift_personalizations.cart_item_id
        AND (
          (auth.uid() IS NOT NULL AND c.user_id = auth.uid())
          OR (c.guest_token IS NOT NULL AND c.guest_token = public.request_header('x-guest-token'))
        )
    )
    OR EXISTS (
      SELECT 1 FROM public.order_items oi
      JOIN public.orders o ON o.id = oi.order_id
      WHERE oi.id = gift_personalizations.order_item_id
        AND (
          (auth.uid() IS NOT NULL AND o.user_id = auth.uid())
          OR (o.guest_token IS NOT NULL AND o.guest_token = public.request_header('x-guest-token'))
        )
    )
  )
  WITH CHECK (
    public.is_admin()
    OR EXISTS (
      SELECT 1 FROM public.cart_items ci
      JOIN public.carts c ON c.id = ci.cart_id
      WHERE ci.id = gift_personalizations.cart_item_id
        AND (
          (auth.uid() IS NOT NULL AND c.user_id = auth.uid())
          OR (c.guest_token IS NOT NULL AND c.guest_token = public.request_header('x-guest-token'))
        )
    )
  );

CREATE POLICY "gift_unwrap_cards_scoped_read" ON public.gift_unwrap_cards
  FOR SELECT USING (
    public.is_admin()
    OR token = public.request_header('x-unwrap-token')
    OR EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.id = gift_unwrap_cards.order_id
        AND (
          (auth.uid() IS NOT NULL AND o.user_id = auth.uid())
          OR (o.guest_token IS NOT NULL AND o.guest_token = public.request_header('x-guest-token'))
        )
    )
  );
CREATE POLICY "gift_unwrap_cards_admin_write" ON public.gift_unwrap_cards
  FOR ALL USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE POLICY "gift_claims_scoped_read" ON public.gift_claims
  FOR SELECT USING (
    public.is_admin()
    OR claim_token = public.request_header('x-claim-token')
    OR EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.id = gift_claims.order_id
        AND (
          (auth.uid() IS NOT NULL AND o.user_id = auth.uid())
          OR (o.guest_token IS NOT NULL AND o.guest_token = public.request_header('x-guest-token'))
        )
    )
  );
CREATE POLICY "gift_claims_admin_write" ON public.gift_claims
  FOR ALL USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE POLICY "payments_owner_read" ON public.payments
  FOR SELECT USING (
    public.is_admin()
    OR EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.id = payments.order_id
        AND (
          (auth.uid() IS NOT NULL AND o.user_id = auth.uid())
          OR (o.guest_token IS NOT NULL AND o.guest_token = public.request_header('x-guest-token'))
        )
    )
  );

CREATE POLICY "refunds_owner_read" ON public.refunds
  FOR SELECT USING (
    public.is_admin()
    OR EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.id = refunds.order_id
        AND (auth.uid() IS NOT NULL AND o.user_id = auth.uid())
    )
  );
CREATE POLICY "refunds_admin_write" ON public.refunds
  FOR ALL USING (public.has_staff_role('operations'))
  WITH CHECK (public.has_staff_role('operations'));

CREATE POLICY "shipments_owner_read" ON public.shipments
  FOR SELECT USING (
    public.is_admin()
    OR EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.id = shipments.order_id
        AND (
          (auth.uid() IS NOT NULL AND o.user_id = auth.uid())
          OR (o.guest_token IS NOT NULL AND o.guest_token = public.request_header('x-guest-token'))
        )
    )
  );
CREATE POLICY "shipments_admin_write" ON public.shipments
  FOR ALL USING (public.has_staff_role('operations'))
  WITH CHECK (public.has_staff_role('operations'));

CREATE POLICY "order_status_history_owner_read" ON public.order_status_history
  FOR SELECT USING (
    public.is_admin()
    OR EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.id = order_status_history.order_id
        AND (
          (auth.uid() IS NOT NULL AND o.user_id = auth.uid())
          OR (o.guest_token IS NOT NULL AND o.guest_token = public.request_header('x-guest-token'))
        )
    )
  );
CREATE POLICY "order_status_history_admin_insert" ON public.order_status_history
  FOR INSERT WITH CHECK (public.is_admin());

CREATE POLICY "return_requests_own_read" ON public.return_requests
  FOR SELECT USING (auth.uid() = user_id OR public.is_admin());
CREATE POLICY "return_requests_own_insert" ON public.return_requests
  FOR INSERT WITH CHECK (auth.uid() IS NOT NULL AND auth.uid() = user_id);
CREATE POLICY "return_requests_admin_write" ON public.return_requests
  FOR ALL USING (public.has_staff_role('operations') OR public.has_staff_role('support'))
  WITH CHECK (public.has_staff_role('operations') OR public.has_staff_role('support'));

CREATE POLICY "coupons_admin_only" ON public.coupons
  FOR ALL USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE POLICY "coupon_redemptions_own_read" ON public.coupon_redemptions
  FOR SELECT USING (auth.uid() = user_id OR public.is_admin());

-- -----------------------------------------------------------------------------
-- 7. Support Privacy RLS (Strict Owner-Instruction & Internal-Note Isolation)
-- -----------------------------------------------------------------------------
CREATE POLICY "support_conv_customer_select" ON public.support_conversations
  FOR SELECT USING (
    public.is_admin()
    OR (auth.uid() IS NOT NULL AND customer_id = auth.uid())
    OR (guest_token = public.request_header('x-guest-token'))
  );

CREATE POLICY "support_conv_customer_insert" ON public.support_conversations
  FOR INSERT WITH CHECK (
    public.is_admin()
    OR (auth.uid() IS NOT NULL AND customer_id = auth.uid())
    OR (guest_token = public.request_header('x-guest-token'))
  );

CREATE POLICY "support_conv_admin_all" ON public.support_conversations
  FOR ALL USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE POLICY "support_msg_customer_select" ON public.support_messages
  FOR SELECT USING (
    sender_type IN ('customer', 'ai', 'owner_direct', 'system')
    AND EXISTS (
      SELECT 1 FROM public.support_conversations sc
      WHERE sc.id = support_messages.conversation_id
        AND (
          (auth.uid() IS NOT NULL AND sc.customer_id = auth.uid())
          OR (sc.guest_token = public.request_header('x-guest-token'))
        )
    )
  );

CREATE POLICY "support_msg_customer_insert" ON public.support_messages
  FOR INSERT WITH CHECK (
    sender_type = 'customer'
    AND raw_owner_instruction IS NULL
    AND EXISTS (
      SELECT 1 FROM public.support_conversations sc
      WHERE sc.id = support_messages.conversation_id
        AND (
          (auth.uid() IS NOT NULL AND sc.customer_id = auth.uid())
          OR (sc.guest_token = public.request_header('x-guest-token'))
        )
    )
  );

CREATE POLICY "support_msg_admin_all" ON public.support_messages
  FOR ALL USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE OR REPLACE VIEW public.support_messages_customer_view
WITH (security_invoker = true) AS
SELECT
  id,
  conversation_id,
  sender_type,
  content,
  metadata,
  created_at
FROM public.support_messages
WHERE sender_type IN ('customer', 'ai', 'owner_direct', 'system');

-- -----------------------------------------------------------------------------
-- 8. Admin-Only Operations, AI Studio, Agent Bar & Telegram Policies
-- -----------------------------------------------------------------------------
CREATE POLICY "inventory_tx_admin_read" ON public.inventory_transactions
  FOR SELECT USING (public.is_admin());

CREATE POLICY "stock_reservations_admin_read" ON public.stock_reservations
  FOR SELECT USING (public.is_admin());

CREATE POLICY "payment_webhooks_admin_read" ON public.payment_webhook_events
  FOR SELECT USING (public.has_staff_role('super_admin'));

CREATE POLICY "logistics_webhooks_admin_read" ON public.logistics_webhook_logs
  FOR SELECT USING (public.is_admin());

CREATE POLICY "admin_activity_logs_read" ON public.admin_activity_logs
  FOR SELECT USING (public.is_admin());
CREATE POLICY "admin_activity_logs_insert" ON public.admin_activity_logs
  FOR INSERT WITH CHECK (public.is_admin());

CREATE POLICY "intake_jobs_admin_all" ON public.product_intake_jobs
  FOR ALL USING (public.has_staff_role('catalog_manager') OR public.has_staff_role('operations'))
  WITH CHECK (public.has_staff_role('catalog_manager') OR public.has_staff_role('operations'));

CREATE POLICY "intake_items_admin_all" ON public.product_intake_items
  FOR ALL USING (public.has_staff_role('catalog_manager') OR public.has_staff_role('operations'))
  WITH CHECK (public.has_staff_role('catalog_manager') OR public.has_staff_role('operations'));

CREATE POLICY "ai_usage_ledger_admin_read" ON public.ai_usage_ledger
  FOR SELECT USING (public.is_admin());

CREATE POLICY "admin_automations_admin_all" ON public.admin_automations
  FOR ALL USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE POLICY "admin_automation_runs_admin_all" ON public.admin_automation_runs
  FOR ALL USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE POLICY "admin_automation_snapshots_admin_read" ON public.admin_automation_snapshots
  FOR SELECT USING (public.is_admin());

CREATE POLICY "tg_auth_users_super_admin" ON public.telegram_authorized_users
  FOR ALL USING (public.has_staff_role('super_admin'))
  WITH CHECK (public.has_staff_role('super_admin'));

CREATE POLICY "tg_media_buffer_admin" ON public.telegram_media_buffer
  FOR SELECT USING (public.is_admin());

CREATE POLICY "tg_callback_nonces_admin" ON public.telegram_callback_nonces
  FOR SELECT USING (public.is_admin());

CREATE POLICY "tg_agent_sessions_admin" ON public.telegram_agent_sessions
  FOR SELECT USING (public.is_admin());

CREATE POLICY "tg_escalation_threads_admin" ON public.telegram_escalation_threads
  FOR SELECT USING (public.is_admin());

CREATE POLICY "worker_heartbeats_admin" ON public.worker_heartbeats
  FOR SELECT USING (public.is_admin());

-- -----------------------------------------------------------------------------
-- 9. Supabase Storage Buckets & Object Security Policies
-- -----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  ('personalization-uploads', 'personalization-uploads', false, 5242880, ARRAY['image/jpeg', 'image/png', 'image/webp']),
  ('unwrap-media', 'unwrap-media', false, 26214400, ARRAY['video/mp4', 'video/webm', 'audio/mp4', 'audio/mpeg']),
  ('intake-raw', 'intake-raw', false, 52428800, NULL),
  ('catalog-media', 'catalog-media', true, 10485760, ARRAY['image/jpeg', 'image/png', 'image/webp', 'video/mp4']),
  ('play-videos', 'play-videos', true, 52428800, ARRAY['video/mp4', 'video/webm', 'image/jpeg', 'image/png', 'image/webp']),
  ('review-media', 'review-media', true, 5242880, ARRAY['image/jpeg', 'image/png', 'image/webp'])
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- Private bucket: personalization-uploads (guest/auth upload, admin read; signed URLs via Edge)
CREATE POLICY "personalization_uploads_insert" ON storage.objects
  FOR INSERT TO public
  WITH CHECK (bucket_id = 'personalization-uploads');

CREATE POLICY "personalization_uploads_admin_read" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'personalization-uploads' AND public.is_admin());

-- Private bucket: unwrap-media (signed URLs issued by Edge Functions; admin manage)
CREATE POLICY "unwrap_media_admin_all" ON storage.objects
  FOR ALL TO authenticated
  USING (bucket_id = 'unwrap-media' AND public.is_admin())
  WITH CHECK (bucket_id = 'unwrap-media' AND public.is_admin());

-- Private bucket: intake-raw (strictly admin only)
CREATE POLICY "intake_raw_admin_all" ON storage.objects
  FOR ALL TO authenticated
  USING (bucket_id = 'intake-raw' AND public.is_admin())
  WITH CHECK (bucket_id = 'intake-raw' AND public.is_admin());

-- Public read / admin write buckets: catalog-media, play-videos, review-media
CREATE POLICY "public_media_buckets_read" ON storage.objects
  FOR SELECT TO public
  USING (bucket_id IN ('catalog-media', 'play-videos', 'review-media'));

CREATE POLICY "public_media_buckets_admin_write" ON storage.objects
  FOR ALL TO authenticated
  USING (bucket_id IN ('catalog-media', 'play-videos', 'review-media') AND public.is_admin())
  WITH CHECK (bucket_id IN ('catalog-media', 'play-videos', 'review-media') AND public.is_admin());
