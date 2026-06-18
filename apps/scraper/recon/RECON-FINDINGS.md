# Phase 0 Recon — Findings (verified from fixtures)

**Run:** 2026-06-18, from a residential IP with self-hosted FireCrawl (`localhost:3002`).
**Method:** one raw `fetch` + one FireCrawl render per source; fixtures saved under `apps/scraper/fixtures/<key>/`.
**Note:** the per-source `*.md` cards are the *raw auto-classifier* first pass. The verdicts below are **corrected after inspecting the captured HTML** and are authoritative for Phase 1.

## Per-source

### Zillow PR — REACHABLE, server-HTML → **S1** ✅ (recommend PROMOTE to Wave 1)
- `raw.html` = 849 KB. `<title>` = "Puerto Rico Land & Lots For Sale - **1190 Listings** | Zillow".
- 9 `id^=zpid_` cards in the initial HTML; **159 price strings** (listing data embedded in the page / a Next.js data blob).
- **Overturns the spec assumption** ("thin PR coverage / Wave 3"): Zillow shows ~1190 PR land listings, server-rendered, reachable from the residential IP.
- Caveats: Zillow rotates anti-bot aggressively — sustained scraping is riskier than this single recon hit; prefer extracting the embedded JSON over brittle DOM; keep request rate low.
- Next: locate the embedded `__NEXT_DATA__` (or equivalent) JSON / confirm the listing-card selector; confirm pagination.

### Clasificados Online — REACHABLE, server-HTML → **S1** ✅ (Wave 1)
- `raw.html` = 57 KB of real markup (6 tables, 39 rows, 88 anchors), "Venta" present. **NOT blocked.**
- The probed URL (`UDRealEstateNNSearch.asp`) appears to be the search **form** page, not a results list (0 detail anchors, 0 prices matched).
- Auto-verdict "blocked_or_login" was **WRONG** — classifier limitation (0 probe-cards ≠ blocked).
- Next: find the actual **results** URL (submit the search / locate the results endpoint), then derive selectors.

### Crexi — BLOCKED (Cloudflare) → **S2 + stealth** (Wave 2)
- Plain fetch = HTTP 403. FireCrawl render = 6.5 KB, no recognizable listing content.
- **KEY FINDING:** vanilla FireCrawl (headless Chromium) is fingerprinted/blocked by Cloudflare **even from the residential IP**. SPA/protected sources need real stealth (`playwright-extra` + stealth plugin), not vanilla FireCrawl.
- Next (Phase 3): playwright-stealth session; capture the `api.crexi.com` XHR/JSON.

### Red Atlas — empty-body SPA → **S2** (Wave 2)
- `raw.html` = a JS redirect to `/lander?operation=sale`; `rendered.html` = `<div id="root"></div>` (empty React shell).
- Pure client-rendered SPA; data loads via XHR after mount.
- Next (Phase 3): playwright-stealth on `/lander`; capture the XHR/API JSON. In parallel, ask Red Atlas for trial/partner API access.

### Facebook Marketplace — login-gated → **S3** (Wave 4)
- Anon fetch = HTTP 400; render = 3.3 KB wall. As expected.
- Operator has a **dedicated (non-personal) FB account** available for the authenticated session.
- Next (Phase 4): playwright-stealth with a persistent logged-in profile; periodic cookie refresh.

## Cross-cutting findings
1. **FireCrawl (vanilla headless) is blocked by Cloudflare even on a residential IP** (Crexi). → Phases 3–4 must use `playwright-extra` + stealth for SPA/protected sources. FireCrawl remains fine for plain server-HTML (Clasificados, Zillow).
2. **Zillow PR land coverage is strong (~1190), not thin** → re-prioritize upward.
3. **Classifier limitation:** treats "0 probe-cards" as `blocked_or_login`; it should also weigh raw-HTML size and known block signals (Cloudflare/PerimeterX) before concluding "blocked." Optional harness improvement.

## Revised rollout recommendation
- **Wave 1** (S1, server-HTML, easiest): **Zillow**, **Clasificados**, broker sites.
- **Wave 2** (S2 + stealth, hard): Crexi, Red Atlas.
- **Wave 4** (S3, authenticated): FB Marketplace.

Broker sites for Wave 1 are still to be chosen (open question for the operator).
