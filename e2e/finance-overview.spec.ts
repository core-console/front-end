import { expect, test } from "@playwright/test";

import {
  collectBrowserErrors,
  expectLanguage,
  expectNoAccessibilityViolations,
  expectNoBrowserErrors,
} from "./support/browser-assertions.ts";
import { mockCurrentUser } from "./support/console-fixtures.ts";
import {
  financeAccounts,
  financeLedgers,
  financeOverviewForMonth,
  financeTransactionPages,
  mockOverviewDetails,
} from "./support/finance-fixtures.ts";

test.beforeEach(async ({ page }) => {
  await mockCurrentUser(page);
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
