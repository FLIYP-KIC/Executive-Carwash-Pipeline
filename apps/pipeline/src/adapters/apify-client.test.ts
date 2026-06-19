import { describe, it, expect, vi, beforeEach } from "vitest";

const callMock = vi.fn();
const listItemsMock = vi.fn();
vi.mock("apify-client", () => ({
  ApifyClient: vi.fn().mockImplementation(() => ({
    actor: () => ({ call: callMock }),
    dataset: () => ({ listItems: listItemsMock }),
  })),
}));

import { runActorItems } from "./apify-client";

describe("runActorItems", () => {
  beforeEach(() => {
    callMock.mockReset();
    listItemsMock.mockReset();
    process.env.APIFY_TOKEN = "test-token";
  });

  it("runs the actor and returns dataset items", async () => {
    callMock.mockResolvedValue({ id: "run1", status: "SUCCEEDED", defaultDatasetId: "ds1" });
    listItemsMock.mockResolvedValue({ items: [{ listingId: "a" }, { listingId: "b" }] });
    const items = await runActorItems("skootle/crexi", { maxItems: 2 });
    expect(items).toHaveLength(2);
    expect(callMock).toHaveBeenCalledWith({ maxItems: 2 }, undefined);
  });

  it("throws when the actor run does not succeed", async () => {
    callMock.mockResolvedValue({ id: "run2", status: "FAILED", defaultDatasetId: "ds2" });
    await expect(runActorItems("x", { maxItems: 1 })).rejects.toThrow("FAILED");
  });

  it("throws when APIFY_TOKEN is missing", async () => {
    delete process.env.APIFY_TOKEN;
    await expect(runActorItems("x", {})).rejects.toThrow("APIFY_TOKEN");
  });
});
