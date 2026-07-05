# Listings Phase 1C — PR-2 Parcel UI (Listings Card + Broker Columns) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Surface matched listings — price, source link, **broker name + phone**, match confidence, last-seen — on the parcel detail page, and add broker/confidence columns to the listings admin page.

**Architecture:** Pure presentation over existing data: the `listings` table already carries `broker_name`, `broker_phone`, `match_confidence`, `last_seen_at` (present in `lib/database.types.ts`). A new server component `ParcelListingsCard` renders on the parcel detail page from one additional Supabase query; the listings admin table gains two columns. No schema, RLS, or pipeline changes.

**Tech Stack:** Next.js 15 App Router (server components), Supabase JS (anon client via `@/lib/supabase`), shadcn/ui (`Card`, `Badge`, `Table`), Tailwind.

**Spec:** [`docs/superpowers/specs/2026-07-04-phase-1c-match-enrichment-design.md`](../specs/2026-07-04-phase-1c-match-enrichment-design.md) (section D4)

**Branch:** create `feat/listings-phase-1c-parcel-ui` **off `main`**. ⚠️ Shared-worktree constraint: do NOT run this plan concurrently with PR-1's implementers — branch switching would clobber their work. Execute only after PR-1's tasks are committed.

**Verification commands (web has no package-filter alias in use — run from the app dir):**
`cd apps/web && pnpm typecheck` · `pnpm test` (vitest, lib tests) · `pnpm build` (the real gate; Vercel preview on the PR provides the visual check, per this repo's established Phase-2 pattern).

---

## File Structure

- Create: `apps/web/components/parcel-detail/listings-card.tsx` — server component, one clear job: render a parcel's matched listings (hidden when none).
- Modify: `apps/web/app/(dashboard)/parcels/[catastro]/page.tsx` — add the listings query to the existing `Promise.all`, render the card in the right column under `OccupancyCard`.
- Modify: `apps/web/app/(dashboard)/listings/page.tsx` — broker + confidence columns; refresh the stale intro copy.

---

## Task 1: `ParcelListingsCard` component + parcel-page wiring

**Files:**
- Create: `apps/web/components/parcel-detail/listings-card.tsx`
- Modify: `apps/web/app/(dashboard)/parcels/[catastro]/page.tsx`

- [ ] **Step 1: Create the component**

Create `apps/web/components/parcel-detail/listings-card.tsx` (server component — no `"use client"`; it has no interactivity. Mirrors `occupancy-card.tsx`'s visual grammar: `Card p-5`, `h2 text-lg font-medium`, `text-sm` body):

```tsx
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

export interface ParcelListing {
  id: number;
  source: string;
  listing_title: string | null;
  source_url: string;
  asking_price: number | null;
  broker_name: string | null;
  broker_phone: string | null;
  match_confidence: number | null;
  listing_status: string;
  last_seen_at: string;
}

function confidenceBadge(confidence: number | null) {
  if (confidence == null) return null;
  const pct = `${Math.round(Number(confidence) * 100)}%`;
  if (confidence >= 0.7) return <Badge>match {pct}</Badge>;
  if (confidence >= 0.4) return <Badge variant="secondary">match {pct}</Badge>;
  return <Badge variant="outline">weak match {pct}</Badge>;
}

const money = (n: number | null) => (n == null ? "Price on request" : `$${Number(n).toLocaleString()}`);

/** Matched listings for one parcel; renders nothing when the parcel has none. */
export function ParcelListingsCard({ listings }: { listings: ParcelListing[] }) {
  if (listings.length === 0) return null;
  return (
    <Card className="p-5">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-medium">Listings</h2>
        <span className="text-sm text-muted-foreground">
          {listings.length} active source{listings.length === 1 ? "" : "s"}
        </span>
      </div>
      <ul className="mt-4 space-y-4">
        {listings.map((l) => (
          <li key={l.id} className="border-t pt-3 text-sm first:border-t-0 first:pt-0">
            <div className="flex items-start justify-between gap-2">
              <a
                href={l.source_url}
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium hover:underline"
              >
                {l.listing_title ?? "(untitled listing)"}
              </a>
              <span className="whitespace-nowrap font-semibold">{money(l.asking_price)}</span>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <Badge variant="secondary">{l.source}</Badge>
              {confidenceBadge(l.match_confidence)}
              <span className="text-muted-foreground">
                seen {new Date(l.last_seen_at).toLocaleDateString()}
              </span>
            </div>
            {(l.broker_name || l.broker_phone) && (
              <p className="mt-1 text-muted-foreground">
                {l.broker_name ?? "Broker"}
                {l.broker_phone && (
                  <>
                    {" · "}
                    <a href={`tel:${l.broker_phone.replace(/[^\d+]/g, "")}`} className="hover:underline">
                      {l.broker_phone}
                    </a>
                  </>
                )}
              </p>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}
```

- [ ] **Step 2: Wire into the parcel detail page**

In `apps/web/app/(dashboard)/parcels/[catastro]/page.tsx`:

Edit A — add the import after the `DdControl` import (line 11):

```tsx
import { ParcelListingsCard, type ParcelListing } from "@/components/parcel-detail/listings-card";
```

Edit B — extend the existing `Promise.all` (currently `[notesRes, tagsRes, ddRes, occRes]`) with a fifth query. The destructure becomes:

```tsx
  const [notesRes, tagsRes, ddRes, occRes, listingsRes] = await Promise.all([
```

and append as the fifth element of the array (after the `parcel_occupancy` query):

```tsx
    supabase
      .from("listings")
      .select(
        "id, source, listing_title, source_url, asking_price, broker_name, broker_phone, match_confidence, listing_status, last_seen_at"
      )
      .eq("matched_catastro", catastro)
      .eq("listing_status", "active")
      .order("last_seen_at", { ascending: false }),
```

Edit C — after the `const occ = occRes.data ?? null;` line add:

```tsx
  const parcelListings = (listingsRes.data ?? []) as ParcelListing[];
```

Edit D — render the card in the right column, directly after the `<OccupancyCard ... />` element (inside the same `<div className="space-y-6">`):

```tsx
          <ParcelListingsCard listings={parcelListings} />
```

- [ ] **Step 3: Typecheck**

Run: `cd apps/web && pnpm typecheck`
Expected: clean. If the supabase select's inferred row type mismatches `ParcelListing` (numeric columns can infer as `number | null` vs `string` depending on generated types), prefer fixing the `ParcelListing` interface to match `lib/database.types.ts`'s `listings` Row types exactly — do not cast with `any`.

- [ ] **Step 4: Commit**

```bash
git add apps/web/components/parcel-detail/listings-card.tsx "apps/web/app/(dashboard)/parcels/[catastro]/page.tsx"
git commit -m "feat(web): matched-listings card with broker info on parcel detail (phase 1c)"
```

---

## Task 2: Listings admin page — broker + confidence columns, copy refresh

**Files:**
- Modify: `apps/web/app/(dashboard)/listings/page.tsx`

- [ ] **Step 1: Apply four edits**

Edit A — extend the listings select (line ~20) to:

```tsx
      .select(
        "id, source, listing_title, listing_address, asking_price, matched_catastro, match_confidence, broker_name, broker_phone, source_url, listing_status"
      )
```

Edit B — replace the stale intro paragraph (lines ~48–51):

```tsx
      <p className="mt-1 text-sm text-muted-foreground">
        Market feed scraped weekly by the pipeline (Crexi, Clasificados) and matched to parcels
        where the evidence supports it.
      </p>
```

Edit C — in the listings `TableHeader`, add two heads between `Parcel` and `Status`:

```tsx
                  <TableHead>Conf.</TableHead>
                  <TableHead>Broker</TableHead>
```

Edit D — in the listings `TableBody` row, add matching cells between the parcel cell and the status cell:

```tsx
                    <TableCell>
                      {l.match_confidence == null ? (
                        <span className="text-muted-foreground">—</span>
                      ) : (
                        `${Math.round(Number(l.match_confidence) * 100)}%`
                      )}
                    </TableCell>
                    <TableCell className="max-w-[12rem] truncate">
                      {l.broker_name ?? <span className="text-muted-foreground">—</span>}
                      {l.broker_phone ? (
                        <span className="text-muted-foreground"> {l.broker_phone}</span>
                      ) : null}
                    </TableCell>
```

(The auctions tab is untouched.)

- [ ] **Step 2: Typecheck + tests + build**

Run: `cd apps/web && pnpm typecheck && pnpm test && pnpm build`
Expected: all clean/green. `pnpm build` is the merge gate (matches CI + Vercel).

- [ ] **Step 3: Commit**

```bash
git add "apps/web/app/(dashboard)/listings/page.tsx"
git commit -m "feat(web): broker + confidence columns on listings page (phase 1c)"
```

---

## Task 3: Push + draft PR

- [ ] **Step 1: Push and open the draft PR**

```bash
git push -u origin feat/listings-phase-1c-parcel-ui
gh pr create --draft --title "Phase 1C UI: matched-listings card with broker info on parcel detail" \
  --body "$(cat <<'EOF'
## Summary
Surfaces every matched listing on its parcel (operator requirement: all usable info on the parcel):
- New **Listings card** on parcel detail: asking price, title → source link, source badge, **broker name + phone (tel: link)**, match-confidence badge (tiered ≥0.7 / 0.4–0.7 / weak), last-seen date. Hidden when the parcel has no listings.
- Listings admin page: **Conf.** and **Broker** columns; stale "sources are blocked" intro copy replaced.

Data-only presentation — no schema/RLS/pipeline changes (columns already exist and populate). Pairs with the pipeline PR (card-first ingest + coordinates); independently deployable.

Spec: docs/superpowers/specs/2026-07-04-phase-1c-match-enrichment-design.md (D4)
Plan: docs/superpowers/plans/2026-07-04-phase-1c-parcel-ui.md

## Test plan
- [x] `pnpm typecheck`, `pnpm test`, `pnpm build` green in apps/web
- [ ] Vercel preview: check a matched parcel (e.g. /parcels/040-003-067-08 — Viejo San Juan listing, conf 0.73) for the card incl. broker line; check /listings for the new columns
- [ ] Confirm parcels with no listings render unchanged (card hidden)

🤖 Generated with [Claude Code](https://claude.com/claude-code)
EOF
)"
```

- [ ] **Step 2: Report the PR URL** and stop for review (CI green + Vercel preview + operator approval before merge).

---

## Self-Review

**Spec coverage (D4):** ListingsCard fields (price, title→source_url external link, source badge, broker name+phone, tiered confidence badge, last-seen, hidden-when-empty) → Task 1. Broker + confidence columns on listings page → Task 2. Copy refresh is a drive-by correctness fix in the same file.

**Placeholder scan:** complete code in every step; the preview-check catastro (040-003-067-08) is a real matched parcel from the 1B live verify.

**Type consistency:** `ParcelListing` is exported from the component and used for the page's cast; select column list matches the interface field-for-field; `listing_status` filtered to `active` in the query (status still displayed on the admin page, which shows all).
