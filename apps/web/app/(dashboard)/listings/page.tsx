import Link from "next/link";
import { createClient } from "@/lib/supabase";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";

export default async function ListingsPage() {
  const supabase = createClient();
  const [listingsRes, auctionsRes] = await Promise.all([
    supabase
      .from("listings")
      .select(
        "id, source, listing_title, listing_address, asking_price, matched_catastro, match_confidence, broker_name, broker_phone, source_url, listing_status"
      )
      .order("first_seen_at", { ascending: false })
      .limit(200),
    supabase
      .from("auction_events")
      .select("id, source, auction_type, auction_date, minimum_bid, matched_catastro, status, source_url")
      .order("detected_at", { ascending: false })
      .limit(200),
  ]);
  const listings = listingsRes.data ?? [];
  const auctions = auctionsRes.data ?? [];

  const money = (n: number | null) => (n == null ? "—" : `$${Number(n).toLocaleString()}`);
  const parcelLink = (c: string | null) =>
    c ? (
      <Link href={`/parcels/${c}`} className="hover:underline">
        {c}
      </Link>
    ) : (
      <span className="text-muted-foreground">unmatched</span>
    );

  return (
    <section aria-labelledby="listings-h">
      <h1 id="listings-h" className="text-2xl font-semibold tracking-tight">
        Listings &amp; Auctions
      </h1>
      <p className="mt-1 text-sm text-muted-foreground">
        Market feed scraped weekly by the pipeline (Crexi, Clasificados) and matched to parcels
        where the evidence supports it.
      </p>

      <Tabs defaultValue="listings" className="mt-6">
        <TabsList>
          <TabsTrigger value="listings">Listings ({listings.length})</TabsTrigger>
          <TabsTrigger value="auctions">Auctions ({auctions.length})</TabsTrigger>
        </TabsList>

        <TabsContent value="listings">
          {listings.length === 0 ? (
            <Empty label="No active listings yet." />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Source</TableHead>
                  <TableHead>Title</TableHead>
                  <TableHead>Asking</TableHead>
                  <TableHead>Parcel</TableHead>
                  <TableHead>Conf.</TableHead>
                  <TableHead>Broker</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {listings.map((l) => (
                  <TableRow key={l.id}>
                    <TableCell>{l.source}</TableCell>
                    <TableCell className="max-w-xs truncate">
                      <a
                        href={l.source_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="hover:underline"
                      >
                        {l.listing_title ?? l.listing_address ?? "—"}
                      </a>
                    </TableCell>
                    <TableCell>{money(l.asking_price)}</TableCell>
                    <TableCell>{parcelLink(l.matched_catastro)}</TableCell>
                    <TableCell>
                      {l.match_confidence == null ? (
                        <span className="text-muted-foreground">—</span>
                      ) : (
                        `${Math.round(Number(l.match_confidence) * 100)}%`
                      )}
                    </TableCell>
                    <TableCell className="max-w-[12rem] truncate">
                      {l.broker_name ?? <span className="text-muted-foreground">—</span>}
                      {l.broker_phone ? (
                        <span className="text-muted-foreground"> {l.broker_phone}</span>
                      ) : null}
                    </TableCell>
                    <TableCell>
                      <Badge variant="secondary">{l.listing_status}</Badge>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </TabsContent>

        <TabsContent value="auctions">
          {auctions.length === 0 ? (
            <Empty label="No auction events yet." />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Source</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Date</TableHead>
                  <TableHead>Min bid</TableHead>
                  <TableHead>Parcel</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {auctions.map((a) => (
                  <TableRow key={a.id}>
                    <TableCell>{a.source}</TableCell>
                    <TableCell>{a.auction_type}</TableCell>
                    <TableCell>{a.auction_date ?? "—"}</TableCell>
                    <TableCell>{money(a.minimum_bid)}</TableCell>
                    <TableCell>{parcelLink(a.matched_catastro)}</TableCell>
                    <TableCell>
                      <Badge variant="secondary">{a.status}</Badge>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </TabsContent>
      </Tabs>
    </section>
  );
}

function Empty({ label }: { label: string }) {
  return (
    <div className="mt-4 rounded-md border border-dashed p-8 text-center text-sm text-muted-foreground">
      {label}
    </div>
  );
}
