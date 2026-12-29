import { defineConfig } from "@playwright/test";

const BASE = "http://127.0.0.1:8791";
const comun = { channel: "msedge" as const, baseURL: BASE };

export default defineConfig({
  testDir: "tests/e2e",
  outputDir: "test-results/playwright",
  workers: 1,
  fullyParallel: false,
  retries: 0,
  reporter: [["list"]],
  timeout: 60_000,
  expect: { timeout: 10_000 },
  globalSetup: "./tests/e2e/servidor.ts",
  projects: [
    {
      name: "escritorio",
      testMatch: /.*\.spec\.ts/,
      use: { ...comun, viewport: { width: 1440, height: 900 } },
    },
    {
      name: "tablet",
      testMatch: /visual\.spec\.ts/,
      use: { ...comun, viewport: { width: 820, height: 1180 }, hasTouch: true },
    },
    {
      name: "movil",
      testMatch: /visual\.spec\.ts/,
      use: { ...comun, viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true },
    },
  ],
});
