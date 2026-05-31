import { createClient } from "@/lib/supabase";
import { DD_STAGES } from "@/lib/dd-stages";
import { DdCard } from "./dd-card";

export default async function DdPage() {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("dd_stages")
    .select("catastro, stage, entered_at, parcels(municipio_code)")
    .is("exited_at", null)
    .order("entered_at", { ascending: false });
  if (error) throw new Error(error.message);

  const byStage = new Map<string, { catastro: string; municipio: string }[]>();
  for (const stage of DD_STAGES) byStage.set(stage, []);
  for (const row of data ?? []) {
    const municipio =
      (row.parcels as { municipio_code: string } | null)?.municipio_code ?? "—";
    const list = byStage.get(row.stage);
    if (list) list.push({ catastro: row.catastro, municipio });
  }

  const total = (data ?? []).length;

  return (
    <section aria-labelledby="dd-h">
      <h1 id="dd-h" className="text-2xl font-semibold tracking-tight">
        DD Pipeline
      </h1>
      <p className="mt-1 text-sm text-muted-foreground">
        {total} parcel{total === 1 ? "" : "s"} in the pipeline. Use a card&apos;s dropdown to move stages.
      </p>

      <div className="mt-6 flex gap-4 overflow-x-auto pb-4">
        {DD_STAGES.map((stage) => {
          const cards = byStage.get(stage) ?? [];
          return (
            <div key={stage} className="w-60 shrink-0">
              <div className="mb-2 flex items-center justify-between">
                <h2 className="text-sm font-semibold">{stage}</h2>
                <span className="text-xs text-muted-foreground">{cards.length}</span>
              </div>
              <div className="space-y-2">
                {cards.map((c) => (
                  <DdCard key={c.catastro} catastro={c.catastro} municipio={c.municipio} stage={stage} />
                ))}
                {cards.length === 0 && (
                  <div className="rounded-md border border-dashed p-3 text-center text-xs text-muted-foreground">
                    empty
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
