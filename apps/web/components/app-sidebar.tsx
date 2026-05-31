import Link from "next/link";
import { setUserName } from "@/app/(dashboard)/actions";
import { Input } from "@/components/ui/input";

const NAV = [
  { href: "/", label: "Municipios" },
  { href: "/parcels", label: "Parcels" },
  { href: "/listings", label: "Listings & Auctions" },
  { href: "/shortlist", label: "Shortlist" },
  { href: "/dd", label: "DD Pipeline" },
  { href: "/activity", label: "Activity" },
] as const;

export function AppSidebar({ userName }: { userName: string }) {
  return (
    <aside className="flex w-60 shrink-0 flex-col border-r bg-card p-4">
      <div className="mb-6">
        <p className="text-sm font-semibold">Executive CarWash PR</p>
        <p className="text-xs text-muted-foreground">Internal dashboard</p>
      </div>
      <nav className="flex flex-1 flex-col gap-1" aria-label="Main navigation">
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
      <form action={setUserName} className="mt-4 border-t pt-4">
        <label htmlFor="name" className="text-xs text-muted-foreground">
          Your name
        </label>
        <Input
          id="name"
          name="name"
          defaultValue={userName}
          className="mt-1 h-8 text-sm"
          placeholder="Team"
        />
      </form>
    </aside>
  );
}
