# Listings Phase 1B — Clasificados Commercial-for-Sale (Lane A) Design

**Date:** 2026-07-01
**Status:** Approved (brainstorm)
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
the **Mac-mini FireCrawl worker (Lane A)** plus standing up a new `@cw/scraper`
runtime, and that Phase 0 recon "hit the search form." A fresh live spike corrects
both:

1. **The Phase 0 recon URL (`UDRealEstateNNSearch.asp`) is stale — it 404s.** The
   57 KB fixture recon captured was Clasificados' IIS custom-error ("sorry") page,
   not a search form or results. That is why it showed 0 listing anchors.
2. **Clasificados is plain server-rendered HTML with no bot defenses.** A bare
   `curl` (browser UA) returns full listing HTML — **HTTP 200, no Cloudflare, no
   JS/SPA, no login**. FireCrawl / a headless browser / a residential IP are **not
   required** for this source. (Contrast: Crexi is a Cloudflare-protected SPA,
   which is why it went Lane B / Apify.)
3. **The page is `windows-1252` encoded.** Bytes must be decoded windows-1252 →
   UTF-8 before parsing, or accented text is mojibake. (This encoding is also what
   made the original recon's `grep` silently treat the file as binary and report
   "0 matches.")

**Consequence:** Phase 1B does **not** need the Mac-mini worker or a new runtime.
It runs as a plain-`fetch` Trigger.dev **cloud** task, identical in shape to every
other pipeline task. This is simpler, uniform, and removes an infra dependency.

### Verified endpoints & selectors

| Concern | Value |
| --- | --- |
| Commercial for-sale results | `GET /UDREComListing.asp?RESPueblos=&Category=&LowPrice=&HighPrice=&IncPrecio=&Submit2=Buscar&Area=&offset=<N>` |
| Pagination | `offset` in steps of **30**; footer text `"<shown> de <total>"` (e.g. `30 de 1110`) → **~1,110 listings**, ~37 pages |
| Detail page (per listing) | `/UDRealEstateComDetail.asp?ID=<numeric>` |
| Card container | `div.dv-classified-container` |
| Listing id | numeric, parsed from the card's detail-link href `?ID=<n>` (not a DOM attribute) |
| Card link | `a.a-photo-link[href="/UDRealEstateComDetail.asp?ID=…"]` |
| Card title / barrio | `span.Tahoma12nounder` |
| Card municipality | `span.Tahoma9nounder` (e.g. `", Salinas"`) |
| Card price | `$` money string within the card (e.g. `$325,000`) |
| Detail-only fields | broker name + phone, category (`Comercial - Business`), description, images |
| Host base | `https://www.clasificadosonline.com` |

## Scope

**In scope:** Clasificados **commercial for-sale** (`ComercialVenta` /
`UDREComListing.asp`), end-to-end: adapter → cloud task → wire into existing weekly
schedule → existing parcel matching.

**Out of scope (YAGNI / deferred):**
- Residential and land/`Terreno` categories (`RealEstate.asp` /
  `UDRealEstateDetail.asp`) — separate follow-on.
- Per-listing **detail-page enrichment** (fetching all ~1,110 `…ComDetail.asp`
  pages for broker/phone/exact-street/area). v1 takes only what the **result card**
  exposes. Detail enrichment is a later, bounded step.
- Historical backfill beyond the currently-listed inventory.

## Architecture

Mirror the proven Phase 1A adapter + callable-task pattern; run in Trigger.dev
cloud. No new schedule (stays within the free-tier **10-schedule** cap — currently
8/10; this adds 0).

### Components

**New**

1. `apps/pipeline/src/adapters/listings/html-fetcher.ts`
   - `type HtmlFetcher = (url: string) => Promise<string>` — returns decoded
     UTF-8 HTML.
   - `plainFetchHtml`: `fetch` with a desktop browser `User-Agent` +
     `Accept-Language`, follows redirects, reads the body as bytes, decodes
     **windows-1252** via `TextDecoder("windows-1252")`.
   - `fetchWithFallback(url, { firecrawl? })`: calls `plainFetchHtml`; if the
     response is a **block signal** (non-200 such as 403, a challenge marker, or a
     suspiciously empty body) **and** a FireCrawl base URL is configured, retries
     once through `FireCrawlClient` (routes via the residential Mac-mini tunnel).
     Injectable so tests never hit the network.

2. `apps/pipeline/src/adapters/listings/clasificados-adapter.ts`
   - `class ClasificadosAdapter` with `fetchListings(): Promise<ListingRow[]>`,
     constructed with an injected `HtmlFetcher` (default = `fetchWithFallback`).
   - Fetches page 0, parses the `"<n> de <total>"` footer to learn `total`, then
     paginates `offset = 0, 30, 60, …` until `offset >= total` **or** a
     `MAX_PAGES` safety cap, **or** a page yields no new ids.
   - Per page: `extractListings(html, CLASIFICADOS_SELECTORS)` (shared
     `card-extractor`). Composes `listingAddress = "<title/barrio>, <municipality>,
     Puerto Rico"` so the existing matcher can geocode it. `source: "clasificados"`,
     `listingStatus: "active"`.
   - De-dupes by `sourceId` across pages. Polite ~1 s delay between page fetches.

3. `apps/pipeline/src/trigger/callable/scrape-clasificados.ts`
   - Task `id: "scrape.clasificados"`, `retry: slowRetry`, bounded `maxDuration`.
     Self-contained callable like `scrape.crexi-apify` (no special queue); crawl
     politeness comes from the adapter's inter-page delay.
   - Instantiates `ClasificadosAdapter`, upserts each `ListingRow` into `listings`
     with `onConflictDoUpdate` on `(source, sourceId)` updating `lastSeenAt` — the
     exact upsert block used by `scrape.listings-source` / `scrape.crexi-apify`.

4. `apps/pipeline/scripts/verify-clasificados.ts`
   - Operator-assisted live E2E sanity check (mirror `scripts/verify-crexi.ts`):
     run the real fetch, print counts + a few sample rows, confirm inserts.

5. `apps/pipeline/src/adapters/listings/__fixtures__/clasificados/`
   - Real captured HTML: a results page (`udrecomlisting-offset0.html`) and one
     detail page, used by the adapter unit tests.

**Modified**

- `apps/pipeline/src/adapters/listings/card-extractor.ts` — add optional
  `idFromHref?: RegExp` to `CardSelectors`; when present, `sourceId` is captured
  from the link href instead of a card attribute. Backward-compatible (existing
  attribute path unchanged).
- `apps/pipeline/src/trigger/scheduled/weekly-market.ts` — add a
  `scrapeClasificados.triggerAndWait(...)` call (idempotency key `clasificados-<day>`)
  in the weekly run. It's **free** (no per-record cost), so it runs **weekly** with
  no monthly guard (unlike Crexi). Placed alongside the listings batch, before
  `matchListingToParcel` so new rows are matched in the same run.

### Data flow

```
cron.weekly-market (Sun 06:00 AST, existing schedule)
  └─ scrape.clasificados               ← NEW callable
       paginate UDREComListing.asp (plain fetch, windows-1252)
       → extractListings(card selectors) → ListingRow[]
       → upsert listings(source="clasificados") on (source, sourceId)
  └─ match.listing-to-parcel (existing) geocodes listingAddress → nearest parcel ≤500m
  └─ scoring / viability (existing) consumes matched listings
```

No new matching, scoring, or schema code — Clasificados writes into the same
`listings` table the rest of the pipeline already consumes.

### Field mapping → `listings`

| `listings` column | Source |
| --- | --- |
| `source` | `"clasificados"` |
| `sourceId` | numeric id from `?ID=` |
| `sourceUrl` | `https://www.clasificadosonline.com/UDRealEstateComDetail.asp?ID=<id>` |
| `askingPrice` | `parsePrice($ money string)` (existing helper) |
| `listingTitle` | card title (`Tahoma12nounder`) |
| `listingAddress` | `"<title>, <municipality>, Puerto Rico"` (composed for geocoding) |
| `areaM2Listed` | `parseAreaM2` if area present on card, else `null` |
| `brokerName` / `brokerPhone` | `null` in v1 (detail-page only; deferred) |
| `listingStatus` | `"active"` |
| `raw` | `{ html: <card outerHTML> }` |
| `firstSeenAt` / `lastSeenAt` | defaults / upsert `now` |

## Error handling

- **Per-page fetch failure:** retried by the fetcher, then that page is skipped and
  logged; the run continues on already-collected rows (one bad page ≠ dead run).
- **Block signal on page 0** (403 / challenge / empty): `fetchWithFallback` retries
  via FireCrawl if configured; if still blocked, throw so `slowRetry` + Trigger.dev
  observability surface it.
- **Malformed card:** missing price/title → row recorded with `null`s (schema
  permits); card with no id/href → skipped.
- **Runaway guard:** `MAX_PAGES` cap regardless of parsed `total`.
- **Idempotency:** DB upsert on `(source, sourceId)` + `idempotencyKey` on the
  trigger call.

## Testing (TDD, ≥80% new-code coverage)

- `clasificados-adapter.test.ts` (fixtures, injected stub `HtmlFetcher` — no
  network): card extraction (ids, titles, municipalities, prices), `offset`
  pagination sequence + stop condition, address composition, cross-page de-dup,
  `ListingRow` mapping.
- `html-fetcher` unit: windows-1252 decode on a byte fixture; `fetchWithFallback`
  block-detection + fallback selection (both branches, mocked fetchers).
- `card-extractor.test.ts`: add a case for the new `idFromHref` branch (existing
  attribute cases stay green).
- `schedule-budget.test.ts`: unchanged and still passing (no new schedule → stays
  8/10).

## Constraints honored

- **Budget:** free source, cloud fetch, **0 new schedules** (8/10 free-tier cap).
- **ToS posture (aggressive but polite):** low request rate (~1 s/page, ~37 pages
  weekly), browser UA, no login, public listing pages only.
- **Fully automated:** wired into the existing weekly cron; no manual step in
  steady state (the `verify-` script is operator-assisted, one-time).

## Risks / open questions

- **Datacenter-IP blocking (low):** untested whether Clasificados blocks
  Trigger.dev cloud IPs. A defense-free legacy ASP site makes this unlikely; the
  FireCrawl fallback is the mitigation. The `verify-` script confirms cloud
  reachability before the schedule relies on it.
- **Address granularity:** v1 `listingAddress` is barrio + municipality (no
  street), so matches are coarser than Crexi's. Acceptable for a free source;
  detail-page enrichment can tighten it later.
- **Footer-total parsing brittleness:** if the `"<n> de <total>"` text changes, the
  `MAX_PAGES` cap and empty-page stop condition still bound the crawl safely.
