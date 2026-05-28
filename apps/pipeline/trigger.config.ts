import { defineConfig } from "@trigger.dev/sdk/v3";
import { config as loadEnv } from "dotenv";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// Trigger.dev CLI runs this config file in a Node process where dotenv
// hasn't been loaded yet, so we load the workspace-root .env explicitly.
// Without this, TRIGGER_PROJECT_REF resolves to "" and the CLI calls
// /api/v1/projects//dev (double slash → 404).
const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
loadEnv({ path: resolve(__dirname, "../../.env") });

// The project ref is hardcoded as a safe fallback because it's not a
// secret (only TRIGGER_SECRET_KEY is sensitive). Set TRIGGER_PROJECT_REF
// in .env if you ever need to override per-environment.
const TRIGGER_PROJECT_REF = process.env.TRIGGER_PROJECT_REF || "proj_dbybfjkyejesknbvdiuw";

export default defineConfig({
  project: TRIGGER_PROJECT_REF,
  runtime: "node",
  logLevel: "log",
  maxDuration: 600, // 10 minutes
  retries: {
    enabledInDev: false,
    default: {
      maxAttempts: 5,
      minTimeoutInMs: 2000,
      maxTimeoutInMs: 60000,
      factor: 2,
      randomize: true,
    },
  },
  dirs: ["./src/trigger"],
});
