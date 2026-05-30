# Active Task — Car Wash Platform

Project: car-wash-platform parcel pipeline
Section: **PHASE 1 COMPLETE, DEPLOYED & SMOKE-VERIFIED ✅ — Phase 2 (Dashboard) next**

> Phases 1A–1E are done, merged to main, deployed to Trigger.dev production
> (v20260530.1), and verified with a 5/5 production smoke test on 2026-05-30.
> 98 unit tests green. The data pipeline is live.

---

## Phase 1 — shipped

- **1A/1B** foundation + spine (MIPR + CRIM scrapers, schema, schedules)
- **1C** scoring engine + Census/DTOP/OSM/Places
- **1D** listings/auctions/POT adapters (live sources blocked, graceful — STATUS §11)
- **1E** Zod payload validation, health.check-staleness + cron.weekly-health, notify.changes, audits

**Production:** Trigger.dev v20260530.1 — 26 tasks, 8 schedules. Deployment `yv5hd6t6`.

**Production smoke (2026-05-30), 5/5 passed:**
1. `health.check-staleness` → `{staleCount:0, spineAlert:false}`
2. `notify.changes` → `{total:0}` (24h window)
3. `score.compute-batch` DORADO → `{scored:183}`
4. `scrape.census-dataset` `{}` → correctly **rejected** (Zod validation)
5. `scrape.census-dataset` DORADO → `{recordsUpserted:22}`

## Standing blockers (documented, non-blocking — STATUS §11)

- **CRIM credentials** — tax data + subastas (register MI CRIM account).
- **Market-source access** — listings/auctions need official APIs or stealth/proxy scraping.

## Next milestone — Phase 2 (Team Dashboard)

`dashboard.executivecarwashpr.com` — Next.js 15 on Vercel, Supabase Auth (magic link +
email allowlist), MapLibre GL + PMTiles, shadcn/ui, DD pipeline kanban, parcel shortlist,
change-log feed, admin tools. Needs its own spec + plan (base spec §11 has the design).

To start Phase 2 next session: "Read ACTIVE_TASK.md, then write the Phase 2 dashboard spec + plan."
