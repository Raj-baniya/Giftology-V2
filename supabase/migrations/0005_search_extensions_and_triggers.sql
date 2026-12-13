-- =============================================================================
-- Giftology 2.0 — 0005: pg_trgm Extension, Weighted Search Vector,
--                       Reusable set_updated_at() Triggers & Core RPCs
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Extensions & Full-Text / Trigram GIN Indexes
-- -----------------------------------------------------------------------------
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE INDEX IF NOT EXISTS idx_products_search_vector_gin
  ON public.products USING GIN (search_vector);

CREATE INDEX IF NOT EXISTS idx_products_title_trgm_gin
  ON public.products USING GIN (title gin_trgm_ops);

-- -----------------------------------------------------------------------------
-- 2. Reusable set_updated_at() Trigger Across Mutable Tables
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DO $$
DECLARE
  v_table TEXT;
  v_tables TEXT[] := ARRAY[
    'profiles',
    'products',
    'product_variants',
    'orders',
    'settings',
    'collections',
    'carts',
    'cart_items',
    'gift_personalizations',
    'gift_reminders',
    'delivery_addresses',
    'payments',
    'shipments',
    'return_requests',
    'coupons',
    'product_intake_jobs',
    'product_intake_items',
    'admin_automations',
    'support_conversations',
    'support_knowledge_base'
  ];
BEGIN
  FOREACH v_table IN ARRAY v_tables LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_%I_set_updated_at ON public.%I;', v_table, v_table);
    EXECUTE format(
      'CREATE TRIGGER trg_%I_set_updated_at BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();',
      v_table, v_table
    );
  END LOOP;
END $$;

-- -----------------------------------------------------------------------------
-- 3. Weighted Search Vector Triggers (Products & Support Knowledge Base)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_products_search_vector_update()
RETURNS TRIGGER
LANGUAGE plpgsql AS $$
BEGIN
  NEW.search_vector :=
    setweight(to_tsvector('english', coalesce(NEW.title, '')), 'A') ||
    setweight(to_tsvector('english', coalesce(NEW.short_description, '')), 'B') ||
    setweight(to_tsvector('english', coalesce(NEW.seo_title, '')), 'B') ||
    setweight(to_tsvector('english', coalesce(NEW.seo_description, '')), 'C');
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_products_search_vector ON public.products;
CREATE TRIGGER trg_products_search_vector
  BEFORE INSERT OR UPDATE OF title, short_description, seo_title, seo_description
  ON public.products
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_products_search_vector_update();

CREATE OR REPLACE FUNCTION public.fn_support_kb_search_vector_update()
RETURNS TRIGGER
LANGUAGE plpgsql AS $$
BEGIN
  NEW.search_vector :=
    setweight(to_tsvector('english', coalesce(NEW.title, '')), 'A') ||
    setweight(to_tsvector('english', coalesce(NEW.content, '')), 'B');
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_support_kb_search_vector ON public.support_knowledge_base;
CREATE TRIGGER trg_support_kb_search_vector
  BEFORE INSERT OR UPDATE OF title, content
  ON public.support_knowledge_base
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_support_kb_search_vector_update();

-- -----------------------------------------------------------------------------
-- 4. Gift Finder Discovery RPC (Always-Available Policy Aware)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.recommend_gifts(
  p_recipient_slug VARCHAR DEFAULT NULL,
  p_occasion_slug  VARCHAR DEFAULT NULL,
  p_interest_slugs VARCHAR[] DEFAULT '{}',
  p_min_price      NUMERIC DEFAULT 0,
  p_max_price      NUMERIC DEFAULT 1000000,
  p_urgency_days   INT DEFAULT NULL,
  p_limit_count    INT DEFAULT 24,
  p_offset_count   INT DEFAULT 0
)
RETURNS TABLE (
  product_id UUID,
  title TEXT,
  slug TEXT,
  base_price NUMERIC,
  primary_image_url TEXT,
  match_score NUMERIC,
  fit_reason TEXT
)
LANGUAGE plpgsql STABLE AS $$
BEGIN
  RETURN QUERY
  WITH available_variants AS (
    SELECT
      pv.product_id,
      MIN(pv.price) AS min_price
    FROM public.product_variants pv
    WHERE pv.is_available = true
      AND (pv.track_inventory = false OR (pv.stock_quantity - pv.reserved_quantity) > 0)
    GROUP BY pv.product_id
  ),
  primary_media AS (
    SELECT DISTINCT ON (pm.product_id)
      pm.product_id,
      pm.url AS image_url
    FROM public.product_media pm
    WHERE pm.is_primary = true
    ORDER BY pm.product_id, pm.sort_order ASC
  ),
  matched_products AS (
    SELECT
      p.id,
      p.title,
      p.slug,
      av.min_price AS base_price,
      pm.image_url AS primary_image_url,
      p.delivery_sla_days,
      COALESCE(SUM(pgt.relevance_weight), 1.0) AS tag_weight,
      CASE
        WHEN p_occasion_slug IS NOT NULL AND EXISTS (
          SELECT 1 FROM public.product_gift_tags t
          JOIN public.gift_tags gt_occ ON t.tag_id = gt_occ.id
          WHERE t.product_id = p.id AND gt_occ.slug = p_occasion_slug
        ) THEN 'Perfect for ' || REPLACE(INITCAP(p_occasion_slug), '-', ' ')
        WHEN COALESCE(array_length(p_interest_slugs, 1), 0) > 0 AND EXISTS (
          SELECT 1 FROM public.product_gift_tags t
          JOIN public.gift_tags gt_int ON t.tag_id = gt_int.id
          WHERE t.product_id = p.id AND gt_int.slug = ANY(p_interest_slugs)
        ) THEN 'Matches selected lifestyle interests'
        ELSE 'Top recommendation for this price range'
      END AS fit_label
    FROM public.products p
    JOIN available_variants av ON p.id = av.product_id
    LEFT JOIN primary_media pm ON p.id = pm.product_id
    LEFT JOIN public.product_gift_tags pgt ON p.id = pgt.product_id
    WHERE p.status = 'active'
      AND av.min_price BETWEEN p_min_price AND p_max_price
      AND (p_urgency_days IS NULL OR p.delivery_sla_days <= p_urgency_days)
      AND (
        p_recipient_slug IS NULL OR EXISTS (
          SELECT 1 FROM public.product_gift_tags t
          JOIN public.gift_tags gt_rec ON t.tag_id = gt_rec.id
          WHERE t.product_id = p.id AND gt_rec.slug = p_recipient_slug
        )
      )
    GROUP BY p.id, p.title, p.slug, av.min_price, pm.image_url, p.delivery_sla_days
  )
  SELECT
    mp.id AS product_id,
    mp.title,
    mp.slug,
    mp.base_price,
    mp.primary_image_url,
    (mp.tag_weight * 10.0 + (1000.0 / (mp.delivery_sla_days + 1))) AS match_score,
    mp.fit_label AS fit_reason
  FROM matched_products mp
  ORDER BY match_score DESC
  LIMIT p_limit_count OFFSET p_offset_count;
END;
$$;

-- -----------------------------------------------------------------------------
-- 5. Phase 5B Intake Deduplication & Phase 5D Nonce Consumption RPCs
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.check_duplicate_intake_hashes(p_hashes TEXT[])
RETURNS TABLE (
  intake_item_id UUID,
  committed_product_id UUID,
  matched_hash TEXT
)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public AS $$
  SELECT pii.id AS intake_item_id, pii.committed_product_id, h AS matched_hash
  FROM public.product_intake_items pii,
       LATERAL unnest(pii.source_hashes) AS h
  WHERE h = ANY(p_hashes)
    AND pii.review_status NOT IN ('skipped', 'archived');
$$;

REVOKE ALL ON FUNCTION public.check_duplicate_intake_hashes(TEXT[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.check_duplicate_intake_hashes(TEXT[]) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.consume_telegram_nonce(
  p_nonce UUID,
  p_user_id BIGINT
)
RETURNS TABLE (valid BOOLEAN, payload JSONB, action_type VARCHAR)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public AS $$
DECLARE
  v_row public.telegram_callback_nonces%ROWTYPE;
BEGIN
  SELECT * INTO v_row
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
