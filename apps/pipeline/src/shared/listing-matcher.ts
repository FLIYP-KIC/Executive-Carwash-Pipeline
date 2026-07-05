import { clamp } from "../scoring/curves";

const DISTANCE_CUTOFF_M = 500;

export interface MatchInput {
  distanceM: number;
  listingAreaM2: number | null;
  parcelAreaM2: number | null;
}

/**
 * Confidence in [0,1]. Distance is the dominant signal (0m→1.0, 500m→0);
 * area agreement adds up to +0.2 when both areas are known and within 20%.
 */
export function scoreMatch(input: MatchInput): number {
  if (input.distanceM > DISTANCE_CUTOFF_M) return 0;
  const distScore = 1 - input.distanceM / DISTANCE_CUTOFF_M; // 1.0 → 0
  let areaBonus = 0;
  if (input.listingAreaM2 && input.parcelAreaM2) {
    const ratio = Math.min(input.listingAreaM2, input.parcelAreaM2) /
      Math.max(input.listingAreaM2, input.parcelAreaM2);
    if (ratio >= 0.8) areaBonus = 0.2 * ((ratio - 0.8) / 0.2);
  }
  return clamp(Number((0.8 * distScore + areaBonus).toFixed(2)), 0, 1);
}

const PR_LAT = [17.5, 18.8] as const;
const PR_LON = [-68.0, -65.0] as const;
const GEOCODE_MISS_RETRY_DAYS = 30;

/** Coordinates persisted by the scraper in listings.raw (numbers, PR-bounded). */
export function extractCoords(raw: unknown): { lat: number; lon: number } | null {
  if (raw === null || typeof raw !== "object") return null;
  const { lat, lon } = raw as { lat?: unknown; lon?: unknown };
  if (typeof lat !== "number" || typeof lon !== "number") return null;
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  if (lat < PR_LAT[0] || lat > PR_LAT[1] || lon < PR_LON[0] || lon > PR_LON[1]) return null;
  return { lat, lon };
}

/** True while a previous match attempt's miss stamp is within the retry window. */
export function isGeocodeMissFresh(raw: unknown, now: Date): boolean {
  if (raw === null || typeof raw !== "object") return false;
  const stamp = (raw as { geocodeMissAt?: unknown }).geocodeMissAt;
  if (typeof stamp !== "string") return false;
  const t = Date.parse(stamp);
  if (!Number.isFinite(t)) return false;
  return now.getTime() - t < GEOCODE_MISS_RETRY_DAYS * 24 * 60 * 60 * 1000;
}
