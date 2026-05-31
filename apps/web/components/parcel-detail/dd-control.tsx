"use client";

import { useRouter } from "next/navigation";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ALL_STAGES } from "@/lib/dd-stages";
import { moveDdStage } from "@/app/(dashboard)/parcels/[catastro]/actions";

export function DdControl({
  catastro,
  currentStage,
}: {
  catastro: string;
  currentStage: string | null;
}) {
  const router = useRouter();
  return (
    <Card className="p-5">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-medium">Due diligence</h2>
        <Badge variant="secondary">{currentStage ?? "Not started"}</Badge>
      </div>
      <div className="mt-3">
        <Select
          onValueChange={async (v) => {
            await moveDdStage(catastro, String(v));
            router.refresh();
          }}
        >
          <SelectTrigger className="w-full">
            <SelectValue placeholder="Move to stage…" />
          </SelectTrigger>
          <SelectContent>
            {ALL_STAGES.map((s) => (
              <SelectItem key={s} value={s}>
                {s}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </Card>
  );
}
