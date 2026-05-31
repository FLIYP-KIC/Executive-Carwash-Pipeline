import Link from "next/link";
import { createClient } from "@/lib/supabase";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

export default async function ShortlistPage() {
  const supabase = createClient();
  const { data: tagRows, error } = await supabase
    .from("parcel_tags")
    .select("catastro, added_by, added_at")
    .eq("tag", "shortlist")
    .order("added_at", { ascending: false });
  if (error) throw new Error(error.message);

  const catastros = (tagRows ?? []).map((t) => t.catastro);
  const byCatastro = new Map((tagRows ?? []).map((t) => [t.catastro, t]));

  const { data: parcels } = catastros.length
    ? await supabase
        .from("parcels")
        .select("catastro, municipio_code, lot_tier, zoning_code, area_acres")
        .in("catastro", catastros)
    : { data: [] };

  return (
    <section aria-labelledby="shortlist-h">
      <h1 id="shortlist-h" className="text-2xl font-semibold tracking-tight">
        Shortlist
      </h1>
      <p className="mt-1 text-sm text-muted-foreground">
        {catastros.length} parcel{catastros.length === 1 ? "" : "s"} flagged for follow-up.
      </p>

      {catastros.length === 0 ? (
        <p className="mt-8 text-sm text-muted-foreground">
          No shortlisted parcels yet. Open a parcel and hit ☆ Shortlist.
        </p>
      ) : (
        <div className="mt-6 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {(parcels ?? []).map((p) => {
            const meta = byCatastro.get(p.catastro);
            return (
              <Link key={p.catastro} href={`/parcels/${p.catastro}`}>
                <Card className="p-4 transition-colors hover:bg-accent">
                  <div className="flex items-center justify-between">
                    <span className="font-medium">{p.catastro}</span>
                    <Badge variant="secondary">{p.municipio_code}</Badge>
                  </div>
                  <p className="mt-2 text-sm text-muted-foreground">
                    {p.lot_tier} · {p.zoning_code} ·{" "}
                    {p.area_acres ? `${Number(p.area_acres).toFixed(2)} ac` : "—"}
                  </p>
                  {meta && (
                    <p className="mt-1 text-xs text-muted-foreground">
                      by {meta.added_by} · {new Date(meta.added_at).toLocaleDateString()}
                    </p>
                  )}
                </Card>
              </Link>
            );
          })}
        </div>
      )}
    </section>
  );
}
