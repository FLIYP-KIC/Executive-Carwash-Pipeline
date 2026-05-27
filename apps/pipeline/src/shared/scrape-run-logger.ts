import { eq } from "drizzle-orm";
import type { Database } from "@cw/db";
import { scrapeRuns } from "@cw/db/schema";

export interface ScrapeRunStartInput {
  pipelineName: string;
  triggerRunId: string | null;
}

export interface SuccessSummary {
  recordsIn?: number;
  recordsAdded?: number;
  recordsChanged?: number;
  recordsFailed?: number;
}

export interface PartialSummary extends SuccessSummary {
  errorSummary: string;
}

export interface ScrapeRunHandle {
  id: bigint;
  finishSuccess(summary?: SuccessSummary): Promise<void>;
  finishPartial(summary: PartialSummary): Promise<void>;
  finishFailed(errorSummary: string): Promise<void>;
}

export class ScrapeRunLogger {
  constructor(private readonly db: Database) {}

  async start(input: ScrapeRunStartInput): Promise<ScrapeRunHandle> {
    const [inserted] = await this.db
      .insert(scrapeRuns)
      .values({
        pipelineName: input.pipelineName,
        triggerRunId: input.triggerRunId,
        startedAt: new Date(),
        status: "running",
      })
      .returning({ id: scrapeRuns.id });

    const id = inserted.id;
    const db = this.db;

    return {
      id,
      async finishSuccess(summary = {}) {
        await db
          .update(scrapeRuns)
          .set({
            status: "success",
            finishedAt: new Date(),
            recordsIn: summary.recordsIn,
            recordsAdded: summary.recordsAdded,
            recordsChanged: summary.recordsChanged,
            recordsFailed: summary.recordsFailed,
          })
          .where(eq(scrapeRuns.id, id));
      },
      async finishPartial(summary) {
        await db
          .update(scrapeRuns)
          .set({
            status: "partial",
            finishedAt: new Date(),
            recordsIn: summary.recordsIn,
            recordsAdded: summary.recordsAdded,
            recordsChanged: summary.recordsChanged,
            recordsFailed: summary.recordsFailed,
            errorSummary: summary.errorSummary,
          })
          .where(eq(scrapeRuns.id, id));
      },
      async finishFailed(errorSummary) {
        await db
          .update(scrapeRuns)
          .set({
            status: "failed",
            finishedAt: new Date(),
            errorSummary,
          })
          .where(eq(scrapeRuns.id, id));
      },
    };
  }
}
