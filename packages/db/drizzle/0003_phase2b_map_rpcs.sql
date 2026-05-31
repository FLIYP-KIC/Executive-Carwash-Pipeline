-- Phase 2B map/detail RPCs — applied 2026-05-30 via Supabase MCP.
-- All SECURITY INVOKER (RLS USING(true) applies). GeoJSON via ST_AsGeoJSON.

-- ── parcels_geojson: filtered FeatureCollection (polygons + latest score) ──
CREATE OR REPLACE FUNCTION public.parcels_geojson(
  p_municipios text[] DEFAULT '{}',
  p_lot_tiers text[] DEFAULT '{}',
  p_zoning text[] DEFAULT '{}',
  p_min_composite int DEFAULT 0,
  p_max_composite int DEFAULT 100,
  p_has_listing boolean DEFAULT false,
  p_tax_delinquent boolean DEFAULT false
)
RETURNS json LANGUAGE sql SECURITY INVOKER STABLE AS $$
  WITH latest AS (
    SELECT DISTINCT ON (catastro)
      catastro, composite_score, lot_score, traffic_score, demographics_score,
      competition_score, availability_score, has_active_listing, scored_at
    FROM public.scores
    ORDER BY catastro, scored_at DESC
  )
  SELECT json_build_object(
    'type', 'FeatureCollection',
    'features', COALESCE(json_agg(json_build_object(
      'type', 'Feature',
      'geometry', ST_AsGeoJSON(p.geom)::json,
      'properties', json_build_object(
        'catastro', p.catastro,
        'municipio_code', p.municipio_code,
        'lot_tier', p.lot_tier,
        'area_acres', p.area_acres,
        'zoning_code', p.zoning_code,
        'assessed_per_m2', p.assessed_per_m2,
        'tax_status', p.tax_status,
        'composite_score', l.composite_score,
        'lot_score', l.lot_score,
        'traffic_score', l.traffic_score,
        'demographics_score', l.demographics_score,
        'competition_score', l.competition_score,
        'availability_score', l.availability_score,
        'has_active_listing', COALESCE(l.has_active_listing, false)
      )
    )), '[]'::json)
  )
  FROM public.parcels p
  LEFT JOIN latest l ON l.catastro = p.catastro
  WHERE p.is_active
    AND (cardinality(p_municipios) = 0 OR p.municipio_code = ANY(p_municipios))
    AND (cardinality(p_lot_tiers) = 0 OR p.lot_tier = ANY(p_lot_tiers))
    AND (cardinality(p_zoning) = 0 OR p.zoning_code = ANY(p_zoning))
    AND (NOT p_tax_delinquent OR p.tax_status = 'delinquent')
    AND (NOT p_has_listing OR COALESCE(l.has_active_listing, false))
    AND COALESCE(l.composite_score, 0) BETWEEN p_min_composite AND p_max_composite;
$$;

GRANT EXECUTE ON FUNCTION public.parcels_geojson(text[], text[], text[], int, int, boolean, boolean) TO anon, authenticated;

-- ── competitors_geojson: all competitor points ────────────────────────────
CREATE OR REPLACE FUNCTION public.competitors_geojson(p_bbox_only boolean DEFAULT false)
RETURNS json LANGUAGE sql SECURITY INVOKER STABLE AS $$
  SELECT json_build_object(
    'type', 'FeatureCollection',
    'features', COALESCE(json_agg(json_build_object(
      'type', 'Feature',
      'geometry', ST_AsGeoJSON(c.location)::json,
      'properties', json_build_object(
        'id', c.id,
        'name', c.name,
        'type', c.type,
        'rating', c.rating
      )
    )), '[]'::json)
  )
  FROM public.competitors c;
$$;

-- ── traffic_geojson: all traffic segment lines ────────────────────────────
CREATE OR REPLACE FUNCTION public.traffic_geojson()
RETURNS json LANGUAGE sql SECURITY INVOKER STABLE AS $$
  SELECT json_build_object(
    'type', 'FeatureCollection',
    'features', COALESCE(json_agg(json_build_object(
      'type', 'Feature',
      'geometry', ST_AsGeoJSON(t.geom)::json,
      'properties', json_build_object(
        'id', t.id,
        'road_name', t.road_name,
        'aadt', t.aadt,
        'road_class', t.road_class,
        'source', t.source
      )
    )), '[]'::json)
  )
  FROM public.traffic_segments t;
$$;

GRANT EXECUTE ON FUNCTION public.competitors_geojson(boolean) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.traffic_geojson() TO anon, authenticated;

-- ── parcel_detail: one parcel + latest score + market counts ──────────────
CREATE OR REPLACE FUNCTION public.parcel_detail(p_catastro text)
RETURNS json LANGUAGE sql SECURITY INVOKER STABLE AS $$
  WITH latest AS (
    SELECT * FROM public.scores
    WHERE catastro = p_catastro
    ORDER BY scored_at DESC
    LIMIT 1
  )
  SELECT json_build_object(
    'parcel', json_build_object(
      'catastro', p.catastro,
      'municipio_code', p.municipio_code,
      'lot_tier', p.lot_tier,
      'area_m2', p.area_m2,
      'area_acres', p.area_acres,
      'zoning_code', p.zoning_code,
      'zoning_source', p.zoning_source,
      'owner_name', p.owner_name,
      'owner_type', p.owner_type,
      'assessed_value', p.assessed_value,
      'assessed_per_m2', p.assessed_per_m2,
      'tax_status', p.tax_status,
      'address_street', p.address_street,
      'geometry', ST_AsGeoJSON(p.geom)::json,
      'centroid', ST_AsGeoJSON(p.centroid)::json
    ),
    'score', (SELECT row_to_json(latest) FROM latest),
    'listing_count', (SELECT count(*) FROM public.listings WHERE matched_catastro = p_catastro),
    'auction_count', (SELECT count(*) FROM public.auction_events WHERE matched_catastro = p_catastro)
  )
  FROM public.parcels p
  WHERE p.catastro = p_catastro;
$$;

GRANT EXECUTE ON FUNCTION public.parcel_detail(text) TO anon, authenticated;
