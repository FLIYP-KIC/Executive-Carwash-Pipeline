export interface ParcelFilters {
  municipios: string[];
  lotTiers: string[];
  zoning: string[];
  minComposite: number;
  maxComposite: number;
  hasListing: boolean;
  taxDelinquent: boolean;
  hideDeveloped: boolean;
}

const DEFAULTS: ParcelFilters = {
  municipios: [], lotTiers: [], zoning: [],
  minComposite: 0, maxComposite: 100, hasListing: false, taxDelinquent: false,
  hideDeveloped: false,
};

export const EMPTY_FILTERS: ParcelFilters = { ...DEFAULTS };

const list = (v: string | null): string[] =>
  v ? v.split(",").map((s) => s.trim()).filter(Boolean) : [];

export function parseFilters(sp: URLSearchParams): ParcelFilters {
  return {
    municipios: list(sp.get("municipios")),
    lotTiers: list(sp.get("lotTiers")),
    zoning: list(sp.get("zoning")),
    minComposite: sp.get("minComposite") ? Number(sp.get("minComposite")) : DEFAULTS.minComposite,
    maxComposite: sp.get("maxComposite") ? Number(sp.get("maxComposite")) : DEFAULTS.maxComposite,
    hasListing: sp.get("hasListing") === "1",
    taxDelinquent: sp.get("taxDelinquent") === "1",
    hideDeveloped: sp.get("hideDeveloped") === "1",
  };
}

export function toSearchParams(f: ParcelFilters): URLSearchParams {
  const sp = new URLSearchParams();
  if (f.municipios.length) sp.set("municipios", f.municipios.join(","));
  if (f.lotTiers.length) sp.set("lotTiers", f.lotTiers.join(","));
  if (f.zoning.length) sp.set("zoning", f.zoning.join(","));
  if (f.minComposite !== DEFAULTS.minComposite) sp.set("minComposite", String(f.minComposite));
  if (f.maxComposite !== DEFAULTS.maxComposite) sp.set("maxComposite", String(f.maxComposite));
  if (f.hasListing) sp.set("hasListing", "1");
  if (f.taxDelinquent) sp.set("taxDelinquent", "1");
  if (f.hideDeveloped) sp.set("hideDeveloped", "1");
  return sp;
}

export function activeFilterCount(f: ParcelFilters): number {
  let n = 0;
  if (f.municipios.length) n++;
  if (f.lotTiers.length) n++;
  if (f.zoning.length) n++;
  if (f.minComposite !== DEFAULTS.minComposite) n++;
  if (f.maxComposite !== DEFAULTS.maxComposite) n++;
  if (f.hasListing) n++;
  if (f.taxDelinquent) n++;
  if (f.hideDeveloped) n++;
  return n;
}
