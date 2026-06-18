# Listings Data Sourcing & Cross-Source Reconciliation — Design Spec

**Date:** 2026-06-18
**Status:** Phase 0 shipped (PR #4, merged to main). Phase 1 (commercial-first) in planning — see the Update note below.
**Sub-project:** C + D of 4 (real-estate data initiative). Siblings: A = parcel occupancy filter (shipped, PR #3), B = CRIM official data integration. This spec covers **C = listing acquisition** and **D = cross-source reconciliation** together, because they are tightly coupled.

---

## Update (2026-06-18, post-Phase-0 recon)

Phase 0 recon (shipped in PR #4) revised two assumptions. **Where the body below conflicts, this section wins:**

1. **Two acquisition lanes** (not one self-hosted worker):
   - **Lane A — free (Mac mini + FireCrawl):** server-HTML → **Clasificados**, **Zillow**.
   - **Lane B — Apify (operator account):** Cloudflare / SPA / login sources → **Crexi, Red Atlas, FB Marketplace.** Recon proved vanilla FireCrawl is Cloudflare-blocked even from a residential IP and can't render Red Atlas's SPA; Apify's maintained actors + proxies handle these, and its no-login FB actor removes the cookie-refresh manual touch.
2. **Budget:** $0 → **$0 + small Apify usage** (Free plan ≈ $5/mo credits; low PR volume likely fits or costs a few dollars). Operator opted in.
3. **Commercial focus:** Zillow is residential "LOT" land (no commercial filter) → **supplementary only**. Genuine commercial inventory = **Crexi + Red Atlas** (Lane B). Phase 1 leads **commercial-first: Crexi (Apify) + Clasificados (FireCrawl).**
4. Both lanes still write raw rows → Supabase → existing match/reconcile/score. Detailed Apify integration design lives in the Phase 1 plan.

---

## Problem

The pipeline can score and filter parcels, and the `scores` table already reserves an **availability dimension** (`hasActiveListing`, `listingCount`, `lowestAskingPrice`, `availabilityScore`) — but it is **empty**. The listing adapters built in Phase 1D (LoopNet, Crexi, Red Atlas, PR Sotheby's) are ~30-line stubs with **unverified placeholder selectors**, and every commercial source is **blocked by anti-bot / SPA rendering** because scraping runs from datacenter IPs (Trigger.dev cloud; the self-hosted FireCrawl on `localhost:3002` is unreachable from the cloud anyway). No adapters exist for the consumer sources the team wants most: **Zillow, Facebook Marketplace, Clasificados, broker sites**.

Net: matching listings onto parcels is *structurally solved*; the blocker is **data acquisition**.

## Goal

Stand up a **$0, (near-)fully-automated, residential-IP** acquisition layer that pulls listings from Red Atlas, Crexi, Clasificados, broker sites, Zillow, and Facebook Marketplace; **reconciles the same lot across sources** into one canonical record with conflict resolution and a confidence score; matches it to a `catastro`; and surfaces it in the dashboard so the team can see **which parcels are actually for sale and attractively priced** — stacking on top of the shipped occupancy layer.

## Constraints (locked during brainstorm)

1. **Budget = $0.** No paid APIs, proxies, or managed scraping. Use assets already owned.
2. **Legal posture = aggressive.** Scrape public + login-gated sources (incl. FB Marketplace) via stealth, accepting ToS / account-ban risk. This is an internal business-intelligence use the operator owns.
3. **Automation = fully automated**, with the single accepted exception of a periodic FB session-cookie refresh.
4. **Worker host = the always-on Mac mini** (residential IP, already runs the FireCrawl Docker stack).

## Decisions (locked during brainstorm)

1. **Two-plane architecture.** Scraping runs **only** on the Mac mini (residential IP = the free anti-block lever). Trigger.dev cloud does **no scraping** — only matching, reconciliation, scoring. **Supabase is the decoupling buffer**; the worker is **outbound-only** (no inbound connections, no port-forwarding, nothing exposed on the home network).
2. **Recon before adapters.** A **Phase 0 reconnaissance spike** classifies each source from the residential IP and captures real selectors / API shapes — replacing the guesswork that sank Phase 1D.
3. **Three acquisition strategies** (each source tagged with one): **S1 server-HTML**, **S2 SPA-XHR/API intercept**, **S3 authenticated session**.
4. **Easiest-first rollout** (wave assignments updated after Phase 0 recon). Wave 1 = **Zillow** + Clasificados (S1, recon-confirmed server-HTML) + broker sites (recon'd in Phase 1); Wave 2 = Crexi + Red Atlas (S2 + stealth); Wave 4 = FB Marketplace (S3).
5. **Richer reconciliation in v1** (not just dedup): source **trust weights**, field-level **conflict resolution**, and a per-group **confidence score**.
6. **Deal economics display-only in v1.** Asking-vs-assessed and days-on-market render as badges + a sort key; they enter the weighted `compositeScore` only later, via a `@cw/config` flip, once real data is observed.
7. **Graceful degradation.** Per-source isolation; the pipeline stays valid with partial / zero sources (same principle as the occupancy filter).

## Non-goals (v1)

- Paid APIs, residential-proxy services, or proxy rotation (budget = $0).
- Folding deal economics into `compositeScore` (deferred config flip).
- CRIM official-data integration (sibling sub-project B).
- ML address/lot matching beyond the existing `listing-matcher` + deterministic reconciliation.
- A general-purpose scraping framework — only what these sources need.

---

## Architecture

```
┌──────────────────────────────────────────────────────────────────┐
│ RESIDENTIAL PLANE — Mac mini (always-on, home IP)                  │
│   apps/scraper (new): local scheduler + per-source modules         │
│     S1 server-HTML  → reuse FireCrawl (:3002)                      │
│     S2 SPA-XHR/API  → Playwright-stealth, capture JSON XHR         │
│     S3 auth session → Playwright-stealth, persistent FB profile    │
│        │  validate (Zod) → upsert raw rows                         │
│        │  push (HTTPS, OUTBOUND ONLY) via @cw/db                    │
└────────┼───────────────────────────────────────────────────────────┘
         ▼
   ┌──────────────┐  listings (raw, 1 row/source) · scrape_runs
   │  Supabase     │
   └──────┬────────┘
          │  reads new / changed rows  (cron or worker-triggered)
          ▼
┌──────────────────────────────────────────────────────────────────┐
│ CLOUD PLANE — Trigger.dev (datacenter, NO scraping)                │
│   match.listing-to-parcel (exists) ─→ reconcile.listing-groups     │
│     ─→ update scores.availability ─→ (cron.weekly-market orchestr.)│
└──────────────────────────────────────────────────────────────────┘
          │
          ▼
   Dashboard (Vercel): listings tab · "listed" badge · deal/DOM · conflicts
```

**Why split this way:** scraping needs a residential IP; processing needs the cloud DB + the already-built pipeline. Decoupling through Supabase lets either plane crash/restart independently. The worker only ever makes **outbound** HTTPS calls (to the sources and to Supabase), so the home network stays closed.

**Trigger mechanism:** default is the existing `cron.weekly-market` reading unmatched/changed `listings`. The worker MAY optionally call the Trigger.dev API to kick matching immediately after a scrape batch (nice-to-have, not required).

---

## Phase 0 — Reconnaissance spike (run once per source, on the Mac mini)

A throwaway script that fetches each source's search results **from the residential IP** and produces a one-page **method card** per source:

- Render type: server-HTML / client-SPA / hard-blocked-even-from-residential / login-required.
- If S1: the real CSS selectors for the listing card + fields + pagination.
- If S2: the underlying JSON XHR/GraphQL endpoint, request shape, and response path.
- If S3: the login + session-persistence flow.
- Observed rate limits / block signals; recommended politeness delay.
- A captured **fixture** (real HTML or JSON sample) committed for adapter tests.

This gates all adapter work: no adapter is written until its source has a method card.

---

## Data model

### Existing — `listings` (extend)
Add a nullable `group_id` (FK → `listing_groups.id`). All other raw fields already exist: `source`, `sourceId`, `sourceUrl`, `askingPrice`, `pricePerM2`, `listingTitle`, `listingAddress`, `areaM2Listed`, `brokerName`, `brokerPhone`, `listingStatus`, `matchedCatastro`, `matchConfidence`, `raw` (jsonb), `firstSeenAt`, `lastSeenAt`. Unique `(source, sourceId)` stays.

### New — `listing_groups` (one canonical record per physical lot)
| Column | Type | Notes |
|---|---|---|
| `id` | bigserial PK | |
| `catastro` | text → parcels (nullable) | set once members are matched |
| `canonical_address` | text | trust-weighted pick |
| `canonical_area_m2` | numeric(12,2) | trust-weighted / median |
| `canonical_price` | numeric(14,2) | trust-weighted canonical |
| `min_asking_price` | numeric(14,2) | observed floor (negotiation anchor) |
| `max_asking_price` | numeric(14,2) | observed ceiling |
| `source_count` | smallint | distinct corroborating sources |
| `confidence` | numeric(3,2) | 0–1 |
| `status` | text | `active` / `stale` / `withdrawn` |
| `first_seen_at` | timestamptz | min across members |
| `last_seen_at` | timestamptz | max across members |
| `computed_at` | timestamptz | default now() |

### New — `listing_conflicts` (field-level disagreements)
| Column | Type | Notes |
|---|---|---|
| `id` | bigserial PK | |
| `group_id` | bigint → listing_groups | |
| `field` | text | `price` / `area` / `address` |
| `values` | jsonb | `[{ source, value }]` |
| `severity` | text | `minor` / `major` (by tolerance band) |
| `resolved` | boolean | default false (manual review) |
| `created_at` | timestamptz | default now() |

### Config — `@cw/config` (tunable without code, mirrors `occupancyThresholds`)
- `listingSourceTrust` — per-source weight, e.g. `{ red_atlas: 0.9, crexi: 0.85, broker: 0.85, clasificados: 0.6, zillow: 0.6, fb_marketplace: 0.4 }`.
- `reconcileTolerances` — `{ areaPct: 0.10, pricePct: 0.15, addrSimilarity: 0.80 }`.
- `dealThresholds` — asking-vs-assessed ratio bands for the display badge.

---

## Components

### Residential plane — `apps/scraper` (new workspace app, runs on the Mac mini)
1. **Scheduler** — `node-cron` (or launchd) firing per-source modules on staggered intervals; everything logs to `scrape_runs` via the existing `scrape-run-logger`.
2. **Stealth harness** — `playwright-extra` + stealth plugin; a persistent browser context for S3 (FB). Reuses the existing `FireCrawlClient` for S1.
3. **Per-source modules** — one file per source, each tagged S1/S2/S3, returning validated `ListingRow[]` (Zod at the boundary). S1 reuses `card-extractor` with **real** selectors from the method card; S2 parses the captured JSON; S3 drives the authenticated session.
4. **Sink** — upsert into `listings` via `@cw/db` (on `(source, sourceId)`), refreshing `lastSeenAt`. Outbound-only.

### Cloud plane — Trigger.dev (extend existing)
5. **`match.listing-to-parcel`** (exists) — fills `matchedCatastro` + `matchConfidence`.
6. **`reconcile.listing-groups`** (new callable) — for listings sharing a `matchedCatastro` (and address/area within `reconcileTolerances`), cluster into a group, call the pure reconciler, upsert `listing_groups` + `listing_conflicts`, set `listings.group_id`. Idempotent.
7. **Scoring** (extend existing scorer) — populate the dormant availability fields from `listing_groups`: `hasActiveListing`, `listingCount` (= distinct groups), `lowestAskingPrice`, plus a display-only deal signal. No composite weight change in v1.
8. **`cron.weekly-market`** (exists) — orchestrates read → match → reconcile → score over new/changed rows.

### Pure functions (TDD core)
- `extractListings` (`card-extractor`, exists) — real selectors per source.
- **`reconcileListingGroup(listings, config)` → `{ canonical, confidence, conflicts[] }`** — trust-weighted field resolution; `confidence` from corroborating-source count + cross-field agreement + source trust + parcel-match confidence; emits conflicts when a field's spread exceeds tolerance.
- `computeDealSignal(group, parcel)` → `{ assessedRatio, daysOnMarket, flag }` (display-only).

### Dashboard surfacing (`apps/web`, mirrors the shipped occupancy filter)
- `parcels_geojson` RPC: add `has_active_listing`, `listing_count`, `lowest_asking_price`, deal flag per feature.
- Map + legend: "listed" treatment + legend entry.
- `filter-panel.tsx`: "Has active listing" toggle → URL param → RPC filter.
- `parcels-table.tsx`: listed badge + source count + deal column (sortable).
- Parcel detail: per-source listing cards (price, $/m², **asking-vs-assessed delta**, broker contact, link, days-on-market, last-seen), a **multi-source / confidence** indicator, and any **conflicts** ("Crexi $X vs Clasificados $Y").

---

## Source matrix & rollout waves

| Source | Known state (★ = Phase 0 recon-verified, 2026-06-18) | Strategy | Difficulty | Wave |
|---|---|---|---|---|
| Zillow | ★ server-HTML, ~1190 PR land listings, reachable from residential (data embedded in page) | S1 | Low–Med | **1** |
| Clasificados Online | ★ reachable server-HTML ("Venta" content); need the results URL (probe hit the search form) | S1 | Low–Med | 1 |
| Broker sites (PR) | Mostly WordPress / server-HTML; sites chosen + recon'd in Phase 1 | S1 | Low (per site) | 1 |
| Crexi | ★ Cloudflare 403 even from residential — vanilla FireCrawl blocked, needs playwright-stealth; `api.crexi.com` JSON | S2 | Med–High | 2 |
| Red Atlas | ★ JS redirect → empty React `#root` SPA; needs stealth + XHR capture; real API behind paywall/partner | S2 (+ parallel free/trial API ask) | Med–High | 2 |
| FB Marketplace | ★ login wall (HTTP 400 anon); dedicated account available | S3 | Highest | 4 |

**Phase 0 recon is complete** — see [RECON-FINDINGS.md](../../../apps/scraper/recon/RECON-FINDINGS.md). Biggest shift: **Zillow promoted to Wave 1** (high-volume server-HTML). Also: **vanilla FireCrawl is Cloudflare-blocked even from a residential IP**, so Crexi/Red Atlas need `playwright-stealth`, not FireCrawl (FireCrawl stays fine for plain server-HTML). Wave-1 broker sites are **deferred** — chosen + recon'd at the start of Phase 1. Source-pluggable: a new source = recon → tag S1/S2/S3 → drop in a module. Public-records adapters (CRIM/Hacienda/PRIDCO) already exist as a complementary $0 distressed/auction track.

---

## Error handling / degradation

- **Per-source isolation** — one source failing never stops the others; each run logs `ok` / `partial` / `failed` to `scrape_runs`.
- **Anti-block resilience** — polite, randomized rate limits + caching; on repeated 403 a source is marked **degraded** and alerts, never crashes the worker.
- **FB session expiry** — detect logged-out state → mark `needs-reauth` → notify the operator (the one accepted manual touch).
- **Boundary validation** — Zod on raw scrape → `ListingRow`; malformed rows rejected, `raw` jsonb kept for forensics.
- **Cloud idempotency** — match / reconcile / score are re-runnable; conflicts are flagged, never fatal.
- **Mac mini SPOF** — monitor `scrape_runs`; alert if a source goes quiet > N days; the cloud keeps serving last-known data.

## Testing (TDD; 80% min)

- **Unit:** `card-extractor` (real selectors), `reconcileListingGroup` (trust pick / median / conflict / confidence branches), `computeDealSignal`, existing `listing-matcher`.
- **Fixture-based adapter tests:** recon captures real HTML/JSON per source → adapters tested against committed fixtures (no live-site flakiness).
- **Integration:** worker → Supabase upsert; cloud read → match → reconcile → score; reconciliation upserts preserve manual `resolved` flags.
- **E2E (Playwright):** listings filter narrows map+table; listed badge + deal sort render; conflict display shows on detail.
- **Live smoke (manual / out-of-CI):** one per source — the Phase 1D Task 61 that never ran.

## Phasing (each independently shippable)

- **Phase 0** — ✅ **complete (2026-06-18, PR #4):** recon harness + 5 sources classified + fixtures + RECON-FINDINGS.md.
- **Phase 1** — `apps/scraper` runtime (scheduler, stealth harness, `scrape_runs`, Supabase sink) + **Wave 1** (**Zillow** + Clasificados, S1; choose + recon 2–3 broker sites here). *First real data.*
- **Phase 2** — `reconcile.listing-groups` + `listing_groups`/`listing_conflicts` + config + dashboard surfacing + make `availabilityScore` real. *Good/bad judgment lights up.*
- **Phase 3** — **Wave 2** (Crexi + Red Atlas, S2 + playwright-stealth) + parallel Red Atlas free/trial API ask.
- **Phase 4** — **Wave 4** FB Marketplace (S3, dedicated account).
- **Later** — config flip to weight deal economics into `compositeScore`.

## Open items / dependencies

- **Recon outcomes are unknown until run** — a source could be hard-blocked even from residential, or change shape; method cards + per-source isolation contain the blast radius.
- **Single residential IP, no rotation** — politeness + caching + backoff; worst case a source temporarily falls back to manual.
- **FB Marketplace** — use a **dedicated** account (not personal); expect periodic re-auth and possible bans; isolated so it can't affect other sources.
- **`apps/scraper` deployment on the Mac mini** — Docker alongside the existing FireCrawl stack; needs the Supabase connection string in its local env (never committed).
- **Red Atlas API** — pursue free/trial/partner access in parallel; if granted, it leapfrogs the S2 scrape for the highest-value PR source.
