// apps/scraper/src/recon/classify.test.ts
import { describe, it, expect } from "vitest";
import { classifyRenderType } from "./classify";

const SELECTORS = [".card", "[data-id]"];

describe("classifyRenderType", () => {
  it("returns server_html when cards are present in raw HTML", () => {
    const raw = `<div class="card">a</div><div class="card">b</div>`;
    const r = classifyRenderType({ rawHtml: raw, renderedHtml: raw, cardSelectors: SELECTORS });
    expect(r.renderType).toBe("server_html");
    expect(r.rawCardCount).toBe(2);
    expect(r.matchedSelector).toBe(".card");
  });

  it("returns client_spa when cards appear only after render", () => {
    const r = classifyRenderType({
      rawHtml: `<div id="root"></div>`,
      renderedHtml: `<div class="card">a</div>`,
      cardSelectors: SELECTORS,
    });
    expect(r.renderType).toBe("client_spa");
    expect(r.rawCardCount).toBe(0);
    expect(r.renderedCardCount).toBe(1);
  });

  it("returns blocked_or_login when no cards appear anywhere", () => {
    const r = classifyRenderType({ rawHtml: `<h1>Just a moment</h1>`, renderedHtml: ``, cardSelectors: SELECTORS });
    expect(r.renderType).toBe("blocked_or_login");
    expect(r.matchedSelector).toBeNull();
  });

  it("picks the selector with the most matches", () => {
    const raw = `<div class="card">a</div><span data-id="1"></span><span data-id="2"></span><span data-id="3"></span>`;
    const r = classifyRenderType({ rawHtml: raw, renderedHtml: raw, cardSelectors: SELECTORS });
    expect(r.matchedSelector).toBe("[data-id]");
    expect(r.rawCardCount).toBe(3);
  });
});
