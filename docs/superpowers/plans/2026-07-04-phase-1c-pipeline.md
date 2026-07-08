# Listings Phase 1C — PR-1 Pipeline (Card-First Ingest + Coordinates + Matcher Guard) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ingest all ~1,117 Clasificados commercial listings with geocodable addresses from results-card data, extract per-listing coordinates from detail pages, and make the shared matcher coords-first with a geocode-cost guard.

**Architecture:** Card-first: every enumerated results card becomes a `ListingRow` (price/barrio/municipality parsed from the card); the bounded detail pass only *enriches* (broker, coords, price override) and stamps `raw.detailFetchedAt`. The task's upsert merges `raw` (jsonb `||`) so enrichment stamps survive weekly card refreshes. The matcher uses `raw.lat/lon` directly when present (no Google call) and stamps `raw.geocodeMissAt` on failures with a 30-day retry window.

**Tech Stack:** TypeScript (module resolution: Bundler — **relative imports inside `src/adapters/listings/` use `.js` suffixes; files in `src/trigger/callable/` do NOT** — match each file's existing convention exactly), `node-html-parser`, Drizzle + postgres-js, `@trigger.dev/sdk`, Vitest.

**Spec:** [`docs/superpowers/specs/2026-07-04-phase-1c-match-enrichment-design.md`](../specs/2026-07-04-phase-1c-match-enrichment-design.md)

**Branch:** `feat/listings-phase-1c-match-enrichment` (already contains chip fixes `f486b51` + spec + this plan). Baseline: full suite currently 42 files / 144 tests green.

**Run tests:** `cd apps/pipeline && pnpm vitest run <path>`. Typecheck: `pnpm --filter @cw/pipeline typecheck`.

**Fixture ground truth (already committed, verified live twice):**
`src/adapters/listings/__fixtures__/clasificados/udrecomlisting-offset0.html` — 30 cards; card #1 = id `4869682`, title `Excelente Oportunidad de inversión!`, card price `$110,000`, barrio `Sector-Mariano Colon`, municipality `Coamo`; card #2 = id `4867051`, barrio `Sector-Palo Seco`, municipality `Toa Baja - Levittown`. `comdetail.html` — detail price `$325,000`, broker `Ricardo Cofiño y Asociados`, phone `(787) 942-3689`, coordinates `paramLat=18.41361&paramLon=-66.05167` (HTML-escaped `&amp;` between params).

---

## File Structure

- Modify: `apps/pipeline/src/adapters/listings/clasificados-adapter.ts` — rich `ResultItem`, `cardToListingRow`, `enrichFromDetail` (replaces `parseDetail`), restructured `fetchListings`.
- Modify: `apps/pipeline/src/adapters/listings/clasificados-adapter.test.ts` — updated + new cases.
- Modify: `apps/pipeline/src/shared/listing-matcher.ts` — add pure helpers `extractCoords`, `isGeocodeMissFresh`.
- Modify: `apps/pipeline/src/shared/listing-matcher.test.ts` — new helper tests.
- Modify: `apps/pipeline/src/trigger/callable/match-listing-to-parcel.ts` — coords-first + miss guard + stamps.
- Modify: `apps/pipeline/src/trigger/callable/scrape-clasificados.ts` — knownDetailIds query + jsonb-merge upsert.
- Modify: `apps/pipeline/scripts/verify-clasificados.ts`, `apps/pipeline/scripts/match-clasificados.ts` — new opts/coords parity.

---

## Task 1: Rich card parsing — `ResultItem` fields + `cardToListingRow`

**Files:**
- Modify: `apps/pipeline/src/adapters/listings/clasificados-adapter.ts`
- Test: `apps/pipeline/src/adapters/listings/clasificados-adapter.test.ts`

- [ ] **Step 1: Update the existing `parseResultsPage` tests and add card-field/`cardToListingRow` tests**

In `clasificados-adapter.test.ts`, replace the entire `describe("parseResultsPage", ...)` block with:

```ts
describe("parseResultsPage", () => {
  it("extracts rich card data per commercial-detail anchor in the main paginated grid", () => {
    const items = parseResultsPage(RESULTS);
    expect(items).toHaveLength(30); // matches the "30 de 1110" footer page size
    expect(items[0]).toEqual({
      id: "4869682",
      url: "https://www.clasificadosonline.com/UDRealEstateComDetail.asp?ID=4869682",
      title: "Excelente Oportunidad de inversión!",
      cardPriceText: "$110,000",
      barrio: "Sector-Mariano Colon",
      municipio: "Coamo",
    });
    expect(items[1]).toMatchObject({
      id: "4867051",
      barrio: "Sector-Palo Seco",
      municipio: "Toa Baja - Levittown",
    });
    expect(new Set(items.map((i) => i.id)).size).toBe(30); // deduped
    // every card on the real fixture carries barrio + municipality
    expect(items.every((i) => i.barrio !== null)).toBe(true);
    expect(items.every((i) => i.municipio !== null)).toBe(true);
  });

  it("returns [] when no anchors match", () => {
    expect(parseResultsPage("<div></div>")).toEqual([]);
  });

  it("tolerates a card missing price/location (fields null, card still returned)", () => {
    const bare = `<table><tr><td>
      <a href="/UDRealEstateComDetail.asp?ID=999" class="Tahoma15blacknound">Bare card</a>
    </td></tr></table>`;
    const items = parseResultsPage(bare);
    expect(items).toHaveLength(1);
    expect(items[0]).toEqual({
      id: "999",
      url: "https://www.clasificadosonline.com/UDRealEstateComDetail.asp?ID=999",
      title: "Bare card",
      cardPriceText: null,
      barrio: null,
      municipio: null,
    });
  });
});

describe("cardToListingRow", () => {
  it("composes a geocodable address and card price", () => {
    const row = cardToListingRow({
      id: "4869682",
      url: detailUrl("4869682"),
      title: "Excelente Oportunidad de inversión!",
      cardPriceText: "$110,000",
      barrio: "Sector-Mariano Colon",
      municipio: "Coamo",
    });
    expect(row.source).toBe("clasificados");
    expect(row.sourceId).toBe("4869682");
    expect(row.askingPrice).toBe(110000);
    // first hyphen of the barrio label becomes a space for natural geocoding
    expect(row.listingAddress).toBe("Sector Mariano Colon, Coamo, Puerto Rico");
    expect(row.brokerName).toBeNull();
    expect(row.brokerPhone).toBeNull();
    expect(row.listingStatus).toBe("active");
    expect(row.raw).toEqual({
      id: "4869682",
      title: "Excelente Oportunidad de inversión!",
      cardPriceText: "$110,000",
      barrio: "Sector-Mariano Colon",
      municipio: "Coamo",
    });
  });

  it("falls back to municipality-only address, then title-based, then null", () => {
    const base = { id: "1", url: detailUrl("1"), title: "T", cardPriceText: null };
    expect(cardToListingRow({ ...base, barrio: null, municipio: "Ponce" }).listingAddress).toBe(
      "Ponce, Puerto Rico"
    );
    expect(cardToListingRow({ ...base, barrio: null, municipio: null }).listingAddress).toBe(
      "T, Puerto Rico"
    );
    expect(
      cardToListingRow({ ...base, title: "", barrio: null, municipio: null }).listingAddress
    ).toBeNull();
    expect(cardToListingRow({ ...base, barrio: null, municipio: null }).askingPrice).toBeNull();
  });

  it("keeps the MC-area heuristic from the title", () => {
    const row = cardToListingRow({
      id: "2",
      url: detailUrl("2"),
      title: "Lote Comercial, 6,477 MC en Rexville",
      cardPriceText: "$500,000",
      barrio: "Urbanizacion-Rexville",
      municipio: "Bayamón",
    });
    expect(row.areaM2Listed).toBe(6477);
  });
});
```

Also update the import line at the top of the test file to include the new export:

```ts
import {
  resultsUrl,
  detailUrl,
  parseTotal,
  parseResultsPage,
  cardToListingRow,
  enrichFromDetail,
} from "./clasificados-adapter";
```

(`enrichFromDetail` is written in Task 2 — including it in the import now is fine; Task 1's run will fail on it only if you run the whole file, so for THIS task run only the two describes: `pnpm vitest run src/adapters/listings/clasificados-adapter.test.ts -t "parseResultsPage"` and `-t "cardToListingRow"`. If you prefer zero forward references, add `enrichFromDetail` to the import in Task 2 instead.)

Note: the old `describe("parseDetail", ...)` block will break once Task 2 removes `parseDetail` — leave it for now; Task 2 replaces it.

- [ ] **Step 2: Run to verify the new tests fail**

Run: `cd apps/pipeline && pnpm vitest run src/adapters/listings/clasificados-adapter.test.ts -t "cardToListingRow"`
Expected: FAIL — `cardToListingRow` is not exported.

- [ ] **Step 3: Implement rich parsing in `clasificados-adapter.ts`**

Replace the `ResultItem` interface and `parseResultsPage` function with:

```ts
export interface ResultItem {
  id: string;
  url: string;
  title: string;
  /** Structured price from the card's price span (e.g. "$110,000"); null when the card has none. */
  cardPriceText: string | null;
  /** Barrio/sector label from the card's UDREListingCOBarrio link (e.g. "Sector-Mariano Colon"). */
  barrio: string | null;
  /** Municipality from the card's RESPueblos link href (machine-readable, e.g. "Toa Baja - Levittown"). */
  municipio: string | null;
}

/** Walk up to the enclosing <td> that lays out one listing card. */
function closestTd(el: HTMLElement): HTMLElement | null {
  let cur: HTMLElement | null = el;
  for (let i = 0; i < 6 && cur; i++) {
    if (cur.tagName === "TD") return cur;
    cur = cur.parentNode as HTMLElement | null;
  }
  return null;
}

/**
 * One entry per commercial-detail title anchor in the main paginated grid
 * (de-duped by id). Uses `a.Tahoma15blacknound`, NOT `a.Ver12nounder` — the
 * latter is a "featured + recommended elsewhere" widget unrelated to `offset`
 * pagination (confirmed: `Tahoma15blacknound` yields exactly 30 matches per
 * page, aligning with the "30 de 1110" footer; see spec Risks section).
 *
 * Each card's enclosing <td> also carries structured price, barrio, and
 * municipality links (verified 30/30 on the committed fixture AND live at
 * offsets 0 and 300 — see the 1C spec's spike findings).
 */
export function parseResultsPage(html: string): ResultItem[] {
  const root = parse(html ?? "");
  const seen = new Set<string>();
  const items: ResultItem[] = [];
  for (const a of root.querySelectorAll("a.Tahoma15blacknound")) {
    const href = a.getAttribute("href") ?? "";
    const m = href.match(/UDRealEstateComDetail\.asp\?ID=(\d+)/i);
    if (!m) continue;
    const id = m[1];
    if (seen.has(id)) continue;
    seen.add(id);

    let cardPriceText: string | null = null;
    let barrio: string | null = null;
    let municipio: string | null = null;
    const td = closestTd(a);
    if (td) {
      for (const s of td.querySelectorAll("span.tahoma14hbluenoUnder")) {
        const t = s.text.trim();
        if (/^\$[\d,]+$/.test(t)) {
          cardPriceText = t;
          break;
        }
      }
      for (const link of td.querySelectorAll("a")) {
        const h = link.getAttribute("href") ?? "";
        if (barrio === null && /UDREListingCOBarrio\.asp\?ID=\d+/i.test(h)) {
          barrio = link.text.trim() || null;
        }
        const mm = h.match(/RESPueblos=([^"&]+)/i);
        if (municipio === null && mm) {
          try {
            municipio = decodeURIComponent(mm[1]).trim() || null;
          } catch {
            municipio = mm[1].trim() || null;
          }
        }
        if (barrio !== null && municipio !== null) break;
      }
    }

    items.push({ id, url: detailUrl(id), title: a.text.trim(), cardPriceText, barrio, municipio });
  }
  return items;
}

/** "Sector-Mariano Colon" -> "Sector Mariano Colon" (first hyphen only; geocodes naturally). */
function normalizeBarrio(barrio: string): string {
  return barrio.replace("-", " ").replace(/\s+/g, " ").trim();
}

/** Card-only ListingRow: every enumerated listing lands with a geocodable address. */
export function cardToListingRow(item: ResultItem): ListingRow {
  const parts: string[] = [];
  if (item.barrio) parts.push(normalizeBarrio(item.barrio));
  if (item.municipio) parts.push(item.municipio);
  const listingAddress =
    parts.length > 0
      ? `${parts.join(", ")}, Puerto Rico`
      : item.title
        ? `${item.title}, Puerto Rico`
        : null;
  return {
    source: "clasificados",
    sourceId: item.id,
    sourceUrl: item.url,
    askingPrice: parsePrice(item.cardPriceText),
    listingTitle: item.title || null,
    listingAddress,
    areaM2Listed: parseAreaMcFromTitle(item.title),
    brokerName: null,
    brokerPhone: null,
    listingStatus: "active",
    raw: {
      id: item.id,
      title: item.title,
      cardPriceText: item.cardPriceText,
      barrio: item.barrio,
      municipio: item.municipio,
    },
  };
}
```

(Keep `parseAreaMcFromTitle`, `parseBroker`, `parseDetail`, and everything else untouched in this task. `parsePrice(null)` returns `null` — check `listing-types.ts` if unsure; if it only accepts `string | null | undefined` this is already type-compatible.)

- [ ] **Step 4: Run to verify the new tests pass**

Run: `cd apps/pipeline && pnpm vitest run src/adapters/listings/clasificados-adapter.test.ts -t "parseResultsPage"` then `-t "cardToListingRow"`
Expected: PASS (3 + 3 cases). The untouched describes (`url builders`, `parseTotal`, `parseDetail`, `ClasificadosAdapter.fetchListings`) must also still pass when running the whole file — the synthetic fetchListings fixtures produce `cardPriceText/barrio/municipio: null` now, which those tests don't assert on.

- [ ] **Step 5: Commit**

```bash
git add apps/pipeline/src/adapters/listings/clasificados-adapter.ts apps/pipeline/src/adapters/listings/clasificados-adapter.test.ts
git commit -m "feat: parse price/barrio/municipality from Clasificados results cards (phase 1c)"
```

---

## Task 2: `enrichFromDetail` — broker + coordinates + price override (replaces `parseDetail`)

**Files:**
- Modify: `apps/pipeline/src/adapters/listings/clasificados-adapter.ts`
- Test: `apps/pipeline/src/adapters/listings/clasificados-adapter.test.ts`

- [ ] **Step 1: Replace the `parseDetail` describe block with `enrichFromDetail` tests**

Delete `describe("parseDetail", ...)` entirely and add:

```ts
describe("enrichFromDetail", () => {
  const baseItem = {
    id: "4803474",
    url: detailUrl("4803474"),
    title: "Lote Comercial, 6,477 MC en Rexville, Bayamón",
    cardPriceText: "$999",
    barrio: "Urbanizacion-Rexville",
    municipio: "Bayamón",
  };

  it("adds broker, coordinates, detail price override, and the detailFetchedAt stamp", () => {
    const cardRow = cardToListingRow(baseItem);
    const row = enrichFromDetail(cardRow, DETAIL);
    expect(row.askingPrice).toBe(325000); // detail price overrides the card's $999
    expect(row.brokerName).toBe("Ricardo Cofiño y Asociados");
    expect(row.brokerPhone).toBe("(787) 942-3689");
    // card-derived fields survive enrichment
    expect(row.listingAddress).toBe("Urbanizacion Rexville, Bayamón, Puerto Rico");
    expect(row.areaM2Listed).toBe(6477);
    const raw = row.raw as Record<string, unknown>;
    expect(raw.lat).toBe(18.41361);
    expect(raw.lon).toBe(-66.05167);
    expect(typeof raw.detailFetchedAt).toBe("string");
    expect(raw.barrio).toBe("Urbanizacion-Rexville"); // card raw keys preserved
    // original row not mutated (immutability)
    expect((cardRow.raw as Record<string, unknown>).detailFetchedAt).toBeUndefined();
    expect(cardRow.brokerName).toBeNull();
  });

  it("keeps the card price when the detail page has none, and tolerates missing coords/broker", () => {
    const cardRow = cardToListingRow({ ...baseItem, cardPriceText: "$110,000" });
    const row = enrichFromDetail(cardRow, "<html><body>nothing useful</body></html>");
    expect(row.askingPrice).toBe(110000);
    expect(row.brokerName).toBeNull();
    const raw = row.raw as Record<string, unknown>;
    expect(raw.lat).toBeUndefined();
    expect(raw.lon).toBeUndefined();
    expect(typeof raw.detailFetchedAt).toBe("string"); // stamped even when sparse: we DID fetch it
  });

  it("rejects out-of-Puerto-Rico coordinates", () => {
    const cardRow = cardToListingRow(baseItem);
    const bogus = `<iframe src="/tomtom-sdk/tomtommapt21.asp?paramRad=1.5&amp;paramLat=40.7&amp;paramLon=-74.0&amp;paramZoom=14"></iframe>`;
    const row = enrichFromDetail(cardRow, bogus);
    const raw = row.raw as Record<string, unknown>;
    expect(raw.lat).toBeUndefined();
    expect(raw.lon).toBeUndefined();
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `cd apps/pipeline && pnpm vitest run src/adapters/listings/clasificados-adapter.test.ts -t "enrichFromDetail"`
Expected: FAIL — `enrichFromDetail` not exported.

- [ ] **Step 3: Implement — replace `parseDetail` with `enrichFromDetail`**

Delete the `parseDetail` function and add (keep `parseBroker` as-is; it's reused):

```ts
/** PR bounding box — rejects obviously-wrong map pins before they reach the matcher. */
const PR_LAT = [17.5, 18.8] as const;
const PR_LON = [-68.0, -65.0] as const;

/** Coordinates from the detail page's TomTom map iframe (params are HTML-escaped). */
export function parseDetailCoords(html: string): { lat: number; lon: number } | null {
  const m = html.match(/paramLat=([0-9.\-]+)(?:&|&amp;)paramLon=([0-9.\-]+)/i);
  if (!m) return null;
  const lat = Number(m[1]);
  const lon = Number(m[2]);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  if (lat < PR_LAT[0] || lat > PR_LAT[1] || lon < PR_LON[0] || lon > PR_LON[1]) return null;
  return { lat, lon };
}

/**
 * Enrich a card-derived row with detail-page data: broker, coordinates, and a
 * detail price that overrides the card price when present. Returns a NEW row;
 * stamps raw.detailFetchedAt so the weekly task knows this id is enriched.
 */
export function enrichFromDetail(row: ListingRow, html: string): ListingRow {
  const root = parse(html ?? "");
  let priceText: string | null = null;
  for (const s of root.querySelectorAll("span.arial16Black")) {
    const strong = s.querySelector("strong");
    if (strong && /\$/.test(strong.text)) {
      priceText = strong.text.trim();
      break;
    }
  }
  const broker = parseBroker(root);
  const coords = parseDetailCoords(html);
  const detailPrice = parsePrice(priceText);
  return {
    ...row,
    askingPrice: detailPrice ?? row.askingPrice,
    brokerName: broker.name,
    brokerPhone: broker.phone,
    raw: {
      ...(row.raw as Record<string, unknown>),
      ...(priceText ? { priceText } : {}),
      ...(broker.name ? { brokerName: broker.name } : {}),
      ...(broker.phone ? { brokerPhone: broker.phone } : {}),
      ...(coords ? { lat: coords.lat, lon: coords.lon } : {}),
      detailFetchedAt: new Date().toISOString(),
    },
  };
}
```

- [ ] **Step 4: Run to verify it passes**

Run: `cd apps/pipeline && pnpm vitest run src/adapters/listings/clasificados-adapter.test.ts -t "enrichFromDetail"`
Expected: PASS (3 cases). Note: the `ClasificadosAdapter.fetchListings` describe still references the OLD flow and still passes (it doesn't call `parseDetail` directly) — it gets rewritten in Task 3.

- [ ] **Step 5: Commit**

```bash
git add apps/pipeline/src/adapters/listings/clasificados-adapter.ts apps/pipeline/src/adapters/listings/clasificados-adapter.test.ts
git commit -m "feat: detail enrichment with coordinates + price override (phase 1c)"
```

---

## Task 3: `fetchListings` restructure — all cards ingest, bounded enrichment

**Files:**
- Modify: `apps/pipeline/src/adapters/listings/clasificados-adapter.ts`
- Test: `apps/pipeline/src/adapters/listings/clasificados-adapter.test.ts`

- [ ] **Step 1: Rewrite the `ClasificadosAdapter.fetchListings` describe block**

Replace the entire `describe("ClasificadosAdapter.fetchListings", ...)` block (keep the `anchor`/`resultsHtml`/`detailHtml` helper functions above it, but replace `anchor` and `detailHtml` with these richer versions):

```ts
// Synthetic card: numeric ids (matching the production (\d+) capture), with the
// same structured price/barrio/municipality elements the real grid carries.
const anchor = (id: string, muni: string) => `
  <td>
    <a class="Tahoma15blacknound" href="/UDRealEstateComDetail.asp?ID=${id}">Titulo ${id}</a>
    <span class="tahoma14hbluenoUnder">$50,000</span>
    <a href="/UDREListingCOBarrio.asp?ID=1">Sector-Test</a>
    <a href="/UDREListing.asp?RESPueblos=${muni}">${muni}</a>
  </td>`;

const resultsHtml = (ids: [string, string][], total: number) =>
  `<html><body><table><tr>${ids.map(([id, m]) => anchor(id, m)).join("")}</tr></table><span>1 de ${total}</span></body></html>`;

const detailHtml = (price: string) =>
  `<html><body><span class="arial16Black">Precio <strong>${price}</strong></span>
   <iframe src="/tomtom-sdk/tomtommapt21.asp?paramRad=1.5&amp;paramLat=18.40000&amp;paramLon=-66.10000&amp;paramZoom=14"></iframe>
   </body></html>`;

describe("ClasificadosAdapter.fetchListings", () => {
  it("returns card rows for ALL enumerated ids and detail-enriches only un-enriched ones", async () => {
    const pageHtml = resultsHtml([["111", "Bayamón"], ["222", "Ponce"], ["333", "Caguas"]], 3);
    const fetchHtml = vi.fn(async (url: string) => {
      if (url.includes("UDREComListing.asp")) return pageHtml; // total=3 -> single page
      if (url.includes("ID=111")) return detailHtml("$100,000");
      if (url.includes("ID=333")) return detailHtml("$200,000");
      throw new Error(`unexpected url ${url}`);
    });
    const adapter = new ClasificadosAdapter(fetchHtml, 0); // no delay in tests

    const rows = await adapter.fetchListings({
      knownDetailIds: new Set(["222"]), // 222 already enriched -> card-refresh only
      maxDetailFetches: 5,
      maxPages: 10,
    });

    // ALL THREE come back (card-first ingest), in enumeration order
    expect(rows.map((r) => r.sourceId)).toEqual(["111", "222", "333"]);
    // enriched rows carry detail price + coords + stamp
    const r111 = rows[0];
    expect(r111.askingPrice).toBe(100000);
    expect((r111.raw as Record<string, unknown>).lat).toBe(18.4);
    expect(typeof (r111.raw as Record<string, unknown>).detailFetchedAt).toBe("string");
    // known id kept its card data, no detail fetch, no stamp
    const r222 = rows[1];
    expect(r222.askingPrice).toBe(50000); // card price
    expect(r222.listingAddress).toBe("Sector Test, Ponce, Puerto Rico");
    expect((r222.raw as Record<string, unknown>).detailFetchedAt).toBeUndefined();
    expect(fetchHtml).not.toHaveBeenCalledWith(expect.stringContaining("ID=222"));
    // one results fetch + two detail fetches
    expect(fetchHtml).toHaveBeenCalledTimes(3);
  });

  it("honors maxDetailFetches cap but still returns card rows beyond the cap", async () => {
    const pageHtml = resultsHtml([["111", "X"], ["222", "Y"], ["333", "Z"]], 3);
    const fetchHtml = vi.fn(async (url: string) =>
      url.includes("UDREComListing.asp") ? pageHtml : detailHtml("$77,000"),
    );
    const adapter = new ClasificadosAdapter(fetchHtml, 0);
    const rows = await adapter.fetchListings({
      knownDetailIds: new Set(),
      maxDetailFetches: 2,
      maxPages: 10,
    });
    expect(rows.map((r) => r.sourceId)).toEqual(["111", "222", "333"]); // all ingested
    expect(rows.filter((r) => (r.raw as Record<string, unknown>).detailFetchedAt)).toHaveLength(2); // only 2 enriched
    expect(rows[2].askingPrice).toBe(50000); // card price for the un-enriched one
  });

  it("paginates by offset until total is reached", async () => {
    const seenOffsets: number[] = [];
    const fetchHtml = vi.fn(async (url: string) => {
      if (url.includes("UDREComListing.asp")) {
        const off = Number(new URL(url).searchParams.get("offset"));
        seenOffsets.push(off);
        // total=60 -> two pages (offset 0 and 30); distinct numeric ids per page
        return resultsHtml([[String(off + 1), "M"], [String(off + 2), "M"]], 60);
      }
      return detailHtml("$10,000");
    });
    const adapter = new ClasificadosAdapter(fetchHtml, 0);
    await adapter.fetchListings({ knownDetailIds: new Set(), maxDetailFetches: 0, maxPages: 10 });
    expect(seenOffsets).toEqual([0, CLASIFICADOS_PAGE_SIZE]); // 0 then 30, then stop (30+30>=60)
  });

  it("skips a listing whose detail fetch fails but keeps its CARD row, and reports the failure", async () => {
    const pageHtml = resultsHtml([["111", "X"], ["222", "Y"], ["333", "Z"]], 3);
    const fetchHtml = vi.fn(async (url: string) => {
      if (url.includes("UDREComListing.asp")) return pageHtml;
      if (url.includes("ID=222")) throw new Error("network blip");
      return detailHtml("$10,000");
    });
    const errors: Array<{ url: string; err: unknown }> = [];
    const adapter = new ClasificadosAdapter(fetchHtml, 0, (url, err) => errors.push({ url, err }));

    const rows = await adapter.fetchListings({
      knownDetailIds: new Set(),
      maxDetailFetches: 10,
      maxPages: 10,
    });

    // 222's detail fetch threw -> card row kept, just not enriched
    expect(rows.map((r) => r.sourceId)).toEqual(["111", "222", "333"]);
    expect((rows[1].raw as Record<string, unknown>).detailFetchedAt).toBeUndefined();
    expect(rows[1].askingPrice).toBe(50000); // card price still present
    expect(errors).toHaveLength(1);
    expect(errors[0].url).toContain("ID=222");
  });

  it("stops paginating on a results-page failure but still detail-enriches what was already collected", async () => {
    const fetchHtml = vi.fn(async (url: string) => {
      if (url.includes("UDREComListing.asp")) {
        const off = Number(new URL(url).searchParams.get("offset"));
        if (off === 0) return resultsHtml([["111", "M"]], 60); // page 0 OK, total=60 implies more pages
        throw new Error("timeout"); // page 1 (offset 30) fails
      }
      return detailHtml("$75,000");
    });
    const errors: Array<{ url: string; err: unknown }> = [];
    const adapter = new ClasificadosAdapter(fetchHtml, 0, (url, err) => errors.push({ url, err }));

    const rows = await adapter.fetchListings({
      knownDetailIds: new Set(),
      maxDetailFetches: 10,
      maxPages: 10,
    });

    expect(rows.map((r) => r.sourceId)).toEqual(["111"]);
    expect(rows[0].askingPrice).toBe(75000); // detail-enriched despite pagination failure
    expect(errors).toHaveLength(1);
    expect(errors[0].url).toContain("UDREComListing.asp");
  });
});
```

- [ ] **Step 2: Run to verify the rewritten tests fail**

Run: `cd apps/pipeline && pnpm vitest run src/adapters/listings/clasificados-adapter.test.ts -t "fetchListings"`
Expected: FAIL — `knownDetailIds` doesn't exist on `FetchOpts` (type error) / rows behavior differs.

- [ ] **Step 3: Restructure `FetchOpts` and `fetchListings`**

Replace the `FetchOpts` interface and the `fetchListings` method body:

```ts
export interface FetchOpts {
  /** Ids already detail-enriched (raw.detailFetchedAt present) — card-refreshed only. */
  knownDetailIds: Set<string>;
  maxDetailFetches: number;
  maxPages: number;
}
```

```ts
  async fetchListings(opts: FetchOpts): Promise<ListingRow[]> {
    const collected: ResultItem[] = [];
    const seen = new Set<string>();
    let total: number | null = null;

    for (let page = 0; page < opts.maxPages; page++) {
      const offset = page * CLASIFICADOS_PAGE_SIZE;
      const url = resultsUrl(offset);
      let html: string;
      try {
        html = await this.fetchHtml(url);
      } catch (err) {
        this.onFetchError(url, err);
        break; // a results-page failure is likely systemic; stop paginating,
               // proceed to detail-enrich whatever was already collected
      }
      if (page === 0) total = parseTotal(html);
      const items = parseResultsPage(html);
      if (items.length === 0) break;
      let added = 0;
      for (const it of items) {
        if (seen.has(it.id)) continue;
        seen.add(it.id);
        collected.push(it);
        added++;
      }
      if (added === 0) break; // no new ids on this page -> stop
      if (total !== null && offset + CLASIFICADOS_PAGE_SIZE >= total) break;
      await this.sleep();
    }

    // Card-first: EVERY enumerated listing becomes a row (full-inventory ingest).
    const byId = new Map<string, ListingRow>();
    for (const it of collected) byId.set(it.id, cardToListingRow(it));

    // Bounded second pass: detail-enrich only ids not yet enriched.
    const fresh = collected
      .filter((it) => !opts.knownDetailIds.has(it.id))
      .slice(0, opts.maxDetailFetches);

    for (const it of fresh) {
      try {
        const html = await this.fetchHtml(it.url);
        byId.set(it.id, enrichFromDetail(byId.get(it.id)!, html));
      } catch (err) {
        this.onFetchError(it.url, err); // card row survives; enrichment retries a future run
      }
      await this.sleep();
    }
    return [...byId.values()];
  }
```

- [ ] **Step 4: Run the full adapter test file**

Run: `cd apps/pipeline && pnpm vitest run src/adapters/listings/clasificados-adapter.test.ts`
Expected: PASS — all describes (url builders, parseTotal, parseResultsPage, cardToListingRow, enrichFromDetail, fetchListings ×5).

- [ ] **Step 5: Typecheck (will FAIL in dependents — expected)**

Run: `pnpm --filter @cw/pipeline typecheck`
Expected: errors ONLY in `scrape-clasificados.ts` / `verify-clasificados.ts` / `match-clasificados.ts` (old `knownIds` name, removed `parseDetail`). Those are fixed in Tasks 4–6. If errors appear elsewhere, stop and investigate before committing.

- [ ] **Step 6: Commit**

```bash
git add apps/pipeline/src/adapters/listings/clasificados-adapter.ts apps/pipeline/src/adapters/listings/clasificados-adapter.test.ts
git commit -m "feat: card-first fetchListings — full-inventory ingest + bounded enrichment (phase 1c)"
```

---

## Task 4: Matcher helpers — `extractCoords` + `isGeocodeMissFresh` (pure, tested)

**Files:**
- Modify: `apps/pipeline/src/shared/listing-matcher.ts`
- Test: `apps/pipeline/src/shared/listing-matcher.test.ts`

- [ ] **Step 1: Add failing tests**

Append to `apps/pipeline/src/shared/listing-matcher.test.ts` (keep existing `scoreMatch` tests untouched):

```ts
import { extractCoords, isGeocodeMissFresh } from "./listing-matcher";

describe("extractCoords", () => {
  it("returns lat/lon from raw when both are finite numbers in PR bounds", () => {
    expect(extractCoords({ lat: 18.41361, lon: -66.05167 })).toEqual({ lat: 18.41361, lon: -66.05167 });
  });
  it("returns null for missing, non-numeric, or out-of-bounds values", () => {
    expect(extractCoords(null)).toBeNull();
    expect(extractCoords({})).toBeNull();
    expect(extractCoords({ lat: "18.4", lon: "-66.1" })).toBeNull(); // strings rejected: adapter writes numbers
    expect(extractCoords({ lat: 40.7, lon: -74.0 })).toBeNull(); // NYC pin -> reject
    expect(extractCoords({ lat: 18.4 })).toBeNull();
  });
});

describe("isGeocodeMissFresh", () => {
  const now = new Date("2026-07-10T00:00:00Z");
  it("true when the miss stamp is within the retry window", () => {
    expect(isGeocodeMissFresh({ geocodeMissAt: "2026-07-01T00:00:00Z" }, now)).toBe(true);
  });
  it("false when the stamp is older than 30 days, absent, or unparseable", () => {
    expect(isGeocodeMissFresh({ geocodeMissAt: "2026-06-01T00:00:00Z" }, now)).toBe(false);
    expect(isGeocodeMissFresh({}, now)).toBe(false);
    expect(isGeocodeMissFresh(null, now)).toBe(false);
    expect(isGeocodeMissFresh({ geocodeMissAt: "garbage" }, now)).toBe(false);
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `cd apps/pipeline && pnpm vitest run src/shared/listing-matcher.test.ts`
Expected: FAIL — exports missing.

- [ ] **Step 3: Implement in `listing-matcher.ts`**

Append:

```ts
const PR_LAT = [17.5, 18.8] as const;
const PR_LON = [-68.0, -65.0] as const;
const GEOCODE_MISS_RETRY_DAYS = 30;

/** Coordinates persisted by the scraper in listings.raw (numbers, PR-bounded). */
export function extractCoords(raw: unknown): { lat: number; lon: number } | null {
  if (raw === null || typeof raw !== "object") return null;
  const { lat, lon } = raw as { lat?: unknown; lon?: unknown };
  if (typeof lat !== "number" || typeof lon !== "number") return null;
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  if (lat < PR_LAT[0] || lat > PR_LAT[1] || lon < PR_LON[0] || lon > PR_LON[1]) return null;
  return { lat, lon };
}

/** True while a previous match attempt's miss stamp is within the retry window. */
export function isGeocodeMissFresh(raw: unknown, now: Date): boolean {
  if (raw === null || typeof raw !== "object") return false;
  const stamp = (raw as { geocodeMissAt?: unknown }).geocodeMissAt;
  if (typeof stamp !== "string") return false;
  const t = Date.parse(stamp);
  if (!Number.isFinite(t)) return false;
  return now.getTime() - t < GEOCODE_MISS_RETRY_DAYS * 24 * 60 * 60 * 1000;
}
```

- [ ] **Step 4: Run to verify it passes**

Run: `cd apps/pipeline && pnpm vitest run src/shared/listing-matcher.test.ts`
Expected: PASS (existing scoreMatch tests + 4 new).

- [ ] **Step 5: Commit**

```bash
git add apps/pipeline/src/shared/listing-matcher.ts apps/pipeline/src/shared/listing-matcher.test.ts
git commit -m "feat: coords extraction + geocode-miss window helpers (phase 1c)"
```

---

## Task 5: Matcher task — coords-first, miss guard, stamps

**Files:**
- Modify: `apps/pipeline/src/trigger/callable/match-listing-to-parcel.ts`

No dedicated test file (Trigger.dev task wrappers aren't unit-tested in this codebase; the decision logic just landed as tested pure helpers in Task 4).

- [ ] **Step 1: Rewrite the `run` body**

Replace the full file content with (imports: note this directory does NOT use `.js` suffixes):

```ts
import { task, logger } from "@trigger.dev/sdk";
import { sql, eq } from "drizzle-orm";
import { db } from "@cw/db";
import { listings } from "@cw/db/schema";
import { GeocodingClient } from "../../adapters/geocoding-client";
import { scoreMatch, extractCoords, isGeocodeMissFresh } from "../../shared/listing-matcher";
import { placesQueue } from "../queues";
import { standardRetry } from "../retry-policies";

interface NearestRow {
  catastro: string;
  dist_m: number;
  area_m2: string;
}

async function rows<T>(query: Promise<unknown>): Promise<T[]> {
  return (await query) as unknown as T[];
}

export const matchListingToParcel = task({
  id: "match.listing-to-parcel",
  queue: placesQueue, // shares Google quota with Places
  retry: standardRetry,
  // First post-1C run processes the full unmatched backlog (~1,117 rows):
  // ~200 coords rows (PostGIS only, ~50ms) + ~900 geocodes (~300-600ms each)
  // + per-row stamp/match UPDATEs ≈ 6-12 min. Global default is 600s; give 2x
  // the nominal estimate (same pattern as score.compute-batch). Timeouts are
  // safe regardless — matched/stamped rows are excluded on retry, so attempts
  // resume where the last one died — but they waste attempts and backoff time.
  maxDuration: 1200,
  run: async () => {
    const apiKey = process.env.GOOGLE_PLACES_API_KEY ?? process.env.GOOGLE_API_KEY_BACKUP;
    if (!apiKey) throw new Error("No Google API key for geocoding");
    const geo = new GeocodingClient(apiKey);
    const now = new Date();

    // Unmatched active listings with an address OR scraper-provided coordinates.
    const unmatched = await db
      .select({
        id: listings.id,
        address: listings.listingAddress,
        area: listings.areaM2Listed,
        raw: listings.raw,
      })
      .from(listings)
      .where(
        sql`${listings.matchedCatastro} IS NULL AND ${listings.listingStatus} = 'active'
            AND (${listings.listingAddress} IS NOT NULL OR jsonb_exists(${listings.raw}, 'lat'))`
      );

    // Merge-stamp a miss so this row isn't re-attempted until the retry window lapses.
    const stampMiss = (id: bigint) =>
      db
        .update(listings)
        .set({
          raw: sql`${listings.raw} || ${JSON.stringify({ geocodeMissAt: now.toISOString() })}::jsonb`,
        })
        .where(eq(listings.id, id));

    let matched = 0;
    let viaCoords = 0;
    let lowConfidence = 0;
    let skippedFreshMiss = 0;
    for (const l of unmatched) {
      if (isGeocodeMissFresh(l.raw, now)) {
        skippedFreshMiss++;
        continue;
      }
      // Scraper coordinates beat geocoding: exact, free, no address ambiguity.
      let point = extractCoords(l.raw);
      const usedCoords = point !== null;
      if (!point) {
        if (!l.address) continue;
        point = await geo.geocode(l.address);
        if (!point) {
          await stampMiss(l.id);
          continue;
        }
      }

      const nearest = await rows<NearestRow>(db.execute(sql`
        SELECT catastro, area_m2,
               ST_Distance(centroid::geography, ST_SetSRID(ST_MakePoint(${point.lon}, ${point.lat}),4326)::geography) AS dist_m
        FROM parcels
        WHERE ST_DWithin(centroid::geography, ST_SetSRID(ST_MakePoint(${point.lon}, ${point.lat}),4326)::geography, 500)
        ORDER BY dist_m ASC LIMIT 1
      `));
      const n = nearest[0];
      if (!n) {
        await stampMiss(l.id);
        continue;
      }

      const confidence = scoreMatch({
        distanceM: n.dist_m,
        listingAreaM2: l.area === null ? null : Number(l.area),
        parcelAreaM2: Number(n.area_m2),
      });
      if (confidence === 0) {
        await stampMiss(l.id);
        continue;
      }
      if (confidence < 0.7) lowConfidence++;
      if (usedCoords) viaCoords++;

      await db.update(listings)
        .set({ matchedCatastro: n.catastro, matchConfidence: confidence.toFixed(2) })
        .where(eq(listings.id, l.id));
      matched++;
    }

    logger.log(
      `Matched ${matched} listings (${viaCoords} via coords, ${lowConfidence} below 0.7 confidence — review); skipped ${skippedFreshMiss} with a fresh miss stamp`,
      {}
    );
    return { matched, viaCoords, lowConfidence, skippedFreshMiss };
  },
});
```

Type note: `listings.id` is `bigserial { mode: "bigint" }`, so the select returns `id: bigint` — hence `stampMiss(id: bigint)`. If typecheck disagrees about the exact id type, match whatever `l.id` infers to (the pre-existing `eq(listings.id, l.id)` on the match-update line is the reference behavior and must keep compiling unchanged).

- [ ] **Step 2: Typecheck**

Run: `pnpm --filter @cw/pipeline typecheck`
Expected: the matcher file compiles clean. (Remaining expected failures: `scrape-clasificados.ts` + the two scripts — Tasks 6–7. If the matcher itself errors, fix before committing.)

- [ ] **Step 3: Commit**

```bash
git add apps/pipeline/src/trigger/callable/match-listing-to-parcel.ts
git commit -m "feat: coords-first matching + 30-day geocode-miss guard (phase 1c)"
```

---

## Task 6A: Production-run hardening (adapter) — added from Group A code review

Two Important findings from the Task 1–3 code-quality review, plus two minor test
gaps, all landing in the adapter before Task 6 wires the task to it.

**Files:**
- Modify: `apps/pipeline/src/adapters/listings/clasificados-adapter.ts`
- Test: `apps/pipeline/src/adapters/listings/clasificados-adapter.test.ts`

- [ ] **Step 1: Write the failing tests**

Append inside the existing `describe("ClasificadosAdapter.fetchListings", ...)` block:

```ts
  it("dedupes an id that appears on two different result pages", async () => {
    const fetchHtml = vi.fn(async (url: string) => {
      if (url.includes("UDREComListing.asp")) {
        const off = Number(new URL(url).searchParams.get("offset"));
        // id "222" appears on BOTH pages (offset drift during scrape)
        return off === 0
          ? resultsHtml([["111", "M"], ["222", "M"]], 60)
          : resultsHtml([["222", "M"], ["333", "M"]], 60);
      }
      return detailHtml("$10,000");
    });
    const adapter = new ClasificadosAdapter(fetchHtml, 0);
    const rows = await adapter.fetchListings({ knownDetailIds: new Set(), maxDetailFetches: 0, maxPages: 10 });
    expect(rows.map((r) => r.sourceId)).toEqual(["111", "222", "333"]); // no duplicate 222
  });

  it("stays bounded by maxPages when the total footer is missing", async () => {
    const seenOffsets: number[] = [];
    const fetchHtml = vi.fn(async (url: string) => {
      const off = Number(new URL(url).searchParams.get("offset"));
      seenOffsets.push(off);
      // no "N de TOTAL" footer at all; fresh ids every page -> only maxPages stops it
      return `<html><body><table><tr>${anchor(String(off + 1), "M")}</tr></table></body></html>`;
    });
    const adapter = new ClasificadosAdapter(fetchHtml, 0);
    await adapter.fetchListings({ knownDetailIds: new Set(), maxDetailFetches: 0, maxPages: 3 });
    expect(seenOffsets).toEqual([0, 30, 60]); // exactly maxPages fetches
  });

  it("stops issuing fetches once deadlineAt passes but returns everything collected", async () => {
    const t0 = Date.now();
    // Date.now sequence: enumeration page-0 check (t0), detail #1 check (t0),
    // detail #2 check (past deadline) -> stop before fetching #2.
    const nowSpy = vi
      .spyOn(Date, "now")
      .mockReturnValueOnce(t0) // enumeration loop check, page 0
      .mockReturnValueOnce(t0) // enrichment loop check, item 1
      .mockReturnValue(t0 + 10_000); // all later checks: past deadline
    try {
      const pageHtml = resultsHtml([["111", "X"], ["222", "Y"], ["333", "Z"]], 3);
      const fetchHtml = vi.fn(async (url: string) =>
        url.includes("UDREComListing.asp") ? pageHtml : detailHtml("$88,000"),
      );
      const adapter = new ClasificadosAdapter(fetchHtml, 0);
      const rows = await adapter.fetchListings({
        knownDetailIds: new Set(),
        maxDetailFetches: 10,
        maxPages: 10,
        deadlineAt: t0 + 5_000,
      });
      // all card rows returned; only item 1 got enriched before the deadline
      expect(rows.map((r) => r.sourceId)).toEqual(["111", "222", "333"]);
      expect(rows.filter((r) => (r.raw as Record<string, unknown>).detailFetchedAt)).toHaveLength(1);
      expect(fetchHtml).toHaveBeenCalledTimes(2); // 1 results page + 1 detail
    } finally {
      nowSpy.mockRestore();
    }
  });
```

And append a new describe for the stamp guard (after the `enrichFromDetail` describe):

```ts
describe("enrichFromDetail stamp guard", () => {
  const item = {
    id: "5",
    url: detailUrl("5"),
    title: "T",
    cardPriceText: "$70,000",
    barrio: "Sector-X",
    municipio: "Ponce",
  };

  it("does NOT stamp a substantial-but-corrupted page (no site fingerprint) so it retries next run", () => {
    const cardRow = cardToListingRow(item);
    const corrupted = `<html><body>${"lorem ipsum ".repeat(60)}</body></html>`; // >500 chars, passes looksBlocked
    const row = enrichFromDetail(cardRow, corrupted);
    expect(row).toEqual(cardRow); // unchanged: no stamp, card data intact
  });

  it("DOES stamp a sparse-but-real page (site fingerprint present, no price/broker/coords)", () => {
    const cardRow = cardToListingRow(item);
    const sparseReal = `<html><body>
      <img src="https://imgcache.clasificadosonline.com/UDClasMedia/l/col-logo.png" />
      ${"filler ".repeat(80)}</body></html>`;
    const row = enrichFromDetail(cardRow, sparseReal);
    expect((row.raw as Record<string, unknown>).detailFetchedAt).toBeDefined();
    expect(row.askingPrice).toBe(70000); // card price kept
  });
});
```

Also UPDATE the existing `enrichFromDetail` test `"keeps the card price when the detail page has none, and tolerates missing coords/broker"`: its fixture html `"<html><body>nothing useful</body></html>"` would now (correctly) not be stamped — change that fixture string to include the fingerprint so the test keeps asserting the sparse-but-real behavior:

```ts
    const row = enrichFromDetail(
      cardRow,
      `<html><body><img src="https://imgcache.clasificadosonline.com/x.png" /> nothing useful</body></html>`
    );
```

- [ ] **Step 2: Run to verify the new tests fail**

Run: `cd apps/pipeline && pnpm vitest run src/adapters/listings/clasificados-adapter.test.ts`
Expected: FAIL — `deadlineAt` not in `FetchOpts`; corrupted-page test gets an (unwanted) stamp.

- [ ] **Step 3: Implement**

In `clasificados-adapter.ts`:

(a) Add to `FetchOpts`:

```ts
  /** Optional wall-clock cutoff (epoch ms): stop issuing new fetches past it and
   *  return whatever was collected — partial progress persists via upserts+stamps. */
  deadlineAt?: number;
```

(b) In `fetchListings`, add a deadline check as the FIRST statement inside the
enumeration `for` loop body, and the same check at the top of the enrichment
`for` loop body:

```ts
      if (opts.deadlineAt !== undefined && Date.now() >= opts.deadlineAt) break;
```

(c) Add the fingerprint helper above `enrichFromDetail` and gate the enrichment:

```ts
/**
 * Every real Clasificados page — including legitimately sparse detail pages —
 * carries site chrome referencing clasificadosonline assets or the detail
 * page's own marker classes. A "successful" fetch without ANY of these is a
 * degraded/corrupted response (e.g. a stale CDN error shell that passed
 * looksBlocked's 500-char floor): do not stamp it, so enrichment retries.
 */
function looksLikeDetailPage(html: string): boolean {
  return /arial16Black|contact-card|paramLat=|clasificadosonline/i.test(html);
}
```

and as the first statement of `enrichFromDetail`:

```ts
  if (!looksLikeDetailPage(html ?? "")) return row;
```

- [ ] **Step 4: Run to verify green**

Run: `cd apps/pipeline && pnpm vitest run src/adapters/listings/clasificados-adapter.test.ts`
Expected: PASS — 18 previous + 5 new = 23 tests.

- [ ] **Step 5: Commit**

```bash
git add apps/pipeline/src/adapters/listings/clasificados-adapter.ts apps/pipeline/src/adapters/listings/clasificados-adapter.test.ts
git commit -m "feat: run deadline + corrupted-page stamp guard in adapter (phase 1c hardening)"
```

---

## Task 6: `scrape.clasificados` — knownDetailIds + jsonb-merge upsert

**Files:**
- Modify: `apps/pipeline/src/trigger/callable/scrape-clasificados.ts`

- [ ] **Step 1: Apply two edits**

Edit A — replace the known-ids query block (lines ~18–24):

```ts
    // Only ids already detail-enriched are skipped by the detail pass; every
    // enumerated card still refreshes weekly (price/address/lastSeenAt).
    const existing = await db
      .selectDistinct({ sourceId: listings.sourceId })
      .from(listings)
      .where(
        sql`${listings.source} = 'clasificados' AND jsonb_exists(${listings.raw}, 'detailFetchedAt')`
      );
    const knownDetailIds = new Set(existing.map((r) => r.sourceId));
    logger.log(`clasificados: ${knownDetailIds.size} ids already detail-enriched`);
```

Edit B — the adapter call and the log line after it (the deadline leaves a 2-min
margin inside the task's `maxDuration: 600` for the ~1,117 upserts that follow;
partial enrichment progress persists via the `detailFetchedAt` stamps, so a
deadline-shortened run self-continues next week):

```ts
    const rows = await adapter.fetchListings({
      knownDetailIds,
      maxDetailFetches: CLASIFICADOS_MAX_DETAIL_PER_RUN,
      maxPages: CLASIFICADOS_MAX_PAGES,
      deadlineAt: Date.now() + 480_000, // 8 min of the 10-min budget; rest for upserts
    });
    logger.log(`clasificados: ${rows.length} listings ingested (cards + bounded enrichment)`);
```

Edit C — in the upsert's `onConflictDoUpdate.set`, replace `raw: r.raw,` with the jsonb merge (CRITICAL — see spec D2; without this, weekly card upserts would wipe `detailFetchedAt`/`lat`/`lon`/`geocodeMissAt` stamps and re-enrichment would loop forever):

```ts
            raw: sql`${listings.raw} || ${JSON.stringify(r.raw)}::jsonb`,
```

Add `sql` to the existing drizzle-orm import if not present (it is: `import { sql } from "drizzle-orm"`). The plain `values({ raw: r.raw })` insert branch stays as-is (new rows have nothing to merge).

- [ ] **Step 2: Typecheck**

Run: `pnpm --filter @cw/pipeline typecheck`
Expected: this file compiles clean; remaining failures only in the two operator scripts (Task 7).

- [ ] **Step 3: Commit**

```bash
git add apps/pipeline/src/trigger/callable/scrape-clasificados.ts
git commit -m "feat: full-inventory upsert with raw jsonb merge (phase 1c)"
```

---

## Task 7: Operator scripts parity + full verification

**Files:**
- Modify: `apps/pipeline/scripts/verify-clasificados.ts`
- Modify: `apps/pipeline/scripts/match-clasificados.ts`

- [ ] **Step 1: Update `verify-clasificados.ts`**

Three edits (this scripts directory DOES use `.js` suffixes on dynamic imports — keep them):
1. The known-ids block becomes (mirror Task 6 Edit A, `console.error` instead of logger):

```ts
const existing = await db
  .selectDistinct({ sourceId: listings.sourceId })
  .from(listings)
  .where(
    sql`${listings.source} = 'clasificados' AND jsonb_exists(${listings.raw}, 'detailFetchedAt')`
  );
const knownDetailIds = new Set(existing.map((r) => r.sourceId));
console.error(`Already detail-enriched clasificados ids: ${knownDetailIds.size}`);
```

2. The `fetchListings` call passes `knownDetailIds` (same shape as Task 6 Edit B) and the summary line becomes:

```ts
const enriched = rows.filter((r) => (r.raw as Record<string, unknown>).detailFetchedAt).length;
const withCoords = rows.filter((r) => (r.raw as Record<string, unknown>).lat != null).length;
console.error(`Ingested ${rows.length} card rows (${enriched} detail-enriched, ${withCoords} with coordinates).`);
```

3. The upsert's `onConflictDoUpdate.set` gets the same `raw` jsonb-merge line as Task 6 Edit C.

- [ ] **Step 2: Update `match-clasificados.ts` for coords parity**

Mirror the Task 5 matcher logic (this is the operator twin — it must not burn geocodes on rows that have coordinates). Concretely:
1. Extend the dynamic import: `const { scoreMatch, extractCoords, isGeocodeMissFresh } = await import("../src/shared/listing-matcher.js");`
2. Add `raw: listings.raw` to the `.select({...})`.
3. At the top of the loop body insert:

```ts
  const now = new Date();
  if (isGeocodeMissFresh(l.raw, now)) {
    console.error(`  fresh miss stamp, skipped | ${l.title ?? l.address}`);
    continue;
  }
  let point = extractCoords(l.raw);
  const usedCoords = point !== null;
  if (!point) {
    if (!l.address) continue;
    point = await geo.geocode(l.address);
  }
  if (!point) {
    console.error(`  no geocode  | ${l.title ?? l.address}`);
    continue;
  }
```

(and delete the old `const point = await geo.geocode(l.address); if (!point) {...}` block it replaces). 4. Include `usedCoords` in the MATCHED log line: `` console.error(`  MATCHED → ${n.catastro} (${Math.round(n.dist_m)}m, conf ${confidence}${usedCoords ? ", via coords" : ""}) | ${l.title ?? l.address}`); `` The operator script intentionally does NOT write miss stamps (read-mostly diagnostics; stamping is the prod task's job).

- [ ] **Step 3: Bring the operator scripts under typecheck (closes a discovered blind spot)**

`apps/pipeline/tsconfig.json` currently has `"include": ["src/**/*", "trigger.config.ts"]` — the `scripts/` directory was never type-checked (discovered during Task 1–3 execution). Since this task's verification depends on typecheck catching stale references in these scripts, extend the include:

```json
  "include": ["src/**/*", "scripts/**/*.ts", "trigger.config.ts"]
```

If this surfaces pre-existing type errors in `verify-crexi.ts` / `match-crexi.ts` (previously invisible), fix them minimally (they use the same patterns as the clasificados scripts; expect at most small nullability nits). If anything surfaced is non-trivial, report it rather than papering over.

- [ ] **Step 4: Full verification**

Run: `pnpm --filter @cw/pipeline typecheck` — expect CLEAN across the whole package now, INCLUDING `scripts/`.
Run: `cd apps/pipeline && pnpm vitest run` — expect all test files green (~43 files; count grows by the new cases, no failures), including untouched `schedule-budget.test.ts` (still 8 files / 10 cap).

- [ ] **Step 5: Commit**

```bash
git add apps/pipeline/scripts/verify-clasificados.ts apps/pipeline/scripts/match-clasificados.ts apps/pipeline/tsconfig.json
git commit -m "chore: operator scripts — card-first + coords parity; typecheck scripts/ (phase 1c)"
```

---

## Task 8: Push + draft PR

- [ ] **Step 1: Push and open the draft PR**

```bash
git push -u origin feat/listings-phase-1c-match-enrichment
gh pr create --draft --title "Listings Phase 1C: card-first ingest + coordinates + matcher guard" \
  --body "$(cat <<'EOF'
## Summary
Maximizes listings matched into the parcel map (operator goal):
- **Card-first ingest**: every Clasificados results card carries structured price + barrio + machine-readable municipality (verified 30/30 on fixture AND live at two offsets) — all ~1,117 listings now land in ONE weekly run with geocodable addresses, zero extra requests.
- **Coordinates**: detail pages embed TomTom map coords (5/5 checked) — extracted into raw.lat/lon; the matcher uses them directly (no Google call), PR-bounds-validated, with scoreMatch as the accuracy backstop.
- **Matcher guard**: unmatched rows stamp raw.geocodeMissAt on failure and retry monthly — prevents an unbounded weekly re-geocode bill (~$9/mo avoided).
- **jsonb-merge upsert** (raw = raw || excluded.raw) so weekly card refreshes never wipe enrichment stamps.
- Includes the two PR#6 review follow-ups: 15s fetch timeout + brokerPhone refresh-on-conflict.

Spec: docs/superpowers/specs/2026-07-04-phase-1c-match-enrichment-design.md
Plan: docs/superpowers/plans/2026-07-04-phase-1c-pipeline.md

## Test plan
- [x] Adapter: rich card parsing (exact fixture assertions), enrichFromDetail (coords/broker/price-override), card-first fetchListings (5 behavioral cases incl. error isolation)
- [x] Matcher helpers: extractCoords bounds + miss-window tests
- [x] Full suite + typecheck green; schedule budget unchanged (8/10)
- [ ] Operator verify post-merge: run verify-clasificados.ts (bounded), then match-clasificados.ts; report coords share + dist_m distribution
- [ ] One-time: clear matches with confidence < 0.30 so improved evidence re-matches them

🤖 Generated with [Claude Code](https://claude.com/claude-code)
EOF
)"
```

- [ ] **Step 2: Report the PR URL** and stop for review (CI green + operator approval before merge).

---

## Self-Review

**Spec coverage:** D1 card-first → Tasks 1–3. Coordinates → Task 2 (`parseDetailCoords`) + Task 5 (matcher). D2 jsonb merge → Task 6 Edit C + Task 7 Step 1 (verify script). D3 matcher → Tasks 4–5 (helpers + task; 30-day window; stamps on geocode-miss, no-parcel, AND confidence-0 results; skip applies before coord attempts too — consistent with "monthly retry" intent). D5 one-time cleanup → PR checklist item (operator step, not code). Protection layers 1–4 are code (coords/fallback/scoreMatch/area); 5–7 are architectural (no code needed).

**Placeholder scan:** all code complete; fixture assertions use values triple-verified in the 1C spike (30 cards; 4869682/$110,000/Sector-Mariano Colon/Coamo; coords 18.41361,-66.05167; broker Ricardo Cofiño y Asociados).

**Type consistency:** `ResultItem` (Task 1) is consumed by `cardToListingRow` (Task 1), `enrichFromDetail(row, html)` (Task 2), and `fetchListings` (Task 3). `FetchOpts.knownDetailIds` (Task 3) used in Task 6 + Task 7. `extractCoords`/`isGeocodeMissFresh` (Task 4) used in Task 5 + Task 7 Step 2. `parseDetail` is deleted in Task 2 and nothing references it after Task 7 (verify-clasificados used `fetchListings`, match-crexi never used it). Import-suffix conventions stated per directory in the header and repeated at point of use.

**Corrections (2026-07-05, during Task 1–3 execution):**
1. **`parse()` needs `{ parseNoneClosedTags: true }`** — the plan's literal `parse(html ?? "")` made `closestTd` return `null` for all 30 real-fixture cards: node-html-parser 6.1.13's default error-recovery on this page's malformed legacy markup (a stray unmatched `</font>`) flattens the grid into ~1,440 siblings under `<html>`, disconnecting title anchors from their card's price/barrio/municipality cells. The implementer bisected the cause and fixed it with the parse option — verified byte-exact against every hardcoded plan assertion (no expected value changed) and against the detail page, bare-card, and synthetic fixtures. Fix-over-block was the right call here because the plan's expected values all held; only the parser configuration was wrong.
2. **Task 2's Step 4 claim was false** — it said the old `fetchListings` "doesn't call `parseDetail` directly"; it does. Deleting `parseDetail` in Task 2 leaves commit `ffda061` non-compiling in isolation (repaired immediately by Task 3's rewrite). Tasks 2+3 must be treated as one unit; do not cherry-pick `ffda061` alone.
3. **`scripts/` was never type-checked** — `tsconfig.json` included only `src/**/*`, so the plan's claim that typecheck would flag the two operator scripts was wrong (only `scrape-clasificados.ts` surfaced). Task 7 Step 3 now extends the tsconfig include so the scripts are permanently under typecheck.
