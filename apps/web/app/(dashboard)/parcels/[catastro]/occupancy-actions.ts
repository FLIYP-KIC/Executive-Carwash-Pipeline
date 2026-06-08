"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase";
import { resolveUserName, USER_COOKIE } from "@/lib/identity";

const VALID_STATUSES = ["vacant", "likely_developed", "developed", "unknown"] as const;
type OccupancyStatus = (typeof VALID_STATUSES)[number];

function isValidStatus(value: string): value is OccupancyStatus {
  return (VALID_STATUSES as readonly string[]).includes(value);
}

async function actor(): Promise<string> {
  const jar = await cookies();
  return resolveUserName(jar.get(USER_COOKIE)?.value);
}

export async function setOccupancyOverride(catastro: string, formData: FormData): Promise<void> {
  const status = String(formData.get("status") ?? "");
  const note = String(formData.get("note") ?? "").trim().slice(0, 500);
  if (!catastro) throw new Error("catastro required");
  if (!isValidStatus(status)) throw new Error("invalid status");

  const supabase = createClient();
  const overrideBy = await actor();
  const { error } = await supabase.from("parcel_occupancy").upsert(
    {
      catastro,
      override_status: status,
      override_note: note || null,
      override_by: overrideBy,
      override_at: new Date().toISOString(),
    },
    { onConflict: "catastro" }
  );
  if (error) throw new Error(error.message);
  revalidatePath(`/parcels/${catastro}`);
  revalidatePath("/parcels");
}

export async function clearOccupancyOverride(catastro: string): Promise<void> {
  if (!catastro) throw new Error("catastro required");
  const supabase = createClient();
  const { error } = await supabase
    .from("parcel_occupancy")
    .update({ override_status: null, override_note: null, override_by: null, override_at: null })
    .eq("catastro", catastro);
  if (error) throw new Error(error.message);
  revalidatePath(`/parcels/${catastro}`);
  revalidatePath("/parcels");
}
