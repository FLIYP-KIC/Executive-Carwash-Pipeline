export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      auction_events: {
        Row: {
          auction_date: string | null
          auction_type: string
          details_text: string | null
          detected_at: string
          id: number
          match_confidence: number | null
          matched_catastro: string | null
          minimum_bid: number | null
          raw: Json
          source: string
          source_url: string
          status: string
        }
        Insert: {
          auction_date?: string | null
          auction_type: string
          details_text?: string | null
          detected_at?: string
          id?: number
          match_confidence?: number | null
          matched_catastro?: string | null
          minimum_bid?: number | null
          raw: Json
          source: string
          source_url: string
          status: string
        }
        Update: {
          auction_date?: string | null
          auction_type?: string
          details_text?: string | null
          detected_at?: string
          id?: number
          match_confidence?: number | null
          matched_catastro?: string | null
          minimum_bid?: number | null
          raw?: Json
          source?: string
          source_url?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "auction_events_matched_catastro_parcels_catastro_fk"
            columns: ["matched_catastro"]
            isOneToOne: false
            referencedRelation: "parcels"
            referencedColumns: ["catastro"]
          },
        ]
      }
      census_blockgroups: {
        Row: {
          acs_vintage: string | null
          business_count: number | null
          geoid: string
          geom: unknown
          households: number | null
          jobs_count: number | null
          last_updated_at: string
          median_hh_income: number | null
          municipio_code: string
          pop_age_25_74: number | null
          pop_age_55_74: number | null
          population: number | null
          vehicles_per_hh: number | null
          vehicles_total: number | null
        }
        Insert: {
          acs_vintage?: string | null
          business_count?: number | null
          geoid: string
          geom: unknown
          households?: number | null
          jobs_count?: number | null
          last_updated_at?: string
          median_hh_income?: number | null
          municipio_code: string
          pop_age_25_74?: number | null
          pop_age_55_74?: number | null
          population?: number | null
          vehicles_per_hh?: number | null
          vehicles_total?: number | null
        }
        Update: {
          acs_vintage?: string | null
          business_count?: number | null
          geoid?: string
          geom?: unknown
          households?: number | null
          jobs_count?: number | null
          last_updated_at?: string
          median_hh_income?: number | null
          municipio_code?: string
          pop_age_25_74?: number | null
          pop_age_55_74?: number | null
          population?: number | null
          vehicles_per_hh?: number | null
          vehicles_total?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "census_blockgroups_municipio_code_municipios_code_fk"
            columns: ["municipio_code"]
            isOneToOne: false
            referencedRelation: "municipios"
            referencedColumns: ["code"]
          },
        ]
      }
      change_log: {
        Row: {
          catastro: string | null
          change_type: string
          delta_summary: string | null
          detected_at: string
          field_name: string | null
          id: number
          new_value: Json | null
          old_value: Json | null
          scrape_run_id: number | null
        }
        Insert: {
          catastro?: string | null
          change_type: string
          delta_summary?: string | null
          detected_at?: string
          field_name?: string | null
          id?: number
          new_value?: Json | null
          old_value?: Json | null
          scrape_run_id?: number | null
        }
        Update: {
          catastro?: string | null
          change_type?: string
          delta_summary?: string | null
          detected_at?: string
          field_name?: string | null
          id?: number
          new_value?: Json | null
          old_value?: Json | null
          scrape_run_id?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "change_log_catastro_parcels_catastro_fk"
            columns: ["catastro"]
            isOneToOne: false
            referencedRelation: "parcels"
            referencedColumns: ["catastro"]
          },
          {
            foreignKeyName: "change_log_scrape_run_id_scrape_runs_id_fk"
            columns: ["scrape_run_id"]
            isOneToOne: false
            referencedRelation: "scrape_runs"
            referencedColumns: ["id"]
          },
        ]
      }
      competitors: {
        Row: {
          address: string | null
          first_seen_at: string
          id: number
          last_seen_at: string
          location: unknown
          name: string
          rating: number | null
          rating_count: number | null
          raw: Json
          source: string
          source_id: string
          type: string
        }
        Insert: {
          address?: string | null
          first_seen_at?: string
          id?: number
          last_seen_at?: string
          location: unknown
          name: string
          rating?: number | null
          rating_count?: number | null
          raw: Json
          source: string
          source_id: string
          type: string
        }
        Update: {
          address?: string | null
          first_seen_at?: string
          id?: number
          last_seen_at?: string
          location?: unknown
          name?: string
          rating?: number | null
          rating_count?: number | null
          raw?: Json
          source?: string
          source_id?: string
          type?: string
        }
        Relationships: []
      }
      dd_stages: {
        Row: {
          assigned_to: string | null
          catastro: string
          entered_at: string
          exited_at: string | null
          id: number
          notes: string | null
          stage: string
        }
        Insert: {
          assigned_to?: string | null
          catastro: string
          entered_at?: string
          exited_at?: string | null
          id?: number
          notes?: string | null
          stage: string
        }
        Update: {
          assigned_to?: string | null
          catastro?: string
          entered_at?: string
          exited_at?: string | null
          id?: number
          notes?: string | null
          stage?: string
        }
        Relationships: [
          {
            foreignKeyName: "dd_stages_catastro_parcels_catastro_fk"
            columns: ["catastro"]
            isOneToOne: false
            referencedRelation: "parcels"
            referencedColumns: ["catastro"]
          },
        ]
      }
      listings: {
        Row: {
          area_m2_listed: number | null
          asking_price: number | null
          broker_name: string | null
          broker_phone: string | null
          first_seen_at: string
          id: number
          last_seen_at: string
          listing_address: string | null
          listing_status: string
          listing_title: string | null
          match_confidence: number | null
          matched_catastro: string | null
          price_per_m2: number | null
          raw: Json
          source: string
          source_id: string
          source_url: string
        }
        Insert: {
          area_m2_listed?: number | null
          asking_price?: number | null
          broker_name?: string | null
          broker_phone?: string | null
          first_seen_at?: string
          id?: number
          last_seen_at?: string
          listing_address?: string | null
          listing_status: string
          listing_title?: string | null
          match_confidence?: number | null
          matched_catastro?: string | null
          price_per_m2?: number | null
          raw: Json
          source: string
          source_id: string
          source_url: string
        }
        Update: {
          area_m2_listed?: number | null
          asking_price?: number | null
          broker_name?: string | null
          broker_phone?: string | null
          first_seen_at?: string
          id?: number
          last_seen_at?: string
          listing_address?: string | null
          listing_status?: string
          listing_title?: string | null
          match_confidence?: number | null
          matched_catastro?: string | null
          price_per_m2?: number | null
          raw?: Json
          source?: string
          source_id?: string
          source_url?: string
        }
        Relationships: [
          {
            foreignKeyName: "listings_matched_catastro_parcels_catastro_fk"
            columns: ["matched_catastro"]
            isOneToOne: false
            referencedRelation: "parcels"
            referencedColumns: ["catastro"]
          },
        ]
      }
      municipio_rollups: {
        Row: {
          aadt_max_corridor: number | null
          aadt_max_corridor_name: string | null
          attractiveness_score: number | null
          competitor_count: number | null
          competitors_per_10k_pop: number | null
          computed_at: string
          median_assessed_per_m2: number | null
          median_composite_score: number | null
          median_hh_income_avg: number | null
          municipio_code: string
          pct_lot_tier_generous: number | null
          pct_lot_tier_standard: number | null
          pct_lot_tier_tight: number | null
          pop_3mi_avg: number | null
          scoring_version: string
          top_composite_score: number | null
          viable_parcel_count: number
        }
        Insert: {
          aadt_max_corridor?: number | null
          aadt_max_corridor_name?: string | null
          attractiveness_score?: number | null
          competitor_count?: number | null
          competitors_per_10k_pop?: number | null
          computed_at?: string
          median_assessed_per_m2?: number | null
          median_composite_score?: number | null
          median_hh_income_avg?: number | null
          municipio_code: string
          pct_lot_tier_generous?: number | null
          pct_lot_tier_standard?: number | null
          pct_lot_tier_tight?: number | null
          pop_3mi_avg?: number | null
          scoring_version: string
          top_composite_score?: number | null
          viable_parcel_count: number
        }
        Update: {
          aadt_max_corridor?: number | null
          aadt_max_corridor_name?: string | null
          attractiveness_score?: number | null
          competitor_count?: number | null
          competitors_per_10k_pop?: number | null
          computed_at?: string
          median_assessed_per_m2?: number | null
          median_composite_score?: number | null
          median_hh_income_avg?: number | null
          municipio_code?: string
          pct_lot_tier_generous?: number | null
          pct_lot_tier_standard?: number | null
          pct_lot_tier_tight?: number | null
          pop_3mi_avg?: number | null
          scoring_version?: string
          top_composite_score?: number | null
          viable_parcel_count?: number
        }
        Relationships: [
          {
            foreignKeyName: "municipio_rollups_municipio_code_municipios_code_fk"
            columns: ["municipio_code"]
            isOneToOne: false
            referencedRelation: "municipios"
            referencedColumns: ["code"]
          },
        ]
      }
      municipios: {
        Row: {
          bbox: unknown
          centroid: unknown
          code: string
          fips_code: string
          name: string
          priority_tier: string
          search_radius_m: number
        }
        Insert: {
          bbox: unknown
          centroid: unknown
          code: string
          fips_code: string
          name: string
          priority_tier: string
          search_radius_m?: number
        }
        Update: {
          bbox?: unknown
          centroid?: unknown
          code?: string
          fips_code?: string
          name?: string
          priority_tier?: string
          search_radius_m?: number
        }
        Relationships: []
      }
      osm_buildings: {
        Row: {
          fetched_at: string
          geom: unknown
          id: number
          municipio_code: string
          osm_id: string
          tags: Json
        }
        Insert: {
          fetched_at?: string
          geom: unknown
          id?: number
          municipio_code: string
          osm_id: string
          tags: Json
        }
        Update: {
          fetched_at?: string
          geom?: unknown
          id?: number
          municipio_code?: string
          osm_id?: string
          tags?: Json
        }
        Relationships: []
      }
      parcel_notes: {
        Row: {
          author: string
          body: string
          catastro: string
          created_at: string
          id: number
          updated_at: string
        }
        Insert: {
          author: string
          body: string
          catastro: string
          created_at?: string
          id?: number
          updated_at?: string
        }
        Update: {
          author?: string
          body?: string
          catastro?: string
          created_at?: string
          id?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "parcel_notes_catastro_parcels_catastro_fk"
            columns: ["catastro"]
            isOneToOne: false
            referencedRelation: "parcels"
            referencedColumns: ["catastro"]
          },
        ]
      }
      parcel_occupancy: {
        Row: {
          building_count: number | null
          building_coverage_pct: number | null
          catastro: string
          computed_at: string | null
          confidence: number | null
          evidence: Json | null
          has_nearby_business: boolean | null
          largest_building_m2: number | null
          occupancy_status: string | null
          osm_building_data_available: boolean
          override_at: string | null
          override_by: string | null
          override_note: string | null
          override_status: string | null
        }
        Insert: {
          building_count?: number | null
          building_coverage_pct?: number | null
          catastro: string
          computed_at?: string | null
          confidence?: number | null
          evidence?: Json | null
          has_nearby_business?: boolean | null
          largest_building_m2?: number | null
          occupancy_status?: string | null
          osm_building_data_available?: boolean
          override_at?: string | null
          override_by?: string | null
          override_note?: string | null
          override_status?: string | null
        }
        Update: {
          building_count?: number | null
          building_coverage_pct?: number | null
          catastro?: string
          computed_at?: string | null
          confidence?: number | null
          evidence?: Json | null
          has_nearby_business?: boolean | null
          largest_building_m2?: number | null
          occupancy_status?: string | null
          osm_building_data_available?: boolean
          override_at?: string | null
          override_by?: string | null
          override_note?: string | null
          override_status?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "parcel_occupancy_catastro_fkey"
            columns: ["catastro"]
            isOneToOne: true
            referencedRelation: "parcels"
            referencedColumns: ["catastro"]
          },
        ]
      }
      parcel_tags: {
        Row: {
          added_at: string
          added_by: string
          catastro: string
          tag: string
        }
        Insert: {
          added_at?: string
          added_by: string
          catastro: string
          tag: string
        }
        Update: {
          added_at?: string
          added_by?: string
          catastro?: string
          tag?: string
        }
        Relationships: [
          {
            foreignKeyName: "parcel_tags_catastro_parcels_catastro_fk"
            columns: ["catastro"]
            isOneToOne: false
            referencedRelation: "parcels"
            referencedColumns: ["catastro"]
          },
        ]
      }
      parcels: {
        Row: {
          address_street: string | null
          area_acres: number | null
          area_m2: number
          assessed_per_m2: number | null
          assessed_value: number | null
          catastro: string
          centroid: unknown
          first_seen_at: string
          geom: unknown
          is_active: boolean
          last_crim_sync_at: string | null
          last_mipr_sync_at: string
          lot_tier: string
          municipio_code: string
          owner_name: string | null
          owner_type: string | null
          tax_status: string | null
          zoning_code: string
          zoning_source: string
        }
        Insert: {
          address_street?: string | null
          area_acres?: number | null
          area_m2: number
          assessed_per_m2?: number | null
          assessed_value?: number | null
          catastro: string
          centroid: unknown
          first_seen_at?: string
          geom: unknown
          is_active?: boolean
          last_crim_sync_at?: string | null
          last_mipr_sync_at: string
          lot_tier: string
          municipio_code: string
          owner_name?: string | null
          owner_type?: string | null
          tax_status?: string | null
          zoning_code: string
          zoning_source: string
        }
        Update: {
          address_street?: string | null
          area_acres?: number | null
          area_m2?: number
          assessed_per_m2?: number | null
          assessed_value?: number | null
          catastro?: string
          centroid?: unknown
          first_seen_at?: string
          geom?: unknown
          is_active?: boolean
          last_crim_sync_at?: string | null
          last_mipr_sync_at?: string
          lot_tier?: string
          municipio_code?: string
          owner_name?: string | null
          owner_type?: string | null
          tax_status?: string | null
          zoning_code?: string
          zoning_source?: string
        }
        Relationships: [
          {
            foreignKeyName: "parcels_municipio_code_municipios_code_fk"
            columns: ["municipio_code"]
            isOneToOne: false
            referencedRelation: "municipios"
            referencedColumns: ["code"]
          },
        ]
      }
      pot_rules: {
        Row: {
          extracted_at: string
          id: number
          municipio_code: string
          rule_text: string
          rule_type: string
          source_id: number | null
          zone_geom: unknown
        }
        Insert: {
          extracted_at?: string
          id?: number
          municipio_code: string
          rule_text: string
          rule_type: string
          source_id?: number | null
          zone_geom?: unknown
        }
        Update: {
          extracted_at?: string
          id?: number
          municipio_code?: string
          rule_text?: string
          rule_type?: string
          source_id?: number | null
          zone_geom?: unknown
        }
        Relationships: [
          {
            foreignKeyName: "pot_rules_municipio_code_municipios_code_fk"
            columns: ["municipio_code"]
            isOneToOne: false
            referencedRelation: "municipios"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "pot_rules_source_id_pot_sources_id_fk"
            columns: ["source_id"]
            isOneToOne: false
            referencedRelation: "pot_sources"
            referencedColumns: ["id"]
          },
        ]
      }
      pot_sources: {
        Row: {
          content_hash: string | null
          id: number
          is_active: boolean
          last_changed_at: string | null
          last_fetched_at: string | null
          municipio_code: string
          source_type: string
          url: string
        }
        Insert: {
          content_hash?: string | null
          id?: number
          is_active?: boolean
          last_changed_at?: string | null
          last_fetched_at?: string | null
          municipio_code: string
          source_type: string
          url: string
        }
        Update: {
          content_hash?: string | null
          id?: number
          is_active?: boolean
          last_changed_at?: string | null
          last_fetched_at?: string | null
          municipio_code?: string
          source_type?: string
          url?: string
        }
        Relationships: [
          {
            foreignKeyName: "pot_sources_municipio_code_municipios_code_fk"
            columns: ["municipio_code"]
            isOneToOne: false
            referencedRelation: "municipios"
            referencedColumns: ["code"]
          },
        ]
      }
      scores: {
        Row: {
          availability_score: number
          catastro: string
          competition_score: number
          composite_score: number
          demographics_score: number
          distance_to_road_m: number | null
          has_active_listing: boolean
          id: number
          is_tax_delinquent: boolean
          listing_count: number
          lot_score: number
          lowest_asking_price: number | null
          median_hh_income: number | null
          modern_express_2mi: number
          nearest_highway: string | null
          nearest_wash_id: number | null
          nearest_wash_m: number | null
          nearest_wash_type: string | null
          next_auction_date: string | null
          pct_age_25_74: number | null
          pct_age_55_74: number | null
          pop_3mi: number | null
          scored_at: string
          scoring_version: string
          traffic_aadt_max: number | null
          traffic_score: number
          vehicles_per_hh: number | null
        }
        Insert: {
          availability_score: number
          catastro: string
          competition_score: number
          composite_score: number
          demographics_score: number
          distance_to_road_m?: number | null
          has_active_listing?: boolean
          id?: number
          is_tax_delinquent?: boolean
          listing_count?: number
          lot_score: number
          lowest_asking_price?: number | null
          median_hh_income?: number | null
          modern_express_2mi: number
          nearest_highway?: string | null
          nearest_wash_id?: number | null
          nearest_wash_m?: number | null
          nearest_wash_type?: string | null
          next_auction_date?: string | null
          pct_age_25_74?: number | null
          pct_age_55_74?: number | null
          pop_3mi?: number | null
          scored_at?: string
          scoring_version: string
          traffic_aadt_max?: number | null
          traffic_score: number
          vehicles_per_hh?: number | null
        }
        Update: {
          availability_score?: number
          catastro?: string
          competition_score?: number
          composite_score?: number
          demographics_score?: number
          distance_to_road_m?: number | null
          has_active_listing?: boolean
          id?: number
          is_tax_delinquent?: boolean
          listing_count?: number
          lot_score?: number
          lowest_asking_price?: number | null
          median_hh_income?: number | null
          modern_express_2mi?: number
          nearest_highway?: string | null
          nearest_wash_id?: number | null
          nearest_wash_m?: number | null
          nearest_wash_type?: string | null
          next_auction_date?: string | null
          pct_age_25_74?: number | null
          pct_age_55_74?: number | null
          pop_3mi?: number | null
          scored_at?: string
          scoring_version?: string
          traffic_aadt_max?: number | null
          traffic_score?: number
          vehicles_per_hh?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "scores_catastro_parcels_catastro_fk"
            columns: ["catastro"]
            isOneToOne: false
            referencedRelation: "parcels"
            referencedColumns: ["catastro"]
          },
        ]
      }
      scrape_runs: {
        Row: {
          error_summary: string | null
          finished_at: string | null
          id: number
          pipeline_name: string
          records_added: number | null
          records_changed: number | null
          records_failed: number | null
          records_in: number | null
          started_at: string
          status: string
          trigger_run_id: string | null
        }
        Insert: {
          error_summary?: string | null
          finished_at?: string | null
          id?: number
          pipeline_name: string
          records_added?: number | null
          records_changed?: number | null
          records_failed?: number | null
          records_in?: number | null
          started_at: string
          status: string
          trigger_run_id?: string | null
        }
        Update: {
          error_summary?: string | null
          finished_at?: string | null
          id?: number
          pipeline_name?: string
          records_added?: number | null
          records_changed?: number | null
          records_failed?: number | null
          records_in?: number | null
          started_at?: string
          status?: string
          trigger_run_id?: string | null
        }
        Relationships: []
      }
      team_members: {
        Row: {
          added_at: string
          display_name: string
          email: string
          is_active: boolean
          last_login_at: string | null
          role: string
        }
        Insert: {
          added_at?: string
          display_name: string
          email: string
          is_active?: boolean
          last_login_at?: string | null
          role?: string
        }
        Update: {
          added_at?: string
          display_name?: string
          email?: string
          is_active?: boolean
          last_login_at?: string | null
          role?: string
        }
        Relationships: []
      }
      traffic_segments: {
        Row: {
          aadt: number | null
          aadt_year: number | null
          geom: unknown
          id: number
          imported_at: string
          road_class: string | null
          road_name: string
          segment_name: string | null
          source: string
        }
        Insert: {
          aadt?: number | null
          aadt_year?: number | null
          geom: unknown
          id?: number
          imported_at?: string
          road_class?: string | null
          road_name: string
          segment_name?: string | null
          source: string
        }
        Update: {
          aadt?: number | null
          aadt_year?: number | null
          geom?: unknown
          id?: number
          imported_at?: string
          road_class?: string | null
          road_name?: string
          segment_name?: string | null
          source?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      activity_feed: {
        Args: { p_limit?: number }
        Returns: {
          actor: string
          catastro: string
          kind: string
          summary: string
          ts: string
        }[]
      }
      competitors_geojson: { Args: { p_bbox_only?: boolean }; Returns: Json }
      latest_rollups: {
        Args: never
        Returns: {
          aadt_max_corridor: number
          aadt_max_corridor_name: string
          attractiveness_score: number
          competitor_count: number
          competitors_per_10k_pop: number
          computed_at: string
          median_assessed_per_m2: number
          median_composite_score: number
          median_hh_income_avg: number
          municipio_code: string
          name: string
          pop_3mi_avg: number
          priority_tier: string
          scoring_version: string
          top_composite_score: number
          viable_parcel_count: number
        }[]
      }
      parcel_building_stats: {
        Args: { p_municipio: string }
        Returns: {
          building_count: number
          catastro: string
          coverage_pct: number
          largest_building_m2: number
        }[]
      }
      parcel_detail: { Args: { p_catastro: string }; Returns: Json }
      parcels_geojson: {
        Args: {
          p_has_listing?: boolean
          p_hide_developed?: boolean
          p_lot_tiers?: string[]
          p_max_composite?: number
          p_min_composite?: number
          p_municipios?: string[]
          p_tax_delinquent?: boolean
          p_zoning?: string[]
        }
        Returns: Json
      }
      scrape_runs_summary: {
        Args: never
        Returns: {
          age_hours: number
          finished_at: string
          pipeline_name: string
          records_changed: number
          records_failed: number
          records_in: number
          started_at: string
          status: string
        }[]
      }
      traffic_geojson: { Args: never; Returns: Json }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const
