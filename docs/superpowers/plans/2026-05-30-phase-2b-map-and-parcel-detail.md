# Phase 2B — Map & Parcel Detail Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a MapLibre map to `/parcels` (synced to the same filters as the table), give the parcels table sortable dimension-score columns so parcels can be organized by any score, and build the Parcel Detail page (`/parcels/[catastro]`) with a mini-map and full 5-dimension score breakdown — all read-only.

**Architecture:** Three Postgres RPCs (`parcels_geojson`, `competitors_geojson`, `traffic_geojson`) return `ST_AsGeoJSON` FeatureCollections; a fourth (`parcel_detail`) returns one parcel + its latest score. The `/parcels` page is refactored to fetch parcels through `parcels_geojson` (one source of truth) and render both the table and a `ParcelMap` client component from it. MapLibre renders parcels as a polygon layer color-ramped on `composite_score`, with togglable competitor and traffic layers. No tile server — GeoJSON-direct (Phase 2 spec P2-D1). Basemap is key-free OSM raster (documented MapTiler upgrade path).

**Tech Stack:** Next.js 15 + React 19, TypeScript 5.6, `@supabase/supabase-js`, MapLibre GL JS, TanStack Table, shadcn/ui, Vitest, Playwright. Reuses `@cw/config` + `@cw/types`.

**Spec references:**
- Phase 2 spec: [`2026-05-30-phase-2-dashboard.md`](../specs/2026-05-30-phase-2-dashboard.md) (§3.4 map, §5 views 2–3, §6 RPCs, §7 phase 2B)
- Tracker: [`PHASE-2-TRACKER.md`](../PHASE-2-TRACKER.md)
- Base spec data model: [`2026-05-19-parcel-pipeline-and-dashboard-design.md`](../specs/2026-05-19-parcel-pipeline-and-dashboard-design.md) (§8)

**Predecessor:** Phase 2A complete & merged to main. `apps/web` runs; passcode auth + RLS + `latest_rollups()` RPC live. Parcels table (`components/parcels/parcels-table.tsx`) + `lib/parcel-filters.ts` + `lib/supabase.ts` + generated `lib/database.types.ts` all exist.

**Working directory:** `/Users/foleyfamily/Documents/Projects/Claude OS/Car Wash/car-wash-platform/` (the git repo).

**Supabase:** project `wymsyrwcixndfcvtzerp`. Apply RPCs via the Supabase **MCP** (`apply_migration`); regenerate types via MCP (`generate_typescript_types`). RLS is `USING (true)`; new RPCs are `SECURITY INVOKER`.

---

## File Structure

This plan creates / modifies:

```
car-wash-platform/
├── packages/db/drizzle/
│   └── 0003_phase2b_map_rpcs.sql        NEW — record of the 4 map/detail RPCs
└── apps/web/
    ├── package.json                      MODIFY — add maplibre-gl
    ├── lib/
    │   ├── database.types.ts             REGENERATE — adds 4 RPC signatures
    │   ├── score-color.ts                NEW + .test.ts — composite→color ramp (TDD)
    │   └── map-style.ts                  NEW — key-free OSM raster basemap style
    ├── components/
    │   ├── parcels/
    │   │   ├── parcels-table.tsx          MODIFY — add 5 dimension-score columns
    │   │   └── parcel-map.tsx            NEW — MapLibre client component
    │   └── parcel-detail/
    │       ├── score-breakdown.tsx       NEW — 5-dimension panel
    │       └── parcel-mini-map.tsx       NEW — single-parcel MapLibre view
    └── app/(dashboard)/parcels/
        ├── page.tsx                       MODIFY — fetch via parcels_geojson; table + map
        └── [catastro]/page.tsx           NEW — parcel detail view (view 3)
```

**Conventions** (from 2A + web rules): kebab-case files, PascalCase components, RSC by default + `"use client"` only where the map/table need it, server components fetch via Supabase RPC, pure helpers have a `.test.ts` sibling, Tailwind v4 tokens, compositor-friendly map interactions.

---

## Pre-Implementation Checklist

- [ ] On branch `phase-2b-dashboard` (already created from main): `git branch --show-current`
- [ ] `pnpm install` clean; `pnpm -r typecheck` + `pnpm -r test` green (105 tests)
- [ ] `apps/web/.env.local` present with `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `DASHBOARD_PASSCODE`
- [ ] DORADO has data: `latest_rollups()` returns 183 viable parcels (verified 2A)
- [ ] Supabase MCP reachable (`list_tables` on `wymsyrwcixndfcvtzerp` works)

---

## Task B1: `parcels_geojson` RPC

Returns a GeoJSON FeatureCollection of active parcels (polygon geometry) each carrying its latest score + the 5 dimension scores in properties. Accepts the same filters as the table so map + table stay in sync. This becomes the single source of truth for the `/parcels` page.

**Files:**
- Create: `packages/db/drizzle/0003_phase2b_map_rpcs.sql` (record)
- Apply via Supabase MCP `apply_migration` (name: `phase2b_parcels_geojson`)

- [ ] **Step 1: Apply the RPC via Supabase MCP**

Apply this migration (MCP `apply_migration`, project `wymsyrwcixndfcvtzerp`):

```sql
CREATE OR REPLACE FUNCTION public.parcels_geojson(
  p_municipios text[] DEFAULT '{}',
  p_lot_tiers text[] DEFAULT '{}',
  p_zoning text[] DEFAULT '{}',
  p_min_composite int DEFAULT 0,
  p_max_composite int DEFAULT 100,
  p_has_listing boolean DEFAULT false,
  p_tax_delinquent boolean DEFAULT false
)
RETURNS json LANGUAGE sql SECURITY INVOKER STABLE AS $$
  WITH latest AS (
    SELECT DISTINCT ON (catastro)
      catastro, composite_score, lot_score, traffic_score, demographics_score,
      competition_score, availability_score, has_active_listing, scored_at
    FROM public.scores
    ORDER BY catastro, scored_at DESC
  )
  SELECT json_build_object(
    'type', 'FeatureCollection',
    'features', COALESCE(json_agg(json_build_object(
      'type', 'Feature',
      'geometry', ST_AsGeoJSON(p.geom)::json,
      'properties', json_build_object(
        'catastro', p.catastro,
        'municipio_code', p.municipio_code,
        'lot_tier', p.lot_tier,
        'area_acres', p.area_acres,
        'zoning_code', p.zoning_code,
        'assessed_per_m2', p.assessed_per_m2,
        'tax_status', p.tax_status,
        'composite_score', l.composite_score,
        'lot_score', l.lot_score,
        'traffic_score', l.traffic_score,
        'demographics_score', l.demographics_score,
        'competition_score', l.competition_score,
        'availability_score', l.availability_score,
        'has_active_listing', COALESCE(l.has_active_listing, false)
      )
    )), '[]'::json)
  )
  FROM public.parcels p
  LEFT JOIN latest l ON l.catastro = p.catastro
  WHERE p.is_active
    AND (cardinality(p_municipios) = 0 OR p.municipio_code = ANY(p_municipios))
    AND (cardinality(p_lot_tiers) = 0 OR p.lot_tier = ANY(p_lot_tiers))
    AND (cardinality(p_zoning) = 0 OR p.zoning_code = ANY(p_zoning))
    AND (NOT p_tax_delinquent OR p.tax_status = 'delinquent')
    AND (NOT p_has_listing OR COALESCE(l.has_active_listing, false))
    AND COALESCE(l.composite_score, 0) BETWEEN p_min_composite AND p_max_composite;
$$;

GRANT EXECUTE ON FUNCTION public.parcels_geojson(text[], text[], text[], int, int, boolean, boolean) TO anon, authenticated;
```

- [ ] **Step 2: Verify it returns features**

Run (MCP `execute_sql`):
```sql
SELECT json_array_length((parcels_geojson(ARRAY['DORADO']) -> 'features'));
```
Expected: `183` (active DORADO parcels).

- [ ] **Step 3: Write the migration record file**

Create `packages/db/drizzle/0003_phase2b_map_rpcs.sql` containing the exact SQL from Step 1 (copy it verbatim, with a header comment: `-- Phase 2B map/detail RPCs — applied <date> via Supabase MCP`). More RPCs are appended in B2–B3.

- [ ] **Step 4: Commit**

```bash
git add packages/db/drizzle/0003_phase2b_map_rpcs.sql
git commit -m "feat(db): parcels_geojson RPC (filtered FeatureCollection)"
```

---

## Task B2: `competitors_geojson` + `traffic_geojson` RPCs

**Files:**
- Append to: `packages/db/drizzle/0003_phase2b_map_rpcs.sql`
- Apply via Supabase MCP `apply_migration` (name: `phase2b_competitors_traffic_geojson`)

- [ ] **Step 1: Apply both RPCs via MCP**

```sql
CREATE OR REPLACE FUNCTION public.competitors_geojson(p_bbox_only boolean DEFAULT false)
RETURNS json LANGUAGE sql SECURITY INVOKER STABLE AS $$
  SELECT json_build_object(
    'type', 'FeatureCollection',
    'features', COALESCE(json_agg(json_build_object(
      'type', 'Feature',
      'geometry', ST_AsGeoJSON(c.location)::json,
      'properties', json_build_object(
        'id', c.id,
        'name', c.name,
        'type', c.type,
        'rating', c.rating
      )
    )), '[]'::json)
  )
  FROM public.competitors c;
$$;

CREATE OR REPLACE FUNCTION public.traffic_geojson()
RETURNS json LANGUAGE sql SECURITY INVOKER STABLE AS $$
  SELECT json_build_object(
    'type', 'FeatureCollection',
    'features', COALESCE(json_agg(json_build_object(
      'type', 'Feature',
      'geometry', ST_AsGeoJSON(t.geom)::json,
      'properties', json_build_object(
        'id', t.id,
        'road_name', t.road_name,
        'aadt', t.aadt,
        'road_class', t.road_class,
        'source', t.source
      )
    )), '[]'::json)
  )
  FROM public.traffic_segments t;
$$;

GRANT EXECUTE ON FUNCTION public.competitors_geojson(boolean) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.traffic_geojson() TO anon, authenticated;
```

> `p_bbox_only` is reserved for a future viewport filter; unused for now (small dataset).

- [ ] **Step 2: Verify**

Run (MCP `execute_sql`):
```sql
SELECT json_array_length(competitors_geojson() -> 'features') AS competitors,
       json_array_length(traffic_geojson() -> 'features') AS traffic;
```
Expected: competitors ≥ 16, traffic ≥ 300 (DORADO OSM roads + Places competitors, per STATUS §10).

- [ ] **Step 3: Append to the migration record + commit**

Append both functions to `packages/db/drizzle/0003_phase2b_map_rpcs.sql`.

```bash
git add packages/db/drizzle/0003_phase2b_map_rpcs.sql
git commit -m "feat(db): competitors_geojson + traffic_geojson RPCs"
```

---

## Task B3: `parcel_detail` RPC

Returns a single parcel joined to its latest score, plus listing/auction counts, as one JSON object.

**Files:**
- Append to: `packages/db/drizzle/0003_phase2b_map_rpcs.sql`
- Apply via Supabase MCP `apply_migration` (name: `phase2b_parcel_detail`)

- [ ] **Step 1: Apply via MCP**

```sql
CREATE OR REPLACE FUNCTION public.parcel_detail(p_catastro text)
RETURNS json LANGUAGE sql SECURITY INVOKER STABLE AS $$
  WITH latest AS (
    SELECT * FROM public.scores
    WHERE catastro = p_catastro
    ORDER BY scored_at DESC
    LIMIT 1
  )
  SELECT json_build_object(
    'parcel', json_build_object(
      'catastro', p.catastro,
      'municipio_code', p.municipio_code,
      'lot_tier', p.lot_tier,
      'area_m2', p.area_m2,
      'area_acres', p.area_acres,
      'zoning_code', p.zoning_code,
      'zoning_source', p.zoning_source,
      'owner_name', p.owner_name,
      'owner_type', p.owner_type,
      'assessed_value', p.assessed_value,
      'assessed_per_m2', p.assessed_per_m2,
      'tax_status', p.tax_status,
      'address_street', p.address_street,
      'geometry', ST_AsGeoJSON(p.geom)::json,
      'centroid', ST_AsGeoJSON(p.centroid)::json
    ),
    'score', (SELECT row_to_json(latest) FROM latest),
    'listing_count', (SELECT count(*) FROM public.listings WHERE matched_catastro = p_catastro),
    'auction_count', (SELECT count(*) FROM public.auction_events WHERE matched_catastro = p_catastro)
  )
  FROM public.parcels p
  WHERE p.catastro = p_catastro;
$$;

GRANT EXECUTE ON FUNCTION public.parcel_detail(text) TO anon, authenticated;
```

- [ ] **Step 2: Verify against a real catastro**

Run (MCP `execute_sql`):
```sql
SELECT (parcel_detail((SELECT catastro FROM parcels WHERE municipio_code='DORADO' LIMIT 1)) -> 'parcel' ->> 'catastro') AS catastro,
       (parcel_detail((SELECT catastro FROM parcels WHERE municipio_code='DORADO' LIMIT 1)) -> 'score' ->> 'composite_score') AS composite;
```
Expected: a catastro string + a composite score (non-null for scored DORADO parcels).

- [ ] **Step 3: Append to record + regenerate types**

Append to `packages/db/drizzle/0003_phase2b_map_rpcs.sql`. Then regenerate types: MCP `generate_typescript_types` (project `wymsyrwcixndfcvtzerp`) → overwrite `apps/web/lib/database.types.ts` with the returned `types` string. The `Functions` block now includes all 4 new RPCs.

- [ ] **Step 4: Typecheck + commit**

Run: `cd apps/web && pnpm typecheck` → PASS

```bash
git add packages/db/drizzle/0003_phase2b_map_rpcs.sql apps/web/lib/database.types.ts
git commit -m "feat(db): parcel_detail RPC + regenerate supabase types"
```

---

## Task B4: Composite score → color ramp helper (TDD)

A pure function mapping a composite score (0–100) to a hex color, used by both the map paint stops and the table badge so they stay visually consistent.

**Files:**
- Create: `apps/web/lib/score-color.ts`, `apps/web/lib/score-color.test.ts`

- [ ] **Step 1: Write the failing test**

Create `apps/web/lib/score-color.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { compositeColor, SCORE_STOPS } from "@/lib/score-color";

describe("compositeColor", () => {
  it("returns the low-band color for weak scores", () => {
    expect(compositeColor(10)).toBe(SCORE_STOPS[0].color);
  });
  it("returns the high-band color for strong scores", () => {
    expect(compositeColor(80)).toBe(SCORE_STOPS[SCORE_STOPS.length - 1].color);
  });
  it("picks the band whose threshold the score meets or exceeds", () => {
    // stops: 0, 20, 35, 50 — a score of 40 falls in the 35 band
    expect(compositeColor(40)).toBe(SCORE_STOPS[2].color);
  });
  it("treats null as the lowest band (neutral grey)", () => {
    expect(compositeColor(null)).toBe(SCORE_STOPS[0].color);
  });
});
```

- [ ] **Step 2: Run — expect failure**

Run: `cd apps/web && pnpm vitest run lib/score-color.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement**

Create `apps/web/lib/score-color.ts`:

```ts
export interface ScoreStop {
  threshold: number;
  color: string;
}

// Ascending thresholds; a score maps to the highest stop it meets or exceeds.
export const SCORE_STOPS: readonly ScoreStop[] = [
  { threshold: 0, color: "#9ca3af" }, // grey — weak / unscored
  { threshold: 20, color: "#ef4444" }, // red
  { threshold: 35, color: "#f59e0b" }, // amber
  { threshold: 50, color: "#22c55e" }, // green — strong
] as const;

export function compositeColor(score: number | null): string {
  if (score == null) return SCORE_STOPS[0].color;
  let chosen = SCORE_STOPS[0].color;
  for (const stop of SCORE_STOPS) {
    if (score >= stop.threshold) chosen = stop.color;
  }
  return chosen;
}
```

- [ ] **Step 4: Run — expect pass**

Run: `cd apps/web && pnpm vitest run lib/score-color.test.ts`
Expected: PASS (4 tests).

- [ ] **Step 5: Commit**

```bash
git add apps/web/lib/score-color.ts apps/web/lib/score-color.test.ts
git commit -m "feat(web): composite score color ramp helper (TDD)"
```

---

## Task B5: Install MapLibre + basemap style

**Files:**
- Modify: `apps/web/package.json` (add `maplibre-gl`)
- Create: `apps/web/lib/map-style.ts`

- [ ] **Step 1: Install MapLibre GL JS**

Run: `cd apps/web && pnpm add maplibre-gl`

- [ ] **Step 2: Basemap style (key-free OSM raster)**

Create `apps/web/lib/map-style.ts`:

```ts
import type { StyleSpecification } from "maplibre-gl";

// Key-free OSM raster basemap. Fine for a low-volume internal tool.
// Upgrade path: swap to a MapTiler vector style with NEXT_PUBLIC_MAPTILER_KEY.
export const OSM_RASTER_STYLE: StyleSpecification = {
  version: 8,
  sources: {
    osm: {
      type: "raster",
      tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
      tileSize: 256,
      attribution: "© OpenStreetMap contributors",
    },
  },
  layers: [{ id: "osm", type: "raster", source: "osm" }],
};

// Puerto Rico default view (covers the 10 target municipios).
export const PR_CENTER: [number, number] = [-66.45, 18.22];
export const PR_ZOOM = 8.2;
```

- [ ] **Step 3: Typecheck + commit**

Run: `cd apps/web && pnpm typecheck` → PASS

```bash
git add apps/web/lib/map-style.ts apps/web/package.json pnpm-lock.yaml
git commit -m "feat(web): maplibre-gl + key-free OSM basemap style"
```

---

## Task B6: `ParcelMap` client component

Renders the parcels FeatureCollection as a composite-colored polygon layer, with togglable competitor and traffic layers, fit to the data bounds, click → navigate to detail.

**Files:**
- Create: `apps/web/components/parcels/parcel-map.tsx`

- [ ] **Step 1: Implement the map component**

Create `apps/web/components/parcels/parcel-map.tsx`:

```tsx
"use client";

import { useEffect, useRef, useState } from "react";
import maplibregl, { type GeoJSONSource } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { useRouter } from "next/navigation";
import { OSM_RASTER_STYLE, PR_CENTER, PR_ZOOM } from "@/lib/map-style";
import { SCORE_STOPS } from "@/lib/score-color";
import { Button } from "@/components/ui/button";

type FC = GeoJSON.FeatureCollection;

interface ParcelMapProps {
  parcels: FC;
  competitors: FC;
  traffic: FC;
}

export function ParcelMap({ parcels, competitors, traffic }: ParcelMapProps) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<maplibregl.Map | null>(null);
  const router = useRouter();
  const [showCompetitors, setShowCompetitors] = useState(true);
  const [showTraffic, setShowTraffic] = useState(false);

  // Init map once
  useEffect(() => {
    if (map.current || !container.current) return;
    const m = new maplibregl.Map({
      container: container.current,
      style: OSM_RASTER_STYLE,
      center: PR_CENTER,
      zoom: PR_ZOOM,
    });
    map.current = m;

    m.on("load", () => {
      m.addSource("parcels", { type: "geojson", data: parcels });
      m.addSource("competitors", { type: "geojson", data: competitors });
      m.addSource("traffic", { type: "geojson", data: traffic });

      m.addLayer({
        id: "traffic-lines",
        type: "line",
        source: "traffic",
        layout: { visibility: "none" },
        paint: { "line-color": "#2563eb", "line-width": 1.5, "line-opacity": 0.6 },
      });

      m.addLayer({
        id: "parcels-fill",
        type: "fill",
        source: "parcels",
        paint: {
          "fill-color": [
            "step",
            ["coalesce", ["get", "composite_score"], 0],
            SCORE_STOPS[0].color,
            SCORE_STOPS[1].threshold, SCORE_STOPS[1].color,
            SCORE_STOPS[2].threshold, SCORE_STOPS[2].color,
            SCORE_STOPS[3].threshold, SCORE_STOPS[3].color,
          ],
          "fill-opacity": 0.55,
          "fill-outline-color": "#1f2937",
        },
      });

      m.addLayer({
        id: "competitors-points",
        type: "circle",
        source: "competitors",
        paint: {
          "circle-radius": 5,
          "circle-color": [
            "match",
            ["get", "type"],
            "modern_express", "#dc2626",
            "self_serve", "#7c3aed",
            "full_service", "#0891b2",
            "#6b7280",
          ],
          "circle-stroke-width": 1,
          "circle-stroke-color": "#ffffff",
        },
      });

      m.on("click", "parcels-fill", (e) => {
        const f = e.features?.[0];
        const catastro = f?.properties?.catastro as string | undefined;
        if (catastro) router.push(`/parcels/${catastro}`);
      });
      m.on("mouseenter", "parcels-fill", () => (m.getCanvas().style.cursor = "pointer"));
      m.on("mouseleave", "parcels-fill", () => (m.getCanvas().style.cursor = ""));

      fitToData(m, parcels);
    });

    return () => {
      m.remove();
      map.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Update parcels data when filters change
  useEffect(() => {
    const m = map.current;
    if (!m || !m.isStyleLoaded()) return;
    (m.getSource("parcels") as GeoJSONSource | undefined)?.setData(parcels);
    fitToData(m, parcels);
  }, [parcels]);

  // Toggle layer visibility
  useEffect(() => {
    const m = map.current;
    if (!m || !m.getLayer("competitors-points")) return;
    m.setLayoutProperty("competitors-points", "visibility", showCompetitors ? "visible" : "none");
  }, [showCompetitors]);

  useEffect(() => {
    const m = map.current;
    if (!m || !m.getLayer("traffic-lines")) return;
    m.setLayoutProperty("traffic-lines", "visibility", showTraffic ? "visible" : "none");
  }, [showTraffic]);

  return (
    <div className="relative h-[480px] w-full overflow-hidden rounded-lg border">
      <div ref={container} className="h-full w-full" />
      <div className="absolute right-3 top-3 z-10 flex flex-col gap-2">
        <Button
          size="sm"
          variant={showCompetitors ? "default" : "secondary"}
          onClick={() => setShowCompetitors((v) => !v)}
        >
          Competitors
        </Button>
        <Button
          size="sm"
          variant={showTraffic ? "default" : "secondary"}
          onClick={() => setShowTraffic((v) => !v)}
        >
          Traffic
        </Button>
      </div>
    </div>
  );
}

function fitToData(m: maplibregl.Map, fc: GeoJSON.FeatureCollection) {
  const b = new maplibregl.LngLatBounds();
  let any = false;
  for (const f of fc.features) {
    eachCoord(f.geometry, ([lng, lat]) => {
      b.extend([lng, lat]);
      any = true;
    });
  }
  if (any) m.fitBounds(b, { padding: 40, maxZoom: 14, duration: 0 });
}

function eachCoord(geom: GeoJSON.Geometry, cb: (c: [number, number]) => void) {
  if (geom.type === "Point") cb(geom.coordinates as [number, number]);
  else if (geom.type === "Polygon" || geom.type === "MultiLineString")
    geom.coordinates.flat().forEach((c) => cb(c as [number, number]));
  else if (geom.type === "MultiPolygon")
    geom.coordinates.flat(2).forEach((c) => cb(c as [number, number]));
  else if (geom.type === "LineString")
    geom.coordinates.forEach((c) => cb(c as [number, number]));
}
```

- [ ] **Step 2: Typecheck + commit**

Run: `cd apps/web && pnpm typecheck` → PASS

```bash
git add apps/web/components/parcels/parcel-map.tsx
git commit -m "feat(web): ParcelMap MapLibre component with layer toggles"
```

---

## Task B7: Refactor `/parcels` — fetch via `parcels_geojson`, render table + map, add dimension columns

**Files:**
- Modify: `apps/web/app/(dashboard)/parcels/page.tsx`
- Modify: `apps/web/components/parcels/parcels-table.tsx`

- [ ] **Step 1: Extend the table with dimension-score columns**

In `apps/web/components/parcels/parcels-table.tsx`, extend `ParcelRow` and `columns` with the 5 dimension scores so the team can sort/organize by any dimension. Replace the `ParcelRow` interface and `columns` array with:

```tsx
export interface ParcelRow {
  catastro: string;
  municipio_code: string;
  lot_tier: string;
  area_acres: number;
  zoning_code: string;
  composite_score: number | null;
  lot_score: number | null;
  traffic_score: number | null;
  demographics_score: number | null;
  competition_score: number | null;
  availability_score: number | null;
  assessed_per_m2: number | null;
  has_active_listing: boolean;
  tax_status: string | null;
}

const num = (c: { getValue: <T>() => T }) => {
  const v = c.getValue<number | null>();
  return v != null ? v : "—";
};

const columns: ColumnDef<ParcelRow>[] = [
  { accessorKey: "catastro", header: "Catastro" },
  { accessorKey: "municipio_code", header: "Municipio" },
  { accessorKey: "lot_tier", header: "Lot tier" },
  {
    accessorKey: "area_acres",
    header: "Acres",
    cell: (c) => (c.getValue<number>() ?? 0).toFixed(2),
  },
  { accessorKey: "zoning_code", header: "Zoning" },
  {
    accessorKey: "composite_score",
    header: "Composite",
    cell: (c) => {
      const v = c.getValue<number | null>();
      return v != null ? <Badge>{v}</Badge> : <span className="text-muted-foreground">—</span>;
    },
  },
  { accessorKey: "lot_score", header: "Lot", cell: num },
  { accessorKey: "traffic_score", header: "Traffic", cell: num },
  { accessorKey: "demographics_score", header: "Demo", cell: num },
  { accessorKey: "competition_score", header: "Comp", cell: num },
  { accessorKey: "availability_score", header: "Avail", cell: num },
  {
    accessorKey: "assessed_per_m2",
    header: "$ / m²",
    cell: (c) => {
      const v = c.getValue<number | null>();
      return v != null ? `$${v.toFixed(0)}` : "—";
    },
  },
  {
    accessorKey: "has_active_listing",
    header: "Listing",
    cell: (c) => (c.getValue<boolean>() ? "Yes" : "—"),
  },
];
```

(Leave the rest of the component — sorting state, render, row click — unchanged.)

- [ ] **Step 2: Refactor the page to use `parcels_geojson` + render the map**

Replace `apps/web/app/(dashboard)/parcels/page.tsx` with:

```tsx
import { Suspense } from "react";
import { createClient } from "@/lib/supabase";
import { parseFilters } from "@/lib/parcel-filters";
import { ParcelsTable, type ParcelRow } from "@/components/parcels/parcels-table";
import { ParcelMap } from "@/components/parcels/parcel-map";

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
      <h1 id="parcels-h" className="text-2xl font-semibold tracking-tight">
        Parcels
      </h1>
      <p className="mt-1 text-sm text-muted-foreground">
        Filter and sort to organize candidates. Click a parcel (map or row) for detail.
      </p>
      <div className="mt-6">
        <Suspense fallback={<p className="text-sm text-muted-foreground">Loading parcels…</p>}>
          <ParcelsContent searchParams={searchParams} />
        </Suspense>
      </div>
    </section>
  );
}
```

- [ ] **Step 3: Typecheck**

Run: `cd apps/web && pnpm typecheck` → PASS

- [ ] **Step 4: Manual verify**

Run `cd apps/web && pnpm dev --port 3010`. Visit `/parcels` with `Cookie: dashboard_session=1` (or log in with the passcode). Confirm: the map renders DORADO parcels colored by composite, fits to bounds; Competitors toggle shows points; Traffic toggle shows lines; the table shows the 5 new dimension columns and sorts by each; clicking a parcel (map or row) navigates to `/parcels/<catastro>`. Stop the server.

- [ ] **Step 5: Commit**

```bash
git add "apps/web/app/(dashboard)/parcels/page.tsx" apps/web/components/parcels/parcels-table.tsx
git commit -m "feat(web): parcels map + table from parcels_geojson; dimension columns"
```

---

## Task B8: Parcel Detail score breakdown + mini-map components

**Files:**
- Create: `apps/web/components/parcel-detail/score-breakdown.tsx`
- Create: `apps/web/components/parcel-detail/parcel-mini-map.tsx`

- [ ] **Step 1: Score breakdown panel**

Create `apps/web/components/parcel-detail/score-breakdown.tsx`:

```tsx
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
        <p className="text-sm text-muted-foreground">This parcel has not been scored yet.</p>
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
        score.median_hh_income != null ? `$${Number(score.median_hh_income).toLocaleString()} median HHI` : null,
      ].filter(Boolean).join(" · "),
    },
    {
      label: "Competition",
      weight: w.competition,
      score: score.competition_score,
      detail: [
        score.nearest_wash_type ? `nearest: ${score.nearest_wash_type}` : null,
        score.modern_express_2mi != null ? `${score.modern_express_2mi} express ≤2mi` : null,
      ].filter(Boolean).join(" · "),
    },
    {
      label: "Availability",
      weight: w.availability,
      score: score.availability_score,
      detail: [
        score.has_active_listing ? "active listing" : null,
        score.is_tax_delinquent ? "tax delinquent" : null,
      ].filter(Boolean).join(" · ") || "no market signal",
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
```

- [ ] **Step 2: Mini-map (single parcel)**

Create `apps/web/components/parcel-detail/parcel-mini-map.tsx`:

```tsx
"use client";

import { useEffect, useRef } from "react";
import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { OSM_RASTER_STYLE } from "@/lib/map-style";

export function ParcelMiniMap({ geometry }: { geometry: GeoJSON.Geometry }) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<maplibregl.Map | null>(null);

  useEffect(() => {
    if (map.current || !container.current) return;
    const m = new maplibregl.Map({
      container: container.current,
      style: OSM_RASTER_STYLE,
      center: [-66.45, 18.22],
      zoom: 10,
      interactive: true,
    });
    map.current = m;

    m.on("load", () => {
      m.addSource("parcel", {
        type: "geojson",
        data: { type: "Feature", geometry, properties: {} },
      });
      m.addLayer({
        id: "parcel-fill",
        type: "fill",
        source: "parcel",
        paint: { "fill-color": "#22c55e", "fill-opacity": 0.5, "fill-outline-color": "#15803d" },
      });

      const b = new maplibregl.LngLatBounds();
      const coords =
        geometry.type === "MultiPolygon"
          ? geometry.coordinates.flat(2)
          : geometry.type === "Polygon"
            ? geometry.coordinates.flat()
            : [];
      for (const c of coords) b.extend(c as [number, number]);
      if (coords.length) m.fitBounds(b, { padding: 60, maxZoom: 17, duration: 0 });
    });

    return () => {
      m.remove();
      map.current = null;
    };
  }, [geometry]);

  return <div ref={container} className="h-72 w-full overflow-hidden rounded-lg border" />;
}
```

- [ ] **Step 3: Typecheck + commit**

Run: `cd apps/web && pnpm typecheck` → PASS

```bash
git add apps/web/components/parcel-detail
git commit -m "feat(web): parcel detail score-breakdown + mini-map components"
```

---

## Task B9: Parcel Detail page (view 3)

**Files:**
- Create: `apps/web/app/(dashboard)/parcels/[catastro]/page.tsx`

- [ ] **Step 1: Implement the detail page**

Create `apps/web/app/(dashboard)/parcels/[catastro]/page.tsx`:

```tsx
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ScoreBreakdown, type ScoreRow } from "@/components/parcel-detail/score-breakdown";
import { ParcelMiniMap } from "@/components/parcel-detail/parcel-mini-map";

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
              <dd className="text-right">{p.area_acres ? `${Number(p.area_acres).toFixed(2)} ac` : "—"}</dd>
              <dt className="text-muted-foreground">Zoning</dt>
              <dd className="text-right">{p.zoning_code} <span className="text-muted-foreground">({p.zoning_source})</span></dd>
              <dt className="text-muted-foreground">Owner</dt>
              <dd className="text-right">{p.owner_name ?? "—"}{p.owner_type ? ` (${p.owner_type})` : ""}</dd>
              <dt className="text-muted-foreground">Assessed value</dt>
              <dd className="text-right">{fmt(p.assessed_value, "$")}</dd>
              <dt className="text-muted-foreground">Assessed $/m²</dt>
              <dd className="text-right">{fmt(p.assessed_per_m2, "$")}</dd>
              <dt className="text-muted-foreground">Tax status</dt>
              <dd className="text-right">{p.tax_status ?? "—"}</dd>
              <dt className="text-muted-foreground">Listings / auctions</dt>
              <dd className="text-right">{detail.listing_count} / {detail.auction_count}</dd>
            </dl>
          </Card>
          <ParcelMiniMap geometry={p.geometry} />
        </div>

        <ScoreBreakdown score={detail.score} />
      </div>
    </section>
  );
}
```

- [ ] **Step 2: Typecheck**

Run: `cd apps/web && pnpm typecheck` → PASS

- [ ] **Step 3: Manual verify**

Run `cd apps/web && pnpm dev --port 3010`, log in, open `/parcels`, click a DORADO parcel. Confirm the detail page shows the parcel record, mini-map fit to the polygon, and the score breakdown (5 dimensions with weights + bars + the composite badge). Stop the server.

- [ ] **Step 4: Commit**

```bash
git add "apps/web/app/(dashboard)/parcels/[catastro]/page.tsx"
git commit -m "feat(web): parcel detail page (view 3)"
```

---

## Task B10: Playwright smokes for map + detail

**Files:**
- Modify: `apps/web/e2e/dashboard.spec.ts`

- [ ] **Step 1: Add map + detail assertions**

Append to `apps/web/e2e/dashboard.spec.ts`:

```ts
test("parcels page renders the map and dimension columns", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Passcode").fill("ExecutiveDashboard");
  await page.getByRole("button", { name: /enter/i }).click();
  await page.goto("/parcels");
  // MapLibre canvas mounts
  await expect(page.locator("canvas.maplibregl-canvas")).toBeVisible();
  // Dimension columns present
  await expect(page.getByRole("columnheader", { name: "Traffic" })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "Demo" })).toBeVisible();
});

test("clicking a parcel row opens the detail page with a score breakdown", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Passcode").fill("ExecutiveDashboard");
  await page.getByRole("button", { name: /enter/i }).click();
  await page.goto("/parcels");
  await page.locator("tbody tr").first().click();
  await expect(page).toHaveURL(/\/parcels\/.+/);
  await expect(page.getByRole("heading", { name: "Score breakdown" })).toBeVisible();
});
```

- [ ] **Step 2: Run the smokes**

Run: `cd apps/web && DASHBOARD_PASSCODE=ExecutiveDashboard pnpm test:e2e`
Expected: 5 passed (3 from 2A + 2 new). If the network-dependent OSM basemap makes the canvas assertion flaky, the canvas mounts regardless of tile loads, so it should pass; if not, assert on `.maplibregl-map` container instead.

- [ ] **Step 3: Commit**

```bash
git add apps/web/e2e/dashboard.spec.ts
git commit -m "test(web): playwright map + parcel-detail smokes"
```

---

## Task B11: Verify, document, close

**Files:**
- Modify: `car-wash-platform/STATUS.md`, `docs/superpowers/PHASE-2-TRACKER.md`

- [ ] **Step 1: Full verification**

Run: `pnpm -r typecheck` → PASS
Run: `pnpm -r test` → PASS (98 pipeline + 8 web unit = 106; score-color adds 4 → confirm count)
Run: `cd apps/web && pnpm build` → PASS

- [ ] **Step 2: Update the tracker**

In `docs/superpowers/PHASE-2-TRACKER.md`: mark 2B ✅ in §3, flip View 2 map + View 3 to ✅ in §4, add the new RPCs to §6's "added" list, bump "Last updated".

- [ ] **Step 3: Update STATUS.md**

§3: set Active phase → "Phase 2B ✅; Phase 2C (workflow) next", update Last completed + Next task. §10: add a smoke row (`2026-… dashboard 2B — map + dimension columns + parcel detail, 5/5 Playwright`). Footer date + summary.

- [ ] **Step 4: Commit + finish the branch**

```bash
git add -A
git commit -m "docs: Phase 2B complete — map, dimension sorting, parcel detail"
```

Then use superpowers:finishing-a-development-branch (merge `phase-2b-dashboard` → main).

---

## Self-Review (completed by plan author)

- **Spec coverage:** 2B scope from spec §7 — map RPCs (B1–B3), MapLibre map on `/parcels` synced to filters (B6–B7), layer toggles (B6), parcel detail + mini-map + 5-dimension breakdown (B8–B9). Plus the user's "organize by what the weights are" → sortable dimension columns (B7 step 1). All covered.
- **Type consistency:** `ParcelRow` (B7 step 1) adds 5 dimension scores used by the page's `rows` map (B7 step 2); `ScoreRow` (B8) matches the `score` shape from `parcel_detail` RPC (B3) — note the RPC returns `row_to_json(latest)` so it includes all `scores` columns; the page casts to `ScoreRow` reading the subset it needs. `compositeColor`/`SCORE_STOPS` (B4) feed the map `step` expression (B6) — stops align (0/20/35/50). `parcels_geojson` args (B1) match the `.rpc()` call (B7 step 2).
- **Placeholders:** none — every code/SQL/command step is concrete.
- **Risk — basemap network dependency:** OSM raster tiles need network at runtime; documented MapTiler upgrade in `map-style.ts`. Canvas mounts regardless of tile load, so E2E is resilient (B10 step 2 note).
- **Deferred to later sub-phases (by design):** notes/tags/shortlist/DD/activity (2C); listings/auctions + admin + Vercel deploy (2D). Viewport→URL sync is minimal here (filters drive the map; full bbox-in-URL deferred — not required for the demo).
