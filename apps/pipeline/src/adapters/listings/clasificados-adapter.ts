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
