-- Phase 2D admin: scrape_runs_summary RPC + team_members write RLS.
-- Applied 2026-05-31 via Supabase MCP. SECURITY INVOKER (RLS USING(true) applies).
-- team_members already has an anon SELECT policy from Phase 2A.

-- ── Latest run per pipeline + age in hours ─────────────────────────────────
CREATE OR REPLACE FUNCTION public.scrape_runs_summary()
RETURNS TABLE (
  pipeline_name text,
  status text,
  records_in int,
  records_changed int,
  records_failed int,
  started_at timestamptz,
  finished_at timestamptz,
  age_hours numeric
)
LANGUAGE sql SECURITY INVOKER STABLE AS $$
  SELECT DISTINCT ON (s.pipeline_name)
    s.pipeline_name, s.status, s.records_in, s.records_changed, s.records_failed,
    s.started_at, s.finished_at,
    round(extract(epoch from (now() - s.started_at)) / 3600.0, 1) AS age_hours
  FROM public.scrape_runs s
  ORDER BY s.pipeline_name, s.started_at DESC;
$$;
GRANT EXECUTE ON FUNCTION public.scrape_runs_summary() TO anon, authenticated;

-- ── team_members write policies (roster CRUD; passcode-gated app) ──────────
ALTER TABLE public.team_members ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS team_members_ins ON public.team_members;
DROP POLICY IF EXISTS team_members_upd ON public.team_members;
DROP POLICY IF EXISTS team_members_del ON public.team_members;
CREATE POLICY team_members_ins ON public.team_members FOR INSERT TO anon, authenticated WITH CHECK (true);
CREATE POLICY team_members_upd ON public.team_members FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);
CREATE POLICY team_members_del ON public.team_members FOR DELETE TO anon, authenticated USING (true);
