# Mr. Special store inventory — findings (first measurement pass, 2026-10-20)

Status of the four target columns per store: **address ✅**, **building size 🟡 (partial, OSM, not yet imagery-verified)**, **lot size ❌ (blocked — MIPR layer down)**, **ownership ❌ (not started — needs owner-of-record access)**.

The source-of-truth table is [`stores.csv`](./stores.csv). Raw measurement output is [`building-sizes.csv`](./building-sizes.csv) and [`building-sizes.geojson`](./building-sizes.geojson) (drop the GeoJSON on geojson.io to eyeball each footprint).

## Method

`apps/pipeline/scripts/mr-special/building-sizes.ts`, run on the Mac 2026-10-20. Per store:
1. **Google Places (New) Text Search** → store pin (lat/lon) + Google's name/address.
2. **OSM / Overpass** → building footprints within 250 m; pick the store building (an OSM building named "Mr. Special" if present, else the building under the pin, else the largest within 75 m).
3. **MIPR Calificación parcel layer** → lot area (see blocker below — did not work).

Only values with a source are recorded; everything uncertain is left blank or `unknown` with a note. **Footprint ≠ gross building area (GBA)**: a mapped polygon can merge with attached retail or a whole shopping center, so footprints are labelled by provenance and confidence, not treated as the published store size.

## Building size — results (15/16 measured)

| Store | Footprint sqft | Match | Confidence | Note |
|---|---|---|---|---|
| MS-01 Aguada | 27,506 | osm_named | medium | named supermarket, pin inside |
| MS-02 Añasco | 51,812 | contains_point | low | unnamed commercial bldg under pin |
| MS-03 Cabo Rojo | 62,919 | osm_named | low | > San Germán 60k "largest"; may include attached retail |
| MS-04 Hormigueros | (blank) | contains_point | low | OSM 121,988 = merged center, not the store |
| MS-05 Isabela | 37,741 | contains_point | low | Bing-traced retail bldg under pin |
| MS-06 Lajas | 50,090 | osm_named | medium | named supermarket, pin inside |
| MS-07 Lares | 45,077 | contains_point | medium | bldg under pin tagged shop=supermarket |
| MS-08 Mayagüez #2 | 31,322 | osm_named | low | Google address ≠ Carr.#2 Km159.3; confirm vs Balboa |
| MS-09 Balboa | (blank) | — | low | Overpass 504 timeout; re-run |
| MS-10 Moca | 29,994 | contains_point | low | unnamed bldg under pin |
| MS-11 Sabana Grande | 39,542 | osm_named | medium | named supermarket, pin inside |
| MS-12 San Germán | (blank) | largest_nearby | low | relocated-2024 store; Places hit old site; not in OSM. Reported GBA 60,000 (El Nuevo Día 2024-04-25) |
| MS-13 San Sebastián | 38,847 | contains_point | low | unnamed bldg under pin |
| MS-14 Vega Alta | 98,688 | osm_named | low | very large vs 60k; likely attached retail |
| MS-15 Yauco (Barbosa) | 35,578 | osm_named | medium | named supermarket, pin inside |
| MS-16 Yauco Plaza | (blank) | contains_point | low | OSM 197,330 = whole Yauco Plaza II mall; in-mall unit |

No footprint is imagery-verified yet. The `medium` rows (osm_named / shop=supermarket, plausible size) are the most trustworthy; the oversized ones (MS-03, MS-14) and all `contains_point` rows need a look on Esri imagery before they can be relied on.

## Blockers

### 1. Lot area — MIPR Calificación layer is not queryable from here
`https://sige.pr.gov/server/rest/services/MIPR/Calificacion/MapServer/0` returned an error on every lot lookup. Investigated 2026-10-20:
- **TLS (fixed):** the server sends an **incomplete chain** (leaf `*.jp.pr.gov` only, missing the DigiCert *Global G2 TLS RSA SHA256 2020 CA1* intermediate). Node's `fetch` throws `UNABLE_TO_VERIFY_LEAF_SIGNATURE`; `curl` tolerates it via the macOS keychain. Fix: supply the intermediate via `NODE_EXTRA_CA_CERTS` (downloadable from `http://cacerts.digicert.com/DigiCertGlobalG2TLSRSASHA2562020CA1-1.crt`). Do **not** disable TLS verification.
- **Query (unresolved):** with TLS fixed, the layer rejects pagination outright — any `resultOffset`/`resultRecordCount` → `400 "Pagination is not supported."` — while `ArcGISClient.queryPage` always sends them. Without pagination, queries (attribute or spatial, point or envelope, `f=json`/`geojson`, with/without `SHAPE.STArea()`, browser or plain headers) return `400 "Unable to complete operation."`, and the layer-metadata endpoint (`/0?f=json`) returns `500 "json"`. No working `/query` form was found. The layer appears changed/degraded since it was "live verified 2026-05-27".

**⚠️ Likely production impact (separate from this task):** the main pipeline's `MiprAdapter` uses the same `ArcGISClient` + same layer + pagination, so **production MIPR parcel ingestion may be broken too**. Worth checking.

### 2. Ownership — not started
`owned_by_sa_properties` needs an **owner-of-record** source; none is connected. Court filings (3:25-cv-01475; appellate KLAN202300840, TA2026AP00133/139, KLAN201900448) confirm S.A. Properties, Inc. as an Alonso family real-estate entity but do **not** list stores — leads only, never a `yes`. Fastest unlock: **Regrid** API (`GET /api/v2/parcels/owner` for "S A PROPERTIES" variants), which also supplies lot area (`ll_gisacre`) — i.e. one credential closes **both** blocked columns and routes around the broken MIPR layer. Alternatives: MI CRIM account (authoritative tax roll), Registro de la Propiedad (Karibe) for title.

## Open items / next steps
1. **Imagery-verify** footprints over Esri World Imagery, priority: MS-03, MS-14 (oversized), and all `contains_point` rows. Fix or hand-digitize bad matches.
2. **MS-12 San Germán:** geocode the relocated Carr. 362 Km 0.5, Bo. Guamá store (Places returned the old Av. Ángel Casto Pérez site); measure from imagery.
3. **MS-09 Balboa:** re-run `--only=MS-09` (Overpass timed out).
4. **Lot + ownership:** obtain a Regrid token (or MI CRIM) → fill `lot_area_*`, `owner_of_record`, `owned_by_sa_properties`, `ownership_source`, `ownership_as_of`.
5. **Confirm MS-08** is the Guanajibo/Carr.#2 store vs Balboa (Google returned a different street).
