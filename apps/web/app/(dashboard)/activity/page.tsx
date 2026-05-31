import Link from "next/link";
import { createClient } from "@/lib/supabase";
import { Badge } from "@/components/ui/badge";

type ActivityRow = {
  ts: string;
  kind: string;
  actor: string;
  catastro: string | null;
  summary: string;
};

const KIND_LABEL: Record<string, string> = {
  pipeline: "Pipeline",
  note: "Note",
  tag: "Tag",
  dd: "DD",
};

export default async function ActivityPage() {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("activity_feed", { p_limit: 100 });
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as ActivityRow[];

  return (
    <section aria-labelledby="activity-h">
      <h1 id="activity-h" className="text-2xl font-semibold tracking-tight">
        Activity
      </h1>
      <p className="mt-1 text-sm text-muted-foreground">Recent pipeline + team events.</p>

      <ul className="mt-6 space-y-2">
        {rows.length === 0 && <li className="text-sm text-muted-foreground">No activity yet.</li>}
        {rows.map((r, i) => (
          <li key={i} className="flex items-center gap-3 rounded-md border p-3 text-sm">
            <Badge variant="secondary" className="shrink-0">
              {KIND_LABEL[r.kind] ?? r.kind}
            </Badge>
            <span className="flex-1">
              {r.summary}
              {r.catastro && (
                <>
                  {" · "}
                  <Link
                    href={`/parcels/${r.catastro}`}
                    className="text-muted-foreground hover:underline"
                  >
                    {r.catastro}
                  </Link>
                </>
              )}
            </span>
            <span className="shrink-0 text-xs text-muted-foreground">
              {r.actor} · {new Date(r.ts).toLocaleString()}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
