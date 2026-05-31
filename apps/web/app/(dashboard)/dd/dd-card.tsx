"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ALL_STAGES } from "@/lib/dd-stages";
import { moveDdStage } from "@/app/(dashboard)/parcels/[catastro]/actions";

export function DdCard({
  catastro,
  municipio,
  stage,
}: {
  catastro: string;
  municipio: string;
  stage: string;
}) {
  const router = useRouter();
  return (
    <div className="rounded-md border bg-card p-3 text-sm">
      <Link href={`/parcels/${catastro}`} className="font-medium hover:underline">
        {catastro}
      </Link>
      <p className="text-xs text-muted-foreground">{municipio}</p>
      <Select
        value={stage}
        onValueChange={async (v) => {
          await moveDdStage(catastro, String(v));
          router.refresh();
        }}
      >
        <SelectTrigger className="mt-2 h-7 text-xs">
          <SelectValue />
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
  );
}
