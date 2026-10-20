# Mr. Special Store Inventory — Research Plan

> **Branch:** `mr-special-store-inventory`
> **Goal:** One table of every Mr. Special supermarket in Puerto Rico with street address,
> whether the land is owned by **S.A. Properties, Inc.**, lot size, and store (building) size.
> **Seed table:** [`docs/research/mr-special/stores.csv`](../../research/mr-special/stores.csv)
> **Measuring script:** [`apps/pipeline/scripts/mr-special/building-sizes.ts`](../../../apps/pipeline/scripts/mr-special/building-sizes.ts)
> **Status:** Roster done; measuring script written and tested offline; first live run happens on the Mac.
>
> **Scope (decided 2026-10-20):** a stand-alone research task, separate from the car-wash site
> search. It reuses pipeline adapters read-only and writes only files under `docs/research/mr-special/`.
> Nothing here writes to Supabase, deploys to Trigger.dev, or changes Vercel/dashboard code.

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

   **Decision (2026-10-20): store size = total building area of the grocery store itself**,
   labeled by source (published figure vs. measured footprint).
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

### Phase 2 — Measuring script (building area + lot) ✅ written, ⏳ live run on the Mac
One script does Phases 1–2 and the measured half of Phase 4. It does not change any existing
pipeline code; it reuses `ArcGISClient` and `OsmAdapter` as they are.

```bash
# from the repo root on the Mac (needs GOOGLE_PLACES_API_KEY in the root .env)
pnpm --filter @cw/scraper exec tsx "$PWD/apps/pipeline/scripts/mr-special/building-sizes.ts"
# one store only: append --only=MS-12
```

For each store it:
1. finds the store pin with Google Places **Text Search**, skipping results whose name lacks
   "Special" and preferring ones in the right town;
2. fetches OSM building footprints within 250 m and picks the store building: an OSM building named
   "Mr. Special" if there is one, else the building under the pin, else the largest building within
   75 m (that last case is flagged `check_building_match`);
3. asks the MIPR parcel layer for the parcel under the building's centroid (`lot_main_*`) and every
   parcel the footprint touches (`lot_all_*`). The MIPR layer splits parcels by zoning district, so
   the script sums all pieces of each catastro.

Outputs: `docs/research/mr-special/building-sizes.csv`, plus `building-sizes.geojson`. Open the
GeoJSON on geojson.io and confirm every outline is the store and not a neighboring building.

Tested offline on 2026-10-20 with stubbed APIs. Covered: the pin inside the building, the pin
outside it, a town mismatch, no Places match, and a parcel split across zoning pieces.
Area math matches pyproj's WGS84 geodesic area to within 0.01% (5,981 m² vs 5,980.89 m²
on the test footprint).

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

1. **Reported GBA:** ✅ searched 2026-10-20 (Exa agent over PR news, permit filings and
   architect/engineer portfolios). **Only San Germán has a published figure: 60,000 sq ft**
   (El Nuevo Día, 2024-04-25, total store after relocation). Nothing explicit turned up for the
   other 15 stores, so measured footprints are the main source.
2. **Measured footprint:** use Regrid matched-building sqft for the store parcel, or
   `OsmAdapter.fetchBuildings()` over a small bbox around each store, which works island-wide and is
   not limited to the 10 configured municipios. Pick the store polygon by containment of the Places point.
3. **QA:** compare footprint against reported GBA where both exist. A gap of more than 25% means a merged
   polygon, a mezzanine, or an outdated footprint; check imagery and set `confidence`.

### Phase 5 — Deliverable
- `docs/research/mr-special/stores.csv` (source of truth, in git), with the reviewed script results
  merged in, plus a short findings note.
- Stays as files. No Supabase table, dashboard page or car-wash scoring hook-up (decided 2026-10-20).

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
1. ✅ Decided: run on the Mac. Run the Phase 2 command above, then send back
   `building-sizes.csv` and `building-sizes.geojson` for review and merging.
2. Get **Regrid** API access (trial or plan) *or* register **MI CRIM**. Either one unblocks the
   ownership column, which the script does not cover.
3. Optional: connect the **CourtListener** connector in claude.ai, and create a **PACER** account for
   Exhibit G and the ECF 71 exhibits.
4. ✅ Decided: store size = total building area of the grocery store itself.
