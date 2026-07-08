import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

export interface ParcelListing {
  id: number;
  source: string;
  listing_title: string | null;
  source_url: string;
  asking_price: number | null;
  broker_name: string | null;
  broker_phone: string | null;
  match_confidence: number | null;
  listing_status: string;
  last_seen_at: string;
}

function confidenceBadge(confidence: number | null) {
  if (confidence == null) return null;
  const pct = `${Math.round(Number(confidence) * 100)}%`;
  if (confidence >= 0.7) return <Badge>match {pct}</Badge>;
  if (confidence >= 0.4) return <Badge variant="secondary">match {pct}</Badge>;
  return <Badge variant="outline">weak match {pct}</Badge>;
}

const money = (n: number | null) => (n == null ? "Price on request" : `$${Number(n).toLocaleString()}`);

/** Matched listings for one parcel; renders nothing when the parcel has none. */
export function ParcelListingsCard({ listings }: { listings: ParcelListing[] }) {
  if (listings.length === 0) return null;
  return (
    <Card className="p-5">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-medium">Listings</h2>
        <span className="text-sm text-muted-foreground">
          {listings.length} active source{listings.length === 1 ? "" : "s"}
        </span>
      </div>
      <ul className="mt-4 space-y-4">
        {listings.map((l) => (
          <li key={l.id} className="border-t pt-3 text-sm first:border-t-0 first:pt-0">
            <div className="flex items-start justify-between gap-2">
              <a
                href={l.source_url}
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium hover:underline"
              >
                {l.listing_title ?? "(untitled listing)"}
              </a>
              <span className="whitespace-nowrap font-semibold">{money(l.asking_price)}</span>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <Badge variant="secondary">{l.source}</Badge>
              {confidenceBadge(l.match_confidence)}
              <span className="text-muted-foreground">
                seen {new Date(l.last_seen_at).toLocaleDateString()}
              </span>
            </div>
            {(l.broker_name || l.broker_phone) && (
              <p className="mt-1 text-muted-foreground">
                {l.broker_name ?? "Broker"}
                {l.broker_phone && (
                  <>
                    {" · "}
                    <a href={`tel:${l.broker_phone.replace(/[^\d+]/g, "")}`} className="hover:underline">
                      {l.broker_phone}
                    </a>
                  </>
                )}
              </p>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}
