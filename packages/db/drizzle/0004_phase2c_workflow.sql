-- Phase 2C workflow: relax author FKs + write RLS + activity_feed RPC.
-- Applied 2026-05-30 via Supabase MCP. Passcode is the app-layer gate, so write
-- policies allow anon + authenticated (USING/WITH CHECK true). Author columns are
-- free text (no per-user auth identity; attribution via dashboard_user cookie).

-- ── Relax author FKs ───────────────────────────────────────────────────────
ALTER TABLE public.parcel_notes DROP CONSTRAINT IF EXISTS parcel_notes_author_team_members_email_fk;
ALTER TABLE public.parcel_tags  DROP CONSTRAINT IF EXISTS parcel_tags_added_by_team_members_email_fk;
ALTER TABLE public.dd_stages    DROP CONSTRAINT IF EXISTS dd_stages_assigned_to_team_members_email_fk;

-- ── SELECT policies (Phase 2A's RLS pass omitted these 3 workflow tables) ──
ALTER TABLE public.parcel_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.parcel_tags  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dd_stages    ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS parcel_notes_sel ON public.parcel_notes;
DROP POLICY IF EXISTS parcel_tags_sel  ON public.parcel_tags;
DROP POLICY IF EXISTS dd_stages_sel    ON public.dd_stages;
CREATE POLICY parcel_notes_sel ON public.parcel_notes FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY parcel_tags_sel  ON public.parcel_tags  FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY dd_stages_sel    ON public.dd_stages    FOR SELECT TO anon, authenticated USING (true);

-- ── parcel_notes write policies ────────────────────────────────────────────
DROP POLICY IF EXISTS parcel_notes_ins ON public.parcel_notes;
DROP POLICY IF EXISTS parcel_notes_upd ON public.parcel_notes;
DROP POLICY IF EXISTS parcel_notes_del ON public.parcel_notes;
CREATE POLICY parcel_notes_ins ON public.parcel_notes FOR INSERT TO anon, authenticated WITH CHECK (true);
CREATE POLICY parcel_notes_upd ON public.parcel_notes FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);
CREATE POLICY parcel_notes_del ON public.parcel_notes FOR DELETE TO anon, authenticated USING (true);

-- ── parcel_tags write policies ─────────────────────────────────────────────
DROP POLICY IF EXISTS parcel_tags_ins ON public.parcel_tags;
DROP POLICY IF EXISTS parcel_tags_del ON public.parcel_tags;
CREATE POLICY parcel_tags_ins ON public.parcel_tags FOR INSERT TO anon, authenticated WITH CHECK (true);
CREATE POLICY parcel_tags_del ON public.parcel_tags FOR DELETE TO anon, authenticated USING (true);

-- ── dd_stages write policies ───────────────────────────────────────────────
DROP POLICY IF EXISTS dd_stages_ins ON public.dd_stages;
DROP POLICY IF EXISTS dd_stages_upd ON public.dd_stages;
CREATE POLICY dd_stages_ins ON public.dd_stages FOR INSERT TO anon, authenticated WITH CHECK (true);
CREATE POLICY dd_stages_upd ON public.dd_stages FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);

-- ── activity_feed RPC (Task C2) ────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.activity_feed(p_limit int DEFAULT 100)
RETURNS TABLE (
  ts timestamptz,
  kind text,
  actor text,
  catastro text,
  summary text
)
LANGUAGE sql SECURITY INVOKER STABLE AS $$
  SELECT * FROM (
    SELECT cl.detected_at AS ts, 'pipeline'::text AS kind, cl.change_type AS actor,
           cl.catastro, COALESCE(cl.delta_summary, cl.change_type) AS summary
    FROM public.change_log cl
    UNION ALL
    SELECT n.created_at, 'note'::text, n.author, n.catastro, left(n.body, 120)
    FROM public.parcel_notes n
    UNION ALL
    SELECT t.added_at, 'tag'::text, t.added_by, t.catastro, 'tagged: ' || t.tag
    FROM public.parcel_tags t
    UNION ALL
    SELECT d.entered_at, 'dd'::text, COALESCE(d.assigned_to, 'Team'), d.catastro, 'DD → ' || d.stage
    FROM public.dd_stages d
  ) feed
  ORDER BY ts DESC
  LIMIT p_limit;
$$;

GRANT EXECUTE ON FUNCTION public.activity_feed(int) TO anon, authenticated;
