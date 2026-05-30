import { task, logger } from "@trigger.dev/sdk";
import { MunicipioPayload, parsePayload } from "../../shared/payload-schemas";
import { db } from "@cw/db";
import { potSources } from "@cw/db/schema";
import { getMunicipioByCode } from "@cw/config";
import { FireCrawlClient } from "../../adapters/firecrawl-client";
import { PotDiscovery } from "../../adapters/pot/pot-discovery";
import { firecrawlQueue } from "../queues";
import { slowRetry } from "../retry-policies";

// Municipal site roots per municipio (verified in Task 68 smoke).
// Missing entries are skipped — fill in as each site is confirmed.
const MUNI_SITES: Record<string, string> = {
  CAROLINA: "https://www.carolina.pr.gov",
  CAGUAS: "https://www.caguas.gov.pr",
  DORADO: "https://www.doradopr.gov",
};

export const discoverPotMunicipio = task({
  id: "discover.pot-municipio",
  queue: firecrawlQueue,
  retry: slowRetry,
  run: async (rawPayload: unknown) => {
    const payload = parsePayload(MunicipioPayload, rawPayload, "discover.pot-municipio");
    const municipio = getMunicipioByCode(payload.municipioCode);
    if (!municipio) throw new Error(`Unknown municipio '${payload.municipioCode}'`);
    const site = MUNI_SITES[municipio.code];
    if (!site) {
      logger.warn(`No site configured for ${municipio.code} — skipping POT discovery`);
      return { found: 0, skipped: true };
    }

    const baseUrl = process.env.FIRECRAWL_BASE_URL;
    if (!baseUrl) throw new Error("FIRECRAWL_BASE_URL is not configured");
    const fc = new FireCrawlClient(baseUrl, process.env.FIRECRAWL_API_KEY ?? null);
    const disc = new PotDiscovery((s) => fc.map(s));

    const urls = await disc.discover(site);
    let found = 0;
    for (const url of urls) {
      await db
        .insert(potSources)
        .values({
          municipioCode: municipio.code,
          url,
          sourceType: url.endsWith(".pdf") ? "pdf" : "html",
          isActive: true,
        })
        .onConflictDoNothing({ target: [potSources.municipioCode, potSources.url] });
      found++;
    }
    logger.log(`POT discovery: ${found} candidates for ${municipio.code}`);
    return { found, skipped: false };
  },
});
