import { defineConfig, devices } from "@playwright/test";

const PREVIEW_URL = "http://localhost:4173";
const E2E_MOCK_LATENCY_MS = "20";

export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  use: {
    baseURL: PREVIEW_URL,
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: {
    command: "npm run build:mock && npm run preview:mock -- --strictPort",
    url: PREVIEW_URL,
    env: { VITE_MOCK_LATENCY_MS: E2E_MOCK_LATENCY_MS },
  },
});
