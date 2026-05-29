# Runbook — Phase 1 Pipeline

> Quick reference for Brent and any team member operating the parcel-discovery
> pipeline. For architecture and full task history see `STATUS.md`.

---

## How to run a one-off MIPR scrape for one municipio

1. Open Trigger.dev dashboard → Tasks → `scrape.mipr-municipio` → **Test**.
2. Payload: `{ "municipioCode": "DORADO" }`.
3. Inspect output for `recordsIn / recordsAdded / recordsChanged / recordsFailed`.

Valid municipio codes: `CAROLINA`, `CAGUAS`, `DORADO`, `SAN_JUAN`, `BAYAMON`,
`PONCE`, `ARECIBO`, `AGUADILLA`, `ISABELA`, `MAYAGUEZ`.

---

## How to run a CRIM full refresh for one municipio

> ⚠️ **CRIM is currently blocked.** The legacy `emaps.crimpr.net` portal is
> decommissioned. Register a MI CRIM account at [portal.crim360.com](https://portal.crim360.com)
> and add `CRIM_PORTAL_USERNAME` / `CRIM_PORTAL_PASSWORD` to `.env` to re-enable.
> See `STATUS.md §11` for the full unblock steps.

Once credentials are configured:
1. Trigger.dev dashboard → `scrape.crim-municipio` → **Test**.
2. Payload: `{ "municipioCode": "CAROLINA", "mode": "full" }`.
3. Watch `crim` queue concurrency — expect ~1 req/1.5s.

---

## How to inspect the latest scrape runs

```sql
SELECT pipeline_name, status, records_added, records_changed, records_failed,
       started_at, finished_at,
       (extract(epoch from finished_at - started_at) / 60)::int AS minutes,
       error_summary
FROM scrape_runs
ORDER BY started_at DESC
LIMIT 20;
```

---

## How to find recent parcel changes

```sql
SELECT detected_at, change_type, catastro, delta_summary
FROM change_log
WHERE detected_at >= NOW() - INTERVAL '7 days'
ORDER BY detected_at DESC;
```

---

## How to check parcel counts per municipio

```sql
SELECT municipio_code, lot_tier, zoning_code, COUNT(*) AS n
FROM parcels
GROUP BY municipio_code, lot_tier, zoning_code
ORDER BY municipio_code, lot_tier;
```

---

## Scheduled tasks

| Task | Schedule | What it does |
|---|---|---|
| `cron.weekly-spine` | Sundays 04:00 AST | MIPR full refresh (all 10) + CRIM delta (P2) |
| `cron.daily-p1` | Daily 04:00 AST | CRIM delta refresh for P1 municipios only |

**To pause/resume:** Trigger.dev dashboard → Schedules → toggle.

---

## How to manually trigger the weekly spine

1. Trigger.dev dashboard → Schedules → `cron.weekly-spine` → **Run now**.
2. Monitor run in real-time; sub-tasks appear as child runs.
3. Verify final `scrape_runs` row via the SQL above.

---

## FireCrawl Docker (local Mac mini)

The pipeline uses a self-hosted FireCrawl. Trigger.dev cloud workers **cannot**
reach `localhost:3002` — you must expose it via Tailscale Serve or
`cloudflared tunnel` before deploying (Task 33).

```bash
# Check status
docker ps --filter "name=firecrawl"

# Restart if exited (order matters — RabbitMQ must be healthy first)
docker start firecrawl-redis-1 firecrawl-rabbitmq-1 firecrawl-nuq-postgres-1 firecrawl-playwright-service-1
# Wait ~30-60s for rabbitmq to report healthy, then:
docker start firecrawl-api-1

# Smoke test
curl -s -X POST -H "Content-Type: application/json" \
  -d '{"url":"https://example.com","formats":["markdown"]}' \
  http://localhost:3002/v1/scrape | head -c 200
```

---

## How to roll back the last DB migration

1. Identify the migration: `ls packages/db/drizzle/` (latest by filename).
2. Inspect the SQL: `cat packages/db/drizzle/<file>.sql`.
3. Craft reverse SQL and run in Supabase SQL Editor.
4. Delete the migration file and re-run `pnpm --filter @cw/db generate`.

---

## Known issues

| Issue | Status | Notes |
|---|---|---|
| CRIM data source decommissioned | 🔴 Blocked | See STATUS.md §11 — needs MI CRIM credentials |
| FireCrawl not reachable from Trigger.dev cloud | 🟡 Pre-deploy | Expose via Tailscale or cloudflared before Task 33 |
| Trigger.dev v3 → v4 migration | 🟢 Deferred | CLI nags about v4; defer to Phase 1E |
| CRIM hCaptcha pages | 🟢 Handled | Slow-retry profile absorbs intermittent blocks |
| MIPR layer URL change | 🟢 Recoverable | Update `MIPR_LAYER_URL` env var if SIGE restructures |
