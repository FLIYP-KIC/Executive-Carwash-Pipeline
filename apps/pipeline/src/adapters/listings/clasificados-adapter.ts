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
 *
 * `parseNoneClosedTags` is required: the live results page has unmatched
 * closing tags (e.g. a stray `</font>` before `</a></td>` in an adjacent
 * image cell) that otherwise make node-html-parser's default recovery pop
 * the tree all the way back to `<html>`, flattening every card's title
 * anchor to a sibling of the document root instead of a `<td>` descendant —
 * verified against the real fixture: without this option, `closestTd`
 * resolves to null for all 30/30 cards.
 */
export function parseResultsPage(html: string): ResultItem[] {
  const root = parse(html ?? "", { parseNoneClosedTags: true });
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
 * Every real Clasificados page — including legitimately sparse detail pages —
 * carries site chrome referencing clasificadosonline assets or the detail
 * page's own marker classes. A "successful" fetch without ANY of these is a
 * degraded/corrupted response (e.g. a stale CDN error shell that passed
 * looksBlocked's 500-char floor): do not stamp it, so enrichment retries.
 */
function looksLikeDetailPage(html: string): boolean {
  return /arial16Black|contact-card|paramLat=|clasificadosonline/i.test(html);
}

/**
 * Enrich a card-derived row with detail-page data: broker, coordinates, and a
 * detail price that overrides the card price when present. Returns a NEW row;
 * stamps raw.detailFetchedAt so the weekly task knows this id is enriched.
 */
export function enrichFromDetail(row: ListingRow, html: string): ListingRow {
  if (!looksLikeDetailPage(html ?? "")) return row;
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

export interface FetchOpts {
  /** Ids already detail-enriched (raw.detailFetchedAt present) — card-refreshed only. */
  knownDetailIds: Set<string>;
  maxDetailFetches: number;
  maxPages: number;
  /** Optional wall-clock cutoff (epoch ms): stop issuing new fetches past it and
   *  return whatever was collected — partial progress persists via upserts+stamps. */
  deadlineAt?: number;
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
      if (opts.deadlineAt !== undefined && Date.now() >= opts.deadlineAt) break;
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
      if (opts.deadlineAt !== undefined && Date.now() >= opts.deadlineAt) break;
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
