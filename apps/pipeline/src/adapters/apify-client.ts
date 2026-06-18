import { ApifyClient } from "apify-client";

/**
 * Runs an Apify actor to completion and returns its default dataset items.
 * Apify performs the scraping (with its own proxies/anti-block), so this is
 * safe to call from Trigger.dev cloud — no residential IP needed.
 */
export async function runActorItems(
  actorId: string,
  input: Record<string, unknown>
): Promise<unknown[]> {
  const token = process.env.APIFY_TOKEN;
  if (!token) throw new Error("APIFY_TOKEN is not configured");

  const client = new ApifyClient({ token });
  const run = await client.actor(actorId).call(input);
  const datasetId = (run as { defaultDatasetId?: string }).defaultDatasetId;
  if (!datasetId) throw new Error("Apify run returned no defaultDatasetId");

  const { items } = await client.dataset(datasetId).listItems();
  return items;
}
