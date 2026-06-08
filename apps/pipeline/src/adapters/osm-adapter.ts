import type { LineStringGeoJSON, MultiPolygonGeoJSON, PointGeoJSON } from "@cw/db";
import type { CompetitorType } from "@cw/types";
import { classifyCompetitor } from "./competitor-classifier";

export type OverpassFetcher = (query: string) => Promise<{ elements: OverpassElement[] }>;

interface OverpassElement {
  type: "node" | "way" | "relation";
  id: number;
  tags?: Record<string, string>;
  lat?: number;
  lon?: number;
  geometry?: Array<{ lat: number; lon: number }>;
}

export interface OsmRoadRow {
  roadName: string;
  geom: LineStringGeoJSON;
  roadClass: string;
  source: "OSM";
}

export interface OsmCompetitorRow {
  source: "osm";
  sourceId: string;
  name: string;
  type: CompetitorType;
  location: PointGeoJSON;
  raw: unknown;
}

export interface OsmBuildingRow {
  osmId: string;
  geom: MultiPolygonGeoJSON;
  tags: Record<string, string>;
}

export interface OsmMunicipioInput {
  /** bbox as [[minLon,minLat],[maxLon,maxLat]] (matches config Municipio.bbox) */
  bbox: [[number, number], [number, number]];
}

const ROAD_CLASSES = "motorway|trunk|primary|secondary|tertiary";

export class OsmAdapter {
  constructor(private readonly fetchOverpass: OverpassFetcher) {}

  buildQuery(bbox: OsmMunicipioInput["bbox"]): string {
    const [[minLon, minLat], [maxLon, maxLat]] = bbox;
    // Overpass bbox order is (south,west,north,east) = (minLat,minLon,maxLat,maxLon)
    const b = `(${minLat},${minLon},${maxLat},${maxLon})`;
    return (
      `[out:json][timeout:60];(` +
      `way["highway"~"${ROAD_CLASSES}"]${b};` +
      `nwr["amenity"="car_wash"]${b};` +
      `);out geom;`
    );
  }

  async fetchMunicipio(
    input: OsmMunicipioInput
  ): Promise<{ roads: OsmRoadRow[]; competitors: OsmCompetitorRow[] }> {
    const data = await this.fetchOverpass(this.buildQuery(input.bbox));
    const roads: OsmRoadRow[] = [];
    const competitors: OsmCompetitorRow[] = [];

    for (const el of data.elements ?? []) {
      const tags = el.tags ?? {};
      if (el.type === "way" && tags.highway && Array.isArray(el.geometry)) {
        roads.push({
          roadName: tags.name ?? tags.ref ?? tags.highway,
          geom: { type: "LineString", coordinates: el.geometry.map((p) => [p.lon, p.lat]) },
          roadClass: tags.highway,
          source: "OSM",
        });
      } else if (tags.amenity === "car_wash") {
        const lat = el.lat ?? el.geometry?.[0]?.lat;
        const lon = el.lon ?? el.geometry?.[0]?.lon;
        if (lat === undefined || lon === undefined) continue;
        const name = tags.name ?? "Car wash";
        competitors.push({
          source: "osm",
          sourceId: `${el.type}/${el.id}`,
          name,
          type: classifyCompetitor(name, 0, []),
          location: { type: "Point", coordinates: [lon, lat] },
          raw: el,
        });
      }
    }
    return { roads, competitors };
  }

  buildBuildingsQuery(bbox: OsmMunicipioInput["bbox"]): string {
    const [[minLon, minLat], [maxLon, maxLat]] = bbox;
    const b = `(${minLat},${minLon},${maxLat},${maxLon})`;
    return `[out:json][timeout:90];(way["building"]${b};relation["building"]${b};);out geom;`;
  }

  async fetchBuildings(input: OsmMunicipioInput): Promise<OsmBuildingRow[]> {
    const data = await this.fetchOverpass(this.buildBuildingsQuery(input.bbox));
    const rows: OsmBuildingRow[] = [];
    for (const el of data.elements ?? []) {
      if (el.type !== "way" || !Array.isArray(el.geometry) || el.geometry.length < 4) continue;
      const ring = el.geometry.map((p) => [p.lon, p.lat] as [number, number]);
      const first = ring[0];
      const last = ring[ring.length - 1];
      if (first[0] !== last[0] || first[1] !== last[1]) ring.push(first);
      rows.push({
        osmId: `${el.type}/${el.id}`,
        geom: { type: "MultiPolygon", coordinates: [[ring]] },
        tags: el.tags ?? {},
      });
    }
    return rows;
  }
}
