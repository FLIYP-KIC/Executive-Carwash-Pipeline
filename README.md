# Executive CarWash PR — Platform

Parcel pipeline and team dashboard for a Mister CarWash-format express car wash development in Puerto Rico.

## Structure

- `apps/pipeline` — Trigger.dev scraping and scoring tasks
- `packages/db` — Drizzle ORM schema (single source of truth)
- `packages/config` — YAML configs (municipios, zoning, scoring weights)
- `packages/types` — Shared TypeScript types
- `reference/` — External reference docs

## Setup

1. Copy `.env.example` to `.env` and fill in keys
2. `pnpm install`
3. `pnpm --filter @cw/db migrate`
4. `pnpm --filter @cw/db seed`

## Specs & Plans

- Spec: `docs/superpowers/specs/2026-05-19-parcel-pipeline-and-dashboard-design.md`
- Phase 1A+1B plan: `docs/superpowers/plans/2026-05-19-phase-1-foundation-and-spine.md`
