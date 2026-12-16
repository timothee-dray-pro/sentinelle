import { defineConfig, devices } from "@playwright/test";

/** Generates docs/screenshots/*.png and the demo GIF frames from a running stack filled by scripts/demo.py. */
export default defineConfig({
  testDir: "e2e",
  testMatch: ["**/screenshots.spec.ts"],
  timeout: 180_000,
  workers: 1,
  reporter: "list",
  use: {
    ...devices["Desktop Chrome"],
    baseURL: process.env.E2E_BASE_URL ?? "http://127.0.0.1:8080",
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1,
    locale: "fr-FR",
    timezoneId: "Europe/Paris",
  },
});
