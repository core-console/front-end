import { expect, test } from "@playwright/test";

import {
  collectBrowserErrors,
  expectLanguage,
  expectNoAccessibilityViolations,
  expectNoBrowserErrors,
} from "./support/browser-assertions.ts";
import { managedUsers, mockCurrentUser } from "./support/console-fixtures.ts";

test.beforeEach(async ({ page }) => {
  await mockCurrentUser(page);
});

test("opens the home page", async ({ page }, testInfo) => {
  const errors = collectBrowserErrors(page);
  const sidebar = page.getByRole("complementary", {
    name: "Core Console 侧边栏",
  });

  await page.goto("/");

  await expect(
    page.getByRole("heading", { level: 1, name: "Home" }),
  ).toBeVisible();
  await expect(page.getByText("欢迎使用 Core Console。")).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expectLanguage(page.getByText("欢迎使用 Core Console。"), "zh-CN");
  await expectLanguage(sidebar, "zh-CN");
  await expectLanguage(page.getByRole("heading", { name: "Home" }), "en");
  await expect(sidebar).toBeVisible();
  await expect(page.getByRole("button", { name: "收起侧边栏" })).toBeVisible();
  await expect(page.getByRole("button", { name: "收起侧边栏" })).toHaveCSS(
    "background-color",
    "rgba(0, 0, 0, 0)",
  );
  await expectNoAccessibilityViolations(page, sidebar, testInfo);
  await page.getByRole("button", { name: "收起侧边栏" }).click();
  await expect(page.getByRole("button", { name: "展开侧边栏" })).toBeVisible();
  await expectNoAccessibilityViolations(page, sidebar, testInfo);
  expectNoBrowserErrors(errors);
});

for (const width of [1024, 1440]) {
  test(`preserves sidebar hover, keyboard, and layout at ${width}px`, async ({
    page,
  }, testInfo) => {
    const errors = collectBrowserErrors(page);
    await page.setViewportSize({ width, height: 1024 });
    await page.goto("/");

    const home = page.getByRole("heading", { level: 1, name: "Home" });
    const sidebar = page.getByRole("complementary", {
      name: "Core Console 侧边栏",
    });
    const navigation = page.getByRole("navigation", { name: "主导航" });
    const toggle = page.getByRole("button", { name: "收起侧边栏" });

    await expect(home).toBeVisible();
    await expect(sidebar).toHaveCSS("width", "240px");
    await expect(toggle).toHaveAttribute("aria-controls", "app-sidebar");
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expect(toggle).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    await expect(navigation.getByRole("link")).toHaveCount(3);
    await expect(
      navigation.getByRole("link", { name: "Home" }),
    ).toHaveAttribute("aria-current", "page");
    await expect(navigation.getByText("Settings")).toBeVisible();
    await expect(
      navigation.getByRole("link", { name: "Settings" }),
    ).toHaveCount(0);

    await toggle.hover();
    await expect(toggle).toHaveCSS("background-color", "rgb(243, 243, 254)");
    await expect(page.getByText("收起侧边栏", { exact: true })).toBeVisible();
    await expectLanguage(
      page.getByText("收起侧边栏", { exact: true }),
      "zh-CN",
    );
    await home.hover();
    await expect(toggle).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");

    await navigation.getByRole("link", { name: "Home" }).focus();
    await page.keyboard.press("Tab");
    await expect(navigation.getByRole("link", { name: "Users" })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(
      navigation.getByRole("link", { name: "Finance" }),
    ).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(toggle).toBeFocused();
    await expect(toggle).toHaveCSS("border-color", "rgb(0, 74, 198)");
    await expect(toggle).not.toHaveCSS("box-shadow", "none");
    await expect(toggle).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");

    await page.keyboard.press("Space");
    const expand = page.getByRole("button", { name: "展开侧边栏" });
    await expect(expand).toBeFocused();
    await expect(expand).toHaveAttribute("aria-expanded", "false");
    await expect(sidebar).toHaveCSS("width", "56px");
    await expect(expand).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    await expand.hover();
    await expect(expand).toHaveCSS("background-color", "rgb(243, 243, 254)");
    await home.hover();
    await expect(expand).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    await expectNoAccessibilityViolations(page, sidebar, testInfo);

    await page.keyboard.press("Enter");
    await expect(toggle).toBeFocused();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expect(sidebar).toHaveCSS("width", "240px");
    await expect(page).toHaveURL("/");
    await expect(page.getByRole("main")).toHaveCSS("min-width", "0px");
    expect(
      await page.locator("body").evaluate((body) => body.scrollWidth),
    ).toBe(width);
    await expectNoAccessibilityViolations(page, sidebar, testInfo);
    expectNoBrowserErrors(errors);
  });
}

test("opens Users management in the production shell", async ({
  page,
}, testInfo) => {
  const errors = collectBrowserErrors(page);
  let releaseUsers!: () => void;
  const usersReady = new Promise<void>((resolve) => {
    releaseUsers = resolve;
  });
  let firstRequest = true;
  let users = managedUsers;
  await page.route("**/api/users", async (route) => {
    if (firstRequest) {
      firstRequest = false;
      await usersReady;
    }
    await route.fulfill({ json: users });
  });
  const sidebar = page.getByRole("complementary", {
    name: "Core Console 侧边栏",
  });
  const main = page.getByRole("main");
  const table = main.getByRole("table");

  await page.goto("/users");

  await expect(table.getByRole("status")).toHaveText("Loading users…");
  await expect(table.getByRole("alert")).toHaveCount(0);
  releaseUsers();

  await expect(
    page.getByRole("heading", { level: 1, name: "Users" }),
  ).toBeVisible();
  await expect(
    page.getByRole("cell", { exact: true, name: "Alice Smith" }),
  ).toBeVisible();
  await expect(page.getByRole("cell", { name: "Inactive" })).toBeVisible();
  await expectLanguage(page.getByRole("cell", { name: "Inactive" }), "en");
  await expect(page.getByRole("link", { name: "Users" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expectNoAccessibilityViolations(page, sidebar, testInfo);

  const addUser = main.getByRole("button", { name: "Add user" });
  await addUser.click();
  const dialog = page.getByRole("dialog", { name: "Add user" });
  await expect(dialog).toBeVisible();
  await expectLanguage(dialog, "en");
  await expect(dialog.getByLabel("Identity issuer *")).toBeEditable();
  await expect(dialog.getByLabel("Display name")).toBeFocused();
  await expectNoAccessibilityViolations(page, dialog, testInfo);
  await dialog.press("Escape");
  await expect(dialog).not.toBeVisible();
  await expect(addUser).toBeFocused();

  users = [];
  await page.reload();
  await expect(table.getByText("No users.", { exact: true })).toBeVisible();
  await expect(
    table.getByText("Users will appear here after they are added."),
  ).toBeVisible();
  await expect(table.getByRole("alert")).toHaveCount(0);
  await expect(table.getByRole("columnheader")).toHaveCount(5);
  await expectNoAccessibilityViolations(page, main, testInfo);

  expectNoBrowserErrors(errors);
});

test("renders the frontend 404 page for an unknown route", async ({
  page,
}, testInfo) => {
  const errors = collectBrowserErrors(page);
  const sidebar = page.getByRole("complementary", {
    name: "Core Console 侧边栏",
  });

  await page.goto("/missing-page");

  await expect(page).toHaveURL(/\/missing-page$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "页面不存在" }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "返回 Home" })).toBeVisible();
  await expectNoAccessibilityViolations(page, sidebar, testInfo);
  expectNoBrowserErrors(errors);
});
