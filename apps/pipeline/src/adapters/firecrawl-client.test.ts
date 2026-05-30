import { describe, it, expect, vi } from "vitest";
import { FireCrawlClient } from "./firecrawl-client";

describe("FireCrawlClient", () => {
  it("POSTs to the configured FireCrawl /scrape endpoint", async () => {
    const fakeResponse = {
      success: true,
      data: {
        markdown: "# Hello",
        html: "<h1>Hello</h1>",
        metadata: { title: "Hello", sourceURL: "https://example.com" },
      },
    };

    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(JSON.stringify(fakeResponse), { status: 200 })
      );

    const client = new FireCrawlClient("http://localhost:3002", null);
    const result = await client.scrape("https://example.com", {
      formats: ["markdown", "html"],
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.markdown).toBe("# Hello");
    expect(result.html).toBe("<h1>Hello</h1>");
  });

  it("throws when FireCrawl returns success=false", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({ success: false, error: "Site blocked" }),
        { status: 200 }
      )
    );

    const client = new FireCrawlClient("http://localhost:3002", null);
    await expect(client.scrape("https://example.com")).rejects.toThrow(
      /Site blocked/
    );
  });

  it("map() returns links from the /map endpoint", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({ success: true, links: ["https://x.pr/a", "https://x.pr/b"] }),
        { status: 200 }
      )
    );
    const client = new FireCrawlClient("http://localhost:3002", null);
    const links = await client.map("https://x.pr");
    expect(links).toEqual(["https://x.pr/a", "https://x.pr/b"]);
  });

  it("includes auth header when API key provided", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({ success: true, data: { markdown: "x", metadata: {} } }),
        { status: 200 }
      )
    );

    const client = new FireCrawlClient("http://localhost:3002", "secret");
    await client.scrape("https://example.com");

    const init = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect((init.headers as Record<string, string>).Authorization).toBe(
      "Bearer secret"
    );
  });
});
