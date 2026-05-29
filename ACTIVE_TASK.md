# Active Task — Car Wash Platform

Project: car-wash-platform parcel pipeline
Section: Phase 1B — Spine Pipeline
Task: **Phase 1C — Planning**

> Phase 1B COMPLETE ✅ Task 35 smoke test passed in production (195 parcels, 7.3s).
> Next session: write Phase 1C/1D/1E plan + spec docs.
> Cloudflare tunnel: https://climb-disciplinary-governing-acrylic.trycloudflare.com
> (keep tunnel running while testing)

---

## Problem

Old adapter URL `https://emaps.crimpr.net/crimpr/` → HTTP 000 (host dead).
Smoke test for catastro `083-040-016-92` returned `{ changed: false }` — CRIM returned no data.

## What We Already Know

- CRIM has two distinct systems:
  - `catastro.crimpr.net` — ArcGIS Enterprise Portal (OAuth-gated, layers 499 Token Required)
  - `satasgis.crimpr.net/catastrodigital/` — PUBLIC Catastro Digital web app (not yet probed)
- `catastro.crimpr.net/cdprpc/` web map item `e564f0867187433eb8fbf0e59f901e28` — webmap data is 403
- Search widget only uses World Geocoder (no catastro field search)
- `consultas.crimpr.net` — not yet probed
- `portal.crim360.com` — main CRIM public portal, not yet probed for property lookup

## Current Adapter (needs rewrite)

`apps/pipeline/src/adapters/crim-adapter.ts`
- Does FireCrawl GET `${baseUrl}?catastro=...`
- Parses HTML for `#propiedadInfo` table
- Row labels: Dueño, Valor Tasado, Estado Tributario, Dirección

## Next Actions (in order)

1. Probe `satasgis.crimpr.net/catastrodigital/` — likely the public lookup portal
2. Probe `consultas.crimpr.net` — unknown purpose
3. Find the real query mechanism (GET/POST params? ArcGIS REST? HTML form?)
4. Update `.env` / `.env.example` CRIM_CONSULTATION_URL
5. Rewrite `crim-adapter.ts` to match real source
6. Update adapter tests, run `pnpm -r test`, run smoke test
7. Tick Task 30 in STATUS.md §8, add smoke result to §10

## Relevant Files

- `apps/pipeline/src/adapters/crim-adapter.ts` — main adapter to rewrite
- `apps/pipeline/src/adapters/arcgis-client.ts` — reuse if source is ArcGIS REST
- `apps/pipeline/tests/` — adapter + smoke tests
- `.env` — CRIM_CONSULTATION_URL (line ~28 ish)
- `.env.example` — mirror template

## Rules (this task)

- Max 4 curl calls before reporting findings
- Use `jq` / `grep` / `head -c` — never dump full responses
- Do NOT re-read STATUS.md or full adapter unless fields have changed
- Ask before making architectural changes beyond URL + selector fixes
