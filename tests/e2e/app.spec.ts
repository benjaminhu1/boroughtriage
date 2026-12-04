import { detail, expect, openRequest, requestItems, test } from "./fixtures";

const URGENCY_RANK = { Emergency: 0, Urgent: 1, Routine: 2 } as const;

test("1. inbox loads demo data with live KPIs and emergencies first", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/inbox$/);
  await expect(page.getByRole("heading", { name: "Maintenance inbox" })).toBeVisible();
  await expect(page.getByText("40 requests across 6 buildings, highest priority first")).toBeVisible();
  await expect(page.getByTestId("demo-indicator")).toBeVisible();

  await expect(page.getByTestId("kpi-open-requests")).toHaveText("21");
  await expect(page.getByTestId("kpi-open-emergencies")).toHaveText("4");
  await expect(page.getByTestId("kpi-awaiting-review")).toHaveText("8");
  await expect(page.getByTestId("kpi-resolved")).toHaveText("19");

  const urgencies = await requestItems(page).evaluateAll((els) => els.map((e) => e.getAttribute("data-urgency")));
  expect(urgencies.length).toBe(21);
  expect(urgencies[0]).toBe("Emergency");
  const ranks = urgencies.map((u) => URGENCY_RANK[u as keyof typeof URGENCY_RANK]);
  expect(ranks).toEqual([...ranks].sort((a, b) => a - b));

  // KPI cells double as quick filters.
  await page.getByRole("button", { name: /Open emergencies/ }).click();
  await expect(page).toHaveURL(/priority=Emergency/);
  await expect(requestItems(page)).toHaveCount(4);
  await page.getByRole("button", { name: /Awaiting review/ }).click();
  await expect(requestItems(page)).toHaveCount(8);
  await page.getByRole("button", { name: /Open requests/ }).click();
  await expect(requestItems(page)).toHaveCount(21);
});

test("2. inbox search, filters and sort work and persist in the URL", async ({ page }) => {
  await page.goto("/inbox");
  await page.getByLabel("Status").selectOption("all");
  await expect(requestItems(page)).toHaveCount(40);

  await page.getByLabel("Search requests").fill("radiator");
  await expect(requestItems(page)).toHaveCount(3);
  await expect(page).toHaveURL(/q=radiator/);

  await page.getByLabel("Search requests").fill("");
  await page.getByLabel("Priority").selectOption("Urgent");
  const urgencies = await requestItems(page).evaluateAll((els) => els.map((e) => e.getAttribute("data-urgency")));
  expect(new Set(urgencies)).toEqual(new Set(["Urgent"]));

  await page.getByLabel("Property").selectOption("lenox-court");
  await page.getByLabel("Trade").selectOption("Plumbing");
  await expect(requestItems(page)).toHaveCount(4);

  await page.getByRole("button", { name: "Clear filters" }).first().click();
  await expect(requestItems(page)).toHaveCount(21);

  await page.getByLabel("Sort requests").selectOption("newest");
  await expect(requestItems(page).first()).toHaveAttribute("data-request-id", "REQ-1040");
  await page.reload();
  await expect(page.getByLabel("Sort requests")).toHaveValue("newest");
});

test("3. the detail pane shows every classification field and the emergency notice", async ({ page }) => {
  await page.goto("/inbox");
  await requestItems(page).filter({ hasText: "REQ-1036" }).click();
  await expect(page).toHaveURL(/\/inbox\/REQ-1036/);
  const d = detail(page);
  for (const label of ["Suggested trade", "Urgency", "Safety risk", "Suggested team", "Human review", "Rationale", "Evidence from the request", "Missing information", "Activity history"]) {
    await expect(d.getByText(label, { exact: true }).first()).toBeVisible();
  }
  await expect(d.getByRole("alert").first()).toContainText("emergency");
  await expect(d).toContainText("Rule-based classification");

  // Keyboard navigation moves the selection.
  await requestItems(page).filter({ hasText: "REQ-1036" }).focus();
  await page.keyboard.press("ArrowDown");
  await expect(page).not.toHaveURL(/REQ-1036/);
});

test("4. emergencies cannot get a work order or be closed before human approval", async ({ page }) => {
  await openRequest(page, "REQ-1036");
  const d = detail(page);
  await expect(d.getByRole("button", { name: "Create work order" })).toBeDisabled();
  await expect(d.getByRole("button", { name: "Mark as duplicate" })).toBeDisabled();
  await expect(d).toContainText("unlock after a person approves");

  await d.getByRole("button", { name: "Approve classification" }).click();
  await expect(page.getByText("Classification approved.")).toBeVisible();
  await expect(page.getByTestId("kpi-awaiting-review")).toHaveText("7");

  await d.getByRole("button", { name: "Create work order" }).click();
  const dialog = page.getByRole("dialog", { name: "Create work order" });
  await expect(dialog.getByLabel("Assign to")).toHaveValue("On-call Maintenance");
  await dialog.getByRole("button", { name: "Create work order" }).click();
  await expect(d).toContainText("WO-2029");
  await expect(d.getByText("Assigned", { exact: true }).first()).toBeVisible();
});

test("5. downgrading an emergency requires a reason and keeps the original warning", async ({ page }) => {
  await openRequest(page, "REQ-1031");
  const d = detail(page);
  await d.getByRole("button", { name: "Edit classification" }).click();
  const dialog = page.getByRole("dialog", { name: /Edit classification for REQ-1031/ });
  await dialog.getByLabel("Urgency").selectOption("Urgent");
  await expect(dialog.getByText("Reason for downgrading this emergency (required)")).toBeVisible();
  await dialog.getByRole("button", { name: "Save and approve" }).click();
  await expect(page.getByText(/reason/i).last()).toBeVisible();
  await expect(dialog).toBeVisible();

  await dialog.getByLabel(/Reason for downgrading/).fill("Confirmed by phone: outlet was unplugged and is no longer sparking.");
  await dialog.getByRole("button", { name: "Save and approve" }).click();
  await expect(dialog).toBeHidden();
  await expect(d).toContainText("Original safety warning (preserved after reviewer downgrade)");
  await expect(d).toContainText("Emergency downgraded by reviewer; original safety warning preserved");
});

test("6. requesting clarification is a logged simulation", async ({ page }) => {
  await openRequest(page, "REQ-1039");
  const d = detail(page);
  await d.getByRole("button", { name: "Request clarification" }).click();
  const dialog = page.getByRole("dialog", { name: "Request clarification" });
  await expect(dialog).toContainText("no email, text or notification is sent");
  await dialog.locator('input[type="checkbox"]').first().check();
  await dialog.getByRole("button", { name: "Log clarification request" }).click();
  await expect(page.getByText("Clarification request logged (simulated; nothing was sent).")).toBeVisible();
  await expect(d).toContainText("Clarification requested (simulated — no message was sent)");
});

test("7. a flagged duplicate can be closed against the original request", async ({ page }) => {
  await openRequest(page, "REQ-1026");
  const d = detail(page);
  await expect(d.getByText("Potential duplicate").first()).toBeVisible();
  await d.getByRole("button", { name: "Mark as duplicate" }).click();
  const dialog = page.getByRole("dialog", { name: "Mark as duplicate" });
  await dialog.getByLabel("Original request").selectOption("REQ-1025");
  await dialog.getByRole("button", { name: "Mark as duplicate" }).click();
  await expect(page.getByText("Marked as duplicate of REQ-1025.")).toBeVisible();
  await expect(d.getByText("Resolved", { exact: true }).first()).toBeVisible();
});

test("8. new request: example, classify, review the emergency result and submit", async ({ page }) => {
  await page.goto("/new");
  await expect(page.getByText("Never use it to request emergency help")).toBeVisible();
  await page.getByRole("button", { name: "Active ceiling leak" }).click();
  await expect(page.getByLabel("Short title")).toHaveValue("Water coming through bathroom ceiling");
  await page.getByRole("button", { name: "Classify request" }).click();

  const result = page.getByTestId("classification-result");
  await expect(result).toContainText("Rule-based classification");
  await expect(result.getByRole("alert")).toContainText("emergency");
  await expect(result).toContainText("Plumbing");

  await page.getByRole("button", { name: "Send to inbox for review" }).click();
  await expect(page).toHaveURL(/\/inbox\/REQ-1041/);
  await expect(detail(page)).toContainText("Awaiting Review");
  await expect(page.getByTestId("kpi-awaiting-review")).toHaveText("9");
});

test("9. new request validation rejects empty and oversized input; edits apply on approval", async ({ page }) => {
  await page.goto("/new");
  await page.getByRole("button", { name: "Classify request" }).click();
  await expect(page.getByText("Enter a unit, for example 4B.")).toBeVisible();
  await expect(page.getByText("Describe the problem so it can be classified.")).toBeVisible();
  await expect(page.getByTestId("classification-result")).toContainText("No classification yet");

  await page.getByLabel("Unit").fill("9Z");
  await page.getByLabel("Short title").fill("Long text");
  await page.getByLabel("Detailed description").fill("a".repeat(2001));
  await page.getByRole("button", { name: "Classify request" }).click();
  await expect(page.getByText("Shorten the description to 2000 characters or fewer.")).toBeVisible();

  await page.getByRole("button", { name: "Broken dishwasher" }).click();
  await page.getByRole("button", { name: "Classify request" }).click();
  await expect(page.getByTestId("classification-result")).toContainText("Appliance");
  await page.getByText("Edit before approving").click();
  await page.getByTestId("classification-result").getByLabel("Urgency").selectOption("Urgent");
  await page.getByRole("button", { name: "Save edits and approve" }).click();
  await expect(page).toHaveURL(/\/inbox\/REQ-1041/);
  await expect(detail(page).getByRole("button", { name: "Approved" })).toBeDisabled();
  await expect(detail(page)).toContainText("Urgent");
});

test("10. work orders: filter, sort, status changes, reassignment and history", async ({ page }) => {
  await page.goto("/work-orders");
  await expect(page.getByTestId("work-order-row")).toHaveCount(40);
  await page.getByRole("button", { name: /^In Progress/ }).click();
  await expect(page.getByTestId("work-order-row")).toHaveCount(7);
  await page.getByLabel("Search work orders").fill("WO-2017");
  await expect(page.getByTestId("work-order-row")).toHaveCount(1);

  await page.getByRole("button", { name: "Request", exact: true }).click();
  await expect(page.locator("th[aria-sort='descending']")).toHaveText(/Request/);

  await page.getByTestId("work-order-row").first().click();
  const drawer = page.getByTestId("work-order-drawer");
  await expect(drawer).toContainText("Elevator A out of service");
  await drawer.getByRole("button", { name: "Mark resolved" }).click();
  await expect(drawer.getByText("Resolved", { exact: true }).first()).toBeVisible();
  await expect(drawer).toContainText("Work order marked as resolved");
  await page.keyboard.press("Escape");
  await expect(drawer).toBeHidden();

  await page.goto("/work-orders?open=REQ-1024");
  await drawer.getByLabel("Team").selectOption("Plumbing Team");
  await drawer.getByRole("button", { name: "Reassign" }).click();
  await expect(drawer).toContainText("Work order assigned to Plumbing Team (simulated)");
  await drawer.getByRole("button", { name: "Start work" }).click();
  await expect(drawer.getByText("In Progress", { exact: true }).first()).toBeVisible();

  // Unapproved requests cannot change status here.
  await page.goto("/work-orders?open=REQ-1036");
  await expect(drawer).toContainText("before changing its status");
});

test("11. analytics KPIs and charts respond to filters", async ({ page }) => {
  await page.goto("/analytics");
  await expect(page.getByTestId("analytics-total-requests")).toHaveText("40");
  await expect(page.getByTestId("analytics-emergency-rate")).toHaveText("18%");
  await expect(page.getByTestId("analytics-outstanding")).toHaveText("21");
  await expect(page.getByRole("heading", { name: "Requests over time" })).toBeVisible();
  await expect(page.locator(".recharts-surface").first()).toBeVisible();

  await page.getByLabel("Property").selectOption("lenox-court");
  await expect(page.getByTestId("analytics-total-requests")).toHaveText("8");

  await page.getByRole("button", { name: "Show table" }).first().click();
  await expect(page.getByRole("columnheader", { name: "Week of" })).toBeVisible();

  await page.getByLabel("From", { exact: true }).fill("2026-12-05");
  await page.getByLabel("To", { exact: true }).fill("2026-12-01");
  await expect(page.getByRole("alert")).toContainText("start date is after the end date");
});

test("12. lab runs rule-based classification, copies JSON and reports Claude as not evaluated", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/lab");
  await page.getByLabel("Scenario").selectOption("Electrical outlet sparking");
  await page.getByRole("button", { name: "Run rule-based" }).click();
  const rule = page.getByTestId("lab-rule");
  await expect(rule).toContainText("ELECTRICAL_SPARKING");
  await expect(page.getByTestId("lab-rule-json")).toContainText('"urgency": "Emergency"');

  await page.getByTestId("lab-rule-json-copy").click();
  await expect(page.getByText("JSON copied to the clipboard.")).toBeVisible();
  const clipboard = await page.evaluate(() => navigator.clipboard.readText());
  expect(JSON.parse(clipboard).urgency).toBe("Emergency");

  await expect(page.getByTestId("lab-claude")).toContainText("Nothing is simulated in its place");
  await expect(page.getByTestId("eval-claude")).toContainText("Not evaluated");
  await expect(page.getByTestId("eval-rule-based")).toContainText("Emergency recall");
  await expect(page.getByTestId("eval-mocked")).toContainText("say nothing about model accuracy");
  await expect(page.getByTestId("eval-table").locator("tbody tr")).toHaveCount(38);

  await page.getByLabel("Only rule-based misses").check();
  const misses = await page.getByTestId("eval-table").locator("tbody tr").count();
  expect(misses).toBeGreaterThan(0);
  expect(misses).toBeLessThan(38);
});

test("13. live mode is unavailable by default and the UI says so", async ({ page, request }) => {
  const status = await request.get("/api/classify");
  expect(status.ok()).toBe(true);
  expect((await status.json()).liveEnabled).toBe(false);
  const post = await request.post("/api/classify", { data: { description: "Sink is leaking" } });
  expect(post.status()).toBe(503);

  await page.goto("/new");
  await expect(page.getByRole("radio", { name: /Live Claude/ })).toBeDisabled();
  await expect(page.getByText("Live Claude classification is disabled on this server.")).toBeVisible();
  await expect(page.getByText("Rule-based mode")).toBeVisible();

  await page.goto("/lab");
  await expect(page.getByRole("button", { name: "Run live Claude" })).toBeDisabled();
  await expect(page.getByTestId("lab-live-status")).toContainText("disabled");
});

test("14. changes persist across reloads and reset restores the demo data", async ({ page }) => {
  await openRequest(page, "REQ-1039");
  await detail(page).getByRole("button", { name: "Approve classification" }).click();
  await expect(detail(page).getByRole("button", { name: "Approved" })).toBeVisible();

  await page.reload();
  await expect(detail(page).getByRole("button", { name: "Approved" })).toBeVisible();
  await expect(page.getByTestId("kpi-awaiting-review")).toHaveText("7");

  const keys = await page.evaluate(() => Object.keys(localStorage));
  expect(keys.every((k) => k.startsWith("boroughtriage:v1:"))).toBe(true);
  const stored = await page.evaluate(() => Object.values(localStorage).join(" "));
  expect(stored).not.toMatch(/sk-ant|api[_-]?key|access[_-]?token/i);

  await page.getByRole("complementary", { name: "Primary" }).getByRole("button", { name: "Reset demo data" }).click();
  const dialog = page.getByRole("dialog", { name: "Reset demo data?" });
  await dialog.getByRole("button", { name: "Reset demo data" }).click();
  await expect(detail(page).getByRole("button", { name: "Approve classification" })).toBeVisible();
  await expect(page.getByTestId("kpi-awaiting-review")).toHaveText("8");
});

test("15. corrupted saved data is recovered instead of crashing", async ({ page }) => {
  await page.goto("/inbox");
  await page.evaluate(() => localStorage.setItem("boroughtriage:v1:workspace", "{not json"));
  await page.reload();
  await expect(page.getByText(/could not be used/)).toBeVisible();
  await expect(page.getByTestId("kpi-open-requests")).toHaveText("21");
});

test("16. unknown routes show a not-found page", async ({ page }) => {
  await page.goto("/does-not-exist");
  await expect(page.getByText("This page does not exist")).toBeVisible();
  await page.getByRole("link", { name: "Go to the maintenance inbox" }).click();
  await expect(page).toHaveURL(/\/inbox$/);
});

test("18. the theme toggle overrides the system setting and survives a reload", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/inbox");
  const theme = page.getByRole("complementary", { name: "Primary" }).getByRole("group", { name: "Theme" });
  const bodyColor = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const lightColor = await bodyColor();

  await theme.getByRole("button", { name: "Dark" }).click();
  await expect(theme.getByRole("button", { name: "Dark" })).toHaveAttribute("aria-pressed", "true");
  expect(await bodyColor()).not.toBe(lightColor);
  const darkColor = await bodyColor();

  // Another page saving its own preference must not undo the theme.
  await page.getByLabel("Sort requests").selectOption("newest");
  await page.reload();
  expect(await bodyColor()).toBe(darkColor);
  await expect(page.getByLabel("Sort requests")).toHaveValue("newest");

  // "Match system" hands control back to the operating system setting.
  await theme.getByRole("button", { name: "Match system" }).click();
  expect(await bodyColor()).toBe(lightColor);
  await page.emulateMedia({ colorScheme: "dark" });
  expect(await bodyColor()).toBe(darkColor);
});
