export type LotTier = "tight" | "standard" | "generous" | "oversized";

export type TaxStatus = "current" | "delinquent" | "exempt" | "unknown";

export type OwnerType =
  | "individual"
  | "corporate"
  | "government"
  | "trust"
  | "unknown";

export type ZoningSource = "MIPR" | "POT_OVERRIDE";

export type ScrapeRunStatus = "running" | "success" | "partial" | "failed";

export type ChangeType =
  | "new_parcel"
  | "price_change"
  | "owner_change"
  | "zoning_change"
  | "tax_status_change"
  | "score_change";

export type CompetitorType =
  | "modern_express"
  | "self_serve"
  | "full_service"
  | "unknown";

export type ListingStatus = "active" | "pending" | "sold" | "expired";

export type AuctionType = "tax_sale" | "foreclosure" | "gov_surplus";

export type AuctionStatus = "upcoming" | "completed" | "cancelled";

export type DdStage =
  | "identified"
  | "initial_screening"
  | "site_visit"
  | "property_diligence"
  | "owner_contact"
  | "loi_sent"
  | "under_contract"
  | "closed"
  | "rejected";

export type TeamRole = "analyst" | "admin";
