"use client";

import { useRef } from "react";
import { useRouter } from "next/navigation";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { OCCUPANCY_LEGEND } from "@/lib/legend-data";
import {
  setOccupancyOverride,
  clearOccupancyOverride,
} from "@/app/(dashboard)/parcels/[catastro]/occupancy-actions";

export interface OccupancyDetail {
  catastro: string;
  effectiveStatus: string | null;
  isOverride: boolean;
  confidence: number | null;
  coveragePct: number | null;
  buildingCount: number | null;
  hasNearbyBusiness: boolean | null;
}

const STATUS_LABELS: Record<string, string> = Object.fromEntries(
  OCCUPANCY_LEGEND.map((o) => [o.status, o.label])
);

function statusBadgeVariant(status: string): "default" | "secondary" | "destructive" {
  if (status === "developed") return "destructive";
  if (status === "vacant") return "default";
  return "secondary";
}

export function OccupancyCard({
  catastro,
  effectiveStatus,
  isOverride,
  confidence,
  coveragePct,
  buildingCount,
  hasNearbyBusiness,
}: OccupancyDetail) {
  const formRef = useRef<HTMLFormElement>(null);
  const router = useRouter();

  return (
    <Card className="p-5">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-medium">Occupancy</h2>
        {effectiveStatus ? (
          <Badge variant={statusBadgeVariant(effectiveStatus)}>
            {STATUS_LABELS[effectiveStatus] ?? effectiveStatus.replace("_", " ")}
            {isOverride ? " · manual" : ""}
          </Badge>
        ) : (
          <span className="text-sm text-muted-foreground">not analyzed</span>
        )}
      </div>

      <dl className="mt-4 grid grid-cols-2 gap-y-2 text-sm">
        <dt className="text-muted-foreground">Confidence</dt>
        <dd className="text-right">
          {confidence != null ? `${Math.round(Number(confidence) * 100)}%` : "—"}
        </dd>
        <dt className="text-muted-foreground">Building coverage</dt>
        <dd className="text-right">{coveragePct != null ? `${coveragePct}%` : "—"}</dd>
        <dt className="text-muted-foreground">Buildings on site</dt>
        <dd className="text-right">{buildingCount ?? "—"}</dd>
        <dt className="text-muted-foreground">Nearby business</dt>
        <dd className="text-right">
          {hasNearbyBusiness == null ? "—" : hasNearbyBusiness ? "Yes" : "No"}
        </dd>
      </dl>

      <form
        ref={formRef}
        action={async (fd) => {
          await setOccupancyOverride(catastro, fd);
          formRef.current?.reset();
          router.refresh();
        }}
        className="mt-4 space-y-2 border-t pt-4"
      >
        <Label htmlFor={`override-status-${catastro}`} className="text-xs text-muted-foreground">
          Manual override
        </Label>
        <div className="flex flex-wrap items-center gap-2">
          <select
            id={`override-status-${catastro}`}
            name="status"
            defaultValue={effectiveStatus ?? "vacant"}
            className="rounded-md border bg-background px-2 py-1 text-sm"
          >
            {OCCUPANCY_LEGEND.map((o) => (
              <option key={o.status} value={o.status}>
                {o.label}
              </option>
            ))}
          </select>
          <input
            name="note"
            placeholder="Note (optional)"
            maxLength={500}
            className="min-w-[10rem] flex-1 rounded-md border bg-background px-2 py-1 text-sm"
          />
          <Button type="submit" size="sm">
            Save override
          </Button>
          {isOverride && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={async () => {
                await clearOccupancyOverride(catastro);
                router.refresh();
              }}
            >
              Clear override
            </Button>
          )}
        </div>
      </form>
    </Card>
  );
}
