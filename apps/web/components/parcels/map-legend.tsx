"use client";

import { useState } from "react";
import { SCORE_LEGEND, COMPETITOR_LEGEND, TRAFFIC_COLOR, OCCUPANCY_LEGEND } from "@/lib/legend-data";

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

          <div>
            <p className="mb-1 font-medium text-muted-foreground">Occupancy</p>
            <ul className="space-y-1">
              {OCCUPANCY_LEGEND.map((o) => (
                <li key={o.status} className="flex items-center gap-2">
                  <span
                    className="inline-block h-3 w-3 shrink-0 rounded-sm border"
                    style={{ borderColor: o.color }}
                  />
                  <span>{o.label}</span>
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
