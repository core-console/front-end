import { expect, test } from "@playwright/test";

import { FinanceTransactionResponse } from "../src/api/generated/schemas/index.ts";
import { partitionFailedResourceLoads } from "../src/test/browser-errors.ts";
import {
  createdLedgerReceipt,
  createdTransactionReceipt,
} from "../src/test/submission-fixtures.ts";

import {
  collectBrowserErrors,
  expectLanguage,
  expectNoAccessibilityViolations,
  expectNoBrowserErrors,
} from "./support/browser-assertions.ts";
import { mockCurrentUser } from "./support/console-fixtures.ts";
import { enableFastQueryRetries } from "./support/fast-retry.ts";
import {
  financeAccounts,
  financeCategories,
  financeCurrencies,
  financeLedgers,
  financeOverviewForMonth,
  financeTransactionPages,
  mockOverviewDetails,
} from "./support/finance-fixtures.ts";

test.beforeEach(async ({ page }) => {
  await mockCurrentUser(page);
});

test("focuses the first Ledger name after client validation and allows keyboard correction", async ({
  page,
}, testInfo) => {
  const errors = collectBrowserErrors(page);
  const submitted: unknown[] = [];
  let ledgers: typeof financeLedgers = [];
  await mockOverviewDetails(page);
  await page.route("**/api/finance/ledgers", async (route) => {
    if (route.request().method() === "POST") {
      submitted.push(route.request().postDataJSON());
      ledgers = [financeLedgers[0]!];
      await route.fulfill({
        json: createdLedgerReceipt(
          route.request().headers()["idempotency-key"]!,
          financeLedgers[0]!.id,
        ),
        status: 201,
      });
    } else await route.fulfill({ json: ledgers });
  });
  await page.route(
    "**/api/finance/ledgers/*/overview?month=*",
    async (route) => {
      const month = new URL(route.request().url()).searchParams.get("month")!;
      await route.fulfill({ json: financeOverviewForMonth(month) });
    },
  );
  await page.goto("/finance/overview");
  const name = page.getByRole("textbox", { name: "Ledger name" });
  const submit = page.getByRole("button", { name: "Create Ledger" });
  await name.fill("   ");
  await submit.click();

  await expect(name).toBeFocused();
  await expect(name).toHaveValue("   ");
  await expect(
    page.getByText("Enter a Ledger name.", { exact: true }),
  ).toBeVisible();
  await expect(name).toHaveAttribute("aria-invalid", "true");
  await expect(name).toHaveAttribute(
    "aria-errormessage",
    "first-ledger-name-error",
  );
  await expect(name).toHaveAccessibleDescription(
    "Use a distinct name you will recognize. Enter a Ledger name.",
  );
  expect(submitted).toEqual([]);
  await expectNoAccessibilityViolations(page, name, testInfo);

  await page.keyboard.press("Tab");
  await expect(submit).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(name).toBeFocused();
  await expect(name).toHaveValue("   ");
  expect(submitted).toEqual([]);

  await page.keyboard.type("Personal");
  await expect(name).toHaveValue("   Personal");
  await page.keyboard.press("Tab");
  await expect(submit).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(new RegExp(`ledger=${financeLedgers[0]!.id}`));
  expect(submitted).toEqual([{ name: "Personal" }]);
  expectNoBrowserErrors(errors);
});

test("opens Finance with shared Ledger context", async ({ page }, testInfo) => {
  const errors = collectBrowserErrors(page);
  await mockOverviewDetails(page);
  await page.route("**/api/finance/ledgers", async (route) => {
    await route.fulfill({ json: financeLedgers });
  });
  await page.route(
    "**/api/finance/ledgers/*/overview?month=*",
    async (route) => {
      const month = new URL(route.request().url()).searchParams.get("month")!;
      await route.fulfill({ json: financeOverviewForMonth(month) });
    },
  );
  const finance = page.getByRole("region", { name: "Overview" });

  await page.goto("/finance/overview");

  await expect(page).toHaveURL(
    new RegExp(
      `/finance/overview\\?ledger=${financeLedgers[0]!.id}&month=\\d{4}-\\d{2}&date=\\d{4}-\\d{2}-\\d{2}$`,
    ),
  );
  await expect(page.getByRole("button", { name: "Personal" })).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Finance", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  await expect(
    finance.getByRole("navigation", { name: "Finance navigation" }),
  ).toBeVisible();
  await expectLanguage(finance, "en");
  await expectNoAccessibilityViolations(page, finance, testInfo);
  expectNoBrowserErrors(errors);
});

test("enables Other transaction actions at full contrast and preserves keyboard dismissal", async ({
  page,
}, testInfo) => {
  const errors = collectBrowserErrors(page);
  await mockOverviewDetails(page);
  let releaseAccounts!: () => void;
  const accountsReady = new Promise<void>((resolve) => {
    releaseAccounts = resolve;
  });
  await page.route("**/api/finance/ledgers", async (route) => {
    await route.fulfill({ json: financeLedgers });
  });
  await page.route("**/api/finance/ledgers/*/accounts", async (route) => {
    await accountsReady;
    await route.fulfill({ json: financeAccounts });
  });
  await page.route(
    "**/api/finance/ledgers/*/overview?month=*",
    async (route) => {
      const month = new URL(route.request().url()).searchParams.get("month")!;
      await route.fulfill({ json: financeOverviewForMonth(month) });
    },
  );
  await page.goto("/finance/overview");
  const trigger = page.getByRole("button", {
    name: "其他 Transaction 操作",
    exact: true,
  });
  await expect(trigger).toBeDisabled();
  await expect(trigger).toHaveCSS("opacity", "0.5");
  // Observe the actual enabled frame; eventual opacity assertions miss the fade.
  const triggerId = await trigger.getAttribute("id");
  await page.evaluate(`(() => {
    const element = document.getElementById(${JSON.stringify(triggerId)});
    window.firstEnabledOpacity = new Promise((resolve) => {
      const observer = new MutationObserver(() => {
        if (!element.disabled) {
          observer.disconnect();
          resolve(getComputedStyle(element).opacity);
        }
      });
      observer.observe(element, {
        attributes: true,
        attributeFilter: ["disabled"],
      });
    });
  })()`);
  releaseAccounts();
  const firstEnabledOpacity = await page.evaluate<string>(
    "window.firstEnabledOpacity",
  );
  expect(firstEnabledOpacity).toBe("1");
  await expect(trigger).toBeEnabled();
  await expect(trigger).toHaveAttribute("aria-haspopup", "menu");
  await expectNoAccessibilityViolations(page, trigger, testInfo);
  await trigger.press("Enter");
  const menu = page.getByRole("menu");
  await expect(menu).toBeVisible();
  await expect(
    menu.getByRole("menuitem", { name: "Balance Adjustment", exact: true }),
  ).toBeEnabled();
  await menu.press("Escape");
  await expect(menu).not.toBeVisible();
  await expect(trigger).toBeFocused();
  expectNoBrowserErrors(errors);
});

test("isolates selected-day retry and restores edit and delete focus", async ({
  page,
}, testInfo) => {
  const errors = collectBrowserErrors(page);
  const transaction = FinanceTransactionResponse.parse(
    financeTransactionPages[0]!.items[0]!,
  );
  await enableFastQueryRetries(page);
  let selectedDayFails = true;
  let selectedDayFailures = 0;
  const selectedDayRequestUrls: string[] = [];
  let overviewReads = 0;
  await page.setViewportSize({ height: 900, width: 1024 });
  await page.route("**/api/finance/currencies", (route) =>
    route.fulfill({ json: financeCurrencies }),
  );
  await page.route("**/api/finance/ledgers", (route) =>
    route.fulfill({ json: financeLedgers }),
  );
  await page.route("**/api/finance/ledgers/*/accounts", (route) =>
    route.fulfill({ json: financeAccounts }),
  );
  await page.route("**/api/finance/ledgers/*/categories", (route) =>
    route.fulfill({ json: financeCategories }),
  );
  await page.route("**/api/finance/ledgers/*/overview?month=*", (route) => {
    overviewReads += 1;
    const month = new URL(route.request().url()).searchParams.get("month")!;
    route.fulfill({ json: financeOverviewForMonth(month) });
  });
  await page.route("**/api/finance/ledgers/*/transactions?*", (route) => {
    if (selectedDayFails) {
      selectedDayFailures += 1;
      selectedDayRequestUrls.push(route.request().url());
      route.fulfill({
        json: { title: "Unavailable", status: 503, type: "about:blank" },
        status: 503,
      });
      return;
    }
    route.fulfill({ json: { items: [transaction], nextCursor: null } });
  });
  await page.route(
    `**/api/finance/ledgers/*/transactions/${transaction.id}`,
    (route) => route.fulfill({ json: transaction }),
  );

  const url = `/finance/overview?ledger=${financeLedgers[0]!.id}&month=2026-08&date=2026-08-16`;
  await page.goto(url);
  const calendar = page.getByRole("region", { name: "记账日历" });
  const form = page.getByRole("form", { name: "快速记账" });
  const amount = form.getByRole("textbox", { name: "金额" });
  await amount.fill("12.34");
  await expect(calendar).toBeVisible();
  const selectedDay = page.getByRole("region", { name: "当日明细" });
  const alert = selectedDay.getByRole("alert", { name: "当日明细错误" });
  await expect(alert).toBeVisible({ timeout: 15_000 });
  await expect(
    alert.getByRole("button", { name: "重试当日明细" }),
  ).toBeEnabled();
  await expect(amount).toHaveValue("12.34");
  await expect(calendar).toBeVisible();
  expect(overviewReads).toBe(1);

  selectedDayFails = false;
  await alert.getByRole("button", { name: "重试当日明细" }).click();
  await expect(
    selectedDay.getByText(/8,500.00 CNY 计入 Operating cash/),
  ).toBeVisible();
  await expect(amount).toHaveValue("12.34");
  expect(overviewReads).toBe(1);

  const edit = selectedDay.getByRole("button", {
    name: new RegExp(`编辑：收入，Transaction ID ${transaction.id}`),
  });
  await edit.focus();
  await page.keyboard.press("Enter");
  const editDialog = page.getByRole("dialog", { name: "编辑收入" });
  await expect(editDialog).toBeVisible();
  await editDialog.press("Escape");
  await expect(editDialog).not.toBeVisible();
  await expect(edit).toBeFocused();

  const remove = selectedDay.getByRole("button", {
    name: new RegExp(`删除：收入，Transaction ID ${transaction.id}`),
  });
  await remove.focus();
  await page.keyboard.press("Enter");
  const confirmation = page.getByRole("alertdialog", {
    name: "删除 Transaction？",
  });
  await expect(
    confirmation.getByRole("button", { name: "取消" }),
  ).toBeFocused();
  await confirmation.press("Escape");
  await expect(confirmation).not.toBeVisible();
  await expect(remove).toBeFocused();

  const view = selectedDay.getByRole("button", {
    name: new RegExp(`查看明细：收入，Transaction ID ${transaction.id}`),
  });
  await view.focus();
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("article", { name: "Transaction 明细" }),
  ).toBeVisible();
  await page.getByRole("link", { name: "返回 Overview" }).click();
  await expect(page).toHaveURL(url);
  await expect(selectedDay).toBeVisible();
  await expectNoAccessibilityViolations(page, selectedDay, testInfo);
  expect(errors.pageErrors).toEqual([]);
  const consoleErrors = errors.consoleErrors.map((message, index) => ({
    location: errors.consoleErrorLocations[index] ?? "",
    message,
  }));
  const failedResourceLoads = partitionFailedResourceLoads(consoleErrors, {
    status: 503,
    statusText: "Service Unavailable",
    urls: selectedDayRequestUrls,
  });
  expect(failedResourceLoads.unexpected, "unexpected console errors").toEqual(
    [],
  );
  // One initial attempt plus TanStack Query's default three retries.
  expect(selectedDayFailures).toBe(4);
  expect(failedResourceLoads.matched).toHaveLength(selectedDayFailures);
});

test("records Quick Entry with keyboard order and refreshes the selected day", async ({
  page,
}, testInfo) => {
  const errors = collectBrowserErrors(page);
  await page.setViewportSize({ height: 900, width: 1024 });
  await mockOverviewDetails(page);
  let created = false;
  let submissions = 0;
  let submittedBody: unknown;
  const transaction = FinanceTransactionResponse.parse({
    account: {
      id: financeAccounts[0]!.id,
      name: financeAccounts[0]!.name,
      status: "active",
    },
    categoryAllocations: [
      {
        amount: { amount: "12.34", currency: "CNY" },
        category: {
          id: financeCategories[0]!.id,
          name: financeCategories[0]!.name,
          status: "active",
        },
      },
    ],
    economicAmount: { amount: "12.34", currency: "CNY" },
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    kind: "expense",
    ledgerId: financeLedgers[0]!.id,
    note: "Cafe",
    transactionDate: "2026-08-17",
  });
  await page.route("**/api/finance/ledgers", async (route) => {
    await route.fulfill({ json: financeLedgers });
  });
  await page.route(
    "**/api/finance/ledgers/*/overview?month=*",
    async (route) => {
      const summary = financeOverviewForMonth("2026-08");
      await route.fulfill({
        json: created
          ? {
              ...summary,
              days: [
                ...summary.days,
                {
                  ...summary.days[0],
                  date: "2026-08-17",
                  transactionCount: 1,
                  transactionCountByKind: {
                    balanceAdjustment: 0,
                    expense: 1,
                    income: 0,
                    internalTransfer: 0,
                  },
                },
              ],
            }
          : summary,
      });
    },
  );
  await page.route("**/api/finance/ledgers/*/transactions?*", async (route) => {
    const date = new URL(route.request().url()).searchParams.get("fromDate");
    if (date !== "2026-08-17") return route.fallback();
    await route.fulfill({
      json: { items: created ? [transaction] : [], nextCursor: null },
    });
  });
  await page.route("**/api/finance/ledgers/*/transactions", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    submissions += 1;
    submittedBody = route.request().postDataJSON();
    created = true;
    await page.route(
      `**/api/finance/ledgers/${transaction.ledgerId}/transactions/${transaction.id}`,
      (detail) => detail.fulfill({ json: transaction }),
    );
    await route.fulfill({
      json: createdTransactionReceipt(
        route.request().headers()["idempotency-key"]!,
        transaction.ledgerId,
        transaction.id,
      ),
      status: 201,
    });
  });
  await page.goto(
    `/finance/overview?ledger=${financeLedgers[0]!.id}&month=2026-08&date=2026-08-17`,
  );
  const form = page.getByRole("form", { name: "快速记账" });
  const amount = form.getByRole("textbox", { name: "金额" });
  const account = form.getByRole("combobox", { name: "Account" });
  const category = form.getByRole("combobox", { name: "Category" });
  const note = form.getByRole("textbox", { name: "备注" });
  await expect(form).toBeVisible();
  await expectLanguage(form, "zh-CN");
  await expectLanguage(form.getByText("Account", { exact: true }), "en");
  await expectLanguage(form.getByText("Category", { exact: true }), "en");
  await expect(amount).toHaveAccessibleDescription(/金额币种：CNY/);
  await expect(amount).toHaveAccessibleDescription(
    /本次 Transaction 日期：\s*2026年8月17日/,
  );
  await expect(amount).not.toBeFocused();
  await amount.fill("0");
  await form.getByRole("button", { name: "记录支出" }).click();
  await expect(amount).toBeFocused();
  await expect(amount).toHaveAccessibleErrorMessage(
    "请输入大于零的普通十进制金额。",
  );
  await expect(form.getByRole("alert")).toHaveText(
    "请输入大于零的普通十进制金额。",
  );
  await expectNoAccessibilityViolations(page, form, testInfo);
  await amount.clear();
  await amount.focus();
  await page.keyboard.type("12.34");
  await page.keyboard.press("Tab");
  await expect(account).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(category).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(category).toHaveValue(financeCategories[0]!.id);
  await page.keyboard.press("Tab");
  await expect(note).toBeFocused();
  await page.keyboard.type("Cafe");
  await page.keyboard.press("Enter");
  await expect.poll(() => submissions).toBe(1);
  expect(submittedBody).toEqual({
    accountId: financeAccounts[0]!.id,
    categoryAllocations: [
      {
        amount: { amount: "12.34", currency: "CNY" },
        categoryId: financeCategories[0]!.id,
      },
    ],
    economicAmount: { amount: "12.34", currency: "CNY" },
    kind: "expense",
    note: "Cafe",
    transactionDate: "2026-08-17",
  });
  await expect(amount).toHaveValue("");
  await expect(amount).toBeFocused();
  await expect(note).toHaveValue("");
  await expect(page.getByText("已记录支出。", { exact: true })).toBeAttached();
  await expectNoAccessibilityViolations(page, form, testInfo);
  await expect(category).toHaveValue(financeCategories[0]!.id);
  await expect(
    page.getByRole("button", { name: /2026-08-17.*1 笔 Transaction.*支出/ }),
  ).toBeVisible();
  await expect(
    page
      .getByRole("region", { name: "当日明细" })
      .getByText(/12.34 CNY 自 Operating cash/),
  ).toBeVisible();
  expectNoBrowserErrors(errors);
});

test("updates the localized success status for consecutive confirmed Expenses", async ({
  page,
}, testInfo) => {
  const errors = collectBrowserErrors(page);
  await page.setViewportSize({ height: 900, width: 1024 });
  await mockOverviewDetails(page);
  const ledgerId = financeLedgers[0]!.id;
  const created: ReturnType<typeof FinanceTransactionResponse.parse>[] = [];
  let submissions = 0;

  await page.route("**/api/finance/ledgers", (route) =>
    route.fulfill({ json: financeLedgers }),
  );
  await page.route("**/api/finance/ledgers/*/overview?month=*", (route) => {
    const base = financeOverviewForMonth("2026-08");
    const expense = created
      .reduce(
        (total, item) =>
          total +
          (item.kind === "expense" ? Number(item.economicAmount.amount) : 0),
        0,
      )
      .toFixed(2);
    route.fulfill({
      json: {
        ...base,
        days:
          created.length === 0
            ? base.days
            : [
                ...base.days,
                {
                  ...base.days[0]!,
                  activityByCurrency: [
                    {
                      currency: "CNY",
                      expense: { amount: expense, currency: "CNY" },
                      income: { amount: "0.00", currency: "CNY" },
                      net: { amount: `-${expense}`, currency: "CNY" },
                      transactionCount: created.length,
                    },
                  ],
                  date: "2026-08-17",
                  transactionCount: created.length,
                  transactionCountByKind: {
                    balanceAdjustment: 0,
                    expense: created.length,
                    income: 0,
                    internalTransfer: 0,
                  },
                },
              ],
      },
    });
  });
  await page.route("**/api/finance/ledgers/*/transactions?*", (route) => {
    const date = new URL(route.request().url()).searchParams.get("fromDate");
    if (date !== "2026-08-17") return route.fallback();
    return route.fulfill({ json: { items: created, nextCursor: null } });
  });
  await page.route("**/api/finance/ledgers/*/transactions", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    submissions += 1;
    const body = route.request().postDataJSON() as {
      economicAmount: { amount: string; currency: "CNY" };
    };
    const id =
      submissions === 1
        ? "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1"
        : "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2";
    const transaction = FinanceTransactionResponse.parse({
      account: {
        id: financeAccounts[0]!.id,
        name: financeAccounts[0]!.name,
        status: "active",
      },
      categoryAllocations: [{ amount: body.economicAmount, category: null }],
      economicAmount: body.economicAmount,
      id,
      kind: "expense",
      ledgerId,
      note: null,
      transactionDate: "2026-08-17",
    });
    created.push(transaction);
    await page.route(
      `**/api/finance/ledgers/${ledgerId}/transactions/${id}`,
      (detail) => detail.fulfill({ json: transaction }),
    );
    return route.fulfill({
      json: createdTransactionReceipt(
        route.request().headers()["idempotency-key"]!,
        ledgerId,
        id,
      ),
      status: 201,
    });
  });

  await page.goto(
    `/finance/overview?ledger=${ledgerId}&month=2026-08&date=2026-08-17`,
  );
  const form = page.getByRole("form", { name: "快速记账" });
  const amount = form.getByRole("textbox", { name: "金额" });
  await expect(form).toBeVisible();
  // DOM-level evidence only: each confirmation must mutate the polite status
  // region. Actual screen-reader announcement still needs manual verification.
  await page.evaluate(() => {
    type AnnouncementWindow = Window & {
      overviewAnnouncementUpdates?: string[];
    };
    const region = document.querySelector(
      '[role="status"][aria-label="Finance Overview 状态通知"]',
    );
    const updates: string[] = [];
    new MutationObserver(() => {
      updates.push(region?.textContent ?? "");
    }).observe(region!, {
      characterData: true,
      childList: true,
      subtree: true,
    });
    (window as AnnouncementWindow).overviewAnnouncementUpdates = updates;
  });
  const announcementUpdates = () =>
    page.evaluate(
      () =>
        (window as Window & { overviewAnnouncementUpdates?: string[] })
          .overviewAnnouncementUpdates ?? [],
    );

  await amount.fill("10.00");
  await page.keyboard.press("Enter");
  await expect.poll(() => submissions).toBe(1);
  await expect(amount).toHaveValue("");
  await expect(amount).toBeFocused();
  await expect.poll(announcementUpdates).toEqual(["已记录支出。"]);
  await expect(page.getByText("已记录支出。", { exact: true })).toBeAttached();

  await amount.fill("20.00");
  await page.keyboard.press("Enter");
  await expect.poll(() => submissions).toBe(2);
  await expect(amount).toHaveValue("");
  await expect(amount).toBeFocused();
  await expect
    .poll(announcementUpdates)
    .toEqual(["已记录支出。", "已记录支出。"]);
  await expectNoAccessibilityViolations(page, form, testInfo);
  expectNoBrowserErrors(errors);
});

test.describe("Finance Overview civil dates in Pacific/Apia", () => {
  test.use({ timezoneId: "Pacific/Apia" });

  test("speaks the skipped 2011-12-30 date and weekday without shifting it", async ({
    page,
  }) => {
    const errors = collectBrowserErrors(page);
    await mockOverviewDetails(page);
    await page.route("**/api/finance/ledgers", async (route) => {
      await route.fulfill({ json: financeLedgers });
    });
    await page.route(
      "**/api/finance/ledgers/*/overview?month=*",
      async (route) => {
        await route.fulfill({ json: financeOverviewForMonth("2011-12") });
      },
    );

    await page.goto(
      `/finance/overview?ledger=${financeLedgers[0]!.id}&month=2011-12&date=2011-12-30`,
    );
    const calendar = page.getByRole("grid", {
      name: "2011年12月记账日历",
    });
    await expect(
      calendar.getByRole("button", {
        name: /2011-12-30.*已选/,
      }),
    ).toBeVisible();
    await expect(
      page
        .getByRole("region", { name: "记账日历" })
        .getByText("2011年12月 · 已选 2011年12月30日星期五"),
    ).toBeVisible();
    expectNoBrowserErrors(errors);
  });
});

test("drills into the selected Overview month and restores context with Back", async ({
  page,
}, testInfo) => {
  const errors = collectBrowserErrors(page);
  await page.setViewportSize({ height: 900, width: 1024 });
  const ledger = {
    id: "b9aa59ad-aa6b-49f5-9f4c-8ed071ea3f74",
    name: "Travel",
  };
  const pages = financeTransactionPages.map((historyPage, pageIndex) => ({
    ...historyPage,
    items: historyPage.items.map((item, index) => ({
      ...item,
      ledgerId: ledger.id,
      transactionDate:
        pageIndex === 0
          ? index === 0
            ? "2026-08-31"
            : "2026-08-01"
          : item.transactionDate,
    })),
  }));
  const requests: URL[] = [];
  await mockOverviewDetails(page);
  await page.route("**/api/finance/ledgers", async (route) => {
    await route.fulfill({ json: [...financeLedgers, ledger] });
  });
  await page.route(
    "**/api/finance/ledgers/*/overview?month=*",
    async (route) => {
      const month = new URL(route.request().url()).searchParams.get("month")!;
      await route.fulfill({
        json: { ...financeOverviewForMonth(month), ledger },
      });
    },
  );
  await page.route("**/api/finance/ledgers/*/transactions?*", async (route) => {
    const url = new URL(route.request().url());
    requests.push(url);
    const isMonthly =
      url.searchParams.get("fromDate") === "2026-08-01" &&
      url.searchParams.get("toDate") === "2026-08-31";
    const historyPage = pages[url.searchParams.has("cursor") ? 1 : 0]!;
    const kind = url.searchParams.get("kind");
    await route.fulfill({
      json: isMonthly
        ? {
            ...historyPage,
            items: historyPage.items.filter(
              (item) => !kind || item.kind === kind,
            ),
          }
        : { items: [], nextCursor: null },
    });
  });
  await page.route("**/api/finance/ledgers/*/transactions/*", async (route) => {
    const id = route.request().url().split("/").at(-1);
    await route.fulfill({
      json: pages
        .flatMap((historyPage) => historyPage.items)
        .find((item) => item.id === id),
    });
  });

  const julyUrl = `/finance/overview?ledger=${ledger.id}&month=2026-07&date=2026-07-31`;
  const augustUrl = `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-31`;
  const historyUrl = `/finance/transactions?ledger=${ledger.id}&from=2026-08-01&to=2026-08-31`;
  await page.goto(julyUrl);
  await page.getByRole("button", { name: "下个月", exact: true }).click();
  await expect(page).toHaveURL(augustUrl);
  const summary = page.getByRole("region", { name: "月度收支" });
  const calendar = page.getByRole("region", { name: "记账日历" });
  const drilldown = calendar.getByRole("link", { name: "查看本月流水" });
  await expect(drilldown).toHaveAttribute("href", historyUrl);
  await expectLanguage(drilldown, "zh-CN");
  const quickEntry = page.getByRole("region", {
    name: "快速记账",
    exact: true,
  });
  await quickEntry
    .getByRole("textbox", { name: "金额", exact: true })
    .fill("88.00");
  await expectNoAccessibilityViolations(page, summary, testInfo);
  await drilldown.focus();
  await expect(drilldown).toBeFocused();
  await drilldown.press("Enter");
  await expect(page).toHaveURL(historyUrl);

  const transactions = page.getByRole("region", {
    name: "Transactions",
    exact: true,
  });
  await expect(transactions.getByLabel("起始日期")).toHaveValue("2026-08-01");
  await expect(transactions.getByLabel("结束日期")).toHaveValue("2026-08-31");
  await expect(
    transactions.getByRole("row", {
      name: /收入，2026-08-31，Transaction ID /,
    }),
  ).toContainText("8,500.00 CNY");
  await expect(
    transactions.getByRole("row", {
      name: /支出，2026-08-01，Transaction ID /,
    }),
  ).toContainText("12.99 USD");
  await transactions
    .getByRole("button", { name: "加载更多", exact: true })
    .click();
  await expect(
    transactions.getByRole("row", { name: /Transaction ID/ }),
  ).toHaveCount(4);
  await expect(
    transactions.getByRole("row", {
      name: /Internal Transfer，2026-08-14，Transaction ID /,
    }),
  ).toBeVisible();
  await expect(
    transactions.getByRole("row", {
      name: /Balance Adjustment，2026-08-13，Transaction ID /,
    }),
  ).toBeVisible();
  const monthlyRequests = requests.filter(
    (url) =>
      url.searchParams.get("fromDate") === "2026-08-01" &&
      url.searchParams.get("toDate") === "2026-08-31",
  );
  expect(monthlyRequests.length).toBeGreaterThanOrEqual(2);
  for (const url of monthlyRequests) {
    expect(url.pathname).toBe(`/api/finance/ledgers/${ledger.id}/transactions`);
    const params = new URLSearchParams(url.search);
    params.delete("cursor");
    expect(Object.fromEntries(params)).toEqual({
      fromDate: "2026-08-01",
      pageSize: "50",
      toDate: "2026-08-31",
    });
  }
  expect(
    monthlyRequests.some(
      (url) => url.searchParams.get("cursor") === "opaque-browser-cursor",
    ),
  ).toBe(true);
  await expectNoAccessibilityViolations(page, transactions, testInfo);

  const expenseRow = transactions.getByRole("row", {
    name: /^支出，2026-08-01，Transaction ID /,
  });
  await expenseRow.getByRole("button", { name: /^更多操作/ }).click();
  await page.getByRole("menuitem", { name: /^编辑.*Transaction ID / }).click();
  const edit = page.getByRole("dialog", { name: "编辑支出" });
  await expect(edit.getByLabel("金额")).toHaveValue("12.99");
  await edit.press("Escape");
  await expect(
    expenseRow.getByRole("button", { name: /^更多操作/ }),
  ).toBeFocused();
  await transactions
    .getByRole("row", { name: /^收入，2026-08-31/ })
    .getByRole("link", { name: /^查看/ })
    .click();
  await expect(
    page.getByRole("link", { name: "返回 Transactions", exact: true }),
  ).toHaveAttribute("href", historyUrl);
  await page.goBack();
  await expect(page).toHaveURL(historyUrl);
  await expect(
    transactions.getByRole("row", { name: /Transaction ID/ }),
  ).toHaveCount(4);

  await transactions
    .getByLabel("类型", { exact: true })
    .selectOption("expense");
  await transactions.getByRole("button", { name: "应用", exact: true }).click();
  await expect(page).toHaveURL(`${historyUrl}&kind=expense`);
  await expect(
    transactions.getByRole("row", { name: /Transaction ID/ }),
  ).toHaveCount(1);
  await page.goBack();
  await expect(page).toHaveURL(historyUrl);
  await expect(transactions.getByLabel("类型", { exact: true })).toHaveValue(
    "",
  );
  await page.goBack();
  await expect(page).toHaveURL(augustUrl);
  await expect(
    page.getByRole("button", { name: ledger.name, exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: /^2026-08-31/ }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(
    quickEntry.getByRole("textbox", { name: "金额", exact: true }),
  ).toHaveValue("");
  await page.goBack();
  await expect(page).toHaveURL(julyUrl);
  await expect(drilldown).toHaveAttribute(
    "href",
    `/finance/transactions?ledger=${ledger.id}&from=2026-07-01&to=2026-07-31`,
  );
  expectNoBrowserErrors(errors);
});

for (const destination of ["overview", "transactions"] as const) {
  test(`keeps ${destination} list identity clear with fewer visible UUIDs`, async ({
    page,
  }, testInfo) => {
    const errors = collectBrowserErrors(page);
    const first = FinanceTransactionResponse.parse({
      ...financeTransactionPages[0]!.items[0]!,
      categoryAllocations: [
        {
          amount: { amount: "8500.00", currency: "CNY" },
          category: financeCategories[0]!,
        },
      ],
    });
    const similar = FinanceTransactionResponse.parse({
      ...first,
      id: "55555555-5555-4555-8555-555555555556",
      note: "N".repeat(500),
    });
    const transfer = FinanceTransactionResponse.parse({
      ...financeTransactionPages[1]!.items[0]!,
      transactionDate: "2026-08-16",
      sourceAccount: {
        id: financeAccounts[0]!.id,
        name: financeAccounts[0]!.name,
        status: "archived",
      },
      destinationAccount: {
        id: financeAccounts[2]!.id,
        name: financeAccounts[0]!.name,
        status: "active",
      },
    });
    const otherCategory = FinanceTransactionResponse.parse({
      ...first,
      id: "55555555-5555-4555-8555-555555555557",
      categoryAllocations: [
        {
          amount: { amount: "8500.00", currency: "CNY" },
          category: {
            ...financeCategories[0]!,
            id: "33333333-3333-4333-8333-333333333334",
          },
        },
      ],
    });
    const all = [first, similar, transfer, otherCategory];
    await page.route("**/api/finance/ledgers", (route) =>
      route.fulfill({ json: financeLedgers }),
    );
    await page.route("**/api/finance/ledgers/*/accounts", (route) =>
      route.fulfill({ json: financeAccounts }),
    );
    await page.route("**/api/finance/ledgers/*/categories", (route) =>
      route.fulfill({ json: financeCategories }),
    );
    await page.route("**/api/finance/currencies", (route) =>
      route.fulfill({ json: financeCurrencies }),
    );
    await page.route("**/api/finance/ledgers/*/overview?month=*", (route) =>
      route.fulfill({ json: financeOverviewForMonth("2026-08") }),
    );
    await page.route("**/api/finance/ledgers/*/transactions?*", (route) =>
      route.fulfill({
        json: new URL(route.request().url()).searchParams.has("cursor")
          ? { items: all.slice(1), nextCursor: null }
          : { items: [first], nextCursor: "identity-next" },
      }),
    );
    await page.route("**/api/finance/ledgers/*/transactions/*", (route) =>
      route.fulfill({
        json: all.find((item) => route.request().url().endsWith(item.id)),
      }),
    );
    await page.setViewportSize({ height: 900, width: 1024 });
    await page.goto(
      `/finance/${destination}?ledger=${financeLedgers[0]!.id}&month=2026-08&date=2026-08-16`,
    );
    const list =
      destination === "overview"
        ? page.getByRole("region", { name: "当日明细" })
        : page.getByRole("region", { name: "Transactions", exact: true });
    const rows =
      destination === "overview"
        ? list.getByRole("listitem")
        : list.getByRole("row", { name: /Transaction ID/ });
    await expect(rows).toHaveCount(1);
    await expect(
      rows
        .first()
        .getByText("August salary", { exact: true })
        .filter({ visible: true }),
    ).toBeVisible();
    await expect(
      destination === "overview"
        ? rows.first().getByText(/Account ID|Category ID|Transaction ID/)
        : rows
            .first()
            .getByRole("cell")
            .nth(1)
            .getByText(/Account ID|Category ID|Transaction ID/),
    ).toHaveCount(0);
    await expectNoAccessibilityViolations(page, list, testInfo);
    await list.screenshot({ path: testInfo.outputPath("ordinary-list.png") });
    await list
      .getByRole("button", {
        name: "加载更多",
        exact: true,
      })
      .click();
    await expect(rows).toHaveCount(4);
    await expect(
      destination === "overview"
        ? rows.nth(0).getByText(`Transaction ID ${first.id}`, { exact: true })
        : rows
            .nth(0)
            .getByRole("cell")
            .nth(1)
            .getByText(`Transaction ID ${first.id}`, { exact: true }),
    ).toBeVisible();
    await expect(
      destination === "overview"
        ? rows.nth(1).getByText(`Transaction ID ${similar.id}`, { exact: true })
        : rows
            .nth(1)
            .getByRole("cell")
            .nth(1)
            .getByText(`Transaction ID ${similar.id}`, { exact: true }),
    ).toBeVisible();
    await expect(rows.nth(0)).toContainText(
      `Account ID ${financeAccounts[0]!.id}`,
    );
    await expect(rows.nth(2)).toContainText(
      `Account ID ${financeAccounts[2]!.id}`,
    );
    await expect(rows.nth(0)).toContainText(
      `Category ID ${financeCategories[0]!.id}`,
    );
    await expect(rows.nth(3)).toContainText(
      "Category ID 33333333-3333-4333-8333-333333333334",
    );
    for (const width of destination === "transactions"
      ? [1024, 1280, 1920]
      : [1024, 1280]) {
      await page.setViewportSize({ height: 900, width });
      for (const collapsed of destination === "transactions"
        ? [false, true]
        : [false]) {
        if (collapsed) {
          await page.getByRole("button", { name: "收起侧边栏" }).click();
          await expect(page.getByRole("complementary")).toHaveCSS(
            "width",
            "56px",
          );
        }
        expect(
          await page.evaluate(
            () =>
              document.documentElement.scrollWidth <=
              document.documentElement.clientWidth,
          ),
        ).toBe(true);
        for (const row of await rows.all()) {
          expect(
            await row.evaluate(
              (element) => element.scrollWidth <= element.clientWidth,
            ),
          ).toBe(true);
        }
        await expectNoAccessibilityViolations(page, list, testInfo);
        if (collapsed) {
          await page.getByRole("button", { name: "展开侧边栏" }).click();
          await expect(page.getByRole("complementary")).toHaveCSS(
            "width",
            "240px",
          );
        }
      }
    }
    await list.screenshot({ path: testInfo.outputPath("ambiguous-list.png") });
    const view = rows
      .nth(1)
      .getByRole(destination === "overview" ? "button" : "link", {
        name: /^查看/,
      });
    await view.focus();
    await view.press("Enter");
    const detail = page.getByRole("article", { name: "Transaction 明细" });
    await expect(detail.getByText(similar.id, { exact: true })).toBeVisible();
    await expect(detail).toContainText(financeAccounts[0]!.id);
    await expect(detail).toContainText(financeCategories[0]!.id);
    await page
      .getByRole("link", {
        name:
          destination === "overview" ? "返回 Overview" : "返回 Transactions",
        exact: true,
      })
      .click();
    await expect(rows).toHaveCount(4);
    if (destination === "overview") {
      await rows
        .nth(1)
        .getByRole("button", {
          name: new RegExp(`删除.*Transaction ID ${similar.id}$`),
        })
        .click();
    } else {
      await rows
        .nth(1)
        .getByRole("button", { name: /^更多操作/ })
        .click();
      await page
        .getByRole("menuitem", {
          name: new RegExp(`删除.*Transaction ID ${similar.id}$`),
        })
        .click();
    }
    const confirmation = page.getByRole("alertdialog", {
      name: "删除 Transaction？",
    });
    await expect(confirmation).toContainText(similar.id);
    await expect(
      confirmation.getByRole("button", { name: "取消", exact: true }),
    ).toBeFocused();
    await confirmation.press("Escape");
    await expect(confirmation).not.toBeVisible();
    expectNoBrowserErrors(errors);
  });
}
