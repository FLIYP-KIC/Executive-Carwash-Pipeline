import { defineConfig } from "@trigger.dev/sdk/v3";

export default defineConfig({
  project: process.env.TRIGGER_PROJECT_REF ?? "",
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
