-- =============================================================================
-- Giftology 2.0 — 0007: Align recommend_gifts RPC with Phase 3 Gift Finder UI
-- Adds compare_at_price, packaging_preview_url, is_personalizable,
-- same_day_eligible, delivery_sla_days, and media_type-aware media selection.
-- =============================================================================

DROP FUNCTION IF EXISTS public.recommend_gifts(VARCHAR, VARCHAR, VARCHAR[], NUMERIC, NUMERIC, INT, INT, INT);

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
  compare_at_price NUMERIC,
  primary_image_url TEXT,
  packaging_preview_url TEXT,
  is_personalizable BOOLEAN,
  same_day_eligible BOOLEAN,
  delivery_sla_days INTEGER,
  match_score NUMERIC,
  fit_reason TEXT
)
LANGUAGE plpgsql
STABLE
SET search_path = public
AS $$
DECLARE
  v_recipient_slug TEXT := NULLIF(BTRIM(COALESCE(p_recipient_slug, '')), '');
  v_occasion_slug  TEXT := NULLIF(BTRIM(COALESCE(p_occasion_slug, '')), '');
  v_interest_slugs TEXT[] := COALESCE(p_interest_slugs, ARRAY[]::TEXT[]);
  v_min_price      NUMERIC := GREATEST(COALESCE(p_min_price, 0), 0);
  v_max_price      NUMERIC := COALESCE(p_max_price, 1000000);
  v_limit          INT := LEAST(GREATEST(COALESCE(p_limit_count, 24), 1), 60);
  v_offset         INT := GREATEST(COALESCE(p_offset_count, 0), 0);
BEGIN
  RETURN QUERY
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
      pm.url AS image_url
    FROM public.product_media pm
    WHERE pm.media_type = 'image'
    ORDER BY pm.product_id, pm.is_primary DESC, pm.sort_order ASC, pm.created_at ASC
  ),
  packaging_media AS (
    SELECT DISTINCT ON (pm.product_id)
      pm.product_id,
      pm.url
    FROM public.product_media pm
    WHERE pm.media_type = 'packaging_preview'
    ORDER BY pm.product_id, pm.is_primary DESC, pm.sort_order ASC, pm.created_at ASC
  ),
  matched_products AS (
    SELECT
      p.id,
      p.title,
      p.slug,
      av.min_price AS base_price,
      av.compare_at_price,
      pm.image_url AS primary_image_url,
      COALESCE(p.gift_box_preview_url, pkg.url) AS packaging_preview_url,
      p.is_personalizable,
      p.same_day_eligible,
      p.delivery_sla_days,
      p.is_featured,
      p.created_at,
      COALESCE(
        SUM(
          CASE
            WHEN (v_occasion_slug IS NOT NULL AND gt.slug = v_occasion_slug)
              OR (COALESCE(array_length(v_interest_slugs, 1), 0) > 0 AND gt.slug = ANY(v_interest_slugs))
              OR (v_recipient_slug IS NOT NULL AND gt.slug = v_recipient_slug)
            THEN pgt.relevance_weight * 3.0
            ELSE pgt.relevance_weight * 0.5
          END
        ),
        1.0
      )::NUMERIC AS tag_weight,
      CASE
        WHEN v_occasion_slug IS NOT NULL AND EXISTS (
          SELECT 1
          FROM public.product_gift_tags t
          JOIN public.gift_tags gt_occ ON t.tag_id = gt_occ.id
          WHERE t.product_id = p.id
            AND gt_occ.is_active = true
            AND gt_occ.slug = v_occasion_slug
        ) THEN 'Perfect for ' || REPLACE(INITCAP(v_occasion_slug), '-', ' ')
        WHEN COALESCE(array_length(v_interest_slugs, 1), 0) > 0 AND EXISTS (
          SELECT 1
          FROM public.product_gift_tags t
          JOIN public.gift_tags gt_int ON t.tag_id = gt_int.id
          WHERE t.product_id = p.id
            AND gt_int.is_active = true
            AND gt_int.slug = ANY(v_interest_slugs)
        ) THEN 'Matches selected lifestyle interests'
        WHEN v_recipient_slug IS NOT NULL AND EXISTS (
          SELECT 1
          FROM public.product_gift_tags t
          JOIN public.gift_tags gt_rec ON t.tag_id = gt_rec.id
          WHERE t.product_id = p.id
            AND gt_rec.is_active = true
            AND gt_rec.slug = v_recipient_slug
        ) THEN 'Thoughtful pick for ' || REPLACE(INITCAP(v_recipient_slug), '-', ' ')
        WHEN p_urgency_days IS NOT NULL AND p.same_day_eligible THEN 'Ready for fast dispatch'
        ELSE 'Top recommendation for this price range'
      END AS fit_label
    FROM public.products p
    JOIN available_variants av ON p.id = av.product_id
    LEFT JOIN primary_media pm ON p.id = pm.product_id
    LEFT JOIN packaging_media pkg ON p.id = pkg.product_id
    LEFT JOIN public.product_gift_tags pgt ON p.id = pgt.product_id
    LEFT JOIN public.gift_tags gt ON pgt.tag_id = gt.id AND gt.is_active = true
    WHERE p.status = 'active'
      AND av.min_price BETWEEN v_min_price AND v_max_price
      AND (p_urgency_days IS NULL OR p.delivery_sla_days <= p_urgency_days)
      AND (
        v_recipient_slug IS NULL
        OR EXISTS (
          SELECT 1
          FROM public.product_gift_tags t
          JOIN public.gift_tags gt_rec ON t.tag_id = gt_rec.id
          WHERE t.product_id = p.id
            AND gt_rec.is_active = true
            AND gt_rec.slug = v_recipient_slug
        )
      )
    GROUP BY
      p.id,
      p.title,
      p.slug,
      av.min_price,
      av.compare_at_price,
      pm.image_url,
      COALESCE(p.gift_box_preview_url, pkg.url),
      p.is_personalizable,
      p.same_day_eligible,
      p.delivery_sla_days,
      p.is_featured,
      p.created_at
  )
  SELECT
    mp.id AS product_id,
    mp.title::TEXT,
    mp.slug::TEXT,
    mp.base_price::NUMERIC,
    mp.compare_at_price::NUMERIC,
    mp.primary_image_url::TEXT,
    mp.packaging_preview_url::TEXT,
    mp.is_personalizable::BOOLEAN,
    mp.same_day_eligible::BOOLEAN,
    mp.delivery_sla_days::INTEGER,
    (
      mp.tag_weight * 10.0
      + (1000.0 / (mp.delivery_sla_days + 1))
      + CASE WHEN mp.is_featured THEN 5.0 ELSE 0.0 END
    )::NUMERIC AS match_score,
    mp.fit_label::TEXT AS fit_reason
  FROM matched_products mp
  ORDER BY match_score DESC, mp.same_day_eligible DESC, mp.created_at DESC
  LIMIT v_limit
  OFFSET v_offset;
END;
$$;

REVOKE ALL ON FUNCTION public.recommend_gifts(VARCHAR, VARCHAR, VARCHAR[], NUMERIC, NUMERIC, INT, INT, INT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.recommend_gifts(VARCHAR, VARCHAR, VARCHAR[], NUMERIC, NUMERIC, INT, INT, INT) TO anon, authenticated, service_role;
