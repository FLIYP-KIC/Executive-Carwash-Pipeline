import { task, logger } from "@trigger.dev/sdk";
import { MunicipioPayload, parsePayload } from "../../shared/payload-schemas";
import { db } from "@cw/db";
import { censusBlockgroups } from "@cw/db/schema";
import { getMunicipioByCode, ACS_BASE_URL, ACS_ALL_VARS, countyFromFips } from "@cw/config";
import { ArcGISClient } from "../../adapters/arcgis-client";
import { CensusAdapter } from "../../adapters/census-adapter";
import { censusQueue } from "../queues";
import { standardRetry } from "../retry-policies";

interface Payload {
  municipioCode: string;
}

interface Result {
  recordsIn: number;
  recordsUpserted: number;
}

export const scrapeCensusDataset = task({
  id: "scrape.census-dataset",
  queue: censusQueue,
  retry: standardRetry,
  run: async (rawPayload: unknown): Promise<Result> => {
    const payload = parsePayload(MunicipioPayload, rawPayload, "scrape.census-dataset");
    const apiKey = process.env.CENSUS_API_KEY;
    const tigerUrl = process.env.CENSUS_TIGERWEB_BG_URL;
    if (!apiKey) throw new Error("CENSUS_API_KEY is not configured");
    if (!tigerUrl) throw new Error("CENSUS_TIGERWEB_BG_URL is not configured");

    const municipio = getMunicipioByCode(payload.municipioCode);
    if (!municipio) throw new Error(`Unknown municipio '${payload.municipioCode}'`);

    const county = countyFromFips(municipio.fips_code);
    const arcgis = new ArcGISClient(tigerUrl);

    const adapter = new CensusAdapter(
      // ACS attribute fetcher
      async () => {
        const url =
          `${ACS_BASE_URL}?get=${ACS_ALL_VARS.join(",")}` +
          `&for=block%20group:*&in=state:72%20county:${county}&key=${apiKey}`;
        const res = await fetch(url);
        if (!res.ok) throw new Error(`ACS fetch failed: ${res.status} ${res.statusText}`);
        return (await res.json()) as string[][];
      },
      // TIGERweb geometry fetcher
      async () =>
        arcgis.queryAll({
          where: `STATE='72' AND COUNTY='${county}'`,
          outFields: "GEOID",
        })
    );

    const rows = await adapter.fetchMunicipio({
      code: municipio.code,
      fips: municipio.fips_code,
    });
    logger.log(`Census returned ${rows.length} block groups`, {
      municipioCode: payload.municipioCode,
      county,
    });

    let upserted = 0;
    const now = new Date();
    for (const r of rows) {
      await db
        .insert(censusBlockgroups)
        .values({
          geoid: r.geoid,
          municipioCode: r.municipioCode,
          geom: r.geom,
          population: r.population,
          households: r.households,
          vehiclesTotal: r.vehiclesTotal,
          medianHhIncome: r.medianHhIncome?.toString(),
          popAge25To74: r.popAge25To74,
          popAge55To74: r.popAge55To74,
          acsVintage: r.acsVintage,
          lastUpdatedAt: now,
        })
        .onConflictDoUpdate({
          target: censusBlockgroups.geoid,
          set: {
            geom: r.geom,
            population: r.population,
            households: r.households,
            vehiclesTotal: r.vehiclesTotal,
            medianHhIncome: r.medianHhIncome?.toString(),
            popAge25To74: r.popAge25To74,
            popAge55To74: r.popAge55To74,
            acsVintage: r.acsVintage,
            lastUpdatedAt: now,
          },
        });
      upserted++;
    }

    return { recordsIn: rows.length, recordsUpserted: upserted };
  },
});
