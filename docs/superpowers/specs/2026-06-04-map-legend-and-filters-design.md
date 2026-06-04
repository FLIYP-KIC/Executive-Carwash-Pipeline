# Design: Map Legend, Scoring/Zoning Reference & Parcel Filters

**Date:** 2026-06-04
**Status:** Draft — awaiting user review
**Surface:** `apps/web` (parcels view) — frontend only, no pipeline or DB changes
**Depends on:** Phase 2 dashboard (complete), existing `parcels_geojson` RPC

---

## 1. Problem

The parcels map (MapLibre + OSM raster) shades parcels by composite score and
plots competitors and traffic, but **nothing on screen explains what the colors,
dots, or lines mean**, and there are **no interactive filter controls** — today a
user has to hand-edit URL params to filter. Viewers also don't know what the
zoning codes or the five scoring dimensions mean.

This design adds three things, all client-side:

1. A **map legend** (visual key for colors/dots/lines).
2. A **scoring + zoning reference** (what the scores and zoning codes mean).
3. An **interactive filter panel** (left sidebar) for narrowing parcels.

## 2. Goals / Non-goals

**Goals**
- Make the map self-explanatory without external context.
- Let users filter parcels live with instant map + table updates.
- Keep filtered views shareable via URL.

**Non-goals (this version)**
- No database migration or RPC changes.
- No new data sources (real-estate listings remain a separate, blocked workstream).
- Server-side filtering / pagination (revisit only if parcel volume grows ~50k+).

## 3. Key insight: filter client-side

The `parcels_geojson` RPC already returns, per feature, **every field we filter
on**: `municipio_code`, `zoning_code`, `lot_tier`, `area_acres`, `tax_status`,
`has_active_listing`, and all five sub-scores (`composite_score`, `lot_score`,
`traffic_score`, `demographics_score`, `competition_score`,
`availability_score`).

Therefore all fine-grained filtering runs **in the browser** on the already-loaded
FeatureCollection. The map updates via `source.setData(filtered)` and the table
renders from the same filtered set, so the two are always in sync. No round-trips,
no migration.

## 4. Decisions (locked with user 2026-06-04)

- **Layout:** Filters in a collapsible **left sidebar**; legend as a **floating
  card overlay** in a map corner; scoring/zoning reference opens as a **slide-over
  dialog** behind a "?" button.
- **v1 filter set (core):** municipio · zoning code · lot tier · composite score
  range · has active listing · tax delinquent.
- **Filtering location:** client-side on loaded GeoJSON.

### Fast-follow (explicitly deferred, NOT in v1)
- Lot-size (`area_acres`) range slider.
- Per-dimension sub-score ranges (traffic, demographics, competition, availability).
- Competitor proximity / distance filter.

> Note for reviewer: the user originally mentioned "lot size" and "traffic score"
> in prose but selected only the core set. These two are parked here as fast-follow;
> pull them into v1 if desired — they are trivial because the data is already present.

## 5. Grounded reference content (from real config)

**Zoning codes** (PR JP *Calificación*, the four viable for express car wash —
`packages/config/src/index.ts`):

| Code | Meaning |
|------|---------|
| `C-I` | Comercial Intermedio |
| `C-T` | Comercial Turístico |
| `C-L` | Comercial Liviano |
| `I-L` | Industrial Liviano |

**Lot tiers** (`packages/types`): `tight` · `standard` · `generous` · `oversized`.
Exact acre thresholds to be read from the pipeline scoring config during
implementation so legend text is accurate.

**Composite scoring weights** (`scoringWeights`): Traffic 25% · Demographics 25% ·
Competition 20% · Availability 20% · Lot 10%.

**Composite score color stops** (`lib/score-color.ts`, reused — not redefined):
grey 0/unscored · red ≥20 (weak) · amber ≥35 (moderate) · green ≥50 (strong).

**Competitor types** (from `parcel-map.tsx`): modern_express red · self_serve
purple · full_service cyan · other grey. **Traffic** = blue lines.

## 6. Components (all in `apps/web`)

### 6.1 `lib/legend-data.ts` — reference single-source-of-truth
Exports typed arrays/maps for: score color stops + labels, competitor type →
color + label, traffic + listing keys, zoning code → full name, lot tier →
description, and the five scoring dimensions with weight + plain-English blurb.
Re-uses `SCORE_STOPS` from `score-color.ts` rather than duplicating colors.

### 6.2 `MapLegend` (client component)
Collapsible card overlay in a map corner. Renders only the keys relevant to the
currently-visible layers (e.g. traffic key hidden when traffic layer is off).
Collapses to an icon on small screens.

### 6.3 `ScoringReference` (client component)
A "?" button opening a slide-over/dialog explaining the five score dimensions
(with weights) and the zoning codes + lot tiers in plain English. Content sourced
from `legend-data.ts`.

### 6.4 `FilterPanel` (client component)
Left sidebar holding the core controls: municipio (multi-select), zoning
(multi-select of the four codes), lot tier (multi-select), composite score range
(slider), has-listing (toggle), tax-delinquent (toggle). Shows active-filter
count and a "Clear all" action. Collapses on mobile.

### 6.5 `lib/parcel-filter-predicate.ts` — `matchesFilters(props, filters)`
Pure, unit-tested function returning whether a parcel feature passes the active
filters. Drives both the map (`setData`) and the table.

### 6.6 Parcels page wiring
Promote the parcels view into a client island that owns filter state, derives the
filtered FeatureCollection + table rows, and syncs filters to the URL via an
extended `ParcelFilters` type and `toSearchParams`. Initial data load keeps using
the existing server RPC (all parcels, or by municipio).

## 7. Data flow

```
parcels_geojson RPC (server, initial load)
        │  full FeatureCollection
        ▼
Parcels client island ── filter state (URL-synced)
        │                         │
        │ matchesFilters()        │
        ▼                         ▼
  filtered FeatureCollection ──► MapLibre source.setData()  (map)
        │
        └────────────────────────► filtered rows            (table)

FilterPanel ─ writes ─► filter state
MapLegend / ScoringReference ─ read ─► legend-data.ts
```

## 8. Error handling & edge cases
- Empty result set: map shows no fills + table shows an empty state; filter count
  still visible so the user knows why.
- Unscored parcels (null composite): treated as score 0 for the range filter,
  matching the existing map color logic.
- Invalid/garbage URL params: parsed defensively (existing `parseFilters` pattern),
  fall back to defaults.
- Legend reflects only active layers to avoid implying hidden data.

## 9. Testing (per web testing rules)
- **Unit (TDD):** `matchesFilters` across each filter dimension and combinations;
  `legend-data` integrity (weights sum to 1.0; all four zoning codes mapped).
- **E2E (Playwright):** apply a filter → assert both map source and table update;
  open legend; open scoring reference; "Clear all" resets. Update existing 10
  specs as needed.
- **Visual regression:** 320 / 768 / 1024 / 1440 — verify sidebar + legend collapse
  and no overflow.

## 10. Risks
- **Scale:** client-side filtering is fine at current volume (hundreds–low
  thousands). Revisit server-side only past ~50k parcels.
- **Lot-tier thresholds:** must read exact acre cutoffs from scoring config during
  implementation (don't invent them).
- **E2E churn:** parcels-page refactor may touch existing specs.

## 11. Out of scope / future
Lot-size + sub-score + competitor-proximity filters (fast-follow); real-estate
listings data (separate blocked workstream); saved filter presets.
