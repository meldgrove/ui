import { expect, test, type Page } from "@playwright/test";

const NOW = new Date("2026-11-19T10:00:00Z");

async function open(page: Page, query: string) {
  await page.clock.setFixedTime(NOW);
  await page.goto(`/${query}`);
  // Every update button has its status.
  await expect(page.locator("[data-update-state=loading]")).toHaveCount(0);
  // The settings card has its status (any language).
  await expect(page.locator("dl").first()).toBeVisible();
}

const variants: [string, string][] = [
  ["light", ""],
  ["dark", "?theme=dark"],
  ["german", "?locale=de"],
  ["accent", "?accent=green"],
  ["accent-dark", "?accent=green&theme=dark"],
];

for (const [name, query] of variants) {
  test(`demo page, ${name}`, async ({ page }) => {
    await open(page, query);
    await expect(page).toHaveScreenshot(`page-${name}.png`, { fullPage: true });
  });
}

for (const state of ["available", "attention", "failed", "installing"]) {
  test(`update popover, ${state}`, async ({ page }) => {
    await open(page, "");
    await page.locator(`[data-demo-update=${state}] button`).click();
    const popover = page.locator("[data-slot=popover-content]");
    await expect(popover).toBeVisible();
    await expect(popover).toHaveScreenshot(`popover-${state}.png`);
  });
}

test("update popover in dark and German", async ({ page }) => {
  await open(page, "?theme=dark&locale=de");
  await page.locator("[data-demo-update=available] button").click();
  const popover = page.locator("[data-slot=popover-content]");
  await expect(popover).toContainText("Update verfügbar");
  await expect(popover).toHaveScreenshot("popover-available-dark-de.png");
});

test("confirm dialog before an install", async ({ page }) => {
  await open(page, "");
  await page.locator("[data-demo-update=available] button").click();
  await page.getByRole("button", { name: "Install now" }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("Install 0.2.1 now?");
  await expect(dialog).toHaveScreenshot("confirm-install.png");
});

test("one-time main confirmation names the exact build and cancels without installing", async ({ page }) => {
  await open(page, "");
  await page.getByRole("button", { name: "Install 0.2.1-main.5…" }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("Install 0.2.1-main.5 now?");
  await expect(dialog).toContainText("ab7c52130f8b");
  await expect(dialog).toHaveScreenshot("confirm-main.png");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();
});

test("an explicit save changes the mode, including on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, "");
  const choices = page.getByRole("radiogroup", { name: "Update mode" });
  const save = page.getByRole("button", { name: "Save update mode" });
  await expect(choices.getByRole("radio", { name: "Stable", exact: true })).toBeChecked();
  for (const name of ["Unstable", "Main", "Manual only", "Stable"]) {
    await choices.getByRole("radio", { name, exact: true }).click();
    await expect(save).toBeEnabled();
    await save.click();
    await expect(save).toBeDisabled();
    await expect(choices.getByRole("radio", { name, exact: true })).toBeChecked();
    await expect(page.locator("dd").filter({ hasText: new RegExp("^" + name + "$") })).toBeVisible();
  }
  expect(await choices.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
});

test("the server repair command fits on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, "?settings=unreachable");
  const card = page.locator('[data-slot="card"]').filter({ hasText: "sudo ./meldgrove repair example" });
  await expect(card).toContainText("The update service is not reachable.");
  expect(await card.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
  await expect(card).toHaveScreenshot("repair.png");
});
