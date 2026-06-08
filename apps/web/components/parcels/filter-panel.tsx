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
import { ZONING_LABELS, LOT_TIER_RANGES } from "@/lib/legend-data";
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
              <Label key={t} className="font-normal">
                <input
                  type="checkbox"
                  checked={draft.lotTiers.includes(t)}
                  onChange={() => setDraft((d) => ({ ...d, lotTiers: toggle(d.lotTiers, t) }))}
                />
                <span className="capitalize">{t}</span>
                <span className="text-muted-foreground">({LOT_TIER_RANGES[t]})</span>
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
          <Label className="font-normal">
            <input
              type="checkbox"
              checked={draft.hideDeveloped}
              onChange={(e) => setDraft((d) => ({ ...d, hideDeveloped: e.target.checked }))}
            />
            Hide developed parcels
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
