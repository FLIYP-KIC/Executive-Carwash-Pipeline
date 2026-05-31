"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { resolveUserName, USER_COOKIE } from "@/lib/identity";

export async function setUserName(formData: FormData) {
  const name = resolveUserName(formData.get("name") as string | null);
  const jar = await cookies();
  jar.set(USER_COOKIE, name, {
    httpOnly: false,
    sameSite: "lax",
    maxAge: 60 * 60 * 24 * 365,
    path: "/",
  });
  revalidatePath("/", "layout");
}
