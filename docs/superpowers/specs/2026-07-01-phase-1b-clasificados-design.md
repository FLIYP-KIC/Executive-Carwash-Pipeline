# Listings Phase 1B — Clasificados Commercial-for-Sale (Lane A) Design

**Date:** 2026-07-01
**Status:** Approved (brainstorm); revised twice — (1) price is detail-only,
(2) results-list selector corrected during implementation (see Risks)
**Parent spec:** [`2026-06-18-listings-data-sourcing-design.md`](./2026-06-18-listings-data-sourcing-design.md) (sub-project C = acquisition, D = reconciliation)
**Recon:** [`apps/scraper/recon/RECON-FINDINGS.md`](../../../apps/scraper/recon/RECON-FINDINGS.md)
**Precedent:** Phase 1A Crexi/Apify (Lane B) — merged PR #5, commit `7c762b4`.

## Goal

Add **Clasificados Online** commercial-for-sale listings as a second real-estate
source feeding the parcel-viability pipeline, so a parcel's "for sale + priced
right" status can inform car-wash siting. Clasificados fills a gap Crexi does not:
locally-listed / owner / small-broker Puerto Rico commercial inventory.

## Spike findings (2026-07-01) — supersedes earlier assumptions

The Phase 1A plan's forward-looking "Phase 1B" note assumed Clasificados would need
the **Mac-mini FireCrawl worker (Lane A)** plus a new `@cw/scraper` runtime, and
that Phase 0 recon "hit the search form." A fresh live spike corrects all of that:

1. **The Phase 0 recon URL (`UDRealEstateNNSearch.asp`) is stale — it 404s.** The
   57 KB fixture recon captured was Clasificados' IIS custom-error ("sorry") page,
   not a search form or results. That is why it showed 0 listing anchors.
2. **Clasificados is plain server-rendered HTML with no bot defenses.** A bare
   `curl` (browser UA) returns full listing HTML — **HTTP 200, no Cloudflare, no
   JS/SPA, no login**. FireCrawl / a headless browser / a residential IP are **not
   required**. (Contrast: Crexi is a Cloudflare-protected SPA → Lane B / Apify.)
3. **The page is `windows-1252` encoded.** Bytes must be decoded windows-1252 →
   UTF-8 before parsing, or accented text is mojibake. (This encoding also made the
   original recon's `grep` silently treat the file as binary → "0 matches".)
4. **Price is NOT on the results list — only on the detail page.** The paginated
   results page shows, per listing, an image link + a title anchor
   (`a.Tahoma15blacknound` — see the selector-correction note in Risks) whose
   text is a free-text marketing headline, sometimes with a "$339K" embedded in
   it. The **structured** `askingPrice` (`Precio $325,000`) appears only on
   `UDRealEstateComDetail.asp?ID=`. Since "priced right" is the point of the
   initiative, v1 must fetch detail pages for price — it cannot be list-only.

**Consequences:**
- Phase 1B runs as a plain-`fetch` Trigger.dev **cloud** task (no Mac-mini worker,
  no new runtime). Simpler, uniform, one fewer infra dependency.
- The scrape is **two-step**: (a) enumerate listing ids from results pages, then
  (b) fetch detail pages for price + fields. Detail fetching is **bounded** — skip
  ids already stored, cap fetches per run — to stay polite and within run limits.

### Verified endpoints & selectors

| Concern | Value |
| --- | --- |
| Commercial for-sale results (paginated) | `GET /UDREComListing.asp?RESPueblos=&Category=&LowPrice=&HighPrice=&IncPrecio=&Submit2=Buscar&Area=&offset=<N>` |
| Pagination | `offset` in steps of **30**; footer text `"<shown> de <total>"` (e.g. `30 de 1110`) → **~1,110 listings**, ~37 pages |
| Results: per-listing title anchor (main paginated grid) | `a.Tahoma15blacknound` — `href="/UDRealEstateComDetail.asp?ID=<n>"`, text = free-text marketing title, **municipality often absent** (see Risks). Confirmed exactly 30 unique matches per page, aligning with the `"30 de 1110"` footer. |
| Detail page | `/UDRealEstateComDetail.asp?ID=<numeric>` |
| Detail: price | `span.arial16Black > strong` → e.g. `$325,000` (often followed by `OMO`) |
| Detail: location/municipality | trailing segment of the page title / summary line (e.g. `… San Juan - Hato Rey Puerto Rico`) |
| Detail: category | e.g. `Comercial - Business` |
| Detail: broker + phone | broker name block + `(787) NNN-NNNN` |
| Host base | `https://www.clasificadosonline.com` |

## Scope

**In scope:** Clasificados **commercial for-sale** end-to-end — enumerate
(`UDREComListing.asp`) + **bounded** detail enrichment (`UDRealEstateComDetail.asp`)
for price/fields → cloud task → wire into existing weekly schedule → existing parcel
matching.

**Out of scope (YAGNI / deferred):**
- Residential and land/`Terreno` categories (`RealEstate.asp` /
  `UDRealEstateDetail.asp`) — separate follow-on.
- **Re-checking price / delisting detection** for listings already stored (v1 skips
  known ids; it does not refresh their price or `lastSeenAt`).
- Full same-day backfill of all ~1,110: the per-run cap spreads the initial backfill
  over several weekly runs (or an operator can raise the cap via the verify script).

## Architecture

Mirror the proven Phase 1A adapter + callable-task pattern; run in Trigger.dev
cloud. **No new schedule** (free-tier cap is 10; currently 8/10; this adds 0 — the
new task is *callable*, wired into the existing `cron.weekly-market`).

### Components

**New**

1. `apps/pipeline/src/adapters/listings/html-fetcher.ts`
   - `type HtmlFetcher = (url: string) => Promise<string>` — returns decoded UTF-8
     HTML.
   - `plainFetchHtml`: `fetch` with a desktop browser `User-Agent` +
     `Accept-Language`, follows redirects, reads the body as bytes, decodes
     **windows-1252** via `TextDecoder("windows-1252")`.
   - `fetchWithFallback(url, { firecrawl? })`: calls `plainFetchHtml`; if the result
     is a **block signal** (non-200 like 403, a challenge marker, or a suspiciously
     empty body) **and** a FireCrawl base URL is configured, retries once through
     `FireCrawlClient` (residential Mac-mini tunnel). Injectable so tests never hit
     the network.

2. `apps/pipeline/src/adapters/listings/clasificados-adapter.ts` — a self-contained
   parser (uses `node-html-parser` directly + the existing `parsePrice` /
   `parseAreaM2` helpers; the table layout does not fit the generic
   `card-extractor`, so that module is left untouched).
   - **Pure parse helpers (unit-tested without network):**
     - `parseTotal(html): number | null` — reads `"<n> de <total>"`.
     - `parseResultsPage(html): { id: string; url: string; title: string }[]` —
       one entry per `a.Tahoma15blacknound` (id from href, de-duped within page;
       see Risks for the selector correction).
     - `parseDetail(html, item): ListingRow` — price (`span.arial16Black strong`),
       municipality/location, category, broker, area; composes
       `listingAddress = "<location>, Puerto Rico"` for geocoding; `source:
       "clasificados"`, `listingStatus: "active"`, `raw` = parsed subset + detail
       html snippet.
   - **`ClasificadosAdapter`** constructed with an injected `HtmlFetcher`
     (default `fetchWithFallback`), method
     `fetchListings(opts: { knownIds: Set<string>; maxDetailFetches: number; maxPages: number }): Promise<ListingRow[]>`:
     1. Enumerate results pages `offset = 0, 30, …` until `offset >= total` or
        `maxPages` or an empty page; collect unique `{id, url, title}` in order.
     2. Drop ids in `knownIds`; take the first `maxDetailFetches` remaining.
     3. For each, fetch its detail page → `parseDetail` → `ListingRow`.
     4. Return the enriched rows. Polite ~1 s delay between fetches.

3. `apps/pipeline/src/trigger/callable/scrape-clasificados.ts`
   - Task `id: "scrape.clasificados"`, `retry: slowRetry`, `maxDuration: 600`.
     Self-contained callable like `scrape.crexi-apify` (no special queue); crawl
     politeness comes from the adapter's inter-page delay.
   - Loads existing ids: `SELECT source_id FROM listings WHERE source='clasificados'`
     → `knownIds`. Calls `adapter.fetchListings({ knownIds, maxDetailFetches:
     CLASIFICADOS_MAX_DETAIL_PER_RUN, maxPages: CLASIFICADOS_MAX_PAGES })`.
   - Upserts each `ListingRow` into `listings` with `onConflictDoUpdate` on
     `(source, sourceId)` updating `lastSeenAt` — the exact block used by
     `scrape.listings-source` / `scrape.crexi-apify`.

4. `apps/pipeline/scripts/verify-clasificados.ts`
   - Operator-assisted live E2E (mirror `scripts/verify-crexi.ts`): dotenv → dynamic
     imports → run the real adapter with a small `maxDetailFetches`, upsert into the
     production `listings`, print counts + sample rows. Confirms **cloud
     reachability** and the full code path before the schedule relies on it.

5. `apps/pipeline/src/adapters/listings/__fixtures__/clasificados/`
   - Real captured HTML: `udrecomlisting-offset0.html` (a results page) and
     `comdetail.html` (one detail page), used by the adapter unit tests.

**Modified**

- `apps/pipeline/src/trigger/scheduled/weekly-market.ts` — add a
  `scrapeClasificados.triggerAndWait(...)` call (idempotency key `clasificados-<day>`)
  in the weekly run, before `matchListingToParcel` so new rows are matched the same
  run. **Free** (no per-record cost) → runs **weekly**, no monthly guard.

*(No change to `card-extractor.ts` or `schedule-budget.test.ts`. The budget test
counts files in `scheduled/`; the new task lives in `callable/`, so it stays 8/10
and green.)*

### Data flow

```
cron.weekly-market (Sun 06:00 AST, existing schedule)
  └─ scrape.clasificados                         ← NEW callable
       knownIds = existing 'clasificados' source_ids
       enumerate UDREComListing.asp?offset=… (plain fetch, windows-1252)
       → new ids (≤ cap) → fetch UDRealEstateComDetail.asp?ID= → parseDetail
       → ListingRow[] → upsert listings(source="clasificados") on (source, sourceId)
  └─ match.listing-to-parcel (existing) geocodes listingAddress → nearest parcel ≤500m
  └─ scoring / viability (existing) consumes matched listings
```

No new matching, scoring, or schema code — Clasificados writes into the same
`listings` table the rest of the pipeline already consumes.

### Field mapping → `listings`

| `listings` column | Source |
| --- | --- |
| `source` | `"clasificados"` |
| `sourceId` | numeric id from `?ID=` (results anchor) |
| `sourceUrl` | `https://www.clasificadosonline.com/UDRealEstateComDetail.asp?ID=<id>` |
| `askingPrice` | detail `span.arial16Black strong` → `parsePrice` |
| `listingTitle` | detail title (fallback: results anchor text) |
| `listingAddress` | `"<detail location/municipality>, Puerto Rico"` (composed for geocoding) |
| `areaM2Listed` | detail area via `parseAreaM2` if present, else `null` |
| `brokerName` / `brokerPhone` | detail broker block, else `null` |
| `listingStatus` | `"active"` |
| `raw` | `{ id, title, location, priceText, brokerName, detailHtml }` |
| `firstSeenAt` / `lastSeenAt` | defaults / upsert `now` |

## Error handling

- **Per-page/detail fetch failure:** retried by the fetcher, then that item is
  skipped and logged; the run continues on already-collected rows (one bad fetch ≠
  dead run).
- **Block signal on results page 0** (403 / challenge / empty): `fetchWithFallback`
  retries via FireCrawl if configured; if still blocked, throw so `slowRetry` +
  Trigger.dev observability surface it.
- **Malformed detail:** missing price/title → row recorded with `null`s (schema
  permits); results anchor with no id/href → skipped.
- **Runaway guards:** `maxPages` caps enumeration; `maxDetailFetches` caps detail
  fetches per run.
- **Idempotency:** DB upsert on `(source, sourceId)` + `idempotencyKey` on the
  trigger call.

## Testing (TDD, ≥80% new-code coverage)

- `clasificados-adapter.test.ts` (fixtures; injected stub `HtmlFetcher` — no
  network):
  - `parseTotal` reads `"30 de 1110"` → `1110`.
  - `parseResultsPage` on the real fixture → expected count of unique
    `{id, url, title}` with correct id/url/title.
  - `parseDetail` on the real fixture → correct `askingPrice` (325000),
    `listingAddress` composition, `source`/`listingStatus`.
  - `fetchListings` with a stub fetcher (results fixture for offset 0 + an empty
    page for offset 30, detail fixture for ids): asserts `offset` sequence, that
    `knownIds` are skipped, `maxDetailFetches` cap is honored, and detail fetch
    only happens for new ids.
- `html-fetcher.test.ts`: windows-1252 decode on a byte fixture; `fetchWithFallback`
  block-detection selects the fallback (both branches, mocked fetchers).
- `schedule-budget.test.ts`: unchanged, still green (no new schedule → 8/10).

## Constraints honored

- **Budget:** free source, cloud fetch, **0 new schedules** (8/10 free-tier cap),
  1 task run/week (detail fetches happen inside that single run, not as N runs).
- **ToS posture (aggressive but polite):** low request rate (~1 s between fetches,
  ~37 enumeration pages + capped detail fetches weekly), browser UA, no login,
  public listing pages only.
- **Fully automated:** wired into the existing weekly cron; steady state needs no
  manual step (the `verify-` script is a one-time operator check).

## Risks / open questions

- **Datacenter-IP blocking (low):** untested whether Clasificados blocks
  Trigger.dev cloud IPs. A defense-free legacy ASP site makes this unlikely; the
  FireCrawl fallback is the mitigation. `verify-clasificados.ts` confirms cloud
  reachability before the schedule relies on it.
- **Initial backfill latency:** ~1,110 listings ÷ `maxDetailFetches`/run means the
  first full crawl spans several weekly runs. Acceptable; the cap protects
  politeness and run limits. An operator can accelerate via the verify script.
- **Address granularity (revised, worse than first estimated):** `listingAddress`
  is composed from the results-list title text, and many titles on the main grid
  are pure marketing headlines with **no location at all** (e.g. `"Excelente
  Oportunidad de inversión!"`, `"**FULL REMODELADO DE ESQUINA**"`) — not merely
  street-level-missing as originally assumed. These rows will fail to geocode and
  won't parcel-match, but still land in `listings` with real price data (the
  existing `match.listing-to-parcel` already skips ungeocodable rows safely — no
  crash, no bad match). Improving this (e.g. sourcing location from the detail
  page instead of the results title) is a reasonable follow-on, deliberately
  deferred: it needs a broader sample of detail pages to derive a reliable
  selector, and the single fixture captured so far isn't enough evidence to build
  on (the same mistake that caused the selector bug below).
- **Results-list selector, corrected during implementation (2026-07-01):** initial
  spike research picked `a.Ver12nounder` for the per-listing anchor, verified with
  a loose `href` regex (`/ID=(\d+)/`, unanchored to path) that accidentally
  matched unrelated same-page links sharing that CSS class (e.g.
  `/PR/Services/Detail.asp?ID=42339`), inflating the apparent match count into a
  plausible-looking number. The implementer subagent hit a real mismatch against
  the committed fixture and correctly escalated instead of adjusting the
  expected test value. Ground truth: `a.Ver12nounder` is a small "featured +
  recommended elsewhere" widget (15 items, unrelated to `offset` pagination); the
  **actual main paginated grid** (exactly 30 items/page, matching `"30 de
  1110"`) lives under **`a.Tahoma15blacknound`**. Selector and expected test
  values corrected; see the implementation plan for exact values. Lesson: a
  single loosely-scoped regex probe isn't sufficient evidence for a selector —
  cross-check the match count against a known-good number (like the page-size
  footer) before trusting it.
- **Footer-total parsing brittleness:** if `"<n> de <total>"` changes, `maxPages`
  and the empty-page stop condition still bound the crawl safely.
