-- =============================================================================
-- Giftology 2.0 — 0006: Zero-Dead-End PostgreSQL Intent Search RPC
-- =============================================================================

-- Supporting trigram GIN indexes for collections and gift tags
CREATE INDEX IF NOT EXISTS idx_collections_title_trgm_gin
  ON public.collections USING GIN (title gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_gift_tags_label_trgm_gin
  ON public.gift_tags USING GIN (label gin_trgm_ops);

-- -----------------------------------------------------------------------------
-- Intent Search RPC
-- Combines weighted full-text search (search_vector), pg_trgm similarity (>= 0.3),
-- gift tag / collection matching, Always-Available Stock filtering, and
-- zero-dead-end recovery (did_you_mean + top 4 trending_fallback).
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.search_catalog_intent(
  p_query     TEXT,
  p_max_price NUMERIC DEFAULT NULL,
  p_min_price NUMERIC DEFAULT NULL,
  p_limit     INT DEFAULT 12
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_raw_trimmed       TEXT := NULLIF(BTRIM(COALESCE(p_query, '')), '');
  v_effective_query   TEXT;
  v_escaped_like      TEXT;
  v_slug_like         TEXT;
  v_tsquery           TSQUERY;
  v_has_price_filter  BOOLEAN := (p_min_price IS NOT NULL OR p_max_price IS NOT NULL);
  v_limit             INT := LEAST(GREATEST(COALESCE(p_limit, 12), 1), 48);
  v_products          JSONB := '[]'::jsonb;
  v_collections       JSONB := '[]'::jsonb;
  v_tags              JSONB := '[]'::jsonb;
  v_did_you_mean      TEXT := NULL;
  v_trending_fallback JSONB := '[]'::jsonb;
BEGIN
  -- Treat standalone generic nouns ("gift", "gifts", "present", "presents") as
  -- broad intent when a price filter is already active.
  IF v_raw_trimmed IS NOT NULL
     AND v_has_price_filter
     AND lower(v_raw_trimmed) IN ('gift', 'gifts', 'present', 'presents', 'hamper', 'hampers')
  THEN
    IF lower(v_raw_trimmed) IN ('hamper', 'hampers') THEN
      v_effective_query := v_raw_trimmed;
    ELSE
      v_effective_query := NULL;
    END IF;
  ELSE
    v_effective_query := v_raw_trimmed;
  END IF;

  IF v_effective_query IS NOT NULL THEN
    v_escaped_like := regexp_replace(v_effective_query, '([%_\\])', '\\\1', 'g');
    v_slug_like := regexp_replace(lower(v_escaped_like), '\s+', '-', 'g');
    v_tsquery := websearch_to_tsquery('english', v_effective_query);
  END IF;

  -- 1. Matching active products with available variants
  WITH available_variants AS (
    SELECT DISTINCT ON (pv.product_id)
      pv.product_id,
      pv.price AS min_price,
      pv.compare_at_price
    FROM public.product_variants pv
    WHERE pv.is_available = true
      AND (pv.track_inventory = false OR (pv.stock_quantity - pv.reserved_quantity) > 0)
    ORDER BY pv.product_id, pv.price ASC, pv.created_at ASC
  ),
  primary_media AS (
    SELECT DISTINCT ON (pm.product_id)
      pm.product_id,
      pm.url AS primary_image_url
    FROM public.product_media pm
    WHERE pm.media_type = 'image'
    ORDER BY pm.product_id, pm.is_primary DESC, pm.sort_order ASC, pm.created_at ASC
  ),
  scored_products AS (
    SELECT
      p.id,
      p.title,
      p.slug,
      av.min_price,
      av.compare_at_price,
      pm.primary_image_url,
      p.same_day_eligible,
      p.is_personalizable,
      p.delivery_sla_days,
      (
        CASE
          WHEN v_tsquery IS NOT NULL AND p.search_vector @@ v_tsquery
            THEN ts_rank_cd(p.search_vector, v_tsquery) * 10.0
          ELSE 0.0
        END
        + CASE
          WHEN v_effective_query IS NOT NULL
            THEN GREATEST(similarity(p.title, v_effective_query), 0.0) * 5.0
          ELSE 0.0
        END
        + CASE
          WHEN v_effective_query IS NOT NULL AND p.title ILIKE ('%' || v_escaped_like || '%') ESCAPE '\'
            THEN 3.0
          ELSE 0.0
        END
        + CASE
          WHEN p.is_featured THEN 0.5
          ELSE 0.0
        END
      ) AS match_score,
      p.created_at
    FROM public.products p
    JOIN available_variants av ON av.product_id = p.id
    LEFT JOIN primary_media pm ON pm.product_id = p.id
    WHERE p.status = 'active'
      AND (p_min_price IS NULL OR av.min_price >= p_min_price)
      AND (p_max_price IS NULL OR av.min_price <= p_max_price)
      AND (
        (v_effective_query IS NULL AND v_has_price_filter)
        OR (
          v_effective_query IS NOT NULL
          AND (
            (v_tsquery IS NOT NULL AND p.search_vector @@ v_tsquery)
            OR similarity(p.title, v_effective_query) >= 0.3
            OR p.title ILIKE ('%' || v_escaped_like || '%') ESCAPE '\'
            OR EXISTS (
              SELECT 1
              FROM public.product_gift_tags pgt
              JOIN public.gift_tags gt ON gt.id = pgt.tag_id
              WHERE pgt.product_id = p.id
                AND gt.is_active = true
                AND (
                  gt.label ILIKE ('%' || v_escaped_like || '%') ESCAPE '\'
                  OR gt.slug ILIKE ('%' || v_slug_like || '%') ESCAPE '\'
                  OR similarity(gt.label, v_effective_query) >= 0.3
                )
            )
          )
        )
      )
    ORDER BY match_score DESC, p.same_day_eligible DESC, p.delivery_sla_days ASC, p.created_at DESC
    LIMIT v_limit
  )
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', sp.id,
        'title', sp.title,
        'slug', sp.slug,
        'min_price', sp.min_price,
        'compare_at_price', sp.compare_at_price,
        'primary_image_url', sp.primary_image_url,
        'same_day_eligible', sp.same_day_eligible,
        'is_personalizable', sp.is_personalizable,
        'delivery_sla_days', sp.delivery_sla_days
      )
      ORDER BY sp.match_score DESC, sp.same_day_eligible DESC, sp.delivery_sla_days ASC, sp.created_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_products
  FROM scored_products sp;

  -- 2. Matching active collections (only when query text is present)
  IF v_raw_trimmed IS NOT NULL THEN
    WITH matched_collections AS (
      SELECT
        c.id,
        c.slug,
        c.title,
        c.subtitle,
        c.banner_url,
        c.collection_type,
        GREATEST(
          similarity(c.title, v_raw_trimmed),
          CASE WHEN c.title ILIKE ('%' || regexp_replace(v_raw_trimmed, '([%_\\])', '\\\1', 'g') || '%') ESCAPE '\' THEN 0.85 ELSE 0.0 END
        ) AS score
      FROM public.collections c
      WHERE c.is_active = true
        AND (c.starts_at IS NULL OR c.starts_at <= now())
        AND (c.ends_at IS NULL OR c.ends_at >= now())
        AND (
          c.title ILIKE ('%' || regexp_replace(v_raw_trimmed, '([%_\\])', '\\\1', 'g') || '%') ESCAPE '\'
          OR COALESCE(c.subtitle, '') ILIKE ('%' || regexp_replace(v_raw_trimmed, '([%_\\])', '\\\1', 'g') || '%') ESCAPE '\'
          OR similarity(c.title, v_raw_trimmed) >= 0.3
        )
      ORDER BY score DESC, c.created_at DESC
      LIMIT 6
    )
    SELECT COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'id', mc.id,
          'slug', mc.slug,
          'title', mc.title,
          'subtitle', mc.subtitle,
          'banner_url', mc.banner_url,
          'collection_type', mc.collection_type
        )
        ORDER BY mc.score DESC
      ),
      '[]'::jsonb
    )
    INTO v_collections
    FROM matched_collections mc;

    -- 3. Matching active gift tags (Intents & Occasions)
    WITH matched_tags AS (
      SELECT
        gt.id,
        gt.slug,
        gt.label,
        gt.group_type,
        gt.icon,
        GREATEST(
          similarity(gt.label, v_raw_trimmed),
          CASE WHEN gt.label ILIKE ('%' || regexp_replace(v_raw_trimmed, '([%_\\])', '\\\1', 'g') || '%') ESCAPE '\' THEN 0.85 ELSE 0.0 END
        ) AS score
      FROM public.gift_tags gt
      WHERE gt.is_active = true
        AND (
          gt.label ILIKE ('%' || regexp_replace(v_raw_trimmed, '([%_\\])', '\\\1', 'g') || '%') ESCAPE '\'
          OR gt.slug ILIKE ('%' || regexp_replace(lower(regexp_replace(v_raw_trimmed, '([%_\\])', '\\\1', 'g')), '\s+', '-', 'g') || '%') ESCAPE '\'
          OR similarity(gt.label, v_raw_trimmed) >= 0.3
        )
      ORDER BY score DESC, gt.sort_order ASC
      LIMIT 8
    )
    SELECT COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'id', mt.id,
          'slug', mt.slug,
          'label', mt.label,
          'group_type', mt.group_type,
          'icon', mt.icon
        )
        ORDER BY mt.score DESC
      ),
      '[]'::jsonb
    )
    INTO v_tags
    FROM matched_tags mt;
  END IF;

  -- 4. Zero-Result Recovery Protocol: did_you_mean + top 4 trending_fallback
  IF COALESCE(jsonb_array_length(v_products), 0) = 0 THEN
    IF v_raw_trimmed IS NOT NULL THEN
      SELECT suggestion
      INTO v_did_you_mean
      FROM (
        SELECT
          p.title AS suggestion,
          similarity(p.title, v_raw_trimmed) AS sim
        FROM public.products p
        WHERE p.status = 'active'
          AND EXISTS (
            SELECT 1 FROM public.product_variants pv
            WHERE pv.product_id = p.id
              AND pv.is_available = true
              AND (pv.track_inventory = false OR (pv.stock_quantity - pv.reserved_quantity) > 0)
          )
          AND similarity(p.title, v_raw_trimmed) >= 0.15

        UNION ALL

        SELECT
          gt.label AS suggestion,
          similarity(gt.label, v_raw_trimmed) AS sim
        FROM public.gift_tags gt
        WHERE gt.is_active = true
          AND similarity(gt.label, v_raw_trimmed) >= 0.15
      ) candidates
      WHERE lower(candidates.suggestion) <> lower(v_raw_trimmed)
      ORDER BY candidates.sim DESC
      LIMIT 1;
    END IF;

    WITH available_variants AS (
      SELECT DISTINCT ON (pv.product_id)
        pv.product_id,
        pv.price AS min_price,
        pv.compare_at_price
      FROM public.product_variants pv
      WHERE pv.is_available = true
        AND (pv.track_inventory = false OR (pv.stock_quantity - pv.reserved_quantity) > 0)
      ORDER BY pv.product_id, pv.price ASC, pv.created_at ASC
    ),
    primary_media AS (
      SELECT DISTINCT ON (pm.product_id)
        pm.product_id,
        pm.url AS primary_image_url
      FROM public.product_media pm
      WHERE pm.media_type = 'image'
      ORDER BY pm.product_id, pm.is_primary DESC, pm.sort_order ASC, pm.created_at ASC
    ),
    trending AS (
      SELECT
        p.id,
        p.title,
        p.slug,
        av.min_price,
        av.compare_at_price,
        pm.primary_image_url,
        p.same_day_eligible,
        p.is_personalizable,
        p.delivery_sla_days,
        p.is_featured,
        p.created_at
      FROM public.products p
      JOIN available_variants av ON av.product_id = p.id
      LEFT JOIN primary_media pm ON pm.product_id = p.id
      WHERE p.status = 'active'
      ORDER BY p.is_featured DESC, p.same_day_eligible DESC, p.created_at DESC
      LIMIT 4
    )
    SELECT COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'id', tr.id,
          'title', tr.title,
          'slug', tr.slug,
          'min_price', tr.min_price,
          'compare_at_price', tr.compare_at_price,
          'primary_image_url', tr.primary_image_url,
          'same_day_eligible', tr.same_day_eligible,
          'is_personalizable', tr.is_personalizable,
          'delivery_sla_days', tr.delivery_sla_days
        )
        ORDER BY tr.is_featured DESC, tr.same_day_eligible DESC, tr.created_at DESC
      ),
      '[]'::jsonb
    )
    INTO v_trending_fallback
    FROM trending tr;
  END IF;

  RETURN jsonb_build_object(
    'products', v_products,
    'collections', v_collections,
    'tags', v_tags,
    'did_you_mean', v_did_you_mean,
    'trending_fallback', v_trending_fallback
  );
END;
$$;

REVOKE ALL ON FUNCTION public.search_catalog_intent(TEXT, NUMERIC, NUMERIC, INT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.search_catalog_intent(TEXT, NUMERIC, NUMERIC, INT) TO anon, authenticated, service_role;
