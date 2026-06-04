# Phase 1E — Hardening & Handoff Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the Phase 1 pipeline production-grade: validate every task payload, surface staleness/health, assemble change digests, audit queues/retries/idempotency, and confirm the free-tier budget — then ship a clean Phase 1 handoff.

**Architecture:** Pure-logic modules (Zod schemas, staleness evaluator, change-digest builder) are fully unit-tested offline, then wired into thin Trigger.dev tasks. One new schedule (`cron.weekly-health`). No external data sources — Phase 1E has zero dependency on the blocked market sources, so it completes cleanly.

**Tech Stack:** TypeScript (Node 20 LTS), Trigger.dev v4, Drizzle ORM + PostGIS, Zod, Vitest.

**Spec references:**
- Base: [`2026-05-19-parcel-pipeline-and-dashboard-design.md`](../specs/2026-05-19-parcel-pipeline-and-dashboard-design.md) (§10 orchestration, failure isolation, observability)
- Addendum: [`2026-05-29-phase-1cde-scoring-market-hardening.md`](../specs/2026-05-29-phase-1cde-scoring-market-hardening.md) (§4, decision D25 — v4 migration already done)

**Predecessor:** Phases 1A–1D merged to main. 87 tests green. Trigger.dev v4.4.6 deployed.

**Working directory:** `/Users/foleyfamily/Documents/Projects/Claude OS/Car Wash/car-wash-platform/`.

---

## File Structure

```
car-wash-platform/apps/pipeline/src/
├── shared/
│   ├── payload-schemas.ts        NEW + .test.ts   (Zod schemas + parsePayload helper)
│   ├── staleness.ts              NEW + .test.ts   (pure staleness/spine-privilege evaluator)
│   └── change-digest.ts          NEW + .test.ts   (pure change_log → digest text)
├── trigger/
│   ├── callable/
│   │   ├── health-check-staleness.ts   NEW
│   │   └── notify-changes.ts           NEW
│   └── scheduled/
│       └── weekly-health.ts            NEW
└── (edits to all existing callable tasks to add payload validation)
└── trigger.config.ts            MODIFY (native failure alerts — if supported by plan)
```

**Conventions** identical to 1A–1D: kebab-case files, camelCase Drizzle vars, dot-namespaced Trigger IDs, `.test.ts` siblings, idempotency keys on child tasks.

---

## Pre-Implementation Checklist

- [ ] `git checkout -b phase-1e-hardening`
- [ ] On main: `pnpm -r test` green (87), `pnpm -r typecheck` clean
- [ ] `zod` is already a dependency (used in `packages/config`? confirm: `pnpm --filter @cw/pipeline list zod`). If absent: `pnpm --filter @cw/pipeline add zod`

---

## Task 69: Shared payload schemas + parser (TDD)

Central Zod schemas for every callable payload, plus a `parsePayload` helper that throws a clear, actionable error (fixes the base STATUS §11 opaque `UNDEFINED_VALUE` problem).

**Files:**
- Create: `apps/pipeline/src/shared/payload-schemas.ts`
- Create: `apps/pipeline/src/shared/payload-schemas.test.ts`

- [ ] **Step 1: Write the failing test**

```typescript
// apps/pipeline/src/shared/payload-schemas.test.ts
import { describe, it, expect } from "vitest";
import { MunicipioPayload, ListingSourcePayload, parsePayload } from "./payload-schemas";

describe("parsePayload", () => {
  it("returns the parsed value on valid input", () => {
    expect(parsePayload(MunicipioPayload, { municipioCode: "DORADO" })).toEqual({ municipioCode: "DORADO" });
  });

  it("throws a clear error naming the task + missing field", () => {
    expect(() => parsePayload(MunicipioPayload, {}, "scrape.census-dataset")).toThrow(
      /scrape\.census-dataset.*municipioCode/s
    );
  });

  it("rejects an unknown listing source", () => {
    expect(() => parsePayload(ListingSourcePayload, { source: "zillow" })).toThrow(/source/);
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `pnpm --filter @cw/pipeline test payload-schemas`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement**

```typescript
// apps/pipeline/src/shared/payload-schemas.ts
import { z } from "zod";

export const MunicipioPayload = z.object({
  municipioCode: z.string().min(1),
  scrapeRunId: z.string().optional(),
});

export const ComputeBatchPayload = z.object({
  municipioCode: z.string().min(1).optional(),
});

export const CatastroPayload = z.object({
  catastro: z.string().min(1),
  scrapeRunId: z.string().optional(),
});

export const CrimMunicipioPayload = z.object({
  municipioCode: z.string().min(1),
  mode: z.enum(["full", "delta"]),
  scrapeRunId: z.string().optional(),
});

export const ListingSourcePayload = z.object({
  source: z.enum(["loopnet", "crexi", "red_atlas", "pr_sothebys"]),
});

export const AuctionSourcePayload = z.object({
  source: z.enum(["crim_subastas", "pridco", "hacienda"]),
});

export const SourceIdPayload = z.object({
  sourceId: z.string().min(1),
});

/**
 * Parse a task payload, throwing a clear error that names the task and the
 * exact validation problem (replaces opaque downstream failures).
 */
export function parsePayload<T>(schema: z.ZodType<T>, payload: unknown, taskId = "task"): T {
  const result = schema.safeParse(payload);
  if (!result.success) {
    const issues = result.error.issues
      .map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`)
      .join("; ");
    throw new Error(`[${taskId}] invalid payload — ${issues}`);
  }
  return result.data;
}
```

- [ ] **Step 4: Run to verify it passes**

Run: `pnpm --filter @cw/pipeline test payload-schemas`
Expected: PASS (3 tests).

- [ ] **Step 5: Commit**

```bash
git add apps/pipeline/src/shared/payload-schemas.ts apps/pipeline/src/shared/payload-schemas.test.ts
git commit -m "feat(pipeline): shared Zod payload schemas + clear-error parser (TDD)"
```

---

## Task 70: Apply payload validation to all callable tasks

Wrap each callable's `run` payload through `parsePayload` so bad inputs fail fast and legibly.

**Files (modify each callable's first lines of `run`):**
- `scrape-census-dataset.ts`, `scrape-osm-municipio.ts`, `scrape-places-municipio.ts`,
  `scrape-mipr-municipio.ts`, `discover-pot-municipio.ts` → `MunicipioPayload`
- `score-compute-batch.ts` → `ComputeBatchPayload`
- `scrape-crim-parcel.ts` → `CatastroPayload`
- `scrape-crim-municipio.ts` → `CrimMunicipioPayload`
- `scrape-listings-source.ts` → `ListingSourcePayload`
- `scrape-auctions-source.ts` → `AuctionSourcePayload`
- `extract-pot-source.ts` → `SourceIdPayload`

> Tasks with no payload (`scrape.dtop-aadt`, `score.rollups`, `match.listing-to-parcel`, `match.auction-to-parcel`) need no change.

- [ ] **Step 1: Edit one task as the pattern (census)**

In `scrape-census-dataset.ts`, add the import and replace the payload destructure:

```typescript
import { MunicipioPayload, parsePayload } from "../../shared/payload-schemas";
// ...
  run: async (rawPayload: unknown): Promise<Result> => {
    const payload = parsePayload(MunicipioPayload, rawPayload, "scrape.census-dataset");
    // ...rest unchanged (uses payload.municipioCode)
```

- [ ] **Step 2: Repeat for each callable in the list above**

Use that task's matching schema and its own task id string. Keep the rest of each `run` body unchanged. For example `scrape-listings-source.ts`:

```typescript
import { ListingSourcePayload, parsePayload } from "../../shared/payload-schemas";
// ...
  run: async (rawPayload: unknown) => {
    const payload = parsePayload(ListingSourcePayload, rawPayload, "scrape.listings-source");
    // ...rest unchanged (uses payload.source)
```

- [ ] **Step 3: Typecheck**

Run: `pnpm --filter @cw/pipeline exec tsc --noEmit`
Expected: PASS. (If a task previously typed its payload as a concrete interface, the `rawPayload: unknown` + parsed value keeps call sites valid because the Zod-inferred type matches.)

- [ ] **Step 4: Run full test suite**

Run: `pnpm -r test`
Expected: 90 tests pass (87 + 3 from Task 69).

- [ ] **Step 5: Commit**

```bash
git add apps/pipeline/src/trigger/callable/
git commit -m "feat(pipeline): validate all callable task payloads with Zod"
```

---

## Task 71: Staleness evaluator (TDD)

Pure function: given the latest `scrape_runs` rows, decide which pipelines are stale and whether the spine-privilege rule fired (MIPR failed on ≥2 consecutive runs — base-spec §10).

**Files:**
- Create: `apps/pipeline/src/shared/staleness.ts`
- Create: `apps/pipeline/src/shared/staleness.test.ts`

- [ ] **Step 1: Write the failing test**

```typescript
// apps/pipeline/src/shared/staleness.test.ts
import { describe, it, expect } from "vitest";
import { evaluateStaleness, type RunRecord } from "./staleness";

const now = new Date("2026-05-29T12:00:00Z");

function run(p: Partial<RunRecord>): RunRecord {
  return { pipelineName: "cron.weekly-spine", status: "success", finishedAt: now, ...p };
}

describe("evaluateStaleness", () => {
  it("flags a pipeline whose last success is older than its max-age", () => {
    const old = new Date("2026-05-01T00:00:00Z"); // ~28 days old
    const report = evaluateStaleness([run({ pipelineName: "cron.weekly-spine", finishedAt: old })], now);
    const spine = report.pipelines.find((p) => p.pipelineName === "cron.weekly-spine");
    expect(spine?.stale).toBe(true);
  });

  it("does not flag a fresh pipeline", () => {
    const report = evaluateStaleness([run({ pipelineName: "cron.daily-scoring", finishedAt: now })], now);
    const s = report.pipelines.find((p) => p.pipelineName === "cron.daily-scoring");
    expect(s?.stale).toBe(false);
  });

  it("raises spine alert when MIPR failed on the 2 most recent runs", () => {
    const runs = [
      run({ pipelineName: "cron.weekly-spine", status: "failed", finishedAt: now }),
      run({ pipelineName: "cron.weekly-spine", status: "failed", finishedAt: new Date("2026-05-22T04:00:00Z") }),
    ];
    const report = evaluateStaleness(runs, now);
    expect(report.spineAlert).toBe(true);
  });

  it("no spine alert when the most recent spine run succeeded", () => {
    const runs = [
      run({ pipelineName: "cron.weekly-spine", status: "success", finishedAt: now }),
      run({ pipelineName: "cron.weekly-spine", status: "failed", finishedAt: new Date("2026-05-22T04:00:00Z") }),
    ];
    expect(evaluateStaleness(runs, now).spineAlert).toBe(false);
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `pnpm --filter @cw/pipeline test staleness`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement**

```typescript
// apps/pipeline/src/shared/staleness.ts

export interface RunRecord {
  pipelineName: string;
  status: string; // 'success' | 'partial' | 'failed' | 'running'
  finishedAt: Date | null;
}

export interface PipelineHealth {
  pipelineName: string;
  lastSuccessAt: Date | null;
  ageHours: number | null;
  maxAgeHours: number;
  stale: boolean;
}

export interface StalenessReport {
  pipelines: PipelineHealth[];
  spineAlert: boolean;
  generatedAt: Date;
}

const HOUR_MS = 3_600_000;

/** Max acceptable age (hours) since last success, per pipeline cadence. */
const MAX_AGE_HOURS: Record<string, number> = {
  "cron.weekly-spine": 24 * 8, // weekly + 1 day grace
  "cron.daily-p1": 24 * 2,
  "cron.daily-scoring": 24 * 2,
  "cron.weekly-poi": 24 * 8,
  "cron.monthly-data": 24 * 35,
  "cron.weekly-market": 24 * 8,
  "cron.daily-pot": 24 * 2,
};
const DEFAULT_MAX_AGE_HOURS = 24 * 8;

export function evaluateStaleness(runs: RunRecord[], now: Date): StalenessReport {
  // Group by pipeline, newest first.
  const byPipeline = new Map<string, RunRecord[]>();
  for (const r of runs) {
    const list = byPipeline.get(r.pipelineName) ?? [];
    list.push(r);
    byPipeline.set(r.pipelineName, list);
  }
  for (const list of byPipeline.values()) {
    list.sort((a, b) => (b.finishedAt?.getTime() ?? 0) - (a.finishedAt?.getTime() ?? 0));
  }

  const pipelines: PipelineHealth[] = [];
  for (const [name, list] of byPipeline) {
    const lastSuccess = list.find((r) => r.status === "success" && r.finishedAt) ?? null;
    const lastSuccessAt = lastSuccess?.finishedAt ?? null;
    const ageHours = lastSuccessAt ? (now.getTime() - lastSuccessAt.getTime()) / HOUR_MS : null;
    const maxAgeHours = MAX_AGE_HOURS[name] ?? DEFAULT_MAX_AGE_HOURS;
    pipelines.push({
      pipelineName: name,
      lastSuccessAt,
      ageHours,
      maxAgeHours,
      stale: ageHours === null || ageHours > maxAgeHours,
    });
  }

  // Spine privilege: the 2 most recent cron.weekly-spine runs both failed.
  const spineRuns = (byPipeline.get("cron.weekly-spine") ?? []).slice(0, 2);
  const spineAlert = spineRuns.length >= 2 && spineRuns.every((r) => r.status === "failed");

  return { pipelines, spineAlert, generatedAt: now };
}
```

- [ ] **Step 4: Run to verify it passes**

Run: `pnpm --filter @cw/pipeline test staleness`
Expected: PASS (4 tests).

- [ ] **Step 5: Commit**

```bash
git add apps/pipeline/src/shared/staleness.ts apps/pipeline/src/shared/staleness.test.ts
git commit -m "feat(pipeline): staleness + spine-privilege evaluator (TDD)"
```

---

## Task 72: `health.check-staleness` task + `cron.weekly-health`

**Files:**
- Create: `apps/pipeline/src/trigger/callable/health-check-staleness.ts`
- Create: `apps/pipeline/src/trigger/scheduled/weekly-health.ts`
- Modify: `apps/pipeline/src/index.ts`

- [ ] **Step 1: Write the callable**

```typescript
// apps/pipeline/src/trigger/callable/health-check-staleness.ts
import { task, logger } from "@trigger.dev/sdk";
import { sql } from "drizzle-orm";
import { db } from "@cw/db";
import { evaluateStaleness, type RunRecord } from "../../shared/staleness";
import { standardRetry } from "../retry-policies";

async function rows<T>(query: Promise<unknown>): Promise<T[]> {
  return (await query) as unknown as T[];
}

export const healthCheckStaleness = task({
  id: "health.check-staleness",
  retry: standardRetry,
  run: async () => {
    // Last 50 finished runs is plenty to evaluate per-pipeline recency.
    const recent = await rows<{ pipeline_name: string; status: string; finished_at: string | null }>(db.execute(sql`
      SELECT pipeline_name, status, finished_at
      FROM scrape_runs
      WHERE finished_at IS NOT NULL
      ORDER BY finished_at DESC
      LIMIT 50
    `));

    const records: RunRecord[] = recent.map((r) => ({
      pipelineName: r.pipeline_name,
      status: r.status,
      finishedAt: r.finished_at ? new Date(r.finished_at) : null,
    }));

    const report = evaluateStaleness(records, new Date());
    const staleNames = report.pipelines.filter((p) => p.stale).map((p) => p.pipelineName);

    if (report.spineAlert) logger.error("SPINE ALERT: cron.weekly-spine failed on 2 consecutive runs");
    if (staleNames.length > 0) logger.warn("Stale pipelines", { stale: staleNames });
    else logger.log("All pipelines fresh");

    return {
      staleCount: staleNames.length,
      stale: staleNames,
      spineAlert: report.spineAlert,
    };
  },
});
```

- [ ] **Step 2: Write the schedule**

```typescript
// apps/pipeline/src/trigger/scheduled/weekly-health.ts
import { schedules, logger } from "@trigger.dev/sdk";
import { healthCheckStaleness } from "../callable/health-check-staleness.js";

/** cron.weekly-health — Mondays 09:00 AST. Staleness + spine-privilege summary. */
export const weeklyHealth = schedules.task({
  id: "cron.weekly-health",
  cron: { pattern: "0 9 * * 1", timezone: "America/Puerto_Rico" },
  run: async () => {
    const result = await healthCheckStaleness.triggerAndWait();
    logger.log("Weekly health check complete", { ok: result.ok });
    return { status: "ok" as const };
  },
});
```

- [ ] **Step 3: Export both**

Add to `apps/pipeline/src/index.ts`:
```typescript
export { healthCheckStaleness } from "./trigger/callable/health-check-staleness.js";
export { weeklyHealth } from "./trigger/scheduled/weekly-health.js";
```

- [ ] **Step 4: Typecheck + commit**

Run: `pnpm --filter @cw/pipeline exec tsc --noEmit`
Expected: PASS

```bash
git add apps/pipeline/src/trigger/callable/health-check-staleness.ts apps/pipeline/src/trigger/scheduled/weekly-health.ts apps/pipeline/src/index.ts
git commit -m "feat(pipeline): health.check-staleness + cron.weekly-health (8th schedule)"
```

---

## Task 73: Change-digest builder + `notify.changes` (TDD)

Assembles a human-readable digest of recent `change_log` rows. Email delivery is Month 2 (base-spec §13); for now it logs the digest.

**Files:**
- Create: `apps/pipeline/src/shared/change-digest.ts` + `.test.ts`
- Create: `apps/pipeline/src/trigger/callable/notify-changes.ts`
- Modify: `apps/pipeline/src/index.ts`

- [ ] **Step 1: Write the failing test**

```typescript
// apps/pipeline/src/shared/change-digest.test.ts
import { describe, it, expect } from "vitest";
import { buildChangeDigest, type ChangeRow } from "./change-digest";

const rows: ChangeRow[] = [
  { changeType: "new_parcel", deltaSummary: "New parcel 060-000-001-01", catastro: "060-000-001-01" },
  { changeType: "price_change", deltaSummary: "Assessed value: 100000 → 120000", catastro: "060-000-001-02" },
  { changeType: "new_parcel", deltaSummary: "New parcel 060-000-001-03", catastro: "060-000-001-03" },
];

describe("buildChangeDigest", () => {
  it("counts changes by type and lists them", () => {
    const digest = buildChangeDigest(rows);
    expect(digest.total).toBe(3);
    expect(digest.byType.new_parcel).toBe(2);
    expect(digest.byType.price_change).toBe(1);
    expect(digest.text).toContain("3 change");
    expect(digest.text).toContain("new_parcel: 2");
  });

  it("handles an empty change set", () => {
    const digest = buildChangeDigest([]);
    expect(digest.total).toBe(0);
    expect(digest.text).toContain("No changes");
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `pnpm --filter @cw/pipeline test change-digest`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement**

```typescript
// apps/pipeline/src/shared/change-digest.ts
import type { ChangeType } from "@cw/types";

export interface ChangeRow {
  changeType: ChangeType;
  deltaSummary: string;
  catastro: string | null;
}

export interface ChangeDigest {
  total: number;
  byType: Partial<Record<ChangeType, number>>;
  text: string;
}

export function buildChangeDigest(rows: ChangeRow[]): ChangeDigest {
  const byType: Partial<Record<ChangeType, number>> = {};
  for (const r of rows) byType[r.changeType] = (byType[r.changeType] ?? 0) + 1;

  if (rows.length === 0) {
    return { total: 0, byType, text: "No changes detected in window." };
  }

  const typeLines = Object.entries(byType)
    .sort((a, b) => b[1] - a[1])
    .map(([t, n]) => `  ${t}: ${n}`)
    .join("\n");
  const samples = rows.slice(0, 20).map((r) => `  • ${r.deltaSummary}`).join("\n");

  return {
    total: rows.length,
    byType,
    text: `${rows.length} change(s) detected.\nBy type:\n${typeLines}\n\nSamples:\n${samples}`,
  };
}
```

- [ ] **Step 4: Run to verify it passes**

Run: `pnpm --filter @cw/pipeline test change-digest`
Expected: PASS (2 tests).

- [ ] **Step 5: Write the `notify.changes` task**

```typescript
// apps/pipeline/src/trigger/callable/notify-changes.ts
import { task, logger } from "@trigger.dev/sdk";
import { sql } from "drizzle-orm";
import { db } from "@cw/db";
import { buildChangeDigest, type ChangeRow } from "../../shared/change-digest";
import { ComputeBatchPayload, parsePayload } from "../../shared/payload-schemas";
import { standardRetry } from "../retry-policies";

async function rows<T>(query: Promise<unknown>): Promise<T[]> {
  return (await query) as unknown as T[];
}

export const notifyChanges = task({
  id: "notify.changes",
  retry: standardRetry,
  // Reuses ComputeBatchPayload shape only for the optional windowHours-free call;
  // payload is optional and currently unused beyond validation.
  run: async (rawPayload: unknown) => {
    parsePayload(ComputeBatchPayload, rawPayload ?? {}, "notify.changes");
    const recent = await rows<{ change_type: string; delta_summary: string; catastro: string | null }>(db.execute(sql`
      SELECT change_type, delta_summary, catastro
      FROM change_log
      WHERE detected_at >= (NOW() - INTERVAL '24 hours')
      ORDER BY detected_at DESC
      LIMIT 500
    `));
    const digest = buildChangeDigest(
      recent.map((r): ChangeRow => ({
        changeType: r.change_type as ChangeRow["changeType"],
        deltaSummary: r.delta_summary,
        catastro: r.catastro,
      }))
    );
    logger.log("Change digest (last 24h)", { total: digest.total, byType: digest.byType });
    // Email delivery deferred to Month 2 (base-spec §13). Digest is logged for now.
    return { total: digest.total, byType: digest.byType };
  },
});
```

- [ ] **Step 6: Export + typecheck + commit**

Add to `apps/pipeline/src/index.ts`:
```typescript
export { notifyChanges } from "./trigger/callable/notify-changes.js";
```

Run: `pnpm --filter @cw/pipeline exec tsc --noEmit`
Expected: PASS

```bash
git add apps/pipeline/src/shared/change-digest.ts apps/pipeline/src/shared/change-digest.test.ts apps/pipeline/src/trigger/callable/notify-changes.ts apps/pipeline/src/index.ts
git commit -m "feat(pipeline): change-digest builder + notify.changes task (TDD)"
```

---

## Task 74: Wire `notify.changes` into the scoring schedule

The daily-scoring run is the natural place to emit a change digest after scores recompute.

**Files:**
- Modify: `apps/pipeline/src/trigger/scheduled/daily-scoring.ts`

- [ ] **Step 1: Add the notify step**

```typescript
// in daily-scoring.ts, after scoreRollups.triggerAndWait():
import { notifyChanges } from "../callable/notify-changes.js";
// ...
    await scoreRollups.triggerAndWait();
    logger.log("Daily scoring: change digest");
    await notifyChanges.triggerAndWait({});
```

- [ ] **Step 2: Typecheck + commit**

Run: `pnpm --filter @cw/pipeline exec tsc --noEmit`
Expected: PASS

```bash
git add apps/pipeline/src/trigger/scheduled/daily-scoring.ts
git commit -m "feat(pipeline): emit change digest at end of daily scoring"
```

---

## Task 75: Queue / retry / idempotency audit

Verify every callable uses the correct queue + retry profile and every fan-out child sets an idempotency key. Fix any drift. This is a review-and-fix task, not new features.

**Files:** any task files needing a fix.

- [ ] **Step 1: Produce the audit table**

Run:
```bash
cd apps/pipeline && grep -rn "queue:\|retry:\|idempotencyKey" src/trigger | sort
```

- [ ] **Step 2: Check each callable against the intended profile**

| Task | Expected queue | Expected retry |
|---|---|---|
| scrape.mipr-municipio | arcgis | standard |
| scrape.census-dataset | census | standard |
| scrape.dtop-aadt | arcgis | standard |
| scrape.osm-municipio | osm-overpass | standard |
| scrape.places-municipio | google-places | standard |
| scrape.crim-parcel / crim-municipio | crim | slow |
| scrape.listings-source | firecrawl | slow |
| scrape.auctions-source | firecrawl | heavy |
| extract.pot-source / discover.pot-municipio | firecrawl | heavy / slow |
| score.* / match.* / health.* / notify.* | (default) | standard |

Fix any task whose `queue`/`retry` differs. (Most were set correctly in 1B–1D; this confirms it.)

- [ ] **Step 3: Confirm every `batchTriggerAndWait`/`triggerAndWait` child in scheduled tasks sets `idempotencyKey`**

Inspect `weekly-spine.ts`, `daily-p1.ts`, `daily-scoring.ts`, `monthly-data.ts`, `weekly-poi.ts`, `weekly-market.ts`, `daily-pot.ts`, `weekly-health.ts`. Add a key where missing using the `${task}-${scope}-${todayIso}` pattern.

- [ ] **Step 4: Typecheck + full test + commit**

Run: `pnpm --filter @cw/pipeline exec tsc --noEmit && pnpm -r test`
Expected: PASS (≈95 tests)

```bash
git add apps/pipeline/src/trigger/
git commit -m "chore(pipeline): audit + align queues, retry profiles, idempotency keys"
```

---

## Task 76: Free-tier budget guard (TDD)

A unit test that asserts the schedule count stays within the Trigger.dev free-tier ceiling, so future additions can't silently break the budget.

**Files:**
- Create: `apps/pipeline/src/trigger/schedule-budget.test.ts`

- [ ] **Step 1: Write the test**

```typescript
// apps/pipeline/src/trigger/schedule-budget.test.ts
import { describe, it, expect } from "vitest";
import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));

describe("Trigger.dev free-tier budget", () => {
  it("keeps scheduled tasks at or below 10", () => {
    const scheduledDir = join(here, "scheduled");
    const files = readdirSync(scheduledDir).filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"));
    // Each file defines exactly one schedules.task.
    expect(files.length).toBeLessThanOrEqual(10);
  });

  it("documents the current 8 schedules", () => {
    const scheduledDir = join(here, "scheduled");
    const files = readdirSync(scheduledDir).filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts")).sort();
    expect(files).toEqual([
      "daily-p1.ts",
      "daily-pot.ts",
      "daily-scoring.ts",
      "monthly-data.ts",
      "weekly-health.ts",
      "weekly-market.ts",
      "weekly-poi.ts",
      "weekly-spine.ts",
    ]);
  });
});
```

- [ ] **Step 2: Run to verify it passes**

Run: `pnpm --filter @cw/pipeline test schedule-budget`
Expected: PASS (2 tests) — confirms exactly 8 schedules.

- [ ] **Step 3: Commit**

```bash
git add apps/pipeline/src/trigger/schedule-budget.test.ts
git commit -m "test(pipeline): guard Trigger.dev free-tier schedule budget"
```

---

## Task 77: Extend runbook + README for 1C–1E

**Files:**
- Modify: `docs/runbook.md`
- Modify: `README.md`

- [ ] **Step 1: Add runbook sections**

Append to `docs/runbook.md` concrete operator procedures:
- "How to run scoring for one municipio" (`score.compute-batch` `{municipioCode}`)
- "How to refresh Census/traffic" (`cron.monthly-data` or the callables)
- "How to refresh competitors" (`cron.weekly-poi`)
- "How to read the health check" (`health.check-staleness` output + what spineAlert means)
- "Market sources are blocked" — point to STATUS §11; adapters return empty, this is expected
- "How to re-enable a market source" — set the env URL/key, the adapter does the rest

- [ ] **Step 2: Update README**

Reflect phases 1C/1D/1E complete and link the three new plan docs + the spec addendum.

- [ ] **Step 3: Commit**

```bash
git add docs/runbook.md README.md
git commit -m "docs: extend runbook + README for scoring, market, hardening"
```

---

## Task 78: Final smoke matrix, STATUS close, merge

**Files:**
- Modify: `STATUS.md`, `ACTIVE_TASK.md`

- [ ] **Step 1: Live smoke the new health/notify paths**

`cd apps/pipeline && pnpm trigger:dev`, then in the dashboard:
- Run `health.check-staleness` (no payload) → expect `{ staleCount, stale[], spineAlert:false }` reflecting real `scrape_runs`.
- Run `notify.changes` `{}` → expect `{ total, byType }` from the last 24h of `change_log`.
- Trigger `scrape.census-dataset` with `{}` (empty) → expect a **clear** error: `[scrape.census-dataset] invalid payload — municipioCode: ...` (validates Task 70).

- [ ] **Step 2: Deploy**

Run: `cd apps/pipeline && pnpm trigger:deploy`
Expected: 8 schedules live; all callables registered.

- [ ] **Step 3: Update STATUS.md**

- §8: add the Phase 1E task table (69–78) ✅.
- §10: add the health/notify/validation smoke results.
- §3: mark Phase 1E complete → **Phase 1 COMPLETE**; next is Phase 2 (dashboard).
- Footer + §12 (note the validation + health additions).

- [ ] **Step 4: Update ACTIVE_TASK.md**

Point to Phase 2 (dashboard) as the next milestone, and reiterate the two standing blockers (CRIM credentials, market-source access) with their unblock paths.

- [ ] **Step 5: Commit + merge**

```bash
git add STATUS.md ACTIVE_TASK.md
git commit -m "docs: Phase 1E complete — Phase 1 pipeline hardened and shipped"
```

Then use superpowers:finishing-a-development-branch to merge `phase-1e-hardening` → main.

---

## Self-Review Notes

- **Addendum §4 coverage:** Zod validation → Tasks 69–70; staleness/spine-privilege → 71–72; notify.changes → 73–74; queue/retry/idempotency audit → 75; free-tier budget → 76; runbook/README → 77; smoke/demo/close → 78. ✅
- **D25:** no Trigger v4 migration task — already done in 1B. ✅
- **No external-source dependency:** every 1E task is either pure-logic TDD or operates on existing DB tables (`scrape_runs`, `change_log`) — so Phase 1E completes regardless of the market-source blocker. ✅
- **Type consistency:** `RunRecord`, `StalenessReport`, `ChangeRow`, `ChangeDigest`, and the Zod schema names are defined once and reused by their tasks. The `rows<T>` helper mirrors the pattern established in 1C/1D. ✅
- **Placeholder scan:** every code step shows complete code; the audit task (75) gives exact grep + a concrete expectation table, not a vague "review". ✅
- **Schedule count:** ends at 8 (adds only `cron.weekly-health`), guarded by Task 76. ✅
