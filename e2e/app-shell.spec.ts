import { expect, test } from "@playwright/test";

import {
  collectBrowserErrors,
  expectLanguage,
  expectNoAccessibilityViolations,
  expectNoBrowserErrors,
} from "./support/browser-assertions.ts";
import { managedUsers, mockCurrentUser } from "./support/console-fixtures.ts";
import { enableFastQueryRetries } from "./support/fast-retry.ts";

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

for (const width of [1024, 1280, 1600]) {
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

for (const width of [1024, 1280, 1600]) {
  test(`keeps Users headings, identity, and actions readable at ${width}px`, async ({
    page,
  }, testInfo) => {
    const errors = collectBrowserErrors(page);
    await page.setViewportSize({ width, height: 1024 });
    await page.route("**/api/users", async (route) => {
      await route.fulfill({
        json: [
          ...managedUsers,
          {
            ...managedUsers[1],
            id: "11111111-1111-4111-8111-111111111111",
            displayName: "Alexandra with a very long display name",
            username: "alexandra.with.a.long.username",
            email: "alexandra.with.a.long.email@example.com",
          },
        ],
      });
    });
    await page.goto("/users");

    const table = page.getByRole("table");
    const alice = table.getByRole("row").filter({ hasText: "Alice Smith" });
    const action = alice.getByRole("button", {
      name: "Actions for Alice Smith",
    });
    await expect(action).toBeVisible();

    for (const expanded of [true, false]) {
      if (!expanded) {
        await page.getByRole("button", { name: "收起侧边栏" }).click();
      }
      await expect(
        page.getByRole("complementary", { name: "Core Console 侧边栏" }),
      ).toHaveCSS("width", expanded ? "240px" : "56px");

      for (const heading of await table.getByRole("columnheader").all()) {
        const fits = await heading.evaluate((element) => {
          const range = document.createRange();
          range.selectNodeContents(element);
          const text = range.getBoundingClientRect();
          const cell = element.getBoundingClientRect();
          const style = getComputedStyle(element);
          return (
            text.left >= cell.left + parseFloat(style.paddingLeft) - 1 &&
            text.right <= cell.right - parseFloat(style.paddingRight) + 1
          );
        });
        expect(fits).toBe(true);
      }
      for (const cell of await alice.getByRole("cell").all()) {
        expect(
          await cell.evaluate(
            (element) => element.scrollWidth <= element.clientWidth,
          ),
        ).toBe(true);
      }
      for (const button of await table.getByRole("button").all()) {
        expect(
          await button.evaluate((element) => {
            const cell = element.closest("td")!;
            const bounds = cell.getBoundingClientRect();
            const control = element.getBoundingClientRect();
            const style = getComputedStyle(cell);
            return (
              control.left >= bounds.left + parseFloat(style.paddingLeft) - 1 &&
              control.right <= bounds.right - parseFloat(style.paddingRight) + 1
            );
          }),
        ).toBe(true);
      }
      expect(
        await table.evaluate((element) => {
          const container = element.parentElement!;
          return container.scrollWidth <= container.clientWidth;
        }),
      ).toBe(true);
      expect(
        await page.locator("body").evaluate((element) => element.scrollWidth),
      ).toBe(width);

      await page.getByRole("button", { name: "Add user" }).focus();
      await page.keyboard.press("Tab");
      await expect(
        table.getByRole("button", {
          name: "Actions for Core Console Operator",
        }),
      ).toBeFocused();
      await page.keyboard.press("Tab");
      await expect(action).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(page.getByRole("menuitem", { name: "Edit" })).toBeFocused();
      await page.keyboard.press("ArrowDown");
      await expect(
        page.getByRole("menuitem", { name: "Deactivate" }),
      ).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(action).toBeFocused();
      await expectNoAccessibilityViolations(
        page,
        page.getByRole("main"),
        testInfo,
      );
      await page.screenshot({
        path: testInfo.outputPath(
          `users-${expanded ? "expanded" : "collapsed"}.png`,
        ),
      });
    }
    expectNoBrowserErrors(errors);
  });
}

for (const state of ["empty", "database failure", "generic failure"] as const) {
  test(`distinguishes Users loading from ${state}`, async ({
    page,
  }, testInfo) => {
    const errors = collectBrowserErrors(page);
    await page.setViewportSize({ width: 1024, height: 1024 });
    if (state !== "empty") await enableFastQueryRetries(page);
    let releaseUsers!: () => void;
    const usersReady = new Promise<void>((resolve) => {
      releaseUsers = resolve;
    });
    let requests = 0;
    await page.route("**/api/users", async (route) => {
      requests += 1;
      await usersReady;
      await route.fulfill(
        state === "empty"
          ? { json: [] }
          : {
              status: 503,
              json: {
                code:
                  state === "database failure"
                    ? "database_unavailable"
                    : "unknown_error",
                detail:
                  "Database host db.internal.example refused the connection.",
                status: 503,
                title: "Service Unavailable",
                type: "about:blank",
              },
            },
      );
    });
    await page.goto("/users");

    const main = page.getByRole("main");
    const table = main.getByRole("table");
    const loading = table.getByRole("status");
    const addUser = main.getByRole("button", { name: "Add user" });
    await expect(loading).toHaveText("Loading users…");
    await expect(loading).toBeVisible();
    await expect(table.getByRole("alert")).toHaveCount(0);
    await expect(table.getByText("No users.", { exact: true })).toHaveCount(0);
    await addUser.focus();
    await expectNoAccessibilityViolations(page, main, testInfo);
    await page.screenshot({ path: testInfo.outputPath("users-loading.png") });

    const loadingColor = await loading.evaluate(
      (element) => getComputedStyle(element).color,
    );
    releaseUsers();

    if (state === "empty") {
      await expect(table.getByText("No users.", { exact: true })).toBeVisible();
      const description = table.getByText(
        "Users will appear here after they are added.",
      );
      await expect(description).toBeVisible();
      await expect(description).toHaveCSS("color", loadingColor);
      await expect(table.getByRole("alert")).toHaveCount(0);
    } else {
      const alert = table.getByRole("alert");
      await expect(alert).toBeVisible({ timeout: 15_000 });
      await expect(alert.getByText("Unable to load users")).toBeVisible();
      await expect(
        alert.getByText(
          state === "database failure"
            ? "Core Console cannot reach the user database. Try again later."
            : "Users could not be loaded.",
          { exact: true },
        ),
      ).toBeVisible();
      await expect(alert).not.toHaveCSS("color", loadingColor);
      await expect(alert.locator('svg[aria-hidden="true"]')).toBeVisible();
      await expect(table.getByText("No users.", { exact: true })).toHaveCount(
        0,
      );
      await expect(main.getByText(/db\.internal/)).toHaveCount(0);
    }
    await expect(loading).toHaveCount(0);
    await expect(table.getByRole("columnheader")).toHaveCount(5);
    await expect(addUser).toBeFocused();
    expect(
      await table.evaluate((element) => {
        const container = element.parentElement!;
        return container.scrollWidth <= container.clientWidth;
      }),
    ).toBe(true);
    await expectNoAccessibilityViolations(page, main, testInfo);
    await page.screenshot({ path: testInfo.outputPath(`users-${state}.png`) });

    await page.keyboard.press("Enter");
    const dialog = page.getByRole("dialog", { name: "Add user" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByLabel("Display name")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(dialog).not.toBeVisible();
    await expect(addUser).toBeFocused();

    expect(errors.pageErrors).toEqual([]);
    expect(errors.consoleErrors).toEqual(
      state === "empty"
        ? []
        : Array.from({ length: requests }, () =>
            expect.stringMatching(/Failed to load resource:.*503/),
          ),
    );
  });
}

test("opens Users management in the production shell", async ({
  page,
}, testInfo) => {
  const errors = collectBrowserErrors(page);
  await page.route("**/api/users", async (route) => {
    await route.fulfill({ json: managedUsers });
  });
  const sidebar = page.getByRole("complementary", {
    name: "Core Console 侧边栏",
  });

  await page.goto("/users");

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

  await page.getByRole("button", { name: "Add user" }).click();
  const dialog = page.getByRole("dialog", { name: "Add user" });
  await expect(dialog).toBeVisible();
  await expectLanguage(dialog, "en");
  await expect(dialog.getByLabel("Identity issuer *")).toBeEditable();
  await expectNoAccessibilityViolations(page, dialog, testInfo);
  await dialog.press("Escape");
  await expect(dialog).not.toBeVisible();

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
