-- Adds effective occupancy + a hide-developed filter to parcels_geojson. Apply via Supabase MCP.
CREATE OR REPLACE FUNCTION public.parcels_geojson(
  p_municipios text[] DEFAULT '{}',
  p_lot_tiers text[] DEFAULT '{}',
  p_zoning text[] DEFAULT '{}',
  p_min_composite int DEFAULT 0,
  p_max_composite int DEFAULT 100,
  p_has_listing boolean DEFAULT false,
  p_tax_delinquent boolean DEFAULT false,
  p_hide_developed boolean DEFAULT false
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
        'has_active_listing', COALESCE(l.has_active_listing, false),
        'occupancy_status', COALESCE(o.override_status, o.occupancy_status),
        'occupancy_confidence', o.confidence
      )
    )), '[]'::json)
  )
  FROM public.parcels p
  LEFT JOIN latest l ON l.catastro = p.catastro
  LEFT JOIN public.parcel_occupancy o ON o.catastro = p.catastro
  WHERE p.is_active
    AND (cardinality(p_municipios) = 0 OR p.municipio_code = ANY(p_municipios))
    AND (cardinality(p_lot_tiers) = 0 OR p.lot_tier = ANY(p_lot_tiers))
    AND (cardinality(p_zoning) = 0 OR p.zoning_code = ANY(p_zoning))
    AND (NOT p_tax_delinquent OR p.tax_status = 'delinquent')
    AND (NOT p_has_listing OR COALESCE(l.has_active_listing, false))
    AND COALESCE(l.composite_score, 0) BETWEEN p_min_composite AND p_max_composite
    AND (NOT p_hide_developed OR COALESCE(o.override_status, o.occupancy_status) IS DISTINCT FROM 'developed');
$$;
GRANT EXECUTE ON FUNCTION public.parcels_geojson(text[], text[], text[], int, int, boolean, boolean, boolean) TO anon, authenticated;