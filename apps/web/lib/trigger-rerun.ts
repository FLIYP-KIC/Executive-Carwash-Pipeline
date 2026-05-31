import "server-only";

export interface RerunResult {
  ok: boolean;
  message: string;
}

// Triggers a Trigger.dev task via REST. TRIGGER_SECRET_KEY is server-only.
export async function triggerTask(taskId: string, payload: unknown = {}): Promise<RerunResult> {
  const key = process.env.TRIGGER_SECRET_KEY;
  if (!key) return { ok: false, message: "TRIGGER_SECRET_KEY not configured" };
  try {
    const res = await fetch(
      `https://api.trigger.dev/api/v1/tasks/${encodeURIComponent(taskId)}/trigger`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify({ payload }),
      }
    );
    if (!res.ok) {
      const text = await res.text();
      return { ok: false, message: `Trigger ${res.status}: ${text.slice(0, 200)}` };
    }
    const json = (await res.json()) as { id?: string };
    return { ok: true, message: `Queued run ${json.id ?? "(unknown id)"}` };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "request failed" };
  }
}
