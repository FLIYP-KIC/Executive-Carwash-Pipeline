/**
 * CrimAdapter — parses CRIM property data from an HTML consultation page.
 *
 * ⚠️  DECOMMISSIONED SOURCE (as of 2026-05-28)
 * The legacy emaps.crimpr.net HTML consultation system is offline.
 * The replacement (catastro.crimpr.net) is an ArcGIS Enterprise portal
 * that requires authenticated REST access.
 *
 * Until CRIM portal credentials are configured (CRIM_PORTAL_USERNAME /
 * CRIM_PORTAL_PASSWORD in .env), fetchParcel() returns null immediately
 * for any known-dead base URL and logs a one-time warning.
 *
 * To re-enable: supply a working base URL in CRIM_CONSULTATION_URL and
 * update this adapter to use the ArcGIS token-auth flow (same pattern as
 * ArcGISClient).  All parsing helpers below remain intact and tested.
 */
import { parse, type HTMLElement } from "node-html-parser";
import type { FireCrawlClient } from "./firecrawl-client";
import type { OwnerType, TaxStatus } from "@cw/types";

export interface CrimParcelData {
  catastro: string;
  ownerName: string | null;
  ownerType: OwnerType;
  assessedValue: number | null;
  taxStatus: TaxStatus;
  addressStreet: string | null;
}

const CORPORATE_KEYWORDS = [
  "LLC",
  "INC",
  "CORP",
  "S.A.",
  "S.E.",
  "HOLDINGS",
  "GROUP",
  "TRUST",
  "PARTNERS",
  "ENTERPRISES",
];

const GOVERNMENT_KEYWORDS = [
  "ESTADO LIBRE ASOCIADO",
  "MUNICIPIO DE",
  "GOBIERNO",
  "AUTORIDAD",
  "FIDEICOMISO",
];

function classifyOwnerType(name: string | null): OwnerType {
  if (!name) return "unknown";
  const upper = name.toUpperCase();
  if (GOVERNMENT_KEYWORDS.some((k) => upper.includes(k))) return "government";
  if (CORPORATE_KEYWORDS.some((k) => upper.includes(k))) return "corporate";
  if (upper.includes("FIDEICOMISO") || upper.includes("TRUST")) return "trust";
  return "individual";
}

function parseAssessedValue(raw: string | null): number | null {
  if (!raw) return null;
  const cleaned = raw.replace(/[^0-9.]/g, "");
  if (!cleaned) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

function parseTaxStatus(raw: string | null): TaxStatus {
  if (!raw) return "unknown";
  const upper = raw.toUpperCase();
  if (upper.includes("AL DÍA") || upper.includes("AL DIA")) return "current";
  if (upper.includes("MOROSO") || upper.includes("DELINCUENTE"))
    return "delinquent";
  if (upper.includes("EXENTO")) return "exempt";
  return "unknown";
}

function readRow(table: HTMLElement, label: string): string | null {
  const rows = table.querySelectorAll("tr");
  for (const row of rows) {
    const cells = row.querySelectorAll("td");
    if (cells.length < 2) continue;
    const head = cells[0].text.trim().toLowerCase();
    if (head.startsWith(label.toLowerCase())) {
      return cells[1].text.trim();
    }
  }
  return null;
}

/**
 * Hostnames whose CRIM consultation service is known to be decommissioned.
 * fetchParcel() returns null immediately for these without hitting FireCrawl.
 */
const KNOWN_DEAD_HOSTNAMES = new Set([
  "emaps.crimpr.net",   // legacy HTML portal — offline as of 2026
  "satasgis.crimpr.net", // offline
  "consultas.crimpr.net", // offline
]);

export class CrimAdapter {
  private decommissionedWarned = false;

  constructor(
    private readonly firecrawl: FireCrawlClient,
    private readonly baseUrl: string
  ) {}

  async fetchParcel(catastro: string): Promise<CrimParcelData | null> {
    try {
      const { hostname } = new URL(this.baseUrl);
      if (KNOWN_DEAD_HOSTNAMES.has(hostname)) {
        if (!this.decommissionedWarned) {
          console.warn(
            `[CrimAdapter] CRIM consultation endpoint is decommissioned ` +
              `(${hostname}). Returning null — CRIM fields will be empty. ` +
              `To re-enable: set CRIM_CONSULTATION_URL to a live endpoint ` +
              `and update this adapter to use ArcGIS token-auth.`
          );
          this.decommissionedWarned = true;
        }
        return null;
      }
    } catch {
      // baseUrl not parseable — fall through to normal scrape path
    }

    const url = `${this.baseUrl}?catastro=${encodeURIComponent(catastro)}`;
    const result = await this.firecrawl.scrape(url, {
      formats: ["html"],
      waitFor: 2000,
    });

    if (!result.html) return null;
    const root = parse(result.html);
    const table = root.querySelector("#propiedadInfo");
    if (!table) return null;

    const ownerName = readRow(table, "Dueño");
    const assessedRaw = readRow(table, "Valor Tasado");
    const taxRaw = readRow(table, "Estado Tributario");
    const address = readRow(table, "Dirección");

    return {
      catastro,
      ownerName,
      ownerType: classifyOwnerType(ownerName),
      assessedValue: parseAssessedValue(assessedRaw),
      taxStatus: parseTaxStatus(taxRaw),
      addressStreet: address,
    };
  }
}
