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

- Spec: `2026-05-19-parcel-pipeline-and-dashboard-design.md`
- Phase 1A+1B plan: `2026-05-19-phase-1-foundation-and-spine.md`
