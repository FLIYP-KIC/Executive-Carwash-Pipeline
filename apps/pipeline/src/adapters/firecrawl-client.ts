export interface ScrapeOptions {
  formats?: ("markdown" | "html" | "links" | "screenshot")[];
  onlyMainContent?: boolean;
  waitFor?: number;
  timeout?: number;
}

export interface ScrapeResult {
  markdown?: string;
  html?: string;
  links?: string[];
  metadata: Record<string, unknown>;
}

interface FireCrawlScrapeResponse {
  success: boolean;
  data?: {
    markdown?: string;
    html?: string;
    links?: string[];
    metadata: Record<string, unknown>;
  };
  error?: string;
}

export class FireCrawlClient {
  constructor(
    private readonly baseUrl: string,
    private readonly apiKey: string | null
  ) {}

  async scrape(url: string, options: ScrapeOptions = {}): Promise<ScrapeResult> {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (this.apiKey) {
      headers.Authorization = `Bearer ${this.apiKey}`;
    }

    const res = await fetch(`${this.baseUrl}/v1/scrape`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        url,
        formats: options.formats ?? ["markdown"],
        onlyMainContent: options.onlyMainContent ?? true,
        waitFor: options.waitFor,
        timeout: options.timeout ?? 30000,
      }),
    });

    if (!res.ok) {
      throw new Error(`FireCrawl HTTP ${res.status}`);
    }

    const data = (await res.json()) as FireCrawlScrapeResponse;
    if (!data.success || !data.data) {
      throw new Error(`FireCrawl error: ${data.error ?? "unknown"}`);
    }

    return {
      markdown: data.data.markdown,
      html: data.data.html,
      links: data.data.links,
      metadata: data.data.metadata,
    };
  }
}
