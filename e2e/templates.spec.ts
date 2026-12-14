import { expect, test, type Page } from "@playwright/test";

// The template demo (demo/templates) without its controls (?embed=1): the app frame as apps get it.
const BASE = "http://localhost:5181/";
const NOW = new Date("2026-11-20T10:00:00Z");

async function open(page: Page, query: string, path: string) {
  await page.clock.setFixedTime(NOW);
  await page.goto(`${BASE}?embed=1${query}#${path}`);
  await expect(page.locator("[data-update-state=loading]")).toHaveCount(0);
}

const pages: [string, string, string][] = [
  ["overview", "", "/"],
  ["breadcrumbs", "&app=crm", "/organizations/leipzig-community-foundation"],
  ["history-dark", "&app=logbook&theme=dark", "/timeline/LOG-48/history"],
  ["german", "&locale=de", "/requests/REQ-142/history"],
  ["settings", "", "/settings"],
];

for (const [name, query, path] of pages) {
  test(`app frame, ${name}`, async ({ page }) => {
    await open(page, query, path);
    await expect(page).toHaveScreenshot(`frame-${name}.png`);
  });
}

test("app frame, search with results", async ({ page }) => {
  await open(page, "", "/");
  await page.keyboard.press("Control+k");
  await page.keyboard.type("van");
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("option", { name: /Van booking/ })).toBeVisible();
  await expect(dialog).toHaveScreenshot("search.png");
});

test("administration has its own sidebar and returns to the previous page even when collapsed", async ({
  page,
}) => {
  await open(page, "", "/requests/REQ-142");
  await expect(page.getByRole("navigation", { name: "Main" }).getByText("Forms")).toHaveCount(0);
  await page.getByRole("link", { name: "Open the administration" }).click();
  const nav = page.getByRole("navigation", { name: "Administration" });
  await expect(nav.getByRole("link", { name: "Forms" })).toHaveAttribute("aria-current", "page");
  await expect(nav.getByText("Requests")).toHaveCount(0);
  await expect(page).toHaveScreenshot("frame-administration.png");
  await nav.getByRole("link", { name: "Teams" }).click();
  await page.keyboard.press("Control+b");
  await page.getByRole("link", { name: "Back to Helpdesk" }).click();
  await expect(page).toHaveURL(/#\/requests\/REQ-142$/);
});

test("app frame, keyboard shortcuts", async ({ page }) => {
  await open(page, "", "/");
  await page.keyboard.press("Control+/");
  const dialog = page.getByRole("dialog", { name: "Keyboard shortcuts" });
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveScreenshot("shortcuts.png");
  await page.keyboard.press("Escape");
  await page.keyboard.press("g");
  await expect(page.locator("[data-slot=go-hint]")).toHaveScreenshot("go-hint.png");
  await page.keyboard.press("r");
  await expect(page).toHaveURL(/#\/requests$/);
});

test("app frame, user menu", async ({ page }) => {
  await open(page, "", "/");
  await page.getByRole("button", { name: "Jane Doe", exact: true }).click();
  const menu = page.getByRole("menu");
  await expect(menu).toBeVisible();
  await expect(menu).toHaveScreenshot("user-menu.png");
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("administration keeps the parent link and a way out on a phone", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await open(page, "&locale=de", "/forms/it-request");
    await page.getByRole("link", { name: "Zurück zu Forms" }).click();
    await expect(page.getByRole("link", { name: "Zurück zu Helpdesk" })).toBeVisible();
    await page.getByRole("button", { name: "Seitenleiste ein- oder ausblenden" }).click();
    const nav = page.getByRole("navigation", { name: "Verwaltung" });
    await nav.getByRole("link", { name: "Teams" }).click();
    await expect(page).toHaveURL(/#\/teams$/);
    await expect(nav).toBeHidden();
    await page.getByRole("link", { name: "Verwaltung schließen" }).click();
    await expect(page).toHaveURL(/#\/$/);
  });

  test("app frame, sidebar and the way back", async ({ page }) => {
    await open(page, "", "/requests/REQ-142/history");
    await expect(page).toHaveScreenshot("frame-phone.png");
    await page.getByRole("button", { name: "Show or hide the sidebar" }).click();
    await expect(page).toHaveScreenshot("frame-phone-sidebar.png");
    await page.getByRole("link", { name: "My requests" }).click();
    await expect(page).toHaveURL(/#\/mine$/);
    await expect(page.locator("[data-mobile=true]")).toHaveCount(0);
  });

  test("sign-in page", async ({ page }) => {
    await open(page, "", "/sign-in");
    await expect(page).toHaveScreenshot("sign-in-phone.png");
  });
});

test("sign-in page", async ({ page }) => {
  await open(page, "", "/sign-in");
  await expect(page).toHaveScreenshot("sign-in.png");
});

test("the sidebar app name opens the switcher and other apps open in new tabs", async ({ page, context }) => {
  await context.route("https://people.example.org/", (route) => route.fulfill({ body: "People" }));
  await open(page, "&switcher=1&theme=dark", "/mine");
  const button = page.getByRole("button", { name: /Helpdesk.*Switch apps/ });
  await expect(button).toHaveScreenshot("switcher-button.png");
  await button.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menuitem", { name: "Helpdesk" })).toBeFocused();
  await expect(page).toHaveScreenshot("frame-switcher.png");
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("menuitem", { name: "People" })).toBeFocused();
  const opened = context.waitForEvent("page");
  await page.keyboard.press("Enter");
  const other = await opened;
  await expect(other).toHaveURL("https://people.example.org/");
  expect(await other.evaluate(() => window.opener)).toBeNull();
  await other.close();
  await expect(page).toHaveURL(/#\/mine$/);
  await expect(page.getByRole("menu")).toBeHidden();
});

test("a long app name leaves space for the switcher arrow", async ({ page }) => {
  await open(page, "&switcher=1", "/");
  const button = page.getByRole("button", { name: /Switch apps/ });
  await button.getByText("Helpdesk").evaluate((name) => {
    name.textContent = "Helpdesk for community organisations";
  });
  await expect(button.locator(".lucide-chevron-down")).toBeInViewport({ ratio: 1 });
});

test("app switcher keeps the sidebar sheet open on Escape", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await open(page, "&switcher=1", "/mine");
  await page.getByRole("button", { name: "Show or hide the sidebar" }).click();
  const button = page.getByRole("button", { name: /Helpdesk.*Switch apps/ });
  await button.click();
  await expect(page.getByRole("menuitem", { name: "People" })).toHaveAttribute(
    "href",
    "https://people.example.org",
  );
  await expect(page).toHaveScreenshot("phone-switcher.png");
  await page.keyboard.press("Escape");
  await expect(button).toBeFocused();
  await button.click();
  await page.getByRole("menuitem", { name: "Helpdesk" }).click();
  await expect(page).toHaveURL(/#\/$/);
  await expect(page.locator("[data-mobile=true]")).toHaveCount(0);
});
