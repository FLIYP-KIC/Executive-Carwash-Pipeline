import { createClient } from "@/lib/supabase";
import { scoringWeights } from "@cw/config";
import { ScoringPreview, type ParcelDims } from "./scoring-preview";

export default async function ScoringPage() {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("scores")
    .select(
      "catastro, composite_score, lot_score, traffic_score, demographics_score, competition_score, availability_score, scored_at"
    )
    .order("scored_at", { ascending: false })
    .limit(2000);
  if (error) throw new Error(error.message);

  const seen = new Set<string>();
  const parcels: ParcelDims[] = [];
  for (const s of data ?? []) {
    if (seen.has(s.catastro)) continue;
    seen.add(s.catastro);
    parcels.push({
      catastro: s.catastro,
      currentComposite: s.composite_score,
      lot: s.lot_score,
      traffic: s.traffic_score,
      demographics: s.demographics_score,
      competition: s.competition_score,
      availability: s.availability_score,
    });
  }

  return (
    <section aria-labelledby="scoring-h">
      <h1 id="scoring-h" className="text-2xl font-semibold tracking-tight">
        Scoring Weights
      </h1>
      <p className="mt-1 text-sm text-muted-foreground">
        Drag the weights to see how parcels re-rank. Preview only — current scoring version is{" "}
        <code>{scoringWeights.scoring_version}</code> ({parcels.length} scored parcels).
      </p>
      <ScoringPreview baseline={scoringWeights.weights} parcels={parcels} />
    </section>
  );
}
