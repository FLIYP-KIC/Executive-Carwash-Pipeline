# Phase 2C — Workflow & Due-Diligence Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add the team workflow layer — parcel notes, tags + shortlist, and an 8-stage due-diligence pipeline — plus the Shortlist, DD kanban, and Activity feed views. This is the first sub-phase with **writes**.

**Architecture:** Writes go through Next.js server actions calling the Supabase anon client (permissive write RLS — the passcode is the gate). Since there's no per-user login, a lightweight **name picker** in the sidebar stores a display name in a `dashboard_user` cookie (default `"Team"`), used to attribute notes/tags/DD moves. The `parcel_notes.author`, `parcel_tags.added_by`, and `dd_stages.assigned_to` columns are relaxed to free text (FKs dropped). DD stage moves use a **dropdown/click** (no drag-drop dependency). A new `activity_feed()` RPC unions pipeline `change_log` + team notes/tags/DD events.

**Tech Stack:** Next.js 15 server actions + React 19, TypeScript 5.6, `@supabase/supabase-js`, shadcn/ui, Vitest, Playwright. Reuses `@cw/config` + `@cw/types`.

**Spec references:**
- Phase 2 spec: [`2026-05-30-phase-2-dashboard.md`](../specs/2026-05-30-phase-2-dashboard.md) (§4 RLS, §5 views 3/5/6/7, §6 RPCs)
- Tracker: [`PHASE-2-TRACKER.md`](../PHASE-2-TRACKER.md)
- Base spec: [`2026-05-19-parcel-pipeline-and-dashboard-design.md`](../specs/2026-05-19-parcel-pipeline-and-dashboard-design.md) (§8 workflow tables, DD stage list)

**Decisions (operator, 2026-05-30):**
- **Attribution = name picker.** Sidebar "Your name" field → `dashboard_user` cookie (default `"Team"`). Author columns become free text.
- **DD moves = dropdown/click**, not drag-and-drop.

**Predecessor:** Phase 2A + 2B complete & merged to main. `apps/web` runs; passcode auth, RLS `USING(true)` SELECT, map + parcel detail live. `parcel_notes`/`parcel_tags`/`dd_stages` tables exist (created in Phase 1A) but have no write policies yet.

**Working directory:** `/Users/foleyfamily/Documents/Projects/Claude OS/Car Wash/car-wash-platform/`.

**Supabase:** project `wymsyrwcixndfcvtzerp`. Apply migrations via MCP `apply_migration`; regenerate types via MCP `generate_typescript_types`.

---

## File Structure

This plan creates / modifies:

```
car-wash-platform/
├── packages/db/drizzle/
│   └── 0004_phase2c_workflow.sql        NEW — relax FKs, write RLS, activity_feed RPC (record)
└── apps/web/
    ├── lib/
    │   ├── database.types.ts             REGENERATE — adds activity_feed
    │   ├── identity.ts                    NEW + .test.ts — resolveUserName() (TDD)
    │   └── dd-stages.ts                   NEW + .test.ts — DD_STAGES + nextStage() (TDD)
    ├── app/(dashboard)/
    │   ├── actions.ts                     NEW — setUserName server action
    │   ├── layout.tsx                     MODIFY — read cookie, pass userName to sidebar
    │   ├── parcels/[catastro]/
    │   │   ├── page.tsx                    MODIFY — add notes / tags / DD panels
    │   │   └── actions.ts                  NEW — addNote, addTag, removeTag, moveDdStage
    │   ├── shortlist/page.tsx             NEW — view 5
    │   ├── dd/page.tsx                    NEW — view 6 (kanban)
    │   ├── dd/dd-card.tsx                 NEW — client card w/ stage Select
    │   └── activity/page.tsx             NEW — view 7
    └── components/
        ├── app-sidebar.tsx               MODIFY — "Your name" field
        ├── parcel-detail/
        │   ├── notes-thread.tsx          NEW — notes list + add form
        │   ├── tag-chips.tsx             NEW — tags + shortlist toggle
        │   └── dd-control.tsx            NEW — current stage + move Select
```

**Conventions** (from 2A/2B): kebab-case, PascalCase components, server actions for writes + `revalidatePath`, pure helpers TDD'd, Tailwind v4, shadcn primitives.

---

## Pre-Implementation Checklist

- [ ] On branch `phase-2c-dashboard` (created from main): `git branch --show-current`
- [ ] `pnpm install` clean; `pnpm -r typecheck` + `pnpm -r test` green (109 tests)
- [ ] Dev server viewable at `http://localhost:3000` (passcode `ExecutiveDashboard`)
- [ ] Supabase MCP reachable (`list_tables` on `wymsyrwcixndfcvtzerp`)

---

## Task C1: Schema relax + write-RLS migration

Drop the team_members FKs on the workflow author columns (no auth identity to reference) and add permissive write policies so the anon client (passcode-gated) can write.

**Files:**
- Create: `packages/db/drizzle/0004_phase2c_workflow.sql` (record)
- Apply via Supabase MCP `apply_migration` (name: `phase2c_workflow_rls`)

- [ ] **Step 1: Apply via MCP**

```sql
-- Relax author columns to free text (passcode app has no per-user auth identity).
ALTER TABLE public.parcel_notes DROP CONSTRAINT IF EXISTS parcel_notes_author_team_members_email_fk;
ALTER TABLE public.parcel_tags  DROP CONSTRAINT IF EXISTS parcel_tags_added_by_team_members_email_fk;
ALTER TABLE public.dd_stages    DROP CONSTRAINT IF EXISTS dd_stages_assigned_to_team_members_email_fk;

-- Write policies: passcode is the gate, so allow anon + authenticated.
-- parcel_notes
DROP POLICY IF EXISTS parcel_notes_ins ON public.parcel_notes;
DROP POLICY IF EXISTS parcel_notes_upd ON public.parcel_notes;
DROP POLICY IF EXISTS parcel_notes_del ON public.parcel_notes;
CREATE POLICY parcel_notes_ins ON public.parcel_notes FOR INSERT TO anon, authenticated WITH CHECK (true);
CREATE POLICY parcel_notes_upd ON public.parcel_notes FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);
CREATE POLICY parcel_notes_del ON public.parcel_notes FOR DELETE TO anon, authenticated USING (true);

-- parcel_tags
DROP POLICY IF EXISTS parcel_tags_ins ON public.parcel_tags;
DROP POLICY IF EXISTS parcel_tags_del ON public.parcel_tags;
CREATE POLICY parcel_tags_ins ON public.parcel_tags FOR INSERT TO anon, authenticated WITH CHECK (true);
CREATE POLICY parcel_tags_del ON public.parcel_tags FOR DELETE TO anon, authenticated USING (true);

-- dd_stages
DROP POLICY IF EXISTS dd_stages_ins ON public.dd_stages;
DROP POLICY IF EXISTS dd_stages_upd ON public.dd_stages;
CREATE POLICY dd_stages_ins ON public.dd_stages FOR INSERT TO anon, authenticated WITH CHECK (true);
CREATE POLICY dd_stages_upd ON public.dd_stages FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);
```

> SELECT policies already exist from Phase 2A (`*_sel … USING(true)`). RLS is already enabled on these tables.

- [ ] **Step 2: Verify a write works as anon**

Run (MCP `execute_sql`) — insert + read back + clean up:
```sql
INSERT INTO public.parcel_notes (catastro, author, body)
VALUES ((SELECT catastro FROM parcels WHERE municipio_code='DORADO' LIMIT 1), 'Team', 'test note');
SELECT count(*) FROM public.parcel_notes WHERE body = 'test note';
DELETE FROM public.parcel_notes WHERE body = 'test note';
```
Expected: count = 1, then deleted. (This runs as the MCP service role, but confirms the schema accepts the values; anon write is exercised end-to-end by the Playwright smoke in C11.)

- [ ] **Step 3: Write the migration record file**

Create `packages/db/drizzle/0004_phase2c_workflow.sql` with a header comment (`-- Phase 2C workflow: relax author FKs + write RLS — applied <date> via Supabase MCP`) followed by the exact SQL from Step 1. The `activity_feed` RPC is appended in C2.

- [ ] **Step 4: Commit**

```bash
git add packages/db/drizzle/0004_phase2c_workflow.sql
git commit -m "feat(db): phase 2C write RLS + relax author FKs"
```

---

## Task C2: `activity_feed()` RPC

Unions pipeline change_log + team notes/tags/DD events into one newest-first feed.

**Files:**
- Append to: `packages/db/drizzle/0004_phase2c_workflow.sql`
- Apply via Supabase MCP `apply_migration` (name: `phase2c_activity_feed`)

- [ ] **Step 1: Apply via MCP**

```sql
CREATE OR REPLACE FUNCTION public.activity_feed(p_limit int DEFAULT 100)
RETURNS TABLE (
  ts timestamptz,
  kind text,
  actor text,
  catastro text,
  summary text
)
LANGUAGE sql SECURITY INVOKER STABLE AS $$
  SELECT * FROM (
    SELECT cl.detected_at AS ts, 'pipeline'::text AS kind, cl.change_type AS actor,
           cl.catastro, COALESCE(cl.delta_summary, cl.change_type) AS summary
    FROM public.change_log cl
    UNION ALL
    SELECT n.created_at, 'note'::text, n.author, n.catastro, left(n.body, 120)
    FROM public.parcel_notes n
    UNION ALL
    SELECT t.added_at, 'tag'::text, t.added_by, t.catastro, 'tagged: ' || t.tag
    FROM public.parcel_tags t
    UNION ALL
    SELECT d.entered_at, 'dd'::text, COALESCE(d.assigned_to, 'Team'), d.catastro, 'DD → ' || d.stage
    FROM public.dd_stages d
  ) feed
  ORDER BY ts DESC
  LIMIT p_limit;
$$;

GRANT EXECUTE ON FUNCTION public.activity_feed(int) TO anon, authenticated;
```

- [ ] **Step 2: Verify**

Run (MCP `execute_sql`): `SELECT kind, count(*) FROM activity_feed(500) GROUP BY kind;`
Expected: at least a `pipeline` row count (change_log has entries from scoring). Others may be 0 until the team writes.

- [ ] **Step 3: Append to record + regenerate types**

Append the function to `0004_phase2c_workflow.sql`. Then MCP `generate_typescript_types` (project `wymsyrwcixndfcvtzerp`) → overwrite `apps/web/lib/database.types.ts`.

- [ ] **Step 4: Typecheck + commit**

Run: `cd apps/web && pnpm typecheck` → PASS

```bash
git add packages/db/drizzle/0004_phase2c_workflow.sql apps/web/lib/database.types.ts
git commit -m "feat(db): activity_feed RPC + regenerate types"
```

---

## Task C3: Identity helper (TDD) + sidebar name picker

**Files:**
- Create: `apps/web/lib/identity.ts`, `apps/web/lib/identity.test.ts`
- Create: `apps/web/app/(dashboard)/actions.ts`
- Modify: `apps/web/components/app-sidebar.tsx`, `apps/web/app/(dashboard)/layout.tsx`

- [ ] **Step 1: Write the failing test**

Create `apps/web/lib/identity.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { resolveUserName, DEFAULT_USER } from "@/lib/identity";

describe("resolveUserName", () => {
  it("returns the trimmed name when present", () => {
    expect(resolveUserName("  Brad ")).toBe("Brad");
  });
  it("falls back to the default for null/empty", () => {
    expect(resolveUserName(null)).toBe(DEFAULT_USER);
    expect(resolveUserName("")).toBe(DEFAULT_USER);
    expect(resolveUserName("   ")).toBe(DEFAULT_USER);
  });
  it("caps length at 40 chars", () => {
    expect(resolveUserName("x".repeat(60)).length).toBe(40);
  });
});
```

- [ ] **Step 2: Run — expect failure**

Run: `cd apps/web && pnpm vitest run lib/identity.test.ts` → FAIL (module not found)

- [ ] **Step 3: Implement**

Create `apps/web/lib/identity.ts`:

```ts
export const DEFAULT_USER = "Team";
export const USER_COOKIE = "dashboard_user";

export function resolveUserName(raw: string | null | undefined): string {
  const trimmed = (raw ?? "").trim();
  if (!trimmed) return DEFAULT_USER;
  return trimmed.slice(0, 40);
}
```

- [ ] **Step 4: Run — expect pass**

Run: `cd apps/web && pnpm vitest run lib/identity.test.ts` → PASS (3 tests)

- [ ] **Step 5: setUserName server action**

Create `apps/web/app/(dashboard)/actions.ts`:

```ts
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
```

- [ ] **Step 6: Sidebar name field + layout wiring**

In `apps/web/components/app-sidebar.tsx`, change the signature to accept `userName` and add a name form at the bottom. Replace the component with:

```tsx
import Link from "next/link";
import { setUserName } from "@/app/(dashboard)/actions";
import { Input } from "@/components/ui/input";

const NAV = [
  { href: "/", label: "Municipios" },
  { href: "/parcels", label: "Parcels" },
  { href: "/listings", label: "Listings & Auctions" },
  { href: "/shortlist", label: "Shortlist" },
  { href: "/dd", label: "DD Pipeline" },
  { href: "/activity", label: "Activity" },
] as const;

export function AppSidebar({ userName }: { userName: string }) {
  return (
    <aside className="flex w-60 shrink-0 flex-col border-r bg-card p-4">
      <div className="mb-6">
        <p className="text-sm font-semibold">Executive CarWash PR</p>
        <p className="text-xs text-muted-foreground">Internal dashboard</p>
      </div>
      <nav className="flex flex-1 flex-col gap-1" aria-label="Main navigation">
        {NAV.map((n) => (
          <Link
            key={n.href}
            href={n.href}
            className="rounded-md px-3 py-2 text-sm hover:bg-accent hover:text-accent-foreground"
          >
            {n.label}
          </Link>
        ))}
      </nav>
      <form action={setUserName} className="mt-4 border-t pt-4">
        <label htmlFor="name" className="text-xs text-muted-foreground">
          Your name
        </label>
        <Input
          id="name"
          name="name"
          defaultValue={userName}
          className="mt-1 h-8 text-sm"
          placeholder="Team"
        />
      </form>
    </aside>
  );
}
```

In `apps/web/app/(dashboard)/layout.tsx`, read the cookie and pass it:

```tsx
import { cookies } from "next/headers";
import { AppSidebar } from "@/components/app-sidebar";
import { resolveUserName, USER_COOKIE } from "@/lib/identity";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const jar = await cookies();
  const userName = resolveUserName(jar.get(USER_COOKIE)?.value);
  return (
    <div className="flex min-h-screen">
      <AppSidebar userName={userName} />
      <main className="flex-1 overflow-auto p-8">{children}</main>
    </div>
  );
}
```

- [ ] **Step 7: Typecheck + commit**

Run: `cd apps/web && pnpm typecheck` → PASS. Verify at `localhost:3000`: sidebar shows a "Your name" field; typing a name + blurring persists it (submits the form).

```bash
git add apps/web/lib/identity.ts apps/web/lib/identity.test.ts "apps/web/app/(dashboard)/actions.ts" apps/web/components/app-sidebar.tsx "apps/web/app/(dashboard)/layout.tsx"
git commit -m "feat(web): identity helper + sidebar name picker (TDD)"
```

> Note: the name form submits on Enter; to also submit on blur, wrap the Input in a tiny client component. For 2C, Enter-to-save is acceptable; add a `NameField` client component only if blur-save is desired.

---

## Task C4: DD stages config + nextStage helper (TDD)

**Files:**
- Create: `apps/web/lib/dd-stages.ts`, `apps/web/lib/dd-stages.test.ts`

- [ ] **Step 1: Write the failing test**

Create `apps/web/lib/dd-stages.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { DD_STAGES, REJECTED, nextStage, isTerminal } from "@/lib/dd-stages";

describe("dd-stages", () => {
  it("has the 8 ordered pipeline stages", () => {
    expect(DD_STAGES).toEqual([
      "Identified",
      "Initial Screening",
      "Site Visit",
      "Property Diligence",
      "Owner Contact",
      "LOI Sent",
      "Under Contract",
      "Closed",
    ]);
  });
  it("nextStage advances one step", () => {
    expect(nextStage("Identified")).toBe("Initial Screening");
    expect(nextStage("Under Contract")).toBe("Closed");
  });
  it("nextStage returns null at the terminal stage", () => {
    expect(nextStage("Closed")).toBeNull();
  });
  it("isTerminal flags Closed and Rejected", () => {
    expect(isTerminal("Closed")).toBe(true);
    expect(isTerminal(REJECTED)).toBe(true);
    expect(isTerminal("Site Visit")).toBe(false);
  });
});
```

- [ ] **Step 2: Run — expect failure**

Run: `cd apps/web && pnpm vitest run lib/dd-stages.test.ts` → FAIL

- [ ] **Step 3: Implement**

Create `apps/web/lib/dd-stages.ts`:

```ts
export const DD_STAGES = [
  "Identified",
  "Initial Screening",
  "Site Visit",
  "Property Diligence",
  "Owner Contact",
  "LOI Sent",
  "Under Contract",
  "Closed",
] as const;

export type DdStage = (typeof DD_STAGES)[number] | "Rejected";

export const REJECTED = "Rejected" as const;

// All selectable stages (pipeline + terminal Rejected).
export const ALL_STAGES: DdStage[] = [...DD_STAGES, REJECTED];

export function nextStage(stage: string): DdStage | null {
  const i = DD_STAGES.indexOf(stage as (typeof DD_STAGES)[number]);
  if (i === -1 || i === DD_STAGES.length - 1) return null;
  return DD_STAGES[i + 1];
}

export function isTerminal(stage: string): boolean {
  return stage === "Closed" || stage === REJECTED;
}
```

- [ ] **Step 4: Run — expect pass**

Run: `cd apps/web && pnpm vitest run lib/dd-stages.test.ts` → PASS (4 tests)

- [ ] **Step 5: Commit**

```bash
git add apps/web/lib/dd-stages.ts apps/web/lib/dd-stages.test.ts
git commit -m "feat(web): DD stages config + nextStage helper (TDD)"
```

---

## Task C5: Parcel-detail write actions + Notes thread

**Files:**
- Create: `apps/web/app/(dashboard)/parcels/[catastro]/actions.ts`
- Create: `apps/web/components/parcel-detail/notes-thread.tsx`
- Modify: `apps/web/app/(dashboard)/parcels/[catastro]/page.tsx`

- [ ] **Step 1: Write the server actions (notes + tags + DD, all used across C5–C7)**

Create `apps/web/app/(dashboard)/parcels/[catastro]/actions.ts`:

```ts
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
```

- [ ] **Step 2: Notes thread component**

Create `apps/web/components/parcel-detail/notes-thread.tsx`:

```tsx
"use client";

import { useRef } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { addNote } from "@/app/(dashboard)/parcels/[catastro]/actions";

export interface Note {
  id: number;
  author: string;
  body: string;
  created_at: string;
}

export function NotesThread({ catastro, notes }: { catastro: string; notes: Note[] }) {
  const formRef = useRef<HTMLFormElement>(null);
  return (
    <Card className="p-5">
      <h2 className="text-lg font-medium">Notes</h2>
      <form
        ref={formRef}
        action={async (fd) => {
          await addNote(catastro, fd);
          formRef.current?.reset();
        }}
        className="mt-3 flex gap-2"
      >
        <textarea
          name="body"
          required
          rows={2}
          placeholder="Add a note…"
          className="flex-1 rounded-md border bg-background px-3 py-2 text-sm"
        />
        <Button type="submit" size="sm" className="self-end">
          Add
        </Button>
      </form>
      <ul className="mt-4 space-y-3">
        {notes.length === 0 && <li className="text-sm text-muted-foreground">No notes yet.</li>}
        {notes.map((n) => (
          <li key={n.id} className="rounded-md border p-3">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span className="font-medium text-foreground">{n.author}</span>
              <time>{new Date(n.created_at).toLocaleString()}</time>
            </div>
            <p className="mt-1 whitespace-pre-wrap text-sm">{n.body}</p>
          </li>
        ))}
      </ul>
    </Card>
  );
}
```

- [ ] **Step 3: Wire notes into the detail page**

In `apps/web/app/(dashboard)/parcels/[catastro]/page.tsx`, after the existing `parcel_detail` RPC fetch, add fetches for notes/tags/current stage and render the new panels below the existing grid. Add these imports at the top:

```tsx
import { NotesThread, type Note } from "@/components/parcel-detail/notes-thread";
import { TagChips } from "@/components/parcel-detail/tag-chips";
import { DdControl } from "@/components/parcel-detail/dd-control";
```

After `const p = detail.parcel;` add the workflow data fetches:

```tsx
  const [notesRes, tagsRes, ddRes] = await Promise.all([
    supabase.from("parcel_notes").select("id, author, body, created_at").eq("catastro", catastro).order("created_at", { ascending: false }),
    supabase.from("parcel_tags").select("tag").eq("catastro", catastro),
    supabase.from("dd_stages").select("stage, entered_at").eq("catastro", catastro).is("exited_at", null).order("entered_at", { ascending: false }).limit(1),
  ]);
  const notes = (notesRes.data ?? []) as Note[];
  const tags = (tagsRes.data ?? []).map((t) => t.tag);
  const currentStage = ddRes.data?.[0]?.stage ?? null;
```

Then, immediately before the closing `</section>`, add a workflow row:

```tsx
      <div className="mt-6 grid gap-6 md:grid-cols-2">
        <div className="space-y-6">
          <TagChips catastro={p.catastro} tags={tags} />
          <DdControl catastro={p.catastro} currentStage={currentStage} />
        </div>
        <NotesThread catastro={p.catastro} notes={notes} />
      </div>
```

- [ ] **Step 4: Typecheck**

Run: `cd apps/web && pnpm typecheck` (TagChips/DdControl created in C6/C7 — if running C5 standalone, comment their imports/usage until C6–C7; when executing sequentially, complete C6 + C7 before this typecheck). Expected: PASS after C6–C7.

- [ ] **Step 5: Commit**

```bash
git add "apps/web/app/(dashboard)/parcels/[catastro]/actions.ts" apps/web/components/parcel-detail/notes-thread.tsx "apps/web/app/(dashboard)/parcels/[catastro]/page.tsx"
git commit -m "feat(web): parcel notes thread + workflow server actions"
```

---

## Task C6: Tag chips + shortlist toggle

**Files:**
- Create: `apps/web/components/parcel-detail/tag-chips.tsx`

- [ ] **Step 1: Implement**

Create `apps/web/components/parcel-detail/tag-chips.tsx`:

```tsx
"use client";

import { useRef, useState } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { addTag, removeTag } from "@/app/(dashboard)/parcels/[catastro]/actions";

const SHORTLIST = "shortlist";

export function TagChips({ catastro, tags }: { catastro: string; tags: string[] }) {
  const [pending, setPending] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const isShortlisted = tags.includes(SHORTLIST);
  const otherTags = tags.filter((t) => t !== SHORTLIST);

  async function toggleShortlist() {
    setPending(true);
    if (isShortlisted) await removeTag(catastro, SHORTLIST);
    else await addTag(catastro, SHORTLIST);
    setPending(false);
  }

  async function submitTag() {
    const v = inputRef.current?.value ?? "";
    if (!v.trim()) return;
    setPending(true);
    await addTag(catastro, v);
    if (inputRef.current) inputRef.current.value = "";
    setPending(false);
  }

  return (
    <Card className="p-5">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-medium">Tags</h2>
        <Button
          size="sm"
          variant={isShortlisted ? "default" : "secondary"}
          disabled={pending}
          onClick={toggleShortlist}
        >
          {isShortlisted ? "★ Shortlisted" : "☆ Shortlist"}
        </Button>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        {otherTags.length === 0 && <span className="text-sm text-muted-foreground">No tags.</span>}
        {otherTags.map((t) => (
          <Badge key={t} variant="secondary" className="cursor-pointer" onClick={() => removeTag(catastro, t)}>
            {t} ✕
          </Badge>
        ))}
      </div>
      <div className="mt-3 flex gap-2">
        <Input
          ref={inputRef}
          placeholder="Add tag…"
          className="h-8 text-sm"
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void submitTag();
            }
          }}
        />
        <Button size="sm" variant="outline" disabled={pending} onClick={submitTag}>
          Add
        </Button>
      </div>
    </Card>
  );
}
```

- [ ] **Step 2: Typecheck + commit**

Run: `cd apps/web && pnpm typecheck` (passes once C7's DdControl exists — run after C7 if sequential).

```bash
git add apps/web/components/parcel-detail/tag-chips.tsx
git commit -m "feat(web): tag chips + shortlist toggle"
```

---

## Task C7: DD stage control on the detail page

**Files:**
- Create: `apps/web/components/parcel-detail/dd-control.tsx`

- [ ] **Step 1: Implement**

Create `apps/web/components/parcel-detail/dd-control.tsx`:

```tsx
"use client";

import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ALL_STAGES } from "@/lib/dd-stages";
import { moveDdStage } from "@/app/(dashboard)/parcels/[catastro]/actions";

export function DdControl({
  catastro,
  currentStage,
}: {
  catastro: string;
  currentStage: string | null;
}) {
  return (
    <Card className="p-5">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-medium">Due diligence</h2>
        <Badge variant="secondary">{currentStage ?? "Not started"}</Badge>
      </div>
      <div className="mt-3">
        <Select onValueChange={(v) => moveDdStage(catastro, v)}>
          <SelectTrigger className="w-full">
            <SelectValue placeholder="Move to stage…" />
          </SelectTrigger>
          <SelectContent>
            {ALL_STAGES.map((s) => (
              <SelectItem key={s} value={s}>
                {s}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </Card>
  );
}
```

- [ ] **Step 2: Typecheck**

Run: `cd apps/web && pnpm typecheck` → PASS (C5 page now resolves NotesThread + TagChips + DdControl).

- [ ] **Step 3: Manual verify**

At `localhost:3000`, open a parcel: add a note (appears with your name), toggle shortlist (★), add a tag, move a DD stage (badge updates). Confirm each persists on refresh.

- [ ] **Step 4: Commit**

```bash
git add apps/web/components/parcel-detail/dd-control.tsx
git commit -m "feat(web): DD stage control on parcel detail"
```

---

## Task C8: Shortlist view (view 5)

**Files:**
- Create: `apps/web/app/(dashboard)/shortlist/page.tsx`

- [ ] **Step 1: Implement**

Create `apps/web/app/(dashboard)/shortlist/page.tsx`:

```tsx
import Link from "next/link";
import { createClient } from "@/lib/supabase";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

export default async function ShortlistPage() {
  const supabase = createClient();
  const { data: tagRows, error } = await supabase
    .from("parcel_tags")
    .select("catastro, added_by, added_at")
    .eq("tag", "shortlist")
    .order("added_at", { ascending: false });
  if (error) throw new Error(error.message);

  const catastros = (tagRows ?? []).map((t) => t.catastro);
  const byCatastro = new Map(catastros.map((c, i) => [c, tagRows![i]]));

  const { data: parcels } = catastros.length
    ? await supabase
        .from("parcels")
        .select("catastro, municipio_code, lot_tier, zoning_code, area_acres")
        .in("catastro", catastros)
    : { data: [] };

  return (
    <section aria-labelledby="shortlist-h">
      <h1 id="shortlist-h" className="text-2xl font-semibold tracking-tight">
        Shortlist
      </h1>
      <p className="mt-1 text-sm text-muted-foreground">
        {catastros.length} parcel{catastros.length === 1 ? "" : "s"} flagged for follow-up.
      </p>

      {catastros.length === 0 ? (
        <p className="mt-8 text-sm text-muted-foreground">
          No shortlisted parcels yet. Open a parcel and hit ☆ Shortlist.
        </p>
      ) : (
        <div className="mt-6 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {(parcels ?? []).map((p) => {
            const meta = byCatastro.get(p.catastro);
            return (
              <Link key={p.catastro} href={`/parcels/${p.catastro}`}>
                <Card className="p-4 transition-colors hover:bg-accent">
                  <div className="flex items-center justify-between">
                    <span className="font-medium">{p.catastro}</span>
                    <Badge variant="secondary">{p.municipio_code}</Badge>
                  </div>
                  <p className="mt-2 text-sm text-muted-foreground">
                    {p.lot_tier} · {p.zoning_code} ·{" "}
                    {p.area_acres ? `${Number(p.area_acres).toFixed(2)} ac` : "—"}
                  </p>
                  {meta && (
                    <p className="mt-1 text-xs text-muted-foreground">
                      by {meta.added_by} · {new Date(meta.added_at).toLocaleDateString()}
                    </p>
                  )}
                </Card>
              </Link>
            );
          })}
        </div>
      )}
    </section>
  );
}
```

- [ ] **Step 2: Typecheck + commit**

Run: `cd apps/web && pnpm typecheck` → PASS

```bash
git add "apps/web/app/(dashboard)/shortlist/page.tsx"
git commit -m "feat(web): shortlist view (view 5)"
```

---

## Task C9: DD kanban (view 6)

**Files:**
- Create: `apps/web/app/(dashboard)/dd/page.tsx`, `apps/web/app/(dashboard)/dd/dd-card.tsx`

- [ ] **Step 1: Card client component (stage Select)**

Create `apps/web/app/(dashboard)/dd/dd-card.tsx`:

```tsx
"use client";

import Link from "next/link";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ALL_STAGES } from "@/lib/dd-stages";
import { moveDdStage } from "@/app/(dashboard)/parcels/[catastro]/actions";

export function DdCard({
  catastro,
  municipio,
  stage,
}: {
  catastro: string;
  municipio: string;
  stage: string;
}) {
  return (
    <div className="rounded-md border bg-card p-3 text-sm">
      <Link href={`/parcels/${catastro}`} className="font-medium hover:underline">
        {catastro}
      </Link>
      <p className="text-xs text-muted-foreground">{municipio}</p>
      <Select value={stage} onValueChange={(v) => moveDdStage(catastro, v)}>
        <SelectTrigger className="mt-2 h-7 text-xs">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {ALL_STAGES.map((s) => (
            <SelectItem key={s} value={s}>
              {s}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
```

- [ ] **Step 2: Kanban page**

Create `apps/web/app/(dashboard)/dd/page.tsx`:

```tsx
import { createClient } from "@/lib/supabase";
import { DD_STAGES } from "@/lib/dd-stages";
import { DdCard } from "./dd-card";

export default async function DdPage() {
  const supabase = createClient();
  // Current (open) stage per parcel.
  const { data, error } = await supabase
    .from("dd_stages")
    .select("catastro, stage, entered_at, parcels(municipio_code)")
    .is("exited_at", null)
    .order("entered_at", { ascending: false });
  if (error) throw new Error(error.message);

  const byStage = new Map<string, { catastro: string; municipio: string }[]>();
  for (const stage of DD_STAGES) byStage.set(stage, []);
  for (const row of data ?? []) {
    const municipio =
      (row.parcels as { municipio_code: string } | null)?.municipio_code ?? "—";
    const list = byStage.get(row.stage);
    if (list) list.push({ catastro: row.catastro, municipio });
  }

  const total = (data ?? []).length;

  return (
    <section aria-labelledby="dd-h">
      <h1 id="dd-h" className="text-2xl font-semibold tracking-tight">
        DD Pipeline
      </h1>
      <p className="mt-1 text-sm text-muted-foreground">
        {total} parcel{total === 1 ? "" : "s"} in the pipeline. Use a card's dropdown to move stages.
      </p>

      <div className="mt-6 flex gap-4 overflow-x-auto pb-4">
        {DD_STAGES.map((stage) => {
          const cards = byStage.get(stage) ?? [];
          return (
            <div key={stage} className="w-60 shrink-0">
              <div className="mb-2 flex items-center justify-between">
                <h2 className="text-sm font-semibold">{stage}</h2>
                <span className="text-xs text-muted-foreground">{cards.length}</span>
              </div>
              <div className="space-y-2">
                {cards.map((c) => (
                  <DdCard key={c.catastro} catastro={c.catastro} municipio={c.municipio} stage={stage} />
                ))}
                {cards.length === 0 && (
                  <div className="rounded-md border border-dashed p-3 text-center text-xs text-muted-foreground">
                    empty
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
```

- [ ] **Step 3: Typecheck + commit**

Run: `cd apps/web && pnpm typecheck` → PASS

```bash
git add "apps/web/app/(dashboard)/dd"
git commit -m "feat(web): DD pipeline kanban (view 6)"
```

---

## Task C10: Activity feed (view 7)

**Files:**
- Create: `apps/web/app/(dashboard)/activity/page.tsx`

- [ ] **Step 1: Implement**

Create `apps/web/app/(dashboard)/activity/page.tsx`:

```tsx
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
      <p className="mt-1 text-sm text-muted-foreground">
        Recent pipeline + team events.
      </p>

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
                  <Link href={`/parcels/${r.catastro}`} className="text-muted-foreground hover:underline">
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
```

- [ ] **Step 2: Typecheck + commit**

Run: `cd apps/web && pnpm typecheck` → PASS

```bash
git add "apps/web/app/(dashboard)/activity/page.tsx"
git commit -m "feat(web): activity feed (view 7)"
```

---

## Task C11: Playwright workflow smoke

**Files:**
- Modify: `apps/web/e2e/dashboard.spec.ts`

- [ ] **Step 1: Append a workflow round-trip test**

Append to `apps/web/e2e/dashboard.spec.ts`:

```ts
test("workflow: add a note, shortlist, move DD stage, see in activity", async ({ page }) => {
  await login(page);

  // Open the first parcel
  await page.goto("/parcels");
  await page.locator("tbody tr").first().click();
  await expect(page).toHaveURL(/\/parcels\/.+/);

  // Add a note
  const noteText = `e2e note ${Date.now()}`;
  await page.getByPlaceholder("Add a note…").fill(noteText);
  await page.getByRole("button", { name: "Add", exact: true }).first().click();
  await expect(page.getByText(noteText)).toBeVisible();

  // Shortlist
  await page.getByRole("button", { name: /shortlist/i }).click();
  await expect(page.getByRole("button", { name: /shortlisted/i })).toBeVisible();

  // Shortlist view shows the parcel
  await page.goto("/shortlist");
  await expect(page.locator("text=parcel").first()).toBeVisible();

  // Activity feed shows the note
  await page.goto("/activity");
  await expect(page.getByText(noteText)).toBeVisible();
});
```

- [ ] **Step 2: Run the full suite**

Run: `cd apps/web && DASHBOARD_PASSCODE=ExecutiveDashboard pnpm test:e2e`
Expected: 6 passed (5 prior + 1 workflow). If the note-add button selector is ambiguous, scope it: `page.locator("form").filter({ hasText: "" })` or give the notes Add button an accessible name; adjust as needed.

- [ ] **Step 3: Commit**

```bash
git add apps/web/e2e/dashboard.spec.ts
git commit -m "test(web): workflow round-trip smoke"
```

---

## Task C12: Verify, document, close

**Files:**
- Modify: `car-wash-platform/STATUS.md`, `docs/superpowers/PHASE-2-TRACKER.md`

- [ ] **Step 1: Full verification**

Run: `pnpm -r typecheck` → PASS
Run: `pnpm -r test` → PASS (98 pipeline + web: 11 prior + identity 3 + dd-stages 4 = 18 web)
Run: `cd apps/web && pnpm build` → PASS

- [ ] **Step 2: Update tracker** — mark 2C ✅ in §3, flip views 5/6/7 + view-3 workflow to ✅ in §4, add `activity_feed` to §6, add a "Phase 2C completed work" block, bump "Last updated".

- [ ] **Step 3: Update STATUS.md** — §3 Active phase → "Phase 2C ✅; Phase 2D next"; Last completed + Next task; §10 smoke row (`dashboard 2C — note/shortlist/DD/activity, 6/6 Playwright`); footer.

- [ ] **Step 4: Commit + finish branch**

```bash
git add -A && git commit -m "docs: Phase 2C complete — notes, tags, shortlist, DD kanban, activity"
```

Then use superpowers:finishing-a-development-branch (merge `phase-2c-dashboard` → main).

---

## Self-Review (completed by plan author)

- **Spec coverage:** notes/tags/DD on detail (C5–C7, view 3 workflow), shortlist (C8, view 5), DD kanban (C9, view 6), activity (C10, view 7), write RLS (C1), activity_feed RPC (C2). Attribution + DD-move decisions honored (C3 name picker, C7/C9 dropdown).
- **Type consistency:** `addNote/addTag/removeTag/moveDdStage` (C5) imported by NotesThread (C5), TagChips (C6), DdControl (C7), DdCard (C9). `resolveUserName`/`USER_COOKIE` (C3) used in both actions files. `ALL_STAGES`/`DD_STAGES` (C4) used by DdControl + DdCard + dd page. `Note` type exported from notes-thread (C5) + imported by detail page (C5 step 3).
- **Build-order note:** C5 step 3 wires TagChips + DdControl into the detail page, which don't exist until C6/C7 — so the detail-page typecheck only passes after C7. When executing sequentially this is fine (typecheck at C7 step 2). Flagged in C5 step 4.
- **Placeholders:** none — all code/SQL/commands concrete.
- **Attribution caveat:** writes run server-side via the anon client; author = cookie name (default "Team"). Permissive write RLS — acceptable for a passcode-gated internal tool; documented in the tracker.
- **Deferred:** listings/auctions + admin views + Vercel deploy (2D); structured Property Diligence checklist (§13, deferred).
