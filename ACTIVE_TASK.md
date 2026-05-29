# Active Task — Car Wash Platform

Project: car-wash-platform parcel pipeline
Section: **Phase 1D — Market Intelligence**
Task: **Task 68 — Live smoke (listings + auctions + POT), then deploy + merge**

> Phase 1C is COMPLETE ✅ and merged to main.
> Phase 1D code is COMPLETE ✅ (Tasks 55–67, branch `phase-1d-market`).
> 87 unit tests green, typecheck clean. What's left is the live smoke test.

---

## Plan being executed

`docs/superpowers/plans/2026-05-29-phase-1d-market-intelligence.md`
(spec addendum: `docs/superpowers/specs/2026-05-29-phase-1cde-scoring-market-hardening.md`)

## What's built (Tasks 55–67)

- Listings: `ListingRow` + parsers, shared card extractor, 4 adapters (LoopNet/Crexi/Red Atlas/Sotheby's), `scrape.listings-source`
- Geocoding client + listing→parcel matcher + `match.listing-to-parcel`
- PDF parser (`unpdf`) + auction adapters (CRIM-subastas graceful, PRIDCO, Hacienda) + `scrape.auctions-source` + `match.auction-to-parcel`
- POT discovery + Haiku extractor + `discover.pot-municipio` + `extract.pot-source` (+ FireCrawl `map()`)
- Schedules: `cron.weekly-market` (Sun 06:00), `cron.daily-pot` (05:00). Total schedules = 7.

## Before the smoke — operator setup

1. **FireCrawl Docker must be running** (`docker ps --filter name=firecrawl`) — listings + POT scrape need it.
2. **Add `ANTHROPIC_API_KEY`** to `.env` (currently empty) — needed only for `extract.pot-source` (Claude Haiku).
3. Start the dev worker:
   ```bash
   cd "/Users/foleyfamily/Documents/Projects/Claude OS/Car Wash/car-wash-platform/apps/pipeline" && pnpm trigger:dev
   ```

## Task 68 smoke runs (in the dashboard)

1. `scrape.listings-source` → `{ "source": "loopnet" }` (then crexi / red_atlas / pr_sothebys)
   - ⚠️ **Selectors are placeholder guesses.** If `upserted: 0`, the live DOM differs — paste me the page and I'll fix that adapter's selectors + its test, then you re-run.
2. `match.listing-to-parcel` → `{}`
3. `scrape.auctions-source` → `{ "source": "pridco" }`, then `hacienda`, then `crim_subastas` (CRIM returns `inserted: 0` — blocked, expected)
4. `match.auction-to-parcel` → `{}`
5. `discover.pot-municipio` → `{ "municipioCode": "DORADO" }`
6. `extract.pot-source` → `{ "sourceId": "<an id from pot_sources>" }` (needs ANTHROPIC_API_KEY)
7. Re-run `score.compute-batch` → `{ "municipioCode": "DORADO" }` — availability scores should now reflect any matched listings/auctions.

## After smoke passes — deploy + docs + merge

- `cd apps/pipeline && pnpm trigger:deploy`
- Update STATUS.md (§8 Phase 1D table, §10 smoke results, §12)
- Merge `phase-1d-market` → main

## Known-good / by design

- CRIM subastas → `[]` until creds (`CRIM_SUBASTAS_PDF_URL` empty). By design.
- Listing/PRIDCO selectors are best-guess until verified against live DOM.
- Phase 1E plan doc still unwritten (detail in spec addendum §4).
