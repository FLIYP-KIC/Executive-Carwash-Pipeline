import { createClient } from "@/lib/supabase";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { RerunButton } from "./rerun-button";

type RunSummary = {
  pipeline_name: string;
  status: string;
  records_in: number | null;
  records_changed: number | null;
  records_failed: number | null;
  started_at: string;
  finished_at: string | null;
  age_hours: number | null;
};

const STATUS_VARIANT: Record<string, "default" | "secondary" | "destructive"> = {
  success: "default",
  partial: "secondary",
  failed: "destructive",
  running: "secondary",
};

const QUICK_RERUNS: { label: string; taskId: string; payload: Record<string, unknown> }[] = [
  { label: "MIPR — Dorado", taskId: "scrape.mipr-municipio", payload: { municipioCode: "DORADO" } },
  { label: "Score — Dorado", taskId: "score.compute-batch", payload: { municipioCode: "DORADO" } },
  { label: "Rollups", taskId: "score.rollups", payload: {} },
  { label: "Health check", taskId: "health.check-staleness", payload: {} },
];

export default async function HealthPage() {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("scrape_runs_summary");
  if (error) throw new Error(error.message);
  const runs = (data ?? []) as RunSummary[];

  return (
    <section aria-labelledby="health-h">
      <h1 id="health-h" className="text-2xl font-semibold tracking-tight">
        Pipeline Health
      </h1>
      <p className="mt-1 text-sm text-muted-foreground">
        Latest run per pipeline. Re-run a task on demand.
      </p>

      <Card className="mt-6 p-5">
        <h2 className="text-sm font-semibold">Manual re-run</h2>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          {QUICK_RERUNS.map((q) => (
            <div key={q.taskId} className="flex items-center justify-between rounded-md border p-3">
              <span className="text-sm">{q.label}</span>
              <RerunButton taskId={q.taskId} payload={q.payload} />
            </div>
          ))}
        </div>
        <p className="mt-2 text-xs text-muted-foreground">
          Requires TRIGGER_SECRET_KEY in the dashboard env; otherwise the button reports it&apos;s
          not configured.
        </p>
      </Card>

      <div className="mt-6 space-y-2">
        {runs.length === 0 && (
          <p className="text-sm text-muted-foreground">No pipeline runs recorded yet.</p>
        )}
        {runs.map((r) => (
          <div
            key={r.pipeline_name}
            className="flex items-center justify-between rounded-md border p-3 text-sm"
          >
            <div>
              <span className="font-medium">{r.pipeline_name}</span>
              <span className="ml-2 text-xs text-muted-foreground">
                {r.records_in ?? 0} in · {r.records_changed ?? 0} changed ·{" "}
                {r.records_failed ?? 0} failed
              </span>
            </div>
            <div className="flex items-center gap-3">
              <span className="text-xs text-muted-foreground">
                {r.age_hours != null ? `${r.age_hours}h ago` : "—"}
              </span>
              <Badge variant={STATUS_VARIANT[r.status] ?? "secondary"}>{r.status}</Badge>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
