import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  use: { baseURL: "http://localhost:3010" },
  webServer: {
    command: "pnpm dev --port 3010",
    url: "http://localhost:3010/login",
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
