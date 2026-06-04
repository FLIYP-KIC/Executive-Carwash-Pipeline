# Phase 2A — Dashboard Foundation, Auth & Read-Only Shell Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Stand up the `apps/web` Next.js 15 dashboard with a shared-passcode gate, Supabase anon-key data reads (RLS already applied), a shared shell, and two read-only views — Municipios (ranked rollups) and Parcels (filterable table with URL-encoded filters).

**Architecture:** A new Next.js App-Router app in the existing pnpm monorepo, deployed later as a separate Vercel project. Auth = a single `DASHBOARD_PASSCODE` env var; middleware checks for a signed `dashboard_session` cookie; no Supabase Auth. Data reads use the Supabase anon key directly — RLS `USING (true)` policies already applied to all tables (done 2026-05-30). A `latest_rollups()` RPC still needs to be created. Pure helpers (passcode check, filter (de)serialization) are TDD'd with Vitest; the login→view redirect flow gets a Playwright smoke.

**Passcode:** `ExecutiveDashboard` (set in `DASHBOARD_PASSCODE` env var — never commit this value).

**Tech Stack:** Next.js 15 + React 19, TypeScript 5.6, `@supabase/supabase-js`, shadcn/ui (Radix + Tailwind), TanStack Table, Vitest, Playwright. Reuses `@cw/config` + `@cw/types`.

**Spec references:**
- Phase 2 spec: [`2026-05-30-phase-2-dashboard.md`](../specs/2026-05-30-phase-2-dashboard.md) (§3 architecture, §4 auth/RLS, §5 views 1–2, §6 DB changes, §7 phase 2A)
- Base spec: [`2026-05-19-parcel-pipeline-and-dashboard-design.md`](../specs/2026-05-19-parcel-pipeline-and-dashboard-design.md) (§8 data model)

**Predecessor:** Phase 1 complete & deployed (base `STATUS.md`). All 17 tables exist; `municipio_rollups`, `parcels`, `scores`, `municipios`, `team_members` are populated/seeded (DORADO has 195 parcels + a rollup row).

**Working directory:** `/Users/foleyfamily/Documents/Projects/Claude OS/Car Wash/car-wash-platform/` (the git repo).

---

## File Structure

This plan creates / modifies:

```
car-wash-platform/
├── apps/web/                              NEW Next.js app
│   ├── package.json                       name "@cw/web"
│   ├── next.config.ts
│   ├── tsconfig.json
│   ├── tailwind.config.ts / postcss / globals.css
│   ├── components.json                    shadcn config
│   ├── middleware.ts                      session refresh + route gating
│   ├── .env.local.example
│   ├── vitest.config.ts
│   ├── playwright.config.ts
│   ├── lib/
│   │   ├── supabase.ts                    createClient() — anon key, no auth session
│   │   ├── auth.ts                        isValidPasscode() helper + .test.ts
│   │   ├── database.types.ts              generated Supabase types
│   │   └── parcel-filters.ts              filter (de)serialization + .test.ts
│   ├── components/
│   │   ├── ui/                            shadcn-generated primitives
│   │   ├── app-sidebar.tsx
│   │   └── parcels/parcels-table.tsx      client TanStack table
│   ├── app/
│   │   ├── layout.tsx                     root layout
│   │   ├── login/page.tsx + actions.ts    passcode form + server action (sets cookie)
│   │   └── (dashboard)/
│   │       ├── layout.tsx                 shell (sidebar) — middleware already gated
│   │       ├── page.tsx                   View 1 — Municipios
│   │       └── parcels/page.tsx           View 2 — Parcels table
│   └── e2e/dashboard.spec.ts              Playwright smoke
└── packages/db/drizzle/
    └── 0002_phase2_rls_and_rpcs.sql       ✅ ALREADY APPLIED (RLS + latest_rollups RPC)
```

**Conventions** (from 1A–1E + web rules): kebab-case files, PascalCase components, `use`-prefixed hooks, Tailwind tokens as CSS custom properties, RSC by default + `"use client"` only where needed, server actions for mutations, every pure helper has a `.test.ts` sibling.

---

## Pre-Implementation Checklist

- [ ] Fresh branch: `git checkout -b phase-2a-dashboard`
- [ ] `pnpm install` clean; `pnpm -r typecheck` + `pnpm -r test` green (98 tests)
- ✅ RLS applied to all tables (anon SELECT, done 2026-05-30 via Supabase SQL editor)
- ✅ Supabase anon key obtained: `eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...` (use in NEXT_PUBLIC_SUPABASE_ANON_KEY)
- ✅ Passcode decided: `ExecutiveDashboard` (goes in DASHBOARD_PASSCODE — never commit)
- [ ] `latest_rollups()` RPC still needs to be created in Supabase (Task A6)

---

## Task A1: Scaffold the `apps/web` Next.js app

**Files:**
- Create: `apps/web/package.json`, `next.config.ts`, `tsconfig.json`, `app/layout.tsx`, `app/page.tsx` (temporary), `app/globals.css`, `postcss.config.mjs`, `tailwind.config.ts`

- [ ] **Step 1: Create the app package manifest**

Create `apps/web/package.json`:

```json
{
  "name": "@cw/web",
  "version": "0.1.0",
  "private": true,
  "scripts": {
    "dev": "next dev",
    "build": "next build",
    "start": "next start",
    "typecheck": "tsc --noEmit",
    "lint": "next lint",
    "test": "vitest run",
    "test:e2e": "playwright test"
  },
  "dependencies": {
    "@cw/config": "workspace:*",
    "@cw/types": "workspace:*",
    "@supabase/ssr": "^0.5.2",
    "@supabase/supabase-js": "^2.45.0",
    "next": "^15.0.0",
    "react": "^19.0.0",
    "react-dom": "^19.0.0"
  },
  "devDependencies": {
    "@types/node": "^20.16.0",
    "@types/react": "^19.0.0",
    "@types/react-dom": "^19.0.0",
    "autoprefixer": "^10.4.20",
    "postcss": "^8.4.47",
    "tailwindcss": "^3.4.13",
    "typescript": "5.6.3",
    "vitest": "^2.1.2"
  }
}
```

- [ ] **Step 2: Create `apps/web/tsconfig.json`**

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "lib": ["dom", "dom.iterable", "ES2022"],
    "allowJs": false,
    "skipLibCheck": true,
    "strict": true,
    "noEmit": true,
    "esModuleInterop": true,
    "module": "esnext",
    "moduleResolution": "bundler",
    "resolveJsonModule": true,
    "isolatedModules": true,
    "jsx": "preserve",
    "incremental": true,
    "plugins": [{ "name": "next" }],
    "paths": { "@/*": ["./*"] }
  },
  "include": ["next-env.d.ts", "**/*.ts", "**/*.tsx", ".next/types/**/*.ts"],
  "exclude": ["node_modules"]
}
```

- [ ] **Step 3: Create `apps/web/next.config.ts`**

```ts
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@cw/config", "@cw/types"],
  experimental: { typedRoutes: true },
};

export default nextConfig;
```

- [ ] **Step 4: Tailwind + globals**

Create `apps/web/postcss.config.mjs`:

```js
export default { plugins: { tailwindcss: {}, autoprefixer: {} } };
```

Create `apps/web/tailwind.config.ts`:

```ts
import type { Config } from "tailwindcss";

export default {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}"],
  theme: { extend: {} },
  plugins: [],
} satisfies Config;
```

Create `apps/web/app/globals.css`:

```css
@tailwind base;
@tailwind components;
@tailwind utilities;

:root {
  --color-surface: oklch(98% 0 0);
  --color-text: oklch(18% 0 0);
  --color-accent: oklch(58% 0.16 250);
  --space-section: clamp(1.5rem, 1rem + 2vw, 3rem);
}
```

- [ ] **Step 5: Root layout + temporary home**

Create `apps/web/app/layout.tsx`:

```tsx
import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Executive CarWash PR — Dashboard",
  description: "Internal parcel acquisition dashboard",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
```

Create `apps/web/app/page.tsx` (temporary, replaced in A11/A13):

```tsx
export default function Home() {
  return <main>Executive CarWash PR dashboard — scaffold OK</main>;
}
```

- [ ] **Step 6: Install + verify dev server boots**

Run: `pnpm install`
Run: `cd apps/web && pnpm dev` then `curl -s localhost:3000 | grep -o "scaffold OK"`
Expected: prints `scaffold OK`. Stop the dev server.

- [ ] **Step 7: Commit**

```bash
git add apps/web pnpm-lock.yaml
git commit -m "feat(web): scaffold apps/web Next.js 15 app"
```

---

## Task A2: Initialize shadcn/ui + base primitives

**Files:**
- Create: `apps/web/components.json`, `apps/web/lib/utils.ts`, `apps/web/components/ui/*`

- [ ] **Step 1: Init shadcn (non-interactive defaults)**

Run from `apps/web`: `pnpm dlx shadcn@latest init -d`
Expected: creates `components.json`, `lib/utils.ts` (`cn()` helper), updates `globals.css`/`tailwind.config.ts` with the shadcn theme tokens.

- [ ] **Step 2: Add the primitives this phase needs**

Run from `apps/web`: `pnpm dlx shadcn@latest add button card table input badge sonner select label`
Expected: files appear under `components/ui/`.

- [ ] **Step 3: Verify typecheck**

Run: `cd apps/web && pnpm typecheck`
Expected: PASS (no errors).

- [ ] **Step 4: Commit**

```bash
git add apps/web
git commit -m "feat(web): add shadcn/ui + base primitives"
```

---

## Task A3: Supabase client + env

**Files:**
- Create: `apps/web/lib/supabase.ts`, `apps/web/.env.local.example`, `apps/web/.env.local`

No SSR package needed — we use the plain `@supabase/supabase-js` client with the anon key. No auth session management; RLS handles access via `USING (true)`.

- [ ] **Step 1: Env template**

Create `apps/web/.env.local.example`:

```
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
DASHBOARD_PASSCODE=
# Server-only — used by the admin Health re-run button in Phase 2D:
TRIGGER_SECRET_KEY=
```

Create `apps/web/.env.local` and fill in:
- `NEXT_PUBLIC_SUPABASE_URL` = value of `SUPABASE_URL` from `car-wash-platform/.env`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY` = the anon key (starts with `eyJhbGci…`)
- `DASHBOARD_PASSCODE` = `ExecutiveDashboard`

Confirm `.env.local` is in `apps/web/.gitignore` (Next.js adds it by default).

- [ ] **Step 2: Single Supabase client factory**

Create `apps/web/lib/supabase.ts`:

```ts
import { createClient as create } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";

export function createClient() {
  return create<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  );
}
```

- [ ] **Step 3: Commit** (database.types.ts stub added in A4)

Create a temporary stub `apps/web/lib/database.types.ts`:

```ts
export type Database = Record<string, unknown>;
```

```bash
git add apps/web/lib apps/web/.env.local.example
git commit -m "feat(web): supabase anon client + env template"
```

---

## Task A4: Generate Supabase database types

**Files:**
- Create/overwrite: `apps/web/lib/database.types.ts`

- [ ] **Step 1: Generate types from the live schema**

Run (from repo root, using the project ref `dbybfjkyejesknbvdiuw`):
`pnpm dlx supabase@latest gen types typescript --project-id dbybfjkyejesknbvdiuw --schema public > apps/web/lib/database.types.ts`

(If the Supabase CLI needs auth, run `pnpm dlx supabase login` first, or use the access token: `SUPABASE_ACCESS_TOKEN=… pnpm dlx supabase gen types …`.)

Expected: file now contains a full `export type Database = { public: { Tables: { parcels: …, municipios: …, municipio_rollups: …, team_members: …, scores: … } } }`.

- [ ] **Step 2: Verify typecheck still passes with real types**

Run: `cd apps/web && pnpm typecheck`
Expected: PASS.

- [ ] **Step 3: Commit**

```bash
git add apps/web/lib/database.types.ts
git commit -m "feat(web): generate supabase database types"
```

---

## Task A5: RLS migration ✅ ALREADY DONE (2026-05-30)

> RLS with `USING (true)` for anon + authenticated SELECT was applied directly in the
> Supabase SQL editor on 2026-05-30. All 15 tables have RLS enabled. Skip this task —
> proceed to A6 (`latest_rollups` RPC, which still needs to be created).

**What was applied:** `ALTER TABLE … ENABLE ROW LEVEL SECURITY` + `CREATE POLICY … FOR SELECT TO anon, authenticated USING (true)` for all data tables. Write policies for `parcel_notes`, `parcel_tags`, `dd_stages` will be added in Phase 2C when writes are implemented.

**File to commit for record:**
- Create: `packages/db/drizzle/0002_phase2_rls_and_rpcs.sql`

> RLS/policies/RPCs aren't expressible in the Drizzle schema DSL — add them as a raw
> SQL migration applied via the Supabase SQL editor or `psql $DATABASE_URL -f`.

- [ ] **Step 1: Write the migration (RLS + helpers; RPCs added in A6)**

Create `packages/db/drizzle/0002_phase2_rls_and_rpcs.sql`:

```sql
-- Phase 2 RLS + access helpers.
-- The pipeline writes with the service-role key (bypasses RLS); these policies
-- only ever gate the dashboard (anon key + user JWT).

-- ── Access helpers (SECURITY DEFINER avoids policy recursion) ──────────────
CREATE OR REPLACE FUNCTION public.is_team_member()
RETURNS boolean LANGUAGE sql SECURITY DEFINER STABLE AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.team_members
    WHERE email = (auth.jwt() ->> 'email') AND is_active = true
  );
$$;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean LANGUAGE sql SECURITY DEFINER STABLE AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.team_members
    WHERE email = (auth.jwt() ->> 'email') AND is_active = true AND role = 'admin'
  );
$$;

-- ── Read-only tables: SELECT for team members, no dashboard writes ─────────
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'municipios','parcels','scores','municipio_rollups','listings',
    'auction_events','competitors','traffic_segments','census_blockgroups',
    'pot_sources','pot_rules','change_log','scrape_runs'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', t);
    EXECUTE format('DROP POLICY IF EXISTS %I_sel ON public.%I;', t, t);
    EXECUTE format(
      'CREATE POLICY %I_sel ON public.%I FOR SELECT TO authenticated USING (public.is_team_member());',
      t, t
    );
  END LOOP;
END $$;

-- ── team_members: members read; admins write ───────────────────────────────
ALTER TABLE public.team_members ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS team_members_sel ON public.team_members;
DROP POLICY IF EXISTS team_members_admin_write ON public.team_members;
CREATE POLICY team_members_sel ON public.team_members
  FOR SELECT TO authenticated USING (public.is_team_member());
CREATE POLICY team_members_admin_write ON public.team_members
  FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());

-- ── Workflow tables: members read; write scoped to author (Phase 2C uses these) ─
ALTER TABLE public.parcel_notes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS parcel_notes_sel ON public.parcel_notes;
DROP POLICY IF EXISTS parcel_notes_ins ON public.parcel_notes;
DROP POLICY IF EXISTS parcel_notes_upd ON public.parcel_notes;
DROP POLICY IF EXISTS parcel_notes_del ON public.parcel_notes;
CREATE POLICY parcel_notes_sel ON public.parcel_notes
  FOR SELECT TO authenticated USING (public.is_team_member());
CREATE POLICY parcel_notes_ins ON public.parcel_notes
  FOR INSERT TO authenticated WITH CHECK (author = (auth.jwt() ->> 'email'));
CREATE POLICY parcel_notes_upd ON public.parcel_notes
  FOR UPDATE TO authenticated USING (author = (auth.jwt() ->> 'email'));
CREATE POLICY parcel_notes_del ON public.parcel_notes
  FOR DELETE TO authenticated USING (author = (auth.jwt() ->> 'email'));

ALTER TABLE public.parcel_tags ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS parcel_tags_sel ON public.parcel_tags;
DROP POLICY IF EXISTS parcel_tags_ins ON public.parcel_tags;
DROP POLICY IF EXISTS parcel_tags_del ON public.parcel_tags;
CREATE POLICY parcel_tags_sel ON public.parcel_tags
  FOR SELECT TO authenticated USING (public.is_team_member());
CREATE POLICY parcel_tags_ins ON public.parcel_tags
  FOR INSERT TO authenticated WITH CHECK (added_by = (auth.jwt() ->> 'email'));
CREATE POLICY parcel_tags_del ON public.parcel_tags
  FOR DELETE TO authenticated USING (public.is_team_member());

ALTER TABLE public.dd_stages ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS dd_stages_sel ON public.dd_stages;
DROP POLICY IF EXISTS dd_stages_ins ON public.dd_stages;
DROP POLICY IF EXISTS dd_stages_upd ON public.dd_stages;
CREATE POLICY dd_stages_sel ON public.dd_stages
  FOR SELECT TO authenticated USING (public.is_team_member());
CREATE POLICY dd_stages_ins ON public.dd_stages
  FOR INSERT TO authenticated WITH CHECK (public.is_team_member());
CREATE POLICY dd_stages_upd ON public.dd_stages
  FOR UPDATE TO authenticated USING (public.is_team_member());
```

- [ ] **Step 2: Apply the migration**

Run: `psql "$DATABASE_URL" -f packages/db/drizzle/0002_phase2_rls_and_rpcs.sql`
(or paste into the Supabase SQL editor). Expected: `CREATE FUNCTION` / `ALTER TABLE` / `CREATE POLICY` with no errors.

- [ ] **Step 3: Verify RLS is on**

Run: `psql "$DATABASE_URL" -c "SELECT relname, relrowsecurity FROM pg_class WHERE relname IN ('parcels','team_members','parcel_notes') ;"`
Expected: `relrowsecurity = t` for all three.

- [ ] **Step 4: Commit**

```bash
git add packages/db/drizzle/0002_phase2_rls_and_rpcs.sql
git commit -m "feat(db): phase 2 RLS policies + is_team_member/is_admin helpers"
```

---

## Task A6: `latest_rollups` read RPC

**Files:**
- Modify: `packages/db/drizzle/0002_phase2_rls_and_rpcs.sql` (append) — or a sibling `0003_phase2_read_rpcs.sql`

- [ ] **Step 1: Append the RPC to the migration file**

Append to `packages/db/drizzle/0002_phase2_rls_and_rpcs.sql`:

```sql
-- One latest municipio_rollups row per municipio (newest computed_at, any version),
-- joined to the municipio name/tier. SECURITY INVOKER → RLS applies.
CREATE OR REPLACE FUNCTION public.latest_rollups()
RETURNS TABLE (
  municipio_code text,
  name text,
  priority_tier text,
  scoring_version text,
  viable_parcel_count int,
  median_assessed_per_m2 numeric,
  pop_3mi_avg int,
  median_hh_income_avg numeric,
  aadt_max_corridor int,
  aadt_max_corridor_name text,
  competitor_count int,
  competitors_per_10k_pop numeric,
  median_composite_score smallint,
  top_composite_score smallint,
  attractiveness_score smallint,
  computed_at timestamptz
)
LANGUAGE sql SECURITY INVOKER STABLE AS $$
  SELECT DISTINCT ON (r.municipio_code)
    r.municipio_code, m.name, m.priority_tier, r.scoring_version,
    r.viable_parcel_count, r.median_assessed_per_m2, r.pop_3mi_avg,
    r.median_hh_income_avg, r.aadt_max_corridor, r.aadt_max_corridor_name,
    r.competitor_count, r.competitors_per_10k_pop, r.median_composite_score,
    r.top_composite_score, r.attractiveness_score, r.computed_at
  FROM public.municipio_rollups r
  JOIN public.municipios m ON m.code = r.municipio_code
  ORDER BY r.municipio_code, r.computed_at DESC;
$$;

GRANT EXECUTE ON FUNCTION public.latest_rollups() TO authenticated;
```

- [ ] **Step 2: Apply + verify**

Run: `psql "$DATABASE_URL" -f packages/db/drizzle/0002_phase2_rls_and_rpcs.sql`
Run: `psql "$DATABASE_URL" -c "SELECT municipio_code, viable_parcel_count, median_composite_score FROM latest_rollups();"`
Expected: at least the DORADO row (viable count ~183, median composite ~26 per STATUS §10).

- [ ] **Step 3: Commit**

```bash
git add packages/db/drizzle/0002_phase2_rls_and_rpcs.sql
git commit -m "feat(db): latest_rollups() read RPC"
```

---

## Task A7: Passcode auth helper (TDD)

**Files:**
- Create: `apps/web/lib/auth.ts`, `apps/web/lib/auth.test.ts`
- Create: `apps/web/vitest.config.ts`

- [ ] **Step 1: Vitest config**

Create `apps/web/vitest.config.ts`:

```ts
import { defineConfig } from "vitest/config";
import { resolve } from "node:path";

export default defineConfig({
  test: { environment: "node", include: ["**/*.test.ts"] },
  resolve: { alias: { "@": resolve(__dirname, ".") } },
});
```

- [ ] **Step 2: Write the failing test**

Create `apps/web/lib/auth.test.ts`:

```ts
import { describe, it, expect, beforeEach } from "vitest";

describe("isValidPasscode", () => {
  beforeEach(() => {
    process.env.DASHBOARD_PASSCODE = "TestPass123";
  });

  it("returns true for the correct passcode", async () => {
    const { isValidPasscode } = await import("@/lib/auth");
    expect(isValidPasscode("TestPass123")).toBe(true);
  });

  it("returns false for a wrong passcode", async () => {
    const { isValidPasscode } = await import("@/lib/auth");
    expect(isValidPasscode("wrong")).toBe(false);
  });

  it("returns false for null input", async () => {
    const { isValidPasscode } = await import("@/lib/auth");
    expect(isValidPasscode(null)).toBe(false);
  });

  it("returns false when env var is not set", async () => {
    delete process.env.DASHBOARD_PASSCODE;
    const { isValidPasscode } = await import("@/lib/auth");
    expect(isValidPasscode("anything")).toBe(false);
  });
});
```

- [ ] **Step 3: Run it — expect failure**

Run: `cd apps/web && pnpm vitest run lib/auth.test.ts`
Expected: FAIL — cannot find module `@/lib/auth`.

- [ ] **Step 4: Implement**

Create `apps/web/lib/auth.ts`:

```ts
export function isValidPasscode(input: string | null): boolean {
  const code = process.env.DASHBOARD_PASSCODE;
  if (!code || !input) return false;
  return input === code;
}
```

- [ ] **Step 5: Run it — expect pass**

Run: `cd apps/web && pnpm vitest run lib/auth.test.ts`
Expected: PASS (4 tests).

- [ ] **Step 6: Commit**

```bash
git add apps/web/lib/auth.ts apps/web/lib/auth.test.ts apps/web/vitest.config.ts
git commit -m "feat(web): passcode auth helper (TDD)"
```

---

## Task A8: Parcel filter (de)serialization helper (TDD)

**Files:**
- Create: `apps/web/lib/parcel-filters.ts`, `apps/web/lib/parcel-filters.test.ts`

- [ ] **Step 1: Write the failing test**

Create `apps/web/lib/parcel-filters.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { parseFilters, toSearchParams, type ParcelFilters } from "@/lib/parcel-filters";

describe("parcel-filters", () => {
  it("parses empty params into defaults", () => {
    const f = parseFilters(new URLSearchParams(""));
    expect(f).toEqual({
      municipios: [], lotTiers: [], zoning: [],
      minComposite: 0, maxComposite: 100,
      hasListing: false, taxDelinquent: false,
    });
  });

  it("parses multi-value + range params", () => {
    const f = parseFilters(
      new URLSearchParams("municipios=DORADO,CAGUAS&lotTiers=standard&minComposite=30&hasListing=1")
    );
    expect(f.municipios).toEqual(["DORADO", "CAGUAS"]);
    expect(f.lotTiers).toEqual(["standard"]);
    expect(f.minComposite).toBe(30);
    expect(f.hasListing).toBe(true);
  });

  it("round-trips through toSearchParams (omitting defaults)", () => {
    const f: ParcelFilters = {
      municipios: ["DORADO"], lotTiers: [], zoning: [],
      minComposite: 0, maxComposite: 100, hasListing: true, taxDelinquent: false,
    };
    const sp = toSearchParams(f);
    expect(sp.get("municipios")).toBe("DORADO");
    expect(sp.get("hasListing")).toBe("1");
    expect(sp.get("minComposite")).toBeNull(); // default omitted
  });
});
```

- [ ] **Step 2: Run — expect failure**

Run: `cd apps/web && pnpm vitest run lib/parcel-filters.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement**

Create `apps/web/lib/parcel-filters.ts`:

```ts
export interface ParcelFilters {
  municipios: string[];
  lotTiers: string[];
  zoning: string[];
  minComposite: number;
  maxComposite: number;
  hasListing: boolean;
  taxDelinquent: boolean;
}

const DEFAULTS: ParcelFilters = {
  municipios: [], lotTiers: [], zoning: [],
  minComposite: 0, maxComposite: 100, hasListing: false, taxDelinquent: false,
};

const list = (v: string | null): string[] =>
  v ? v.split(",").map((s) => s.trim()).filter(Boolean) : [];

export function parseFilters(sp: URLSearchParams): ParcelFilters {
  return {
    municipios: list(sp.get("municipios")),
    lotTiers: list(sp.get("lotTiers")),
    zoning: list(sp.get("zoning")),
    minComposite: sp.get("minComposite") ? Number(sp.get("minComposite")) : DEFAULTS.minComposite,
    maxComposite: sp.get("maxComposite") ? Number(sp.get("maxComposite")) : DEFAULTS.maxComposite,
    hasListing: sp.get("hasListing") === "1",
    taxDelinquent: sp.get("taxDelinquent") === "1",
  };
}

export function toSearchParams(f: ParcelFilters): URLSearchParams {
  const sp = new URLSearchParams();
  if (f.municipios.length) sp.set("municipios", f.municipios.join(","));
  if (f.lotTiers.length) sp.set("lotTiers", f.lotTiers.join(","));
  if (f.zoning.length) sp.set("zoning", f.zoning.join(","));
  if (f.minComposite !== DEFAULTS.minComposite) sp.set("minComposite", String(f.minComposite));
  if (f.maxComposite !== DEFAULTS.maxComposite) sp.set("maxComposite", String(f.maxComposite));
  if (f.hasListing) sp.set("hasListing", "1");
  if (f.taxDelinquent) sp.set("taxDelinquent", "1");
  return sp;
}
```

- [ ] **Step 4: Run — expect pass**

Run: `cd apps/web && pnpm vitest run lib/parcel-filters.test.ts`
Expected: PASS (3 tests).

- [ ] **Step 5: Commit**

```bash
git add apps/web/lib/parcel-filters.ts apps/web/lib/parcel-filters.test.ts
git commit -m "feat(web): parcel filter URL (de)serialization (TDD)"
```

---

## Task A9: Login page + passcode server action

**Files:**
- Create: `apps/web/app/login/page.tsx`, `apps/web/app/login/actions.ts`

- [ ] **Step 1: Server action — check passcode, set cookie, redirect**

Create `apps/web/app/login/actions.ts`:

```ts
"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { isValidPasscode } from "@/lib/auth";

export async function submitPasscode(_prev: unknown, formData: FormData) {
  const input = formData.get("passcode") as string | null;
  if (!isValidPasscode(input)) {
    return { error: "Incorrect passcode. Try again." };
  }
  const jar = await cookies();
  jar.set("dashboard_session", "1", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: 60 * 60 * 24 * 30, // 30 days
    path: "/",
  });
  redirect("/");
}
```

- [ ] **Step 2: Login form (client component using useActionState)**

Create `apps/web/app/login/page.tsx`:

```tsx
"use client";

import { useActionState } from "react";
import { submitPasscode } from "./actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card } from "@/components/ui/card";

export default function LoginPage() {
  const [state, action, pending] = useActionState(submitPasscode, {});
  return (
    <main className="grid min-h-screen place-items-center p-6">
      <Card className="w-full max-w-sm p-8">
        <h1 className="text-2xl font-semibold tracking-tight">Executive CarWash PR</h1>
        <p className="mt-1 text-sm text-muted-foreground">Enter the team passcode to access the dashboard.</p>
        <form action={action} className="mt-6 space-y-4">
          <div className="space-y-2">
            <Label htmlFor="passcode">Passcode</Label>
            <Input
              id="passcode"
              name="passcode"
              type="password"
              required
              autoComplete="current-password"
              autoFocus
            />
          </div>
          {state?.error && <p className="text-sm text-red-600">{state.error}</p>}
          <Button type="submit" className="w-full" disabled={pending}>
            {pending ? "Checking…" : "Enter"}
          </Button>
        </form>
      </Card>
    </main>
  );
}
```

- [ ] **Step 3: Verify typecheck**

Run: `cd apps/web && pnpm typecheck`
Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add apps/web/app/login
git commit -m "feat(web): passcode login page + server action"
```

---

## Task A10: ~~Auth callback~~ — REMOVED

> No Supabase Auth magic link = no OAuth callback route needed. Skip this task entirely.

---

## Task A11: Middleware — cookie-based route gating

**Files:**
- Create: `apps/web/middleware.ts`

- [ ] **Step 1: Check for dashboard_session cookie; redirect to /login if absent**

Create `apps/web/middleware.ts`:

```ts
import { type NextRequest, NextResponse } from "next/server";

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const hasSession = request.cookies.get("dashboard_session")?.value === "1";

  if (!hasSession && !pathname.startsWith("/login")) {
    return NextResponse.redirect(new URL("/login", request.url));
  }
  if (hasSession && pathname === "/login") {
    return NextResponse.redirect(new URL("/", request.url));
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)"],
};
```

- [ ] **Step 2: Typecheck + commit**

Run: `cd apps/web && pnpm typecheck` → PASS

```bash
git add apps/web/middleware.ts
git commit -m "feat(web): passcode cookie middleware"
```

---

## Task A12: Dashboard shell layout

**Files:**
- Create: `apps/web/components/app-sidebar.tsx`, `apps/web/app/(dashboard)/layout.tsx`
- Delete: `apps/web/app/page.tsx` (temporary home replaced by A13’s group page)

No team_members lookup needed — middleware already enforces the passcode gate.

- [ ] **Step 1: Sidebar nav**

Create `apps/web/components/app-sidebar.tsx`:

```tsx
import Link from "next/link";

const NAV = [
  { href: "/", label: "Municipios" },
  { href: "/parcels", label: "Parcels" },
  { href: "/listings", label: "Listings & Auctions" },
  { href: "/shortlist", label: "Shortlist" },
  { href: "/dd", label: "DD Pipeline" },
  { href: "/activity", label: "Activity" },
] as const;

export function AppSidebar() {
  return (
    <aside className="flex w-60 flex-col border-r bg-[var(--color-surface)] p-4">
      <div className="mb-6">
        <p className="text-sm font-semibold">Executive CarWash PR</p>
        <p className="text-xs text-muted-foreground">Internal dashboard</p>
      </div>
      <nav className="flex flex-col gap-1" aria-label="Main navigation">
        {NAV.map((n) => (
          <Link
            key={n.href}
            href={n.href}
            className="rounded px-3 py-2 text-sm hover:bg-black/5"
          >
            {n.label}
          </Link>
        ))}
      </nav>
    </aside>
  );
}
```

- [ ] **Step 2: Dashboard group layout — render shell**

Create `apps/web/app/(dashboard)/layout.tsx`:

```tsx
import { AppSidebar } from "@/components/app-sidebar";

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen">
      <AppSidebar />
      <main className="flex-1 p-[var(--space-section)]">{children}</main>
    </div>
  );
}
```

- [ ] **Step 3: Remove the temporary top-level home**

Run: `rm apps/web/app/page.tsx`
(The `(dashboard)/page.tsx` from A13 becomes `/`.)

- [ ] **Step 4: Typecheck + commit**

Run: `cd apps/web && pnpm typecheck` → PASS

```bash
git add -A apps/web/app apps/web/components/app-sidebar.tsx
git commit -m "feat(web): dashboard shell layout"
```

---

## Task A13: View 1 — Municipios (ranked rollups)

**Files:**
- Create: `apps/web/app/(dashboard)/page.tsx`

- [ ] **Step 1: Server component reading `latest_rollups()`**

Create `apps/web/app/(dashboard)/page.tsx`:

```tsx
import { createClient } from "@/lib/supabase";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

export default async function MunicipiosPage() {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("latest_rollups");
  if (error) throw new Error(error.message);

  const rows = (data ?? [])
    .slice()
    .sort((a, b) => (b.attractiveness_score ?? 0) - (a.attractiveness_score ?? 0));

  return (
    <section aria-labelledby="municipios-h">
      <h1 id="municipios-h" className="text-2xl font-semibold tracking-tight">Municipios</h1>
      <p className="mt-1 text-sm text-muted-foreground">Ranked by attractiveness.</p>

      {rows.length === 0 ? (
        <p className="mt-8 text-sm text-muted-foreground">
          No rollups computed yet. Run <code>score.rollups</code> in the pipeline.
        </p>
      ) : (
        <div className="mt-6 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {rows.map((r) => (
            <Card key={r.municipio_code} className="p-5">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-medium">{r.name}</h2>
                <Badge variant={r.priority_tier === "P1" ? "default" : "secondary"}>
                  {r.priority_tier}
                </Badge>
              </div>
              <dl className="mt-4 grid grid-cols-2 gap-y-2 text-sm">
                <dt className="text-muted-foreground">Viable parcels</dt>
                <dd className="text-right font-medium">{r.viable_parcel_count ?? "—"}</dd>
                <dt className="text-muted-foreground">Median composite</dt>
                <dd className="text-right font-medium">{r.median_composite_score ?? "—"}</dd>
                <dt className="text-muted-foreground">Top composite</dt>
                <dd className="text-right font-medium">{r.top_composite_score ?? "—"}</dd>
                <dt className="text-muted-foreground">Competitors</dt>
                <dd className="text-right font-medium">{r.competitor_count ?? "—"}</dd>
                <dt className="text-muted-foreground">Top corridor AADT</dt>
                <dd className="text-right font-medium">{r.aadt_max_corridor ?? "—"}</dd>
              </dl>
            </Card>
          ))}
        </div>
      )}
    </section>
  );
}
```

- [ ] **Step 2: Manual verify against the dev server**

Run: `cd apps/web && pnpm dev`, sign in with your allowlisted email, confirm `/` shows the DORADO card with a viable count (~183). Stop the server.

- [ ] **Step 3: Typecheck + commit**

Run: `cd apps/web && pnpm typecheck` → PASS

```bash
git add "apps/web/app/(dashboard)/page.tsx"
git commit -m "feat(web): municipios ranked view (view 1)"
```

---

## Task A14: View 2 — Parcels filterable table (no map)

**Files:**
- Create: `apps/web/components/parcels/parcels-table.tsx`, `apps/web/app/(dashboard)/parcels/page.tsx`
- Modify: `apps/web/package.json` (add `@tanstack/react-table`)

- [ ] **Step 1: Add TanStack Table**

Run: `cd apps/web && pnpm add @tanstack/react-table`

- [ ] **Step 2: Client table component (renders rows + reflects/edits filters via URL)**

Create `apps/web/components/parcels/parcels-table.tsx`:

```tsx
"use client";

import { useRouter, useSearchParams } from "next/navigation";
import {
  useReactTable, getCoreRowModel, getSortedRowModel, flexRender,
  type ColumnDef, type SortingState,
} from "@tanstack/react-table";
import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import { parseFilters, toSearchParams } from "@/lib/parcel-filters";

export interface ParcelRow {
  catastro: string;
  municipio_code: string;
  lot_tier: string;
  area_acres: number;
  zoning_code: string;
  composite_score: number | null;
  assessed_per_m2: number | null;
  has_active_listing: boolean;
  tax_status: string | null;
}

const columns: ColumnDef<ParcelRow>[] = [
  { accessorKey: "catastro", header: "Catastro" },
  { accessorKey: "municipio_code", header: "Municipio" },
  { accessorKey: "lot_tier", header: "Lot tier" },
  { accessorKey: "area_acres", header: "Acres",
    cell: (c) => (c.getValue<number>() ?? 0).toFixed(2) },
  { accessorKey: "zoning_code", header: "Zoning" },
  { accessorKey: "composite_score", header: "Composite",
    cell: (c) => <Badge>{c.getValue<number>() ?? "—"}</Badge> },
  { accessorKey: "assessed_per_m2", header: "$ / m²",
    cell: (c) => { const v = c.getValue<number>(); return v == null ? "—" : `$${v.toFixed(0)}`; } },
  { accessorKey: "has_active_listing", header: "Listing",
    cell: (c) => (c.getValue<boolean>() ? "Yes" : "—") },
];

export function ParcelsTable({ rows }: { rows: ParcelRow[] }) {
  const router = useRouter();
  const sp = useSearchParams();
  const filters = parseFilters(new URLSearchParams(sp.toString()));
  const [sorting, setSorting] = useState<SortingState>([{ id: "composite_score", desc: true }]);

  const table = useReactTable({
    data: rows, columns, state: { sorting }, onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(), getSortedRowModel: getSortedRowModel(),
  });

  function setComposite(min: number) {
    const next = toSearchParams({ ...filters, minComposite: min });
    router.push(`/parcels?${next.toString()}`);
  }

  return (
    <div>
      <div className="mb-4 flex items-center gap-3">
        <label className="text-sm text-muted-foreground" htmlFor="minc">Min composite</label>
        <Input id="minc" type="number" defaultValue={filters.minComposite} className="w-24"
          onBlur={(e) => setComposite(Number(e.target.value))} />
        <span className="text-sm text-muted-foreground">{rows.length} parcels</span>
      </div>
      <Table>
        <TableHeader>
          {table.getHeaderGroups().map((hg) => (
            <TableRow key={hg.id}>
              {hg.headers.map((h) => (
                <TableHead key={h.id} onClick={h.column.getToggleSortingHandler()}
                  className="cursor-pointer select-none">
                  {flexRender(h.column.columnDef.header, h.getContext())}
                </TableHead>
              ))}
            </TableRow>
          ))}
        </TableHeader>
        <TableBody>
          {table.getRowModel().rows.map((row) => (
            <TableRow key={row.id} className="cursor-pointer"
              onClick={() => router.push(`/parcels/${row.original.catastro}`)}>
              {row.getVisibleCells().map((cell) => (
                <TableCell key={cell.id}>
                  {flexRender(cell.column.columnDef.cell ?? cell.column.columnDef.header, cell.getContext())}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
```

- [ ] **Step 3: Server page — read parcels + latest score, apply filters**

Create `apps/web/app/(dashboard)/parcels/page.tsx`:

```tsx
import { createClient } from "@/lib/supabase";
import { parseFilters } from "@/lib/parcel-filters";
import { ParcelsTable, type ParcelRow } from "@/components/parcels/parcels-table";

export default async function ParcelsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const usp = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) if (typeof v === "string") usp.set(k, v);
  const f = parseFilters(usp);

  const supabase = await createClient();
  // Latest score per parcel via the scores view; join parcels. For 2A we read the
  // parcels table + most-recent score row per catastro using a PostgREST embedded
  // select ordered by scored_at. (2B replaces this with the parcels_geojson RPC.)
  let q = supabase
    .from("parcels")
    .select(
      "catastro, municipio_code, lot_tier, area_acres, zoning_code, assessed_per_m2, tax_status, scores(composite_score, has_active_listing, scored_at)"
    )
    .eq("is_active", true)
    .order("scored_at", { referencedTable: "scores", ascending: false })
    .limit(1, { referencedTable: "scores" });

  if (f.municipios.length) q = q.in("municipio_code", f.municipios);
  if (f.lotTiers.length) q = q.in("lot_tier", f.lotTiers);
  if (f.zoning.length) q = q.in("zoning_code", f.zoning);
  if (f.taxDelinquent) q = q.eq("tax_status", "delinquent");

  const { data, error } = await q;
  if (error) throw new Error(error.message);

  const rows: ParcelRow[] = (data ?? [])
    .map((p) => {
      const s = Array.isArray(p.scores) ? p.scores[0] : p.scores;
      return {
        catastro: p.catastro,
        municipio_code: p.municipio_code,
        lot_tier: p.lot_tier,
        area_acres: Number(p.area_acres ?? 0),
        zoning_code: p.zoning_code,
        composite_score: s?.composite_score ?? null,
        assessed_per_m2: p.assessed_per_m2 != null ? Number(p.assessed_per_m2) : null,
        has_active_listing: Boolean(s?.has_active_listing),
        tax_status: p.tax_status,
      };
    })
    .filter((r) => (r.composite_score ?? 0) >= f.minComposite && (r.composite_score ?? 0) <= f.maxComposite)
    .filter((r) => (f.hasListing ? r.has_active_listing : true));

  return (
    <section aria-labelledby="parcels-h">
      <h1 id="parcels-h" className="text-2xl font-semibold tracking-tight">Parcels</h1>
      <p className="mt-1 text-sm text-muted-foreground">Filterable shortlist candidates.</p>
      <div className="mt-6">
        <ParcelsTable rows={rows} />
      </div>
    </section>
  );
}
```

- [ ] **Step 4: Manual verify**

Run: `cd apps/web && pnpm dev`; visit `/parcels`; confirm DORADO parcels render, sorting by composite works, changing "Min composite" updates the URL (`?minComposite=…`) and the row set, and clicking a row navigates to `/parcels/<catastro>` (404 page is fine — detail is Phase 2B). Stop the server.

- [ ] **Step 5: Typecheck + commit**

Run: `cd apps/web && pnpm typecheck` → PASS

```bash
git add apps/web/app apps/web/components/parcels apps/web/package.json pnpm-lock.yaml
git commit -m "feat(web): parcels filterable table view (view 2)"
```

---

## Task A15: Playwright login→view smoke

**Files:**
- Create: `apps/web/playwright.config.ts`, `apps/web/e2e/dashboard.spec.ts`
- Modify: `apps/web/package.json` (add `@playwright/test`)

> Passcode auth means full E2E is straightforward — the smoke can test the complete
> login→dashboard flow by submitting the passcode. No email inbox needed.

- [ ] **Step 1: Add Playwright**

Run: `cd apps/web && pnpm add -D @playwright/test && pnpm exec playwright install chromium`

- [ ] **Step 2: Config**

Create `apps/web/playwright.config.ts`:

```ts
import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  use: { baseURL: "http://localhost:3000" },
  webServer: {
    command: "pnpm dev",
    url: "http://localhost:3000/login",
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
```

- [ ] **Step 3: Smoke spec**

Create `apps/web/e2e/dashboard.spec.ts`:

```ts
import { test, expect } from "@playwright/test";

test("unauthenticated visit redirects to login", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/login/);
  await expect(page.getByRole("heading", { name: "Executive CarWash PR" })).toBeVisible();
  await expect(page.getByLabel("Passcode")).toBeVisible();
});

test("wrong passcode shows error", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Passcode").fill("wrongpassword");
  await page.getByRole("button", { name: /enter/i }).click();
  await expect(page.getByText(/incorrect passcode/i)).toBeVisible();
});

test("correct passcode grants access to the dashboard", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Passcode").fill(process.env.DASHBOARD_PASSCODE ?? "ExecutiveDashboard");
  await page.getByRole("button", { name: /enter/i }).click();
  await expect(page).toHaveURL("/");
  await expect(page.getByRole("heading", { name: "Municipios" })).toBeVisible();
});
```

- [ ] **Step 4: Run the smoke**

Run: `cd apps/web && pnpm test:e2e`
Expected: 3 passed.

- [ ] **Step 5: Commit**

```bash
git add apps/web/playwright.config.ts apps/web/e2e apps/web/package.json pnpm-lock.yaml
git commit -m "test(web): playwright login smoke"
```

---

## Task A16: Verify, document, close

**Files:**
- Modify: `STATUS.md`, `apps/web/.gitignore` (confirm `.env.local`, `.next` ignored)

- [ ] **Step 1: Full repo verification**

Run: `pnpm -r typecheck` → PASS
Run: `pnpm -r test` → PASS (98 pipeline + 7 new web unit tests)
Run: `cd apps/web && pnpm build` → PASS (production build compiles)

- [ ] **Step 2: Confirm secrets aren't tracked**

Run: `git status --porcelain apps/web/.env.local`
Expected: empty (ignored). If not, add `apps/web/.env.local` to `apps/web/.gitignore`.

- [ ] **Step 3: Update STATUS.md**

In `STATUS.md`: tick Phase 2A in the phase table, add a row to §10 smoke history (`2026-05-30 dashboard 2A — login redirect + municipios + parcels table verified locally`), append the architecture note that `apps/web` exists, and update §3 "Last completed task" / "Next task" (→ Phase 2B map & parcel detail).

- [ ] **Step 4: Commit + offer to open a PR / merge**

```bash
git add STATUS.md
git commit -m "docs: Phase 2A complete — dashboard foundation, auth, read-only views"
```

Then follow superpowers:finishing-a-development-branch for merge/PR options.

---

## Self-Review (completed by plan author)

- **Spec coverage:** 2A scope from spec §7 — scaffold (A1–A2), Supabase client/env (A3), DB types (A4), RLS ✅ done (A5), latest_rollups RPC (A6), passcode helper TDD (A7), filter helper TDD (A8), passcode login (A9), A10 removed, cookie middleware (A11), shell layout (A12), Municipios view (A13), Parcels table view (A14), Playwright smoke (A15). All covered.
- **Type consistency:** `ParcelFilters`/`parseFilters`/`toSearchParams` (A8) used identically in A14; `ParcelRow` defined in A14 and used by its page; `latest_rollups()` columns (A6) match fields read in A13; `isValidPasscode` (A7) called in A9 actions.ts — consistent signature. **Note:** `latest_rollups` RPC is created in A6 *after* types are generated in A4 — in A13 cast the `.rpc()` return with `as { data: LatestRollupRow[] | null; error: unknown }` or regenerate types after A6.
- **Passcode security note:** `DASHBOARD_PASSCODE` is server-only (no `NEXT_PUBLIC_` prefix) — never exposed to the client. The cookie is `httpOnly` so JS can't read it. Fine for an internal team tool.
- **Placeholders:** none — every code/SQL/command step is concrete.
- **Deferred to later sub-phases (by design):** map (2B), parcel detail page (2B), notes/tags/DD/shortlist/activity (2C), listings/admin (2D).
