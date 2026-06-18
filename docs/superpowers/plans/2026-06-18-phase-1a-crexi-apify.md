# Listings Phase 1A — Crexi Commercial Listings via Apify Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Pull **commercial** real-estate listings for Puerto Rico from Crexi via an **Apify actor**, upsert them into the existing `listings` table, and match them to parcels — delivering the first real *commercial* listings on the dashboard's parcels.

**Architecture:** Cloud-only. Apify's API is public HTTPS, so this runs inside the existing **Trigger.dev** app (`@cw/pipeline`) — Apify performs the scraping with its own proxies/anti-block, so **no Mac-mini worker is needed for this lane**. Flow: `scrape.crexi-apify` task → Apify client wrapper runs the actor → map items → `ListingRow[]` → upsert `listings` (reusing the existing `onConflictDoUpdate` pattern) → existing matching populates `matched_catastro`. (Clasificados / Lane A is a separate plan, Phase 1B, because it requires the residential FireCrawl worker.)

**Tech Stack:** TypeScript 5.6 (ESM), Node ≥20, **vitest**, Drizzle (`@cw/db`), `@cw/types`, Trigger.dev SDK, `zod`, and the official **`apify-client`** package.

**Spec:** `docs/superpowers/specs/2026-06-18-listings-data-sourcing-design.md` (see the Update note: Apify Lane B).

**Branch / PR:** All work on `feat/listings-phase-1a-crexi-apify` via a **draft PR**. Nothing merges to `main` without green CI (`pnpm typecheck` + `pnpm test`) + user approval.

**Prerequisite (operator):** an **Apify API token** set as `APIFY_TOKEN` in `apps/pipeline/.env` (local) and the Trigger.dev **Production** environment. Never commit it.

> **Cost knob (read before Task 7):** `skootle/crexi-commercial-real-estate-scraper` charges **~$40 / 1,000 records on the Apify Free plan**, billed per record written. PR commercial-land inventory is small (tens–low hundreds). To stay near the $5/mo free credit, this plan refreshes Crexi **~monthly** with a `maxItems` cap, not weekly. The Task 3 spike confirms the real per-run record count + cost; the cadence/actor can be tuned then.

---

## File Structure

```
apps/pipeline/
  package.json                                  # + apify-client dep
  .env.example                                  # + APIFY_TOKEN
  src/adapters/
    apify-client.ts                             # NEW thin wrapper: runActorItems(actorId, input)
    apify-client.test.ts
    listings/
      crexi-apify-adapter.ts                    # NEW mapper + adapter (Apify item -> ListingRow)
      crexi-apify-adapter.test.ts
      __fixtures__/crexi-apify-sample.json      # NEW captured real actor output (Task 3)
  src/trigger/callable/
    scrape-crexi-apify.ts                        # NEW task: adapter -> upsert listings
  src/trigger/scheduled/
    weekly-market.ts                             # MODIFY: invoke scrape.crexi-apify (~monthly guard)
```

Run all commands from the repo root: `/Users/foleyfamily/Documents/Projects/Claude OS/Car Wash/car-wash-platform`.

---

### Task 1: Branch and draft PR

**Files:** none

- [ ] **Step 1: Branch from up-to-date main**

```bash
git checkout main
git pull origin main
git checkout -b feat/listings-phase-1a-crexi-apify
git commit --allow-empty -m "chore: start phase 1a (crexi via apify)"
git push -u origin feat/listings-phase-1a-crexi-apify
```

- [ ] **Step 2: Open the draft PR**

```bash
gh pr create --draft --base main \
  --title "Listings Phase 1A: Crexi commercial listings via Apify" \
  --body "Implements docs/superpowers/plans/2026-06-18-phase-1a-crexi-apify.md. Cloud-only Apify lane for Crexi commercial PR listings -> listings table -> match. Do NOT merge until CI green + approval + APIFY_TOKEN set."
```

> Note: the working tree may contain two unrelated WIP files (`apps/pipeline/src/trigger/callable/score-compute-batch.ts`, `packages/db/verify-seed.mjs`). Never stage them; only `git add` the explicit paths in each task below.

---

### Task 2: Apify client wrapper

**Files:**
- Modify: `apps/pipeline/package.json` (add `apify-client`)
- Create: `apps/pipeline/src/adapters/apify-client.ts`
- Create: `apps/pipeline/src/adapters/apify-client.test.ts`
- Modify: `apps/pipeline/.env.example` (add `APIFY_TOKEN`)

- [ ] **Step 1: Add the dependency**

Run: `pnpm --filter @cw/pipeline add apify-client`
Expected: `apify-client` appears in `apps/pipeline/package.json` dependencies; lockfile updates.

- [ ] **Step 2: Write the failing test**

```ts
// apps/pipeline/src/adapters/apify-client.test.ts
import { describe, it, expect, vi, beforeEach } from "vitest";

const callMock = vi.fn();
const listItemsMock = vi.fn();
vi.mock("apify-client", () => ({
  ApifyClient: vi.fn().mockImplementation(() => ({
    actor: () => ({ call: callMock }),
    dataset: () => ({ listItems: listItemsMock }),
  })),
}));

import { runActorItems } from "./apify-client";

describe("runActorItems", () => {
  beforeEach(() => {
    callMock.mockReset();
    listItemsMock.mockReset();
    process.env.APIFY_TOKEN = "test-token";
  });

  it("runs the actor and returns dataset items", async () => {
    callMock.mockResolvedValue({ defaultDatasetId: "ds1" });
    listItemsMock.mockResolvedValue({ items: [{ listingId: "a" }, { listingId: "b" }] });
    const items = await runActorItems("skootle/crexi", { maxItems: 2 });
    expect(items).toHaveLength(2);
    expect(callMock).toHaveBeenCalledWith({ maxItems: 2 });
  });

  it("throws when APIFY_TOKEN is missing", async () => {
    delete process.env.APIFY_TOKEN;
    await expect(runActorItems("x", {})).rejects.toThrow("APIFY_TOKEN");
  });
});
```

- [ ] **Step 3: Run test to verify it fails**

Run: `pnpm --filter @cw/pipeline test apify-client`
Expected: FAIL — cannot resolve `./apify-client`.

- [ ] **Step 4: Write `apify-client.ts`**

```ts
// apps/pipeline/src/adapters/apify-client.ts
import { ApifyClient } from "apify-client";

/**
 * Runs an Apify actor to completion and returns its default dataset items.
 * Apify performs the scraping (with its own proxies/anti-block), so this is
 * safe to call from Trigger.dev cloud — no residential IP needed.
 */
export async function runActorItems(
  actorId: string,
  input: Record<string, unknown>
): Promise<unknown[]> {
  const token = process.env.APIFY_TOKEN;
  if (!token) throw new Error("APIFY_TOKEN is not configured");

  const client = new ApifyClient({ token });
  const run = await client.actor(actorId).call(input);
  const datasetId = (run as { defaultDatasetId?: string }).defaultDatasetId;
  if (!datasetId) throw new Error("Apify run returned no defaultDatasetId");

  const { items } = await client.dataset(datasetId).listItems();
  return items;
}
```

- [ ] **Step 5: Run test to verify it passes**

Run: `pnpm --filter @cw/pipeline test apify-client`
Expected: PASS (2 tests).

- [ ] **Step 6: Add `APIFY_TOKEN` to `.env.example`**

Add this line to `apps/pipeline/.env.example`:

```
APIFY_TOKEN=
```

- [ ] **Step 7: Commit**

```bash
git add apps/pipeline/package.json apps/pipeline/src/adapters/apify-client.ts apps/pipeline/src/adapters/apify-client.test.ts apps/pipeline/.env.example pnpm-lock.yaml
git commit -m "feat(pipeline): apify-client wrapper (runActorItems)"
git push
```

---

### Task 3: Spike — capture a real Crexi/Apify output sample (operator-assisted)

**Files:**
- Create: `apps/pipeline/src/adapters/listings/__fixtures__/crexi-apify-sample.json`

> Requires `APIFY_TOKEN`. This runs the live actor once (small `maxItems`) to capture the *real* output shape + confirm cost. It is a one-off, not a test.

- [ ] **Step 1: Set the token locally**

Add your token to `apps/pipeline/.env` (not committed): `APIFY_TOKEN=apify_api_xxx`

- [ ] **Step 2: Run the actor once for PR commercial land**

Run a small capture (10 items) via the Apify console or CLI against `skootle/crexi-commercial-real-estate-scraper` with input approximating:

```json
{ "searchKeywords": ["puerto rico land"], "maxItems": 10, "maxSearchPages": 2 }
```

Save the returned dataset JSON array to `apps/pipeline/src/adapters/listings/__fixtures__/crexi-apify-sample.json`.

- [ ] **Step 3: Confirm field names + cost**

Verify the captured items contain (or note deviations from): `listingId`, `url`, `title`, `address`, `askingPriceUsd`, `lotSizeAcres`, `buildingSqft`, `propertyType`, `listingStatus`, `brokerName`, `brokerPhone`. Record the run's record count + cost from the Apify console in the PR description. If field names differ, adjust the mapper in Task 4 accordingly.

- [ ] **Step 4: Commit the fixture**

```bash
git add apps/pipeline/src/adapters/listings/__fixtures__/crexi-apify-sample.json
git commit -m "chore(pipeline): captured Crexi/Apify output fixture"
git push
```

---

### Task 4: Crexi → ListingRow mapper (TDD)

**Files:**
- Create: `apps/pipeline/src/adapters/listings/crexi-apify-adapter.ts`
- Create: `apps/pipeline/src/adapters/listings/crexi-apify-adapter.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
// apps/pipeline/src/adapters/listings/crexi-apify-adapter.test.ts
import { describe, it, expect } from "vitest";
import { crexiApifyToListingRow } from "./crexi-apify-adapter";

describe("crexiApifyToListingRow", () => {
  it("maps a land listing (acres -> m2, price)", () => {
    const row = crexiApifyToListingRow({
      listingId: "12345",
      url: "https://www.crexi.com/properties/12345",
      title: "Commercial Lot, Bayamón",
      address: "Carr 2, Bayamón, PR 00961",
      askingPriceUsd: 450000,
      lotSizeAcres: 1.5,
      propertyType: "Land",
      listingStatus: "Active",
      brokerName: "Jane Broker",
      brokerPhone: "787-555-0100",
    });
    expect(row.source).toBe("crexi");
    expect(row.sourceId).toBe("12345");
    expect(row.sourceUrl).toBe("https://www.crexi.com/properties/12345");
    expect(row.askingPrice).toBe(450000);
    expect(Math.round(row.areaM2Listed!)).toBe(6070); // 1.5 * 4046.8564
    expect(row.brokerName).toBe("Jane Broker");
    expect(row.listingStatus).toBe("active");
  });

  it("falls back to buildingSqft when no lot acreage, and tolerates missing fields", () => {
    const row = crexiApifyToListingRow({
      listingId: "67890",
      url: "https://www.crexi.com/properties/67890",
      buildingSqft: 2000,
    });
    expect(Math.round(row.areaM2Listed!)).toBe(186); // 2000 * 0.092903
    expect(row.askingPrice).toBeNull();
    expect(row.brokerName).toBeNull();
    expect(row.listingStatus).toBe("active");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @cw/pipeline test crexi-apify-adapter`
Expected: FAIL — cannot resolve `./crexi-apify-adapter`.

- [ ] **Step 3: Write `crexi-apify-adapter.ts` (mapper)**

```ts
// apps/pipeline/src/adapters/listings/crexi-apify-adapter.ts
import type { ListingRow } from "./listing-types";
import type { ListingStatus } from "@cw/types";

const ACRE_TO_M2 = 4046.8564;
const SQFT_TO_M2 = 0.092903;

/** Crexi item shape we rely on (subset of the actor's 50+ fields). */
export interface CrexiApifyItem {
  listingId?: string | number;
  url?: string;
  title?: string;
  address?: string;
  askingPriceUsd?: number | null;
  lotSizeAcres?: number | null;
  buildingSqft?: number | null;
  propertyType?: string | null;
  listingStatus?: string | null;
  brokerName?: string | null;
  brokerPhone?: string | null;
}

function toAreaM2(item: CrexiApifyItem): number | null {
  if (typeof item.lotSizeAcres === "number" && item.lotSizeAcres > 0) {
    return item.lotSizeAcres * ACRE_TO_M2;
  }
  if (typeof item.buildingSqft === "number" && item.buildingSqft > 0) {
    return item.buildingSqft * SQFT_TO_M2;
  }
  return null;
}

function toListingStatus(raw: string | null | undefined): ListingStatus {
  // Crexi statuses (Active / Under Contract / Sold / …) -> our enum. Bias to "active".
  const s = (raw ?? "").toLowerCase();
  if (s.includes("sold") || s.includes("closed")) return "sold";
  if (s.includes("contract") || s.includes("pending")) return "pending";
  return "active";
}

export function crexiApifyToListingRow(item: CrexiApifyItem): ListingRow {
  const areaM2 = toAreaM2(item);
  const price = typeof item.askingPriceUsd === "number" ? item.askingPriceUsd : null;
  return {
    source: "crexi",
    sourceId: String(item.listingId ?? item.url ?? ""),
    sourceUrl: item.url ?? "",
    askingPrice: price,
    listingTitle: item.title?.trim() ?? null,
    listingAddress: item.address?.trim() ?? null,
    areaM2Listed: areaM2,
    brokerName: item.brokerName?.trim() ?? null,
    brokerPhone: item.brokerPhone?.trim() ?? null,
    listingStatus: toListingStatus(item.listingStatus),
    raw: item,
  };
}
```

> If Task 3's fixture shows different field names, adjust `CrexiApifyItem` + the mapper to match, and align `ListingStatus` values with `@cw/types` (open `packages/types` to confirm the union).

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter @cw/pipeline test crexi-apify-adapter`
Expected: PASS (2 tests).

- [ ] **Step 5: Add a fixture-backed test**

Append to `crexi-apify-adapter.test.ts`:

```ts
import sample from "./__fixtures__/crexi-apify-sample.json";

it("maps every item in the captured fixture without throwing", () => {
  for (const item of sample as unknown[]) {
    const row = crexiApifyToListingRow(item as never);
    expect(row.source).toBe("crexi");
    expect(typeof row.sourceId).toBe("string");
    expect(row.sourceId.length).toBeGreaterThan(0);
  }
});
```

Ensure `apps/pipeline/tsconfig.json` allows JSON imports (`resolveJSON`/`esModuleInterop` are inherited from base; if the import errors, add `"resolveJsonModule": true` to the base or app tsconfig in this step).

- [ ] **Step 6: Run + commit**

Run: `pnpm --filter @cw/pipeline test crexi-apify-adapter`
Expected: PASS.

```bash
git add apps/pipeline/src/adapters/listings/crexi-apify-adapter.ts apps/pipeline/src/adapters/listings/crexi-apify-adapter.test.ts
git commit -m "feat(pipeline): Crexi/Apify -> ListingRow mapper"
git push
```

---

### Task 5: CrexiApifyAdapter (fetch + map)

**Files:**
- Modify: `apps/pipeline/src/adapters/listings/crexi-apify-adapter.ts` (add adapter class)
- Modify: `apps/pipeline/src/adapters/listings/crexi-apify-adapter.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
// add to crexi-apify-adapter.test.ts
import { vi } from "vitest";
import { CrexiApifyAdapter, CREXI_ACTOR_ID, CREXI_PR_INPUT } from "./crexi-apify-adapter";

it("CrexiApifyAdapter.fetchListings maps actor output", async () => {
  const runActorItems = vi.fn().mockResolvedValue([
    { listingId: "1", url: "https://crexi.com/p/1", askingPriceUsd: 100000, lotSizeAcres: 1 },
  ]);
  const adapter = new CrexiApifyAdapter(runActorItems);
  const rows = await adapter.fetchListings();
  expect(runActorItems).toHaveBeenCalledWith(CREXI_ACTOR_ID, CREXI_PR_INPUT);
  expect(rows).toHaveLength(1);
  expect(rows[0].source).toBe("crexi");
});
```

- [ ] **Step 2: Run to verify fail**

Run: `pnpm --filter @cw/pipeline test crexi-apify-adapter`
Expected: FAIL — `CrexiApifyAdapter`/`CREXI_ACTOR_ID` not exported.

- [ ] **Step 3: Add the adapter to `crexi-apify-adapter.ts`**

```ts
// append to crexi-apify-adapter.ts
import type { ListingRow as _Row } from "./listing-types"; // (already imported above; keep single import in real file)

export const CREXI_ACTOR_ID = "skootle/crexi-commercial-real-estate-scraper";

// PR commercial-land search. maxItems caps cost (see plan cost knob).
export const CREXI_PR_INPUT: Record<string, unknown> = {
  searchKeywords: ["puerto rico land", "puerto rico commercial"],
  maxItems: 200,
  maxSearchPages: 5,
};

type RunActorItems = (actorId: string, input: Record<string, unknown>) => Promise<unknown[]>;

export class CrexiApifyAdapter {
  constructor(private readonly runActorItems: RunActorItems) {}

  async fetchListings(): Promise<ListingRow[]> {
    const items = await this.runActorItems(CREXI_ACTOR_ID, CREXI_PR_INPUT);
    return items.map((it) => crexiApifyToListingRow(it as CrexiApifyItem));
  }
}
```

> Keep a single `import type { ListingRow }` at the top of the file; the snippet above shows intent — do not duplicate imports.

- [ ] **Step 4: Run + commit**

Run: `pnpm --filter @cw/pipeline test crexi-apify-adapter`
Expected: PASS (all tests).

```bash
git add apps/pipeline/src/adapters/listings/crexi-apify-adapter.ts apps/pipeline/src/adapters/listings/crexi-apify-adapter.test.ts
git commit -m "feat(pipeline): CrexiApifyAdapter fetch+map"
git push
```

---

### Task 6: `scrape.crexi-apify` Trigger.dev task

**Files:**
- Create: `apps/pipeline/src/trigger/callable/scrape-crexi-apify.ts`

- [ ] **Step 1: Write the task (mirrors scrape-listings-source upsert pattern)**

```ts
// apps/pipeline/src/trigger/callable/scrape-crexi-apify.ts
import { task, logger } from "@trigger.dev/sdk";
import { db } from "@cw/db";
import { listings } from "@cw/db/schema";
import { runActorItems } from "../../adapters/apify-client";
import { CrexiApifyAdapter } from "../../adapters/listings/crexi-apify-adapter";
import { slowRetry } from "../retry-policies";

export const scrapeCrexiApify = task({
  id: "scrape.crexi-apify",
  retry: slowRetry,
  run: async () => {
    const adapter = new CrexiApifyAdapter(runActorItems);
    const rows = await adapter.fetchListings();
    logger.log(`crexi-apify: ${rows.length} listings`);

    const now = new Date();
    let upserted = 0;
    for (const r of rows) {
      if (!r.sourceId || !r.sourceUrl) continue; // skip unusable items
      await db
        .insert(listings)
        .values({
          source: r.source,
          sourceId: r.sourceId,
          sourceUrl: r.sourceUrl,
          askingPrice: r.askingPrice?.toString(),
          listingTitle: r.listingTitle,
          listingAddress: r.listingAddress,
          areaM2Listed: r.areaM2Listed?.toString(),
          brokerName: r.brokerName,
          brokerPhone: r.brokerPhone,
          listingStatus: r.listingStatus,
          raw: r.raw,
          lastSeenAt: now,
        })
        .onConflictDoUpdate({
          target: [listings.source, listings.sourceId],
          set: {
            sourceUrl: r.sourceUrl,
            askingPrice: r.askingPrice?.toString(),
            listingTitle: r.listingTitle,
            listingAddress: r.listingAddress,
            areaM2Listed: r.areaM2Listed?.toString(),
            brokerName: r.brokerName,
            listingStatus: r.listingStatus,
            raw: r.raw,
            lastSeenAt: now,
          },
        });
      upserted++;
    }
    return { source: "crexi", upserted };
  },
});
```

- [ ] **Step 2: Typecheck**

Run: `pnpm --filter @cw/pipeline typecheck`
Expected: PASS. (If the task must be registered in an index/barrel like the other callable tasks, add it there — check how `scrape-listings-source` is exported/registered and mirror it.)

- [ ] **Step 3: Commit**

```bash
git add apps/pipeline/src/trigger/callable/scrape-crexi-apify.ts
git commit -m "feat(pipeline): scrape.crexi-apify task (Apify -> listings upsert)"
git push
```

---

### Task 7: Wire into the weekly-market schedule (~monthly cadence for cost)

**Files:**
- Modify: `apps/pipeline/src/trigger/scheduled/weekly-market.ts`

- [ ] **Step 1: Read the current schedule**

Run: `cat apps/pipeline/src/trigger/scheduled/weekly-market.ts` (understand how it triggers callable tasks; mirror that mechanism).

- [ ] **Step 2: Invoke `scrape.crexi-apify` ~monthly**

Inside the schedule's run, add a guard so Crexi runs only on the first invocation of each month (controls Apify cost — see the cost knob):

```ts
// within weekly-market.ts run(), using the same trigger mechanism the file already uses:
const dayOfMonth = new Date().getUTCDate();
if (dayOfMonth <= 7) {
  // ~once per month (first weekly run of the month)
  await scrapeCrexiApify.trigger({}); // use the same .trigger/.batchTrigger call style as existing invocations
}
```

Import `scrapeCrexiApify` from `../callable/scrape-crexi-apify`. Match the exact trigger call style already used in this file (e.g., `tasks.trigger`, `.trigger()`, or `batchTrigger`).

- [ ] **Step 3: Typecheck + commit**

Run: `pnpm --filter @cw/pipeline typecheck`
Expected: PASS.

```bash
git add apps/pipeline/src/trigger/scheduled/weekly-market.ts
git commit -m "feat(pipeline): invoke scrape.crexi-apify ~monthly from weekly-market"
git push
```

---

### Task 8: Verify end-to-end (operator-assisted)

**Files:** none

> Requires `APIFY_TOKEN` in the Trigger.dev Production env (and locally for a dev run).

- [ ] **Step 1: Run the task**

Trigger `scrape.crexi-apify` once (via `pnpm --filter @cw/pipeline trigger:dev` and the Trigger.dev dashboard, or a one-off prod run). Confirm it returns `{ source: "crexi", upserted: N }` with N > 0.

- [ ] **Step 2: Confirm rows landed**

Query Supabase: `select count(*), min(asking_price), max(asking_price) from listings where source='crexi';` — expect commercial PR listings with prices.

- [ ] **Step 3: Confirm matching**

Run the existing `match.listing-to-parcel` flow (however it is currently invoked — confirm whether `cron.weekly-market` already triggers it; if not, trigger it). Then: `select count(*) from listings where source='crexi' and matched_catastro is not null;` — expect some matches. Record the match rate in the PR.

---

### Task 9: Finalize the PR

**Files:** none

- [ ] **Step 1: Full green check**

Run: `pnpm typecheck` → PASS (all packages).
Run: `pnpm test` → PASS (all packages).

- [ ] **Step 2: Confirm CI + summarize**

Run: `gh pr checks` → `CI / check` passing. Mark ready: `gh pr ready`. Post a comment summarizing the Task 3 cost finding + the Task 8 match rate.

- [ ] **Step 3: STOP — await user review + merge approval.** Do not merge.

---

## Self-Review

**Spec coverage (Apify Lane B / Crexi):**
- "Lane B — Apify for Crexi" → Tasks 2 (client), 4–5 (adapter), 6 (task).
- "commercial inventory" → Crexi actor returns CRE fields (price, propertyType, broker); land area mapped via acres.
- "write raw rows → Supabase → existing match" → Task 6 upsert (reuses `onConflictDoUpdate`), Task 8 matching.
- "small Apify cost" → cost knob + `maxItems` cap (Task 5 input) + ~monthly cadence (Task 7) + spike cost capture (Task 3).
- "no Mac-mini needed for this lane" → cloud-only Trigger.dev task.

**Placeholder scan:** Mapper + wrapper + task code is complete. The two forward-references are explicit and controlled: Task 4 field names are from the actor's documented schema and validated against the Task 3 fixture; Task 7 trigger-call style is matched to the existing file (read in Step 1). No "TBD".

**Type consistency:** `ListingRow` (from `listing-types.ts`) is produced by the mapper and consumed by the task's upsert (field names match `scrape-listings-source.ts`). `runActorItems` signature in Task 2 matches the `RunActorItems` type injected into `CrexiApifyAdapter` in Task 5. `CREXI_ACTOR_ID`/`CREXI_PR_INPUT` defined in Task 5 are asserted in its test.

---

## Phase 1B (next plan) — Clasificados via the residential worker

Separate plan + PR, because it needs the Mac-mini FireCrawl worker (Lane A), not the cloud:
- Stand up the `@cw/scraper` runtime (scheduler, `scrape_runs`, Supabase sink) — building on Phase 0's package.
- **Spike:** find Clasificados's real *results* URL + selectors (the recon hit the search form).
- Clasificados adapter (FireCrawl + `card-extractor` with real selectors) → upsert `listings` → match.
