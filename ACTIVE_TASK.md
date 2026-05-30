# Active Task — Car Wash Platform

Project: car-wash-platform parcel pipeline
Section: **PHASE 1 COMPLETE ✅ — Phase 2 (Dashboard) next**

> Phases 1A–1E are all done and merged to main. 96 unit tests green, typecheck clean.
> The data pipeline is built end-to-end: foundation/spine, scoring + supporting
> sources, market-intel adapters (live sources blocked, graceful), and hardening.

---

## What's done (Phase 1)

- **1A/1B** foundation + spine (MIPR + CRIM scrapers, schema, schedules)
- **1C** scoring engine + Census/DTOP/OSM/Places (Dorado smoke passed)
- **1D** listings/auctions/POT adapters — code complete; live sources anti-bot/SPA-blocked (STATUS §11), adapters return empty gracefully
- **1E** Zod payload validation, health.check-staleness + cron.weekly-health, notify.changes, queue/retry/idempotency audit, free-tier budget guard

8 of 10 Trigger.dev schedules in use. Test suite: 96 green.

## Optional operator follow-ups (not blocking)

1. **Deploy 1C–1E to Trigger.dev** so the new schedules run in production:
   `cd apps/pipeline && pnpm trigger:deploy`
2. **Dashboard smoke** (optional confidence check) via `pnpm trigger:dev`:
   - `health.check-staleness` (no payload) → `{ staleCount, stale[], spineAlert:false }`
   - `notify.changes` `{}` → `{ total, byType }` (DB currently has 195 new_parcel + 2 zoning_change)
   - `scrape.census-dataset` with `{}` → should error clearly: `[scrape.census-dataset] invalid payload — municipioCode: ...`

## Standing blockers (documented, non-blocking — STATUS §11)

- **CRIM credentials** — tax data + subastas; register MI CRIM account.
- **Market-source access** — listings/auctions need official APIs or stealth/proxy scraping.

## Next milestone — Phase 2 (Team Dashboard)

`dashboard.executivecarwashpr.com` — Next.js 15 on Vercel, Supabase Auth (magic link +
email allowlist), MapLibre GL + PMTiles, shadcn/ui, DD pipeline kanban, parcel shortlist,
change-log feed, admin tools. Needs its own spec + plan (base spec §11 has the design).
