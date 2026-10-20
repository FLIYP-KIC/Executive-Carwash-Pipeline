# Handoff prompt: Mr. Special store inventory (local session)

Paste everything below the line into a new Claude Code chat opened in the Car Wash Pipeline repo
on the Mac.

---

We're continuing a stand-alone research task in this repo. It is separate from the car-wash site
search. We only reuse some pipeline code.

**Goal:** one table of every Mr. Special supermarket in Puerto Rico with:
- street address;
- total building area of the grocery store itself (sq ft);
- lot size;
- whether the land is owned by **S.A. Properties, Inc.** (the Alonso family's real-estate company).

**Ground rules**
- Work on branch `mr-special-store-inventory` (draft PR #11). Start with
  `git checkout mr-special-store-inventory && git pull`.
- Read-only against everything car-wash. Never write to Supabase, never run
  `trigger:dev` / `trigger:deploy`, and don't modify existing pipeline code (adapters, tasks,
  schema). New files go under `docs/research/mr-special/` or `apps/pipeline/scripts/mr-special/`.
  Vercel preview builds triggered by pushing this branch are fine.
- Never fill a number or an ownership answer without a source. Leave it blank or `unknown`, with a
  note, rather than guess.
- Commit and push reviewed results to the branch as you go.
- You own PR #11 now; the cloud session has stopped watching it. After each push, check CI with
  `gh pr checks 11 --watch` or on GitHub, and fix any failure before moving on. Run
  `pnpm --filter @cw/pipeline typecheck` before pushing changes to the script.

**Read first**
- `docs/superpowers/plans/2026-10-19-mr-special-store-inventory.md`: full plan, decisions,
  sources, tooling.
- `docs/research/mr-special/stores.csv`: roster of 16 stores plus the HQ/warehouse row. This is the
  table to fill in.
- `apps/pipeline/scripts/mr-special/building-sizes.ts`: the measuring script, which uses the root
  `.env` `GOOGLE_PLACES_API_KEY`. For each store it:
  1. gets the store pin from Google Places Text Search;
  2. picks the OSM building footprint for the store;
  3. looks up the MIPR parcel(s) under that footprint for lot area.

  It writes `docs/research/mr-special/building-sizes.csv` and `building-sizes.geojson`.

**Status**
- I already ran the script once on this Mac. Check whether `docs/research/mr-special/building-sizes.csv`
  exists and what it says. If it's missing or the run errored, rerun it:
  `pnpm --filter @cw/scraper exec tsx "$PWD/apps/pipeline/scripts/mr-special/building-sizes.ts"`
  Use `--only=MS-xx` to run one store.
- Only one store has a published size: **San Germán (MS-12) = 60,000 sq ft** (El Nuevo Día,
  2024-04-25). Use it to calibrate. If MS-12's measured footprint is far from 60k, find out why
  before trusting any other row.

**Next steps**
1. **Review every row of `building-sizes.csv`.** Read the `flags` column:
   - `check_building_match`: the pin wasn't inside any building, so the script picked the largest
     building within 75 m.
   - `small_footprint_check_it_is_the_store`: under 15,000 sq ft.
   - `large_footprint_may_include_neighbors`: over 120,000 sq ft. Expected for Yauco Plaza II,
     which is a unit inside a mall.
   - `building_spans_multiple_parcels`: the footprint touches more than one parcel.
   - `no_*`: something wasn't found.

   Verify the building choice visually. One way: render each store's footprint over Esri World
   Imagery tiles to a PNG and look at it. Fix bad matches with a source-backed alternative, for
   example a different OSM way, or say plainly that it can't be measured.
2. **Merge reviewed values into `stores.csv`:**
   - `lat`, `lon`, `catastro`;
   - `lot_area_m2` / `lot_area_acres` (main parcel; note it if the store spans several);
   - `building_footprint_sqft` with `footprint_source` (e.g. `osm way/123, measured 2026-10-xx`);
   - `confidence` and `notes`.

   Keep `reported_store_sqft` for published figures only.
3. **Ownership (`owned_by_sa_properties`).** It needs an owner-of-record source, and none is
   connected yet. Options:
   - **Regrid**: `GET /api/v2/parcels/owner` for "S A PROPERTIES" variants, or a point lookup per
     store. Needs an API token.
   - **MI CRIM** account: the authoritative tax roll.
   - **Registro de la Propiedad** (Karibe): title.

   Court records are leads only:
   - federal case 3:25-cv-01475 (D.P.R.);
   - Court of Appeals decisions KLAN202300840, TA2026AP00133/139 and KLAN201900448, all public
     at dts.poderjudicial.pr;
   - the complaint says S.A. Properties sold Finca 345, Bo. Bajura, Cabo Rojo (5,074.4 m²) on
     2024-02-13.

   Tell me which owner-of-record access you need from me. Don't mark `yes` from court mentions alone.
4. Write a short findings note at `docs/research/mr-special/FINDINGS.md`: the final table, the
   method, caveats and open items. Then update PR #11's description.
