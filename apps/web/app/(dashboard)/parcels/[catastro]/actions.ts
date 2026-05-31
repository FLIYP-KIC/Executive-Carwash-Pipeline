"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase";
import { resolveUserName, USER_COOKIE } from "@/lib/identity";

async function actor(): Promise<string> {
  const jar = await cookies();
  return resolveUserName(jar.get(USER_COOKIE)?.value);
}

export async function addNote(catastro: string, formData: FormData) {
  const body = String(formData.get("body") ?? "").trim();
  if (!body) return;
  const supabase = createClient();
  const author = await actor();
  const { error } = await supabase.from("parcel_notes").insert({ catastro, author, body });
  if (error) throw new Error(error.message);
  revalidatePath(`/parcels/${catastro}`);
  revalidatePath("/activity");
}

export async function addTag(catastro: string, tag: string) {
  const clean = tag.trim().toLowerCase();
  if (!clean) return;
  const supabase = createClient();
  const added_by = await actor();
  const { error } = await supabase
    .from("parcel_tags")
    .upsert({ catastro, tag: clean, added_by }, { onConflict: "catastro,tag" });
  if (error) throw new Error(error.message);
  revalidatePath(`/parcels/${catastro}`);
  revalidatePath("/shortlist");
  revalidatePath("/activity");
}

export async function removeTag(catastro: string, tag: string) {
  const supabase = createClient();
  const { error } = await supabase
    .from("parcel_tags")
    .delete()
    .eq("catastro", catastro)
    .eq("tag", tag);
  if (error) throw new Error(error.message);
  revalidatePath(`/parcels/${catastro}`);
  revalidatePath("/shortlist");
}

export async function moveDdStage(catastro: string, stage: string) {
  const supabase = createClient();
  const who = await actor();
  // Close any open stage row, then open the new one.
  const { error: closeErr } = await supabase
    .from("dd_stages")
    .update({ exited_at: new Date().toISOString() })
    .eq("catastro", catastro)
    .is("exited_at", null);
  if (closeErr) throw new Error(closeErr.message);
  const { error } = await supabase
    .from("dd_stages")
    .insert({ catastro, stage, assigned_to: who });
  if (error) throw new Error(error.message);
  revalidatePath(`/parcels/${catastro}`);
  revalidatePath("/dd");
  revalidatePath("/activity");
}
