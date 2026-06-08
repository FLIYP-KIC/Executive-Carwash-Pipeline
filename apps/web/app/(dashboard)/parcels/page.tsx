import { Suspense } from "react";
import { createClient } from "@/lib/supabase";
import { parseFilters } from "@/lib/parcel-filters";
import { ParcelsTable, type ParcelRow } from "@/components/parcels/parcels-table";
import { ParcelMap } from "@/components/parcels/parcel-map";
import { FilterPanel } from "@/components/parcels/filter-panel";
import { ScoringReference } from "@/components/parcels/scoring-reference";

type FC = GeoJSON.FeatureCollection;

interface ParcelProps {
  catastro: string;
  municipio_code: string;
  lot_tier: string;
  area_acres: number | null;
  zoning_code: string;
  assessed_per_m2: number | null;
  tax_status: string | null;
  composite_score: number | null;
  lot_score: number | null;
  traffic_score: number | null;
  demographics_score: number | null;
  competition_score: number | null;
  availability_score: number | null;
  has_active_listing: boolean;
  occupancy_status: string | null;
  occupancy_confidence: number | null;
}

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

  const [parcelsRes, competitorsRes, trafficRes] = await Promise.all([
    supabase.rpc("parcels_geojson", {
      p_municipios: f.municipios,
      p_lot_tiers: f.lotTiers,
      p_zoning: f.zoning,
      p_min_composite: f.minComposite,
      p_max_composite: f.maxComposite,
      p_has_listing: f.hasListing,
      p_tax_delinquent: f.taxDelinquent,
      p_hide_developed: f.hideDeveloped,
    }),
    supabase.rpc("competitors_geojson", { p_bbox_only: false }),
    supabase.rpc("traffic_geojson"),
  ]);

  if (parcelsRes.error) throw new Error(parcelsRes.error.message);

  const parcels = (parcelsRes.data as unknown as FC) ?? { type: "FeatureCollection", features: [] };
  const competitors = (competitorsRes.data as unknown as FC) ?? { type: "FeatureCollection", features: [] };
  const traffic = (trafficRes.data as unknown as FC) ?? { type: "FeatureCollection", features: [] };

  const rows: ParcelRow[] = parcels.features.map((feat) => {
    const p = feat.properties as unknown as ParcelProps;
    return {
      catastro: p.catastro,
      municipio_code: p.municipio_code,
      lot_tier: p.lot_tier,
      area_acres: Number(p.area_acres ?? 0),
      zoning_code: p.zoning_code,
      composite_score: p.composite_score,
      lot_score: p.lot_score,
      traffic_score: p.traffic_score,
      demographics_score: p.demographics_score,
      competition_score: p.competition_score,
      availability_score: p.availability_score,
      assessed_per_m2: p.assessed_per_m2 != null ? Number(p.assessed_per_m2) : null,
      has_active_listing: Boolean(p.has_active_listing),
      tax_status: p.tax_status,
      occupancy_status: p.occupancy_status ?? null,
    };
  });

  return (
    <div className="space-y-6">
      <ParcelMap parcels={parcels} competitors={competitors} traffic={traffic} />
      <ParcelsTable rows={rows} />
    </div>
  );
}

export default function ParcelsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <section aria-labelledby="parcels-h">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 id="parcels-h" className="text-2xl font-semibold tracking-tight">
            Parcels
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Filter and sort to organize candidates. Click a parcel (map or row) for detail.
          </p>
        </div>
        <ScoringReference />
      </div>

      <div className="mt-6 flex flex-col gap-6 md:flex-row">
        <Suspense fallback={null}>
          <FilterPanel />
        </Suspense>
        <div className="min-w-0 flex-1">
          <Suspense
            fallback={<p className="text-sm text-muted-foreground">Loading parcels…</p>}
          >
            <ParcelsContent searchParams={searchParams} />
          </Suspense>
        </div>
      </div>
    </section>
  );
}
