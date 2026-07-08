import { ApifyClient, type ActorRun } from "apify-client";

/**
 * Runs an Apify actor to completion and returns its default dataset items.
 * Apify performs the scraping (with its own proxies/anti-block), so this is
 * safe to call from Trigger.dev cloud — no residential IP needed.
 */
export async function runActorItems(
  actorId: string,
  input: Record<string, unknown>,
  options?: { timeout?: number; memory?: number; maxTotalChargeUsd?: number }
): Promise<unknown[]> {
  const token = process.env.APIFY_TOKEN;
  if (!token) throw new Error("APIFY_TOKEN is not configured");

  const client = new ApifyClient({ token });
  const run: ActorRun = await client.actor(actorId).call(input, options);
  if (run.status !== "SUCCEEDED") {
    throw new Error(`Apify actor ${actorId} run ${run.id} ended with status ${run.status}`);
  }

  // listItems() defaults to a 1000-item API page; couple the page limit to the
  // actor's own maxItems so the two caps never silently diverge.
  const maxItems = typeof input.maxItems === "number" ? input.maxItems : undefined;
  const { items } = await client
    .dataset(run.defaultDatasetId)
    .listItems(maxItems ? { limit: maxItems } : {});
  return items;
}
