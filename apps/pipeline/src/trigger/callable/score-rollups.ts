import { task, logger } from "@trigger.dev/sdk";
import { sql } from "drizzle-orm";
import { db } from "@cw/db";
import { municipioRollups } from "@cw/db/schema";
import { municipios, scoringWeights } from "@cw/config";
import { standardRetry } from "../retry-policies";

interface RollupRow {
  viable: number;
  median_per_m2: string | null;
  pct_tight: string | null;
  pct_standard: string | null;
  pct_generous: string | null;
  pop_avg: number | null;
  income_avg: string | null;
  median_composite: number | null;
  top_composite: number | null;
}

async function rows<T>(query: Promise<unknown>): Promise<T[]> {
  return (await query) as unknown as T[];
}

export const scoreRollups = task({
  id: "score.rollups",
  retry: standardRetry,
  run: async () => {
    const version = scoringWeights.scoring_version;
    const now = new Date();
    let written = 0;

    for (const m of municipios) {
      // Latest score per parcel for this municipio + this version.
      const result = await rows<RollupRow>(db.execute(sql`
        WITH latest AS (
          SELECT DISTINCT ON (s.catastro) s.*, p.lot_tier, p.assessed_per_m2, p.municipio_code
          FROM scores s
          JOIN parcels p ON p.catastro = s.catastro
          WHERE s.scoring_version = ${version} AND p.municipio_code = ${m.code}
          ORDER BY s.catastro, s.scored_at DESC
        )
        SELECT
          COUNT(*)::int AS viable,
          percentile_cont(0.5) WITHIN GROUP (ORDER BY assessed_per_m2) AS median_per_m2,
          (100.0 * COUNT(*) FILTER (WHERE lot_tier='tight') / NULLIF(COUNT(*),0)) AS pct_tight,
          (100.0 * COUNT(*) FILTER (WHERE lot_tier='standard') / NULLIF(COUNT(*),0)) AS pct_standard,
          (100.0 * COUNT(*) FILTER (WHERE lot_tier='generous') / NULLIF(COUNT(*),0)) AS pct_generous,
          AVG(pop_3mi)::int AS pop_avg,
          AVG(median_hh_income) AS income_avg,
          percentile_cont(0.5) WITHIN GROUP (ORDER BY composite_score)::int AS median_composite,
          MAX(composite_score) AS top_composite
        FROM latest
      `));
      const r = result[0];
      if (!r || r.viable === 0) continue;

      await db.insert(municipioRollups).values({
        municipioCode: m.code,
        scoringVersion: version,
        computedAt: now,
        viableParcelCount: r.viable,
        medianAssessedPerM2: r.median_per_m2,
        pctLotTierTight: r.pct_tight,
        pctLotTierStandard: r.pct_standard,
        pctLotTierGenerous: r.pct_generous,
        pop3miAvg: r.pop_avg,
        medianHhIncomeAvg: r.income_avg,
        medianCompositeScore: r.median_composite,
        topCompositeScore: r.top_composite,
        attractivenessScore: r.median_composite, // v0.1.0: municipio attractiveness == median composite
      });
      written++;
    }

    logger.log(`Wrote ${written} municipio rollups`, { version });
    return { written, version };
  },
});
