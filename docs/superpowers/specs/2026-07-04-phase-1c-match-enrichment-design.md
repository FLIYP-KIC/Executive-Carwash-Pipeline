# Listings Phase 1C — Match-Rate Enrichment (Card-First Ingest + Coordinates + Parcel UI) Design

**Date:** 2026-07-04
**Status:** Approved (brainstorm); spec pending user review
**Parent spec:** [`2026-06-18-listings-data-sourcing-design.md`](./2026-06-18-listings-data-sourcing-design.md)
**Predecessor:** Phase 1B (PR #6, merged `999b151`, deployed prod `20260705.1`)
**Goal driver:** maximize listings **matched** into the parcel map (operator-stated objective).

## Baseline (2026-07-04, prod)

18 listings total (10 crexi / 8 clasificados), 10 matched, 6 at confidence ≥ 0.5.
Clasificados live verify matched 6/8 — but only because that sample's titles
happened to contain locatable text; v1 composes `listingAddress` from the
marketing title, which frequently has no location. One "match" was noise
(476 m, confidence 0.04).

## Spike findings (2026-07-04) — these reshape the design

1. **Every results-grid card carries structured data v1 ignored.** Per card
   (verified 30/30 on the committed fixture AND 30/30 live at offset 0 and
   offset 300):
   - price: `span.tahoma14hbluenoUnder` → `$110,000` (~90–100% of cards)
   - barrio: `<a href="UDREListingCOBarrio.asp?ID=…">Sector-Mariano Colon</a>` (100%)
   - municipality, **machine-readable**: `<a href="UDREListing.asp?RESPueblos=Coamo">` (100%)
   - This **overturns Phase 1B's finding #4** ("price is detail-only") — that
     spike checked title text and the wrong container, and never inspected the
     elements adjacent to the `Tahoma15blacknound` anchors.
2. **Detail pages embed per-listing coordinates.** A TomTom iframe
   (`tomtom-sdk/tomtommapt21.asp?paramRad=1.5&paramLat=18.41361&paramLon=-66.05167&…`)
   appeared on **5/5** detail pages checked (1 fixture + 4 live). Accuracy is
   unproven (possibly seller-placed pins); treated as evidence for the existing
   `scoreMatch` confidence model, not as ground truth.
3. Live inventory: **1,117** commercial-for-sale (footer count; was 1,110 on
   the Jun-30 fixture).

## Design

### D1. Card-first ingest (pipeline)

`parseResultsPage` extracts a **rich `ResultItem`** per card: `id`, `url`,
`title`, `cardPriceText`, `barrio`, `municipio` (URL-decoded from the
`RESPueblos=` href; the anchor text is a cross-check only).

New pure helper `cardToListingRow(item): ListingRow`:
- `listingAddress` = `"<barrio normalized>, <municipio>, Puerto Rico"`.
  Normalization: replace the first hyphen of the barrio label with a space
  (`Sector-Mariano Colon` → `Sector Mariano Colon`) so Google geocodes it
  naturally. Municipality strings like `San Juan - Hato Rey` pass through
  unchanged (they geocode fine).
- `askingPrice` = `parsePrice(cardPriceText)`.
- `areaM2Listed` = existing title `N MC` heuristic (unchanged).
- `raw` = card fields (id, title, cardPriceText, barrio, municipio).

`fetchListings` restructured — **every enumerated card becomes a row**:
1. Enumerate all pages (unchanged cadence/politeness, ~37 fetches weekly);
   build card-based `ListingRow`s for **all** ~1,117 listings.
2. Detail-enrich (existing bounded pass: skip-known, `maxDetailFetches` cap,
   1 s delay) only ids **not yet detail-enriched**; merge into those rows:
   broker name/phone, detail price (overrides card price when present),
   coordinates (`raw.lat`/`raw.lon` from the `paramLat`/`paramLon` iframe
   params), and stamp `raw.detailFetchedAt` (ISO date).
3. Return all rows. Full inventory lands in run #1; enrichment progresses
   through the backlog at ≤`maxDetailFetches`/week.

**Known-ids semantics change:** the task's skip-set becomes "ids already
*detail-enriched*" — queried as `raw ? 'detailFetchedAt'` (jsonb key-exists;
no schema change). Rows ingested by Phase 1B (which lack the stamp) get
re-detail-fetched once, bounded by the cap — self-healing backfill.

### D2. `raw` must MERGE on upsert, not overwrite (critical detail)

The weekly card upsert would otherwise wipe `raw.detailFetchedAt` /
`raw.lat/lon` / `raw.geocodeMissAt` every week, causing an infinite
re-enrichment loop. The task's `onConflictDoUpdate` therefore sets
`raw: sql\`${listings.raw} || excluded.raw\`` (jsonb concat: incoming card
keys refresh, previously-stored enrichment keys survive). The matcher's
stamps (D3) likewise use `jsonb_set`-style merges, never whole-column writes.

### D3. Matcher upgrade (`match.listing-to-parcel`) — shared task, applies to all sources

Per unmatched active listing:
1. **Coordinates first:** if `raw.lat`/`raw.lon` present → use directly as the
   match point (no Google call).
2. **Geocode fallback:** else geocode `listingAddress` — with a **miss guard**:
   rows stamped `raw.geocodeMissAt` within the last 30 days are skipped; on a
   geocode miss (or no-parcel-within-500m result), stamp `raw.geocodeMissAt`.
   Monthly retry (not never) because parcel coverage grows over time.
3. Nearest-parcel (PostGIS ≤500 m) + `scoreMatch` (distance + area agreement)
   unchanged — this is the accuracy backstop for unproven coordinates.

Cost effect: first full pass ≈ 1,100 geocodes ≈ $5.50 one-time (many avoided
entirely via coordinates); steady-state ≈ pennies (only new rows + monthly
retries) instead of an unbounded ~$9/month re-geocode loop.

### D4. Parcel UI (web app — separate PR, same spec)

Operator requirement: surface all usable listing information on the parcel.

- **New `ListingsCard`** on `apps/web/app/(dashboard)/parcels/[catastro]`
  (alongside `OccupancyCard`/`ScoreBreakdown`): all listings where
  `matched_catastro = catastro`, showing asking price, listing title linking
  to `source_url` (external, `rel="noopener"`), source badge, **broker name +
  phone** when present, match-confidence badge (styled by tier: ≥0.7 solid /
  0.4–0.7 outline / <0.4 muted "weak"), and last-seen date. Empty state: card
  hidden (most parcels have no listing).
- **Listings admin page** (`(dashboard)/listings`): add broker column
  (name + phone) and a match-confidence column to the existing table.

### D5. One-time operator step (post-deploy)

Clear garbage matches so improved evidence can re-match them:
`UPDATE listings SET matched_catastro = NULL, match_confidence = NULL WHERE match_confidence < 0.30;`
(1 row today.) Run via the existing operator-script pattern or Supabase SQL.

## Protection layers — "what if Clasificados isn't enough to match?"

1. Coordinates → direct PostGIS match (primary, no geocoding ambiguity).
2. Card barrio+municipality geocode (fallback).
3. `scoreMatch` confidence gate — weak evidence yields low/no confidence,
   surfaced in both UIs; never silent false certainty.
4. Area agreement independently corroborates/vetoes.
5. Multi-source redundancy (Crexi street addresses now; Zillow/Red Atlas
   later) — cross-source corroboration on the same parcel.
6. Unmatched listings stay useful: visible on the listings admin page and
   usable for municipality-level price comps. Worst case is "unattached,"
   never "lost."
7. `matched_catastro`/`match_confidence` are explicit columns → a manual
   confirm/reject control can be added to the DD workflow later without
   schema changes.

## Scope

**In (PR-1, pipeline):** adapter rich-card parsing + `cardToListingRow` +
coordinate extraction + `fetchListings` restructure; task known-ids change +
jsonb-merge upsert; matcher coords-first + geocode-miss guard; tests for all
of the above (committed fixtures already contain every needed field);
`verify-`/`match-` operator script updates as needed.
*(Already on the branch: chip fixes — fetch timeout + brokerPhone refresh,
commit `f486b51`.)*

**In (PR-2, web):** `ListingsCard` on parcel detail; broker + confidence
columns on listings page; e2e/visual check per repo testing conventions.

**Out (deferred):** delisting detection via `lastSeenAt` (groundwork lands
here); residential/land categories (1D candidate); Zillow/Red Atlas; manual
match confirm/reject UI; promotion of `raw.lat/lon` to real columns
(revisit if coordinate queries become hot).

## Error handling

- Missing card price/barrio/muni on some card → row still ingested with
  nulls where absent (schema permits); test covers a card missing price.
- Coordinate parse failure / absent iframe → no `raw.lat/lon`; matcher falls
  back to geocode path.
- Fetch failures: unchanged Phase 1B semantics (per-item isolation,
  `onFetchError`, results-page failure stops pagination but keeps collected
  rows) — now with the 15 s per-request timeout from `f486b51`.
- Matcher jsonb stamps are merge-writes; a crash between geocode and stamp
  merely retries that row next run.

## Testing (TDD, ≥80% new-code coverage)

- Adapter: rich `parseResultsPage` against the committed results fixture
  (30 items with exact barrio/muni/price assertions for known cards);
  `cardToListingRow` address-composition + normalization cases;
  coordinate extraction from the committed detail fixture
  (`18.41361, -66.05167`); `fetchListings` returns card rows for ALL
  enumerated ids while detail-enriching only un-stamped ids (stub fetcher).
- Task: upsert uses jsonb-merge for `raw` (assert SQL shape or behavioral
  test), known-ids query filters on `detailFetchedAt`.
- Matcher: coords-first path (no geocoder call when lat/lon present),
  miss-guard skip + stamp behavior (mock geocoder).
- Web: component render tests for `ListingsCard` states (with/without broker,
  confidence tiers); table columns. Playwright smoke per repo convention.

## Risks

- **Coordinate accuracy unknown** — mitigated by `scoreMatch` distance/area
  gating; measured empirically on the first enriched batch (report dist_m
  distribution in the verify script output).
- **Card-structure drift** — same class of risk as 1B; the live/fixture
  double-verification pattern + tests on committed fixtures localize breakage,
  and per-field null-tolerance keeps partial data flowing.
- **jsonb merge subtlety** — called out as D2 with dedicated tests precisely
  because getting it wrong silently degrades to weekly re-enrichment churn.
- **First-run volume:** ~1,117 upserts in one task run — well within Postgres
  comfort; sequential awaits keep it simple (~1–2 min of DB time).
