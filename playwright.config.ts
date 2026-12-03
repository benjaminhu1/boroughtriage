import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end tests run against the production build served by `vite preview`
 * (run `npm run build` first). Live classification stays disabled because no
 * server-side environment variables are set for the test server.
 *
 * PLAYWRIGHT_CHANNEL lets you use an installed browser instead of Playwright's
 * bundled Chromium, e.g. PLAYWRIGHT_CHANNEL=msedge on Windows.
 */
const channel = process.env.PLAYWRIGHT_CHANNEL || undefined;
const PORT = 4317;

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [["list"]],
  use: {
    baseURL: `http://localhost:${PORT}`,
    channel,
    trace: "retain-on-failure",
    timezoneId: "America/New_York",
  },
  projects: [{ name: "desktop", use: { ...devices["Desktop Chrome"], channel, viewport: { width: 1440, height: 900 } } }],
  webServer: {
    command: `npx vite preview --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}/inbox`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: { LIVE_CLASSIFICATION_ENABLED: "false", ANTHROPIC_API_KEY: "" },
  },
});
