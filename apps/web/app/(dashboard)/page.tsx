import { createClient } from "@/lib/supabase";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

type RollupRow = {
  municipio_code: string;
  name: string;
  priority_tier: string;
  viable_parcel_count: number | null;
  median_composite_score: number | null;
  top_composite_score: number | null;
  competitor_count: number | null;
  aadt_max_corridor: number | null;
  aadt_max_corridor_name: string | null;
  median_assessed_per_m2: number | null;
};

export default async function MunicipiosPage() {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("latest_rollups");
  if (error) throw new Error(error.message);

  const rows = ((data ?? []) as RollupRow[])
    .slice()
    .sort((a, b) => (b.viable_parcel_count ?? 0) - (a.viable_parcel_count ?? 0));

  return (
    <section aria-labelledby="municipios-h">
      <h1 id="municipios-h" className="text-2xl font-semibold tracking-tight">
        Municipios
      </h1>
      <p className="mt-1 text-sm text-muted-foreground">
        {rows.length === 0
          ? "No rollups yet — run score.rollups in the pipeline."
          : `${rows.length} municipios ranked by viable parcel count.`}
      </p>

      <div className="mt-6 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {rows.map((r) => (
          <Card key={r.municipio_code} className="p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-medium">{r.name}</h2>
              <Badge variant={r.priority_tier === "P1" ? "default" : "secondary"}>
                {r.priority_tier}
              </Badge>
            </div>
            <dl className="mt-4 grid grid-cols-2 gap-y-2 text-sm">
              <dt className="text-muted-foreground">Viable parcels</dt>
              <dd className="text-right font-medium">{r.viable_parcel_count ?? "—"}</dd>
              <dt className="text-muted-foreground">Median composite</dt>
              <dd className="text-right font-medium">{r.median_composite_score ?? "—"}</dd>
              <dt className="text-muted-foreground">Top composite</dt>
              <dd className="text-right font-medium">{r.top_composite_score ?? "—"}</dd>
              <dt className="text-muted-foreground">Competitors</dt>
              <dd className="text-right font-medium">{r.competitor_count ?? "—"}</dd>
              <dt className="text-muted-foreground">Top corridor AADT</dt>
              <dd className="text-right font-medium">
                {r.aadt_max_corridor
                  ? `${r.aadt_max_corridor.toLocaleString()} ${r.aadt_max_corridor_name ?? ""}`.trim()
                  : "—"}
              </dd>
            </dl>
          </Card>
        ))}
      </div>
    </section>
  );
}
