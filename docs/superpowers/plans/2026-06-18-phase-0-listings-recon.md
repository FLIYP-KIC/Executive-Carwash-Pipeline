# Listings Phase 0 — Source Reconnaissance Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Stand up the `@cw/scraper` workspace package and a reconnaissance harness that classifies each listing source (server-HTML / client-SPA / blocked-or-login) from the Mac mini's residential IP, producing a committed **method card + HTML fixtures** per source — the verified inputs every later phase depends on.

**Architecture:** A new `apps/scraper` pnpm workspace package (mirrors `@cw/pipeline`). Pure, unit-tested logic (`classifyRenderType`, `renderMethodCard`, source registry) + an I/O runner script (`run-recon.ts`) that does a raw `fetch` and a FireCrawl-rendered fetch, compares them, and writes artifacts. The runner is **run manually on the Mac mini** (residential IP + FireCrawl on `localhost:3002`); it is **never run in CI** (datacenter IPs are blocked and live sites are flaky). CI runs only the pure unit tests + typecheck.

**Tech Stack:** TypeScript 5.6 (ESM), Node ≥20, pnpm workspace, **vitest**, `node-html-parser`, `zod`, `tsx` (to run the script), self-hosted FireCrawl HTTP API.

**Spec:** `docs/superpowers/specs/2026-06-18-listings-data-sourcing-design.md` (Phase 0 section).

**Branch / PR:** All work lands on `feat/listings-phase-0-recon` via a **draft PR**. Nothing merges to `main` until CI (`pnpm typecheck` + `pnpm test`) is green **and** the user approves.

---

## File Structure

```
apps/scraper/                         # NEW workspace package @cw/scraper
  package.json                        # name, scripts (typecheck/test/recon), deps
  tsconfig.json                       # extends ../../tsconfig.base.json
  vitest.config.ts                    # mirrors apps/pipeline
  src/recon/
    sources.ts                        # source registry + zod schema (probe selectors, waves)
    sources.test.ts
    classify.ts                       # pure classifyRenderType()
    classify.test.ts
    method-card.ts                    # pure renderMethodCard() -> markdown
    method-card.test.ts
    run-recon.ts                      # I/O runner (fetch + FireCrawl + classify + write); NOT a test
  recon/                              # OUTPUT: committed method cards (one .md per source)
  fixtures/                           # OUTPUT: committed raw.html + rendered.html per source
```

Each task is one bite-sized action. Run every command from the repo root: `/Users/foleyfamily/Documents/Projects/Claude OS/Car Wash/car-wash-platform`.

---

### Task 1: Create branch and open draft PR

**Files:** none (git/GitHub setup)

- [ ] **Step 1: Branch from up-to-date main**

```bash
git checkout main
git pull origin main
git checkout -b feat/listings-phase-0-recon
```

- [ ] **Step 2: Empty starter commit so the PR can open**

```bash
git commit --allow-empty -m "chore: start listings phase 0 (source recon)"
git push -u origin feat/listings-phase-0-recon
```

- [ ] **Step 3: Open the draft PR**

```bash
gh pr create --draft --base main \
  --title "Listings Phase 0: source reconnaissance (@cw/scraper)" \
  --body "Implements docs/superpowers/plans/2026-06-18-phase-0-listings-recon.md. Stands up @cw/scraper + recon harness; commits method cards + fixtures per source. Do NOT merge until CI green + approval."
```

Expected: `gh` prints the new PR URL. Leave it **draft** until Task 8.

---

### Task 2: Scaffold the `@cw/scraper` package

**Files:**
- Create: `apps/scraper/package.json`
- Create: `apps/scraper/tsconfig.json`
- Create: `apps/scraper/vitest.config.ts`

- [ ] **Step 1: Write `apps/scraper/package.json`**

```json
{
  "name": "@cw/scraper",
  "version": "0.0.1",
  "private": true,
  "type": "module",
  "scripts": {
    "typecheck": "tsc --noEmit",
    "test": "vitest run --passWithNoTests",
    "test:watch": "vitest",
    "recon": "tsx src/recon/run-recon.ts"
  },
  "dependencies": {
    "node-html-parser": "6.1.13",
    "zod": "3.25.76"
  },
  "devDependencies": {
    "@types/node": "20.16.10",
    "dotenv": "16.4.5",
    "tsx": "^4.19.0",
    "typescript": "5.6.3",
    "vitest": "2.1.2"
  }
}
```

> `--passWithNoTests` keeps the package green on this scaffold commit (real tests arrive in Task 3). It can be removed later; `@cw/pipeline` uses plain `vitest run`.

- [ ] **Step 2: Write `apps/scraper/tsconfig.json`**

```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": {
    "outDir": "./dist",
    "noEmit": true
  },
  "include": ["src/**/*"]
}
```

- [ ] **Step 3: Write `apps/scraper/vitest.config.ts`**

```ts
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globals: true,
    environment: "node",
    include: ["src/**/*.test.ts"],
  },
});
```

- [ ] **Step 4: Install (links the new workspace package)**

Run: `pnpm install`
Expected: pnpm adds `@cw/scraper`; `tsx`, `vitest`, etc. resolve. Lockfile updates.

- [ ] **Step 5: Verify the package is wired into the recursive scripts**

Run: `pnpm typecheck`
Expected: PASS — output includes a line for `@cw/scraper` (no source files yet = trivially passes).
Run: `pnpm test`
Expected: PASS — `@cw/scraper` reports no tests but passes (`--passWithNoTests`).

- [ ] **Step 6: Commit**

```bash
git add apps/scraper/package.json apps/scraper/tsconfig.json apps/scraper/vitest.config.ts pnpm-lock.yaml
git commit -m "feat(scraper): scaffold @cw/scraper workspace package"
git push
```

---

### Task 3: Source registry (`sources.ts`)

**Files:**
- Create: `apps/scraper/src/recon/sources.ts`
- Test: `apps/scraper/src/recon/sources.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
// apps/scraper/src/recon/sources.test.ts
import { describe, it, expect } from "vitest";
import { RECON_SOURCES, validateSources, ReconSourceSchema } from "./sources";

describe("recon source registry", () => {
  it("validates every entry against the schema", () => {
    expect(() => validateSources()).not.toThrow();
  });

  it("includes the five named sources with valid waves", () => {
    const keys = RECON_SOURCES.map((s) => s.key);
    for (const k of ["clasificados", "crexi", "red_atlas", "zillow", "fb_marketplace"]) {
      expect(keys).toContain(k);
    }
    for (const s of RECON_SOURCES) {
      expect(s.wave).toBeGreaterThanOrEqual(1);
      expect(s.wave).toBeLessThanOrEqual(4);
      expect(s.cardSelectors.length).toBeGreaterThan(0);
    }
  });

  it("rejects an entry with an empty selector list", () => {
    expect(() =>
      ReconSourceSchema.parse({ key: "x", label: "X", searchUrl: "https://x.com", cardSelectors: [], wave: 1 })
    ).toThrow();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @cw/scraper test`
Expected: FAIL — cannot resolve `./sources`.

- [ ] **Step 3: Write `sources.ts`**

```ts
// apps/scraper/src/recon/sources.ts
import { z } from "zod";

export const ReconSourceSchema = z.object({
  key: z.string().min(1), // MUST match the `listings.source` value used by later adapters
  label: z.string().min(1),
  searchUrl: z.string().url(),
  // Best-guess selectors to PROBE during recon — NOT final. Recon confirms/replaces them.
  cardSelectors: z.array(z.string().min(1)).min(1),
  wave: z.number().int().min(1).max(4),
});

export type ReconSource = z.infer<typeof ReconSourceSchema>;

// URLs are starting points; the recon run confirms/corrects them.
// Broker-site entries (wave 1) are appended in Task 7 once recon picks the highest-volume PR brokerages.
export const RECON_SOURCES: ReconSource[] = [
  {
    key: "clasificados",
    label: "Clasificados Online",
    searchUrl: "https://www.clasificadosonline.com/UDRealEstateNNSearch.asp",
    cardSelectors: ["table[id*='Result'] tr", "tr:has(a[href*='UDProperty'])", ".listing"],
    wave: 1,
  },
  {
    key: "crexi",
    label: "Crexi",
    searchUrl: "https://www.crexi.com/properties?locations[]=Puerto%20Rico&types[]=Land",
    cardSelectors: ["[data-testid='property-tile']", ".property-tile", "a[href*='/properties/']"],
    wave: 2,
  },
  {
    key: "red_atlas",
    label: "Red Atlas",
    searchUrl: "https://www.redatlaspr.com/en/comercial?operation=sale",
    cardSelectors: [".property-card", "[data-property-id]", "a[href*='/propiedad']"],
    wave: 2,
  },
  {
    key: "zillow",
    label: "Zillow PR",
    searchUrl: "https://www.zillow.com/pr/land/",
    cardSelectors: ["article[data-test='property-card']", "[id^='zpid_']", ".list-card"],
    wave: 3,
  },
  {
    key: "fb_marketplace",
    label: "Facebook Marketplace",
    searchUrl: "https://www.facebook.com/marketplace/category/propertyforsale",
    cardSelectors: ["a[href*='/marketplace/item/']", "[data-testid='marketplace_feed_item']"],
    wave: 4,
  },
];

export function validateSources(): ReconSource[] {
  return RECON_SOURCES.map((s) => ReconSourceSchema.parse(s));
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter @cw/scraper test`
Expected: PASS (3 tests).

- [ ] **Step 5: Commit**

```bash
git add apps/scraper/src/recon/sources.ts apps/scraper/src/recon/sources.test.ts
git commit -m "feat(scraper): recon source registry with zod validation"
git push
```

---

### Task 4: Render-type classifier (`classify.ts`)

**Files:**
- Create: `apps/scraper/src/recon/classify.ts`
- Test: `apps/scraper/src/recon/classify.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
// apps/scraper/src/recon/classify.test.ts
import { describe, it, expect } from "vitest";
import { classifyRenderType } from "./classify";

const SELECTORS = [".card", "[data-id]"];

describe("classifyRenderType", () => {
  it("returns server_html when cards are present in raw HTML", () => {
    const raw = `<div class="card">a</div><div class="card">b</div>`;
    const r = classifyRenderType({ rawHtml: raw, renderedHtml: raw, cardSelectors: SELECTORS });
    expect(r.renderType).toBe("server_html");
    expect(r.rawCardCount).toBe(2);
    expect(r.matchedSelector).toBe(".card");
  });

  it("returns client_spa when cards appear only after render", () => {
    const r = classifyRenderType({
      rawHtml: `<div id="root"></div>`,
      renderedHtml: `<div class="card">a</div>`,
      cardSelectors: SELECTORS,
    });
    expect(r.renderType).toBe("client_spa");
    expect(r.rawCardCount).toBe(0);
    expect(r.renderedCardCount).toBe(1);
  });

  it("returns blocked_or_login when no cards appear anywhere", () => {
    const r = classifyRenderType({ rawHtml: `<h1>Just a moment</h1>`, renderedHtml: ``, cardSelectors: SELECTORS });
    expect(r.renderType).toBe("blocked_or_login");
    expect(r.matchedSelector).toBeNull();
  });

  it("picks the selector with the most matches", () => {
    const raw = `<div class="card">a</div><span data-id="1"></span><span data-id="2"></span><span data-id="3"></span>`;
    const r = classifyRenderType({ rawHtml: raw, renderedHtml: raw, cardSelectors: SELECTORS });
    expect(r.matchedSelector).toBe("[data-id]");
    expect(r.rawCardCount).toBe(3);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @cw/scraper test`
Expected: FAIL — cannot resolve `./classify`.

- [ ] **Step 3: Write `classify.ts`**

```ts
// apps/scraper/src/recon/classify.ts
import { parse } from "node-html-parser";

export type RenderType = "server_html" | "client_spa" | "blocked_or_login";

export interface ClassifyInput {
  rawHtml: string; // body from a plain fetch (no JS)
  renderedHtml: string; // body after FireCrawl renders JS
  cardSelectors: string[]; // candidate listing-card selectors to probe
}

export interface ClassifyResult {
  renderType: RenderType;
  rawCardCount: number;
  renderedCardCount: number;
  matchedSelector: string | null;
}

function bestSelector(html: string, selectors: string[]): { count: number; selector: string | null } {
  if (!html) return { count: 0, selector: null };
  const root = parse(html);
  let best: { count: number; selector: string | null } = { count: 0, selector: null };
  for (const sel of selectors) {
    let n = 0;
    try {
      n = root.querySelectorAll(sel).length;
    } catch {
      n = 0; // node-html-parser doesn't support every CSS feature; skip unsupported selectors
    }
    if (n > best.count) best = { count: n, selector: sel };
  }
  return best;
}

export function classifyRenderType(input: ClassifyInput): ClassifyResult {
  const raw = bestSelector(input.rawHtml, input.cardSelectors);
  const rendered = bestSelector(input.renderedHtml, input.cardSelectors);

  let renderType: RenderType;
  if (raw.count > 0) renderType = "server_html";
  else if (rendered.count > 0) renderType = "client_spa";
  else renderType = "blocked_or_login";

  return {
    renderType,
    rawCardCount: raw.count,
    renderedCardCount: rendered.count,
    matchedSelector: raw.selector ?? rendered.selector,
  };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter @cw/scraper test`
Expected: PASS (4 tests in classify + 3 in sources).

- [ ] **Step 5: Commit**

```bash
git add apps/scraper/src/recon/classify.ts apps/scraper/src/recon/classify.test.ts
git commit -m "feat(scraper): render-type classifier (server/spa/blocked)"
git push
```

---

### Task 5: Method-card generator (`method-card.ts`)

**Files:**
- Create: `apps/scraper/src/recon/method-card.ts`
- Test: `apps/scraper/src/recon/method-card.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
// apps/scraper/src/recon/method-card.test.ts
import { describe, it, expect } from "vitest";
import { renderMethodCard } from "./method-card";

describe("renderMethodCard", () => {
  it("renders a markdown card with the recommended strategy for the render type", () => {
    const md = renderMethodCard({
      source: "Crexi",
      searchUrl: "https://www.crexi.com/properties",
      observedAt: "2026-06-18T12:00:00.000Z",
      classify: { renderType: "client_spa", rawCardCount: 0, renderedCardCount: 24, matchedSelector: ".property-tile" },
    });
    expect(md).toContain("# Recon — Crexi");
    expect(md).toContain("client_spa");
    expect(md).toContain("S2"); // SPA -> XHR intercept strategy
    expect(md).toContain(".property-tile");
    expect(md).toContain("2026-06-18T12:00:00.000Z");
  });

  it("maps server_html to S1 and blocked to S3", () => {
    const s1 = renderMethodCard({
      source: "Clasificados",
      searchUrl: "https://x",
      observedAt: "t",
      classify: { renderType: "server_html", rawCardCount: 40, renderedCardCount: 40, matchedSelector: "tr" },
    });
    expect(s1).toContain("S1");
    const s3 = renderMethodCard({
      source: "FB",
      searchUrl: "https://x",
      observedAt: "t",
      classify: { renderType: "blocked_or_login", rawCardCount: 0, renderedCardCount: 0, matchedSelector: null },
    });
    expect(s3).toContain("S3");
    expect(s3).toContain("(none found)");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @cw/scraper test`
Expected: FAIL — cannot resolve `./method-card`.

- [ ] **Step 3: Write `method-card.ts`**

```ts
// apps/scraper/src/recon/method-card.ts
import type { ClassifyResult, RenderType } from "./classify";

export interface MethodCardInput {
  source: string;
  searchUrl: string;
  observedAt: string; // ISO timestamp
  classify: ClassifyResult;
}

const STRATEGY: Record<RenderType, string> = {
  server_html: "S1 — server-HTML (FireCrawl + card-extractor with the selector below)",
  client_spa: "S2 — SPA-XHR/API intercept (Playwright; capture the JSON request the page makes)",
  blocked_or_login: "S3 — authenticated session, OR hard-blocked even from residential (investigate)",
};

const INVESTIGATE: Record<RenderType, string> = {
  server_html: "- [ ] Confirm pagination scheme (query param / next link)\n- [ ] Confirm the final field selectors (price, area, address, broker)\n- [ ] Note polite request interval",
  client_spa: "- [ ] In DevTools → Network, find the JSON/GraphQL request that returns listings\n- [ ] Record method, URL, payload, and the response path to the listing array\n- [ ] Save a sample JSON response as fixtures/<key>/sample.json",
  blocked_or_login: "- [ ] Determine whether a login is required or the IP is blocked\n- [ ] If login: document the auth + session-persistence flow\n- [ ] If blocked: record the block signal (Cloudflare/PerimeterX) and revisit",
};

export function renderMethodCard(input: MethodCardInput): string {
  const c = input.classify;
  return [
    `# Recon — ${input.source}`,
    ``,
    `**Observed:** ${input.observedAt}`,
    `**Search URL:** ${input.searchUrl}`,
    `**Render type:** ${c.renderType}`,
    `**Recommended strategy:** ${STRATEGY[c.renderType]}`,
    `**Best card selector:** ${c.matchedSelector ?? "(none found)"}`,
    `**Cards in raw HTML:** ${c.rawCardCount}`,
    `**Cards in rendered HTML:** ${c.renderedCardCount}`,
    ``,
    `## Investigate / confirm`,
    INVESTIGATE[c.renderType],
    ``,
  ].join("\n");
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter @cw/scraper test`
Expected: PASS (all suites).

- [ ] **Step 5: Commit**

```bash
git add apps/scraper/src/recon/method-card.ts apps/scraper/src/recon/method-card.test.ts
git commit -m "feat(scraper): method-card markdown generator"
git push
```

---

### Task 6: Recon runner script (`run-recon.ts`)

**Files:**
- Create: `apps/scraper/src/recon/run-recon.ts`

This is an I/O script, not a test. It is excluded from CI automatically (filename is not `*.test.ts`). It is verified by typecheck and by the live run in Task 7.

- [ ] **Step 1: Write `run-recon.ts`**

```ts
// apps/scraper/src/recon/run-recon.ts
import "dotenv/config";
import { writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { RECON_SOURCES } from "./sources";
import { classifyRenderType } from "./classify";
import { renderMethodCard } from "./method-card";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FIRECRAWL = process.env.FIRECRAWL_BASE_URL ?? "http://localhost:3002";
const RECON_DIR = path.resolve(__dirname, "../../recon");
const FIXTURES_DIR = path.resolve(__dirname, "../../fixtures");

const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";

async function rawFetch(url: string): Promise<string> {
  try {
    const res = await fetch(url, { headers: { "user-agent": UA } });
    return res.ok ? await res.text() : "";
  } catch {
    return "";
  }
}

async function firecrawlRender(url: string): Promise<string> {
  try {
    const res = await fetch(`${FIRECRAWL}/v1/scrape`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ url, formats: ["html"], onlyMainContent: false, waitFor: 4000, timeout: 30000 }),
    });
    if (!res.ok) return "";
    const json = (await res.json()) as { data?: { html?: string } };
    return json.data?.html ?? "";
  } catch {
    return "";
  }
}

async function main(): Promise<void> {
  await mkdir(RECON_DIR, { recursive: true });
  await mkdir(FIXTURES_DIR, { recursive: true });

  for (const src of RECON_SOURCES) {
    console.error(`recon: ${src.key} …`);
    const [rawHtml, renderedHtml] = await Promise.all([rawFetch(src.searchUrl), firecrawlRender(src.searchUrl)]);
    const classify = classifyRenderType({ rawHtml, renderedHtml, cardSelectors: src.cardSelectors });
    const card = renderMethodCard({
      source: src.label,
      searchUrl: src.searchUrl,
      observedAt: new Date().toISOString(),
      classify,
    });

    const fixtureDir = path.join(FIXTURES_DIR, src.key);
    await mkdir(fixtureDir, { recursive: true });
    await writeFile(path.join(fixtureDir, "raw.html"), rawHtml);
    await writeFile(path.join(fixtureDir, "rendered.html"), renderedHtml);
    await writeFile(path.join(RECON_DIR, `${src.key}.md`), card);

    console.error(`  -> ${classify.renderType} (raw=${classify.rawCardCount}, rendered=${classify.renderedCardCount})`);
  }
  console.error(`Done. Cards in apps/scraper/recon/, fixtures in apps/scraper/fixtures/.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
```

- [ ] **Step 2: Typecheck**

Run: `pnpm --filter @cw/scraper typecheck`
Expected: PASS (no type errors).

- [ ] **Step 3: Confirm tests still pass (script is excluded from vitest)**

Run: `pnpm --filter @cw/scraper test`
Expected: PASS — only `*.test.ts` run; `run-recon.ts` is not executed.

- [ ] **Step 4: Commit**

```bash
git add apps/scraper/src/recon/run-recon.ts
git commit -m "feat(scraper): recon runner (raw fetch + FireCrawl render + classify)"
git push
```

---

### Task 7: Run live recon on the Mac mini and commit findings

**Files:**
- Create (generated): `apps/scraper/recon/*.md`, `apps/scraper/fixtures/*/raw.html`, `apps/scraper/fixtures/*/rendered.html`
- Modify: `apps/scraper/src/recon/sources.ts` (append the chosen broker sites)

> **Must run on the Mac mini** (residential IP; FireCrawl reachable at `localhost:3002`). Confirm the FireCrawl Docker stack is up first (see STATUS.md §FireCrawl Docker).

- [ ] **Step 1: Ensure FireCrawl is running**

Run: `docker ps --filter "name=firecrawl"`
Expected: the firecrawl containers are `Up`. If not, start them per STATUS.md.

- [ ] **Step 2: Run recon for the five named sources**

Run: `pnpm --filter @cw/scraper recon`
Expected: console prints one line per source with its render type; `apps/scraper/recon/*.md` and `apps/scraper/fixtures/*/` are written.

- [ ] **Step 3: Read each method card and complete the "Investigate / confirm" checklist**

For each `apps/scraper/recon/<key>.md`: open the corresponding `fixtures/<key>/rendered.html`, confirm/correct the card selector, and for any `client_spa` source capture the JSON endpoint via browser DevTools and save a `fixtures/<key>/sample.json`. Fill the findings into the method card.

- [ ] **Step 4: Pick the Wave-1 broker sites and add them to the registry**

Choose 2–3 highest-volume PR commercial brokerage sites (server-HTML). Append entries to `RECON_SOURCES` in `sources.ts` (keys like `broker_<name>`), then re-run `pnpm --filter @cw/scraper recon` to generate their cards + fixtures.

- [ ] **Step 5: Verify the suite is still green**

Run: `pnpm --filter @cw/scraper test`
Expected: PASS (the added broker entries still satisfy `sources.test.ts`).

- [ ] **Step 6: Commit findings**

```bash
git add apps/scraper/recon apps/scraper/fixtures apps/scraper/src/recon/sources.ts
git commit -m "chore(scraper): phase 0 recon findings — method cards + fixtures"
git push
```

---

### Task 8: Finalize the PR

**Files:** none

- [ ] **Step 1: Full green check (what CI runs)**

Run: `pnpm typecheck`
Expected: PASS for all packages.
Run: `pnpm test`
Expected: PASS for all packages.

- [ ] **Step 2: Confirm CI is green on the PR**

Run: `gh pr checks`
Expected: the `CI / check` job is passing.

- [ ] **Step 3: Mark the PR ready for review**

Run: `gh pr ready`
Then summarize per-source recon outcomes (render type + chosen strategy) in a PR comment so the reviewer can see what Phase 1 will build against.

- [ ] **Step 4: STOP — await user review + approval before merge**

Do **not** merge. The user reviews the recon findings and approves the merge to `main`.

---

## Self-Review

**Spec coverage (Phase 0 section of the spec):**
- "recon spike … classify each source … capture real selectors / API shapes" → Tasks 3–7.
- "method card per source" → Task 5 generator + Task 7 outputs.
- "captured fixture committed for adapter tests" → Task 6 runner writes fixtures; Task 7 commits them.
- "render type: server-HTML / client-SPA / blocked / login-required" → `RenderType` in Task 4 (`blocked_or_login` covers blocked + login; the method card's investigate checklist distinguishes them).
- "S1/S2/S3 recommendation" → `STRATEGY` map in Task 5.
- "Wave-1 broker sites selected during recon" → Task 7 Step 4.
- Runs on the Mac mini, not CI → Task 6 note + Task 7 prerequisite.

**Placeholder scan:** No "TBD/TODO/implement later" in plan steps. The only checklist-style text is the *generated method card's* "Investigate / confirm" content — that is a runtime artifact for the human investigator, not a deferred plan step. All code steps contain complete code.

**Type consistency:** `ClassifyResult` / `RenderType` defined in `classify.ts` (Task 4) are imported unchanged by `method-card.ts` (Task 5) and `run-recon.ts` (Task 6). `ReconSource.cardSelectors` (Task 3) is consumed as `cardSelectors` by `classifyRenderType` (Task 4). `renderMethodCard` input shape matches its call site in `run-recon.ts`.

---

## Phases 1–4 (planned after Phase 0)

Each later phase becomes its **own plan + feature branch + PR**, written once Phase 0's method cards/fixtures exist (so adapter code uses verified selectors/endpoints, not guesses):

- **Phase 1** — `@cw/scraper` runtime (scheduler, stealth Playwright harness, `scrape_runs`, Supabase sink) + Wave-1 adapters (Clasificados + brokers, S1).
- **Phase 2** — `reconcile.listing-groups` + `listing_groups`/`listing_conflicts` + `@cw/config` trust weights/tolerances + dashboard surfacing + make `availabilityScore` real.
- **Phase 3** — Wave 2 (Crexi + Red Atlas, S2) + parallel Red Atlas free/trial API ask.
- **Phase 4** — Wave 3 Zillow (S2) + Wave 4 FB Marketplace (S3, dedicated account).
