import { parse } from "node-html-parser";
import type { AuctionRow } from "./auction-types";

export type HtmlFetcher = () => Promise<string>;

const SITE = "https://www.pridco.pr.gov/available-properties/";

const defaultFetch: HtmlFetcher = async () => {
  const res = await fetch(SITE);
  if (!res.ok) throw new Error(`PRIDCO fetch failed: ${res.status}`);
  return res.text();
};

// Placeholder selectors — verified against live DOM in Task 68 smoke.
export class PridcoAdapter {
  constructor(private readonly fetchHtml: HtmlFetcher = defaultFetch) {}

  async fetchAuctions(): Promise<AuctionRow[]> {
    const html = await this.fetchHtml();
    const root = parse(html ?? "");
    const rows: AuctionRow[] = [];
    for (const card of root.querySelectorAll(".property-item")) {
      const href = card.querySelector("a")?.getAttribute("href");
      if (!href) continue;
      const title = card.querySelector(".title")?.text?.trim() ?? null;
      const location = card.querySelector(".location")?.text?.trim() ?? null;
      rows.push({
        source: "pridco",
        sourceUrl: href.startsWith("http") ? href : `https://www.pridco.pr.gov${href}`,
        auctionType: "gov_surplus",
        auctionDate: null,
        minimumBid: null,
        detailsText: [title, location].filter(Boolean).join(" — ") || null,
        catastroHint: null, // PRIDCO sites carry no catastro → matched by address
        raw: { html: card.toString() },
      });
    }
    return rows;
  }
}
