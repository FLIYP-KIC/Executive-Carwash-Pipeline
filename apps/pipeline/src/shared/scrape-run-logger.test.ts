import { describe, it, expect, vi } from "vitest";
import { ScrapeRunLogger } from "./scrape-run-logger";

function makeFakeDb() {
  const insertedRows: unknown[] = [];
  const updatedRows: { id: bigint; values: unknown }[] = [];
  const fakeDb = {
    insert: vi.fn(() => ({
      values: vi.fn((v: unknown) => ({
        returning: vi.fn(async () => {
          insertedRows.push(v);
          return [{ id: BigInt(42) }];
        }),
      })),
    })),
    update: vi.fn(() => ({
      set: vi.fn((v: unknown) => ({
        where: vi.fn(async () => {
          updatedRows.push({ id: BigInt(42), values: v });
        }),
      })),
    })),
  };
  return { fakeDb, insertedRows, updatedRows };
}

describe("ScrapeRunLogger", () => {
  it("inserts a 'running' row on start and updates with 'success' on finish", async () => {
    const { fakeDb, insertedRows, updatedRows } = makeFakeDb();
    const logger = new ScrapeRunLogger(fakeDb as never);

    const handle = await logger.start({
      pipelineName: "test-pipeline",
      triggerRunId: "run_abc",
    });
    await handle.finishSuccess({
      recordsIn: 100,
      recordsAdded: 80,
      recordsChanged: 5,
    });

    expect(insertedRows).toHaveLength(1);
    expect(insertedRows[0]).toMatchObject({
      pipelineName: "test-pipeline",
      triggerRunId: "run_abc",
      status: "running",
    });
    expect(updatedRows).toHaveLength(1);
    expect(updatedRows[0].values).toMatchObject({
      status: "success",
      recordsIn: 100,
      recordsAdded: 80,
      recordsChanged: 5,
    });
  });

  it("marks a run as 'failed' with error summary", async () => {
    const { fakeDb, updatedRows } = makeFakeDb();
    const logger = new ScrapeRunLogger(fakeDb as never);

    const handle = await logger.start({ pipelineName: "test", triggerRunId: null });
    await handle.finishFailed("Network timeout");

    expect(updatedRows[0].values).toMatchObject({
      status: "failed",
      errorSummary: "Network timeout",
    });
  });

  it("marks a run as 'partial' when some records failed", async () => {
    const { fakeDb, updatedRows } = makeFakeDb();
    const logger = new ScrapeRunLogger(fakeDb as never);

    const handle = await logger.start({ pipelineName: "test", triggerRunId: null });
    await handle.finishPartial({
      recordsIn: 100,
      recordsAdded: 80,
      recordsChanged: 5,
      recordsFailed: 15,
      errorSummary: "3 of 10 municipios failed",
    });

    expect(updatedRows[0].values).toMatchObject({
      status: "partial",
      recordsFailed: 15,
      errorSummary: "3 of 10 municipios failed",
    });
  });
});
