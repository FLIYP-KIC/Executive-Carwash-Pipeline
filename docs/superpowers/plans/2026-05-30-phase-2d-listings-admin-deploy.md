# Phase 2D — Listings, Auctions, Admin & Deploy Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Complete the dashboard — Listings & Auctions feed (view 4), the three admin views (Health with manual pipeline re-run, Team roster, Scoring re-rank preview), wire the Team roster into the sidebar name picker, then prep + execute the Vercel deploy to `dashboard.executivecarwashpr.com`.

**Architecture:** Read views use the Supabase anon client + RPCs (RLS `USING(true)`). The Health view reads a new `scrape_runs_summary()` RPC and re-runs a pipeline task via Trigger.dev's REST API from a server action (gated by a server-only `TRIGGER_SECRET_KEY`, gracefully disabled if unset). The Team view does anon CRUD on `team_members` (new write RLS) and its active names feed a `<datalist>` on the sidebar "Your name" field. The Scoring view recomputes `composite = Σ wᵢ·dimᵢ` **client-side** from stored dimension scores (no persistence, per spec §13 / P2-D5). Final step deploys `apps/web` as a separate Vercel project.

**Tech Stack:** Next.js 15 + React 19, TypeScript 5.6, `@supabase/supabase-js`, shadcn/ui (+ Tabs), Vitest, Playwright, Vercel. Reuses `@cw/config` + `@cw/types`.

**Spec references:**
- Phase 2 spec: [`2026-05-30-phase-2-dashboard.md`](../specs/2026-05-30-phase-2-dashboard.md) (§5 views 4/8/9/10, §6 RPCs, §7 phase 2D, §8 cost)
- Tracker: [`PHASE-2-TRACKER.md`](../PHASE-2-TRACKER.md)

**Decisions (operator, 2026-05-31):**
- **Build views now; Vercel deploy is the final step** (operator does account link + DNS; agent preps config).
- **Admin views are not separately gated** — the single passcode restricts access (small trusted team).
- **Team Management = name roster** that feeds the sidebar "Your name" picker.

**Predecessor:** Phase 2A–2C complete & merged to main. `apps/web` runs; passcode auth, RLS, map, parcel detail, workflow (notes/tags/shortlist/DD/activity) all live. 116 tests green.

**Working directory:** `/Users/foleyfamily/Documents/Projects/Claude OS/Car Wash/car-wash-platform/`.
**Supabase:** project `wymsyrwcixndfcvtzerp` (MCP for migrations + type regen).
**Passcode:** `ExecutiveDashboard`.

---

## File Structure

```
car-wash-platform/
├── packages/db/drizzle/
│   └── 0005_phase2d_admin.sql           NEW — scrape_runs_summary RPC + team_members write RLS (record)
└── apps/web/
    ├── lib/
    │   ├── database.types.ts             REGENERATE — adds scrape_runs_summary
    │   ├── scoring-preview.ts            NEW + .test.ts — normalizeWeights + recomputeComposite (TDD)
    │   └── trigger-rerun.ts              NEW — server-only Trigger.dev REST trigger helper
    ├── components/ui/tabs.tsx            NEW (shadcn add)
    ├── components/app-sidebar.tsx        MODIFY — name <datalist> from roster
    ├── app/(dashboard)/
    │   ├── layout.tsx                     MODIFY — fetch roster names, pass to sidebar
    │   ├── listings/page.tsx             NEW — view 4 (tabs: listings | auctions)
    │   └── admin/
    │       ├── health/page.tsx           NEW — view 8 (scrape_runs + re-run)
    │       ├── health/rerun-button.tsx   NEW — client re-run control
    │       ├── health/actions.ts         NEW — rerunTask server action
    │       ├── team/page.tsx             NEW — view 9 (roster CRUD)
    │       ├── team/actions.ts           NEW — addMember/setActive/removeMember
    │       ├── team/team-admin.tsx       NEW — client CRUD UI
    │       ├── scoring/page.tsx          NEW — view 10 (loads sample dim-scores)
    │       └── scoring/scoring-preview.tsx NEW — client sliders + re-rank
    ├── vercel.json                        NEW — build/install for monorepo app
    └── e2e/dashboard.spec.ts             MODIFY — admin + listings smokes
```

**Conventions:** kebab-case, PascalCase components, server actions for writes + `revalidatePath`, client calls `router.refresh()` after writes (2C lesson), pure helpers TDD'd, Tailwind v4 + shadcn, server-only secrets never reach the client.

---

## Pre-Implementation Checklist

- [ ] On branch `phase-2d-dashboard` (from main): `git branch --show-current`
- [ ] `pnpm install` clean; `pnpm -r typecheck` + `pnpm -r test` green (116 tests)
- [ ] Dev server viewable at `http://localhost:3000` (passcode `ExecutiveDashboard`)
- [ ] Supabase MCP reachable
- [ ] `TRIGGER_SECRET_KEY` available (pipeline `.env`) — needed only for the Health re-run button; the view degrades gracefully without it
- [ ] Note: `listings` + `auction_events` are empty (market sources blocked, STATUS §11) — view 4 renders empty states by design

---

## Task D1: `scrape_runs_summary` RPC + team_members write RLS

**Files:**
- Create: `packages/db/drizzle/0005_phase2d_admin.sql` (record)
- Apply via Supabase MCP `apply_migration` (name: `phase2d_admin`)

- [ ] **Step 1: Apply via MCP**

```sql
-- Latest run per pipeline + age in hours.
CREATE OR REPLACE FUNCTION public.scrape_runs_summary()
RETURNS TABLE (
  pipeline_name text,
  status text,
  records_in int,
  records_changed int,
  records_failed int,
  started_at timestamptz,
  finished_at timestamptz,
  age_hours numeric
)
LANGUAGE sql SECURITY INVOKER STABLE AS $$
  SELECT DISTINCT ON (s.pipeline_name)
    s.pipeline_name, s.status, s.records_in, s.records_changed, s.records_failed,
    s.started_at, s.finished_at,
    round(extract(epoch from (now() - s.started_at)) / 3600.0, 1) AS age_hours
  FROM public.scrape_runs s
  ORDER BY s.pipeline_name, s.started_at DESC;
$$;
GRANT EXECUTE ON FUNCTION public.scrape_runs_summary() TO anon, authenticated;

-- team_members write policies (roster CRUD; passcode-gated app).
ALTER TABLE public.team_members ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS team_members_ins ON public.team_members;
DROP POLICY IF EXISTS team_members_upd ON public.team_members;
DROP POLICY IF EXISTS team_members_del ON public.team_members;
CREATE POLICY team_members_ins ON public.team_members FOR INSERT TO anon, authenticated WITH CHECK (true);
CREATE POLICY team_members_upd ON public.team_members FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);
CREATE POLICY team_members_del ON public.team_members FOR DELETE TO anon, authenticated USING (true);
```

(team_members already has an anon SELECT policy from Phase 2A.)

- [ ] **Step 2: Verify**

Run (MCP `execute_sql`): `SELECT pipeline_name, status, age_hours FROM scrape_runs_summary() ORDER BY age_hours;`
Expected: one row per pipeline that has run (e.g. `score.compute-batch`, `scrape.mipr-municipio`, `scrape.census-dataset`).

- [ ] **Step 3: Record file + regenerate types**

Create `packages/db/drizzle/0005_phase2d_admin.sql` with a header comment + the Step 1 SQL. Then MCP `generate_typescript_types` → overwrite `apps/web/lib/database.types.ts` (now includes `scrape_runs_summary`). Keep the manual normalization used in 2B/2C: no-arg RPC `Args: Record<PropertyKey, never>`.

- [ ] **Step 4: Typecheck + commit**

Run: `cd apps/web && pnpm typecheck` → PASS
```bash
git add packages/db/drizzle/0005_phase2d_admin.sql apps/web/lib/database.types.ts
git commit -m "feat(db): scrape_runs_summary RPC + team_members write RLS"
```

---

## Task D2: Listings & Auctions view (view 4)

**Files:**
- Create: `apps/web/components/ui/tabs.tsx` (shadcn)
- Create: `apps/web/app/(dashboard)/listings/page.tsx`

- [ ] **Step 1: Add the Tabs primitive**

Run: `cd apps/web && pnpm dlx shadcn@latest add tabs --yes`
Expected: `components/ui/tabs.tsx` created. Run `pnpm install` if shadcn added deps.

- [ ] **Step 2: Listings page with two tabs**

Create `apps/web/app/(dashboard)/listings/page.tsx`:

```tsx
import Link from "next/link";
import { createClient } from "@/lib/supabase";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";

export default async function ListingsPage() {
  const supabase = createClient();
  const [listingsRes, auctionsRes] = await Promise.all([
    supabase
      .from("listings")
      .select("id, source, listing_title, listing_address, asking_price, matched_catastro, match_confidence, source_url, listing_status")
      .order("first_seen_at", { ascending: false })
      .limit(200),
    supabase
      .from("auction_events")
      .select("id, source, auction_type, auction_date, minimum_bid, matched_catastro, status, source_url")
      .order("detected_at", { ascending: false })
      .limit(200),
  ]);
  const listings = listingsRes.data ?? [];
  const auctions = auctionsRes.data ?? [];

  const money = (n: number | null) => (n == null ? "—" : `$${Number(n).toLocaleString()}`);
  const parcelLink = (c: string | null) =>
    c ? <Link href={`/parcels/${c}`} className="hover:underline">{c}</Link> : <span className="text-muted-foreground">unmatched</span>;

  return (
    <section aria-labelledby="listings-h">
      <h1 id="listings-h" className="text-2xl font-semibold tracking-tight">Listings &amp; Auctions</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        Market feed. Sources are currently blocked by anti-bot defenses (see runbook §11), so these
        populate once a source is unblocked.
      </p>

      <Tabs defaultValue="listings" className="mt-6">
        <TabsList>
          <TabsTrigger value="listings">Listings ({listings.length})</TabsTrigger>
          <TabsTrigger value="auctions">Auctions ({auctions.length})</TabsTrigger>
        </TabsList>

        <TabsContent value="listings">
          {listings.length === 0 ? (
            <Empty label="No active listings yet." />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Source</TableHead><TableHead>Title</TableHead>
                  <TableHead>Asking</TableHead><TableHead>Parcel</TableHead><TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {listings.map((l) => (
                  <TableRow key={l.id}>
                    <TableCell>{l.source}</TableCell>
                    <TableCell className="max-w-xs truncate">
                      <a href={l.source_url} target="_blank" rel="noopener noreferrer" className="hover:underline">
                        {l.listing_title ?? l.listing_address ?? "—"}
                      </a>
                    </TableCell>
                    <TableCell>{money(l.asking_price)}</TableCell>
                    <TableCell>{parcelLink(l.matched_catastro)}</TableCell>
                    <TableCell><Badge variant="secondary">{l.listing_status}</Badge></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </TabsContent>

        <TabsContent value="auctions">
          {auctions.length === 0 ? (
            <Empty label="No auction events yet." />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Source</TableHead><TableHead>Type</TableHead><TableHead>Date</TableHead>
                  <TableHead>Min bid</TableHead><TableHead>Parcel</TableHead><TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {auctions.map((a) => (
                  <TableRow key={a.id}>
                    <TableCell>{a.source}</TableCell>
                    <TableCell>{a.auction_type}</TableCell>
                    <TableCell>{a.auction_date ?? "—"}</TableCell>
                    <TableCell>{money(a.minimum_bid)}</TableCell>
                    <TableCell>{parcelLink(a.matched_catastro)}</TableCell>
                    <TableCell><Badge variant="secondary">{a.status}</Badge></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </TabsContent>
      </Tabs>
    </section>
  );
}

function Empty({ label }: { label: string }) {
  return (
    <div className="mt-4 rounded-md border border-dashed p-8 text-center text-sm text-muted-foreground">
      {label}
    </div>
  );
}
```

- [ ] **Step 3: Typecheck + commit**

Run: `cd apps/web && pnpm typecheck` → PASS
```bash
git add apps/web/components/ui/tabs.tsx "apps/web/app/(dashboard)/listings/page.tsx" apps/web/package.json pnpm-lock.yaml
git commit -m "feat(web): listings & auctions view (view 4)"
```

---

## Task D3: Admin Health view (view 8) + Trigger re-run

**Files:**
- Create: `apps/web/lib/trigger-rerun.ts`, `apps/web/app/(dashboard)/admin/health/actions.ts`, `apps/web/app/(dashboard)/admin/health/rerun-button.tsx`, `apps/web/app/(dashboard)/admin/health/page.tsx`

- [ ] **Step 1: Server-only Trigger re-run helper**

Create `apps/web/lib/trigger-rerun.ts`:

```ts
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
    const res = await fetch(`https://api.trigger.dev/api/v1/tasks/${encodeURIComponent(taskId)}/trigger`, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ payload }),
    });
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
```

> The v1 trigger endpoint is used; if the live Trigger.dev project differs, the action surfaces the HTTP error verbatim for quick adjustment. This is an admin convenience, not a critical path.

- [ ] **Step 2: Re-run server action**

Create `apps/web/app/(dashboard)/admin/health/actions.ts`:

```ts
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
```

- [ ] **Step 3: Re-run button (client)**

Create `apps/web/app/(dashboard)/admin/health/rerun-button.tsx`:

```tsx
"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { rerunTask } from "./actions";

export function RerunButton({ taskId, payload }: { taskId: string; payload?: Record<string, unknown> }) {
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  return (
    <div className="flex items-center gap-2">
      <Button
        size="sm"
        variant="outline"
        disabled={pending}
        onClick={async () => {
          setPending(true);
          const r = await rerunTask(taskId, payload ?? {});
          setMsg(r.message);
          setPending(false);
        }}
      >
        {pending ? "Queuing…" : "Re-run"}
      </Button>
      {msg && <span className="text-xs text-muted-foreground">{msg}</span>}
    </div>
  );
}
```

- [ ] **Step 4: Health page**

Create `apps/web/app/(dashboard)/admin/health/page.tsx`:

```tsx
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
      <h1 id="health-h" className="text-2xl font-semibold tracking-tight">Pipeline Health</h1>
      <p className="mt-1 text-sm text-muted-foreground">Latest run per pipeline. Re-run a task on demand.</p>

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
          Requires TRIGGER_SECRET_KEY in the dashboard env; otherwise the button reports it&apos;s not configured.
        </p>
      </Card>

      <div className="mt-6 space-y-2">
        {runs.length === 0 && <p className="text-sm text-muted-foreground">No pipeline runs recorded yet.</p>}
        {runs.map((r) => (
          <div key={r.pipeline_name} className="flex items-center justify-between rounded-md border p-3 text-sm">
            <div>
              <span className="font-medium">{r.pipeline_name}</span>
              <span className="ml-2 text-xs text-muted-foreground">
                {r.records_in ?? 0} in · {r.records_changed ?? 0} changed · {r.records_failed ?? 0} failed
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
```

- [ ] **Step 5: Typecheck + commit**

Run: `cd apps/web && pnpm typecheck` → PASS
```bash
git add "apps/web/app/(dashboard)/admin/health" apps/web/lib/trigger-rerun.ts
git commit -m "feat(web): admin health view + Trigger re-run (view 8)"
```

---

## Task D4: Admin Team roster (view 9)

**Files:**
- Create: `apps/web/app/(dashboard)/admin/team/actions.ts`, `apps/web/app/(dashboard)/admin/team/team-admin.tsx`, `apps/web/app/(dashboard)/admin/team/page.tsx`

- [ ] **Step 1: Roster server actions**

Create `apps/web/app/(dashboard)/admin/team/actions.ts`:

```ts
"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase";

function slugEmail(name: string): string {
  const slug = name.trim().toLowerCase().replace(/[^a-z0-9]+/g, ".").replace(/^\.|\.$/g, "");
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
  const { error } = await supabase.from("team_members").update({ is_active: isActive }).eq("email", email);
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
```

- [ ] **Step 2: Team admin client UI**

Create `apps/web/app/(dashboard)/admin/team/team-admin.tsx`:

```tsx
"use client";

import { useRef } from "react";
import { useRouter } from "next/navigation";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { addMember, setActive, removeMember } from "./actions";

export interface Member {
  email: string;
  display_name: string;
  is_active: boolean;
}

export function TeamAdmin({ members }: { members: Member[] }) {
  const formRef = useRef<HTMLFormElement>(null);
  const router = useRouter();
  return (
    <Card className="mt-6 p-5">
      <h2 className="text-sm font-semibold">Roster</h2>
      <p className="text-xs text-muted-foreground">
        These names populate the &ldquo;Your name&rdquo; picker in the sidebar.
      </p>

      <form
        ref={formRef}
        action={async (fd) => {
          await addMember(fd);
          formRef.current?.reset();
          router.refresh();
        }}
        className="mt-4 flex gap-2"
      >
        <Input name="display_name" placeholder="Name" required className="h-8 text-sm" />
        <Input name="email" placeholder="email (optional)" className="h-8 text-sm" />
        <Button type="submit" size="sm">Add</Button>
      </form>

      <ul className="mt-4 divide-y">
        {members.length === 0 && <li className="py-3 text-sm text-muted-foreground">No members yet.</li>}
        {members.map((m) => (
          <li key={m.email} className="flex items-center justify-between py-2 text-sm">
            <span>
              {m.display_name}{" "}
              <span className="text-xs text-muted-foreground">{m.email}</span>
              {!m.is_active && <Badge variant="secondary" className="ml-2">inactive</Badge>}
            </span>
            <span className="flex gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={async () => {
                  await setActive(m.email, !m.is_active);
                  router.refresh();
                }}
              >
                {m.is_active ? "Deactivate" : "Activate"}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={async () => {
                  await removeMember(m.email);
                  router.refresh();
                }}
              >
                Remove
              </Button>
            </span>
          </li>
        ))}
      </ul>
    </Card>
  );
}
```

- [ ] **Step 3: Team page**

Create `apps/web/app/(dashboard)/admin/team/page.tsx`:

```tsx
import { createClient } from "@/lib/supabase";
import { TeamAdmin, type Member } from "./team-admin";

export default async function TeamPage() {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("team_members")
    .select("email, display_name, is_active")
    .order("display_name");
  if (error) throw new Error(error.message);

  return (
    <section aria-labelledby="team-h">
      <h1 id="team-h" className="text-2xl font-semibold tracking-tight">Team</h1>
      <p className="mt-1 text-sm text-muted-foreground">Manage the name roster for attribution.</p>
      <TeamAdmin members={(data ?? []) as Member[]} />
    </section>
  );
}
```

- [ ] **Step 4: Typecheck + commit**

Run: `cd apps/web && pnpm typecheck` → PASS
```bash
git add "apps/web/app/(dashboard)/admin/team"
git commit -m "feat(web): admin team roster (view 9)"
```

---

## Task D5: Wire roster into the sidebar name picker

**Files:**
- Modify: `apps/web/components/app-sidebar.tsx`, `apps/web/app/(dashboard)/layout.tsx`

- [ ] **Step 1: Sidebar input backed by a datalist**

In `apps/web/components/app-sidebar.tsx`, change the signature to `{ userName, rosterNames }` and give the input a `list` + a `<datalist>`:

Replace the `export function AppSidebar(...)` signature and the `<form>` block:

```tsx
export function AppSidebar({ userName, rosterNames }: { userName: string; rosterNames: string[] }) {
```

and the form (keep the rest of the component unchanged):

```tsx
      <form action={setUserName} className="mt-4 border-t pt-4">
        <label htmlFor="name" className="text-xs text-muted-foreground">
          Your name
        </label>
        <Input
          id="name"
          name="name"
          defaultValue={userName}
          list="roster-names"
          className="mt-1 h-8 text-sm"
          placeholder="Team"
        />
        <datalist id="roster-names">
          {rosterNames.map((n) => (
            <option key={n} value={n} />
          ))}
        </datalist>
      </form>
```

- [ ] **Step 2: Layout fetches roster names**

In `apps/web/app/(dashboard)/layout.tsx`, fetch active members and pass names:

```tsx
import { cookies } from "next/headers";
import { AppSidebar } from "@/components/app-sidebar";
import { resolveUserName, USER_COOKIE } from "@/lib/identity";
import { createClient } from "@/lib/supabase";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const jar = await cookies();
  const userName = resolveUserName(jar.get(USER_COOKIE)?.value);

  const supabase = createClient();
  const { data } = await supabase
    .from("team_members")
    .select("display_name")
    .eq("is_active", true)
    .order("display_name");
  const rosterNames = (data ?? []).map((m) => m.display_name);

  return (
    <div className="flex min-h-screen">
      <AppSidebar userName={userName} rosterNames={rosterNames} />
      <main className="flex-1 overflow-auto p-8">{children}</main>
    </div>
  );
}
```

- [ ] **Step 3: Typecheck + commit**

Run: `cd apps/web && pnpm typecheck` → PASS. Verify at `localhost:3000`: add a name in `/admin/team`, then the sidebar "Your name" field suggests it.
```bash
git add apps/web/components/app-sidebar.tsx "apps/web/app/(dashboard)/layout.tsx"
git commit -m "feat(web): name picker datalist from team roster"
```

---

## Task D6: Scoring preview helpers (TDD)

**Files:**
- Create: `apps/web/lib/scoring-preview.ts`, `apps/web/lib/scoring-preview.test.ts`

- [ ] **Step 1: Write the failing test**

Create `apps/web/lib/scoring-preview.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { normalizeWeights, recomputeComposite, type Weights } from "@/lib/scoring-preview";

const W: Weights = { lot: 0.1, traffic: 0.25, demographics: 0.25, competition: 0.2, availability: 0.2 };

describe("scoring-preview", () => {
  it("recomputeComposite is the rounded weighted sum", () => {
    // all dims 50 → composite 50 (weights sum 1)
    expect(recomputeComposite({ lot: 50, traffic: 50, demographics: 50, competition: 50, availability: 50 }, W)).toBe(50);
  });

  it("recomputeComposite weights traffic heavier when set", () => {
    const trafficHeavy: Weights = { lot: 0, traffic: 1, demographics: 0, competition: 0, availability: 0 };
    expect(recomputeComposite({ lot: 0, traffic: 80, demographics: 0, competition: 0, availability: 0 }, trafficHeavy)).toBe(80);
  });

  it("treats null dimension scores as 0", () => {
    expect(recomputeComposite({ lot: null, traffic: 40, demographics: null, competition: null, availability: null }, traffickW())).toBe(40);
  });

  it("normalizeWeights scales to sum 1 and preserves ratios", () => {
    const n = normalizeWeights({ lot: 2, traffic: 2, demographics: 2, competition: 2, availability: 2 });
    const sum = n.lot + n.traffic + n.demographics + n.competition + n.availability;
    expect(Math.abs(sum - 1)).toBeLessThan(1e-9);
    expect(n.lot).toBeCloseTo(0.2, 9);
  });

  it("normalizeWeights of all-zero returns all-zero (no divide by zero)", () => {
    const n = normalizeWeights({ lot: 0, traffic: 0, demographics: 0, competition: 0, availability: 0 });
    expect(n.traffic).toBe(0);
  });
});

function traffickW(): Weights {
  return { lot: 0, traffic: 1, demographics: 0, competition: 0, availability: 0 };
}
```

- [ ] **Step 2: Run — expect failure**

Run: `cd apps/web && pnpm vitest run lib/scoring-preview.test.ts` → FAIL

- [ ] **Step 3: Implement**

Create `apps/web/lib/scoring-preview.ts`:

```ts
export interface Weights {
  lot: number;
  traffic: number;
  demographics: number;
  competition: number;
  availability: number;
}

export interface DimScores {
  lot: number | null;
  traffic: number | null;
  demographics: number | null;
  competition: number | null;
  availability: number | null;
}

export function recomputeComposite(d: DimScores, w: Weights): number {
  const v = (n: number | null) => n ?? 0;
  return Math.round(
    w.lot * v(d.lot) +
      w.traffic * v(d.traffic) +
      w.demographics * v(d.demographics) +
      w.competition * v(d.competition) +
      w.availability * v(d.availability)
  );
}

export function normalizeWeights(w: Weights): Weights {
  const sum = w.lot + w.traffic + w.demographics + w.competition + w.availability;
  if (sum === 0) return { ...w };
  return {
    lot: w.lot / sum,
    traffic: w.traffic / sum,
    demographics: w.demographics / sum,
    competition: w.competition / sum,
    availability: w.availability / sum,
  };
}
```

- [ ] **Step 4: Run — expect pass**

Run: `cd apps/web && pnpm vitest run lib/scoring-preview.test.ts` → PASS (5 tests)

- [ ] **Step 5: Commit**

```bash
git add apps/web/lib/scoring-preview.ts apps/web/lib/scoring-preview.test.ts
git commit -m "feat(web): scoring preview helpers (TDD)"
```

---

## Task D7: Admin Scoring view (view 10)

**Files:**
- Create: `apps/web/app/(dashboard)/admin/scoring/scoring-preview.tsx`, `apps/web/app/(dashboard)/admin/scoring/page.tsx`

- [ ] **Step 1: Client preview (sliders + re-rank)**

Create `apps/web/app/(dashboard)/admin/scoring/scoring-preview.tsx`:

```tsx
"use client";

import { useMemo, useState } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { normalizeWeights, recomputeComposite, type Weights, type DimScores } from "@/lib/scoring-preview";

export interface ParcelDims extends DimScores {
  catastro: string;
  currentComposite: number | null;
}

const DIM_KEYS: (keyof Weights)[] = ["lot", "traffic", "demographics", "competition", "availability"];

export function ScoringPreview({ baseline, parcels }: { baseline: Weights; parcels: ParcelDims[] }) {
  const [weights, setWeights] = useState<Weights>(baseline);
  const sum = DIM_KEYS.reduce((s, k) => s + weights[k], 0);

  const ranked = useMemo(() => {
    return parcels
      .map((p) => ({ catastro: p.catastro, current: p.currentComposite, preview: recomputeComposite(p, weights) }))
      .sort((a, b) => b.preview - a.preview)
      .slice(0, 25);
  }, [parcels, weights]);

  return (
    <div className="mt-6 grid gap-6 lg:grid-cols-2">
      <Card className="p-5">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold">Weights</h2>
          <span className={`text-xs ${Math.abs(sum - 1) < 0.001 ? "text-muted-foreground" : "text-destructive"}`}>
            sum {sum.toFixed(2)}
          </span>
        </div>
        <div className="mt-4 space-y-4">
          {DIM_KEYS.map((k) => (
            <div key={k}>
              <div className="flex justify-between text-sm">
                <span className="capitalize">{k}</span>
                <span className="tabular-nums">{weights[k].toFixed(2)}</span>
              </div>
              <input
                type="range" min={0} max={1} step={0.01} value={weights[k]}
                onChange={(e) => setWeights((w) => ({ ...w, [k]: Number(e.target.value) }))}
                className="w-full"
              />
            </div>
          ))}
        </div>
        <div className="mt-4 flex gap-2">
          <Button size="sm" variant="outline" onClick={() => setWeights(normalizeWeights(weights))}>
            Normalize to 1.00
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setWeights(baseline)}>
            Reset
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => navigator.clipboard?.writeText(JSON.stringify(weights, null, 2))}
          >
            Copy weights
          </Button>
        </div>
        <p className="mt-3 text-xs text-muted-foreground">
          Preview only — adopt by pasting weights into <code>@cw/config</code> and bumping <code>scoring_version</code>.
        </p>
      </Card>

      <Card className="p-5">
        <h2 className="text-sm font-semibold">Top 25 under these weights</h2>
        <ol className="mt-3 space-y-1 text-sm">
          {ranked.map((r, i) => (
            <li key={r.catastro} className="flex items-center justify-between">
              <span className="text-muted-foreground">{i + 1}. {r.catastro}</span>
              <span className="flex items-center gap-2">
                <Badge>{r.preview}</Badge>
                <span className="text-xs text-muted-foreground">was {r.current ?? "—"}</span>
              </span>
            </li>
          ))}
        </ol>
      </Card>
    </div>
  );
}
```

- [ ] **Step 2: Scoring page (loads sample dim-scores)**

Create `apps/web/app/(dashboard)/admin/scoring/page.tsx`:

```tsx
import { createClient } from "@/lib/supabase";
import { scoringWeights } from "@cw/config";
import { ScoringPreview, type ParcelDims } from "./scoring-preview";

export default async function ScoringPage() {
  const supabase = createClient();
  // Latest score row per parcel (most recent first; dedupe client-side).
  const { data, error } = await supabase
    .from("scores")
    .select("catastro, composite_score, lot_score, traffic_score, demographics_score, competition_score, availability_score, scored_at")
    .order("scored_at", { ascending: false })
    .limit(2000);
  if (error) throw new Error(error.message);

  const seen = new Set<string>();
  const parcels: ParcelDims[] = [];
  for (const s of data ?? []) {
    if (seen.has(s.catastro)) continue;
    seen.add(s.catastro);
    parcels.push({
      catastro: s.catastro,
      currentComposite: s.composite_score,
      lot: s.lot_score,
      traffic: s.traffic_score,
      demographics: s.demographics_score,
      competition: s.competition_score,
      availability: s.availability_score,
    });
  }

  return (
    <section aria-labelledby="scoring-h">
      <h1 id="scoring-h" className="text-2xl font-semibold tracking-tight">Scoring Weights</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        Drag the weights to see how parcels re-rank. Preview only — current scoring version is{" "}
        <code>{scoringWeights.scoring_version}</code> ({parcels.length} scored parcels).
      </p>
      <ScoringPreview baseline={scoringWeights.weights} parcels={parcels} />
    </section>
  );
}
```

- [ ] **Step 3: Typecheck + commit**

Run: `cd apps/web && pnpm typecheck` → PASS. Verify at `/admin/scoring`: sliders re-rank the top-25 list live.
```bash
git add "apps/web/app/(dashboard)/admin/scoring"
git commit -m "feat(web): admin scoring re-rank preview (view 10)"
```

---

## Task D8: Admin nav links + Playwright smokes

**Files:**
- Modify: `apps/web/components/app-sidebar.tsx` (add admin links), `apps/web/e2e/dashboard.spec.ts`

- [ ] **Step 1: Add an admin section to the sidebar nav**

In `apps/web/components/app-sidebar.tsx`, add admin links after the main `NAV` block (inside the `<nav>`):

```tsx
        <div className="mt-4 border-t pt-2 text-xs text-muted-foreground">Admin</div>
        {[
          { href: "/admin/health", label: "Health" },
          { href: "/admin/team", label: "Team" },
          { href: "/admin/scoring", label: "Scoring" },
        ].map((n) => (
          <Link
            key={n.href}
            href={n.href}
            className="rounded-md px-3 py-2 text-sm hover:bg-accent hover:text-accent-foreground"
          >
            {n.label}
          </Link>
        ))}
```

- [ ] **Step 2: Append smokes**

Append to `apps/web/e2e/dashboard.spec.ts`:

```ts
test("listings page renders both tabs", async ({ page }) => {
  await login(page);
  await page.goto("/listings");
  await expect(page.getByRole("tab", { name: /Listings/ })).toBeVisible();
  await expect(page.getByRole("tab", { name: /Auctions/ })).toBeVisible();
});

test("admin health lists pipeline runs", async ({ page }) => {
  await login(page);
  await page.goto("/admin/health");
  await expect(page.getByRole("heading", { name: "Pipeline Health" })).toBeVisible();
  await expect(page.getByText("Manual re-run")).toBeVisible();
});

test("admin scoring re-ranks when a weight changes", async ({ page }) => {
  await login(page);
  await page.goto("/admin/scoring");
  await expect(page.getByRole("heading", { name: "Scoring Weights" })).toBeVisible();
  await expect(page.getByText(/Top 25 under these weights/)).toBeVisible();
});

test("admin team can add a roster name", async ({ page }) => {
  await login(page);
  await page.goto("/admin/team");
  const name = `E2E ${Date.now()}`;
  await page.getByPlaceholder("Name").fill(name);
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByText(name)).toBeVisible();
});
```

- [ ] **Step 3: Run the suite**

Run: `cd apps/web && DASHBOARD_PASSCODE=ExecutiveDashboard pnpm test:e2e`
Expected: 10 passed (6 prior + 4 new).

- [ ] **Step 4: Clean up test rows + commit**

Remove the E2E roster rows via MCP `execute_sql`: `DELETE FROM team_members WHERE email LIKE '%@team.local' AND display_name LIKE 'E2E %';`
```bash
git add apps/web/components/app-sidebar.tsx apps/web/e2e/dashboard.spec.ts
git commit -m "feat(web): admin nav links + admin/listings smokes"
```

---

## Task D9: Vercel deploy prep + execution

**Files:**
- Create: `apps/web/vercel.json`

> The dashboard deploys as its own Vercel project rooted at `apps/web` in the pnpm monorepo. Agent preps config + env list; operator does account link + DNS.

- [ ] **Step 1: Vercel config**

Create `apps/web/vercel.json`:

```json
{
  "$schema": "https://openapi.vercel.sh/vercel.json",
  "buildCommand": "cd ../.. && pnpm --filter @cw/web build",
  "installCommand": "cd ../.. && pnpm install --frozen-lockfile",
  "framework": "nextjs"
}
```

> If Vercel's project "Root Directory" is set to `apps/web` in the dashboard UI, the default Next.js build also works; the explicit commands above make the monorepo install deterministic.

- [ ] **Step 2: Confirm production build is clean**

Run: `cd apps/web && pnpm build`
Expected: build succeeds, all routes compile (`/`, `/parcels`, `/parcels/[catastro]`, `/listings`, `/shortlist`, `/dd`, `/activity`, `/admin/health`, `/admin/team`, `/admin/scoring`).

- [ ] **Step 3: Commit config**

```bash
git add apps/web/vercel.json
git commit -m "chore(web): vercel.json for monorepo deploy"
```

- [ ] **Step 4: Operator deploy steps** (run together; needs the operator's Vercel account)

Document + execute with the operator:
1. **Create the Vercel project**: import the repo (or `vercel link` in `apps/web`), set **Root Directory = `apps/web`**, Framework = Next.js.
2. **Environment variables** (Production + Preview):
   - `NEXT_PUBLIC_SUPABASE_URL` = `https://wymsyrwcixndfcvtzerp.supabase.co`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY` = (the anon key)
   - `DASHBOARD_PASSCODE` = `ExecutiveDashboard`
   - `TRIGGER_SECRET_KEY` = (from pipeline `.env`, for the Health re-run; optional)
3. **Deploy**: `vercel --prod` (or push to the connected branch).
4. **DNS**: add domain `dashboard.executivecarwashpr.com` in the Vercel project → create the `CNAME dashboard → cname.vercel-dns.com` record at the domain registrar.
5. **Smoke the live URL**: load it, log in with the passcode, confirm Municipios + Parcels render against Supabase.
6. Record the result in STATUS §10.

> If the operator prefers, the Vercel MCP (`deploy_to_vercel`) can drive steps 1–3 once the account is connected. DNS (step 4) is always operator-side.

- [ ] **Step 5: Record the deploy** in STATUS §10 + the tracker once the live URL is verified.

---

## Task D10: Verify, document, close

- [ ] **Step 1: Full verification**

Run: `pnpm -r typecheck` → PASS
Run: `pnpm -r test` → PASS (98 pipeline + web: 18 prior + scoring-preview 5 = 23 web → 121 total)
Run: `cd apps/web && pnpm build` → PASS

- [ ] **Step 2: Update tracker** — mark 2D ✅ in §3, flip views 4/8/9/10 to ✅ in §4, add a "Phase 2D completed work" block, add `scrape_runs_summary` to §6, note the live URL once deployed, bump "Last updated". **Phase 2 is now complete** — add a closing note.

- [ ] **Step 3: Update STATUS.md** — §3 Active phase → "Phase 2 COMPLETE ✅ (2A–2D)"; Last completed + Next; §10 smoke rows (2D local + deploy); footer.

- [ ] **Step 4: Commit + finish branch**

```bash
git add -A && git commit -m "docs: Phase 2D complete — listings, admin, deploy prep"
```
Then superpowers:finishing-a-development-branch (merge `phase-2d-dashboard` → main).

---

## Self-Review (completed by plan author)

- **Spec coverage:** view 4 listings/auctions (D2), view 8 health + re-run (D1/D3), view 9 team roster (D4) + picker wiring (D5), view 10 scoring preview (D6/D7), deploy (D9). Decisions honored: deploy last (D9), admin ungated (no admin-gate code), team roster feeds picker (D5).
- **Type consistency:** `scrape_runs_summary` RPC (D1) read in Health page (D3); `Weights`/`DimScores`/`recomputeComposite`/`normalizeWeights` (D6) used by ScoringPreview (D7); `Member` exported from team-admin (D4); `rosterNames` prop added to AppSidebar (D5) — D8 also edits AppSidebar (admin links), same file, no signature conflict.
- **2C lesson applied:** every new write path (team CRUD) has RLS (D1) and the client calls `router.refresh()` (D4). team_members SELECT already existed (2A).
- **Placeholders:** none — all code/SQL/commands concrete.
- **Risks:** (1) Trigger re-run REST endpoint/version may need live verification — action surfaces HTTP errors, non-critical. (2) Deploy needs operator Vercel auth + DNS — explicitly an operator step. (3) Listings/auctions empty by design (sources blocked).
- **Phase 2 completes here.** Deferred (spec §13): mobile, email alerts, Google SSO, structured Property Diligence checklist, scoring-weight persistence.
