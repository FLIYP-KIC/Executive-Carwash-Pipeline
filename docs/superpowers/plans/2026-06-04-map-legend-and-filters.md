# Map Legend, Scoring/Zoning Reference & Parcel Filters — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a map legend, a scoring/zoning reference, and a left-sidebar filter panel to the parcels view so users understand the map and can narrow parcels.

**Architecture:** Frontend only, in `apps/web`. v1 filtering reuses the existing `parcels_geojson` RPC via URL params (the established pattern the table already uses) — the FilterPanel writes URL params, the server page re-fetches, and the map (`source.setData`) + table update automatically. The legend and scoring reference are static client components fed by a single `legend-data.ts` module. **No database or pipeline changes.**

**Tech Stack:** Next.js 15 (App Router, RSC) · React 19 · TypeScript · MapLibre GL · TanStack Table · Tailwind · Vitest · Playwright · pnpm workspace (`@cw/web`, `@cw/config`, `@cw/types`).

---

## Refinement vs. spec (read first)

The approved spec proposed a client-side filter predicate. During planning we confirmed the **chosen core filter set (municipio, zoning, lot tier, composite range, has-listing, tax-delinquent) is already fully supported by the `parcels_geojson` RPC and the existing `ParcelFilters` + `parseFilters`/`toSearchParams` URL helpers**, and the table already pushes filter URLs this way. So v1 reuses that flow (DRY, fewer moving parts, shareable URLs) instead of adding a parallel client-side engine. The client-side predicate is deferred to the fast-follow filters (traffic sub-score, acreage) that the RPC does not support.

## File Structure

- **Create** `apps/web/lib/legend-data.ts` — single source of truth for all legend/reference content (score colors+labels, competitor swatches, traffic color, zoning labels, lot-tier labels, scoring dimensions+weights). Reuses `SCORE_STOPS`.
- **Create** `apps/web/lib/legend-data.test.ts` — integrity tests.
- **Modify** `apps/web/lib/parcel-filters.ts` — export `EMPTY_FILTERS` and add `activeFilterCount()`.
- **Modify** `apps/web/lib/parcel-filters.test.ts` — tests for `activeFilterCount`.
- **Create** `apps/web/components/parcels/filter-panel.tsx` — left-sidebar client filter controls → URL params.
- **Create** `apps/web/components/parcels/map-legend.tsx` — collapsible legend overlay.
- **Create** `apps/web/components/parcels/scoring-reference.tsx` — "?" button + dialog explaining scores/zoning/tiers.
- **Modify** `apps/web/components/parcels/parcel-map.tsx` — render `<MapLegend>` reflecting active layers.
- **Modify** `apps/web/app/(dashboard)/parcels/page.tsx` — 2-column layout (sidebar + main) and `<ScoringReference>` button.
- **Create** `apps/web/e2e/parcels-filters.spec.ts` — E2E for legend, reference, and filtering.

**Commands (run from `car-wash-platform/`):**
- Unit: `pnpm --filter @cw/web test`
- Typecheck: `pnpm --filter @cw/web typecheck`
- Build: `pnpm --filter @cw/web build`
- E2E: `pnpm --filter @cw/web test:e2e`

---

### Task 1: Legend reference data module (`legend-data.ts`)

**Files:**
- Create: `apps/web/lib/legend-data.ts`
- Test: `apps/web/lib/legend-data.test.ts`

- [ ] **Step 1: Write the failing test**

Create `apps/web/lib/legend-data.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import {
  SCORE_LEGEND,
  SCORE_DIMENSIONS,
  ZONING_LABELS,
  LOT_TIER_LABELS,
  COMPETITOR_LEGEND,
} from "@/lib/legend-data";
import { SCORE_STOPS } from "@/lib/score-color";
import { viableZoningCodes } from "@cw/config";

describe("legend-data", () => {
  it("has one score-legend entry per color stop", () => {
    expect(SCORE_LEGEND).toHaveLength(SCORE_STOPS.length);
    for (const item of SCORE_LEGEND) {
      expect(item.color).toMatch(/^#/);
      expect(item.label.length).toBeGreaterThan(0);
      expect(item.range.length).toBeGreaterThan(0);
    }
  });

  it("scoring dimension weights sum to 1.0", () => {
    const sum = SCORE_DIMENSIONS.reduce((acc, d) => acc + d.weight, 0);
    expect(sum).toBeCloseTo(1.0, 5);
  });

  it("maps every viable zoning code to a non-empty label", () => {
    for (const code of viableZoningCodes) {
      expect(ZONING_LABELS[code]).toBeTruthy();
    }
  });

  it("labels all four lot tiers", () => {
    expect(Object.keys(LOT_TIER_LABELS).sort()).toEqual([
      "generous",
      "oversized",
      "standard",
      "tight",
    ]);
  });

  it("lists at least three competitor types", () => {
    expect(COMPETITOR_LEGEND.length).toBeGreaterThanOrEqual(3);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @cw/web test legend-data`
Expected: FAIL — cannot resolve `@/lib/legend-data`.

- [ ] **Step 3: Write the module**

Create `apps/web/lib/legend-data.ts`:

```ts
import { SCORE_STOPS } from "@/lib/score-color";
import { scoringWeights, viableZoningCodes } from "@cw/config";
import type { LotTier } from "@cw/types";

export interface SwatchItem {
  label: string;
  color: string;
}

export interface ScoreLegendItem extends SwatchItem {
  range: string;
}

// Labels parallel to SCORE_STOPS (grey, red, amber, green).
const SCORE_LABELS = ["No / low score", "Weak", "Moderate", "Strong"];

export const SCORE_LEGEND: ScoreLegendItem[] = SCORE_STOPS.map((stop, i) => {
  const next = SCORE_STOPS[i + 1];
  const range = next ? `${stop.threshold}–${next.threshold - 1}` : `${stop.threshold}+`;
  return { label: SCORE_LABELS[i] ?? `Tier ${i}`, color: stop.color, range };
});

// Competitor circle colors — mirror the match expression in parcel-map.tsx.
export const COMPETITOR_LEGEND: SwatchItem[] = [
  { label: "Modern express", color: "#dc2626" },
  { label: "Self-serve", color: "#7c3aed" },
  { label: "Full service", color: "#0891b2" },
  { label: "Other", color: "#6b7280" },
];

// Traffic line color — mirror parcel-map.tsx.
export const TRAFFIC_COLOR = "#2563eb";

// PR JP Calificación codes viable for express car wash.
export const ZONING_LABELS: Record<string, string> = {
  "C-I": "Comercial Intermedio",
  "C-T": "Comercial Turístico",
  "C-L": "Comercial Liviano",
  "I-L": "Industrial Liviano",
};

export const LOT_TIER_LABELS: Record<LotTier, string> = {
  tight: "Tight — smaller than ideal for the express format",
  standard: "Standard — fits a typical express tunnel and queue",
  generous: "Generous — comfortable site with extra stacking or retail room",
  oversized: "Oversized — larger than needed; may carry a cost premium",
};

export interface ScoreDimension {
  key: keyof typeof scoringWeights.weights;
  label: string;
  weight: number;
  blurb: string;
}

const W = scoringWeights.weights;

export const SCORE_DIMENSIONS: ScoreDimension[] = [
  { key: "traffic", label: "Traffic", weight: W.traffic, blurb: "Vehicle volume (AADT) on adjacent corridors — more passing cars means more wash potential." },
  { key: "demographics", label: "Demographics", weight: W.demographics, blurb: "Population density, income, and vehicle ownership in the trade area." },
  { key: "competition", label: "Competition", weight: W.competition, blurb: "Fewer or weaker nearby car washes score higher." },
  { key: "availability", label: "Availability", weight: W.availability, blurb: "How obtainable the parcel is — for-sale listings, tax status, ownership signals." },
  { key: "lot", label: "Lot", weight: W.lot, blurb: "Whether the lot's size and shape fit the express car-wash build." },
];
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter @cw/web test legend-data`
Expected: PASS (5 tests).

- [ ] **Step 5: Commit**

```bash
git add apps/web/lib/legend-data.ts apps/web/lib/legend-data.test.ts
git commit -m "feat(web): legend/scoring reference data module"
```

---

### Task 2: Filter helpers — `EMPTY_FILTERS` + `activeFilterCount`

**Files:**
- Modify: `apps/web/lib/parcel-filters.ts`
- Test: `apps/web/lib/parcel-filters.test.ts`

- [ ] **Step 1: Write the failing test**

Append to `apps/web/lib/parcel-filters.test.ts` (inside the existing file, after the last `it(...)`, before the closing `});` of the `describe`):

```ts
  it("counts active filter groups", () => {
    expect(activeFilterCount(EMPTY_FILTERS)).toBe(0);
    expect(
      activeFilterCount({
        ...EMPTY_FILTERS,
        municipios: ["DORADO"],
        hasListing: true,
      })
    ).toBe(2);
    expect(activeFilterCount({ ...EMPTY_FILTERS, minComposite: 30 })).toBe(1);
  });
```

Update the import line at the top of the file to include the new exports:

```ts
import {
  parseFilters,
  toSearchParams,
  activeFilterCount,
  EMPTY_FILTERS,
  type ParcelFilters,
} from "@/lib/parcel-filters";
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @cw/web test parcel-filters`
Expected: FAIL — `activeFilterCount`/`EMPTY_FILTERS` not exported.

- [ ] **Step 3: Add the helpers**

In `apps/web/lib/parcel-filters.ts`, add after the `DEFAULTS` constant:

```ts
export const EMPTY_FILTERS: ParcelFilters = { ...DEFAULTS };
```

And add at the end of the file:

```ts
export function activeFilterCount(f: ParcelFilters): number {
  let n = 0;
  if (f.municipios.length) n++;
  if (f.lotTiers.length) n++;
  if (f.zoning.length) n++;
  if (f.minComposite !== DEFAULTS.minComposite) n++;
  if (f.maxComposite !== DEFAULTS.maxComposite) n++;
  if (f.hasListing) n++;
  if (f.taxDelinquent) n++;
  return n;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter @cw/web test parcel-filters`
Expected: PASS (all parcel-filters tests).

- [ ] **Step 5: Commit**

```bash
git add apps/web/lib/parcel-filters.ts apps/web/lib/parcel-filters.test.ts
git commit -m "feat(web): EMPTY_FILTERS + activeFilterCount helpers"
```

---

### Task 3: FilterPanel component

**Files:**
- Create: `apps/web/components/parcels/filter-panel.tsx`

- [ ] **Step 1: Write the component**

Create `apps/web/components/parcels/filter-panel.tsx`:

```tsx
"use client";

import { useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { municipios, viableZoningCodes } from "@cw/config";
import type { LotTier } from "@cw/types";
import {
  parseFilters,
  toSearchParams,
  activeFilterCount,
  EMPTY_FILTERS,
  type ParcelFilters,
} from "@/lib/parcel-filters";
import { ZONING_LABELS } from "@/lib/legend-data";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";

const LOT_TIERS: LotTier[] = ["tight", "standard", "generous", "oversized"];

function toggle(list: string[], value: string): string[] {
  return list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
}

function clampScore(raw: string, fallback: number): number {
  const n = Number(raw);
  if (Number.isNaN(n)) return fallback;
  return Math.max(0, Math.min(100, n));
}

export function FilterPanel() {
  const router = useRouter();
  const sp = useSearchParams();
  const appliedKey = sp.toString();
  const applied = useMemo(
    () => parseFilters(new URLSearchParams(appliedKey)),
    [appliedKey]
  );

  const [draft, setDraft] = useState<ParcelFilters>(applied);
  const [lastKey, setLastKey] = useState(appliedKey);
  // Re-sync the draft if the URL changes (e.g. Clear, back/forward).
  if (appliedKey !== lastKey) {
    setLastKey(appliedKey);
    setDraft(applied);
  }

  const apply = () => router.push(`/parcels?${toSearchParams(draft).toString()}`);
  const clear = () => {
    setDraft(EMPTY_FILTERS);
    router.push("/parcels");
  };
  const count = activeFilterCount(applied);

  return (
    <aside aria-label="Parcel filters" className="w-full md:w-64 md:shrink-0">
      <div className="rounded-lg border p-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold">Filters</h2>
          {count > 0 && <Badge variant="secondary">{count} active</Badge>}
        </div>

        <fieldset className="mt-4">
          <legend className="text-xs font-medium text-muted-foreground">Municipio</legend>
          <div className="mt-2 grid gap-1.5">
            {municipios.map((m) => (
              <Label key={m.code} className="font-normal">
                <input
                  type="checkbox"
                  checked={draft.municipios.includes(m.code)}
                  onChange={() =>
                    setDraft((d) => ({ ...d, municipios: toggle(d.municipios, m.code) }))
                  }
                />
                {m.name}
              </Label>
            ))}
          </div>
        </fieldset>

        <fieldset className="mt-4">
          <legend className="text-xs font-medium text-muted-foreground">Zoning</legend>
          <div className="mt-2 grid gap-1.5">
            {viableZoningCodes.map((z) => (
              <Label key={z} className="font-normal">
                <input
                  type="checkbox"
                  checked={draft.zoning.includes(z)}
                  onChange={() => setDraft((d) => ({ ...d, zoning: toggle(d.zoning, z) }))}
                />
                {z} — {ZONING_LABELS[z] ?? z}
              </Label>
            ))}
          </div>
        </fieldset>

        <fieldset className="mt-4">
          <legend className="text-xs font-medium text-muted-foreground">Lot tier</legend>
          <div className="mt-2 grid gap-1.5">
            {LOT_TIERS.map((t) => (
              <Label key={t} className="font-normal capitalize">
                <input
                  type="checkbox"
                  checked={draft.lotTiers.includes(t)}
                  onChange={() => setDraft((d) => ({ ...d, lotTiers: toggle(d.lotTiers, t) }))}
                />
                {t}
              </Label>
            ))}
          </div>
        </fieldset>

        <fieldset className="mt-4">
          <legend className="text-xs font-medium text-muted-foreground">Composite score</legend>
          <div className="mt-2 flex items-center gap-2">
            <input
              type="number"
              min={0}
              max={100}
              value={draft.minComposite}
              aria-label="Minimum composite score"
              onChange={(e) =>
                setDraft((d) => ({ ...d, minComposite: clampScore(e.target.value, 0) }))
              }
              className="w-16 rounded-md border px-2 py-1 text-sm"
            />
            <span className="text-muted-foreground">to</span>
            <input
              type="number"
              min={0}
              max={100}
              value={draft.maxComposite}
              aria-label="Maximum composite score"
              onChange={(e) =>
                setDraft((d) => ({ ...d, maxComposite: clampScore(e.target.value, 100) }))
              }
              className="w-16 rounded-md border px-2 py-1 text-sm"
            />
          </div>
        </fieldset>

        <fieldset className="mt-4 grid gap-1.5">
          <legend className="text-xs font-medium text-muted-foreground">Status</legend>
          <Label className="mt-2 font-normal">
            <input
              type="checkbox"
              checked={draft.hasListing}
              onChange={(e) => setDraft((d) => ({ ...d, hasListing: e.target.checked }))}
            />
            Has active listing
          </Label>
          <Label className="font-normal">
            <input
              type="checkbox"
              checked={draft.taxDelinquent}
              onChange={(e) => setDraft((d) => ({ ...d, taxDelinquent: e.target.checked }))}
            />
            Tax delinquent
          </Label>
        </fieldset>

        <div className="mt-5 flex gap-2">
          <Button size="sm" onClick={apply}>
            Apply
          </Button>
          <Button size="sm" variant="secondary" onClick={clear}>
            Clear
          </Button>
        </div>
      </div>
    </aside>
  );
}
```

- [ ] **Step 2: Typecheck**

Run: `pnpm --filter @cw/web typecheck`
Expected: PASS (no type errors).

- [ ] **Step 3: Commit**

```bash
git add apps/web/components/parcels/filter-panel.tsx
git commit -m "feat(web): parcel FilterPanel sidebar (URL-param filters)"
```

---

### Task 4: MapLegend component + integrate into the map

**Files:**
- Create: `apps/web/components/parcels/map-legend.tsx`
- Modify: `apps/web/components/parcels/parcel-map.tsx`

- [ ] **Step 1: Write the MapLegend component**

Create `apps/web/components/parcels/map-legend.tsx`:

```tsx
"use client";

import { useState } from "react";
import { SCORE_LEGEND, COMPETITOR_LEGEND, TRAFFIC_COLOR } from "@/lib/legend-data";

interface MapLegendProps {
  showCompetitors: boolean;
  showTraffic: boolean;
}

export function MapLegend({ showCompetitors, showTraffic }: MapLegendProps) {
  const [open, setOpen] = useState(true);

  return (
    <div className="absolute bottom-3 left-3 z-10 max-w-[210px] rounded-lg border bg-background/95 p-3 text-xs shadow-sm backdrop-blur">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between font-semibold"
        aria-expanded={open}
      >
        Legend <span className="text-muted-foreground">{open ? "–" : "+"}</span>
      </button>

      {open && (
        <div className="mt-2 space-y-3">
          <div>
            <p className="mb-1 font-medium text-muted-foreground">Parcel score</p>
            <ul className="space-y-1">
              {SCORE_LEGEND.map((s) => (
                <li key={s.label} className="flex items-center gap-2">
                  <span
                    className="inline-block h-3 w-3 shrink-0 rounded-sm"
                    style={{ backgroundColor: s.color }}
                  />
                  <span>
                    {s.label}{" "}
                    <span className="text-muted-foreground">({s.range})</span>
                  </span>
                </li>
              ))}
            </ul>
          </div>

          {showCompetitors && (
            <div>
              <p className="mb-1 font-medium text-muted-foreground">Competitors</p>
              <ul className="space-y-1">
                {COMPETITOR_LEGEND.map((c) => (
                  <li key={c.label} className="flex items-center gap-2">
                    <span
                      className="inline-block h-3 w-3 shrink-0 rounded-full"
                      style={{ backgroundColor: c.color }}
                    />
                    <span>{c.label}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {showTraffic && (
            <div>
              <p className="mb-1 font-medium text-muted-foreground">Traffic</p>
              <div className="flex items-center gap-2">
                <span
                  className="inline-block h-1 w-4 shrink-0 rounded"
                  style={{ backgroundColor: TRAFFIC_COLOR }}
                />
                <span>Traffic corridor (AADT)</span>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
```

- [ ] **Step 2: Integrate into the map**

In `apps/web/components/parcels/parcel-map.tsx`, add the import near the other component imports:

```tsx
import { MapLegend } from "@/components/parcels/map-legend";
```

Then, in the returned JSX, add `<MapLegend>` as the last child inside the `relative` container (after the toggle-buttons `<div className="absolute right-3 top-3 …">…</div>`):

```tsx
      <MapLegend showCompetitors={showCompetitors} showTraffic={showTraffic} />
    </div>
  );
}
```

(The `showCompetitors` and `showTraffic` state already exist in the component.)

- [ ] **Step 3: Typecheck**

Run: `pnpm --filter @cw/web typecheck`
Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add apps/web/components/parcels/map-legend.tsx apps/web/components/parcels/parcel-map.tsx
git commit -m "feat(web): map legend overlay reflecting active layers"
```

---

### Task 5: ScoringReference dialog

**Files:**
- Create: `apps/web/components/parcels/scoring-reference.tsx`

- [ ] **Step 1: Write the component**

Create `apps/web/components/parcels/scoring-reference.tsx`:

```tsx
"use client";

import { useEffect, useState } from "react";
import { SCORE_DIMENSIONS, ZONING_LABELS, LOT_TIER_LABELS } from "@/lib/legend-data";
import { viableZoningCodes } from "@cw/config";
import { Button } from "@/components/ui/button";

export function ScoringReference() {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <>
      <Button
        size="sm"
        variant="secondary"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
      >
        What do the scores mean?
      </Button>

      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Scoring and zoning reference"
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
        >
          <div
            className="absolute inset-0 bg-black/40"
            onClick={() => setOpen(false)}
            aria-hidden="true"
          />
          <div className="relative max-h-[80vh] w-full max-w-lg overflow-y-auto rounded-lg border bg-background p-6 shadow-lg">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold">Scoring &amp; zoning reference</h2>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close"
                className="text-muted-foreground hover:text-foreground"
              >
                ✕
              </button>
            </div>

            <section className="mt-4">
              <h3 className="text-sm font-semibold">Composite score (0–100)</h3>
              <p className="mt-1 text-sm text-muted-foreground">
                A weighted blend of five dimensions:
              </p>
              <ul className="mt-2 space-y-2 text-sm">
                {SCORE_DIMENSIONS.map((d) => (
                  <li key={d.key}>
                    <span className="font-medium">{d.label}</span>{" "}
                    <span className="text-muted-foreground">
                      ({Math.round(d.weight * 100)}%)
                    </span>{" "}
                    — {d.blurb}
                  </li>
                ))}
              </ul>
            </section>

            <section className="mt-5">
              <h3 className="text-sm font-semibold">Zoning codes</h3>
              <ul className="mt-2 space-y-1 text-sm">
                {viableZoningCodes.map((z) => (
                  <li key={z}>
                    <span className="font-medium">{z}</span> — {ZONING_LABELS[z] ?? z}
                  </li>
                ))}
              </ul>
            </section>

            <section className="mt-5">
              <h3 className="text-sm font-semibold">Lot tiers</h3>
              <ul className="mt-2 space-y-1 text-sm">
                {Object.entries(LOT_TIER_LABELS).map(([tier, desc]) => (
                  <li key={tier}>
                    <span className="font-medium capitalize">{tier}</span> — {desc}
                  </li>
                ))}
              </ul>
            </section>
          </div>
        </div>
      )}
    </>
  );
}
```

- [ ] **Step 2: Typecheck**

Run: `pnpm --filter @cw/web typecheck`
Expected: PASS.

- [ ] **Step 3: Commit**

```bash
git add apps/web/components/parcels/scoring-reference.tsx
git commit -m "feat(web): scoring & zoning reference dialog"
```

---

### Task 6: Wire the parcels page into a 2-column layout

**Files:**
- Modify: `apps/web/app/(dashboard)/parcels/page.tsx`

- [ ] **Step 1: Update the imports**

At the top of `apps/web/app/(dashboard)/parcels/page.tsx`, add after the existing component imports:

```tsx
import { FilterPanel } from "@/components/parcels/filter-panel";
import { ScoringReference } from "@/components/parcels/scoring-reference";
```

- [ ] **Step 2: Replace the default export**

Replace the entire `export default function ParcelsPage(...)` block with:

```tsx
export default function ParcelsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <section aria-labelledby="parcels-h">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 id="parcels-h" className="text-2xl font-semibold tracking-tight">
            Parcels
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Filter and sort to organize candidates. Click a parcel (map or row) for detail.
          </p>
        </div>
        <ScoringReference />
      </div>

      <div className="mt-6 flex flex-col gap-6 md:flex-row">
        <Suspense fallback={null}>
          <FilterPanel />
        </Suspense>
        <div className="min-w-0 flex-1">
          <Suspense
            fallback={<p className="text-sm text-muted-foreground">Loading parcels…</p>}
          >
            <ParcelsContent searchParams={searchParams} />
          </Suspense>
        </div>
      </div>
    </section>
  );
}
```

(`ParcelsContent`, `ParcelProps`, and the imports of `Suspense`, `createClient`, `parseFilters`, `ParcelsTable`, `ParcelMap` remain unchanged.)

- [ ] **Step 3: Typecheck + build**

Run: `pnpm --filter @cw/web typecheck && pnpm --filter @cw/web build`
Expected: PASS — all routes compile, `/parcels` included.

- [ ] **Step 4: Commit**

```bash
git add "apps/web/app/(dashboard)/parcels/page.tsx"
git commit -m "feat(web): parcels page 2-column layout with filters + reference"
```

---

### Task 7: E2E coverage + full verification

**Files:**
- Create: `apps/web/e2e/parcels-filters.spec.ts`

- [ ] **Step 1: Write the E2E spec**

Create `apps/web/e2e/parcels-filters.spec.ts`:

```ts
import { test, expect, type Page } from "@playwright/test";

async function login(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Passcode").fill("ExecutiveDashboard");
  await page.getByRole("button", { name: /enter/i }).click();
  await expect(page).toHaveURL("/");
}

test("parcels map shows the legend", async ({ page }) => {
  await login(page);
  await page.goto("/parcels");
  await expect(page.getByRole("button", { name: /^Legend/ })).toBeVisible();
  await expect(page.getByText("Parcel score")).toBeVisible();
});

test("scoring reference dialog opens and closes", async ({ page }) => {
  await login(page);
  await page.goto("/parcels");
  await page.getByRole("button", { name: /what do the scores mean/i }).click();
  await expect(
    page.getByRole("heading", { name: /scoring & zoning reference/i })
  ).toBeVisible();
  await page.getByRole("button", { name: "Close" }).click();
  await expect(
    page.getByRole("heading", { name: /scoring & zoning reference/i })
  ).toHaveCount(0);
});

test("applying a municipio filter updates the URL", async ({ page }) => {
  await login(page);
  await page.goto("/parcels");
  // Check the first municipio checkbox inside the Filters sidebar.
  const sidebar = page.getByRole("complementary", { name: "Parcel filters" });
  await sidebar.getByRole("checkbox").first().check();
  await sidebar.getByRole("button", { name: "Apply" }).click();
  await expect(page).toHaveURL(/municipios=/);
});

test("clear resets filters", async ({ page }) => {
  await login(page);
  await page.goto("/parcels?municipios=DORADO");
  const sidebar = page.getByRole("complementary", { name: "Parcel filters" });
  await sidebar.getByRole("button", { name: "Clear" }).click();
  await expect(page).toHaveURL(/\/parcels$/);
});
```

- [ ] **Step 2: Run the new E2E spec**

Run: `pnpm --filter @cw/web test:e2e parcels-filters`
Expected: PASS (4 tests). If the dev server/login flow needs the existing Playwright webServer config, it is already configured in `playwright.config.ts`.

- [ ] **Step 3: Run the full unit + E2E suite (regression)**

Run: `pnpm --filter @cw/web test && pnpm --filter @cw/web test:e2e`
Expected: PASS — existing parcels/table/workflow specs still green (the 2-column refactor keeps the map canvas and table intact).

- [ ] **Step 4: Final build**

Run: `pnpm --filter @cw/web build`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web/e2e/parcels-filters.spec.ts
git commit -m "test(web): e2e for legend, scoring reference, and filters"
```

---

## Manual verification (per web testing rules)

After Task 7, manually confirm at breakpoints **320 / 768 / 1024 / 1440**:
- [ ] Filter sidebar stacks above the map on mobile (`flex-col`) and sits left on `md+` (`md:flex-row`).
- [ ] Legend overlay does not overflow the map container; collapses via its toggle.
- [ ] Scoring reference dialog scrolls within `max-h-[80vh]` and closes via ✕, backdrop click, and Escape.
- [ ] Applying filters updates both the map fills and the table rows (same filtered set).

## Out of scope (fast-follow, not this plan)
- Lot-size (acreage) range slider and per-dimension sub-score range filters (require either client-side predicate or new RPC params).
- Competitor-proximity filter.
- Saved filter presets.
- Real-estate listings data ingestion (separate blocked workstream).
```
