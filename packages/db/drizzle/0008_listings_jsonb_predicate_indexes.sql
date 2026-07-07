-- Listings jsonb-predicate indexes — index support for the two weekly listings
-- queries that were sequential-scanning on jsonb existence checks (phase 1c group C review).
-- Apply via Supabase MCP.
--
-- Predicate form is load-bearing: a partial-index predicate must be the *same*
-- expression node the query emits or the planner won't match it. scrape.clasificados
-- filters `jsonb_exists(raw, 'detailFetchedAt')` (function form), so the partial
-- predicate uses jsonb_exists too — an operator-form `raw ? 'detailFetchedAt'`
-- predicate is a different node and would leave the index unused. (A jsonb_path_ops
-- GIN index is not an option either: that opclass supports @>/@?/@@ but not the ?
-- key-existence operator.) `listings` is tiny (~1.2k rows), so plain CREATE INDEX
-- locks only momentarily; CONCURRENTLY is unnecessary.

-- scrape.clasificados weekly:
--   SELECT DISTINCT source_id
--   WHERE source = 'clasificados' AND jsonb_exists(raw, 'detailFetchedAt')
-- Covering (source, source_id) over only the detail-enriched rows → index-only distinct scan.
CREATE INDEX IF NOT EXISTS "listings_clasificados_detail_idx"
  ON "listings" ("source", "source_id")
  WHERE jsonb_exists("raw", 'detailFetchedAt');

-- match.listing-to-parcel weekly:
--   WHERE matched_catastro IS NULL AND listing_status = 'active'
--         AND (listing_address IS NOT NULL OR jsonb_exists(raw, 'lat'))
-- Partial index holds only the unmatched backlog (shrinks as matches land); the
-- address/coords OR branch stays a cheap filter over that small set.
CREATE INDEX IF NOT EXISTS "listings_unmatched_active_idx"
  ON "listings" ("listing_status")
  WHERE "matched_catastro" IS NULL;
