# Mr. Special Store Inventory — Research Plan

> **Branch:** `mr-special-store-inventory`
> **Goal:** One table of every Mr. Special supermarket in Puerto Rico with street address,
> whether the land is owned by **S.A. Properties, Inc.**, lot size, and store (building) size.
> **Seed table:** [`docs/research/mr-special/stores.csv`](../../research/mr-special/stores.csv)
> **Status:** Plan + seed roster. No pipeline code changed yet.

Confidence tags used below: **[Certain]** = read it in a primary source,
**[Likely]** = strong inference, **[Guessing]** = filling a gap, must verify.

---

## 0. What the first research pass changed

1. **Court cases confirm the entity. They do not list the stores.** [Certain for the
   documents read] The public filings name S.A. Properties, Inc. as one of five Alonso
   family companies, and a 2019 appellate opinion describes it as a company that "se dedica
   a la compra, venta y arrendamiento de propiedades" (buys, sells and leases property).
   None of the filings read so far has a store-by-store parcel list. Treat them as leads and
   corroboration. The answer to "owned by S.A. Properties?" comes from the owner of record
   (CRIM or the Property Registry), not from litigation.
2. **Ownership is changing right now.** [Certain] The federal complaint (3:25-cv-01475, ECF 1 ¶59,
   ¶102(f)–(g)) alleges:
   - S.A. Properties sold **Finca 345, Barrio Bajura, Cabo Rojo (5,074.4 m²)** to
     Jamar's Properties LLC for $1.3M on 2024-02-13 (Deed No. 21, notary Luis E. Pérez Lebrón).
   - Real estate moved from Mayagüez Tourist Development, S.E. to "MTD-INC" on 2025-07-17.

   Every ownership value therefore needs an **as-of date and a source**.
3. **Store size has to be defined before it can be measured.** There are three different numbers:
   - **Reported gross building area (GBA)** from press releases or permits. Best available. San Germán:
     "más de 60 mil pies cuadrados" [Certain, El Nuevo Día / WAPA, Apr 2024].
   - **Building footprint** from mapped building polygons. This is roughly GBA for a single-story
     store. It is wrong for in-mall stores (Yauco Plaza II), where the polygon merges with
     neighboring tenants. [Likely]
   - **Sales floor**, typically about 65–75% of GBA. [Guessing — industry rule of thumb; no PR-specific source]

   **Default for this table: GBA, labeled by source tier.** Change this only on purpose.
4. **This cloud session cannot run the pipeline adapters.** [Certain] The container's network
   policy blocks `sige.pr.gov`, `overpass-api.de`, `catastro.crimpr.net`, `portal.crim360.com`,
   `api.apify.com`, `govinfo.gov`, `courtlistener.com` and `poderjudicial.pr`. There is also no `.env`.
   Phases 2–4 run either on the Mac (where `.env` and FireCrawl live) or after those hosts are
   added to the environment's allowed domains.

---

## 1. Target table (columns)

| Column | Meaning | Primary source | Fallback |
|---|---|---|---|
| `store_id` / `store_name` / `municipio` | Branch identity | Official locator | Google Places |
| `address_official` | Street address as published | supermercadosmrspecial.com | — |
| `lat`, `lon` | Store point | Google Places Text Search | Geocoding API (weak on "Carr. X Km Y") |
| `catastro` | CRIM parcel number(s); can be several | MIPR point query | Regrid point lookup |
| `owner_of_record` | Owner name on the tax roll / registry | Regrid owner field (CRIM-derived) | MI CRIM, Registro de la Propiedad |
| `owned_by_sa_properties` | `yes` / `no` / `affiliate` / `unknown` | Derived from `owner_of_record` | Court exhibits |
| `ownership_source`, `ownership_as_of` | Provenance | — | — |
| `lot_area_m2`, `lot_area_acres` | Sum over all parcels the store occupies | MIPR `SHAPE.STArea()` | Regrid `ll_gisacre` |
| `building_footprint_sqft` | Measured footprint of the store building | Regrid matched buildings / OSM / Overture | Hand-digitized on imagery |
| `reported_store_sqft`, `reported_sqft_source` | Published GBA | News, permits (OGPe/SBP), A/E project pages | CRIM "área de construcción" |
| `confidence`, `notes` | QA | — | — |

`affiliate` = owned by another family entity (SA Investments LLC, Mariola Inc., Mayagüez Tourist
Development, or an individual Alonso heir). This distinction matters during the estate fight.

---

## 2. Phases

### Phase 1 — Store roster ✅ (seeded)
- [x] **16 supermarkets** pulled from the official locator, plus Oficina Central / Almacén Central
  (Carr. 114, Mayagüez), which is not a store but is likely S.A. Properties land. [Certain]
  Press (Feb 2025) independently says "16 supermercados", about $400M a year. [Certain]
- [ ] Get lat/lon for each store with Google Places **Text Search** (`"Mr. Special" <municipio>`).
  `PlacesAdapter` only has `searchNearby` today, so add a `searchText` method (small TDD change).
- [ ] Resolve the open roster questions:
  - Which branch is the former Toys "R" Us site in Mayagüez, bought for $8M in 2019? [Guessing: Carr. #2 Km 159.3]
  - Vega Alta is slated for a remodel or expansion (Mar 2025 press). Is it relocating?
  - Two Yauco stores: Barbosa (downtown) and Yauco Plaza II (in a shopping center, so probably leased). [Likely]

### Phase 2 — Parcel match + lot size (reuse pipeline adapters)
- [ ] Add `MiprAdapter.fetchParcelsAtPoint(lon, lat)` using the `geometryFilter` that
  `ArcGISClient` already supports, with **no zoning filter**. Returns `num_catast` + `SHAPE.STArea()`.
- [ ] Supermarkets often sit on **assembled parcels**. Query the parcels that intersect a
  ~120 m buffer, then keep the ones covered by the building and parking field (QA on the Esri imagery
  the dashboard already uses).
- [ ] Write the results as a one-off operator script `apps/pipeline/scripts/mr-special-inventory.ts`
  (same pattern as `match-crexi.ts`). **No Trigger.dev task, no new table.** Sixteen rows do not
  need scheduled infrastructure.
- Runs on: Mac (`.env`), or cloud after `sige.pr.gov` is allow-listed.

### Phase 3 — Ownership (`owned_by_sa_properties`)
Work from the **owner side**, not the store side, because it also finds S.A. Properties parcels that
are not stores (outparcels, the warehouse, sold lots).

1. **Regrid owner search (fastest unlock).** Regrid covers all 78 PR municipios, with owner names
   on about 85–98% of parcels, refreshed May 2026 [Certain, Regrid PR coverage page]. Its API has
   `GET /api/v2/parcels/owner`. Search the variants `S A PROPERTIES`, `S.A. PROPERTIES INC`,
   `SA PROPERTIES INC`, then spatially join the result to the 16 store points.
   Regrid's PR owner data is very likely CRIM-derived and can lag sales. [Likely]
2. **MI CRIM account (existing blocker, STATUS §11).** The authoritative tax-roll owner and
   "área de construcción". Registering also unblocks the main car-wash pipeline.
3. **Registro de la Propiedad (Karibe).** Title confirmation for contested parcels (paid, per search). [Likely]
4. **Court records = corroboration + leads:**
   - Federal: *Alonso-Rodríguez et al. v. Alonso-Rodríguez et al.*, **3:25-cv-01475** (D.P.R., Judge
     Vélez-Rivé). The complaint is free on the Noticel CDN. **Exhibit G** (property-registry record for
     Finca 345) and the **ECF 71 exhibits** are on PACER ($0.10/page, capped at $3/document).
     RICO counts were dismissed 2026-08-12 per press reports; the docket is still useful.
   - PR Court of Appeals, public PDFs at `dts.poderjudicial.pr`: KLAN202300840 (voting
     trusts; lists the 5 companies), KLAN202400200/201, KLCE202400600/640, KLCE202500618,
     TA2026AP00133/139 (S.A. Properties as 5% partner in MTD; hotel lease $258,542.75/mo),
     KLAN201900448 (S.A. Properties as a leasing company; property at Carr. 114 Km 3.2).
   - TPI Mayagüez **MZ2023CV01690**: liquidation of the marital community. An asset
     inventory, if one exists, would be here, but TPI filings are not publicly downloadable. [Likely]
5. **Rule:** `yes` only when an owner-of-record source names S.A. Properties. A court mention alone
   gives `unknown` plus a note.

### Phase 4 — Store size
Fill both size columns. Never substitute one for the other silently.

1. **Reported GBA:** run an Exa agent over news, permit filings (OGPe / Single Business Portal),
   and architect/engineer project pages (e.g. Klein Engineering — San Germán) for each store.
2. **Measured footprint:** use Regrid matched-building sqft for the store parcel, or
   `OsmAdapter.fetchBuildings()` over a small bbox around each store, which works island-wide and is
   not limited to the 10 configured municipios. Pick the store polygon by containment of the Places point.
3. **QA:** compare footprint against reported GBA where both exist. A gap of more than 25% means a merged
   polygon, a mezzanine, or an outdated footprint; check imagery and set `confidence`.

### Phase 5 — Deliverable
- `docs/research/mr-special/stores.csv` (source of truth, in git), plus a short findings note.
- Promote it to a Supabase table or dashboard page **only if** the table turns out to be useful for
  site selection. If the real goal is outparcel or pad-site sourcing (a common express-car-wash play on
  grocery-anchored sites), add `excess_land_m2 = lot − footprint − parking` and match it against
  `parcels`.

---

## 3. Tooling inventory

| Need | Have it? | Notes |
|---|---|---|
| Web research (news, court PDFs) | ✅ WebSearch / WebFetch / Exa (search, fetch, agent) | Run server-side, so they work despite the container's network policy |
| Store geocoding | 🟡 `PlacesAdapter`, `GeocodingClient` | Needs a Places Text Search method + `GOOGLE_PLACES_API_KEY` (not in this container) |
| Parcel + lot area | 🟡 `ArcGISClient`, `MiprAdapter` | Needs a point-query method; `sige.pr.gov` blocked in the cloud container |
| Building footprints | 🟡 `OsmAdapter.fetchBuildings` | Overpass blocked in the cloud container; OSM coverage of PR retail is uneven |
| Owner of record | ❌ | CRIM still blocked (MI CRIM account). **Regrid** is the fastest substitute (paid API/data; no connector) |
| Court records search | 🟡 | **CourtListener** connector exists in the registry but is not installed. PACER account needed for exhibits |
| Title confirmation | ❌ | Registro de la Propiedad (Karibe) subscription; only needed for disputed parcels |

### Actions for the operator (Brad / Brent)
1. Choose one of: **(a)** add `sige.pr.gov`, `overpass-api.de`, `places.googleapis.com`,
   `maps.googleapis.com`, `api.regrid.com` and `dts.poderjudicial.pr` to the cloud environment's
   *Allowed domains* and put the needed keys in environment secrets, or **(b)** run Phases 2–4
   scripts on the Mac.
2. Get **Regrid** API access (trial or plan) *or* register **MI CRIM**. Either one unblocks ownership.
3. Optional: connect the **CourtListener** connector in claude.ai, and create a **PACER** account for
   Exhibit G and the ECF 71 exhibits.
4. Decide: is "store size" GBA (default) or sales floor?
