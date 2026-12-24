import { defineConfig, devices } from "@playwright/test";
import { randomBytes } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Each run gets a fresh, disposable database and asset folder. The demo data and dev database are untouched.
const scratch = process.env.LDL_E2E_DIR ?? mkdtempSync(join(tmpdir(), "ldl-e2e-"));
process.env.LDL_E2E_DIR = scratch;
// One generated password per run, shared with the test workers. The accounts die with the scratch database.
process.env.LDL_E2E_PASSWORD ??= randomBytes(12).toString("hex");
const API = "http://127.0.0.1:8011";
const WEB = "http://127.0.0.1:3100";

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"]],
  timeout: 45_000,
  // Set PW_CHROME to an installed Chromium-family browser to skip `npx playwright install`.
  use: {
    baseURL: WEB, trace: "retain-on-failure", screenshot: "only-on-failure",
    launchOptions: process.env.PW_CHROME ? { executablePath: process.env.PW_CHROME } : {},
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] }, testIgnore: /mobile/ },
    { name: "mobile", use: { ...devices["Pixel 7"], viewport: { width: 360, height: 740 } }, testMatch: /mobile/ },
  ],
  webServer: [
    {
      command: "../../.venv/bin/python -m uvicorn lab.main:app --host 127.0.0.1 --port 8011",
      cwd: "../api",
      url: API + "/api/v1/health",
      reuseExistingServer: false,
      env: {
        DATABASE_URL: `sqlite:///${join(scratch, "e2e.db")}`,
        LDL_ASSET_DIR: join(scratch, "assets"),
        LDL_ADMIN_EMAIL: "host@e2e.test",
        LDL_TESTING: "1",   // lifts rate limits so the suite can post quickly
        LDL_ORIGINS: WEB,
        LDL_COMPUTE_DAILY_USD: "1", LDL_COMPUTE_TOTAL_USD: "1",   // simulation.spec.ts starts its own worker with a stand-in engine
        LDL_SITE_URL: WEB,   // emailed links point back at the site under test
      },
    },
    {
      command: "npx next dev --hostname 127.0.0.1 --port 3100",
      url: WEB,
      reuseExistingServer: false,
      env: { API_URL: API, NEXT_DIST_DIR: ".next-e2e" },
    },
  ],
});
