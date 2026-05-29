import { parse } from "node-html-parser";
import { parsePrice, parseAreaM2, type ListingRow } from "./listing-types";

/**
 * CSS selectors for one listing source. These are verified against the live
 * DOM during the Phase 1D smoke test (Task 61) — each source gets its real
 * selectors then. Until then they are best-guess placeholders.
 */
export interface CardSelectors {
  card: string; // selector for each listing card/placard
  idAttr: string; // attribute on the card holding the source id
  link: string; // anchor whose href is the listing url
  title?: string;
  price?: string;
  address?: string;
  area?: string;
  broker?: string;
}

export interface ExtractConfig {
  source: string;
  base: string; // absolute base for relative hrefs
  selectors: CardSelectors;
}

export function extractListings(html: string, cfg: ExtractConfig): ListingRow[] {
  const root = parse(html ?? "");
  const s = cfg.selectors;
  const rows: ListingRow[] = [];
  for (const card of root.querySelectorAll(s.card)) {
    const id = card.getAttribute(s.idAttr);
    const link = card.querySelector(s.link);
    const href = link?.getAttribute("href") ?? null;
    if (!id || !href) continue;
    rows.push({
      source: cfg.source,
      sourceId: id,
      sourceUrl: href.startsWith("http") ? href : `${cfg.base}${href}`,
      askingPrice: s.price ? parsePrice(card.querySelector(s.price)?.text) : null,
      listingTitle: s.title ? card.querySelector(s.title)?.text?.trim() ?? null : null,
      listingAddress: s.address ? card.querySelector(s.address)?.text?.trim() ?? null : null,
      areaM2Listed: s.area ? parseAreaM2(card.querySelector(s.area)?.text) : null,
      brokerName: s.broker ? card.querySelector(s.broker)?.text?.trim() ?? null : null,
      brokerPhone: null,
      listingStatus: "active",
      raw: { html: card.toString() },
    });
  }
  return rows;
}
