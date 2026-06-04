"use client";

import { useEffect, useState } from "react";
import {
  SCORE_DIMENSIONS,
  ZONING_LABELS,
  LOT_TIER_LABELS,
  LOT_TIER_RANGES,
} from "@/lib/legend-data";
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
                    <span className="font-medium capitalize">{tier}</span>{" "}
                    <span className="text-muted-foreground">
                      ({LOT_TIER_RANGES[tier as keyof typeof LOT_TIER_RANGES]})
                    </span>{" "}
                    — {desc}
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
