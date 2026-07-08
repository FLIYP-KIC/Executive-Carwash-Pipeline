import { FireCrawlClient } from "../firecrawl-client.js";

/** Returns decoded UTF-8 HTML for a URL. Injectable so tests never hit the network. */
export type HtmlFetcher = (url: string) => Promise<string>;

const BROWSER_HEADERS: Record<string, string> = {
  "User-Agent":
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
  "Accept-Language": "en-US,en;q=0.9,es;q=0.8",
};

/** Thrown when a fetch looks blocked (non-2xx) so callers can trigger a fallback. */
export class FetchBlockedError extends Error {
  constructor(public readonly status: number, public readonly url: string) {
    super(`Blocked fetching ${url} (HTTP ${status})`);
    this.name = "FetchBlockedError";
  }
}

/** Clasificados is legacy ISO-8859-1/windows-1252; decode bytes before parsing. */
export function decodeWindows1252(buf: ArrayBuffer | Uint8Array): string {
  return new TextDecoder("windows-1252").decode(buf);
}

/** Default per-request cap; legacy server-rendered sites can hang without ever erroring. */
const DEFAULT_FETCH_TIMEOUT_MS = 15_000;

/** Plain fetch + windows-1252 decode. Throws FetchBlockedError on non-2xx. */
export async function plainFetchHtml(url: string, timeoutMs: number = DEFAULT_FETCH_TIMEOUT_MS): Promise<string> {
  const res = await fetch(url, {
    headers: BROWSER_HEADERS,
    redirect: "follow",
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new FetchBlockedError(res.status, url);
  return decodeWindows1252(await res.arrayBuffer());
}

/** True when a body looks like a challenge / empty shell rather than real content. */
export function looksBlocked(html: string): boolean {
  const trimmed = html.trim();
  if (trimmed.length < 500) return true;
  return /just a moment|cf-browser-verification|attention required|enable javascript/i.test(trimmed);
}

/**
 * Builds a fetcher that tries `primary` and, on a block signal (thrown
 * FetchBlockedError or a blocked-looking body), retries once via `fallback`.
 */
export function withFallback(primary: HtmlFetcher, fallback?: HtmlFetcher): HtmlFetcher {
  return async (url: string): Promise<string> => {
    try {
      const html = await primary(url);
      if (!looksBlocked(html)) return html;
      return fallback ? fallback(url) : html;
    } catch (err) {
      if (fallback && err instanceof FetchBlockedError) return fallback(url);
      throw err;
    }
  };
}

/** FireCrawl-backed fetcher (fallback lane). */
export function firecrawlFetcher(baseUrl: string, apiKey: string | null): HtmlFetcher {
  const client = new FireCrawlClient(baseUrl, apiKey);
  return async (url: string) => {
    const { html } = await client.scrape(url, { formats: ["html"], onlyMainContent: false });
    return html ?? "";
  };
}
