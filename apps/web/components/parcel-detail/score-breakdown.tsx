import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { scoringWeights } from "@cw/config";

export interface ScoreRow {
  composite_score: number | null;
  lot_score: number | null;
  traffic_score: number | null;
  traffic_aadt_max: number | null;
  nearest_highway: string | null;
  demographics_score: number | null;
  pop_3mi: number | null;
  median_hh_income: number | null;
  competition_score: number | null;
  nearest_wash_type: string | null;
  modern_express_2mi: number | null;
  availability_score: number | null;
  has_active_listing: boolean | null;
  is_tax_delinquent: boolean | null;
  scoring_version: string | null;
}

interface DimRow {
  label: string;
  weight: number;
  score: number | null;
  detail: string;
}

export function ScoreBreakdown({ score }: { score: ScoreRow | null }) {
  if (!score) {
    return (
      <Card className="p-5">
        <h2 className="text-lg font-medium">Score breakdown</h2>
        <p className="mt-4 text-sm text-muted-foreground">This parcel has not been scored yet.</p>
      </Card>
    );
  }
  const w = scoringWeights.weights;
  const dims: DimRow[] = [
    { label: "Lot", weight: w.lot, score: score.lot_score, detail: "" },
    {
      label: "Traffic",
      weight: w.traffic,
      score: score.traffic_score,
      detail:
        score.traffic_aadt_max != null
          ? `${score.traffic_aadt_max.toLocaleString()} AADT${score.nearest_highway ? ` · ${score.nearest_highway}` : ""}`
          : score.nearest_highway ?? "",
    },
    {
      label: "Demographics",
      weight: w.demographics,
      score: score.demographics_score,
      detail: [
        score.pop_3mi != null ? `${score.pop_3mi.toLocaleString()} pop (3mi)` : null,
        score.median_hh_income != null
          ? `$${Number(score.median_hh_income).toLocaleString()} median HHI`
          : null,
      ]
        .filter(Boolean)
        .join(" · "),
    },
    {
      label: "Competition",
      weight: w.competition,
      score: score.competition_score,
      detail: [
        score.nearest_wash_type ? `nearest: ${score.nearest_wash_type}` : null,
        score.modern_express_2mi != null ? `${score.modern_express_2mi} express ≤2mi` : null,
      ]
        .filter(Boolean)
        .join(" · "),
    },
    {
      label: "Availability",
      weight: w.availability,
      score: score.availability_score,
      detail:
        [
          score.has_active_listing ? "active listing" : null,
          score.is_tax_delinquent ? "tax delinquent" : null,
        ]
          .filter(Boolean)
          .join(" · ") || "no market signal",
    },
  ];

  return (
    <Card className="p-5">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-medium">Score breakdown</h2>
        <Badge className="text-base">{score.composite_score ?? "—"}</Badge>
      </div>
      <p className="mt-1 text-xs text-muted-foreground">
        Composite · weights v{score.scoring_version ?? scoringWeights.scoring_version}
      </p>
      <ul className="mt-4 space-y-3">
        {dims.map((d) => (
          <li key={d.label}>
            <div className="flex items-center justify-between text-sm">
              <span className="font-medium">
                {d.label}{" "}
                <span className="text-muted-foreground">({Math.round(d.weight * 100)}%)</span>
              </span>
              <span className="tabular-nums">{d.score ?? "—"}</span>
            </div>
            <div className="mt-1 h-1.5 w-full rounded bg-muted">
              <div
                className="h-1.5 rounded bg-primary"
                style={{ width: `${Math.max(0, Math.min(100, d.score ?? 0))}%` }}
              />
            </div>
            {d.detail && <p className="mt-1 text-xs text-muted-foreground">{d.detail}</p>}
          </li>
        ))}
      </ul>
    </Card>
  );
}
