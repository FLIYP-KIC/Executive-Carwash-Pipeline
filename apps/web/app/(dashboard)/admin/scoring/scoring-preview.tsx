"use client";

import { useMemo, useState } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  normalizeWeights,
  recomputeComposite,
  type Weights,
  type DimScores,
} from "@/lib/scoring-preview";

export interface ParcelDims extends DimScores {
  catastro: string;
  currentComposite: number | null;
}

const DIM_KEYS: (keyof Weights)[] = ["lot", "traffic", "demographics", "competition", "availability"];

export function ScoringPreview({
  baseline,
  parcels,
}: {
  baseline: Weights;
  parcels: ParcelDims[];
}) {
  const [weights, setWeights] = useState<Weights>(baseline);
  const sum = DIM_KEYS.reduce((s, k) => s + weights[k], 0);

  const ranked = useMemo(() => {
    return parcels
      .map((p) => ({
        catastro: p.catastro,
        current: p.currentComposite,
        preview: recomputeComposite(p, weights),
      }))
      .sort((a, b) => b.preview - a.preview)
      .slice(0, 25);
  }, [parcels, weights]);

  return (
    <div className="mt-6 grid gap-6 lg:grid-cols-2">
      <Card className="p-5">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold">Weights</h2>
          <span
            className={`text-xs ${
              Math.abs(sum - 1) < 0.001 ? "text-muted-foreground" : "text-destructive"
            }`}
          >
            sum {sum.toFixed(2)}
          </span>
        </div>
        <div className="mt-4 space-y-4">
          {DIM_KEYS.map((k) => (
            <div key={k}>
              <div className="flex justify-between text-sm">
                <span className="capitalize">{k}</span>
                <span className="tabular-nums">{weights[k].toFixed(2)}</span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={weights[k]}
                onChange={(e) => setWeights((w) => ({ ...w, [k]: Number(e.target.value) }))}
                className="w-full"
              />
            </div>
          ))}
        </div>
        <div className="mt-4 flex gap-2">
          <Button size="sm" variant="outline" onClick={() => setWeights(normalizeWeights(weights))}>
            Normalize to 1.00
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setWeights(baseline)}>
            Reset
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => navigator.clipboard?.writeText(JSON.stringify(weights, null, 2))}
          >
            Copy weights
          </Button>
        </div>
        <p className="mt-3 text-xs text-muted-foreground">
          Preview only — adopt by pasting weights into <code>@cw/config</code> and bumping{" "}
          <code>scoring_version</code>.
        </p>
      </Card>

      <Card className="p-5">
        <h2 className="text-sm font-semibold">Top 25 under these weights</h2>
        <ol className="mt-3 space-y-1 text-sm">
          {ranked.map((r, i) => (
            <li key={r.catastro} className="flex items-center justify-between">
              <span className="text-muted-foreground">
                {i + 1}. {r.catastro}
              </span>
              <span className="flex items-center gap-2">
                <Badge>{r.preview}</Badge>
                <span className="text-xs text-muted-foreground">was {r.current ?? "—"}</span>
              </span>
            </li>
          ))}
        </ol>
      </Card>
    </div>
  );
}
