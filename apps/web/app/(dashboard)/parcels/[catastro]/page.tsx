import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ScoreBreakdown, type ScoreRow } from "@/components/parcel-detail/score-breakdown";
import { OccupancyCard } from "@/components/parcel-detail/occupancy-card";
import { ParcelMiniMap } from "@/components/parcel-detail/parcel-mini-map";
import { NotesThread, type Note } from "@/components/parcel-detail/notes-thread";
import { TagChips } from "@/components/parcel-detail/tag-chips";
import { DdControl } from "@/components/parcel-detail/dd-control";
import { ParcelListingsCard, type ParcelListing } from "@/components/parcel-detail/listings-card";

interface ParcelDetail {
  parcel: {
    catastro: string;
    municipio_code: string;
    lot_tier: string;
    area_m2: number;
    area_acres: number | null;
    zoning_code: string;
    zoning_source: string;
    owner_name: string | null;
    owner_type: string | null;
    assessed_value: number | null;
    assessed_per_m2: number | null;
    tax_status: string | null;
    address_street: string | null;
    geometry: GeoJSON.Geometry;
  };
  score: ScoreRow | null;
  listing_count: number;
  auction_count: number;
}

export default async function ParcelDetailPage({
  params,
}: {
  params: Promise<{ catastro: string }>;
}) {
  const { catastro } = await params;
  const supabase = createClient();
  const { data, error } = await supabase.rpc("parcel_detail", { p_catastro: catastro });
  if (error) throw new Error(error.message);

  const detail = data as unknown as ParcelDetail | null;
  if (!detail || !detail.parcel) notFound();
  const p = detail.parcel;

  const [notesRes, tagsRes, ddRes, occRes, listingsRes] = await Promise.all([
    supabase
      .from("parcel_notes")
      .select("id, author, body, created_at")
      .eq("catastro", catastro)
      .order("created_at", { ascending: false }),
    supabase.from("parcel_tags").select("tag").eq("catastro", catastro),
    supabase
      .from("dd_stages")
      .select("stage, entered_at")
      .eq("catastro", catastro)
      .is("exited_at", null)
      .order("entered_at", { ascending: false })
      .limit(1),
    supabase
      .from("parcel_occupancy")
      .select(
        "occupancy_status, override_status, confidence, building_coverage_pct, building_count, has_nearby_business"
      )
      .eq("catastro", catastro)
      .maybeSingle(),
    supabase
      .from("listings")
      .select(
        "id, source, listing_title, source_url, asking_price, broker_name, broker_phone, match_confidence, listing_status, last_seen_at"
      )
      .eq("matched_catastro", catastro)
      .eq("listing_status", "active")
      .order("last_seen_at", { ascending: false }),
  ]);
  const notes = (notesRes.data ?? []) as Note[];
  const tags = (tagsRes.data ?? []).map((t) => t.tag);
  const currentStage = ddRes.data?.[0]?.stage ?? null;
  const occ = occRes.data ?? null;
  const parcelListings = (listingsRes.data ?? []) as ParcelListing[];

  const fmt = (n: number | null | undefined, prefix = "") =>
    n == null ? "—" : `${prefix}${Number(n).toLocaleString()}`;

  return (
    <section aria-labelledby="detail-h" className="max-w-5xl">
      <Link href="/parcels" className="text-sm text-muted-foreground hover:underline">
        ← Back to parcels
      </Link>
      <div className="mt-2 flex items-center justify-between">
        <h1 id="detail-h" className="text-2xl font-semibold tracking-tight">
          {p.catastro}
        </h1>
        <Badge variant="secondary">{p.municipio_code}</Badge>
      </div>

      <div className="mt-6 grid gap-6 md:grid-cols-2">
        <div className="space-y-6">
          <Card className="p-5">
            <h2 className="text-lg font-medium">Parcel</h2>
            <dl className="mt-4 grid grid-cols-2 gap-y-2 text-sm">
              <dt className="text-muted-foreground">Address</dt>
              <dd className="text-right">{p.address_street ?? "—"}</dd>
              <dt className="text-muted-foreground">Lot tier</dt>
              <dd className="text-right">{p.lot_tier}</dd>
              <dt className="text-muted-foreground">Area</dt>
              <dd className="text-right">
                {p.area_acres ? `${Number(p.area_acres).toFixed(2)} ac` : "—"}
              </dd>
              <dt className="text-muted-foreground">Zoning</dt>
              <dd className="text-right">
                {p.zoning_code} <span className="text-muted-foreground">({p.zoning_source})</span>
              </dd>
              <dt className="text-muted-foreground">Owner</dt>
              <dd className="text-right">
                {p.owner_name ?? "—"}
                {p.owner_type ? ` (${p.owner_type})` : ""}
              </dd>
              <dt className="text-muted-foreground">Assessed value</dt>
              <dd className="text-right">{fmt(p.assessed_value, "$")}</dd>
              <dt className="text-muted-foreground">Assessed $/m²</dt>
              <dd className="text-right">{fmt(p.assessed_per_m2, "$")}</dd>
              <dt className="text-muted-foreground">Tax status</dt>
              <dd className="text-right">{p.tax_status ?? "—"}</dd>
              <dt className="text-muted-foreground">Listings / auctions</dt>
              <dd className="text-right">
                {detail.listing_count} / {detail.auction_count}
              </dd>
            </dl>
          </Card>
          <ParcelMiniMap geometry={p.geometry} />
        </div>

        <div className="space-y-6">
          <ScoreBreakdown score={detail.score} />
          <OccupancyCard
            catastro={p.catastro}
            effectiveStatus={occ?.override_status ?? occ?.occupancy_status ?? null}
            isOverride={Boolean(occ?.override_status)}
            confidence={occ?.confidence ?? null}
            coveragePct={occ?.building_coverage_pct ?? null}
            buildingCount={occ?.building_count ?? null}
            hasNearbyBusiness={occ?.has_nearby_business ?? null}
          />
          <ParcelListingsCard listings={parcelListings} />
        </div>
      </div>

      <div className="mt-6 grid gap-6 md:grid-cols-2">
        <div className="space-y-6">
          <TagChips catastro={p.catastro} tags={tags} />
          <DdControl catastro={p.catastro} currentStage={currentStage} />
        </div>
        <NotesThread catastro={p.catastro} notes={notes} />
      </div>
    </section>
  );
}
