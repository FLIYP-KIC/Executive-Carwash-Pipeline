import { task, logger } from "@trigger.dev/sdk";
import { SourceIdPayload, parsePayload } from "../../shared/payload-schemas";
import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import Anthropic from "@anthropic-ai/sdk";
import { db } from "@cw/db";
import { potSources, potRules } from "@cw/db/schema";
import { FireCrawlClient } from "../../adapters/firecrawl-client";
import { parsePdf } from "../../adapters/pdf-parser";
import { PotExtractor } from "../../adapters/pot/pot-extractor";
import { firecrawlQueue } from "../queues";
import { heavyRetry } from "../retry-policies";

const PROMPT =
  `Extract zoning/overlay rules relevant to commercial car-wash development from this ` +
  `Puerto Rico POT document. Respond ONLY with JSON: ` +
  `{"rules":[{"rule_type":"overlay|use_restriction|setback|other","rule_text":"…"}]}. Document:\n`;

export const extractPotSource = task({
  id: "extract.pot-source",
  queue: firecrawlQueue,
  retry: heavyRetry,
  run: async (rawPayload: unknown) => {
    const payload = parsePayload(SourceIdPayload, rawPayload, "extract.pot-source");
    const id = BigInt(payload.sourceId);
    const [src] = await db.select().from(potSources).where(eq(potSources.id, id));
    if (!src) throw new Error(`pot_source ${payload.sourceId} not found`);

    const baseUrl = process.env.FIRECRAWL_BASE_URL;
    if (!baseUrl) throw new Error("FIRECRAWL_BASE_URL is not configured");
    const fc = new FireCrawlClient(baseUrl, process.env.FIRECRAWL_API_KEY ?? null);

    // Fetch content (PDF → bytes → text; HTML → markdown).
    let text: string;
    if (src.sourceType === "pdf") {
      const res = await fetch(src.url);
      text = await parsePdf(new Uint8Array(await res.arrayBuffer()));
    } else {
      const { markdown } = await fc.scrape(src.url);
      text = markdown ?? "";
    }

    const hash = createHash("sha256").update(text).digest("hex");
    if (src.contentHash === hash) {
      logger.log(`POT source ${payload.sourceId} unchanged — skip extraction`);
      await db.update(potSources).set({ lastFetchedAt: new Date() }).where(eq(potSources.id, id));
      return { extracted: 0, changed: false };
    }

    const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
    const extractor = new PotExtractor(async (doc) => {
      const msg = await anthropic.messages.create({
        model: "claude-haiku-4-5",
        max_tokens: 2000,
        messages: [{ role: "user", content: PROMPT + doc.slice(0, 50000) }],
      });
      const block = msg.content[0];
      return block && block.type === "text" ? block.text : "";
    });

    const rules = await extractor.extract(text);
    const now = new Date();
    for (const r of rules) {
      await db.insert(potRules).values({
        municipioCode: src.municipioCode,
        sourceId: id,
        ruleType: r.ruleType,
        ruleText: r.ruleText,
        extractedAt: now,
      });
    }
    await db.update(potSources)
      .set({ contentHash: hash, lastFetchedAt: now, lastChangedAt: now })
      .where(eq(potSources.id, id));

    logger.log(`POT extract: ${rules.length} rules from source ${payload.sourceId}`);
    return { extracted: rules.length, changed: true };
  },
});
