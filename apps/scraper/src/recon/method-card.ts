// apps/scraper/src/recon/method-card.ts
import type { ClassifyResult, RenderType } from "./classify";

export interface MethodCardInput {
  source: string;
  searchUrl: string;
  observedAt: string; // ISO timestamp
  classify: ClassifyResult;
}

const STRATEGY: Record<RenderType, string> = {
  server_html: "S1 — server-HTML (FireCrawl + card-extractor with the selector below)",
  client_spa: "S2 — SPA-XHR/API intercept (Playwright; capture the JSON request the page makes)",
  blocked_or_login: "S3 — authenticated session, OR hard-blocked even from residential (investigate)",
};

const INVESTIGATE: Record<RenderType, string> = {
  server_html: "- [ ] Confirm pagination scheme (query param / next link)\n- [ ] Confirm the final field selectors (price, area, address, broker)\n- [ ] Note polite request interval",
  client_spa: "- [ ] In DevTools → Network, find the JSON/GraphQL request that returns listings\n- [ ] Record method, URL, payload, and the response path to the listing array\n- [ ] Save a sample JSON response as fixtures/<key>/sample.json",
  blocked_or_login: "- [ ] Determine whether a login is required or the IP is blocked\n- [ ] If login: document the auth + session-persistence flow\n- [ ] If blocked: record the block signal (Cloudflare/PerimeterX) and revisit",
};

export function renderMethodCard(input: MethodCardInput): string {
  const c = input.classify;
  return [
    `# Recon — ${input.source}`,
    ``,
    `**Observed:** ${input.observedAt}`,
    `**Search URL:** ${input.searchUrl}`,
    `**Render type:** ${c.renderType}`,
    `**Recommended strategy:** ${STRATEGY[c.renderType]}`,
    `**Best card selector:** ${c.matchedSelector ?? "(none found)"}`,
    `**Cards in raw HTML:** ${c.rawCardCount}`,
    `**Cards in rendered HTML:** ${c.renderedCardCount}`,
    ``,
    `## Investigate / confirm`,
    INVESTIGATE[c.renderType],
    ``,
  ].join("\n");
}
