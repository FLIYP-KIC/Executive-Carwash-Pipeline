import type { PointGeoJSON } from "@cw/db";
import type { CompetitorType } from "@cw/types";
import { classifyCompetitor } from "./competitor-classifier";

export type PlacesFetcher = (body: unknown) => Promise<{ places?: PlaceResult[] }>;

interface PlaceResult {
  id: string;
  displayName?: { text?: string };
  location?: { latitude: number; longitude: number };
  rating?: number;
  userRatingCount?: number;
  types?: string[];
  formattedAddress?: string;
}

export interface PlacesCompetitorRow {
  source: "google_places";
  sourceId: string;
  name: string;
  type: CompetitorType;
  location: PointGeoJSON;
  address: string | null;
  rating: number | null;
  ratingCount: number | null;
  raw: unknown;
}

export interface NearbyInput {
  /** center as [lon, lat] (config Municipio.centroid order) */
  center: [number, number];
  radiusM: number;
}

export class PlacesAdapter {
  constructor(private readonly fetchPlaces: PlacesFetcher) {}

  async searchNearby(input: NearbyInput): Promise<PlacesCompetitorRow[]> {
    const [lon, lat] = input.center;
    const data = await this.fetchPlaces({
      includedTypes: ["car_wash"],
      maxResultCount: 20,
      locationRestriction: {
        circle: { center: { latitude: lat, longitude: lon }, radius: input.radiusM },
      },
    });

    const rows: PlacesCompetitorRow[] = [];
    for (const p of data.places ?? []) {
      if (!p.location) continue;
      const name = p.displayName?.text ?? "Car wash";
      rows.push({
        source: "google_places",
        sourceId: p.id,
        name,
        type: classifyCompetitor(name, p.userRatingCount ?? 0, p.types ?? []),
        location: { type: "Point", coordinates: [p.location.longitude, p.location.latitude] },
        address: p.formattedAddress ?? null,
        rating: p.rating ?? null,
        ratingCount: p.userRatingCount ?? null,
        raw: p,
      });
    }
    return rows;
  }

  /** True if any operating establishment sits within radiusM of center. No type filter. */
  async hasBusinessNear(input: NearbyInput): Promise<boolean> {
    const [lon, lat] = input.center;
    const data = await this.fetchPlaces({
      maxResultCount: 1,
      locationRestriction: {
        circle: { center: { latitude: lat, longitude: lon }, radius: input.radiusM },
      },
    });
    return (data.places ?? []).length > 0;
  }
}
