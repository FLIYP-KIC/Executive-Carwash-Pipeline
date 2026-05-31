"use server";

import { revalidatePath } from "next/cache";
import { triggerTask } from "@/lib/trigger-rerun";

const ALLOWED = new Set([
  "scrape.mipr-municipio",
  "score.compute-batch",
  "score.rollups",
  "health.check-staleness",
]);

export async function rerunTask(taskId: string, payload: Record<string, unknown>) {
  if (!ALLOWED.has(taskId)) return { ok: false, message: `Task ${taskId} not allowed` };
  const result = await triggerTask(taskId, payload);
  revalidatePath("/admin/health");
  return result;
}
