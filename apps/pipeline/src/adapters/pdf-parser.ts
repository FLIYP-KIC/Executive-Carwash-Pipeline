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
