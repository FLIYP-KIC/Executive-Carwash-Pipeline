# Executive CarWash PR — Platform

Parcel pipeline and team dashboard for a Mister CarWash-format express car wash development in Puerto Rico.

## 👉 Start here: [`STATUS.md`](./STATUS.md)

**Any new contributor or AI agent should read [`STATUS.md`](./STATUS.md) first** — it tracks current phase, completed tasks, smoke test results, open issues, decision log, and quick commands. It's the living source of truth and gets updated after every meaningful work session.

## Structure

- `apps/pipeline` — Trigger.dev scraping and scoring tasks
- `packages/db` — Drizzle ORM schema (single source of truth)
- `packages/config` — Municipios, zoning, scoring weights (TypeScript constants)
- `packages/types` — Shared TypeScript types
- `reference/` — External reference docs (Trigger.dev, etc.)

## Setup

1. Copy `.env.example` to `.env` and fill in keys (see `STATUS.md` §7 for what each var is for)
2. `pnpm install`
3. `pnpm --filter @cw/db migrate`
4. `pnpm --filter @cw/db seed`
5. `cd apps/pipeline && pnpm trigger:dev` to start the worker

## Specs & Plans

Specs live at the parent workspace root (`/Users/foleyfamily/Documents/Projects/Claude OS/Car Wash/docs/superpowers/`):

**Specs**
- Base design: `specs/2026-05-19-parcel-pipeline-and-dashboard-design.md`
- Phase 1C/1D/1E addendum: `specs/2026-05-29-phase-1cde-scoring-market-hardening.md`

**Plans**
- Phase 1A+1B (foundation + spine): `plans/2026-05-19-phase-1-foundation-and-spine.md`
- Phase 1C (scoring + supporting sources): `plans/2026-05-29-phase-1c-scoring-and-supporting-sources.md`
- Phase 1D (market intelligence): `plans/2026-05-29-phase-1d-market-intelligence.md`
- Phase 1E (hardening + handoff): `plans/2026-05-29-phase-1e-hardening-and-handoff.md`

## Status

Phase 1 (data pipeline) is built: foundation + spine (1A/1B), scoring + Census/traffic/competitor
sources (1C), market-intelligence adapters (1D, live sources blocked — see `STATUS.md §11`),
and hardening (1E). 96+ unit tests. Phase 2 (Next.js dashboard) is the next milestone.
