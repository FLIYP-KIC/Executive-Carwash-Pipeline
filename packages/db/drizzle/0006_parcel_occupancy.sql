-- Parcel occupancy filter — tables, indexes, coverage function. Apply via Supabase MCP.

CREATE TABLE IF NOT EXISTS "osm_buildings" (
  "id" bigserial PRIMARY KEY,
  "municipio_code" text NOT NULL,
  "osm_id" text NOT NULL,
  "geom" geometry(MultiPolygon, 4326) NOT NULL,
  "tags" jsonb NOT NULL,
  "fetched_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "osm_buildings_municipio_osm_unique" UNIQUE ("municipio_code", "osm_id")
);
CREATE INDEX IF NOT EXISTS "osm_buildings_geom_gix" ON "osm_buildings" USING gist ("geom");
CREATE INDEX IF NOT EXISTS "osm_buildings_municipio_idx" ON "osm_buildings" ("municipio_code");

CREATE TABLE IF NOT EXISTS "parcel_occupancy" (
  "catastro" text PRIMARY KEY REFERENCES "parcels"("catastro"),
  "building_coverage_pct" numeric(5,2),
  "building_count" integer,
  "largest_building_m2" numeric(12,2),
  "has_nearby_business" boolean,
  "osm_building_data_available" boolean NOT NULL DEFAULT false,
  "occupancy_status" text,
  "confidence" numeric(3,2),
  "evidence" jsonb,
  "computed_at" timestamptz,
  "override_status" text,
  "override_note" text,
  "override_by" text,
  "override_at" timestamptz
);

ALTER TABLE "parcel_occupancy" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "parcel_occupancy_read" ON "parcel_occupancy";
CREATE POLICY "parcel_occupancy_read" ON "parcel_occupancy" FOR SELECT USING (true);
DROP POLICY IF EXISTS "parcel_occupancy_write" ON "parcel_occupancy";
CREATE POLICY "parcel_occupancy_write" ON "parcel_occupancy" FOR ALL USING (true) WITH CHECK (true);

CREATE OR REPLACE FUNCTION public.parcel_building_stats(p_municipio text)
RETURNS TABLE (
  catastro text,
  coverage_pct numeric,
  building_count int,
  largest_building_m2 numeric
) LANGUAGE sql STABLE AS $$
  SELECT
    p.catastro,
    LEAST(100, ROUND(
      (100.0 * COALESCE(SUM(ST_Area(ST_Intersection(p.geom, b.geom)::geography)), 0)
      / NULLIF(ST_Area(p.geom::geography), 0))::numeric, 2)) AS coverage_pct,
    COUNT(b.id)::int AS building_count,
    COALESCE(ROUND(MAX(ST_Area(ST_Intersection(p.geom, b.geom)::geography))::numeric, 2), 0) AS largest_building_m2
  FROM public.parcels p
  LEFT JOIN public.osm_buildings b
    ON b.municipio_code = p.municipio_code AND ST_Intersects(p.geom, b.geom)
  WHERE p.municipio_code = p_municipio AND p.is_active
  GROUP BY p.catastro, p.geom;
$$;
GRANT EXECUTE ON FUNCTION public.parcel_building_stats(text) TO anon, authenticated, service_role;
