import { describe, it, expect, vi } from "vitest";
import {
  decodeWindows1252,
  looksBlocked,
  withFallback,
  plainFetchHtml,
  FetchBlockedError,
  type HtmlFetcher,
} from "./html-fetcher";

describe("decodeWindows1252", () => {
  it("decodes windows-1252 bytes (ñ, í) to UTF-8 string", () => {
    // 0xF3 = ó in windows-1252
    const bytes = new Uint8Array([0x42, 0x61, 0x79, 0x61, 0x6d, 0xf3, 0x6e]); // "Bayamón"
    expect(decodeWindows1252(bytes.buffer)).toBe("Bayamón");
  });
});

describe("plainFetchHtml", () => {
  it("aborts instead of hanging forever when a request exceeds the timeout", async () => {
    const fetchMock = vi.fn((_url: string | URL | Request, init?: RequestInit) => {
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          reject(new Error("The operation was aborted"));
        });
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    await expect(plainFetchHtml("http://example.com", 20)).rejects.toThrow();

    vi.unstubAllGlobals();
  }, 1000);
});

describe("looksBlocked", () => {
  it("flags tiny bodies and challenge markers, passes real content", () => {
    expect(looksBlocked("")).toBe(true);
    expect(looksBlocked("Just a moment... cf-browser-verification " + "x".repeat(600))).toBe(true);
    expect(looksBlocked("<html>" + "x".repeat(600) + "</html>")).toBe(false);
  });
});

describe("withFallback", () => {
  it("returns primary result when not blocked", async () => {
    const primary: HtmlFetcher = vi.fn().mockResolvedValue("<html>" + "x".repeat(600) + "</html>");
    const fallback: HtmlFetcher = vi.fn();
    const fetcher = withFallback(primary, fallback);
    expect(await fetcher("http://x")).toContain("<html>");
    expect(fallback).not.toHaveBeenCalled();
  });

  it("uses fallback when primary throws FetchBlockedError", async () => {
    const primary: HtmlFetcher = vi.fn().mockRejectedValue(new FetchBlockedError(403, "http://x"));
    const fallback: HtmlFetcher = vi.fn().mockResolvedValue("FALLBACK");
    const fetcher = withFallback(primary, fallback);
    expect(await fetcher("http://x")).toBe("FALLBACK");
    expect(fallback).toHaveBeenCalledWith("http://x");
  });

  it("uses fallback when primary returns a blocked-looking body", async () => {
    const primary: HtmlFetcher = vi.fn().mockResolvedValue("");
    const fallback: HtmlFetcher = vi.fn().mockResolvedValue("FALLBACK");
    expect(await withFallback(primary, fallback)("http://x")).toBe("FALLBACK");
  });

  it("rethrows when blocked and no fallback configured", async () => {
    const primary: HtmlFetcher = vi.fn().mockRejectedValue(new FetchBlockedError(403, "http://x"));
    await expect(withFallback(primary)("http://x")).rejects.toBeInstanceOf(FetchBlockedError);
  });
});
