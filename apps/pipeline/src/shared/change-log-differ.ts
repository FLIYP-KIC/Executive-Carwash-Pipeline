import type { ChangeType } from "@cw/types";

export interface DiffableParcel {
  catastro: string;
  ownerName?: string | null;
  assessedValue?: string | null;
  taxStatus?: string | null;
  zoningCode?: string;
}

export interface ChangeLogRow {
  catastro: string;
  changeType: ChangeType;
  fieldName: string;
  oldValue: unknown;
  newValue: unknown;
  deltaSummary: string;
  scrapeRunId: bigint | null;
}

interface FieldMap {
  field: keyof DiffableParcel;
  changeType: ChangeType;
  describe: (oldV: unknown, newV: unknown) => string;
}

const TRACKED_FIELDS: FieldMap[] = [
  {
    field: "assessedValue",
    changeType: "price_change",
    describe: (o, n) => `Assessed value: ${formatValue(o)} → ${formatValue(n)}`,
  },
  {
    field: "ownerName",
    changeType: "owner_change",
    describe: (o, n) => `Owner: ${formatValue(o)} → ${formatValue(n)}`,
  },
  {
    field: "taxStatus",
    changeType: "tax_status_change",
    describe: (o, n) => `Tax status: ${formatValue(o)} → ${formatValue(n)}`,
  },
  {
    field: "zoningCode",
    changeType: "zoning_change",
    describe: (o, n) => `Zoning: ${formatValue(o)} → ${formatValue(n)}`,
  },
];

function formatValue(v: unknown): string {
  if (v === null || v === undefined) return "—";
  return String(v);
}

export function diffParcel(
  before: DiffableParcel,
  after: DiffableParcel,
  scrapeRunId: bigint | null
): ChangeLogRow[] {
  const changes: ChangeLogRow[] = [];
  for (const map of TRACKED_FIELDS) {
    const oldV = before[map.field] ?? null;
    const newV = after[map.field] ?? null;
    if (oldV === newV) continue;
    changes.push({
      catastro: after.catastro,
      changeType: map.changeType,
      fieldName: String(map.field),
      oldValue: oldV,
      newValue: newV,
      deltaSummary: map.describe(oldV, newV),
      scrapeRunId,
    });
  }
  return changes;
}
