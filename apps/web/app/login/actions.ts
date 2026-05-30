"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { isValidPasscode } from "@/lib/auth";

export async function submitPasscode(
  _prev: { error?: string },
  formData: FormData
): Promise<{ error?: string }> {
  const input = formData.get("passcode") as string | null;
  if (!isValidPasscode(input)) {
    return { error: "Incorrect passcode. Try again." };
  }
  const jar = await cookies();
  jar.set("dashboard_session", "1", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: 60 * 60 * 24 * 30,
    path: "/",
  });
  redirect("/");
}
