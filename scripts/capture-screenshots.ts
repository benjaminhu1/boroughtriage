/**
 * Captures README screenshots at desktop, tablet and phone sizes.
 *
 *   npm run build && npx vite preview --port 4318 --strictPort   (in one terminal)
 *   npx tsx scripts/capture-screenshots.ts http://localhost:4318 (in another)
 *
 * Set PLAYWRIGHT_CHANNEL=msedge (or chrome) to use an installed browser.
 * Fails if any page logs a console error.
 */
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chromium, type Page } from "@playwright/test";

const base = process.argv[2] ?? "http://localhost:4318";
// SCREENSHOT_DIR lets design reviews write elsewhere without touching the committed images.
const outDir = process.env.SCREENSHOT_DIR ? `${process.env.SCREENSHOT_DIR.replace(/[\\/]$/, "")}/` : fileURLToPath(new URL("../docs/screenshots/", import.meta.url));
mkdirSync(outDir, { recursive: true });

const SIZES = [
  { name: "desktop", width: 1440, height: 900 },
  { name: "tablet", width: 768, height: 1024 },
  { name: "mobile", width: 390, height: 844 },
] as const;

type Shot = { file: string; path: string; prepare?: (page: Page) => Promise<void>; fullPage?: boolean };

const SHOTS: Shot[] = [
  { file: "inbox", path: "/inbox" },
  { file: "inbox-emergency-detail", path: "/inbox/REQ-1036" },
  {
    file: "new-request-classified",
    path: "/new",
    fullPage: true,
    prepare: async (page) => {
      await page.getByRole("button", { name: "Electrical outlet sparking" }).click();
      await page.getByRole("button", { name: "Classify request" }).click();
      await page.getByTestId("classification-result").getByText("Suggested classification").waitFor();
    },
  },
  { file: "work-orders", path: "/work-orders" },
  { file: "work-order-drawer", path: "/work-orders?open=REQ-1024" },
  { file: "analytics", path: "/analytics", fullPage: true },
  {
    file: "classification-lab",
    path: "/lab",
    fullPage: true,
    prepare: async (page) => {
      await page.getByLabel("Scenario").selectOption("E28");
      await page.getByRole("button", { name: "Run rule-based" }).click();
      await page.getByTestId("lab-rule-json").waitFor();
    },
  },
];

const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || undefined });
const errors: string[] = [];
for (const size of SIZES) {
  const context = await browser.newContext({ viewport: { width: size.width, height: size.height }, timezoneId: "America/New_York", deviceScaleFactor: 1 });
  const page = await context.newPage();
  page.on("console", (m) => m.type() === "error" && errors.push(`${size.name} ${page.url()}: ${m.text()}`));
  page.on("pageerror", (e) => errors.push(`${size.name} ${page.url()}: ${e.message}`));
  for (const shot of SHOTS) {
    await page.goto(base + shot.path);
    await page.waitForLoadState("networkidle");
    if (shot.prepare) await shot.prepare(page);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(300);
    const file = `${outDir}${shot.file}-${size.name}.png`;
    await page.screenshot({ path: file, fullPage: shot.fullPage ?? false });
    console.log(`saved ${file}`);
  }
  await context.close();
}
await browser.close();
if (errors.length) {
  console.error("Console errors:\n" + errors.join("\n"));
  process.exit(1);
}
console.log("No console errors.");
