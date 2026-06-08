"use client";

import { useRouter, useSearchParams } from "next/navigation";
import {
  useReactTable,
  getCoreRowModel,
  getSortedRowModel,
  flexRender,
  type ColumnDef,
  type SortingState,
} from "@tanstack/react-table";
import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { parseFilters, toSearchParams } from "@/lib/parcel-filters";

export interface ParcelRow {
  catastro: string;
  municipio_code: string;
  lot_tier: string;
  area_acres: number;
  zoning_code: string;
  composite_score: number | null;
  lot_score: number | null;
  traffic_score: number | null;
  demographics_score: number | null;
  competition_score: number | null;
  availability_score: number | null;
  assessed_per_m2: number | null;
  has_active_listing: boolean;
  tax_status: string | null;
  occupancy_status: string | null;
}

function numCell(value: number | null): string | number {
  return value != null ? value : "—";
}

const columns: ColumnDef<ParcelRow>[] = [
  { accessorKey: "catastro", header: "Catastro" },
  { accessorKey: "municipio_code", header: "Municipio" },
  { accessorKey: "lot_tier", header: "Lot tier" },
  {
    accessorKey: "area_acres",
    header: "Acres",
    cell: (c) => (c.getValue<number>() ?? 0).toFixed(2),
  },
  { accessorKey: "zoning_code", header: "Zoning" },
  {
    accessorKey: "composite_score",
    header: "Composite",
    cell: (c) => {
      const v = c.getValue<number | null>();
      return v != null ? <Badge>{v}</Badge> : <span className="text-muted-foreground">—</span>;
    },
  },
  { accessorKey: "lot_score", header: "Lot", cell: (c) => numCell(c.getValue<number | null>()) },
  { accessorKey: "traffic_score", header: "Traffic", cell: (c) => numCell(c.getValue<number | null>()) },
  { accessorKey: "demographics_score", header: "Demo", cell: (c) => numCell(c.getValue<number | null>()) },
  { accessorKey: "competition_score", header: "Comp", cell: (c) => numCell(c.getValue<number | null>()) },
  { accessorKey: "availability_score", header: "Avail", cell: (c) => numCell(c.getValue<number | null>()) },
  {
    accessorKey: "assessed_per_m2",
    header: "$ / m²",
    cell: (c) => {
      const v = c.getValue<number | null>();
      return v != null ? `$${v.toFixed(0)}` : "—";
    },
  },
  {
    accessorKey: "has_active_listing",
    header: "Listing",
    cell: (c) => (c.getValue<boolean>() ? "Yes" : "—"),
  },
  {
    accessorKey: "occupancy_status",
    header: "Occupancy",
    cell: (c) => {
      const v = c.getValue<string | null>();
      if (!v) return "—";
      const variant = v === "developed" ? "destructive" : v === "vacant" ? "default" : "secondary";
      return <Badge variant={variant}>{v.replace("_", " ")}</Badge>;
    },
  },
];

export function ParcelsTable({ rows }: { rows: ParcelRow[] }) {
  const router = useRouter();
  const sp = useSearchParams();
  const filters = parseFilters(new URLSearchParams(sp.toString()));
  const [sorting, setSorting] = useState<SortingState>([
    { id: "composite_score", desc: true },
  ]);

  const table = useReactTable({
    data: rows,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  });

  function setMinComposite(min: number) {
    const next = toSearchParams({ ...filters, minComposite: min });
    router.push(`/parcels?${next.toString()}`);
  }

  return (
    <div>
      <div className="mb-4 flex items-center gap-3">
        <label className="text-sm text-muted-foreground" htmlFor="minc">
          Min composite
        </label>
        <Input
          id="minc"
          type="number"
          defaultValue={filters.minComposite}
          className="w-24"
          onBlur={(e) => setMinComposite(Number(e.target.value))}
        />
        <span className="text-sm text-muted-foreground">{rows.length} parcels</span>
      </div>
      <Table>
        <TableHeader>
          {table.getHeaderGroups().map((hg) => (
            <TableRow key={hg.id}>
              {hg.headers.map((h) => (
                <TableHead
                  key={h.id}
                  onClick={h.column.getToggleSortingHandler()}
                  className="cursor-pointer select-none"
                >
                  {flexRender(h.column.columnDef.header, h.getContext())}
                  {h.column.getIsSorted() === "asc"
                    ? " ↑"
                    : h.column.getIsSorted() === "desc"
                      ? " ↓"
                      : ""}
                </TableHead>
              ))}
            </TableRow>
          ))}
        </TableHeader>
        <TableBody>
          {table.getRowModel().rows.map((row) => (
            <TableRow
              key={row.id}
              className="cursor-pointer hover:bg-muted/50"
              onClick={() => router.push(`/parcels/${row.original.catastro}`)}
            >
              {row.getVisibleCells().map((cell) => (
                <TableCell key={cell.id}>
                  {flexRender(cell.column.columnDef.cell, cell.getContext())}
                </TableCell>
              ))}
            </TableRow>
          ))}
          {rows.length === 0 && (
            <TableRow>
              <TableCell colSpan={columns.length} className="text-center text-muted-foreground py-8">
                No parcels match the current filters.
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
    </div>
  );
}
