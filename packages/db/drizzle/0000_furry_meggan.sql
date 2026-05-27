CREATE TABLE IF NOT EXISTS "municipios" (
	"code" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"fips_code" text NOT NULL,
	"priority_tier" text NOT NULL,
	"centroid" geometry(Point, 4326) NOT NULL,
	"bbox" geometry(Polygon, 4326) NOT NULL,
	"search_radius_m" integer DEFAULT 8000 NOT NULL,
	CONSTRAINT "municipios_fips_code_unique" UNIQUE("fips_code")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "team_members" (
	"email" text PRIMARY KEY NOT NULL,
	"display_name" text NOT NULL,
	"role" text DEFAULT 'analyst' NOT NULL,
	"added_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_login_at" timestamp with time zone,
	"is_active" boolean DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "parcels" (
	"catastro" text PRIMARY KEY NOT NULL,
	"municipio_code" text NOT NULL,
	"geom" geometry(MultiPolygon, 4326) NOT NULL,
	"centroid" geometry(Point, 4326) NOT NULL,
	"area_m2" numeric(12, 2) NOT NULL,
	"area_acres" numeric(8, 4) GENERATED ALWAYS AS ((area_m2 / 4046.8564)) STORED,
	"lot_tier" text NOT NULL,
	"zoning_code" text NOT NULL,
	"zoning_source" text NOT NULL,
	"owner_name" text,
	"owner_type" text,
	"assessed_value" numeric(14, 2),
	"assessed_per_m2" numeric(10, 2) GENERATED ALWAYS AS ((assessed_value / NULLIF(area_m2, 0))) STORED,
	"tax_status" text,
	"address_street" text,
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_mipr_sync_at" timestamp with time zone NOT NULL,
	"last_crim_sync_at" timestamp with time zone,
	"is_active" boolean DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "scores" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"catastro" text NOT NULL,
	"scoring_version" text NOT NULL,
	"lot_score" smallint NOT NULL,
	"traffic_score" smallint NOT NULL,
	"traffic_aadt_max" integer,
	"nearest_highway" text,
	"distance_to_road_m" integer,
	"demographics_score" smallint NOT NULL,
	"pop_3mi" integer,
	"median_hh_income" numeric(10, 2),
	"vehicles_per_hh" numeric(4, 2),
	"pct_age_25_74" numeric(5, 2),
	"pct_age_55_74" numeric(5, 2),
	"competition_score" smallint NOT NULL,
	"nearest_wash_id" bigint,
	"nearest_wash_type" text,
	"nearest_wash_m" integer,
	"modern_express_2mi" smallint NOT NULL,
	"availability_score" smallint NOT NULL,
	"has_active_listing" boolean DEFAULT false NOT NULL,
	"listing_count" smallint DEFAULT 0 NOT NULL,
	"lowest_asking_price" numeric(14, 2),
	"next_auction_date" date,
	"is_tax_delinquent" boolean DEFAULT false NOT NULL,
	"composite_score" smallint NOT NULL,
	"scored_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "competitors" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"source" text NOT NULL,
	"source_id" text NOT NULL,
	"name" text NOT NULL,
	"type" text NOT NULL,
	"location" geometry(Point, 4326) NOT NULL,
	"address" text,
	"rating" numeric(2, 1),
	"rating_count" integer,
	"raw" jsonb NOT NULL,
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "competitors_source_unique" UNIQUE("source","source_id")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "traffic_segments" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"road_name" text NOT NULL,
	"segment_name" text,
	"geom" geometry(LineString, 4326) NOT NULL,
	"aadt" integer NOT NULL,
	"aadt_year" smallint NOT NULL,
	"source" text NOT NULL,
	"imported_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "census_blockgroups" (
	"geoid" text PRIMARY KEY NOT NULL,
	"municipio_code" text NOT NULL,
	"geom" geometry(MultiPolygon, 4326) NOT NULL,
	"population" integer,
	"households" integer,
	"vehicles_total" integer,
	"vehicles_per_hh" numeric(4, 2) GENERATED ALWAYS AS ((vehicles_total::NUMERIC / NULLIF(households, 0))) STORED,
	"median_hh_income" numeric(10, 2),
	"pop_age_25_74" integer,
	"pop_age_55_74" integer,
	"jobs_count" integer,
	"business_count" integer,
	"acs_vintage" text,
	"last_updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "pot_sources" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"municipio_code" text NOT NULL,
	"url" text NOT NULL,
	"source_type" text NOT NULL,
	"content_hash" text,
	"last_fetched_at" timestamp with time zone,
	"last_changed_at" timestamp with time zone,
	"is_active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "pot_sources_municipio_url_unique" UNIQUE("municipio_code","url")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "pot_rules" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"municipio_code" text NOT NULL,
	"source_id" bigint,
	"rule_type" text NOT NULL,
	"zone_geom" geometry(MultiPolygon, 4326),
	"rule_text" text NOT NULL,
	"extracted_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "listings" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"source" text NOT NULL,
	"source_id" text NOT NULL,
	"source_url" text NOT NULL,
	"matched_catastro" text,
	"match_confidence" numeric(3, 2),
	"asking_price" numeric(14, 2),
	"price_per_m2" numeric(10, 2),
	"listing_title" text,
	"listing_address" text,
	"area_m2_listed" numeric(12, 2),
	"broker_name" text,
	"broker_phone" text,
	"listing_status" text NOT NULL,
	"raw" jsonb NOT NULL,
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "listings_source_unique" UNIQUE("source","source_id")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "auction_events" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"source" text NOT NULL,
	"source_url" text NOT NULL,
	"matched_catastro" text,
	"match_confidence" numeric(3, 2),
	"auction_type" text NOT NULL,
	"auction_date" date,
	"minimum_bid" numeric(14, 2),
	"status" text NOT NULL,
	"details_text" text,
	"raw" jsonb NOT NULL,
	"detected_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "municipio_rollups" (
	"municipio_code" text NOT NULL,
	"scoring_version" text NOT NULL,
	"computed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"viable_parcel_count" integer NOT NULL,
	"median_assessed_per_m2" numeric(10, 2),
	"pct_lot_tier_tight" numeric(5, 2),
	"pct_lot_tier_standard" numeric(5, 2),
	"pct_lot_tier_generous" numeric(5, 2),
	"pop_3mi_avg" integer,
	"median_hh_income_avg" numeric(10, 2),
	"aadt_max_corridor" integer,
	"aadt_max_corridor_name" text,
	"competitor_count" integer,
	"competitors_per_10k_pop" numeric(6, 2),
	"median_composite_score" smallint,
	"top_composite_score" smallint,
	"attractiveness_score" smallint,
	CONSTRAINT "municipio_rollups_municipio_code_scoring_version_computed_at_pk" PRIMARY KEY("municipio_code","scoring_version","computed_at")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "parcel_notes" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"catastro" text NOT NULL,
	"author" text NOT NULL,
	"body" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "parcel_tags" (
	"catastro" text NOT NULL,
	"tag" text NOT NULL,
	"added_by" text NOT NULL,
	"added_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "parcel_tags_catastro_tag_pk" PRIMARY KEY("catastro","tag")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "dd_stages" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"catastro" text NOT NULL,
	"stage" text NOT NULL,
	"entered_at" timestamp with time zone DEFAULT now() NOT NULL,
	"exited_at" timestamp with time zone,
	"assigned_to" text,
	"notes" text,
	CONSTRAINT "dd_stages_unique" UNIQUE("catastro","stage","entered_at")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "change_log" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"catastro" text,
	"change_type" text NOT NULL,
	"field_name" text,
	"old_value" jsonb,
	"new_value" jsonb,
	"delta_summary" text,
	"detected_at" timestamp with time zone DEFAULT now() NOT NULL,
	"scrape_run_id" bigint
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "scrape_runs" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"pipeline_name" text NOT NULL,
	"trigger_run_id" text,
	"started_at" timestamp with time zone NOT NULL,
	"finished_at" timestamp with time zone,
	"status" text NOT NULL,
	"records_in" integer,
	"records_changed" integer,
	"records_added" integer,
	"records_failed" integer,
	"error_summary" text
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "parcels" ADD CONSTRAINT "parcels_municipio_code_municipios_code_fk" FOREIGN KEY ("municipio_code") REFERENCES "public"."municipios"("code") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "scores" ADD CONSTRAINT "scores_catastro_parcels_catastro_fk" FOREIGN KEY ("catastro") REFERENCES "public"."parcels"("catastro") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "census_blockgroups" ADD CONSTRAINT "census_blockgroups_municipio_code_municipios_code_fk" FOREIGN KEY ("municipio_code") REFERENCES "public"."municipios"("code") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "pot_sources" ADD CONSTRAINT "pot_sources_municipio_code_municipios_code_fk" FOREIGN KEY ("municipio_code") REFERENCES "public"."municipios"("code") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "pot_rules" ADD CONSTRAINT "pot_rules_municipio_code_municipios_code_fk" FOREIGN KEY ("municipio_code") REFERENCES "public"."municipios"("code") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "pot_rules" ADD CONSTRAINT "pot_rules_source_id_pot_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."pot_sources"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "listings" ADD CONSTRAINT "listings_matched_catastro_parcels_catastro_fk" FOREIGN KEY ("matched_catastro") REFERENCES "public"."parcels"("catastro") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "auction_events" ADD CONSTRAINT "auction_events_matched_catastro_parcels_catastro_fk" FOREIGN KEY ("matched_catastro") REFERENCES "public"."parcels"("catastro") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "municipio_rollups" ADD CONSTRAINT "municipio_rollups_municipio_code_municipios_code_fk" FOREIGN KEY ("municipio_code") REFERENCES "public"."municipios"("code") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "parcel_notes" ADD CONSTRAINT "parcel_notes_catastro_parcels_catastro_fk" FOREIGN KEY ("catastro") REFERENCES "public"."parcels"("catastro") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "parcel_notes" ADD CONSTRAINT "parcel_notes_author_team_members_email_fk" FOREIGN KEY ("author") REFERENCES "public"."team_members"("email") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "parcel_tags" ADD CONSTRAINT "parcel_tags_catastro_parcels_catastro_fk" FOREIGN KEY ("catastro") REFERENCES "public"."parcels"("catastro") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "parcel_tags" ADD CONSTRAINT "parcel_tags_added_by_team_members_email_fk" FOREIGN KEY ("added_by") REFERENCES "public"."team_members"("email") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "dd_stages" ADD CONSTRAINT "dd_stages_catastro_parcels_catastro_fk" FOREIGN KEY ("catastro") REFERENCES "public"."parcels"("catastro") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "dd_stages" ADD CONSTRAINT "dd_stages_assigned_to_team_members_email_fk" FOREIGN KEY ("assigned_to") REFERENCES "public"."team_members"("email") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "change_log" ADD CONSTRAINT "change_log_catastro_parcels_catastro_fk" FOREIGN KEY ("catastro") REFERENCES "public"."parcels"("catastro") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "change_log" ADD CONSTRAINT "change_log_scrape_run_id_scrape_runs_id_fk" FOREIGN KEY ("scrape_run_id") REFERENCES "public"."scrape_runs"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "municipios_priority_idx" ON "municipios" USING btree ("priority_tier");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "parcels_geom_gix" ON "parcels" USING gist ("geom");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "parcels_centroid_gix" ON "parcels" USING gist ("centroid");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "parcels_municipio_idx" ON "parcels" USING btree ("municipio_code");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "parcels_lot_tier_idx" ON "parcels" USING btree ("lot_tier");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "parcels_zoning_idx" ON "parcels" USING btree ("zoning_code");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "scores_catastro_version_idx" ON "scores" USING btree ("catastro","scoring_version","scored_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "scores_composite_idx" ON "scores" USING btree ("composite_score");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "competitors_location_gix" ON "competitors" USING gist ("location");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "competitors_type_idx" ON "competitors" USING btree ("type");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "traffic_geom_gix" ON "traffic_segments" USING gist ("geom");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "census_geom_gix" ON "census_blockgroups" USING gist ("geom");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "listings_status_idx" ON "listings" USING btree ("listing_status");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "listings_catastro_idx" ON "listings" USING btree ("matched_catastro");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "listings_price_idx" ON "listings" USING btree ("asking_price");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "auction_events_date_idx" ON "auction_events" USING btree ("auction_date");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "auction_events_catastro_idx" ON "auction_events" USING btree ("matched_catastro");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "parcel_notes_catastro_idx" ON "parcel_notes" USING btree ("catastro","created_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "parcel_tags_tag_idx" ON "parcel_tags" USING btree ("tag");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "dd_stages_current_idx" ON "dd_stages" USING btree ("stage");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "change_log_detected_idx" ON "change_log" USING btree ("detected_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "change_log_catastro_idx" ON "change_log" USING btree ("catastro","detected_at");