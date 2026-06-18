// apps/scraper/src/recon/sources.ts
import { z } from "zod";

export const ReconSourceSchema = z.object({
  key: z.string().min(1).regex(/^[a-z0-9_]+$/, "key must be lowercase alphanumeric/underscore"), // MUST match the `listings.source` value used by later adapters
  label: z.string().min(1),
  searchUrl: z.string().url(),
  // Best-guess selectors to PROBE during recon — NOT final. Recon confirms/replaces them.
  cardSelectors: z.array(z.string().min(1)).min(1),
  wave: z.number().int().min(1).max(4),
});

export type ReconSource = z.infer<typeof ReconSourceSchema>;

// URLs are starting points; the recon run confirms/corrects them.
// Broker-site entries (wave 1) are appended in Task 7 once recon picks the highest-volume PR brokerages.
export const RECON_SOURCES: ReconSource[] = [
  {
    key: "clasificados",
    label: "Clasificados Online",
    searchUrl: "https://www.clasificadosonline.com/UDRealEstateNNSearch.asp",
    cardSelectors: ["table[id*='Result'] tr", "tr:has(a[href*='UDProperty'])", ".listing"],
    wave: 1,
  },
  {
    key: "crexi",
    label: "Crexi",
    searchUrl: "https://www.crexi.com/properties?locations[]=Puerto%20Rico&types[]=Land",
    cardSelectors: ["[data-testid='property-tile']", ".property-tile", "a[href*='/properties/']"],
    wave: 2,
  },
  {
    key: "red_atlas",
    label: "Red Atlas",
    searchUrl: "https://www.redatlaspr.com/en/comercial?operation=sale",
    cardSelectors: [".property-card", "[data-property-id]", "a[href*='/propiedad']"],
    wave: 2,
  },
  {
    key: "zillow",
    label: "Zillow PR",
    searchUrl: "https://www.zillow.com/pr/land/",
    cardSelectors: ["article[data-test='property-card']", "[id^='zpid_']", ".list-card"],
    wave: 3,
  },
  {
    key: "fb_marketplace",
    label: "Facebook Marketplace",
    searchUrl: "https://www.facebook.com/marketplace/category/propertyforsale",
    cardSelectors: ["a[href*='/marketplace/item/']", "[data-testid='marketplace_feed_item']"],
    wave: 4,
  },
];

export function validateSources(): ReconSource[] {
  return RECON_SOURCES.map((s) => ReconSourceSchema.parse(s));
}
