// apps/scraper/src/recon/method-card.test.ts
import { describe, it, expect } from "vitest";
import { renderMethodCard } from "./method-card";

describe("renderMethodCard", () => {
  it("renders a markdown card with the recommended strategy for the render type", () => {
    const md = renderMethodCard({
      source: "Crexi",
      searchUrl: "https://www.crexi.com/properties",
      observedAt: "2026-06-18T12:00:00.000Z",
      classify: { renderType: "client_spa", rawCardCount: 0, renderedCardCount: 24, matchedSelector: ".property-tile" },
    });
    expect(md).toContain("# Recon — Crexi");
    expect(md).toContain("client_spa");
    expect(md).toContain("S2"); // SPA -> XHR intercept strategy
    expect(md).toContain(".property-tile");
    expect(md).toContain("2026-06-18T12:00:00.000Z");
  });

  it("maps server_html to S1 and blocked to S3", () => {
    const s1 = renderMethodCard({
      source: "Clasificados",
      searchUrl: "https://x",
      observedAt: "t",
      classify: { renderType: "server_html", rawCardCount: 40, renderedCardCount: 40, matchedSelector: "tr" },
    });
    expect(s1).toContain("S1");
    const s3 = renderMethodCard({
      source: "FB",
      searchUrl: "https://x",
      observedAt: "t",
      classify: { renderType: "blocked_or_login", rawCardCount: 0, renderedCardCount: 0, matchedSelector: null },
    });
    expect(s3).toContain("S3");
    expect(s3).toContain("(none found)");
  });
});
