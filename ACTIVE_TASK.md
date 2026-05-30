# Active Task — Car Wash Platform

Project: car-wash-platform parcel pipeline
Section: **Phase 1D — Market Intelligence**
Task: **Task 68 — live smoke BLOCKED on data sources; decision pending**

> Phase 1C COMPLETE ✅ merged to main.
> Phase 1D CODE COMPLETE ✅ (Tasks 55–67, branch `phase-1d-market`, 87 tests green).
> Live smoke (Task 68) revealed all commercial market sources are anti-bot/SPA-blocked.
> See STATUS.md §11 "Phase 1D market sources blocked" for full probe findings.

---

## The situation (2026-05-29)

Phase 1D adapters/parsers/matchers/scoring are built and unit-tested. But the live
sources can't be scraped with self-hosted FireCrawl (Akamai/Cloudflare/SPA):
LoopNet, Crexi, Red Atlas, PR Sotheby's all blocked; PRIDCO/Dorado thin; CRIM
credential-blocked. Pipeline degrades gracefully (availability score = 0 with no
market data — already the case after 1C).

## Decision pending (operator)

- **Option 1 (recommended):** Treat live market-sourcing as a documented blocker
  (like CRIM). Merge `phase-1d-market` to main (code is correct + ready when a
  source opens), then move to **Phase 1E (hardening)** — no external-source deps.
- **Option 2:** Invest now in cracking 1–2 sources via official APIs or a
  stealth/residential-proxy scraping provider (cost + setup).
- **Option 3:** Keep branch unmerged until a source works.

## If Option 1 chosen — remaining close-out

- Merge `phase-1d-market` → main.
- (Optional) deploy: `cd apps/pipeline && pnpm trigger:deploy`.
- Start Phase 1E: write the plan doc (detail in spec addendum §4), then execute
  (Zod payload validation, health/staleness, notify.changes, queue/retry audit).

## Notes

- ANTHROPIC_API_KEY is set in .env (POT extraction ready, but no POT source crawled yet).
- Phase 1E plan doc still unwritten.
