// apps/pipeline/scripts/capture-crexi-fixture.mjs
//
// One-off operator utility (Phase 1A, plan Task 3): runs the Crexi Apify actor
// for Puerto Rico and writes the result to the test fixture, replacing the
// hand-authored stand-in with REAL data so the adapter is tested against the
// actor's actual output shape.
//
// Usage (from repo root):
//   node apps/pipeline/scripts/capture-crexi-fixture.mjs
//
// Requires APIFY_TOKEN in the workspace-root .env (gitignored). The token is
// never printed. Cost: ~$0.04/record on the Apify free tier (10 items ≈ $0.40).
// Safe: aborts WITHOUT overwriting the fixture if the run fails or returns 0 items.

import { config } from "dotenv";
import { ApifyClient } from "apify-client";
import { writeFile } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "../../.."); // apps/pipeline/scripts -> repo root
const FIXTURE = resolve(__dirname, "../src/adapters/listings/__fixtures__/crexi-apify-sample.json");

const ACTOR_ID = "skootle/crexi-commercial-real-estate-scraper";
const INPUT = {
  searchKeywords: ["Puerto Rico"], // free-text Crexi search for PR commercial inventory
  maxItems: 10, // small capture — keep cost low
  maxSearchPages: 2,
};

// Load the same workspace-root .env that trigger.config.ts loads.
config({ path: resolve(ROOT, ".env") });

const token = process.env.APIFY_TOKEN;
if (!token) {
  console.error("APIFY_TOKEN not found in root .env — aborting.");
  process.exit(1);
}

const client = new ApifyClient({ token });

// Optional CLI arg: reuse an already-finished run's dataset (no new actor run / no new spend).
const existingRunId = process.argv[2];
let run;
if (existingRunId) {
  console.error(`Fetching dataset from existing run ${existingRunId} (no new actor run)...`);
  run = await client.run(existingRunId).get();
} else {
  console.error(`Running ${ACTOR_ID} for Puerto Rico (maxItems ${INPUT.maxItems})...`);
  // timeout: actor run budget in seconds (default 60s is far too short — the Crexi
  // crawl runs ~25-40s/listing). memory: room for the Playwright crawler.
  run = await client.actor(ACTOR_ID).call(INPUT, { timeout: 600, memory: 4096 });
}
console.error(`Run ${run.id} status: ${run.status}`);
// A TIMED-OUT run still yields the records it managed to save — fine for a fixture.

const { items } = await client.dataset(run.defaultDatasetId).listItems({ limit: INPUT.maxItems });
console.error(`Captured ${items.length} items.`);
if (items.length === 0) {
  console.error("0 items — Crexi may have little/no PR inventory. Fixture NOT overwritten; investigate.");
  process.exit(1);
}

console.error("Field names on first item:", Object.keys(items[0]).join(", "));
await writeFile(FIXTURE, JSON.stringify(items, null, 2) + "\n");
console.error(`Wrote ${items.length} items to:\n  ${FIXTURE}`);
