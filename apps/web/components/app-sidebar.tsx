import Link from "next/link";

const NAV = [
  { href: "/", label: "Municipios" },
  { href: "/parcels", label: "Parcels" },
  { href: "/listings", label: "Listings & Auctions" },
  { href: "/shortlist", label: "Shortlist" },
  { href: "/dd", label: "DD Pipeline" },
  { href: "/activity", label: "Activity" },
] as const;

export function AppSidebar() {
  return (
    <aside className="flex w-60 shrink-0 flex-col border-r bg-card p-4">
      <div className="mb-6">
        <p className="text-sm font-semibold">Executive CarWash PR</p>
        <p className="text-xs text-muted-foreground">Internal dashboard</p>
      </div>
      <nav className="flex flex-col gap-1" aria-label="Main navigation">
        {NAV.map((n) => (
          <Link
            key={n.href}
            href={n.href}
            className="rounded-md px-3 py-2 text-sm hover:bg-accent hover:text-accent-foreground"
          >
            {n.label}
          </Link>
        ))}
      </nav>
    </aside>
  );
}
