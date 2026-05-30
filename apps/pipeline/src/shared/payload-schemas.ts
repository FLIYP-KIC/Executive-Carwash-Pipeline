import { z } from "zod";

export const MunicipioPayload = z.object({
  municipioCode: z.string().min(1),
  scrapeRunId: z.string().optional(),
});

export const ComputeBatchPayload = z.object({
  municipioCode: z.string().min(1).optional(),
});

export const CatastroPayload = z.object({
  catastro: z.string().min(1),
  scrapeRunId: z.string().optional(),
});

export const CrimMunicipioPayload = z.object({
  municipioCode: z.string().min(1),
  mode: z.enum(["full", "delta"]),
  scrapeRunId: z.string().optional(),
});

export const ListingSourcePayload = z.object({
  source: z.enum(["loopnet", "crexi", "red_atlas", "pr_sothebys"]),
});

export const AuctionSourcePayload = z.object({
  source: z.enum(["crim_subastas", "pridco", "hacienda"]),
});

export const SourceIdPayload = z.object({
  sourceId: z.string().min(1),
});

/**
 * Parse a task payload, throwing a clear error that names the task and the
 * exact validation problem (replaces opaque downstream failures).
 */
export function parsePayload<T>(schema: z.ZodType<T>, payload: unknown, taskId = "task"): T {
  const result = schema.safeParse(payload);
  if (!result.success) {
    const issues = result.error.issues
      .map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`)
      .join("; ");
    throw new Error(`[${taskId}] invalid payload — ${issues}`);
  }
  return result.data;
}
