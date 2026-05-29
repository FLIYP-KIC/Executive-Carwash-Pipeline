import type { ArcGISClient, ArcGISFeature } from "./arcgis-client";
import type { LineStringGeoJSON } from "@cw/db";

export interface DtopFieldMap {
  roadName: string;
  aadt: string;
  year: string;
}

export interface TrafficSegmentRow {
  roadName: string;
  segmentName: string | null;
  geom: LineStringGeoJSON;
  aadt: number;
  aadtYear: number;
  source: "DTOP";
}

function asLineString(g: unknown): LineStringGeoJSON | null {
  if (!g || typeof g !== "object") return null;
  const geom = g as { type?: string; coordinates?: unknown };
  if (geom.type === "LineString" && Array.isArray(geom.coordinates)) {
    return geom as LineStringGeoJSON;
  }
  return null;
}

export class DtopAdapter {
  constructor(
    private readonly client: ArcGISClient,
    private readonly fields: DtopFieldMap
  ) {}

  async fetchSegments(): Promise<TrafficSegmentRow[]> {
    const features = await this.client.queryAll({
      where: "1=1",
      outFields: `${this.fields.roadName},${this.fields.aadt},${this.fields.year}`,
    });
    const rows: TrafficSegmentRow[] = [];
    for (const f of features) {
      const row = this.toRow(f);
      if (row) rows.push(row);
    }
    return rows;
  }

  private toRow(f: ArcGISFeature): TrafficSegmentRow | null {
    const props = f.properties;
    const aadtRaw = props[this.fields.aadt];
    const aadt = typeof aadtRaw === "number" ? aadtRaw : Number(aadtRaw);
    if (!Number.isFinite(aadt) || aadt <= 0) return null;
    const geom = asLineString(f.geometry);
    if (!geom) return null;
    const yearRaw = props[this.fields.year];
    const year = typeof yearRaw === "number" ? yearRaw : Number(yearRaw);
    return {
      roadName: String(props[this.fields.roadName] ?? "unknown"),
      segmentName: null,
      geom,
      aadt: Math.round(aadt),
      aadtYear: Number.isFinite(year) ? Math.round(year) : new Date().getFullYear(),
      source: "DTOP",
    };
  }
}
