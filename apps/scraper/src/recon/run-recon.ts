// apps/scraper/src/recon/run-recon.ts
import "dotenv/config";
import { writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { validateSources } from "./sources";
import { classifyRenderType } from "./classify";
import { renderMethodCard } from "./method-card";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FIRECRAWL = process.env.FIRECRAWL_BASE_URL ?? "http://localhost:3002";
const RECON_DIR = path.resolve(__dirname, "../../recon");
const FIXTURES_DIR = path.resolve(__dirname, "../../fixtures");

// TODO: Pinned Chrome version should be rotated/parameterised over time to avoid bot-detection fingerprinting.
const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";

const FirecrawlResponseSchema = z.object({ data: z.object({ html: z.string() }).optional() });

async function rawFetch(url: string): Promise<string> {
  try {
    const res = await fetch(url, { headers: { "user-agent": UA }, signal: AbortSignal.timeout(15_000) });
    if (!res.ok) {
      console.error(`rawFetch ${url} -> HTTP ${res.status}`);
      return "";
    }
    return await res.text();
  } catch (err) {
    console.error(`rawFetch failed for ${url}:`, err instanceof Error ? err.message : err);
    return "";
  }
}

async function firecrawlRender(url: string): Promise<string> {
  try {
    const res = await fetch(`${FIRECRAWL}/v1/scrape`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ url, formats: ["html"], onlyMainContent: false, waitFor: 4000, timeout: 30000 }),
      signal: AbortSignal.timeout(35_000),
    });
    if (!res.ok) return "";
    const parsed = FirecrawlResponseSchema.safeParse(await res.json());
    if (!parsed.success) {
      console.error(`firecrawlRender unexpected response for ${url}`);
      return "";
    }
    return parsed.data.data?.html ?? "";
  } catch (err) {
    console.error(`firecrawlRender failed for ${url}:`, err instanceof Error ? err.message : err);
    return "";
  }
}

async function main(): Promise<void> {
  const sources = validateSources();
  await mkdir(RECON_DIR, { recursive: true });
  await mkdir(FIXTURES_DIR, { recursive: true });

  for (const src of sources) {
    console.error(`recon: ${src.key} …`);
    const [rawHtml, renderedHtml] = await Promise.all([rawFetch(src.searchUrl), firecrawlRender(src.searchUrl)]);
    const classify = classifyRenderType({ rawHtml, renderedHtml, cardSelectors: src.cardSelectors });
    const card = renderMethodCard({
      source: src.label,
      searchUrl: src.searchUrl,
      observedAt: new Date().toISOString(),
      classify,
    });

    const fixtureDir = path.join(FIXTURES_DIR, src.key);
    await mkdir(fixtureDir, { recursive: true });
    await writeFile(path.join(fixtureDir, "raw.html"), rawHtml);
    await writeFile(path.join(fixtureDir, "rendered.html"), renderedHtml);
    await writeFile(path.join(RECON_DIR, `${src.key}.md`), card);

    console.error(`  -> ${classify.renderType} (raw=${classify.rawCardCount}, rendered=${classify.renderedCardCount})`);
  }
  console.error(`Done. Cards in apps/scraper/recon/, fixtures in apps/scraper/fixtures/.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
