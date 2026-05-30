import { parsePdf, extractAuctionRows } from "../pdf-parser";
import type { AuctionRow } from "./auction-types";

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
    return extractAuctionRows(text).map(
      (r): AuctionRow => ({
        source: "crim_subastas",
        sourceUrl: this.cfg.pdfUrl!,
        auctionType: "tax_sale",
        auctionDate: r.auctionDate,
        minimumBid: r.minimumBid,
        detailsText: null,
        catastroHint: r.catastro,
        raw: r,
      })
    );
  }
}
