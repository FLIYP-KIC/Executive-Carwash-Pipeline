# Listings Phase 1B — Clasificados Commercial-for-Sale Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Scrape Clasificados Online commercial-for-sale listings (price + fields) into the `listings` table via a cloud Trigger.dev task wired into the existing weekly schedule.

**Architecture:** Plain `fetch` (windows-1252 decode) in Trigger.dev cloud, FireCrawl fallback if a block is detected. Two-step: enumerate listing ids from paginated results pages (`UDREComListing.asp?…&offset=N`), then fetch detail pages (`UDRealEstateComDetail.asp?ID=`) for price/broker/area — **bounded** by skipping ids already stored and a per-run cap. Reuses the existing `ListingRow` shape, `parsePrice`, the `listings` upsert, and the existing `match.listing-to-parcel`. Adds **0** new schedules.

**Tech Stack:** TypeScript (ESM/NodeNext — relative imports end in `.js`), `@trigger.dev/sdk`, `node-html-parser` (already a dep), Drizzle (`@cw/db`), Vitest.

**Spec:** [`docs/superpowers/specs/2026-07-01-phase-1b-clasificados-design.md`](../specs/2026-07-01-phase-1b-clasificados-design.md)

**Preconditions (already done):**
- Branch `feat/listings-phase-1b-clasificados` exists and is checked out.
- Fixtures committed: `apps/pipeline/src/adapters/listings/__fixtures__/clasificados/udrecomlisting-offset0.html` (results, 20 unique listings, footer "30 de 1110") and `.../comdetail.html` (detail for a listing, price `$325,000`, broker "Ricardo Cofiño y Asociados", phone `(787) 942-3689`).

**Run tests with:** `pnpm --filter @cw/pipeline test` (or `cd apps/pipeline && pnpm vitest run`). Typecheck: `pnpm --filter @cw/pipeline typecheck`.

---

## File Structure

- Create: `apps/pipeline/src/adapters/listings/html-fetcher.ts` — fetch + windows-1252 decode + block-fallback (network boundary).
- Create: `apps/pipeline/src/adapters/listings/html-fetcher.test.ts`
- Create: `apps/pipeline/src/adapters/listings/clasificados-adapter.ts` — URL builders, pure parse helpers, `ClasificadosAdapter` (two-step, bounded).
- Create: `apps/pipeline/src/adapters/listings/clasificados-adapter.test.ts`
- Create: `apps/pipeline/src/trigger/callable/scrape-clasificados.ts` — `scrape.clasificados` task (knownIds query + upsert).
- Modify: `apps/pipeline/src/trigger/scheduled/weekly-market.ts` — wire the new task into the weekly run.
- Create: `apps/pipeline/scripts/verify-clasificados.ts` — operator live E2E.
- Unchanged: `card-extractor.ts` (table layout doesn't fit it), `schedule-budget.test.ts` (new task is callable, not a schedule → stays 8/10).

---

## Task 1: `html-fetcher.ts` — fetch, decode, fallback

**Files:**
- Create: `apps/pipeline/src/adapters/listings/html-fetcher.ts`
- Test: `apps/pipeline/src/adapters/listings/html-fetcher.test.ts`

- [ ] **Step 1: Write the failing test**

Create `apps/pipeline/src/adapters/listings/html-fetcher.test.ts`:

```ts
import { describe, it, expect, vi } from "vitest";
import { decodeWindows1252, looksBlocked, withFallback, FetchBlockedError, type HtmlFetcher } from "./html-fetcher";

describe("decodeWindows1252", () => {
  it("decodes windows-1252 bytes (ñ, í) to UTF-8 string", () => {
    // 0xF1 = ñ, 0xED = í in windows-1252
    const bytes = new Uint8Array([0x42, 0x61, 0x79, 0x61, 0x6d, 0xf3, 0x6e]); // "Bayamón" (0xF3 = ó)
    expect(decodeWindows1252(bytes.buffer)).toBe("Bayamón");
  });
});

describe("looksBlocked", () => {
  it("flags tiny bodies and challenge markers, passes real content", () => {
    expect(looksBlocked("")).toBe(true);
    expect(looksBlocked("Just a moment... cf-browser-verification " + "x".repeat(600))).toBe(true);
    expect(looksBlocked("<html>" + "x".repeat(600) + "</html>")).toBe(false);
  });
});

describe("withFallback", () => {
  it("returns primary result when not blocked", async () => {
    const primary: HtmlFetcher = vi.fn().mockResolvedValue("<html>" + "x".repeat(600) + "</html>");
    const fallback: HtmlFetcher = vi.fn();
    const fetcher = withFallback(primary, fallback);
    expect(await fetcher("http://x")).toContain("<html>");
    expect(fallback).not.toHaveBeenCalled();
  });

  it("uses fallback when primary throws FetchBlockedError", async () => {
    const primary: HtmlFetcher = vi.fn().mockRejectedValue(new FetchBlockedError(403, "http://x"));
    const fallback: HtmlFetcher = vi.fn().mockResolvedValue("FALLBACK");
    const fetcher = withFallback(primary, fallback);
    expect(await fetcher("http://x")).toBe("FALLBACK");
    expect(fallback).toHaveBeenCalledWith("http://x");
  });

  it("uses fallback when primary returns a blocked-looking body", async () => {
    const primary: HtmlFetcher = vi.fn().mockResolvedValue("");
    const fallback: HtmlFetcher = vi.fn().mockResolvedValue("FALLBACK");
    expect(await withFallback(primary, fallback)("http://x")).toBe("FALLBACK");
  });

  it("rethrows when blocked and no fallback configured", async () => {
    const primary: HtmlFetcher = vi.fn().mockRejectedValue(new FetchBlockedError(403, "http://x"));
    await expect(withFallback(primary)("http://x")).rejects.toBeInstanceOf(FetchBlockedError);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd apps/pipeline && pnpm vitest run src/adapters/listings/html-fetcher.test.ts`
Expected: FAIL — `Cannot find module './html-fetcher'`.

- [ ] **Step 3: Write minimal implementation**

Create `apps/pipeline/src/adapters/listings/html-fetcher.ts`:

```ts
import { FireCrawlClient } from "../firecrawl-client.js";

/** Returns decoded UTF-8 HTML for a URL. Injectable so tests never hit the network. */
export type HtmlFetcher = (url: string) => Promise<string>;

const BROWSER_HEADERS: Record<string, string> = {
  "User-Agent":
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
  "Accept-Language": "en-US,en;q=0.9,es;q=0.8",
};

/** Thrown when a fetch looks blocked (non-2xx) so callers can trigger a fallback. */
export class FetchBlockedError extends Error {
  constructor(public readonly status: number, public readonly url: string) {
    super(`Blocked fetching ${url} (HTTP ${status})`);
    this.name = "FetchBlockedError";
  }
}

/** Clasificados is legacy ISO-8859-1/windows-1252; decode bytes before parsing. */
export function decodeWindows1252(buf: ArrayBuffer | Uint8Array): string {
  return new TextDecoder("windows-1252").decode(buf);
}

/** Plain fetch + windows-1252 decode. Throws FetchBlockedError on non-2xx. */
export async function plainFetchHtml(url: string): Promise<string> {
  const res = await fetch(url, { headers: BROWSER_HEADERS, redirect: "follow" });
  if (!res.ok) throw new FetchBlockedError(res.status, url);
  return decodeWindows1252(await res.arrayBuffer());
}

/** True when a body looks like a challenge / empty shell rather than real content. */
export function looksBlocked(html: string): boolean {
  const trimmed = html.trim();
  if (trimmed.length < 500) return true;
  return /just a moment|cf-browser-verification|attention required|enable javascript/i.test(trimmed);
}

/**
 * Builds a fetcher that tries `primary` and, on a block signal (thrown
 * FetchBlockedError or a blocked-looking body), retries once via `fallback`.
 */
export function withFallback(primary: HtmlFetcher, fallback?: HtmlFetcher): HtmlFetcher {
  return async (url: string): Promise<string> => {
    try {
      const html = await primary(url);
      if (!looksBlocked(html)) return html;
      return fallback ? fallback(url) : html;
    } catch (err) {
      if (fallback && err instanceof FetchBlockedError) return fallback(url);
      throw err;
    }
  };
}

/** FireCrawl-backed fetcher (fallback lane). */
export function firecrawlFetcher(baseUrl: string, apiKey: string | null): HtmlFetcher {
  const client = new FireCrawlClient(baseUrl, apiKey);
  return async (url: string) => {
    const { html } = await client.scrape(url, { formats: ["html"], onlyMainContent: false });
    return html ?? "";
  };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd apps/pipeline && pnpm vitest run src/adapters/listings/html-fetcher.test.ts`
Expected: PASS (4 describe blocks green).

- [ ] **Step 5: Commit**

```bash
git add apps/pipeline/src/adapters/listings/html-fetcher.ts apps/pipeline/src/adapters/listings/html-fetcher.test.ts
git commit -m "feat: html-fetcher with windows-1252 decode + block fallback (phase 1b)"
```

---

## Task 2: `clasificados-adapter.ts` — URL builders + pure parse helpers

**Files:**
- Create: `apps/pipeline/src/adapters/listings/clasificados-adapter.ts`
- Test: `apps/pipeline/src/adapters/listings/clasificados-adapter.test.ts`

- [ ] **Step 1: Write the failing test**

Create `apps/pipeline/src/adapters/listings/clasificados-adapter.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { decodeWindows1252 } from "./html-fetcher";
import {
  resultsUrl,
  detailUrl,
  parseTotal,
  parseResultsPage,
  parseDetail,
} from "./clasificados-adapter";

const here = dirname(fileURLToPath(import.meta.url));
const fx = (name: string) =>
  decodeWindows1252(readFileSync(join(here, "__fixtures__/clasificados", name)));
const RESULTS = fx("udrecomlisting-offset0.html");
const DETAIL = fx("comdetail.html");

describe("url builders", () => {
  it("builds a paginated results url with offset", () => {
    expect(resultsUrl(30)).toBe(
      "https://www.clasificadosonline.com/UDREComListing.asp?RESPueblos=&Category=&LowPrice=&HighPrice=&IncPrecio=&Submit2=Buscar&Area=&offset=30"
    );
  });
  it("builds an absolute detail url", () => {
    expect(detailUrl("4894997")).toBe(
      "https://www.clasificadosonline.com/UDRealEstateComDetail.asp?ID=4894997"
    );
  });
});

describe("parseTotal", () => {
  it("reads the '<n> de <total>' footer", () => {
    expect(parseTotal(RESULTS)).toBe(1110);
  });
  it("returns null when absent", () => {
    expect(parseTotal("<html>no count here</html>")).toBeNull();
  });
});

describe("parseResultsPage", () => {
  it("extracts unique {id,url,title} per commercial-detail anchor in the main paginated grid", () => {
    const items = parseResultsPage(RESULTS);
    expect(items).toHaveLength(30); // matches the "30 de 1110" footer page size
    expect(items[0]).toEqual({
      id: "4869682",
      url: "https://www.clasificadosonline.com/UDRealEstateComDetail.asp?ID=4869682",
      title: "Excelente Oportunidad de inversión!",
    });
    expect(new Set(items.map((i) => i.id)).size).toBe(30); // deduped
  });
  it("returns [] when no anchors match", () => {
    expect(parseResultsPage("<div></div>")).toEqual([]);
  });
});

describe("parseDetail", () => {
  it("builds a ListingRow with price, broker, and composed address", () => {
    const item = {
      id: "4803474",
      url: detailUrl("4803474"),
      title: "Lote Comercial, 6,477 MC en Rexville, Bayamón",
    };
    const row = parseDetail(DETAIL, item);
    expect(row.source).toBe("clasificados");
    expect(row.sourceId).toBe("4803474");
    expect(row.sourceUrl).toBe(item.url);
    expect(row.askingPrice).toBe(325000);
    expect(row.listingTitle).toBe(item.title);
    expect(row.listingAddress).toBe("Lote Comercial, 6,477 MC en Rexville, Bayamón, Puerto Rico");
    expect(row.areaM2Listed).toBe(6477); // "6,477 MC" -> 6477 m²
    expect(row.brokerName).toBe("Ricardo Cofiño y Asociados");
    expect(row.brokerPhone).toBe("(787) 942-3689");
    expect(row.listingStatus).toBe("active");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd apps/pipeline && pnpm vitest run src/adapters/listings/clasificados-adapter.test.ts`
Expected: FAIL — `Cannot find module './clasificados-adapter'`.

- [ ] **Step 3: Write minimal implementation**

Create `apps/pipeline/src/adapters/listings/clasificados-adapter.ts`:

```ts
import { parse, type HTMLElement } from "node-html-parser";
import { parsePrice, type ListingRow } from "./listing-types.js";
import {
  withFallback,
  plainFetchHtml,
  firecrawlFetcher,
  type HtmlFetcher,
} from "./html-fetcher.js";

export const CLASIFICADOS_BASE = "https://www.clasificadosonline.com";
export const CLASIFICADOS_PAGE_SIZE = 30;
export const CLASIFICADOS_MAX_PAGES = 40; // ~1110/30 ≈ 37 pages + margin
export const CLASIFICADOS_MAX_DETAIL_PER_RUN = 200; // bounds detail fetches / politeness

/** Paginated commercial for-sale results URL. */
export function resultsUrl(offset: number): string {
  const qs = new URLSearchParams({
    RESPueblos: "",
    Category: "",
    LowPrice: "",
    HighPrice: "",
    IncPrecio: "",
    Submit2: "Buscar",
    Area: "",
    offset: String(offset),
  });
  return `${CLASIFICADOS_BASE}/UDREComListing.asp?${qs.toString()}`;
}

/** Absolute detail-page URL for a listing id. */
export function detailUrl(id: string): string {
  return `${CLASIFICADOS_BASE}/UDRealEstateComDetail.asp?ID=${id}`;
}

/** Parse the "<shown> de <total>" results-count footer. */
export function parseTotal(html: string): number | null {
  const m = html.match(/(\d[\d,]*)\s+de\s+(\d[\d,]*)/i);
  if (!m) return null;
  const n = Number(m[2].replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
}

export interface ResultItem {
  id: string;
  url: string;
  title: string;
}

/**
 * One entry per commercial-detail title anchor in the main paginated grid
 * (de-duped by id). Uses `a.Tahoma15blacknound`, NOT `a.Ver12nounder` — the
 * latter is a "featured + recommended elsewhere" widget unrelated to `offset`
 * pagination (confirmed: `Tahoma15blacknound` yields exactly 30 matches per
 * page, aligning with the "30 de 1110" footer; see spec Risks section).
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
    items.push({ id, url: detailUrl(id), title: a.text.trim() });
  }
  return items;
}

/** "6,477 MC" (metros cuadrados) in the title -> m². */
function parseAreaMcFromTitle(title: string): number | null {
  const m = title.match(/([\d,]+)\s*MC\b/i);
  if (!m) return null;
  const n = Number(m[1].replace(/,/g, ""));
  return Number.isFinite(n) && n > 0 ? n : null;
}

function parseBroker(root: HTMLElement): { name: string | null; phone: string | null } {
  const card = root.querySelector(".contact-card");
  const text = card ? card.text.replace(/\s+/g, " ").trim() : "";
  const phoneMatch = text.match(/\(\d{3}\)\s?\d{3}-\d{4}/);
  const phone = phoneMatch ? phoneMatch[0] : null;
  const name = text
    ? text.replace(/^.*?↓/, "").replace(/Llamar.*$/, "").replace(/Contacta al vendedor/i, "").trim() || null
    : null;
  return { name, phone };
}

/** Build a full ListingRow from a detail page + its results-list item. */
export function parseDetail(html: string, item: ResultItem): ListingRow {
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
  return {
    source: "clasificados",
    sourceId: item.id,
    sourceUrl: item.url,
    askingPrice: parsePrice(priceText),
    listingTitle: item.title || null,
    listingAddress: item.title ? `${item.title}, Puerto Rico` : null,
    areaM2Listed: parseAreaMcFromTitle(item.title),
    brokerName: broker.name,
    brokerPhone: broker.phone,
    listingStatus: "active",
    raw: {
      id: item.id,
      title: item.title,
      priceText,
      brokerName: broker.name,
      brokerPhone: broker.phone,
    },
  };
}

export interface FetchOpts {
  knownIds: Set<string>;
  maxDetailFetches: number;
  maxPages: number;
}

export type FetchErrorHandler = (url: string, err: unknown) => void;

export class ClasificadosAdapter {
  constructor(
    private readonly fetchHtml: HtmlFetcher,
    private readonly delayMs = 1000,
    private readonly onFetchError: FetchErrorHandler = () => {},
  ) {}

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

    const fresh = collected
      .filter((it) => !opts.knownIds.has(it.id))
      .slice(0, opts.maxDetailFetches);

    const rows: ListingRow[] = [];
    for (const it of fresh) {
      try {
        const html = await this.fetchHtml(it.url);
        rows.push(parseDetail(html, it));
      } catch (err) {
        this.onFetchError(it.url, err); // one bad listing skips, run continues
      }
      await this.sleep();
    }
    return rows;
  }

  private sleep(): Promise<void> {
    return this.delayMs > 0
      ? new Promise((r) => setTimeout(r, this.delayMs))
      : Promise.resolve();
  }
}

/** Production fetcher: plain fetch, FireCrawl fallback when FIRECRAWL_BASE_URL is set. */
export function defaultClasificadosFetcher(): HtmlFetcher {
  const base = process.env.FIRECRAWL_BASE_URL;
  const fallback = base ? firecrawlFetcher(base, process.env.FIRECRAWL_API_KEY ?? null) : undefined;
  return withFallback(plainFetchHtml, fallback);
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd apps/pipeline && pnpm vitest run src/adapters/listings/clasificados-adapter.test.ts`
Expected: PASS (url builders, parseTotal, parseResultsPage, parseDetail).

- [ ] **Step 5: Commit**

```bash
git add apps/pipeline/src/adapters/listings/clasificados-adapter.ts apps/pipeline/src/adapters/listings/clasificados-adapter.test.ts
git commit -m "feat: Clasificados parse helpers + URL builders (phase 1b)"
```

---

## Task 3: `ClasificadosAdapter.fetchListings` — pagination, skip-known, cap

**Files:**
- Modify: `apps/pipeline/src/adapters/listings/clasificados-adapter.test.ts` (add a describe block)

- [ ] **Step 1: Write the failing test**

Append to `apps/pipeline/src/adapters/listings/clasificados-adapter.test.ts`:

```ts
import { vi } from "vitest";
import { ClasificadosAdapter, CLASIFICADOS_PAGE_SIZE } from "./clasificados-adapter";

// Real ids are always numeric (e.g. 4869682) — keep synthetic ids numeric too so
// they exercise the same `(\d+)` capture the production code uses on real hrefs.
const anchor = (id: string, muni: string) =>
  `<a class="Tahoma15blacknound" href="/UDRealEstateComDetail.asp?ID=${id}">Titulo ${id}, ${muni}</a>`;

const resultsHtml = (ids: [string, string][], total: number) =>
  `<html><body>${ids.map(([id, m]) => anchor(id, m)).join("")}<span>1 de ${total}</span></body></html>`;

const detailHtml = (price: string) =>
  `<html><body><span class="arial16Black">Precio <strong>${price}</strong></span></body></html>`;

describe("ClasificadosAdapter.fetchListings", () => {
  it("enumerates, skips known ids, caps detail fetches, and enriches only new ids", async () => {
    const pageHtml = resultsHtml([["111", "Bayamón"], ["222", "Ponce"], ["333", "Caguas"]], 3);
    const fetchHtml = vi.fn(async (url: string) => {
      if (url.includes("UDREComListing.asp")) return pageHtml; // total=3 -> single page
      if (url.includes("ID=111")) return detailHtml("$100,000");
      if (url.includes("ID=333")) return detailHtml("$200,000");
      throw new Error(`unexpected url ${url}`);
    });
    const adapter = new ClasificadosAdapter(fetchHtml, 0); // no delay in tests

    const rows = await adapter.fetchListings({
      knownIds: new Set(["222"]), // 222 already stored -> skipped
      maxDetailFetches: 5,
      maxPages: 10,
    });

    // enumerated 111,222,333; 222 skipped -> detail fetched for 111 and 333 only
    expect(rows.map((r) => r.sourceId)).toEqual(["111", "333"]);
    expect(rows[0].askingPrice).toBe(100000);
    expect(rows[1].askingPrice).toBe(200000);
    // one results fetch (total=3 stops pagination) + two detail fetches
    expect(fetchHtml).toHaveBeenCalledTimes(3);
    expect(fetchHtml).not.toHaveBeenCalledWith(expect.stringContaining("ID=222"));
  });

  it("honors maxDetailFetches cap", async () => {
    const pageHtml = resultsHtml([["111", "X"], ["222", "Y"], ["333", "Z"]], 3);
    const fetchHtml = vi.fn(async (url: string) =>
      url.includes("UDREComListing.asp") ? pageHtml : detailHtml("$50,000"),
    );
    const adapter = new ClasificadosAdapter(fetchHtml, 0);
    const rows = await adapter.fetchListings({ knownIds: new Set(), maxDetailFetches: 2, maxPages: 10 });
    expect(rows.map((r) => r.sourceId)).toEqual(["111", "222"]); // capped at 2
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
    await adapter.fetchListings({ knownIds: new Set(), maxDetailFetches: 0, maxPages: 10 });
    expect(seenOffsets).toEqual([0, CLASIFICADOS_PAGE_SIZE]); // 0 then 30, then stop (30+30>=60)
  });

  it("skips a listing whose detail fetch fails, keeps the rest, and reports the failure", async () => {
    const pageHtml = resultsHtml([["111", "X"], ["222", "Y"], ["333", "Z"]], 3);
    const fetchHtml = vi.fn(async (url: string) => {
      if (url.includes("UDREComListing.asp")) return pageHtml;
      if (url.includes("ID=222")) throw new Error("network blip");
      return detailHtml("$10,000");
    });
    const errors: Array<{ url: string; err: unknown }> = [];
    const adapter = new ClasificadosAdapter(fetchHtml, 0, (url, err) => errors.push({ url, err }));

    const rows = await adapter.fetchListings({ knownIds: new Set(), maxDetailFetches: 10, maxPages: 10 });

    // 222's detail fetch threw -> skipped; 111 and 333 still came back
    expect(rows.map((r) => r.sourceId)).toEqual(["111", "333"]);
    expect(errors).toHaveLength(1);
    expect(errors[0].url).toContain("ID=222");
    expect(errors[0].err).toBeInstanceOf(Error);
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

    const rows = await adapter.fetchListings({ knownIds: new Set(), maxDetailFetches: 10, maxPages: 10 });

    // page 0's one item was still detail-enriched despite page 1 failing
    expect(rows.map((r) => r.sourceId)).toEqual(["111"]);
    expect(errors).toHaveLength(1);
    expect(errors[0].url).toContain("UDREComListing.asp");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd apps/pipeline && pnpm vitest run src/adapters/listings/clasificados-adapter.test.ts`
Expected: The new `ClasificadosAdapter.fetchListings` block — some cases already pass (the class exists from Task 2), but the offset-pagination case must pass too. If any fail, fix the class in `clasificados-adapter.ts` (the implementation in Task 2 already satisfies these). Expected end state after Step 3: PASS.

- [ ] **Step 3: Verify implementation covers it**

The `ClasificadosAdapter` written in Task 2 already implements pagination/skip/cap. If the offset test fails because pagination doesn't stop, confirm the stop condition matches: `if (total !== null && offset + CLASIFICADOS_PAGE_SIZE >= total) break;`. No new code should be required.

- [ ] **Step 4: Run test to verify it passes**

Run: `cd apps/pipeline && pnpm vitest run src/adapters/listings/clasificados-adapter.test.ts`
Expected: PASS (all describe blocks).

- [ ] **Step 5: Commit**

```bash
git add apps/pipeline/src/adapters/listings/clasificados-adapter.test.ts
git commit -m "test: ClasificadosAdapter pagination, skip-known, cap (phase 1b)"
```

---

## Task 4: `scrape.clasificados` Trigger.dev task

**Files:**
- Create: `apps/pipeline/src/trigger/callable/scrape-clasificados.ts`

- [ ] **Step 1: Write the task**

Create `apps/pipeline/src/trigger/callable/scrape-clasificados.ts`:

```ts
import { task, logger } from "@trigger.dev/sdk";
import { sql } from "drizzle-orm";
import { db } from "@cw/db";
import { listings } from "@cw/db/schema";
import {
  ClasificadosAdapter,
  defaultClasificadosFetcher,
  CLASIFICADOS_MAX_DETAIL_PER_RUN,
  CLASIFICADOS_MAX_PAGES,
} from "../../adapters/listings/clasificados-adapter.js";
import { slowRetry } from "../retry-policies.js";

export const scrapeClasificados = task({
  id: "scrape.clasificados",
  retry: slowRetry,
  maxDuration: 600, // enumeration pages + capped detail fetches, ~1s apart
  run: async () => {
    // Skip ids already stored so we only spend detail fetches on new listings.
    const existing = await db
      .selectDistinct({ sourceId: listings.sourceId })
      .from(listings)
      .where(sql`${listings.source} = 'clasificados'`);
    const knownIds = new Set(existing.map((r) => r.sourceId));
    logger.log(`clasificados: ${knownIds.size} ids already stored`);

    const adapter = new ClasificadosAdapter(defaultClasificadosFetcher(), undefined, (url, err) =>
      logger.warn(`clasificados: fetch failed, skipping`, { url, err: String(err) })
    );
    const rows = await adapter.fetchListings({
      knownIds,
      maxDetailFetches: CLASIFICADOS_MAX_DETAIL_PER_RUN,
      maxPages: CLASIFICADOS_MAX_PAGES,
    });
    logger.log(`clasificados: ${rows.length} new listings enriched`);

    const now = new Date();
    let upserted = 0;
    for (const r of rows) {
      if (!r.sourceId || !r.sourceUrl) continue;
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
    return { source: "clasificados", upserted };
  },
});
```

- [ ] **Step 2: Typecheck**

Run: `pnpm --filter @cw/pipeline typecheck`
Expected: PASS (no type errors). If `selectDistinct` shape differs, adjust to `.select({ sourceId: listings.sourceId })` + dedupe in JS.

- [ ] **Step 3: Commit**

```bash
git add apps/pipeline/src/trigger/callable/scrape-clasificados.ts
git commit -m "feat: scrape.clasificados Trigger.dev task (phase 1b)"
```

---

## Task 5: Wire into the weekly-market schedule

**Files:**
- Modify: `apps/pipeline/src/trigger/scheduled/weekly-market.ts`

- [ ] **Step 1: Add the import**

At the end of the import block (after the `scrapeCrexiApify` import on line ~10), add:

```ts
import { scrapeClasificados } from "../callable/scrape-clasificados.js";
```

- [ ] **Step 2: Trigger it in the weekly run (free → every week)**

In the `run` body, immediately AFTER the Crexi block (the `if (dayOfMonth <= 7) { … }` that calls `scrapeCrexiApify`) and BEFORE the `matchListingToParcel.triggerAndWait(...)` call, insert:

```ts
      // Clasificados commercial (free plain-fetch lane) — runs every week.
      await scrapeClasificados.triggerAndWait(undefined, { idempotencyKey: `clasificados-${day}` });
```

- [ ] **Step 3: Typecheck**

Run: `pnpm --filter @cw/pipeline typecheck`
Expected: PASS.

- [ ] **Step 4: Confirm the schedule budget test still passes**

Run: `cd apps/pipeline && pnpm vitest run src/trigger/schedule-budget.test.ts`
Expected: PASS — still 8 files in `scheduled/` (the new task is in `callable/`).

- [ ] **Step 5: Commit**

```bash
git add apps/pipeline/src/trigger/scheduled/weekly-market.ts
git commit -m "feat: wire scrape.clasificados into weekly-market (phase 1b)"
```

---

## Task 6: `verify-clasificados.ts` operator script

**Files:**
- Create: `apps/pipeline/scripts/verify-clasificados.ts`

- [ ] **Step 1: Write the script**

Create `apps/pipeline/scripts/verify-clasificados.ts`:

```ts
// apps/pipeline/scripts/verify-clasificados.ts
//
// Operator end-to-end verify (Phase 1B): runs the REAL Clasificados adapter against
// the live site (small maxDetailFetches), upserts into the PRODUCTION `listings`
// table via @cw/db — the same code path scrape.clasificados uses — and prints what
// landed. Confirms cloud reachability + the full path before the schedule relies on it.
//
// Usage (from repo root):
//   pnpm --filter @cw/scraper exec tsx "<absolute path to this file>"
// Requires DATABASE_URL in the workspace-root .env. Cost: $0 (free source).

import { config } from "dotenv";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
config({ path: resolve(__dirname, "../../../.env") });

const { sql, eq } = await import("drizzle-orm");
const { db } = await import("@cw/db");
const { listings } = await import("@cw/db/schema");
const { ClasificadosAdapter, defaultClasificadosFetcher, CLASIFICADOS_MAX_PAGES } = await import(
  "../src/adapters/listings/clasificados-adapter.js"
);

await db.execute(sql`select 1`);
console.error("Production DB connection OK.");

const VERIFY_MAX_DETAIL = 8; // small, quick verify

const existing = await db
  .selectDistinct({ sourceId: listings.sourceId })
  .from(listings)
  .where(sql`${listings.source} = 'clasificados'`);
const knownIds = new Set(existing.map((r) => r.sourceId));
console.error(`Existing clasificados ids: ${knownIds.size}`);

const adapter = new ClasificadosAdapter(defaultClasificadosFetcher(), undefined, (url, err) =>
  console.error(`clasificados: fetch failed, skipping: ${url}`, err)
);
const rows = await adapter.fetchListings({
  knownIds,
  maxDetailFetches: VERIFY_MAX_DETAIL,
  maxPages: CLASIFICADOS_MAX_PAGES,
});
console.error(`Enriched ${rows.length} new listings.`);

const now = new Date();
let upserted = 0;
for (const r of rows) {
  if (!r.sourceId || !r.sourceUrl) continue;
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
console.error(`Upserted ${upserted} clasificados listings into production Supabase.`);

const [{ c }] = await db
  .select({ c: sql<number>`count(*)::int` })
  .from(listings)
  .where(eq(listings.source, "clasificados"));
console.error(`Total 'clasificados' listings now in DB: ${c}`);

const sample = await db
  .select({ title: listings.listingTitle, price: listings.askingPrice, address: listings.listingAddress })
  .from(listings)
  .where(eq(listings.source, "clasificados"))
  .limit(8);
console.error("Sample landed:");
for (const s of sample) {
  console.error(`  - ${s.title ?? "(no title)"} | $${s.price ?? "?"} | ${s.address ?? ""}`);
}

process.exit(0);
```

- [ ] **Step 2: Typecheck**

Run: `pnpm --filter @cw/pipeline typecheck`
Expected: PASS.

- [ ] **Step 3: Commit**

```bash
git add apps/pipeline/scripts/verify-clasificados.ts
git commit -m "chore: verify-clasificados operator E2E script (phase 1b)"
```

---

## Task 7: Full verification + draft PR

- [ ] **Step 1: Run the whole pipeline test suite**

Run: `pnpm --filter @cw/pipeline test`
Expected: PASS, including the new `html-fetcher` and `clasificados-adapter` suites and the unchanged `schedule-budget` (8/10).

- [ ] **Step 2: Typecheck the package**

Run: `pnpm --filter @cw/pipeline typecheck`
Expected: no errors.

- [ ] **Step 3: (Operator-assisted) live verify — OPTIONAL before merge**

Run: `pnpm --filter @cw/scraper exec tsx "$(pwd)/apps/pipeline/scripts/verify-clasificados.ts"`
Expected: prints "Production DB connection OK.", enriches up to 8 new listings, upserts them, prints a sample with real prices/addresses. This confirms Trigger.dev-cloud-equivalent reachability + the full path. (If it prints 0 enriched because all sampled ids are already stored, that's still a pass — reachability confirmed.)

- [ ] **Step 4: Push and open a draft PR**

```bash
git push -u origin feat/listings-phase-1b-clasificados
gh pr create --draft --title "Listings Phase 1B: Clasificados commercial listings (Lane A, plain fetch)" \
  --body "$(cat <<'EOF'
## Summary
Adds Clasificados Online commercial-for-sale listings as a second real-estate source (Lane A), feeding the existing parcel-viability pipeline.

- Plain `fetch` + windows-1252 decode in Trigger.dev **cloud** (no Mac-mini/FireCrawl dependency; FireCrawl fallback wired if a block is detected).
- Two-step: enumerate ids from paginated `UDREComListing.asp?…&offset=N`, then fetch `UDRealEstateComDetail.asp?ID=` for price/broker/area — **bounded** (skip stored ids + `CLASIFICADOS_MAX_DETAIL_PER_RUN` cap).
- New callable `scrape.clasificados` wired **weekly** into `cron.weekly-market` (**0 new schedules** → stays 8/10 free-tier).
- Reuses `ListingRow`, `parsePrice`, the `listings` upsert, and existing `match.listing-to-parcel`.

Spec: `docs/superpowers/specs/2026-07-01-phase-1b-clasificados-design.md`
Plan: `docs/superpowers/plans/2026-07-01-phase-1b-clasificados.md`

## Test plan
- [x] Unit: `html-fetcher` (decode, block-fallback), `clasificados-adapter` (parseTotal, parseResultsPage, parseDetail, pagination/skip/cap) — fixture-based, no network.
- [x] `pnpm --filter @cw/pipeline typecheck` and full `test` green.
- [ ] Operator live verify (`verify-clasificados.ts`) confirms cloud reachability + real rows in prod `listings`.
- [ ] After merge: `trigger deploy`; confirm first weekly run lands clasificados rows + matches.
EOF
)"
```

Expected: draft PR created on `feat/listings-phase-1b-clasificados`.

- [ ] **Step 5: Report the PR URL** and stop for review (CI green + operator approval before merge).

---

## Self-Review

**Spec coverage:**
- "plain fetch in cloud + windows-1252 + FireCrawl fallback" → Task 1 (`html-fetcher`: `plainFetchHtml`, `decodeWindows1252`, `withFallback`, `firecrawlFetcher`).
- "enumerate results (offset/30, total 1110) → `a.Tahoma15blacknound`" → Task 2 (`resultsUrl`, `parseTotal`, `parseResultsPage`).
- "detail-only price + broker + area" → Task 2 (`parseDetail`: `span.arial16Black strong`, `.contact-card`, `N MC`).
- "bounded two-step (skip known + cap)" → Task 2/3 (`fetchListings` + tests).
- "cloud task, upsert (source,sourceId), 0 new schedules" → Task 4 + Task 5 (wired into existing `cron.weekly-market`; budget test unchanged).
- "existing matcher consumes rows" → Task 5 ordering (before `matchListingToParcel`) + composed `listingAddress`.
- "operator live verify / cloud reachability" → Task 6 + Task 7 Step 3.

**Placeholder scan:** All code blocks are complete and their expected values were computed from the committed fixtures (`parseTotal`→1110, `parseResultsPage`→30 with first id 4869682 "Excelente Oportunidad de inversión!", `parseDetail`→price 325000 / broker "Ricardo Cofiño y Asociados" / phone "(787) 942-3689"). No TBD/TODO.

**Correction 1 (2026-07-01, during Task 2 implementation):** the original `parseResultsPage` values above (`a.Ver12nounder`, 20 items, first id 4894997) were wrong — traced to a loose unscoped regex in the spike's manual verification that accidentally counted unrelated same-page links. Corrected to `a.Tahoma15blacknound` / 30 items / first id 4869682, cross-checked against the `"30 de 1110"` footer. See the spec's Risks section for the full account. The synthetic `ClasificadosAdapter.fetchListings` test fixtures (Task 3) were also updated to use numeric ids (matching the production `(\d+)` capture) instead of letter ids.

**Correction 2 (2026-07-01, code-quality review of Task 2/3):** the original `fetchListings` had no error isolation — a single failed fetch anywhere in either loop propagated out and discarded all already-collected/enriched rows, contradicting the spec's own "Error handling" section ("one bad fetch ≠ dead run"). Fixed by wrapping both loops in try/catch with an injectable `onFetchError` hook (defaults to a no-op so the adapter itself never needs `console.*`, per this repo's no-console.log convention): a results-page failure stops further pagination but proceeds to detail-enrich whatever was already collected; a detail-page failure skips just that listing. Task 4 and Task 6 (below) now wire `logger.warn` / `console.error` through the hook respectively, so failures are visible without violating the adapter's own logging discipline. Two new tests cover both branches.

**Type consistency:** `HtmlFetcher` (Task 1) is the injected type in `ClasificadosAdapter` (Task 2) and produced by `defaultClasificadosFetcher`. `ListingRow` (from `listing-types.ts`) is produced by `parseDetail` and consumed by the Task 4 upsert (field names match `scrape-crexi-apify.ts`). `parsePrice` is imported from `listing-types.js`. Constants `CLASIFICADOS_MAX_DETAIL_PER_RUN` / `CLASIFICADOS_MAX_PAGES` defined in Task 2 are used in Tasks 4 and 6. Relative imports use `.js` (NodeNext).

**Known follow-ons (out of scope):** residential/land categories; price-refresh / delisting detection for stored ids; street-level address enrichment for tighter matching.
