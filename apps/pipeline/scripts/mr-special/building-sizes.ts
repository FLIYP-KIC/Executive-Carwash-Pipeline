// apps/pipeline/scripts/mr-special/building-sizes.ts
//
// Research helper for the Mr. Special store inventory
// (docs/superpowers/plans/2026-10-19-mr-special-store-inventory.md). NOT part of
// the car-wash pipeline: it only reads public APIs and writes two local files.
// It never touches Supabase, Trigger.dev or Vercel.
//
// For every store in docs/research/mr-special/stores.csv it:
//   1. finds the store with Google Places Text Search (lat/lon),
//   2. pulls OSM building footprints around that point (OsmAdapter) and picks
//      the store building -> building area,
//   3. asks the MIPR parcel layer (ArcGISClient) which parcel(s) that building
//      sits on -> lot area.
//
// Usage (from repo root, on a machine with the root .env):
//   pnpm --filter @cw/scraper exec tsx "$PWD/apps/pipeline/scripts/mr-special/building-sizes.ts"
//   (add --only=MS-12 to run a single store)
// Requires GOOGLE_PLACES_API_KEY (or GOOGLE_API_KEY_BACKUP) in the root .env.
// Writes docs/research/mr-special/building-sizes.csv and building-sizes.geojson
// (drop the .geojson on geojson.io to eyeball every building match).

import { config } from "dotenv";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { ArcGISClient } from "../../src/adapters/arcgis-client.js";
import { OsmAdapter, type OsmBuildingRow } from "../../src/adapters/osm-adapter.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "../../../..");
config({ path: resolve(ROOT, ".env") });
// A gitignored .env.local overrides .env, so a working GOOGLE_PLACES_API_KEY can be
// staged there without touching the shared .env (missing file is ignored).
config({ path: resolve(ROOT, ".env.local"), override: true });

const STORES_CSV = resolve(ROOT, "docs/research/mr-special/stores.csv");
const OUT_CSV = resolve(ROOT, "docs/research/mr-special/building-sizes.csv");
const OUT_GEOJSON = resolve(ROOT, "docs/research/mr-special/building-sizes.geojson");

const MIPR_LAYER_URL =
  process.env.MIPR_LAYER_URL ??
  "https://sige.pr.gov/server/rest/services/MIPR/Calificacion/MapServer/0";
const OVERPASS_URLS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
];
const SEARCH_RADIUS_M = 250; // buildings fetched around each store pin
const NEAR_RADIUS_M = 75; // fallback: largest building this close to the pin
const SQFT_PER_M2 = 10.7639104;
const SQ_M_PER_ACRE = 4046.8564;

type LonLat = [number, number];
type Ring = LonLat[];

// ---------------------------------------------------------------- CSV ----

function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else if (c !== "\r") field += c;
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  const [header, ...body] = rows;
  return body
    .filter((r) => r.length > 1)
    .map((r) => Object.fromEntries(header.map((h, i) => [h, r[i] ?? ""])));
}

function csvCell(v: unknown): string {
  const s = v === null || v === undefined ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

// ----------------------------------------------------------- geometry ----

/** Local metres per degree at a latitude (WGS84 series; ≪0.1% error at building scale). */
function metresPerDegree(latDeg: number): { mLat: number; mLon: number } {
  const phi = (latDeg * Math.PI) / 180;
  return {
    mLat: 111132.954 - 559.822 * Math.cos(2 * phi) + 1.175 * Math.cos(4 * phi),
    mLon: 111412.84 * Math.cos(phi) - 93.5 * Math.cos(3 * phi),
  };
}

function toLocal(p: LonLat, origin: LonLat): [number, number] {
  const { mLat, mLon } = metresPerDegree(origin[1]);
  return [(p[0] - origin[0]) * mLon, (p[1] - origin[1]) * mLat];
}

/** Mean of the ring's unique vertices (GeoJSON rings repeat the first vertex last). */
function ringCentroid(ring: Ring): LonLat {
  const pts = ring.slice(0, -1);
  return [
    pts.reduce((s, p) => s + p[0], 0) / pts.length,
    pts.reduce((s, p) => s + p[1], 0) / pts.length,
  ];
}

/** Shoelace area of a closed lon/lat ring, in square metres. */
function ringAreaM2(ring: Ring): number {
  const origin = ringCentroid(ring);
  let twice = 0;
  for (let i = 0; i < ring.length - 1; i++) {
    const [x1, y1] = toLocal(ring[i], origin);
    const [x2, y2] = toLocal(ring[i + 1], origin);
    twice += x1 * y2 - x2 * y1;
  }
  return Math.abs(twice) / 2;
}

function pointInRing(pt: LonLat, ring: Ring): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 2; i < ring.length - 1; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > pt[1] !== yj > pt[1] && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

/** 0 when the point is inside the ring, else the distance to its nearest edge in metres. */
function distanceToRingM(pt: LonLat, ring: Ring): number {
  if (pointInRing(pt, ring)) return 0;
  let best = Infinity;
  for (let i = 0; i < ring.length - 1; i++) {
    const [ax, ay] = toLocal(ring[i], pt);
    const [bx, by] = toLocal(ring[i + 1], pt);
    const dx = bx - ax;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy;
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2));
    best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
  }
  return best;
}

function bboxAround(pt: LonLat, radiusM: number): [LonLat, LonLat] {
  const { mLat, mLon } = metresPerDegree(pt[1]);
  const dLon = radiusM / mLon;
  const dLat = radiusM / mLat;
  return [
    [pt[0] - dLon, pt[1] - dLat],
    [pt[0] + dLon, pt[1] + dLat],
  ];
}

// ------------------------------------------------------- Google Places ----

interface Place {
  id: string;
  displayName?: { text?: string };
  formattedAddress?: string;
  location?: { latitude: number; longitude: number };
  businessStatus?: string;
}

/** Lower-case, accent-free text so "Mayagüez" matches "Mayaguez". */
function fold(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

async function findStore(
  apiKey: string,
  store: Record<string, string>,
  used: Set<string>
): Promise<{ place: Place; townMatch: boolean } | null> {
  const res = await fetch("https://places.googleapis.com/v1/places:searchText", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Goog-Api-Key": apiKey,
      "X-Goog-FieldMask":
        "places.id,places.displayName,places.formattedAddress,places.location,places.businessStatus",
    },
    body: JSON.stringify({
      textQuery: `Supermercado Mr. Special, ${store.address_official}`,
      regionCode: "PR",
      languageCode: "es",
      pageSize: 5,
    }),
  });
  if (!res.ok) throw new Error(`Places failed: ${res.status} ${res.statusText}`);
  const data = (await res.json()) as { places?: Place[] };
  const candidates = (data.places ?? []).filter(
    (p) => p.location && !used.has(p.id) && /special/i.test(p.displayName?.text ?? "")
  );
  const town = fold(store.municipio);
  const inTown = candidates.find((p) => fold(p.formattedAddress ?? "").includes(town));
  if (inTown) return { place: inTown, townMatch: true };
  return candidates[0] ? { place: candidates[0], townMatch: false } : null;
}

// ---------------------------------------------------- OSM (Overpass) ----

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const osm = new OsmAdapter(async (query) => {
  let lastErr: unknown;
  for (const url of OVERPASS_URLS) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        // Overpass returns 406 for requests without a recognizable User-Agent.
        const res = await fetch(url, {
          method: "POST",
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
            Accept: "application/json",
            "User-Agent": "ExecutiveCarWashPR-Research/1.0 (foleyb429@gmail.com)",
          },
          body: `data=${encodeURIComponent(query)}`,
        });
        if (res.ok) return (await res.json()) as { elements: never[] };
        lastErr = new Error(`Overpass ${url} failed: ${res.status} ${res.statusText}`);
        if (res.status !== 429 && res.status < 500) break;
      } catch (err) {
        lastErr = err;
      }
      await sleep(5000 * (attempt + 1));
    }
  }
  throw lastErr;
});

type BuildingMatch = "osm_named" | "contains_point" | "largest_nearby";

interface PickedBuilding {
  building: OsmBuildingRow;
  ring: Ring;
  areaM2: number;
  distanceM: number;
  match: BuildingMatch;
}

/**
 * Store building = an OSM building tagged "Mr. Special" if one is in range, else
 * the building under the Places pin, else the largest building within NEAR_RADIUS_M.
 */
function pickStoreBuilding(pt: LonLat, buildings: OsmBuildingRow[]): PickedBuilding | null {
  const cands = buildings.map((b) => {
    const ring = b.geom.coordinates[0][0] as Ring;
    return { building: b, ring, areaM2: ringAreaM2(ring), distanceM: distanceToRingM(pt, ring) };
  });
  const isNamed = (b: OsmBuildingRow) =>
    /mr\.?\s*special/i.test(`${b.tags.name ?? ""} ${b.tags.brand ?? ""}`);
  const named = cands.filter((c) => isNamed(c.building)).sort((a, b) => a.distanceM - b.distanceM);
  if (named[0]) return { ...named[0], match: "osm_named" };
  const containing = cands.find((c) => c.distanceM === 0);
  if (containing) return { ...containing, match: "contains_point" };
  const near = cands.filter((c) => c.distanceM <= NEAR_RADIUS_M).sort((a, b) => b.areaM2 - a.areaM2);
  return near[0] ? { ...near[0], match: "largest_nearby" } : null;
}

// ----------------------------------------------------- MIPR parcels ----

const F_CATASTRO = "num_catast";
const F_AREA = "SHAPE.STArea()";
const mipr = new ArcGISClient(MIPR_LAYER_URL);

/**
 * Full parcel area per catastro. The Calificación layer splits a parcel into one
 * feature per zoning district, so we sum every feature of each catastro.
 */
async function parcelAreas(catastros: string[]): Promise<Map<string, number>> {
  const areas = new Map<string, number>();
  if (catastros.length === 0) return areas;
  const list = catastros.map((c) => `'${c.replace(/'/g, "''")}'`).join(",");
  const features = await mipr.queryAll({
    where: `${F_CATASTRO} IN (${list})`,
    outFields: `${F_CATASTRO},${F_AREA}`,
  });
  for (const f of features) {
    const cat = f.properties[F_CATASTRO];
    const area = f.properties[F_AREA];
    if (typeof cat === "string" && typeof area === "number") {
      areas.set(cat, (areas.get(cat) ?? 0) + area);
    }
  }
  return areas;
}

async function catastrosIntersecting(geometry: string, geometryType: "esriGeometryEnvelope" | "esriGeometryPolygon") {
  const features = await mipr.queryAll({
    where: "1=1",
    outFields: F_CATASTRO,
    geometryFilter: { geometry, geometryType, spatialRel: "esriSpatialRelIntersects" },
  });
  const cats = features
    .map((f) => f.properties[F_CATASTRO])
    .filter((c): c is string => typeof c === "string" && c.length > 0);
  return [...new Set(cats)];
}

/** Main parcel = the one under the building's centroid; "all" = every parcel the footprint touches. */
async function lotFor(ring: Ring) {
  const [cx, cy] = ringCentroid(ring);
  const e = 0.00001; // ~1 m envelope around the centroid
  const [mainCats, allCats] = await Promise.all([
    catastrosIntersecting(`${cx - e},${cy - e},${cx + e},${cy + e}`, "esriGeometryEnvelope"),
    catastrosIntersecting(
      JSON.stringify({ rings: [ring], spatialReference: { wkid: 4326 } }),
      "esriGeometryPolygon"
    ),
  ]);
  const areas = await parcelAreas([...new Set([...mainCats, ...allCats])]);
  const main = mainCats[0] ?? null;
  return {
    mainCatastro: main,
    mainAreaM2: main ? areas.get(main) ?? null : null,
    all: allCats.map((c) => ({ catastro: c, areaM2: areas.get(c) ?? null })),
  };
}

// --------------------------------------------------------------- main ----

const apiKey = process.env.GOOGLE_PLACES_API_KEY ?? process.env.GOOGLE_API_KEY_BACKUP;
if (!apiKey) {
  console.error("No Google API key (GOOGLE_PLACES_API_KEY / GOOGLE_API_KEY_BACKUP) in the root .env");
  process.exit(1);
}

const only = process.argv.find((a) => a.startsWith("--only="))?.slice("--only=".length);
const stores = parseCsv(readFileSync(STORES_CSV, "utf8")).filter(
  (s) => s.is_store === "true" && (!only || s.store_id === only)
);
console.log(`Measuring ${stores.length} Mr. Special store(s)…\n`);

const COLUMNS = [
  "store_id",
  "store_name",
  "municipio",
  "places_name",
  "places_address",
  "places_status",
  "lat",
  "lon",
  "building_match",
  "building_osm_id",
  "building_distance_m",
  "building_area_m2",
  "building_area_sqft",
  "osm_building_levels",
  "osm_building_tags",
  "lot_main_catastro",
  "lot_main_area_m2",
  "lot_main_area_acres",
  "lot_all_catastros",
  "lot_all_area_m2",
  "lot_all_area_acres",
  "flags",
] as const;
type OutRow = Partial<Record<(typeof COLUMNS)[number], string | number | null>>;

const out: OutRow[] = [];
const geoFeatures: unknown[] = [];
const usedPlaceIds = new Set<string>();

for (const store of stores) {
  const row: OutRow = {
    store_id: store.store_id,
    store_name: store.store_name,
    municipio: store.municipio,
  };
  const flags: string[] = [];
  try {
    const found = await findStore(apiKey, store, usedPlaceIds);
    if (!found) {
      flags.push("no_places_match");
      continue;
    }
    const { place, townMatch } = found;
    usedPlaceIds.add(place.id);
    if (!townMatch) flags.push("places_town_mismatch");
    if (place.businessStatus && place.businessStatus !== "OPERATIONAL") {
      flags.push(`places_status_${place.businessStatus}`);
    }
    const pt: LonLat = [place.location!.longitude, place.location!.latitude];
    Object.assign(row, {
      places_name: place.displayName?.text ?? null,
      places_address: place.formattedAddress ?? null,
      places_status: place.businessStatus ?? null,
      lat: pt[1].toFixed(6),
      lon: pt[0].toFixed(6),
    });
    geoFeatures.push({
      type: "Feature",
      geometry: { type: "Point", coordinates: pt },
      properties: { store_id: store.store_id, kind: "places_pin", name: place.displayName?.text },
    });

    const buildings = await osm.fetchBuildings({ bbox: bboxAround(pt, SEARCH_RADIUS_M) });
    const picked = pickStoreBuilding(pt, buildings);
    if (!picked) {
      flags.push(`no_osm_building_within_${NEAR_RADIUS_M}m`);
      continue;
    }
    const sqft = picked.areaM2 * SQFT_PER_M2;
    if (picked.match === "largest_nearby") flags.push("check_building_match");
    if (sqft < 15000) flags.push("small_footprint_check_it_is_the_store");
    if (sqft > 120000) flags.push("large_footprint_may_include_neighbors");
    if (picked.building.tags["building:levels"] && picked.building.tags["building:levels"] !== "1") {
      flags.push("multi_level_tag");
    }
    Object.assign(row, {
      building_match: picked.match,
      building_osm_id: picked.building.osmId,
      building_distance_m: picked.distanceM.toFixed(0),
      building_area_m2: picked.areaM2.toFixed(0),
      building_area_sqft: sqft.toFixed(0),
      osm_building_levels: picked.building.tags["building:levels"] ?? null,
      osm_building_tags: JSON.stringify(picked.building.tags),
    });
    geoFeatures.push({
      type: "Feature",
      geometry: { type: "Polygon", coordinates: [picked.ring] },
      properties: { store_id: store.store_id, kind: "store_building", sqft: Math.round(sqft), match: picked.match },
    });

    const lot = await lotFor(picked.ring);
    const allArea = lot.all.reduce((s, p) => s + (p.areaM2 ?? 0), 0);
    if (!lot.mainCatastro) flags.push("no_mipr_parcel_under_building");
    if (lot.all.length > 1) flags.push("building_spans_multiple_parcels");
    if (allArea / SQ_M_PER_ACRE > 40) flags.push("lot_over_40ac_check_layer");
    Object.assign(row, {
      lot_main_catastro: lot.mainCatastro,
      lot_main_area_m2: lot.mainAreaM2?.toFixed(0) ?? null,
      lot_main_area_acres: lot.mainAreaM2 ? (lot.mainAreaM2 / SQ_M_PER_ACRE).toFixed(3) : null,
      lot_all_catastros: lot.all.map((p) => `${p.catastro}:${p.areaM2?.toFixed(0) ?? "?"}`).join(" | "),
      lot_all_area_m2: allArea ? allArea.toFixed(0) : null,
      lot_all_area_acres: allArea ? (allArea / SQ_M_PER_ACRE).toFixed(3) : null,
    });
  } catch (err) {
    flags.push(`error: ${err instanceof Error ? err.message : String(err)}`);
  } finally {
    row.flags = flags.join("; ");
    out.push(row);
    console.log(
      `${String(row.store_id).padEnd(6)} ${String(row.store_name).padEnd(20)} ` +
        `${String(row.building_area_sqft ?? "—").padStart(7)} sqft  ` +
        `${String(row.lot_main_area_acres ?? "—").padStart(7)} ac  ${row.flags}`
    );
    await sleep(1500); // Overpass etiquette
  }
}

writeFileSync(
  OUT_CSV,
  [COLUMNS.join(","), ...out.map((r) => COLUMNS.map((c) => csvCell(r[c])).join(","))].join("\n") + "\n"
);
writeFileSync(OUT_GEOJSON, JSON.stringify({ type: "FeatureCollection", features: geoFeatures }, null, 2));

const measured = out.filter((r) => r.building_area_sqft).length;
console.log(`\n${measured}/${out.length} stores measured.`);
console.log(`Wrote ${OUT_CSV}`);
console.log(`Wrote ${OUT_GEOJSON}  (open on geojson.io to check each building)`);
