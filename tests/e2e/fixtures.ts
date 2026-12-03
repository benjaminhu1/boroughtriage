import { expect, test as base, type Page } from "@playwright/test";

/**
 * Every test fails if the page logs a console error or throws an uncaught
 * exception. Each test starts with a fresh browser context, so localStorage is
 * empty and the deterministic demo workspace is seeded on first load.
 */
export const test = base.extend<{ consoleErrors: string[] }>({
  consoleErrors: [
    async ({ page }, use) => {
      const errors: string[] = [];
      page.on("console", (msg) => {
        if (msg.type() === "error") errors.push(msg.text());
      });
      page.on("pageerror", (err) => errors.push(`pageerror: ${err.message}`));
      await use(errors);
      expect(errors, "browser console errors").toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

export function requestItems(page: Page) {
  return page.getByTestId("request-item");
}

export async function openRequest(page: Page, id: string) {
  await page.goto(`/inbox/${id}?status=all`);
  await expect(page.getByTestId("request-detail")).toContainText(id);
}

export function detail(page: Page) {
  return page.getByTestId("request-detail");
}
