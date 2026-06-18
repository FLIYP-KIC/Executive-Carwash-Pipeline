// apps/scraper/src/recon/classify.ts
import { parse } from "node-html-parser";

export type RenderType = "server_html" | "client_spa" | "blocked_or_login";

export interface ClassifyInput {
  rawHtml: string; // body from a plain fetch (no JS)
  renderedHtml: string; // body after FireCrawl renders JS
  cardSelectors: string[]; // candidate listing-card selectors to probe
}

export interface ClassifyResult {
  renderType: RenderType;
  rawCardCount: number;
  renderedCardCount: number;
  matchedSelector: string | null;
}

export function bestSelector(html: string, selectors: string[]): { count: number; selector: string | null } {
  if (!html) return { count: 0, selector: null };
  const root = parse(html);
  let best: { count: number; selector: string | null } = { count: 0, selector: null };
  for (const sel of selectors) {
    let n = 0;
    try {
      n = root.querySelectorAll(sel).length;
    } catch {
      n = 0; // node-html-parser doesn't support every CSS feature; skip unsupported selectors
    }
    if (n > best.count) best = { count: n, selector: sel };
  }
  return best;
}

export function classifyRenderType(input: ClassifyInput): ClassifyResult {
  const raw = bestSelector(input.rawHtml, input.cardSelectors);
  const rendered = bestSelector(input.renderedHtml, input.cardSelectors);

  let renderType: RenderType;
  if (raw.count > 0) renderType = "server_html";
  else if (rendered.count > 0) renderType = "client_spa";
  else renderType = "blocked_or_login";

  return {
    renderType,
    rawCardCount: raw.count,
    renderedCardCount: rendered.count,
    matchedSelector: raw.selector ?? rendered.selector,
  };
}
