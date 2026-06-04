# Phase 1D — Market Intelligence Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Detect active for-sale listings and upcoming auctions, match them to parcels so they feed the availability score, and discover/extract municipal POT zoning overlays.

**Architecture:** Listing source adapters share one `ListingRow` contract and run through the shipped `FireCrawlClient`. A `GeocodingClient` + PostGIS nearest-parcel query powers a fuzzy listing→parcel matcher (confidence-scored). TS-native PDF parsing (`unpdf`, addendum D18) handles auction and POT documents. POT is two-stage: FireCrawl `/map` discovery → content-hash-gated FireCrawl `/scrape` + Claude Haiku rule extraction. Two new schedules (`cron.weekly-market`, `cron.daily-pot`) drive it.

**Tech Stack:** TypeScript (Node 20 LTS), Trigger.dev v4, FireCrawl (self-hosted Docker :3002), Drizzle ORM + PostGIS, `unpdf`, Google Geocoding API, Anthropic SDK (Claude Haiku), Vitest.

**Spec references:**
- Base: [`2026-05-19-parcel-pipeline-and-dashboard-design.md`](../specs/2026-05-19-parcel-pipeline-and-dashboard-design.md) (§5 Tiers 3–5, §8 listings/auctions tables, §9 availability)
- Addendum: [`2026-05-29-phase-1cde-scoring-market-hardening.md`](../specs/2026-05-29-phase-1cde-scoring-market-hardening.md) (§3, decisions D17/D18/D23/D26)

**Predecessor:** Phase 1C complete (scoring live; availability score already reads `listings` + `auction_events`). All target tables (`listings`, `auction_events`, `pot_sources`, `pot_rules`) already exist.

**Working directory:** `/Users/foleyfamily/Documents/Projects/Claude OS/Car Wash/car-wash-platform/`.

---

## File Structure

```
car-wash-platform/apps/pipeline/src/
├── adapters/
│   ├── listings/
│   │   ├── listing-types.ts            NEW + .test.ts   (ListingRow, parseHtmlListings helper)
│   │   ├── loopnet-adapter.ts          NEW + .test.ts
│   │   ├── crexi-adapter.ts            NEW + .test.ts
│   │   ├── red-atlas-adapter.ts        NEW + .test.ts
│   │   └── pr-sothebys-adapter.ts      NEW + .test.ts
│   ├── auctions/
│   │   ├── auction-types.ts            NEW + .test.ts
│   │   ├── crim-subastas-adapter.ts    NEW + .test.ts   (graceful-[] until creds, D17)
│   │   ├── pridco-adapter.ts           NEW + .test.ts
│   │   └── hacienda-adapter.ts         NEW + .test.ts
│   ├── geocoding-client.ts             NEW + .test.ts
│   ├── pdf-parser.ts                   NEW + .test.ts   (unpdf wrapper, D18)
│   └── pot/
│       ├── pot-discovery.ts            NEW + .test.ts
│       └── pot-extractor.ts            NEW + .test.ts   (Claude Haiku, D26)
├── shared/
│   ├── listing-matcher.ts              NEW + .test.ts
│   └── auction-matcher.ts              NEW + .test.ts
└── trigger/
    ├── callable/
    │   ├── scrape-listings-source.ts   NEW
    │   ├── match-listing-to-parcel.ts  NEW
    │   ├── scrape-auctions-source.ts   NEW
    │   ├── match-auction-to-parcel.ts  NEW
    │   ├── discover-pot-municipio.ts   NEW
    │   └── extract-pot-source.ts       NEW
    └── scheduled/
        ├── weekly-market.ts            NEW
        └── daily-pot.ts                NEW
```

**Conventions** identical to 1A–1C. Live HTML/PDF structure that can't be known ahead of time is taken as adapter constructor config and verified in the smoke task (same approach the 1A/1B plan used for MIPR field names).

---

## Pre-Implementation Checklist

- [ ] `git checkout -b phase-1d-market`
- [ ] Phase 1C merged; `pnpm -r test` green
- [ ] FireCrawl Docker healthy: `docker ps --filter name=firecrawl` (see base STATUS §13)
- [ ] `GOOGLE_PLACES_API_KEY` present (also used for Geocoding); `GOOGLE_API_KEY_BACKUP` present
- [ ] Add `ANTHROPIC_API_KEY` to `.env` + `.env.example` (Task 65 first uses it)
- [ ] Install deps: `pnpm --filter @cw/pipeline add unpdf @anthropic-ai/sdk`

---

## Task 55: Listing contract + HTML extraction helper (TDD)

**Files:**
- Create: `apps/pipeline/src/adapters/listings/listing-types.ts`
- Create: `apps/pipeline/src/adapters/listings/listing-types.test.ts`

- [ ] **Step 1: Write the failing test**

```typescript
// apps/pipeline/src/adapters/listings/listing-types.test.ts
import { describe, it, expect } from "vitest";
import { parsePrice, parseAreaM2 } from "./listing-types";

describe("parsePrice", () => {
  it("parses common money formats to a number", () => {
    expect(parsePrice("$1,250,000")).toBe(1250000);
    expect(parsePrice("1.2M")).toBe(1200000);
    expect(parsePrice("$850K")).toBe(850000);
    expect(parsePrice("Call for price")).toBeNull();
  });
});

describe("parseAreaM2", () => {
  it("converts sqft and acres to square metres", () => {
    expect(parseAreaM2("10,000 sq ft")).toBeCloseTo(929.03, 1);
    expect(parseAreaM2("2 acres")).toBeCloseTo(8093.71, 1);
    expect(parseAreaM2("1500 m2")).toBe(1500);
    expect(parseAreaM2("unknown")).toBeNull();
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `pnpm --filter @cw/pipeline test listing-types`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement**

```typescript
// apps/pipeline/src/adapters/listings/listing-types.ts
import type { ListingStatus } from "@cw/types";

export interface ListingRow {
  source: string;
  sourceId: string;
  sourceUrl: string;
  askingPrice: number | null;
  listingTitle: string | null;
  listingAddress: string | null;
  areaM2Listed: number | null;
  brokerName: string | null;
  brokerPhone: string | null;
  listingStatus: ListingStatus;
  raw: unknown;
}

const SQFT_TO_M2 = 0.092903;
const ACRE_TO_M2 = 4046.8564;

export function parsePrice(text: string | null | undefined): number | null {
  if (!text) return null;
  const t = text.replace(/[, ]/g, "").toUpperCase();
  const m = t.match(/\$?([\d.]+)(M|K)?/);
  if (!m) return null;
  let n = Number(m[1]);
  if (!Number.isFinite(n)) return null;
  if (m[2] === "M") n *= 1_000_000;
  else if (m[2] === "K") n *= 1_000;
  return n >= 1000 ? n : null; // ignore obviously-non-price values
}

export function parseAreaM2(text: string | null | undefined): number | null {
  if (!text) return null;
  const t = text.toLowerCase().replace(/,/g, "");
  const num = Number((t.match(/([\d.]+)/) ?? [])[1]);
  if (!Number.isFinite(num)) return null;
  if (/acre/.test(t)) return num * ACRE_TO_M2;
  if (/sq\s?ft|sqft|ft2|ft²/.test(t)) return num * SQFT_TO_M2;
  if (/m2|m²|metro/.test(t)) return num;
  return null;
}
```

- [ ] **Step 4: Run to verify it passes**

Run: `pnpm --filter @cw/pipeline test listing-types`
Expected: PASS (2 tests, 8 assertions).

- [ ] **Step 5: Commit**

```bash
git add apps/pipeline/src/adapters/listings/listing-types.ts apps/pipeline/src/adapters/listings/listing-types.test.ts
git commit -m "feat(pipeline): ListingRow contract + price/area parsers (TDD)"
```

---

## Task 56: LoopNet + Crexi + Red Atlas + Sotheby's adapters (TDD)

All four share one shape: take a `FireCrawlClient`, scrape a PR-commercial search URL, return `ListingRow[]`. They differ only in their search URL and field extraction. Selectors are taken as config and verified in the Task 61 smoke (per the MIPR precedent).

**Files:**
- Create: `apps/pipeline/src/adapters/listings/loopnet-adapter.ts` + `.test.ts`
- Create: `apps/pipeline/src/adapters/listings/crexi-adapter.ts` + `.test.ts`
- Create: `apps/pipeline/src/adapters/listings/red-atlas-adapter.ts` + `.test.ts`
- Create: `apps/pipeline/src/adapters/listings/pr-sothebys-adapter.ts` + `.test.ts`

> **Broker source #14 (D23):** deferred. Documented as a stub slot; not built here. When a scrapable broker candidate is confirmed, copy the LoopNet adapter as the template.

- [ ] **Step 1: Inspect the shipped FireCrawl client**

Run: `sed -n '1,60p' apps/pipeline/src/adapters/firecrawl-client.ts`
Note the method used to fetch markdown/HTML (e.g. `scrape(url)` → `{ markdown, html }`). The adapters call that method.

- [ ] **Step 2: Write the LoopNet test (representative)**

```typescript
// apps/pipeline/src/adapters/listings/loopnet-adapter.test.ts
import { describe, it, expect, vi } from "vitest";
import { LoopNetAdapter } from "./loopnet-adapter";

const SAMPLE_HTML = `
<div class="placard" data-id="LN-123">
  <a class="listing-link" href="/Listing/100-PR-2/123">
    <span class="title">Commercial Lot — Bayamón</span>
  </a>
  <span class="price">$1,250,000</span>
  <span class="address">100 PR-2, Bayamón, PR</span>
  <span class="area">1.5 acres</span>
  <span class="broker">Jane Broker</span>
</div>`;

describe("LoopNetAdapter", () => {
  it("extracts listing rows from FireCrawl HTML", async () => {
    const fc = { scrape: vi.fn().mockResolvedValue({ html: SAMPLE_HTML, markdown: "" }) };
    const adapter = new LoopNetAdapter(fc as never);
    const rows = await adapter.fetchListings();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      source: "loopnet",
      sourceId: "LN-123",
      askingPrice: 1250000,
      listingTitle: "Commercial Lot — Bayamón",
      listingAddress: "100 PR-2, Bayamón, PR",
      listingStatus: "active",
    });
    expect(rows[0].areaM2Listed).toBeCloseTo(1.5 * 4046.8564, 0);
    expect(rows[0].sourceUrl).toContain("/Listing/100-PR-2/123");
  });

  it("returns [] when no placards present", async () => {
    const fc = { scrape: vi.fn().mockResolvedValue({ html: "<div></div>", markdown: "" }) };
    const adapter = new LoopNetAdapter(fc as never);
    expect(await adapter.fetchListings()).toEqual([]);
  });
});
```

- [ ] **Step 3: Run to verify it fails**

Run: `pnpm --filter @cw/pipeline test loopnet-adapter`
Expected: FAIL — module not found.

- [ ] **Step 4: Implement LoopNet (template for the others)**

```typescript
// apps/pipeline/src/adapters/listings/loopnet-adapter.ts
import { parse } from "node-html-parser";
import type { FireCrawlClient } from "../firecrawl-client";
import { parsePrice, parseAreaM2, type ListingRow } from "./listing-types";

const SEARCH_URL = "https://www.loopnet.com/search/commercial-real-estate/puerto-rico/for-sale/";
const BASE = "https://www.loopnet.com";

export class LoopNetAdapter {
  constructor(private readonly firecrawl: FireCrawlClient) {}

  async fetchListings(): Promise<ListingRow[]> {
    const { html } = await this.firecrawl.scrape(SEARCH_URL);
    const root = parse(html ?? "");
    const rows: ListingRow[] = [];
    for (const card of root.querySelectorAll(".placard")) {
      const id = card.getAttribute("data-id");
      const link = card.querySelector("a.listing-link");
      const href = link?.getAttribute("href") ?? null;
      if (!id || !href) continue;
      rows.push({
        source: "loopnet",
        sourceId: id,
        sourceUrl: href.startsWith("http") ? href : `${BASE}${href}`,
        askingPrice: parsePrice(card.querySelector(".price")?.text),
        listingTitle: card.querySelector(".title")?.text?.trim() ?? null,
        listingAddress: card.querySelector(".address")?.text?.trim() ?? null,
        areaM2Listed: parseAreaM2(card.querySelector(".area")?.text),
        brokerName: card.querySelector(".broker")?.text?.trim() ?? null,
        brokerPhone: null,
        listingStatus: "active",
        raw: { html: card.toString() },
      });
    }
    return rows;
  }
}
```

- [ ] **Step 5: Implement Crexi, Red Atlas, Sotheby's**

Each is the LoopNet template with its own `source`, `SEARCH_URL`, `BASE`, and selectors. Write a sibling test for each mirroring Step 2 with that source's sample HTML, then implement:

```typescript
// crexi-adapter.ts   → source "crexi",   SEARCH_URL "https://www.crexi.com/properties?locations[]=Puerto%20Rico&types[]=Land"
// red-atlas-adapter.ts→ source "red_atlas", SEARCH_URL "https://www.redatlaspr.com/en/comercial?operation=sale"
// pr-sothebys-adapter.ts → source "pr_sothebys", SEARCH_URL "https://www.sothebysrealty.com/eng/sales/pr/commercial"
```

For each, the selectors (`.placard`, `.price`, etc.) are **placeholders verified in Task 61** — when smoke shows the real DOM, update the `querySelector` strings in that one adapter. Keep the test fixtures matching whatever selectors the adapter uses so unit tests stay green.

- [ ] **Step 6: Run all four, verify pass**

Run: `pnpm --filter @cw/pipeline test listings`
Expected: PASS (4 adapters).

- [ ] **Step 7: Commit**

```bash
git add apps/pipeline/src/adapters/listings/
git commit -m "feat(pipeline): LoopNet/Crexi/RedAtlas/Sothebys listing adapters (TDD)"
```

---

## Task 57: `scrape.listings-source` task

**Files:**
- Create: `apps/pipeline/src/trigger/callable/scrape-listings-source.ts`
- Modify: `apps/pipeline/src/index.ts`

- [ ] **Step 1: Write the task**

```typescript
// apps/pipeline/src/trigger/callable/scrape-listings-source.ts
import { task, logger } from "@trigger.dev/sdk";
import { db } from "@cw/db";
import { listings } from "@cw/db/schema";
import { FireCrawlClient } from "../../adapters/firecrawl-client";
import { LoopNetAdapter } from "../../adapters/listings/loopnet-adapter";
import { CrexiAdapter } from "../../adapters/listings/crexi-adapter";
import { RedAtlasAdapter } from "../../adapters/listings/red-atlas-adapter";
import { PrSothebysAdapter } from "../../adapters/listings/pr-sothebys-adapter";
import type { ListingRow } from "../../adapters/listings/listing-types";
import { firecrawlQueue } from "../queues";
import { slowRetry } from "../retry-policies";

type Source = "loopnet" | "crexi" | "red_atlas" | "pr_sothebys";

interface Payload {
  source: Source;
}

export const scrapeListingsSource = task({
  id: "scrape.listings-source",
  queue: firecrawlQueue,
  retry: slowRetry,
  run: async (payload: Payload) => {
    const baseUrl = process.env.FIRECRAWL_BASE_URL;
    if (!baseUrl) throw new Error("FIRECRAWL_BASE_URL is not configured");
    const fc = new FireCrawlClient(baseUrl, process.env.FIRECRAWL_API_KEY);

    const adapters: Record<Source, { fetchListings(): Promise<ListingRow[]> }> = {
      loopnet: new LoopNetAdapter(fc),
      crexi: new CrexiAdapter(fc),
      red_atlas: new RedAtlasAdapter(fc),
      pr_sothebys: new PrSothebysAdapter(fc),
    };
    const adapter = adapters[payload.source];
    if (!adapter) throw new Error(`Unknown listing source '${payload.source}'`);

    const rows = await adapter.fetchListings();
    logger.log(`${payload.source}: ${rows.length} listings`, { source: payload.source });

    const now = new Date();
    let upserted = 0;
    for (const r of rows) {
      await db
        .insert(listings)
        .values({
          source: r.source,
          sourceId: r.sourceId,
          sourceUrl: r.sourceUrl,
          askingPrice: r.askingPrice?.toString(),
          listingTitle: r.listingTitle,
          listingAddress: r.listingAddress,
          areaM2Listed: r.areaM2Listed?.toString(),
          brokerName: r.brokerName,
          brokerPhone: r.brokerPhone,
          listingStatus: r.listingStatus,
          raw: r.raw,
          lastSeenAt: now,
        })
        .onConflictDoUpdate({
          target: [listings.source, listings.sourceId],
          set: {
            sourceUrl: r.sourceUrl,
            askingPrice: r.askingPrice?.toString(),
            listingTitle: r.listingTitle,
            listingAddress: r.listingAddress,
            areaM2Listed: r.areaM2Listed?.toString(),
            brokerName: r.brokerName,
            listingStatus: r.listingStatus,
            raw: r.raw,
            lastSeenAt: now,
          },
        });
      upserted++;
    }
    return { source: payload.source, upserted };
  },
});
```

- [ ] **Step 2: Export + typecheck + commit**

Add to `apps/pipeline/src/index.ts`:
```typescript
export { scrapeListingsSource } from "./trigger/callable/scrape-listings-source.js";
```

Run: `pnpm --filter @cw/pipeline typecheck`
Expected: PASS

```bash
git add apps/pipeline/src/trigger/callable/scrape-listings-source.ts apps/pipeline/src/index.ts
git commit -m "feat(pipeline): scrape.listings-source task"
```

---

## Task 58: Geocoding client (TDD)

**Files:**
- Create: `apps/pipeline/src/adapters/geocoding-client.ts` + `.test.ts`

- [ ] **Step 1: Write the failing test**

```typescript
// apps/pipeline/src/adapters/geocoding-client.test.ts
import { describe, it, expect, vi } from "vitest";
import { GeocodingClient } from "./geocoding-client";

describe("GeocodingClient", () => {
  it("returns lon/lat for a successful geocode", async () => {
    const fetcher = vi.fn().mockResolvedValue({
      status: "OK",
      results: [{ geometry: { location: { lat: 18.4, lng: -66.1 } } }],
    });
    const client = new GeocodingClient("key", fetcher);
    const point = await client.geocode("100 PR-2, Bayamón, PR");
    expect(point).toEqual({ lon: -66.1, lat: 18.4 });
  });

  it("returns null on ZERO_RESULTS", async () => {
    const fetcher = vi.fn().mockResolvedValue({ status: "ZERO_RESULTS", results: [] });
    const client = new GeocodingClient("key", fetcher);
    expect(await client.geocode("nowhere")).toBeNull();
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `pnpm --filter @cw/pipeline test geocoding-client`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement**

```typescript
// apps/pipeline/src/adapters/geocoding-client.ts
export interface GeoPoint { lon: number; lat: number; }

interface GeocodeResponse {
  status: string;
  results: Array<{ geometry: { location: { lat: number; lng: number } } }>;
}

export type GeocodeFetcher = (url: string) => Promise<GeocodeResponse>;

const defaultFetcher: GeocodeFetcher = async (url) => {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Geocode failed: ${res.status}`);
  return (await res.json()) as GeocodeResponse;
};

export class GeocodingClient {
  constructor(
    private readonly apiKey: string,
    private readonly fetcher: GeocodeFetcher = defaultFetcher
  ) {}

  async geocode(address: string): Promise<GeoPoint | null> {
    const url =
      `https://maps.googleapis.com/maps/api/geocode/json` +
      `?address=${encodeURIComponent(address)}&components=country:PR&key=${this.apiKey}`;
    const data = await this.fetcher(url);
    if (data.status !== "OK" || data.results.length === 0) return null;
    const loc = data.results[0].geometry.location;
    return { lon: loc.lng, lat: loc.lat };
  }
}
```

- [ ] **Step 4: Run to verify it passes**

Run: `pnpm --filter @cw/pipeline test geocoding-client`
Expected: PASS (2 tests).

- [ ] **Step 5: Commit**

```bash
git add apps/pipeline/src/adapters/geocoding-client.ts apps/pipeline/src/adapters/geocoding-client.test.ts
git commit -m "feat(pipeline): Google Geocoding client (TDD)"
```

---

## Task 59: Listing→parcel matcher (TDD)

Pure confidence scoring; the PostGIS nearest-parcel lookup is injected so the matcher is unit-testable.

**Files:**
- Create: `apps/pipeline/src/shared/listing-matcher.ts` + `.test.ts`

- [ ] **Step 1: Write the failing test**

```typescript
// apps/pipeline/src/shared/listing-matcher.test.ts
import { describe, it, expect } from "vitest";
import { scoreMatch } from "./listing-matcher";

describe("scoreMatch", () => {
  it("high confidence when very close and area agrees", () => {
    const c = scoreMatch({ distanceM: 20, listingAreaM2: 5000, parcelAreaM2: 5100 });
    expect(c).toBeGreaterThanOrEqual(0.9);
  });

  it("lower confidence when far apart", () => {
    const c = scoreMatch({ distanceM: 400, listingAreaM2: null, parcelAreaM2: 5000 });
    expect(c).toBeLessThan(0.7);
  });

  it("returns 0 beyond the hard distance cutoff", () => {
    expect(scoreMatch({ distanceM: 1000, listingAreaM2: 5000, parcelAreaM2: 5000 })).toBe(0);
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `pnpm --filter @cw/pipeline test listing-matcher`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement**

```typescript
// apps/pipeline/src/shared/listing-matcher.ts
import { clamp } from "../scoring/curves";

const DISTANCE_CUTOFF_M = 500;

export interface MatchInput {
  distanceM: number;
  listingAreaM2: number | null;
  parcelAreaM2: number | null;
}

/**
 * Confidence in [0,1]. Distance is the dominant signal (0m→1.0, 500m→0);
 * area agreement adds up to +0.2 when both areas are known and within 20%.
 */
export function scoreMatch(input: MatchInput): number {
  if (input.distanceM > DISTANCE_CUTOFF_M) return 0;
  const distScore = 1 - input.distanceM / DISTANCE_CUTOFF_M; // 1.0 → 0
  let areaBonus = 0;
  if (input.listingAreaM2 && input.parcelAreaM2) {
    const ratio = Math.min(input.listingAreaM2, input.parcelAreaM2) /
      Math.max(input.listingAreaM2, input.parcelAreaM2);
    if (ratio >= 0.8) areaBonus = 0.2 * ((ratio - 0.8) / 0.2);
  }
  return clamp(Number((0.8 * distScore + areaBonus).toFixed(2)), 0, 1);
}
```

- [ ] **Step 4: Run to verify it passes**

Run: `pnpm --filter @cw/pipeline test listing-matcher`
Expected: PASS (3 tests).

- [ ] **Step 5: Commit**

```bash
git add apps/pipeline/src/shared/listing-matcher.ts apps/pipeline/src/shared/listing-matcher.test.ts
git commit -m "feat(pipeline): listing→parcel match confidence scorer (TDD)"
```

---

## Task 60: `match.listing-to-parcel` task

**Files:**
- Create: `apps/pipeline/src/trigger/callable/match-listing-to-parcel.ts`
- Modify: `apps/pipeline/src/index.ts`

- [ ] **Step 1: Write the task**

```typescript
// apps/pipeline/src/trigger/callable/match-listing-to-parcel.ts
import { task, logger } from "@trigger.dev/sdk";
import { sql, eq, isNull } from "drizzle-orm";
import { db } from "@cw/db";
import { listings } from "@cw/db/schema";
import { GeocodingClient } from "../../adapters/geocoding-client";
import { scoreMatch } from "../../shared/listing-matcher";
import { placesQueue } from "../queues";
import { standardRetry } from "../retry-policies";

export const matchListingToParcel = task({
  id: "match.listing-to-parcel",
  queue: placesQueue, // shares Google quota with Places
  retry: standardRetry,
  run: async () => {
    const apiKey = process.env.GOOGLE_PLACES_API_KEY ?? process.env.GOOGLE_API_KEY_BACKUP;
    if (!apiKey) throw new Error("No Google API key for geocoding");
    const geo = new GeocodingClient(apiKey);

    // Unmatched active listings with an address.
    const unmatched = await db
      .select({
        id: listings.id, address: listings.listingAddress, area: listings.areaM2Listed,
      })
      .from(listings)
      .where(sql`${listings.matchedCatastro} IS NULL AND ${listings.listingAddress} IS NOT NULL AND ${listings.listingStatus} = 'active'`);

    let matched = 0, lowConfidence = 0;
    for (const l of unmatched) {
      const point = await geo.geocode(l.address!);
      if (!point) continue;

      const nearest = await db.execute<{ catastro: string; dist_m: number; area_m2: string }>(sql`
        SELECT catastro, area_m2,
               ST_Distance(centroid::geography, ST_SetSRID(ST_MakePoint(${point.lon}, ${point.lat}),4326)::geography) AS dist_m
        FROM parcels
        WHERE ST_DWithin(centroid::geography, ST_SetSRID(ST_MakePoint(${point.lon}, ${point.lat}),4326)::geography, 500)
        ORDER BY dist_m ASC LIMIT 1
      `);
      const n = nearest[0];
      if (!n) continue;

      const confidence = scoreMatch({
        distanceM: n.dist_m,
        listingAreaM2: l.area === null ? null : Number(l.area),
        parcelAreaM2: Number(n.area_m2),
      });
      if (confidence === 0) continue;
      if (confidence < 0.7) lowConfidence++;

      await db.update(listings)
        .set({ matchedCatastro: n.catastro, matchConfidence: confidence.toFixed(2) })
        .where(eq(listings.id, l.id));
      matched++;
    }

    logger.log(`Matched ${matched} listings (${lowConfidence} below 0.7 confidence — review)`, {});
    return { matched, lowConfidence };
  },
});
```

- [ ] **Step 2: Export + typecheck + commit**

Add to `apps/pipeline/src/index.ts`:
```typescript
export { matchListingToParcel } from "./trigger/callable/match-listing-to-parcel.js";
```

Run: `pnpm --filter @cw/pipeline typecheck`
Expected: PASS

```bash
git add apps/pipeline/src/trigger/callable/match-listing-to-parcel.ts apps/pipeline/src/index.ts
git commit -m "feat(pipeline): match.listing-to-parcel task"
```

---

## Task 61: Live smoke — listings + matching

**Files:** none (live verification)

- [ ] **Step 1: dev-run**, `cd apps/pipeline && pnpm trigger:dev`.
- [ ] **Step 2:** Run `scrape.listings-source` `{ "source": "loopnet" }`. If `upserted: 0`, the selectors don't match the live DOM. FireCrawl-scrape the URL manually, inspect the HTML, and **update that adapter's selectors + its test fixture** (Task 56). Repeat per source.
- [ ] **Step 3:** Verify: `SELECT source, COUNT(*) FROM listings GROUP BY source;`
- [ ] **Step 4:** Run `match.listing-to-parcel`. Verify:
  ```sql
  SELECT COUNT(*) FILTER (WHERE matched_catastro IS NOT NULL) AS matched,
         COUNT(*) FILTER (WHERE match_confidence < 0.7) AS needs_review
  FROM listings;
  ```
- [ ] **Step 5:** Record counts for STATUS §10.

---

## Task 62: PDF parser utility (TDD)

TS-native, per addendum D18.

**Files:**
- Create: `apps/pipeline/src/adapters/pdf-parser.ts` + `.test.ts`

- [ ] **Step 1: Write the failing test**

```typescript
// apps/pipeline/src/adapters/pdf-parser.test.ts
import { describe, it, expect } from "vitest";
import { extractAuctionRows } from "./pdf-parser";

describe("extractAuctionRows", () => {
  it("pulls catastro + min bid + date lines from PDF text", () => {
    const text = `
AVISO DE SUBASTA
Catastro: 083-040-016-92  Deuda: $12,500.00  Fecha: 2026-07-15
Catastro 060-000-001-01 Deuda $8,000 Fecha 2026-08-01
`;
    const rows = extractAuctionRows(text);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ catastro: "083-040-016-92", minimumBid: 12500, auctionDate: "2026-07-15" });
    expect(rows[1].catastro).toBe("060-000-001-01");
  });

  it("returns [] when no catastro patterns present", () => {
    expect(extractAuctionRows("nothing here")).toEqual([]);
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `pnpm --filter @cw/pipeline test pdf-parser`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement**

```typescript
// apps/pipeline/src/adapters/pdf-parser.ts
import { extractText, getDocumentProxy } from "unpdf";

export async function parsePdf(buffer: Uint8Array): Promise<string> {
  const pdf = await getDocumentProxy(buffer);
  const { text } = await extractText(pdf, { mergePages: true });
  return text;
}

export interface AuctionTextRow {
  catastro: string;
  minimumBid: number | null;
  auctionDate: string | null;
}

const CATASTRO_RE = /\b(\d{3}-\d{3}-\d{3}-\d{2})\b/g;
const MONEY_RE = /\$?\s?([\d,]+(?:\.\d{2})?)/;
const DATE_RE = /(\d{4}-\d{2}-\d{2})/;

export function extractAuctionRows(text: string): AuctionTextRow[] {
  const rows: AuctionTextRow[] = [];
  for (const line of text.split("\n")) {
    const cat = line.match(/\b\d{3}-\d{3}-\d{3}-\d{2}\b/);
    if (!cat) continue;
    const money = line.match(/(?:deuda|bid|m[ií]nima?)\D*\$?\s?([\d,]+(?:\.\d{2})?)/i);
    const date = line.match(DATE_RE);
    rows.push({
      catastro: cat[0],
      minimumBid: money ? Number(money[1].replace(/,/g, "")) : null,
      auctionDate: date ? date[1] : null,
    });
  }
  return rows;
}
```

- [ ] **Step 4: Run to verify it passes**

Run: `pnpm --filter @cw/pipeline test pdf-parser`
Expected: PASS (2 tests).

- [ ] **Step 5: Commit**

```bash
git add apps/pipeline/src/adapters/pdf-parser.ts apps/pipeline/src/adapters/pdf-parser.test.ts
git commit -m "feat(pipeline): TS-native PDF parser + auction row extractor (TDD)"
```

---

## Task 63: Auction contract + three auction adapters (TDD)

**Files:**
- Create: `apps/pipeline/src/adapters/auctions/auction-types.ts` + `.test.ts`
- Create: `apps/pipeline/src/adapters/auctions/crim-subastas-adapter.ts` + `.test.ts`
- Create: `apps/pipeline/src/adapters/auctions/pridco-adapter.ts` + `.test.ts`
- Create: `apps/pipeline/src/adapters/auctions/hacienda-adapter.ts` + `.test.ts`

- [ ] **Step 1: auction-types test + impl**

```typescript
// apps/pipeline/src/adapters/auctions/auction-types.test.ts
import { describe, it, expect } from "vitest";
import { isUpcoming } from "./auction-types";

describe("isUpcoming", () => {
  it("treats future dates as upcoming", () => {
    expect(isUpcoming("2999-01-01", new Date("2026-05-29"))).toBe(true);
    expect(isUpcoming("2020-01-01", new Date("2026-05-29"))).toBe(false);
    expect(isUpcoming(null, new Date("2026-05-29"))).toBe(true); // unknown date = keep as upcoming
  });
});
```

```typescript
// apps/pipeline/src/adapters/auctions/auction-types.ts
import type { AuctionType, AuctionStatus } from "@cw/types";

export interface AuctionRow {
  source: string;
  sourceUrl: string;
  auctionType: AuctionType;
  auctionDate: string | null; // ISO date
  minimumBid: number | null;
  detailsText: string | null;
  catastroHint: string | null; // for matching
  raw: unknown;
}

export function isUpcoming(date: string | null, now: Date): boolean {
  if (!date) return true;
  return new Date(date).getTime() >= now.getTime();
}

export function statusFor(date: string | null, now: Date): AuctionStatus {
  return isUpcoming(date, now) ? "upcoming" : "completed";
}
```

- [ ] **Step 2: CRIM subastas adapter (graceful-[] until creds — D17)**

```typescript
// apps/pipeline/src/adapters/auctions/crim-subastas-adapter.test.ts
import { describe, it, expect, vi } from "vitest";
import { CrimSubastasAdapter } from "./crim-subastas-adapter";

describe("CrimSubastasAdapter", () => {
  it("returns [] when CRIM credentials are absent (blocked source)", async () => {
    const adapter = new CrimSubastasAdapter({ username: undefined, password: undefined });
    expect(await adapter.fetchAuctions()).toEqual([]);
  });

  it("parses auction rows from a fetched PDF when configured", async () => {
    const fakePdfFetch = vi.fn().mockResolvedValue(new Uint8Array([1, 2, 3]));
    const fakeParse = vi.fn().mockResolvedValue(
      "Catastro: 083-040-016-92 Deuda: $12,500.00 Fecha: 2099-07-15"
    );
    const adapter = new CrimSubastasAdapter(
      { username: "u", password: "p", pdfUrl: "https://crim/subastas.pdf" },
      fakePdfFetch,
      fakeParse
    );
    const rows = await adapter.fetchAuctions();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ source: "crim_subastas", auctionType: "tax_sale", catastroHint: "083-040-016-92" });
  });
});
```

```typescript
// apps/pipeline/src/adapters/auctions/crim-subastas-adapter.ts
import { parsePdf, extractAuctionRows } from "../pdf-parser";
import { statusFor, type AuctionRow } from "./auction-types";

export interface CrimSubastasConfig {
  username?: string;
  password?: string;
  pdfUrl?: string;
}

type PdfFetcher = (url: string, cfg: CrimSubastasConfig) => Promise<Uint8Array>;
type PdfParse = (buf: Uint8Array) => Promise<string>;

const defaultFetch: PdfFetcher = async (url) => {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`CRIM subastas PDF fetch failed: ${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
};

export class CrimSubastasAdapter {
  constructor(
    private readonly cfg: CrimSubastasConfig,
    private readonly fetchPdf: PdfFetcher = defaultFetch,
    private readonly parse: PdfParse = parsePdf
  ) {}

  async fetchAuctions(): Promise<AuctionRow[]> {
    // D17: CRIM is credential-blocked. Return [] until creds + pdfUrl land.
    if (!this.cfg.username || !this.cfg.password || !this.cfg.pdfUrl) return [];
    const buf = await this.fetchPdf(this.cfg.pdfUrl, this.cfg);
    const text = await this.parse(buf);
    const now = new Date();
    return extractAuctionRows(text).map((r) => ({
      source: "crim_subastas",
      sourceUrl: this.cfg.pdfUrl!,
      auctionType: "tax_sale" as const,
      auctionDate: r.auctionDate,
      minimumBid: r.minimumBid,
      detailsText: null,
      catastroHint: r.catastro,
      raw: r,
      // status computed by the task via statusFor()
    })) as AuctionRow[];
  }
}
```

- [ ] **Step 3: PRIDCO + Hacienda adapters**

Write each with a sample-HTML/PDF test like Task 56/62, then implement:
- `pridco-adapter.ts` — `source "pridco"`, `auctionType "gov_surplus"`, scrapes PRIDCO available-sites HTML via injected fetcher → `AuctionRow[]` (often no catastro → `catastroHint: null`, matched later by address).
- `hacienda-adapter.ts` — `source "hacienda"`, `auctionType "foreclosure"`, fetches the auctions page; if it links a PDF, route through `parsePdf` + `extractAuctionRows`.

Keep each adapter's dependencies injected (fetcher + parser) so tests need no network.

- [ ] **Step 4: Run all auction tests, verify pass**

Run: `pnpm --filter @cw/pipeline test auctions`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/pipeline/src/adapters/auctions/
git commit -m "feat(pipeline): auction adapters — CRIM(graceful)/PRIDCO/Hacienda (TDD)"
```

---

## Task 64: `scrape.auctions-source` + `match.auction-to-parcel`

**Files:**
- Create: `apps/pipeline/src/trigger/callable/scrape-auctions-source.ts`
- Create: `apps/pipeline/src/shared/auction-matcher.ts` + `.test.ts`
- Create: `apps/pipeline/src/trigger/callable/match-auction-to-parcel.ts`
- Modify: `apps/pipeline/src/index.ts`

- [ ] **Step 1: auction-matcher (TDD)**

```typescript
// apps/pipeline/src/shared/auction-matcher.test.ts
import { describe, it, expect } from "vitest";
import { confidenceForCatastro } from "./auction-matcher";

describe("confidenceForCatastro", () => {
  it("exact catastro hint that exists → 1.0", () => {
    expect(confidenceForCatastro(true)).toBe(1.0);
  });
  it("no direct catastro → 0 (defer to address geocode path)", () => {
    expect(confidenceForCatastro(false)).toBe(0);
  });
});
```

```typescript
// apps/pipeline/src/shared/auction-matcher.ts
/** Auctions with a direct catastro hint match exactly; otherwise unmatched (0). */
export function confidenceForCatastro(catastroExists: boolean): number {
  return catastroExists ? 1.0 : 0;
}
```

- [ ] **Step 2: `scrape.auctions-source` task**

```typescript
// apps/pipeline/src/trigger/callable/scrape-auctions-source.ts
import { task, logger } from "@trigger.dev/sdk";
import { db } from "@cw/db";
import { auctionEvents } from "@cw/db/schema";
import { CrimSubastasAdapter } from "../../adapters/auctions/crim-subastas-adapter";
import { PridcoAdapter } from "../../adapters/auctions/pridco-adapter";
import { HaciendaAdapter } from "../../adapters/auctions/hacienda-adapter";
import { statusFor, type AuctionRow } from "../../adapters/auctions/auction-types";
import { firecrawlQueue } from "../queues";
import { heavyRetry } from "../retry-policies";

type Source = "crim_subastas" | "pridco" | "hacienda";

export const scrapeAuctionsSource = task({
  id: "scrape.auctions-source",
  queue: firecrawlQueue,
  retry: heavyRetry, // PDF parsing is the heavy profile
  run: async (payload: { source: Source }) => {
    const adapters: Record<Source, { fetchAuctions(): Promise<AuctionRow[]> }> = {
      crim_subastas: new CrimSubastasAdapter({
        username: process.env.CRIM_PORTAL_USERNAME,
        password: process.env.CRIM_PORTAL_PASSWORD,
        pdfUrl: process.env.CRIM_SUBASTAS_PDF_URL,
      }),
      pridco: new PridcoAdapter(),
      hacienda: new HaciendaAdapter(),
    };
    const adapter = adapters[payload.source];
    if (!adapter) throw new Error(`Unknown auction source '${payload.source}'`);

    const rows = await adapter.fetchAuctions();
    logger.log(`${payload.source}: ${rows.length} auctions`, { source: payload.source });

    const now = new Date();
    let inserted = 0;
    for (const r of rows) {
      await db.insert(auctionEvents).values({
        source: r.source,
        sourceUrl: r.sourceUrl,
        matchedCatastro: null, // set by match.auction-to-parcel
        auctionType: r.auctionType,
        auctionDate: r.auctionDate,
        minimumBid: r.minimumBid?.toString(),
        status: statusFor(r.auctionDate, now),
        detailsText: r.detailsText,
        raw: { ...(r.raw as object), catastroHint: r.catastroHint },
      });
      inserted++;
    }
    return { source: payload.source, inserted };
  },
});
```

> Add `CRIM_SUBASTAS_PDF_URL=` to `.env`/`.env.example` (empty until CRIM creds land).

- [ ] **Step 3: `match.auction-to-parcel` task**

```typescript
// apps/pipeline/src/trigger/callable/match-auction-to-parcel.ts
import { task, logger } from "@trigger.dev/sdk";
import { sql, eq } from "drizzle-orm";
import { db } from "@cw/db";
import { auctionEvents } from "@cw/db/schema";
import { confidenceForCatastro } from "../../shared/auction-matcher";
import { standardRetry } from "../retry-policies";

export const matchAuctionToParcel = task({
  id: "match.auction-to-parcel",
  retry: standardRetry,
  run: async () => {
    // Auctions with a catastroHint that exists in parcels → exact match.
    const unmatched = await db.execute<{ id: string; hint: string | null }>(sql`
      SELECT id, raw->>'catastroHint' AS hint
      FROM auction_events
      WHERE matched_catastro IS NULL
    `);

    let matched = 0;
    for (const a of unmatched) {
      if (!a.hint) continue;
      const exists = await db.execute<{ catastro: string }>(sql`
        SELECT catastro FROM parcels WHERE catastro = ${a.hint} LIMIT 1
      `);
      if (exists.length === 0) continue;
      await db.update(auctionEvents)
        .set({ matchedCatastro: a.hint, matchConfidence: confidenceForCatastro(true).toFixed(2) })
        .where(eq(auctionEvents.id, BigInt(a.id)));
      matched++;
    }
    logger.log(`Matched ${matched} auctions to parcels`, {});
    return { matched };
  },
});
```

- [ ] **Step 4: Export, typecheck, test, commit**

Add to `apps/pipeline/src/index.ts`:
```typescript
export { scrapeAuctionsSource } from "./trigger/callable/scrape-auctions-source.js";
export { matchAuctionToParcel } from "./trigger/callable/match-auction-to-parcel.js";
```

Run: `pnpm --filter @cw/pipeline typecheck && pnpm --filter @cw/pipeline test auction`
Expected: PASS

```bash
git add apps/pipeline/src/trigger/callable/scrape-auctions-source.ts apps/pipeline/src/trigger/callable/match-auction-to-parcel.ts apps/pipeline/src/shared/auction-matcher.* apps/pipeline/src/index.ts .env.example
git commit -m "feat(pipeline): auction scrape + match tasks"
```

---

## Task 65: POT discovery + extraction (TDD)

**Files:**
- Create: `apps/pipeline/src/adapters/pot/pot-discovery.ts` + `.test.ts`
- Create: `apps/pipeline/src/adapters/pot/pot-extractor.ts` + `.test.ts`

- [ ] **Step 1: pot-discovery (TDD)**

```typescript
// apps/pipeline/src/adapters/pot/pot-discovery.test.ts
import { describe, it, expect, vi } from "vitest";
import { PotDiscovery } from "./pot-discovery";

describe("PotDiscovery", () => {
  it("keeps only POT-relevant candidate URLs", async () => {
    const fcMap = vi.fn().mockResolvedValue([
      "https://municipio.pr/plan-ordenamiento-territorial.pdf",
      "https://municipio.pr/about-us",
      "https://municipio.pr/POT-mapa-calificacion.pdf",
    ]);
    const disc = new PotDiscovery(fcMap);
    const urls = await disc.discover("https://municipio.pr");
    expect(urls).toEqual([
      "https://municipio.pr/plan-ordenamiento-territorial.pdf",
      "https://municipio.pr/POT-mapa-calificacion.pdf",
    ]);
  });
});
```

```typescript
// apps/pipeline/src/adapters/pot/pot-discovery.ts
export type MapFetcher = (siteUrl: string) => Promise<string[]>;

const POT_HINT = /(ordenamiento|ordenaci[oó]n territorial|\bpot\b|calificaci[oó]n|zonificaci[oó]n)/i;

export class PotDiscovery {
  constructor(private readonly mapSite: MapFetcher) {}

  async discover(siteUrl: string): Promise<string[]> {
    const urls = await this.mapSite(siteUrl);
    return urls.filter((u) => POT_HINT.test(u));
  }
}
```

- [ ] **Step 2: pot-extractor (TDD, Claude Haiku — D26)**

```typescript
// apps/pipeline/src/adapters/pot/pot-extractor.test.ts
import { describe, it, expect, vi } from "vitest";
import { PotExtractor } from "./pot-extractor";

describe("PotExtractor", () => {
  it("returns structured rules from the LLM JSON response", async () => {
    const fakeLlm = vi.fn().mockResolvedValue(
      JSON.stringify({ rules: [{ rule_type: "overlay", rule_text: "Comercial restringido en zona costera" }] })
    );
    const ex = new PotExtractor(fakeLlm);
    const rules = await ex.extract("…document text…");
    expect(rules).toHaveLength(1);
    expect(rules[0]).toMatchObject({ ruleType: "overlay", ruleText: "Comercial restringido en zona costera" });
  });

  it("returns [] when the LLM yields no parseable JSON", async () => {
    const ex = new PotExtractor(vi.fn().mockResolvedValue("sorry, no rules"));
    expect(await ex.extract("x")).toEqual([]);
  });
});
```

```typescript
// apps/pipeline/src/adapters/pot/pot-extractor.ts
export type LlmExtract = (documentText: string) => Promise<string>;

export interface PotRuleRow {
  ruleType: string;
  ruleText: string;
}

export class PotExtractor {
  constructor(private readonly llm: LlmExtract) {}

  async extract(documentText: string): Promise<PotRuleRow[]> {
    const raw = await this.llm(documentText);
    try {
      const start = raw.indexOf("{");
      const end = raw.lastIndexOf("}");
      if (start < 0 || end < 0) return [];
      const parsed = JSON.parse(raw.slice(start, end + 1)) as { rules?: Array<{ rule_type: string; rule_text: string }> };
      return (parsed.rules ?? []).map((r) => ({ ruleType: r.rule_type, ruleText: r.rule_text }));
    } catch {
      return [];
    }
  }
}
```

- [ ] **Step 3: Run, verify pass, commit**

Run: `pnpm --filter @cw/pipeline test pot`
Expected: PASS

```bash
git add apps/pipeline/src/adapters/pot/
git commit -m "feat(pipeline): POT discovery + Haiku extractor (TDD)"
```

---

## Task 66: `discover.pot-municipio` + `extract.pot-source` tasks

**Files:**
- Create: `apps/pipeline/src/trigger/callable/discover-pot-municipio.ts`
- Create: `apps/pipeline/src/trigger/callable/extract-pot-source.ts`
- Modify: `apps/pipeline/src/index.ts`, `.env`/`.env.example` (`ANTHROPIC_API_KEY`)

- [ ] **Step 1: `discover.pot-municipio`**

```typescript
// apps/pipeline/src/trigger/callable/discover-pot-municipio.ts
import { task, logger } from "@trigger.dev/sdk";
import { db } from "@cw/db";
import { potSources } from "@cw/db/schema";
import { getMunicipioByCode } from "@cw/config";
import { FireCrawlClient } from "../../adapters/firecrawl-client";
import { PotDiscovery } from "../../adapters/pot/pot-discovery";
import { firecrawlQueue } from "../queues";
import { slowRetry } from "../retry-policies";

// Municipal site roots per municipio (verified in Task 67 smoke).
const MUNI_SITES: Record<string, string> = {
  CAROLINA: "https://www.carolina.pr.gov",
  CAGUAS: "https://www.caguas.gov.pr",
  DORADO: "https://www.doradopr.gov",
  // …remaining 7 added when verified; missing entries are skipped.
};

export const discoverPotMunicipio = task({
  id: "discover.pot-municipio",
  queue: firecrawlQueue,
  retry: slowRetry,
  run: async (payload: { municipioCode: string }) => {
    const municipio = getMunicipioByCode(payload.municipioCode);
    if (!municipio) throw new Error(`Unknown municipio '${payload.municipioCode}'`);
    const site = MUNI_SITES[municipio.code];
    if (!site) {
      logger.warn(`No site configured for ${municipio.code} — skipping POT discovery`);
      return { found: 0, skipped: true };
    }

    const baseUrl = process.env.FIRECRAWL_BASE_URL!;
    const fc = new FireCrawlClient(baseUrl, process.env.FIRECRAWL_API_KEY);
    const disc = new PotDiscovery((s) => fc.map(s)); // FireCrawl /map → string[]

    const urls = await disc.discover(site);
    let found = 0;
    for (const url of urls) {
      await db.insert(potSources)
        .values({ municipioCode: municipio.code, url, sourceType: url.endsWith(".pdf") ? "pdf" : "html", isActive: true })
        .onConflictDoNothing({ target: [potSources.municipioCode, potSources.url] });
      found++;
    }
    logger.log(`POT discovery: ${found} candidates for ${municipio.code}`);
    return { found, skipped: false };
  },
});
```

> Confirm `FireCrawlClient` exposes a `map(url)` method; if it only exposes `scrape`, add a thin `map()` wrapper to the client calling FireCrawl `/v1/map` (small modify with its own test).

- [ ] **Step 2: `extract.pot-source`** (content-hash gated)

```typescript
// apps/pipeline/src/trigger/callable/extract-pot-source.ts
import { task, logger } from "@trigger.dev/sdk";
import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import Anthropic from "@anthropic-ai/sdk";
import { db } from "@cw/db";
import { potSources, potRules } from "@cw/db/schema";
import { FireCrawlClient } from "../../adapters/firecrawl-client";
import { parsePdf } from "../../adapters/pdf-parser";
import { PotExtractor } from "../../adapters/pot/pot-extractor";
import { firecrawlQueue } from "../queues";
import { heavyRetry } from "../retry-policies";

const PROMPT = `Extract zoning/overlay rules relevant to commercial car-wash development from this Puerto Rico POT document. Respond ONLY with JSON: {"rules":[{"rule_type":"overlay|use_restriction|setback|other","rule_text":"…"}]}. Document:\n`;

export const extractPotSource = task({
  id: "extract.pot-source",
  queue: firecrawlQueue,
  retry: heavyRetry,
  run: async (payload: { sourceId: string }) => {
    const id = BigInt(payload.sourceId);
    const [src] = await db.select().from(potSources).where(eq(potSources.id, id));
    if (!src) throw new Error(`pot_source ${payload.sourceId} not found`);

    const baseUrl = process.env.FIRECRAWL_BASE_URL!;
    const fc = new FireCrawlClient(baseUrl, process.env.FIRECRAWL_API_KEY);

    // Fetch content (PDF → bytes → text; HTML → markdown).
    let text: string;
    if (src.sourceType === "pdf") {
      const res = await fetch(src.url);
      text = await parsePdf(new Uint8Array(await res.arrayBuffer()));
    } else {
      const { markdown } = await fc.scrape(src.url);
      text = markdown ?? "";
    }

    const hash = createHash("sha256").update(text).digest("hex");
    if (src.contentHash === hash) {
      logger.log(`POT source ${payload.sourceId} unchanged — skip extraction`);
      await db.update(potSources).set({ lastFetchedAt: new Date() }).where(eq(potSources.id, id));
      return { extracted: 0, changed: false };
    }

    const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
    const extractor = new PotExtractor(async (doc) => {
      const msg = await anthropic.messages.create({
        model: "claude-haiku-4-5",
        max_tokens: 2000,
        messages: [{ role: "user", content: PROMPT + doc.slice(0, 50000) }],
      });
      const block = msg.content[0];
      return block.type === "text" ? block.text : "";
    });

    const rules = await extractor.extract(text);
    const now = new Date();
    for (const r of rules) {
      await db.insert(potRules).values({
        municipioCode: src.municipioCode,
        sourceId: id,
        ruleType: r.ruleType,
        ruleText: r.ruleText,
        extractedAt: now,
      });
    }
    await db.update(potSources)
      .set({ contentHash: hash, lastFetchedAt: now, lastChangedAt: now })
      .where(eq(potSources.id, id));

    logger.log(`POT extract: ${rules.length} rules from source ${payload.sourceId}`);
    return { extracted: rules.length, changed: true };
  },
});
```

- [ ] **Step 3: Add `ANTHROPIC_API_KEY`** to `.env` and `.env.example`.

- [ ] **Step 4: Export + typecheck + commit**

Add to `apps/pipeline/src/index.ts`:
```typescript
export { discoverPotMunicipio } from "./trigger/callable/discover-pot-municipio.js";
export { extractPotSource } from "./trigger/callable/extract-pot-source.js";
```

Run: `pnpm --filter @cw/pipeline typecheck`
Expected: PASS

```bash
git add apps/pipeline/src/trigger/callable/discover-pot-municipio.ts apps/pipeline/src/trigger/callable/extract-pot-source.ts apps/pipeline/src/index.ts .env.example
git commit -m "feat(pipeline): POT discovery + extraction tasks (hash-gated, Haiku)"
```

---

## Task 67: `cron.weekly-market` + `cron.daily-pot` schedules

**Files:**
- Create: `apps/pipeline/src/trigger/scheduled/weekly-market.ts`
- Create: `apps/pipeline/src/trigger/scheduled/daily-pot.ts`
- Modify: `apps/pipeline/src/index.ts`

- [ ] **Step 1: `cron.weekly-market`**

```typescript
// apps/pipeline/src/trigger/scheduled/weekly-market.ts
import { schedules, logger } from "@trigger.dev/sdk";
import { db } from "@cw/db";
import { municipios } from "@cw/config";
import { ScrapeRunLogger } from "../../shared/scrape-run-logger.js";
import { scrapeListingsSource } from "../callable/scrape-listings-source.js";
import { matchListingToParcel } from "../callable/match-listing-to-parcel.js";
import { scrapeAuctionsSource } from "../callable/scrape-auctions-source.js";
import { matchAuctionToParcel } from "../callable/match-auction-to-parcel.js";
import { discoverPotMunicipio } from "../callable/discover-pot-municipio.js";

const LISTING_SOURCES = ["loopnet", "crexi", "red_atlas", "pr_sothebys"] as const;
const AUCTION_SOURCES = ["crim_subastas", "pridco", "hacienda"] as const;

/** cron.weekly-market — Sundays 06:00 AST. Listings + auctions + POT discovery. */
export const weeklyMarket = schedules.task({
  id: "cron.weekly-market",
  cron: { pattern: "0 6 * * 0", timezone: "America/Puerto_Rico" },
  run: async (_p, { ctx }) => {
    const runLogger = new ScrapeRunLogger(db);
    const handle = await runLogger.start({ pipelineName: "cron.weekly-market", triggerRunId: ctx.run.id });
    const day = new Date().toISOString().slice(0, 10);

    try {
      await scrapeListingsSource.batchTriggerAndWait(
        LISTING_SOURCES.map((s) => ({ payload: { source: s }, options: { idempotencyKey: `listings-${s}-${day}` } }))
      );
      await matchListingToParcel.triggerAndWait({}, { idempotencyKey: `match-listings-${day}` });

      await scrapeAuctionsSource.batchTriggerAndWait(
        AUCTION_SOURCES.map((s) => ({ payload: { source: s }, options: { idempotencyKey: `auctions-${s}-${day}` } }))
      );
      await matchAuctionToParcel.triggerAndWait({}, { idempotencyKey: `match-auctions-${day}` });

      await discoverPotMunicipio.batchTriggerAndWait(
        municipios.map((m) => ({ payload: { municipioCode: m.code }, options: { idempotencyKey: `pot-disc-${m.code}-${day}` } }))
      );

      await handle.finishSuccess({});
      return { status: "success" as const };
    } catch (err) {
      await handle.finishFailed(String(err));
      throw err;
    }
  },
});
```

- [ ] **Step 2: `cron.daily-pot`**

```typescript
// apps/pipeline/src/trigger/scheduled/daily-pot.ts
import { schedules, logger } from "@trigger.dev/sdk";
import { eq } from "drizzle-orm";
import { db } from "@cw/db";
import { potSources } from "@cw/db/schema";
import { extractPotSource } from "../callable/extract-pot-source.js";

/** cron.daily-pot — 05:00 AST. Re-fetch active POT sources; extractor hash-gates. */
export const dailyPot = schedules.task({
  id: "cron.daily-pot",
  cron: { pattern: "0 5 * * *", timezone: "America/Puerto_Rico" },
  run: async () => {
    const day = new Date().toISOString().slice(0, 10);
    const active = await db.select({ id: potSources.id }).from(potSources).where(eq(potSources.isActive, true));
    logger.log(`Daily POT: re-checking ${active.length} sources`);
    if (active.length === 0) return { checked: 0 };
    await extractPotSource.batchTriggerAndWait(
      active.map((s) => ({ payload: { sourceId: s.id.toString() }, options: { idempotencyKey: `pot-extract-${s.id}-${day}` } }))
    );
    return { checked: active.length };
  },
});
```

- [ ] **Step 3: Export + typecheck + full test + commit**

Add to `apps/pipeline/src/index.ts`:
```typescript
export { weeklyMarket } from "./trigger/scheduled/weekly-market.js";
export { dailyPot } from "./trigger/scheduled/daily-pot.js";
```

Run: `pnpm --filter @cw/pipeline typecheck && pnpm -r test`
Expected: PASS

```bash
git add apps/pipeline/src/trigger/scheduled/weekly-market.ts apps/pipeline/src/trigger/scheduled/daily-pot.ts apps/pipeline/src/index.ts
git commit -m "feat(pipeline): cron.weekly-market + cron.daily-pot schedules"
```

---

## Task 68: Live smoke — auctions, POT, full deploy

**Files:** `STATUS.md`, `ACTIVE_TASK.md`

- [ ] **Step 1: dev-run**; verify all 1D callables + 2 schedules register (total schedules now 7).
- [ ] **Step 2:** Run `scrape.auctions-source` `{ "source": "pridco" }` and `{ "source": "hacienda" }`. CRIM returns `inserted: 0` (expected — blocked). Verify `SELECT source, status, COUNT(*) FROM auction_events GROUP BY 1,2;`
- [ ] **Step 3:** Run `match.auction-to-parcel`; verify matched count.
- [ ] **Step 4:** Run `discover.pot-municipio` `{ "municipioCode": "DORADO" }` (after adding Dorado's site to `MUNI_SITES`). Verify `SELECT municipio_code, COUNT(*) FROM pot_sources GROUP BY 1;`
- [ ] **Step 5:** Run `extract.pot-source` on one discovered source id; verify `SELECT COUNT(*) FROM pot_rules;` and that a re-run returns `changed: false`.
- [ ] **Step 6:** Re-run `score.compute-batch` `{ "municipioCode": "DORADO" }` and confirm availability scores now reflect any matched listings/auctions:
  ```sql
  SELECT has_active_listing, COUNT(*), ROUND(AVG(availability_score))
  FROM scores WHERE scoring_version='0.1.0' GROUP BY 1;
  ```
- [ ] **Step 7:** Deploy: `cd apps/pipeline && pnpm trigger:deploy`.
- [ ] **Step 8:** Update STATUS.md (§8 new Phase 1D table Tasks 55–68; §10 smoke results; §11 note CRIM-subastas still blocked; §12 D18/D23/D26 decisions; §3 active phase → Phase 1E). Update ACTIVE_TASK.md → point to 1E plan.

```bash
git add STATUS.md ACTIVE_TASK.md
git commit -m "docs: Phase 1D complete — listings, auctions, POT live (CRIM subastas pending creds)"
```

- [ ] **Step 9:** Merge `phase-1d-market` via superpowers:finishing-a-development-branch.

---

## Self-Review Notes

- **Spec coverage:** base-spec §5 Tier-3 listings → Tasks 55–57; Tier-4 auctions → Tasks 62–64; Tier-5 POT → Tasks 65–66; matchers (R6) → Tasks 58–60, 64; schedules → Task 67. ✅
- **Graceful CRIM (D17):** `CrimSubastasAdapter` returns `[]` without creds; task inserts 0; nothing blocks. ✅
- **TS-native PDF (D18):** single `parsePdf` via `unpdf`, reused by CRIM/Hacienda/POT. ✅
- **Broker #14 (D23):** documented stub, not built. ✅
- **Type consistency:** `ListingRow`, `AuctionRow`, `PotRuleRow`, `GeoPoint`, `MatchInput` defined once; tasks reuse them. Adapters take injected fetchers/parsers (matches 1A–1C). ✅
- **Placeholder note:** listing/auction live selectors are explicitly "verify-in-smoke" (Task 61/68), mirroring how 1A/1B handled MIPR field names — not open-ended TODOs; each has a concrete starting value + a test fixture that matches it.
- **Re-scoring:** availability inputs feed the existing `cron.daily-scoring` (Phase 1C), so no separate re-score wiring is needed — confirmed in Task 68 Step 6.
