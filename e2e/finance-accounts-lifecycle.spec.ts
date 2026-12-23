import { expect, test, type Locator, type Page } from "@playwright/test";

import { AccountResponse } from "../src/api/generated/schemas/index.ts";

import { waitForAnimations } from "./support/axe.ts";
import {
  collectBrowserErrors,
  expectNoAccessibilityViolations,
  expectNoBrowserErrors,
} from "./support/browser-assertions.ts";
import { mockCurrentUser } from "./support/console-fixtures.ts";
import { financeLedgers } from "./support/finance-fixtures.ts";
import {
  mockFinanceCurrencies,
  mockFinanceLedgers,
  mockJsonRoute,
} from "./support/route-mocks.ts";

const ledger = financeLedgers[0]!;
const glossaryPattern = /\b(Accounts?|Ledger|Finance|Transactions?)\b/g;
const legacyEnglishPattern =
  /Create account|Edit |Save changes|Cancel|Archive Account|Archiving|Correct nature or currency|New nature|New currency|Apply correction|Return to Accounts|Opening balance|Tracking start date|Account name|No longer available|temporarily unavailable|does not delete|outcome is unknown|Target Account|Command not admitted/i;

const account = (
  id: string,
  name: string,
  nature: "asset" | "liability",
  currency: "CNY" | "USD" | "JPY",
  status: "active" | "archived",
  opening: string,
  current: string,
  trackingStartDate: string,
) =>
  AccountResponse.parse({
    currency,
    currentBalance: { amount: current, currency },
    id,
    name,
    nature,
    openingBalance: { amount: opening, currency },
    status,
    trackingStartDate,
  });

const SHARED_1 = account(
  "20000000-0000-4000-8000-000000000001",
  "Shared reserve",
  "asset",
  "CNY",
  "active",
  "1000.00",
  "1000.00",
  "2026-01-01",
);
const SHARED_2 = account(
  "20000000-0000-4000-8000-000000000002",
  "Shared reserve",
  "asset",
  "CNY",
  "active",
  "2000.00",
  "2500.00",
  "2026-01-01",
);
const SHARED_ARCHIVED = account(
  "20000000-0000-4000-8000-000000000003",
  "Shared reserve",
  "asset",
  "CNY",
  "archived",
  "0.00",
  "0.00",
  "2024-05-01",
);
const OPERATING = account(
  "10000000-0000-4000-8000-000000000005",
  "Operating cash",
  "asset",
  "CNY",
  "active",
  "1000.00",
  "18420.35",
  "2026-01-01",
);
const CASH_RESERVE = account(
  "33333333-3333-4333-8333-333333333333",
  "Cash reserve",
  "asset",
  "JPY",
  "archived",
  "12000",
  "9007199254740993",
  "2026-09-01",
);
const LEGACY = account(
  "10000000-0000-4000-8000-000000000008",
  "Legacy travel card",
  "liability",
  "USD",
  "archived",
  "0.00",
  "-120000.00",
  "2021-06-01",
);
const ERROR_DATASET = [
  OPERATING,
  SHARED_1,
  SHARED_2,
  CASH_RESERVE,
  LEGACY,
  SHARED_ARCHIVED,
];
const UNBROKEN_NAME =
  "MERIDIANTREASURYOPERATINGRESERVE2026REGIONAPACSETTLEMENTPAYROLLCLEARINGDESK0002ACCOUNTIDENTIFIER";
const UNBROKEN = account(
  "30000000-0000-4000-8000-000000000001",
  UNBROKEN_NAME,
  "asset",
  "USD",
  "active",
  "250000.00",
  "12345678901234567891.12",
  "2024-03-15",
);

const problem = (status: number, code: string, detail: string) => ({
  code,
  detail,
  status,
  title:
    status === 404
      ? "Not Found"
      : status === 409
        ? "Conflict"
        : "Service Unavailable",
  type: "about:blank",
});

test.beforeEach(async ({ page }) => {
  await mockCurrentUser(page);
});

const openAccounts = async (page: Page, accounts: unknown) => {
  await mockFinanceLedgers(page);
  await mockFinanceCurrencies(page);
  await mockJsonRoute(page, "**/api/finance/ledgers/*/accounts", accounts);
  await page.goto(`/finance/accounts?ledger=${ledger.id}`);
  const region = page.getByRole("region", { exact: true, name: "Accounts" });
  await expect(
    region.getByRole("heading", { name: "启用的 Account" }),
  ).toBeVisible();
  return region;
};

const expectInViewport = async (
  target: Locator,
  viewport: { height: number; width: number },
) => {
  const box = await target.boundingBox();
  expect(box, "target has measurable bounds").not.toBeNull();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.y).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(viewport.width + 1);
  expect(box!.y + box!.height).toBeLessThanOrEqual(viewport.height + 1);
  const hit = await target.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const point = document.elementFromPoint(
      rect.left + rect.width / 2,
      rect.top + rect.height / 2,
    );
    return {
      contained: point === element || Boolean(point && element.contains(point)),
      hit: point
        ? `${point.tagName}.${typeof point.className === "string" ? point.className : ""}`
        : null,
      rect: {
        height: rect.height,
        left: rect.left,
        top: rect.top,
        width: rect.width,
      },
      scrollY: window.scrollY,
    };
  });
  expect(
    hit.contained,
    `target is unobscured at its center: ${JSON.stringify(hit)}`,
  ).toBe(true);
};

const openMenu = async (page: Page, region: Locator, label: string) => {
  await region.getByRole("button", { name: `Account 操作：${label}` }).click();
  const menu = page.getByRole("menu");
  await expect(menu).toBeVisible();
  return menu;
};

const expectFullyLocalized = async (surface: Locator) => {
  await expect(surface).toBeVisible();
  const text = await surface.innerText();
  expect(text).not.toMatch(legacyEnglishPattern);
  const unmarkedTerms = await surface.evaluate((element, source) => {
    const pattern = new RegExp(source);
    const violations: string[] = [];
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const value = node.textContent ?? "";
      if (!value.match(pattern)) continue;
      const parent = node.parentElement;
      if (!parent || parent.closest('[lang="en"]')) continue;
      const style = getComputedStyle(parent);
      if (style.display === "none" || style.visibility === "hidden") continue;
      violations.push(value.trim().slice(0, 120));
    }
    return violations;
  }, glossaryPattern.source);
  expect(
    unmarkedTerms,
    "glossary terms outside an English language boundary",
  ).toEqual([]);
};

test("duplicate-name Edit dialog keeps stable identity, visible success Alert, zh-CN copy, and keyboard focus", async ({
  page,
}, testInfo) => {
  test.setTimeout(90_000);
  const errors = collectBrowserErrors(page);
  const secondId = SHARED_2.id;
  const secondLabel = `Shared reserve（Account ID ${secondId}）`;
  let listed: AccountResponse[] = [SHARED_1, SHARED_2, SHARED_ARCHIVED];
  await mockFinanceLedgers(page);
  await mockFinanceCurrencies(page);
  await page.route("**/api/finance/ledgers/*/accounts", async (route) => {
    await route.fulfill({ json: listed });
  });
  await page.route(
    "**/api/finance/ledgers/*/accounts/*/archive",
    async (route) => {
      const id = route.request().url().split("/").at(-2);
      const target = listed.find((entry) => entry.id === id)!;
      const archived = AccountResponse.parse({ ...target, status: "archived" });
      listed = listed.map((entry) => (entry.id === id ? archived : entry));
      await route.fulfill({ json: archived });
    },
  );
  await page.route(
    "**/api/finance/ledgers/*/accounts/*/unarchive",
    async (route) => {
      const id = route.request().url().split("/").at(-2);
      const target = listed.find((entry) => entry.id === id)!;
      const active = AccountResponse.parse({ ...target, status: "active" });
      listed = listed.map((entry) => (entry.id === id ? active : entry));
      await route.fulfill({ json: active });
    },
  );
  await page.route("**/api/finance/ledgers/*/accounts/*", async (route) => {
    if (route.request().method() !== "PATCH") {
      await route.fallback();
      return;
    }
    const body = route.request().postDataJSON() as {
      openingBalance: { amount: string; currency: string };
      trackingStartDate: string;
      name: string;
    };
    const target = listed.find((entry) => entry.id === secondId)!;
    const updated = AccountResponse.parse({
      ...target,
      name: body.name,
      openingBalance: body.openingBalance,
      trackingStartDate: body.trackingStartDate,
    });
    listed = listed.map((entry) => (entry.id === secondId ? updated : entry));
    await route.fulfill({ json: updated });
  });

  await page.setViewportSize({ height: 900, width: 1440 });
  await page.goto(`/finance/accounts?ledger=${ledger.id}`);
  const region = page.getByRole("region", { exact: true, name: "Accounts" });
  const activeHeading = region.getByRole("heading", { name: "启用的 Account" });
  await expect(activeHeading).toBeVisible();
  await expect
    .poll(() =>
      activeHeading.evaluate((element) =>
        element.closest("[lang]")?.getAttribute("lang"),
      ),
    )
    .toBe("zh-CN");
  await expect(page.locator("main")).toHaveAttribute("lang", "en");
  await expectFullyLocalized(region);
  await expectNoAccessibilityViolations(page, region, testInfo);

  const editButton = region.getByRole("button", {
    name: `编辑 ${secondLabel}`,
  });
  await test.step("Edit dialog shows duplicate name, visible short ID, full accessible UUID and localized copy", async () => {
    await editButton.click();
    const dialog = page.getByRole("dialog", {
      name: "编辑 Shared reserve（Account ID 00000002）",
    });
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAttribute("lang", "zh-CN");
    await waitForAnimations(page);
    const heading = dialog.getByRole("heading", {
      name: "编辑 Shared reserve（Account ID 00000002）",
    });
    await expect(heading).toBeVisible();
    await expect(heading).toContainText("Account ID 00000002");
    await expect(heading).toHaveAttribute("title", `Account ID ${secondId}`);
    await expect(dialog).toHaveAccessibleDescription(
      `当前 Account：Shared reserve（Account ID ${secondId}）。更改常规 Account 信息，不改变其财务语义。`,
    );
    const dialogText = (await dialog.innerText()).replace(/\s+/g, " ");
    expect(dialogText).not.toContain("(");
    expect(dialogText).not.toContain(")");
    expect(dialogText).toContain(`（Account ID ${secondId}）`);
    await expect(dialog.getByLabel("Account 名称")).toHaveValue(
      "Shared reserve",
    );
    await expect(dialog.getByLabel("期初余额")).toHaveValue("2000.00");
    await expect(dialog.getByLabel("跟踪起始日期")).toHaveValue("2026-01-01");
    await expect(dialog.getByText("资产", { exact: true })).toBeVisible();
    await expect(dialog.getByText("CNY", { exact: true })).toBeVisible();
    await expect(
      dialog.getByText("2,500.00 CNY", { exact: true }),
    ).toBeVisible();
    await expect(dialog.getByRole("button", { name: "取消" })).toBeVisible();
    await expect(
      dialog.getByRole("button", { name: "保存更改" }),
    ).toBeEnabled();
    await expect(dialog.getByRole("button", { name: "关闭" })).toBeVisible();
    await expectFullyLocalized(dialog);
    await expectNoAccessibilityViolations(page, dialog, testInfo);
  });

  await test.step("keyboard Tab and Escape keep focus within the dialog and return it to the edit invoker", async () => {
    const dialog = page.getByRole("dialog", {
      name: "编辑 Shared reserve（Account ID 00000002）",
    });
    const name = dialog.getByLabel("Account 名称");
    await expect(name).toBeFocused();
    const save = dialog.getByRole("button", { name: "保存更改" });
    for (let index = 0; index < 15; index += 1) {
      if (await save.evaluate((element) => element === document.activeElement))
        break;
      await page.keyboard.press("Tab");
    }
    await expect(save).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(dialog).not.toBeVisible();
    await expect(editButton).toBeFocused();
  });

  await test.step("saving shows a visible zh-CN success Alert with full identity that does not auto-dismiss", async () => {
    await editButton.click();
    const dialog = page.getByRole("dialog", {
      name: "编辑 Shared reserve（Account ID 00000002）",
    });
    const openingBalance = dialog.getByLabel("期初余额");
    await openingBalance.fill("11000.00");
    await dialog.getByRole("button", { name: "保存更改" }).click();
    await expect(dialog).not.toBeVisible();
    const status = region.getByRole("status");
    await expect(status).toContainText(
      `已更新 Shared reserve（Account ID ${secondId}）。`,
    );
    await expect(status).toBeVisible();
    const bounds = await status.boundingBox();
    expect(bounds?.height).toBeGreaterThan(20);
    expect(bounds?.width).toBeGreaterThan(200);
    await expect(status.getByText("Account", { exact: true })).toHaveAttribute(
      "lang",
      "en",
    );
    await expectFullyLocalized(region);
    // Blurring the focused trigger and opening another row's menu must not dismiss the Alert.
    await region
      .getByRole("button", {
        name: `Account 操作：Shared reserve（Account ID ${SHARED_1.id}）`,
      })
      .click();
    const menu = page.getByRole("menu");
    await expect(menu).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(menu).not.toBeVisible();
    await expect(status).toContainText(
      `已更新 Shared reserve（Account ID ${secondId}）。`,
    );
    await expect(status).toBeVisible();
    await expectNoAccessibilityViolations(page, region, testInfo);
  });

  await test.step("Archive confirmation and unarchive feedback keep localized identity and language boundaries", async () => {
    await openMenu(page, region, secondLabel);
    await page
      .getByRole("menuitem", { name: `归档 Account：${secondLabel}` })
      .click();
    const confirmation = page.getByRole("alertdialog", {
      name: `归档 ${secondLabel}？`,
    });
    await expect(confirmation).toBeVisible();
    await expect(confirmation).toHaveAttribute("lang", "zh-CN");
    await waitForAnimations(page);
    await expect(confirmation).toContainText(`目标 Account：${secondLabel}。`);
    await expect(confirmation).toContainText("归档不会删除此 Account");
    await expect(confirmation).toContainText("会保留其历史 Transactions");
    await expect(confirmation).toContainText("仍计入当前财务状况的计算");
    await expect(confirmation).toContainText(
      "并会将其排除在普通新建 Transaction 的引用之外",
    );
    await expect(
      confirmation.getByRole("button", { name: "取消" }),
    ).toBeFocused();
    await expectFullyLocalized(confirmation);
    await expectNoAccessibilityViolations(page, confirmation, testInfo);
    await page.keyboard.press("Escape");
    await expect(confirmation).not.toBeVisible();
    await expect(
      region.getByRole("button", { name: `Account 操作：${secondLabel}` }),
    ).toBeFocused();

    await openMenu(page, region, secondLabel);
    await page
      .getByRole("menuitem", { name: `归档 Account：${secondLabel}` })
      .click();
    const dialog = page.getByRole("alertdialog", {
      name: `归档 ${secondLabel}？`,
    });
    await dialog.getByRole("button", { name: "归档 Account" }).click();
    await expect(dialog).not.toBeVisible();
    const status = region.getByRole("status");
    await expect(status).toContainText(
      `已归档 Shared reserve（Account ID ${secondId}）。`,
    );
    await expect(status).toBeVisible();
    await expectFullyLocalized(region);
    await expect(
      region.getByRole("button", { name: `Account 操作：${secondLabel}` }),
    ).toBeFocused();

    await openMenu(page, region, secondLabel);
    await page
      .getByRole("menuitem", { name: `取消归档 Account：${secondLabel}` })
      .click();
    await expect(status).toContainText(
      `已取消归档 Shared reserve（Account ID ${secondId}）。`,
    );
    await expect(status).toBeVisible();
    await expect(
      region.getByRole("button", { name: `Account 操作：${secondLabel}` }),
    ).toBeFocused();
    await expectFullyLocalized(region);
    await expectNoAccessibilityViolations(page, region, testInfo);
  });

  expectNoBrowserErrors(errors);
});

test("archive not-found shows a visible contextual error near the list and focuses the error alert", async ({
  page,
}, testInfo) => {
  test.setTimeout(60_000);
  const errors = collectBrowserErrors(page);
  let listed = [...ERROR_DATASET];
  await mockFinanceLedgers(page);
  await mockFinanceCurrencies(page);
  await page.route("**/api/finance/ledgers/*/accounts", async (route) => {
    await route.fulfill({ json: listed });
  });
  await page.route(
    "**/api/finance/ledgers/*/accounts/*/archive",
    async (route) => {
      const id = route.request().url().split("/").at(-2);
      listed = listed.filter((entry) => entry.id !== id);
      await route.fulfill({
        json: problem(
          404,
          "finance_account_not_found",
          "internal account identifier secret",
        ),
        status: 404,
      });
    },
  );
  await page.setViewportSize({ height: 900, width: 1024 });
  await page.goto(`/finance/accounts?ledger=${ledger.id}`);
  const region = page.getByRole("region", { exact: true, name: "Accounts" });
  await expect(
    region.getByRole("heading", { name: "启用的 Account" }),
  ).toBeVisible();

  await openMenu(page, region, OPERATING.name);
  await page
    .getByRole("menuitem", { name: "归档 Account：Operating cash" })
    .click();
  const confirmation = page.getByRole("alertdialog", {
    name: "归档 Operating cash？",
  });
  await expect(confirmation).toBeVisible();
  await expect(confirmation).toHaveAttribute("lang", "zh-CN");
  await confirmation.getByRole("button", { name: "归档 Account" }).click();
  await expect(confirmation).not.toBeVisible();
  await expect(
    region.getByRole("article", { name: OPERATING.name }),
  ).toHaveCount(0);

  const error = region.getByRole("alert");
  await expect(error).toBeVisible();
  await expect(error).toBeFocused();
  await expect(error).toHaveAttribute("tabindex", "-1");
  await expect(error).toContainText(
    "无法归档 Operating cash：此 Account 已不可用。请刷新列表后重试。",
  );
  await expect(error).not.toContainText("internal account identifier secret");
  await expect(error.getByText("Account", { exact: true })).toHaveAttribute(
    "lang",
    "en",
  );
  await waitForAnimations(page);
  await expectInViewport(error, { height: 900, width: 1024 });
  const errorBox = await error.boundingBox();
  const listBox = await region
    .getByRole("heading", { name: "启用的 Account" })
    .boundingBox();
  expect(errorBox!.y).toBeLessThan(listBox!.y);
  expect(
    await page.evaluate(() => document.activeElement === document.body),
  ).toBe(false);
  await expectFullyLocalized(region);
  await expectNoAccessibilityViolations(page, region, testInfo);
  expect(errors.pageErrors).toEqual([]);
  expect(errors.consoleErrors).toEqual([
    expect.stringMatching(/Failed to load resource:.*404/),
  ]);
});

test("unarchive 503 and 404 show visible identity errors and recover focus without landing on BODY or a closed menu item", async ({
  page,
}, testInfo) => {
  test.setTimeout(90_000);
  const errors = collectBrowserErrors(page);
  let listed = [...ERROR_DATASET];
  let unarchiveMode: "unavailable" | "not-found" = "unavailable";
  await mockFinanceLedgers(page);
  await mockFinanceCurrencies(page);
  await page.route("**/api/finance/ledgers/*/accounts", async (route) => {
    await route.fulfill({ json: listed });
  });
  await page.route(
    "**/api/finance/ledgers/*/accounts/*/unarchive",
    async (route) => {
      if (unarchiveMode === "unavailable") {
        await route.fulfill({
          json: problem(
            503,
            "database_unavailable",
            "postgres.internal.example refused connection secret",
          ),
          status: 503,
        });
        return;
      }
      const id = route.request().url().split("/").at(-2);
      listed = listed.filter((entry) => entry.id !== id);
      await route.fulfill({
        json: problem(
          404,
          "finance_account_not_found",
          "internal account identifier secret",
        ),
        status: 404,
      });
    },
  );
  await page.setViewportSize({ height: 900, width: 1024 });
  await page.goto(`/finance/accounts?ledger=${ledger.id}`);
  const region = page.getByRole("region", { exact: true, name: "Accounts" });
  await expect(
    region.getByRole("heading", { name: "启用的 Account" }),
  ).toBeVisible();

  await test.step("503 keeps the archived row, focuses the error alert, and shows it above the list", async () => {
    await openMenu(page, region, CASH_RESERVE.name);
    await page
      .getByRole("menuitem", { name: "取消归档 Account：Cash reserve" })
      .click();
    await expect(page.getByRole("menu")).not.toBeVisible();
    const error = region.getByRole("alert");
    await expect(error).toBeVisible();
    await expect(error).toContainText(
      "无法取消归档 Cash reserve：Accounts 暂时不可用，请稍后重试。",
    );
    await expect(error).not.toContainText("postgres.internal.example");
    await expect(error.getByText("Accounts", { exact: true })).toHaveAttribute(
      "lang",
      "en",
    );
    const trigger = region.getByRole("button", {
      name: `Account 操作：${CASH_RESERVE.name}`,
    });
    await expect(error).toBeFocused();
    await expect(error).toHaveAttribute("tabindex", "-1");
    await expect(trigger).toBeEnabled();
    await expect(
      region.getByRole("article", { name: CASH_RESERVE.name }),
    ).toBeVisible();
    await expectInViewport(error, { height: 900, width: 1024 });
    const errorBox = await error.boundingBox();
    const listBox = await region
      .getByRole("heading", { name: "启用的 Account" })
      .boundingBox();
    expect(errorBox!.y).toBeLessThan(listBox!.y);
    await expectFullyLocalized(region);
    await expectNoAccessibilityViolations(page, region, testInfo);
  });

  await test.step("404 removes the stale row and moves focus to the error alert", async () => {
    unarchiveMode = "not-found";
    await openMenu(page, region, CASH_RESERVE.name);
    await page
      .getByRole("menuitem", { name: "取消归档 Account：Cash reserve" })
      .click();
    await expect(
      region.getByRole("article", { name: CASH_RESERVE.name }),
    ).toHaveCount(0);
    const error = region.getByRole("alert");
    await expect(error).toBeVisible();
    await expect(error).toBeFocused();
    await expect(error).toContainText(
      "无法取消归档 Cash reserve：此 Account 已不可用。请刷新列表后重试。",
    );
    await expect(error).not.toContainText("internal account identifier secret");
    await expect(error).toHaveAttribute("tabindex", "-1");
    await expectInViewport(error, { height: 900, width: 1024 });
    expect(
      await page.evaluate(() => document.activeElement === document.body),
    ).toBe(false);
    await expectFullyLocalized(region);
    await expectNoAccessibilityViolations(page, region, testInfo);
  });
  expect(errors.pageErrors).toEqual([]);
  expect(errors.consoleErrors).toEqual([
    expect.stringMatching(/Failed to load resource:.*503/),
    expect.stringMatching(/Failed to load resource:.*404/),
  ]);
});

test("archive generic 503 stays retryable in the dialog while semantics-lock 409 keeps values and focus recovery", async ({
  page,
}, testInfo) => {
  test.setTimeout(90_000);
  let archiveCalls = 0;
  let listed = [...ERROR_DATASET];
  await mockFinanceLedgers(page);
  await mockFinanceCurrencies(page);
  await page.route("**/api/finance/ledgers/*/accounts", async (route) => {
    await route.fulfill({ json: listed });
  });
  await page.route(
    "**/api/finance/ledgers/*/accounts/*/archive",
    async (route) => {
      archiveCalls += 1;
      if (archiveCalls === 1) {
        await route.fulfill({
          json: problem(
            503,
            "database_unavailable",
            "postgres.internal.example secret",
          ),
          status: 503,
        });
        return;
      }
      const id = route.request().url().split("/").at(-2);
      const target = listed.find((entry) => entry.id === id)!;
      const archived = AccountResponse.parse({ ...target, status: "archived" });
      listed = listed.map((entry) => (entry.id === id ? archived : entry));
      await route.fulfill({ json: archived });
    },
  );
  await page.route("**/api/finance/ledgers/*/accounts/*", async (route) => {
    if (route.request().method() !== "PATCH") {
      await route.fallback();
      return;
    }
    await route.fulfill({
      json: problem(
        409,
        "finance_account_semantics_locked",
        "internal movement row 42 secret",
      ),
      status: 409,
    });
  });
  const errors = collectBrowserErrors(page);
  await page.setViewportSize({ height: 900, width: 1024 });
  await page.goto(`/finance/accounts?ledger=${ledger.id}`);
  const region = page.getByRole("region", { exact: true, name: "Accounts" });
  await expect(
    region.getByRole("heading", { name: "启用的 Account" }),
  ).toBeVisible();

  await test.step("generic archive failure keeps the dialog open with an in-dialog identity error and retries", async () => {
    await openMenu(page, region, OPERATING.name);
    await page
      .getByRole("menuitem", { name: "归档 Account：Operating cash" })
      .click();
    const dialog = page.getByRole("alertdialog", {
      name: "归档 Operating cash？",
    });
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAttribute("lang", "zh-CN");
    await dialog.getByRole("button", { name: "归档 Account" }).click();
    const alert = dialog.getByRole("alert");
    await expect(alert).toBeVisible();
    await expect(alert).toContainText(
      "无法归档 Operating cash：Accounts 暂时不可用，请稍后重试。",
    );
    await expect(alert).not.toContainText("postgres.internal.example");
    await expect(dialog).toBeVisible();
    await expect(dialog).not.toHaveAttribute("aria-busy", "true");
    expect(
      await dialog.evaluate((element) =>
        element.contains(document.activeElement),
      ),
    ).toBe(true);
    expect(
      await alert.evaluate((element) => element === document.activeElement),
    ).toBe(false);
    const confirm = dialog.getByRole("button", { name: "归档 Account" });
    await expect(confirm).toBeEnabled();
    await expectFullyLocalized(dialog);
    await expectNoAccessibilityViolations(page, dialog, testInfo);
    await confirm.click();
    await expect(dialog).not.toBeVisible();
    const status = region.getByRole("status");
    await expect(status).toContainText("已归档 Operating cash。");
    await expect(status).toBeVisible();
    expect(archiveCalls).toBe(2);
  });

  await test.step("semantics-lock 409 keeps attempted values, keeps focus in the dialog with a localized identity error, and returns to the row trigger", async () => {
    const label = `Shared reserve（Account ID ${SHARED_1.id}）`;
    await openMenu(page, region, label);
    await page
      .getByRole("menuitem", { name: `更正 Account 性质或币种：${label}` })
      .click();
    const dialog = page.getByRole("dialog", {
      name: "更正 Account 性质或币种",
    });
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAttribute("lang", "zh-CN");
    await waitForAnimations(page);
    await expect(dialog).toHaveAccessibleDescription(
      `目标 Account：${label}。请单独更正其语义分类，不影响常规 Account 编辑。`,
    );
    await expectFullyLocalized(dialog);
    const nature = dialog.getByRole("combobox", { name: "新性质" });
    await nature.selectOption("liability");
    await dialog.getByRole("button", { name: "应用更正" }).click();
    const alert = dialog.getByRole("alert");
    await expect(alert).toBeVisible();
    await expect(alert).toContainText(
      `无法更正 Shared reserve（Account ID ${SHARED_1.id}）：已确立的财务头寸或 Transaction 历史记录不允许重新解释。你尝试提交的值已保留。`,
    );
    await expect(alert).not.toContainText("internal movement row 42");
    expect(
      await dialog.evaluate((element) =>
        element.contains(document.activeElement),
      ),
    ).toBe(true);
    expect(
      await alert.evaluate((element) => element === document.activeElement),
    ).toBe(false);
    await expect(nature).toHaveValue("liability");
    await expect(dialog).toBeVisible();
    await expectFullyLocalized(dialog);
    await expectNoAccessibilityViolations(page, dialog, testInfo);
    await dialog.getByRole("button", { name: "返回 Accounts" }).click();
    await expect(dialog).not.toBeVisible();
    await expect(
      region.getByRole("button", { name: `Account 操作：${label}` }),
    ).toBeFocused();
    await expectFullyLocalized(region);
  });
  expect(errors.pageErrors).toEqual([]);
  expect(errors.consoleErrors).toEqual([
    expect.stringMatching(/Failed to load resource:.*503/),
    expect.stringMatching(/Failed to load resource:.*409/),
  ]);
});

test("96-character unbroken names stay inside hardened Archive and Edit dialogs without horizontal overflow", async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000);
  const errors = collectBrowserErrors(page);
  const viewports = [
    { height: 900, name: "1024x900", width: 1024 },
    { height: 900, name: "1440x900", width: 1440 },
  ] as const;

  for (const viewport of viewports) {
    await test.step(viewport.name, async () => {
      await page.setViewportSize(viewport);
      const region = await openAccounts(page, [UNBROKEN, OPERATING]);
      const dialogMetrics = (dialog: Locator) =>
        dialog.evaluate((element, size) => {
          const popup = element as HTMLElement;
          const popupRect = popup.getBoundingClientRect();
          const title = popup.querySelector(
            '[data-slot="dialog-title"],[data-slot="alert-dialog-title"]',
          );
          const description = popup.querySelector(
            '[data-slot="dialog-description"],[data-slot="alert-dialog-description"]',
          );
          const nodeMetrics = (node: Element | null) => {
            if (!node) return null;
            const range = document.createRange();
            range.selectNodeContents(node);
            const rects = [...range.getClientRects()].filter(
              (rect) => rect.width > 0 && rect.height > 0,
            );
            const box = node.getBoundingClientRect();
            return {
              boxLeft: box.left,
              boxRight: box.right,
              clientWidth: (node as HTMLElement).clientWidth,
              lines: new Set(rects.map((rect) => Math.round(rect.top))).size,
              rangeLeft: Math.min(...rects.map((rect) => rect.left)),
              rangeRight: Math.max(...rects.map((rect) => rect.right)),
              scrollWidth: (node as HTMLElement).scrollWidth,
            };
          };
          const buttons = [...popup.querySelectorAll("button")].map(
            (button) => {
              const rect = button.getBoundingClientRect();
              return {
                bottom: rect.bottom,
                left: rect.left,
                right: rect.right,
                text: (button.textContent ?? "").trim(),
                top: rect.top,
              };
            },
          );
          const horizontalScrollers = [...popup.querySelectorAll("*")]
            .map((node) => {
              const html = node as HTMLElement;
              return {
                clientWidth: html.clientWidth,
                overflowX: getComputedStyle(html).overflowX,
                scrollWidth: html.scrollWidth,
              };
            })
            .filter(
              (entry) =>
                entry.clientWidth > 0 &&
                entry.scrollWidth > entry.clientWidth + 1 &&
                (entry.overflowX === "auto" || entry.overflowX === "scroll"),
            );
          return {
            buttons,
            description: nodeMetrics(description),
            dialogClientWidth: popup.clientWidth,
            dialogInViewport:
              popupRect.left >= 0 &&
              popupRect.right <= size.width &&
              popupRect.top >= 0 &&
              popupRect.bottom <= size.height,
            dialogLeft: popupRect.left,
            dialogRight: popupRect.right,
            dialogScrollWidth: popup.scrollWidth,
            horizontalScrollers,
            title: nodeMetrics(title),
          };
        }, viewport);

      await openMenu(page, region, UNBROKEN_NAME);
      await page
        .getByRole("menuitem", { name: `归档 Account：${UNBROKEN_NAME}` })
        .click();
      const archiveDialog = page.getByRole("alertdialog", {
        name: `归档 ${UNBROKEN_NAME}？`,
      });
      await expect(archiveDialog).toBeVisible();
      await expect(archiveDialog).toHaveAttribute("lang", "zh-CN");
      await waitForAnimations(page);
      const archive = await dialogMetrics(archiveDialog);
      expect(archive.dialogInViewport).toBe(true);
      expect(archive.dialogScrollWidth).toBeLessThanOrEqual(
        archive.dialogClientWidth + 1,
      );
      expect(archive.horizontalScrollers).toEqual([]);
      for (const node of [archive.title, archive.description]) {
        expect(node).not.toBeNull();
        expect(node!.scrollWidth).toBeLessThanOrEqual(node!.clientWidth + 1);
        expect(node!.rangeLeft).toBeGreaterThanOrEqual(archive.dialogLeft - 1);
        expect(node!.rangeRight).toBeLessThanOrEqual(archive.dialogRight + 1);
      }
      expect(archive.title!.lines).toBeGreaterThan(1);
      for (const button of archive.buttons) {
        expect(button.left).toBeGreaterThanOrEqual(archive.dialogLeft - 1);
        expect(button.right).toBeLessThanOrEqual(archive.dialogRight + 1);
        expect(button.top).toBeGreaterThanOrEqual(0);
        expect(button.bottom).toBeLessThanOrEqual(viewport.height);
      }
      const cancel = archiveDialog.getByRole("button", { name: "取消" });
      await expect(cancel).toBeVisible();
      await expectFullyLocalized(archiveDialog);
      await expectNoAccessibilityViolations(page, archiveDialog, testInfo);
      await cancel.click();
      await expect(archiveDialog).not.toBeVisible();
      await expect(
        region.getByRole("button", {
          name: `Account 操作：${UNBROKEN_NAME}`,
        }),
      ).toBeFocused();

      const editButton = region.getByRole("button", {
        name: `编辑 ${UNBROKEN_NAME}`,
      });
      await editButton.click();
      const editDialog = page.getByRole("dialog", {
        name: `编辑 ${UNBROKEN_NAME}`,
      });
      await expect(editDialog).toBeVisible();
      await expect(editDialog).toHaveAttribute("lang", "zh-CN");
      await waitForAnimations(page);
      const edit = await dialogMetrics(editDialog);
      expect(edit.dialogInViewport).toBe(true);
      expect(edit.dialogScrollWidth).toBeLessThanOrEqual(
        edit.dialogClientWidth + 1,
      );
      expect(edit.horizontalScrollers).toEqual([]);
      for (const node of [edit.title, edit.description]) {
        expect(node).not.toBeNull();
        expect(node!.scrollWidth).toBeLessThanOrEqual(node!.clientWidth + 1);
        expect(node!.rangeLeft).toBeGreaterThanOrEqual(edit.dialogLeft - 1);
        expect(node!.rangeRight).toBeLessThanOrEqual(edit.dialogRight + 1);
      }
      expect(edit.title!.lines).toBeGreaterThan(1);
      for (const button of edit.buttons) {
        expect(button.left).toBeGreaterThanOrEqual(edit.dialogLeft - 1);
        expect(button.right).toBeLessThanOrEqual(edit.dialogRight + 1);
        expect(button.top).toBeGreaterThanOrEqual(0);
        expect(button.bottom).toBeLessThanOrEqual(viewport.height);
      }
      await expect(editDialog.getByLabel("Account 名称")).toHaveValue(
        UNBROKEN_NAME,
      );
      await expect(editDialog.getByLabel("期初余额")).toBeEditable();
      await expectFullyLocalized(editDialog);
      await expectNoAccessibilityViolations(page, editDialog, testInfo);
      expect(
        await page.evaluate(
          () =>
            document.documentElement.scrollWidth <=
            document.documentElement.clientWidth,
        ),
      ).toBe(true);
      await editDialog.getByRole("button", { name: "取消" }).click();
      await expect(editDialog).not.toBeVisible();
      await expect(editButton).toBeFocused();
    });
  }
  expectNoBrowserErrors(errors);
});
