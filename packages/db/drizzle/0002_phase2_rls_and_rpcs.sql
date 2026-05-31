-- Phase 2 RLS + read RPCs.
-- The pipeline writes with the service-role key (bypasses RLS).
-- These policies gate the dashboard (anon key, no Supabase Auth session).
--
-- RLS was applied 2026-05-30 via Supabase SQL editor:
--   ALTER TABLE <t> ENABLE ROW LEVEL SECURITY;
--   CREATE POLICY <t>_sel ON <t> FOR SELECT TO anon, authenticated USING (true);
-- Applied to all 15 data tables (see STATUS.md §11 Phase 2 notes).
--
-- Write policies for parcel_notes, parcel_tags, dd_stages added in Phase 2C.

-- ── latest_rollups() RPC — applied 2026-05-30 via Supabase MCP ────────────
CREATE OR REPLACE FUNCTION public.latest_rollups()
RETURNS TABLE (
  municipio_code text,
  name text,
  priority_tier text,
  scoring_version text,
  viable_parcel_count int,
  median_assessed_per_m2 numeric,
  pop_3mi_avg int,
  median_hh_income_avg numeric,
  aadt_max_corridor int,
  aadt_max_corridor_name text,
  competitor_count int,
  competitors_per_10k_pop numeric,
  median_composite_score smallint,
  top_composite_score smallint,
  attractiveness_score smallint,
  computed_at timestamptz
)
LANGUAGE sql SECURITY INVOKER STABLE AS $$
  SELECT DISTINCT ON (r.municipio_code)
    r.municipio_code,
    m.name,
    m.priority_tier,
    r.scoring_version,
    r.viable_parcel_count,
    r.median_assessed_per_m2,
    r.pop_3mi_avg,
    r.median_hh_income_avg,
    r.aadt_max_corridor,
    r.aadt_max_corridor_name,
    r.competitor_count,
    r.competitors_per_10k_pop,
    r.median_composite_score,
    r.top_composite_score,
    r.attractiveness_score,
    r.computed_at
  FROM public.municipio_rollups r
  JOIN public.municipios m ON m.code = r.municipio_code
  ORDER BY r.municipio_code, r.computed_at DESC;
$$;

GRANT EXECUTE ON FUNCTION public.latest_rollups() TO anon, authenticated;
