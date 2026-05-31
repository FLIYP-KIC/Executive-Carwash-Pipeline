"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase";

function slugEmail(name: string): string {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ".")
    .replace(/^\.|\.$/g, "");
  return `${slug || "member"}@team.local`;
}

export async function addMember(formData: FormData) {
  const displayName = String(formData.get("display_name") ?? "").trim();
  if (!displayName) return;
  const emailRaw = String(formData.get("email") ?? "").trim();
  const email = emailRaw || slugEmail(displayName);
  const supabase = createClient();
  const { error } = await supabase
    .from("team_members")
    .upsert({ email, display_name: displayName, is_active: true }, { onConflict: "email" });
  if (error) throw new Error(error.message);
  revalidatePath("/admin/team");
  revalidatePath("/", "layout");
}

export async function setActive(email: string, isActive: boolean) {
  const supabase = createClient();
  const { error } = await supabase
    .from("team_members")
    .update({ is_active: isActive })
    .eq("email", email);
  if (error) throw new Error(error.message);
  revalidatePath("/admin/team");
  revalidatePath("/", "layout");
}

export async function removeMember(email: string) {
  const supabase = createClient();
  const { error } = await supabase.from("team_members").delete().eq("email", email);
  if (error) throw new Error(error.message);
  revalidatePath("/admin/team");
  revalidatePath("/", "layout");
}
