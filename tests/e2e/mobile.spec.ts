import { detail, expect, requestItems, test } from "./fixtures";

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

test("17. mobile navigation drawer and full-screen request detail", async ({ page }) => {
  await page.goto("/inbox");
  await expect(page.getByRole("complementary", { name: "Primary" })).toBeHidden();

  await page.getByRole("button", { name: "Open menu" }).click();
  const nav = page.getByRole("complementary", { name: "Mobile navigation" });
  await expect(nav).toBeVisible();
  await nav.getByRole("link", { name: /Work orders/ }).click();
  await expect(page).toHaveURL(/\/work-orders/);
  await expect(nav).toBeHidden();
  await expect(page.getByRole("heading", { name: "Work orders" })).toBeVisible();

  await page.getByRole("button", { name: "Open menu" }).click();
  await nav.getByRole("link", { name: /Request inbox/ }).click();
  await expect(page).toHaveURL(/\/inbox/);

  // No detail pane next to the list on a phone: selecting opens a full-screen view.
  await expect(detail(page)).toBeHidden();
  await requestItems(page).first().click();
  await expect(page).toHaveURL(/\/inbox\/REQ-\d+/);
  await expect(detail(page)).toBeVisible();
  await expect(requestItems(page).first()).toBeHidden();

  await page.getByRole("button", { name: "All requests" }).click();
  await expect(page).toHaveURL(/\/inbox$/);
  await expect(requestItems(page).first()).toBeVisible();

  // The page never scrolls sideways.
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
