import { Suspense } from "react";
import { createClient } from "@/lib/supabase";
import { parseFilters } from "@/lib/parcel-filters";
import { ParcelsTable, type ParcelRow } from "@/components/parcels/parcels-table";

async function ParcelsContent({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const usp = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) {
    if (typeof v === "string") usp.set(k, v);
  }
  const f = parseFilters(usp);

  const supabase = createClient();

  // Fetch parcels with their most recent score
  const { data: parcels, error } = await supabase
    .from("parcels")
    .select(
      "catastro, municipio_code, lot_tier, area_acres, zoning_code, assessed_per_m2, tax_status"
    )
    .eq("is_active", true)
    .order("catastro");

  if (error) throw new Error(error.message);

  // Fetch latest score per parcel
  const { data: scores } = await supabase
    .from("scores")
    .select("catastro, composite_score, has_active_listing, scored_at")
    .order("scored_at", { ascending: false });

  // Build latest score map (first entry per catastro = most recent)
  const latestScore = new Map<string, { composite_score: number; has_active_listing: boolean }>();
  for (const s of scores ?? []) {
    if (!latestScore.has(s.catastro)) {
      latestScore.set(s.catastro, {
        composite_score: s.composite_score,
        has_active_listing: s.has_active_listing,
      });
    }
  }

  let rows: ParcelRow[] = (parcels ?? []).map((p) => {
    const s = latestScore.get(p.catastro);
    return {
      catastro: p.catastro,
      municipio_code: p.municipio_code,
      lot_tier: p.lot_tier,
      area_acres: Number(p.area_acres ?? 0),
      zoning_code: p.zoning_code,
      composite_score: s?.composite_score ?? null,
      assessed_per_m2: p.assessed_per_m2 != null ? Number(p.assessed_per_m2) : null,
      has_active_listing: Boolean(s?.has_active_listing),
      tax_status: p.tax_status,
    };
  });

  // Apply filters
  if (f.municipios.length) rows = rows.filter((r) => f.municipios.includes(r.municipio_code));
  if (f.lotTiers.length) rows = rows.filter((r) => f.lotTiers.includes(r.lot_tier));
  if (f.zoning.length) rows = rows.filter((r) => f.zoning.includes(r.zoning_code));
  if (f.taxDelinquent) rows = rows.filter((r) => r.tax_status === "delinquent");
  if (f.hasListing) rows = rows.filter((r) => r.has_active_listing);
  rows = rows.filter(
    (r) =>
      (r.composite_score ?? 0) >= f.minComposite &&
      (r.composite_score ?? 0) <= f.maxComposite
  );

  return <ParcelsTable rows={rows} />;
}

export default function ParcelsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <section aria-labelledby="parcels-h">
      <h1 id="parcels-h" className="text-2xl font-semibold tracking-tight">
        Parcels
      </h1>
      <p className="mt-1 text-sm text-muted-foreground">
        Filterable shortlist candidates. Click a row to open the detail view.
      </p>
      <div className="mt-6">
        <Suspense fallback={<p className="text-sm text-muted-foreground">Loading parcels…</p>}>
          <ParcelsContent searchParams={searchParams} />
        </Suspense>
      </div>
    </section>
  );
}
