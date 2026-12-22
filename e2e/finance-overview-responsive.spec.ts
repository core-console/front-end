import { expect, test, type Locator } from "@playwright/test";

import {
  AccountResponse,
  FinanceTransactionResponse,
  FinanceOverviewResponse,
  LedgerResponse,
} from "../src/api/generated/schemas/index.ts";

import {
  collectBrowserErrors,
  expectEntirelyVisibleAndUnobscured,
  expectLanguage,
  expectNoAccessibilityViolations,
  expectNoBrowserErrors,
} from "./support/browser-assertions.ts";
import { mockCurrentUser } from "./support/console-fixtures.ts";
import {
  financeAccounts,
  financeCategories,
  financeCurrencies,
  financeLedgers,
  financeOverviewForMonth,
  financeTransactionPages,
  mockOverviewDetails,
  singleCurrencyEconomicDay,
  visibleText,
} from "./support/finance-fixtures.ts";

test.beforeEach(async ({ page }) => {
  await mockCurrentUser(page);
});

test("keeps the Finance Calendar and Quick Entry shortcut usable in the expanded 1024px shell", async ({
  page,
}, testInfo) => {
  const errors = collectBrowserErrors(page);
  let createRequests = 0;
  await mockOverviewDetails(page);
  await page.setViewportSize({ height: 900, width: 1024 });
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
  await page.route("**/api/finance/ledgers/*/transactions", async (route) => {
    if (route.request().method() === "POST") {
      createRequests += 1;
      await route.fulfill({ json: {}, status: 500 });
      return;
    }
    await route.fallback();
  });
  const overview = page.getByRole("region", { exact: true, name: "Overview" });
  await page.goto(
    `/finance/overview?ledger=${financeLedgers[0]!.id}&month=2026-08&date=2026-08-16`,
  );
  const initialUrl = page.url();
  const calendar = overview.getByRole("grid", {
    name: "2026年8月记账日历",
  });
  const quickEntry = overview.getByRole("form", { name: "快速记账" });
  const amount = quickEntry.getByRole("textbox", { name: "金额" });
  const note = quickEntry.getByRole("textbox", { name: "备注" });
  await expect(page.getByRole("button", { name: "收起侧边栏" })).toBeVisible();
  await expect(calendar).toBeVisible();
  const calendarBox = await calendar.boundingBox();
  const overviewBox = await overview.boundingBox();
  expect(calendarBox!.width).toBeGreaterThanOrEqual(overviewBox!.width - 2);
  await expect(quickEntry).toBeVisible();
  await expect(
    overview.getByRole("region", { name: "当日明细" }).getByRole("listitem"),
  ).toHaveCount(2);
  await expect(calendar.getByRole("button")).toHaveCount(31);
  await expect(
    calendar.getByRole("button", {
      name: /2026-08-16.*已选.*2 笔 Transaction.*Internal Transfer.*Balance Adjustment.*CNY、USD/,
    }),
  ).toBeVisible();
  await expect(
    overview
      .getByRole("region", { name: "当前资产与负债" })
      .getByRole("cell", { name: "21,620.35 CNY" })
      .first(),
  ).toBeVisible();
  await expect(
    overview
      .getByRole("region", { name: "当前资产与负债" })
      .getByRole("cell", { name: "-842.10 USD" }),
  ).toBeVisible();
  await amount.fill("99.25");
  await note.fill("Draft stays");
  await quickEntry.getByRole("button", { name: "收入", exact: true }).click();
  const drilldown = page.getByRole("link", { name: "查看本月流水" });
  await drilldown.focus();
  await page.keyboard.press("Tab");
  const shortcut = page.getByRole("button", { name: "记一笔", exact: true });
  await expect(shortcut).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(amount).toBeFocused();
  await expect(amount).toBeInViewport();
  await expect(amount).toHaveValue("99.25");
  await expect(note).toHaveValue("Draft stays");
  await expect(
    quickEntry.getByRole("button", { name: "收入", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(page).toHaveURL(initialUrl);
  await expect(
    calendar.getByRole("button", { name: /2026-08-16.*已选/ }),
  ).toHaveAttribute("aria-pressed", "true");
  expect(createRequests).toBe(0);
  for (const width of [1024, 1280, 1440]) {
    await page.setViewportSize({ height: 900, width });
    await expect(calendar).toBeVisible();
    expect(
      await page.evaluate<boolean>(
        "document.documentElement.scrollWidth <= document.documentElement.clientWidth",
      ),
    ).toBe(true);
  }
  await page.setViewportSize({ height: 900, width: 1024 });
  await expect(amount).toHaveValue("99.25");
  await expect(amount).toBeFocused();
  expect(createRequests).toBe(0);
  await expectNoAccessibilityViolations(page, overview, testInfo);
  expectNoBrowserErrors(errors);
});

test("falls back to the day currency when a single-currency net cannot fit and restores it with more room", async ({
  page,
}, testInfo) => {
  const errors = collectBrowserErrors(page);
  const viewport = { height: 800, width: 1280 };
  await mockOverviewDetails(page);
  const base = financeOverviewForMonth("2026-08");
  const baseDay = base.days[0]!;
  const overview = FinanceOverviewResponse.parse({
    ...base,
    days: [
      singleCurrencyEconomicDay(baseDay, "2026-08-14", "85.00"),
      singleCurrencyEconomicDay(baseDay, "2026-08-15", "123456789012345.67"),
      singleCurrencyEconomicDay(baseDay, "2026-08-16", "1234567.89"),
    ],
  });
  const exampleTransaction = FinanceTransactionResponse.parse({
    account: {
      id: financeAccounts[0]!.id,
      name: financeAccounts[0]!.name,
      status: "active",
    },
    categoryAllocations: [
      { amount: { amount: "1234567.89", currency: "CNY" }, category: null },
    ],
    economicAmount: { amount: "1234567.89", currency: "CNY" },
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3",
    kind: "income",
    ledgerId: financeLedgers[0]!.id,
    note: null,
    transactionDate: "2026-08-16",
  });

  await page.setViewportSize(viewport);
  await page.route("**/api/finance/ledgers", (route) =>
    route.fulfill({ json: financeLedgers }),
  );
  await page.route("**/api/finance/ledgers/*/overview?month=*", (route) =>
    route.fulfill({ json: overview }),
  );
  await page.route("**/api/finance/ledgers/*/transactions?*", (route) => {
    const date = new URL(route.request().url()).searchParams.get("fromDate");
    return route.fulfill({
      json: {
        items: date === "2026-08-16" ? [exampleTransaction] : [],
        nextCursor: null,
      },
    });
  });
  await page.goto(
    `/finance/overview?ledger=${financeLedgers[0]!.id}&month=2026-08&date=2026-08-16`,
  );
  const calendar = page.getByRole("grid", { name: "2026年8月记账日历" });
  const shortDay = calendar.getByRole("button", { name: /2026-08-14/ });
  const longDay = calendar.getByRole("button", { name: /2026-08-15/ });
  const exampleDay = calendar.getByRole("button", { name: /2026-08-16/ });
  await expect(calendar).toBeVisible();
  await page.evaluate(() => document.fonts.ready);

  const shortNet = visibleText(shortDay, "+85.00 CNY");
  await expect(shortNet).toBeVisible();
  await expect(shortDay).toHaveAccessibleName(/净额 \+85\.00 CNY/);
  const shortNetBox = await shortNet.boundingBox();
  const shortDayBox = await shortDay.boundingBox();
  expect(shortNetBox).not.toBeNull();
  expect(shortDayBox).not.toBeNull();
  expect(shortNetBox!.height).toBeLessThanOrEqual(20);
  expect(shortNetBox!.x).toBeGreaterThanOrEqual(shortDayBox!.x);
  expect(shortNetBox!.x + shortNetBox!.width).toBeLessThanOrEqual(
    shortDayBox!.x + shortDayBox!.width,
  );

  const fallbackNet = visibleText(exampleDay, "CNY");
  await expect(fallbackNet).toHaveCount(1);
  await expect(visibleText(exampleDay, "+1,234,567.89 CNY")).toHaveCount(0);
  await expect(exampleDay).toHaveAttribute("aria-pressed", "true");
  await expect(exampleDay).toHaveAccessibleName(
    /1 笔 Transaction.*收入.*净额 \+1,234,567\.89 CNY/,
  );
  const fallbackNetBox = await fallbackNet.boundingBox();
  const exampleDayBox = await exampleDay.boundingBox();
  expect(fallbackNetBox).not.toBeNull();
  expect(exampleDayBox).not.toBeNull();
  expect(fallbackNetBox!.x + fallbackNetBox!.width).toBeLessThanOrEqual(
    exampleDayBox!.x + exampleDayBox!.width,
  );

  await expect(
    page
      .getByRole("region", { name: "当日明细" })
      .getByText(/1,234,567\.89 CNY 计入 Operating cash/),
  ).toBeVisible();

  await expect(visibleText(longDay, "CNY")).toHaveCount(1);
  await expect(visibleText(longDay, "+123,456,789,012,345.67 CNY")).toHaveCount(
    0,
  );
  await expect(longDay).toHaveAccessibleName(
    /净额 \+123,456,789,012,345\.67 CNY/,
  );

  const cellWidths = await calendar
    .getByRole("gridcell")
    .evaluateAll((cells) =>
      cells.map((cell) => cell.getBoundingClientRect().width),
    );
  expect(Math.max(...cellWidths) - Math.min(...cellWidths)).toBeLessThanOrEqual(
    1,
  );
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth <=
        document.documentElement.clientWidth,
    ),
  ).toBe(true);
  await expectNoAccessibilityViolations(page, calendar, testInfo);
  await expect(
    page.getByRole("complementary", { name: "Core Console 侧边栏" }),
  ).toHaveCSS("width", "240px");
  await page.screenshot({
    path: testInfo.outputPath("issue-65", "overview-1280x800-expanded.png"),
    fullPage: false,
  });
  await calendar.screenshot({
    path: testInfo.outputPath("issue-65", "calendar-1280x800-expanded.png"),
  });
  await exampleDay.screenshot({
    path: testInfo.outputPath("issue-65", "day-1280x800-expanded.png"),
  });

  await exampleDay.focus();
  await page.setViewportSize({ height: 800, width: 1920 });
  await expect(visibleText(exampleDay, "+1,234,567.89 CNY")).toBeVisible();
  await expect(visibleText(exampleDay, "CNY")).toHaveCount(0);
  await expect(exampleDay).toBeFocused();
  await expect(exampleDay).toHaveAttribute("aria-pressed", "true");
  await expect(exampleDay).toHaveAccessibleName(
    /1 笔 Transaction.*收入.*净额 \+1,234,567\.89 CNY/,
  );
  await expect(visibleText(longDay, "CNY")).toHaveCount(1);
  await page.screenshot({
    path: testInfo.outputPath("issue-65", "overview-1920x800-expanded.png"),
    fullPage: false,
  });
  await calendar.screenshot({
    path: testInfo.outputPath("issue-65", "calendar-1920x800-expanded.png"),
  });
  await exampleDay.screenshot({
    path: testInfo.outputPath("issue-65", "day-1920x800-expanded.png"),
  });

  await page.setViewportSize(viewport);
  await expect(visibleText(exampleDay, "CNY")).toHaveCount(1);
  await expect(visibleText(exampleDay, "+1,234,567.89 CNY")).toHaveCount(0);
  await expect(exampleDay).toBeFocused();
  expectNoBrowserErrors(errors);
});

test("keeps long single-currency nets in the rightmost Calendar column from widening the page", async ({
  page,
}, testInfo) => {
  const errors = collectBrowserErrors(page);
  await mockOverviewDetails(page);
  const base = financeOverviewForMonth("2026-08");
  const baseDay = base.days[0]!;
  const scenarios = [
    {
      amount: "2147483647.99",
      date: "2026-08-01",
      expectedAt1920: "net-or-fallback",
      netText: "+2,147,483,647.99 CNY",
    },
    {
      amount: "123456789012345.67",
      date: "2026-08-08",
      expectedAt1920: "net-or-fallback",
      netText: "+123,456,789,012,345.67 CNY",
    },
    {
      amount: "9223372036854775807.00",
      date: "2026-08-15",
      expectedAt1920: "net-or-fallback",
      netText: "+9,223,372,036,854,775,807.00 CNY",
    },
    {
      amount: "1234567.89",
      date: "2026-08-22",
      expectedAt1920: "net",
      netText: "+1,234,567.89 CNY",
    },
  ] as const;
  const overview = FinanceOverviewResponse.parse({
    ...base,
    days: scenarios.map(({ amount, date }) =>
      singleCurrencyEconomicDay(baseDay, date, amount),
    ),
  });
  const escapeRegExp = (value: string) =>
    value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const calendar = page.getByRole("grid", { name: "2026年8月记账日历" });
  const sidebar = page.getByRole("complementary", {
    name: "Core Console 侧边栏",
  });
  const dayLocator = (date: string) =>
    calendar.getByRole("button", { name: new RegExp(date) });
  const expectRightmostColumn = async (day: Locator) => {
    expect(
      await day.evaluate((button) => {
        const cell = button.closest("[role='gridcell']");
        return cell !== null && cell === cell.parentElement?.lastElementChild;
      }),
    ).toBe(true);
  };
  const expectNoPageOverflow = () =>
    expect
      .poll(() =>
        page.evaluate(
          () =>
            document.documentElement.scrollWidth <=
            document.documentElement.clientWidth,
        ),
      )
      .toBe(true);
  const expectCurrencyFallback = async (day: Locator, netText: string) => {
    await expect(visibleText(day, "CNY")).toHaveCount(1);
    await expect(visibleText(day, netText)).toHaveCount(0);
  };
  const expectVisibleNetContained = async (day: Locator, netText: string) => {
    const visibleNet = visibleText(day, netText);
    await expect(visibleNet).toHaveCount(1);
    const [netBox, dayBox] = await Promise.all([
      visibleNet.boundingBox(),
      day.boundingBox(),
    ]);
    expect(netBox).not.toBeNull();
    expect(dayBox).not.toBeNull();
    expect(netBox!.x).toBeGreaterThanOrEqual(dayBox!.x);
    expect(netBox!.x + netBox!.width).toBeLessThanOrEqual(
      dayBox!.x + dayBox!.width,
    );
  };
  const expectNetOrFallback = async (day: Locator, netText: string) => {
    await expect
      .poll(async () => {
        const exactNet = await visibleText(day, netText).count();
        const currency = await visibleText(day, "CNY").count();
        return exactNet + currency;
      })
      .toBe(1);
    if ((await visibleText(day, netText).count()) > 0) {
      await expectVisibleNetContained(day, netText);
      return;
    }
    await expectCurrencyFallback(day, netText);
  };

  await page.route("**/api/finance/ledgers", (route) =>
    route.fulfill({ json: financeLedgers }),
  );
  await page.route("**/api/finance/ledgers/*/overview?month=*", (route) =>
    route.fulfill({ json: overview }),
  );
  await page.setViewportSize({ height: 900, width: 1024 });
  await page.goto(
    `/finance/overview?ledger=${financeLedgers[0]!.id}&month=2026-08&date=2026-08-01`,
  );
  await expect(calendar).toBeVisible();
  await page.evaluate(() => document.fonts.ready);

  for (const { date, netText } of scenarios) {
    const day = dayLocator(date);
    await expect(day).toBeVisible();
    await expectRightmostColumn(day);
    await expect(day).toHaveAccessibleName(
      new RegExp(`净额 ${escapeRegExp(netText)}`),
    );
  }

  for (const width of [1024, 1280]) {
    await page.setViewportSize({ height: 900, width });
    await expect(sidebar).toHaveCSS("width", "240px");
    await expectNoPageOverflow();
    for (const scenario of scenarios) {
      const day = dayLocator(scenario.date);
      await expect(day).toHaveAccessibleName(
        new RegExp(`净额 ${escapeRegExp(scenario.netText)}`),
      );
      await expectCurrencyFallback(day, scenario.netText);
    }
  }

  await page.setViewportSize({ height: 900, width: 1920 });
  await expect(sidebar).toHaveCSS("width", "240px");
  await expectNoPageOverflow();
  for (const scenario of scenarios) {
    const day = dayLocator(scenario.date);
    await expect(day).toHaveAccessibleName(
      new RegExp(`净额 ${escapeRegExp(scenario.netText)}`),
    );
    if (scenario.expectedAt1920 === "net") {
      await expectVisibleNetContained(day, scenario.netText);
      await expect(visibleText(day, "CNY")).toHaveCount(0);
    } else {
      await expectNetOrFallback(day, scenario.netText);
    }
  }

  await page.setViewportSize({ height: 900, width: 1024 });
  await expectNoPageOverflow();
  await page.getByRole("button", { name: "收起侧边栏" }).click();
  await expect(sidebar).toHaveCSS("width", "56px");
  await expectNoPageOverflow();
  await page.getByRole("button", { name: "展开侧边栏" }).click();
  await expect(sidebar).toHaveCSS("width", "240px");
  await expectNoPageOverflow();
  for (const scenario of scenarios) {
    await expectNetOrFallback(dayLocator(scenario.date), scenario.netText);
  }

  await expectNoAccessibilityViolations(page, calendar, testInfo);
  expectNoBrowserErrors(errors);
});

for (const currencyCount of [1, 2, 3] as const) {
  test(`keeps both summaries, the Calendar start, and the complete Quick Entry in the first 1280x800 viewport with ${currencyCount} ${currencyCount === 1 ? "currency" : "currencies"}`, async ({
    page,
  }, testInfo) => {
    const errors = collectBrowserErrors(page);
    const viewport = { height: 800, width: 1280 };
    await page.setViewportSize(viewport);
    await mockOverviewDetails(page);

    const base = financeOverviewForMonth("2026-08");
    const jpyPosition = {
      assetTotal: { amount: "12000", currency: "JPY" },
      currency: "JPY",
      liabilityTotal: { amount: "0", currency: "JPY" },
      netPosition: { amount: "12000", currency: "JPY" },
    };
    const jpyMonth = {
      currency: "JPY",
      expense: { amount: "0", currency: "JPY" },
      income: { amount: "900", currency: "JPY" },
      net: { amount: "900", currency: "JPY" },
    };
    const jpyAccount = AccountResponse.parse({
      currency: "JPY",
      currentBalance: { amount: "12000", currency: "JPY" },
      id: "66666666-6666-4666-8666-666666666666",
      name: "Tokyo wallet",
      nature: "asset",
      openingBalance: { amount: "0", currency: "JPY" },
      status: "active",
      trackingStartDate: "2026-01-01",
    });
    const representedCurrencies = new Set(
      ["CNY", "USD", "JPY"].slice(0, currencyCount),
    );
    const accountsForScenario =
      currencyCount === 1
        ? financeAccounts.filter((account) => account.currency === "CNY")
        : currencyCount === 3
          ? [...financeAccounts, jpyAccount]
          : financeAccounts;
    const overview = FinanceOverviewResponse.parse({
      ...base,
      accounts: accountsForScenario,
      days: base.days.map((day) => ({
        ...day,
        activityByCurrency: day.activityByCurrency.filter((group) =>
          representedCurrencies.has(group.currency),
        ),
      })),
      financialPositionByCurrency: [
        ...base.financialPositionByCurrency,
        jpyPosition,
      ].slice(0, currencyCount),
      monthSummaryByCurrency: [...base.monthSummaryByCurrency, jpyMonth].slice(
        0,
        currencyCount,
      ),
    });

    await page.route("**/api/finance/ledgers", (route) =>
      route.fulfill({ json: financeLedgers }),
    );
    await page.route("**/api/finance/ledgers/*/accounts", (route) =>
      route.fulfill({ json: accountsForScenario }),
    );
    await page.route("**/api/finance/ledgers/*/overview?month=*", (route) => {
      const month = new URL(route.request().url()).searchParams.get("month")!;
      route.fulfill({ json: { ...overview, month } });
    });

    await page.goto(
      `/finance/overview?ledger=${financeLedgers[0]!.id}&month=2026-08&date=2026-08-16`,
    );
    const overviewRegion = page.getByRole("region", {
      exact: true,
      name: "Overview",
    });
    const position = overviewRegion.getByRole("region", {
      name: "当前资产与负债",
    });
    const month = overviewRegion.getByRole("region", { name: "月度收支" });
    const calendarHeading = overviewRegion.getByRole("heading", {
      level: 2,
      name: "记账日历",
    });
    const calendarFirstWeek = overviewRegion
      .getByRole("grid", { name: "2026年8月记账日历" })
      .getByRole("row")
      .nth(1);
    const quickEntry = overviewRegion.getByRole("form", { name: "快速记账" });
    const effectiveDate = page.locator("#quick-entry-effective-date");
    const kindExpense = quickEntry.getByRole("button", {
      name: "支出",
      exact: true,
    });
    const kindIncome = quickEntry.getByRole("button", {
      name: "收入",
      exact: true,
    });
    const amount = quickEntry.getByRole("textbox", { name: "金额" });
    const account = quickEntry.getByRole("combobox", { name: "Account" });
    const category = quickEntry.getByRole("combobox", { name: "Category" });
    const note = quickEntry.getByRole("textbox", { name: "备注" });
    const submit = quickEntry.getByRole("button", { name: "记录支出" });

    await expect(quickEntry).toBeVisible();
    await expect(
      position.getByRole("table", { name: "当前资产与负债，按币种" }),
    ).toBeVisible();
    await expect(
      month.getByRole("table", { name: /月度收支，2026-08，按币种/ }),
    ).toBeVisible();
    await expect(
      overviewRegion
        .getByRole("grid", { name: "2026年8月记账日历" })
        .getByRole("row"),
    ).toHaveCount(7);
    await expect(overviewRegion.getByRole("alert")).toHaveCount(0);
    await expect(
      page.getByRole("complementary", { name: "Core Console 侧边栏" }),
    ).toHaveCSS("width", "240px");
    await expect(account).toBeEnabled();
    await expect(category).toBeEnabled();
    await expect(submit).toBeEnabled();
    await page.evaluate(() => document.fonts.ready);

    for (const target of [
      position,
      month,
      calendarHeading,
      calendarFirstWeek,
      effectiveDate,
      kindExpense,
      kindIncome,
      amount,
      account,
      category,
      note,
      submit,
    ]) {
      await expectEntirelyVisibleAndUnobscured(target, viewport);
    }
    expect(await page.evaluate(() => scrollY)).toBe(0);
    await expect(effectiveDate).toContainText("2026年8月16日");
    await expect(amount).toHaveAccessibleDescription(/金额币种：CNY/);

    await page.screenshot({
      path: testInfo.outputPath(
        "issue-64",
        `first-screen-1280x800-${currencyCount}-currency.png`,
      ),
    });
    await page.screenshot({
      path: testInfo.outputPath(
        "issue-64",
        `first-screen-1280x800-${currencyCount}-currency-full.png`,
      ),
      fullPage: true,
    });

    const otherActions = overviewRegion.getByRole("button", {
      name: "其他 Transaction 操作",
    });
    await otherActions.click();
    const menu = page.getByRole("menu");
    await expect(
      menu.getByRole("menuitem", { name: "Internal Transfer", exact: true }),
    ).toBeEnabled();
    await menu.press("Escape");
    await expect(menu).not.toBeVisible();
    await expect(otherActions).toBeFocused();

    await expectNoAccessibilityViolations(page, overviewRegion, testInfo);
    expectNoBrowserErrors(errors);
  });
}

test("keeps the Overview workspace order, ratio, and draft across desktop widths and sidebar changes", async ({
  page,
}, testInfo) => {
  const errors = collectBrowserErrors(page);
  const base = financeOverviewForMonth("2026-08");
  await mockOverviewDetails(page);
  await page.route("**/api/finance/ledgers", (route) =>
    route.fulfill({ json: financeLedgers }),
  );
  await page.route("**/api/finance/ledgers/*/overview?month=*", (route) => {
    const month = new URL(route.request().url()).searchParams.get("month")!;
    route.fulfill({ json: { ...base, month } });
  });
  await page.setViewportSize({ width: 1024, height: 900 });
  await page.goto(
    `/finance/overview?ledger=${financeLedgers[0]!.id}&month=2026-08&date=2026-08-16`,
  );

  const overview = page.getByRole("region", { exact: true, name: "Overview" });
  const position = overview.getByRole("region", { name: "当前资产与负债" });
  const month = overview.getByRole("region", { name: "月度收支" });
  const calendar = overview.getByRole("region", { name: "记账日历" });
  const calendarGrid = calendar.getByRole("grid", {
    name: "2026年8月记账日历",
  });
  const quickEntry = overview.getByRole("region", { name: "快速记账" });
  const form = overview.getByRole("form", { name: "快速记账" });
  const selectedDay = overview.getByRole("region", { name: "当日明细" });
  const accountSummary = overview.getByRole("region", { name: "Account 余额" });
  const amount = form.getByRole("textbox", { name: "金额" });
  const category = form.getByRole("combobox", { name: "Category" });
  const note = form.getByRole("textbox", { name: "备注" });
  const submit = form.getByRole("button", { name: "记录收入" });

  const verticalOrder = async () => {
    const boxes = await Promise.all([
      position.boundingBox(),
      month.boundingBox(),
      calendar.boundingBox(),
      quickEntry.boundingBox(),
      selectedDay.boundingBox(),
      accountSummary.boundingBox(),
    ]);
    for (const box of boxes) expect(box).not.toBeNull();
    for (let index = 1; index < boxes.length; index += 1) {
      expect(
        boxes[index]!.y,
        `region ${index} follows region ${index - 1}`,
      ).toBeGreaterThanOrEqual(
        boxes[index - 1]!.y + boxes[index - 1]!.height - 1,
      );
    }
    return boxes as { height: number; width: number; x: number; y: number }[];
  };

  await expect(form).toBeVisible();
  await expect(calendarGrid.getByRole("columnheader")).toHaveCount(7);
  const [overviewBox, calendarBox] = await Promise.all([
    overview.boundingBox(),
    calendar.boundingBox(),
  ]);
  expect(overviewBox).not.toBeNull();
  expect(calendarBox).not.toBeNull();
  expect(calendarBox!.width).toBeGreaterThanOrEqual(overviewBox!.width - 2);
  await verticalOrder();

  await amount.fill("12.34");
  await note.fill("Resize draft");
  await category.selectOption(financeCategories[0]!.id);
  await form.getByRole("button", { name: "收入", exact: true }).click();
  const drilldown = calendar.getByRole("link", { name: "查看本月流水" });
  await drilldown.focus();
  await page.keyboard.press("Tab");
  const shortcut = calendar.getByRole("button", {
    name: "记一笔",
    exact: true,
  });
  await expect(shortcut).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(amount).toBeFocused();
  await expect(page).toHaveURL(/date=2026-08-16/);

  const assertSideBySide = async (width: number) => {
    const [overviewNow, calendarNow, quickEntryNow, formNow] =
      await Promise.all([
        overview.boundingBox(),
        calendar.boundingBox(),
        quickEntry.boundingBox(),
        form.boundingBox(),
      ]);
    for (const box of [overviewNow, calendarNow, quickEntryNow, formNow]) {
      expect(box).not.toBeNull();
    }
    expect(Math.abs(calendarNow!.y - quickEntryNow!.y)).toBeLessThanOrEqual(1);
    expect(calendarNow!.x + calendarNow!.width).toBeLessThanOrEqual(
      quickEntryNow!.x,
    );
    const ratio = quickEntryNow!.width / overviewNow!.width;
    expect(ratio, `Quick Entry share at ${width}px`).toBeGreaterThan(0.3);
    expect(ratio, `Quick Entry share at ${width}px`).toBeLessThan(0.38);
    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth <=
          document.documentElement.clientWidth,
      ),
    ).toBe(true);
    await expect(amount).toHaveValue("12.34");
    await expect(note).toHaveValue("Resize draft");
    await expect(category).toHaveValue(financeCategories[0]!.id);
    await expect(
      form.getByRole("button", { name: "收入", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await expect(submit).toBeVisible();
    await expect(
      calendarGrid.getByRole("button", { name: /2026-08-16.*已选/ }),
    ).toHaveAttribute("aria-pressed", "true");
  };

  for (const [width, height] of [
    [1280, 800],
    [1440, 900],
    [1920, 1080],
  ] as const) {
    await page.setViewportSize({ width, height });
    await assertSideBySide(width);
    await expect(amount).toBeFocused();
  }

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.getByRole("button", { name: "收起侧边栏" }).click();
  await expect(page.getByRole("complementary")).toHaveCSS("width", "56px");
  await assertSideBySide(1280);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({
    path: testInfo.outputPath("issue-64", "workspace-1280x800-collapsed.png"),
  });
  await page.getByRole("button", { name: "展开侧边栏" }).click();
  await expect(page.getByRole("complementary")).toHaveCSS("width", "240px");

  await page.setViewportSize({ width: 1024, height: 900 });
  await verticalOrder();
  const [overviewAt1024, calendarAt1024] = await Promise.all([
    overview.boundingBox(),
    calendar.boundingBox(),
  ]);
  expect(calendarAt1024!.width).toBeGreaterThanOrEqual(
    overviewAt1024!.width - 2,
  );
  await expect(amount).toHaveValue("12.34");
  await expect(note).toHaveValue("Resize draft");
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({
    path: testInfo.outputPath("issue-64", "workspace-1024x900-expanded.png"),
  });
  await expectNoAccessibilityViolations(page, overview, testInfo);
  expectNoBrowserErrors(errors);
});

test("keeps selected-day detail and every Account balance full width after the Calendar workspace", async ({
  page,
}, testInfo) => {
  const errors = collectBrowserErrors(page);
  await mockOverviewDetails(page);
  await page.route("**/api/finance/ledgers", (route) =>
    route.fulfill({ json: financeLedgers }),
  );
  await page.route("**/api/finance/ledgers/*/overview?month=*", (route) => {
    const month = new URL(route.request().url()).searchParams.get("month")!;
    route.fulfill({ json: financeOverviewForMonth(month) });
  });

  const url = `/finance/overview?ledger=${financeLedgers[0]!.id}&month=2026-08&date=2026-08-16`;
  await page.setViewportSize({ height: 900, width: 1024 });
  await page.goto(url);
  const overview = page.getByRole("region", { exact: true, name: "Overview" });
  const calendar = overview.getByRole("region", { name: "记账日历" });
  const quickEntry = overview.getByRole("form", { name: "快速记账" });
  const selectedDay = overview.getByRole("region", { name: "当日明细" });
  const accountSummary = overview.getByRole("region", { name: "Account 余额" });
  await expect(selectedDay).toBeVisible();
  await expect(accountSummary).toBeVisible();
  await expect(selectedDay.getByRole("listitem")).toHaveCount(2);
  await expect(selectedDay.getByText(/2026年8月16日星期日/)).toBeVisible();
  await expect(selectedDay).toContainText("2 笔 Transaction");
  await expect(accountSummary).toContainText("Travel card");
  await expect(accountSummary).toContainText("已归档");
  await expect(accountSummary).toContainText("-842.10 USD");
  await expect(
    accountSummary.getByRole("link", { name: "管理 Accounts" }),
  ).toBeVisible();
  await expectLanguage(selectedDay, "zh-CN");
  await expectLanguage(
    selectedDay.getByText("Internal Transfer", { exact: true }).first(),
    "en",
  );
  await expectLanguage(accountSummary, "zh-CN");

  const expectKeyboardOrder = async () => {
    const record = quickEntry.getByRole("button", { name: "记录支出" });
    await expect(record).toBeEnabled();
    await record.focus();
    await page.keyboard.press("Tab");
    await expect(
      selectedDay.getByRole("button", { name: /查看明细/ }).first(),
    ).toBeFocused();
  };
  await expectKeyboardOrder();

  const assertFullWidthAndOrder = async () => {
    const [overviewBox, selectedBox, accountBox, calendarBox, quickEntryBox] =
      await Promise.all([
        overview.boundingBox(),
        selectedDay.boundingBox(),
        accountSummary.boundingBox(),
        calendar.boundingBox(),
        quickEntry.boundingBox(),
      ]);
    expect(overviewBox).not.toBeNull();
    expect(selectedBox).not.toBeNull();
    expect(accountBox).not.toBeNull();
    expect(calendarBox).not.toBeNull();
    expect(quickEntryBox).not.toBeNull();
    expect(selectedBox!.x).toBeCloseTo(overviewBox!.x, 0);
    expect(selectedBox!.width).toBeCloseTo(overviewBox!.width, 0);
    expect(accountBox!.x).toBeCloseTo(overviewBox!.x, 0);
    expect(accountBox!.width).toBeCloseTo(overviewBox!.width, 0);
    const workspaceBottom = Math.max(
      calendarBox!.y + calendarBox!.height,
      quickEntryBox!.y + quickEntryBox!.height,
    );
    expect(selectedBox!.y).toBeGreaterThanOrEqual(workspaceBottom - 1);
    expect(accountBox!.y).toBeGreaterThanOrEqual(
      selectedBox!.y + selectedBox!.height - 1,
    );
    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth <=
          document.documentElement.clientWidth,
      ),
    ).toBe(true);
  };

  await assertFullWidthAndOrder();
  await page.screenshot({
    path: testInfo.outputPath("issue-63", "overview-selected-day-1024.png"),
    fullPage: true,
  });

  for (const [width, height] of [
    [1280, 800],
    [1440, 900],
    [1920, 1080],
  ] as const) {
    await page.setViewportSize({ height, width });
    await assertFullWidthAndOrder();
    await expect(selectedDay).toBeVisible();
    await expect(accountSummary).toBeVisible();
    await page.screenshot({
      path: testInfo.outputPath(
        "issue-63",
        `overview-selected-day-${width}.png`,
      ),
      fullPage: true,
    });
  }

  await page.setViewportSize({ height: 900, width: 1440 });
  await expectKeyboardOrder();

  await page.setViewportSize({ height: 800, width: 1280 });
  await page.getByRole("button", { name: "收起侧边栏" }).click();
  await expect(page.getByRole("complementary")).toHaveCSS("width", "56px");
  await expect
    .poll(async () => (await overview.boundingBox())?.width ?? 0)
    .toBeGreaterThan(1100);
  await assertFullWidthAndOrder();
  await page.screenshot({
    path: testInfo.outputPath(
      "issue-63",
      "overview-selected-day-1280-collapsed.png",
    ),
    fullPage: true,
  });
  await page.getByRole("button", { name: "展开侧边栏" }).click();

  await page.setViewportSize({ height: 900, width: 1024 });
  await page
    .getByRole("grid", { name: "2026年8月记账日历" })
    .getByRole("button", { name: /2026-08-17/ })
    .click();
  await expect(page).toHaveURL(/date=2026-08-17/);
  await expect(selectedDay).toContainText("2026年8月17日星期一");
  await expect(selectedDay).toContainText("此日期没有 Transaction");
  await selectedDay.getByRole("button", { name: "为此日期记账" }).click();
  await expect(page.getByRole("textbox", { name: "金额" })).toBeFocused();
  await expect(page).toHaveURL(/date=2026-08-17/);
  await expect(selectedDay).toBeVisible();
  await expect(accountSummary).toBeVisible();

  await expectNoAccessibilityViolations(page, overview, testInfo);
  expectNoBrowserErrors(errors);
});

test("keeps Quick Entry above a long selected-day list", async ({
  page,
}, testInfo) => {
  const errors = collectBrowserErrors(page);
  const longItems = Array.from({ length: 25 }, (_, index) =>
    FinanceTransactionResponse.parse({
      ...financeTransactionPages[0]!.items[0]!,
      id: `99999999-9999-4999-8999-${String(index + 1).padStart(12, "0")}`,
      note: `Long selected day ${index + 1}`,
      transactionDate: "2026-08-16",
    }),
  );
  const shortOverview = financeOverviewForMonth("2026-08");
  const longOverview = FinanceOverviewResponse.parse({
    ...shortOverview,
    days: [{ ...shortOverview.days[0]!, transactionCount: longItems.length }],
  });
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
  await page.route("**/api/finance/ledgers/*/overview?month=*", (route) =>
    route.fulfill({ json: longOverview }),
  );
  await page.route("**/api/finance/ledgers/*/transactions?*", (route) =>
    route.fulfill({ json: { items: longItems, nextCursor: null } }),
  );

  await page.goto(
    `/finance/overview?ledger=${financeLedgers[0]!.id}&month=2026-08&date=2026-08-16`,
  );
  const overview = page.getByRole("region", { exact: true, name: "Overview" });
  const quickEntry = page.getByRole("form", { name: "快速记账" });
  const selectedDay = page.getByRole("region", { name: "当日明细" });
  await expect(quickEntry).toBeVisible();
  await expect(selectedDay.getByRole("listitem")).toHaveCount(longItems.length);
  const [quickEntryBox, selectedDayBox] = await Promise.all([
    quickEntry.boundingBox(),
    selectedDay.boundingBox(),
  ]);
  expect(quickEntryBox).not.toBeNull();
  expect(selectedDayBox).not.toBeNull();
  expect(quickEntryBox!.y + quickEntryBox!.height).toBeLessThanOrEqual(
    selectedDayBox!.y,
  );
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth <=
        document.documentElement.clientWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: testInfo.outputPath(
      "issue-63",
      "overview-long-selected-day-1024.png",
    ),
    fullPage: true,
  });
  await expectNoAccessibilityViolations(page, overview, testInfo);
  expectNoBrowserErrors(errors);
});

test("keeps current position and monthly activity distinct, ordered, and responsive", async ({
  page,
}, testInfo) => {
  const errors = collectBrowserErrors(page);
  const longLedger = LedgerResponse.parse({
    id: financeLedgers[0]!.id,
    name: "Personal household and travel Ledger with a long descriptive name",
  });
  const threeCurrencyOverview = FinanceOverviewResponse.parse({
    ...financeOverviewForMonth("2026-08"),
    financialPositionByCurrency: [
      {
        assetTotal: { amount: "0.00", currency: "USD" },
        currency: "USD",
        liabilityTotal: { amount: "842.10", currency: "USD" },
        netPosition: { amount: "-842.10", currency: "USD" },
      },
      {
        assetTotal: { amount: "12000", currency: "JPY" },
        currency: "JPY",
        liabilityTotal: { amount: "0", currency: "JPY" },
        netPosition: { amount: "12000", currency: "JPY" },
      },
      {
        assetTotal: { amount: "123456789012345.67", currency: "CNY" },
        currency: "CNY",
        liabilityTotal: { amount: "0.00", currency: "CNY" },
        netPosition: { amount: "123456789012345.67", currency: "CNY" },
      },
    ],
    ledger: longLedger,
    monthSummaryByCurrency: [
      {
        currency: "USD",
        expense: { amount: "12.99", currency: "USD" },
        income: { amount: "0.00", currency: "USD" },
        net: { amount: "-12.99", currency: "USD" },
      },
      {
        currency: "JPY",
        expense: { amount: "900", currency: "JPY" },
        income: { amount: "0", currency: "JPY" },
        net: { amount: "-900", currency: "JPY" },
      },
      {
        currency: "CNY",
        expense: { amount: "1250.00", currency: "CNY" },
        income: { amount: "8500.00", currency: "CNY" },
        net: { amount: "7250.00", currency: "CNY" },
      },
    ],
  });
  await mockOverviewDetails(page);
  await page.route("**/api/finance/ledgers", (route) =>
    route.fulfill({ json: [longLedger] }),
  );
  await page.route("**/api/finance/ledgers/*/overview?month=*", (route) => {
    const month = new URL(route.request().url()).searchParams.get("month")!;
    route.fulfill({ json: { ...threeCurrencyOverview, month } });
  });
  await page.setViewportSize({ height: 800, width: 1280 });
  await page.goto(
    `/finance/overview?ledger=${longLedger.id}&month=2026-08&date=2026-08-16`,
  );

  const position = page.getByRole("region", { name: "当前资产与负债" });
  const month = page.getByRole("region", { name: "月度收支" });
  await expect(position).toBeVisible();
  await expect(month).toBeVisible();
  const positionTable = position.getByRole("table", {
    name: "当前资产与负债，按币种",
  });
  const monthTable = month.getByRole("table", {
    name: "月度收支，2026-08，按币种",
  });
  await expect(positionTable.getByRole("rowheader")).toHaveText([
    "CNY",
    "JPY",
    "USD",
  ]);
  await expect(monthTable.getByRole("rowheader")).toHaveText([
    "CNY",
    "JPY",
    "USD",
  ]);
  await expect(
    positionTable.getByRole("cell", { name: "12,000 JPY" }).first(),
  ).toBeVisible();
  await expect(monthTable.getByRole("cell", { name: "0.00 USD" })).toHaveCount(
    1,
  );
  await expect(
    month.getByRole("group", { name: "Overview 月份导航" }),
  ).toBeVisible();
  const largeValueCell = positionTable
    .getByRole("cell", { name: "123,456,789,012,345.67 CNY" })
    .first();
  await expect(largeValueCell).toBeVisible();
  await expect(largeValueCell).toHaveText("123,456,789,012,345.67 CNY");

  const sideBySideBounds = await Promise.all([
    position.boundingBox(),
    month.boundingBox(),
  ]);
  expect(sideBySideBounds[0]).not.toBeNull();
  expect(sideBySideBounds[1]).not.toBeNull();
  expect(
    Math.abs(sideBySideBounds[0]!.y - sideBySideBounds[1]!.y),
  ).toBeLessThanOrEqual(1);
  expect(
    sideBySideBounds[0]!.x + sideBySideBounds[0]!.width,
  ).toBeLessThanOrEqual(sideBySideBounds[1]!.x);
  expect(
    await page.evaluate<boolean>(
      "document.documentElement.scrollWidth <= document.documentElement.clientWidth",
    ),
  ).toBe(true);
  await page.screenshot({
    path: testInfo.outputPath("finance-overview-summaries-1280.png"),
  });

  await page.setViewportSize({ height: 900, width: 1024 });
  const stackedPosition = await position.boundingBox();
  const stackedMonth = await month.boundingBox();
  expect(stackedPosition).not.toBeNull();
  expect(stackedMonth).not.toBeNull();
  expect(stackedMonth!.y).toBeGreaterThanOrEqual(
    stackedPosition!.y + stackedPosition!.height,
  );
  expect(
    await page.evaluate<boolean>(
      "document.documentElement.scrollWidth <= document.documentElement.clientWidth",
    ),
  ).toBe(true);
  await expect(
    positionTable
      .getByRole("cell", {
        name: "123,456,789,012,345.67 CNY",
      })
      .first(),
  ).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath("finance-overview-summaries-1024.png"),
  });

  const drilldown = page
    .getByRole("region", { name: "记账日历" })
    .getByRole("link", { name: "查看本月流水" });
  await expect(drilldown).toBeVisible();
  await page
    .getByRole("button", { name: longLedger.name, exact: true })
    .focus();
  await page.keyboard.press("Tab");
  await expect(month.getByRole("button", { name: "上个月" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(month.getByRole("button", { name: "下个月" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(drilldown).toBeFocused();
  for (const [width, height] of [
    [1440, 900],
    [1920, 1080],
  ] as const) {
    await page.setViewportSize({ height, width });
    await expect(position).toBeVisible();
    await expect(drilldown).toBeVisible();
    expect(
      await page.evaluate<boolean>(
        "document.documentElement.scrollWidth <= document.documentElement.clientWidth",
      ),
    ).toBe(true);
    await page.screenshot({
      path: testInfo.outputPath(`finance-overview-summaries-${width}.png`),
    });
  }
  await page.setViewportSize({ height: 900, width: 1024 });
  await month.getByRole("button", { name: "上个月" }).focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/month=2026-07/);
  await expect(page.getByLabel("所选月份 2026-07")).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/month=2026-08/);
  await expectNoAccessibilityViolations(page, page.getByRole("main"), testInfo);
  expectNoBrowserErrors(errors);
});

test("contains a maximum-length Ledger name across Finance destinations and supported widths", async ({
  page,
}, testInfo) => {
  const errors = collectBrowserErrors(page);
  const ledger = LedgerResponse.parse({
    ...financeLedgers[0]!,
    name: "W".repeat(100),
  });
  await mockOverviewDetails(page);
  await page.route("**/api/finance/ledgers", async (route) => {
    await route.fulfill({ json: [ledger] });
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
  await page.setViewportSize({ height: 900, width: 1024 });
  await page.goto(
    `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-16`,
  );
  for (const width of [1024, 1280, 1440]) {
    await page.setViewportSize({ height: 900, width });
    for (const destination of [
      "Overview",
      "Transactions",
      "Accounts",
      "Categories",
    ]) {
      await page
        .getByRole("navigation", { name: "Finance navigation" })
        .getByRole("link", { name: destination, exact: true })
        .click();
      const surface = page.getByRole("region", {
        name: destination,
        exact: true,
      });
      if (destination === "Overview")
        await expect(
          page.getByRole("region", { name: "Account 余额" }),
        ).toBeVisible();
      else if (destination === "Transactions")
        await expect(
          page.getByRole("heading", { name: "尚无 Transaction" }),
        ).toBeVisible();
      else
        await expect(
          surface.getByText(`${destination} in ${ledger.name}`, {
            exact: true,
          }),
        ).toBeVisible();
      expect(
        await page.evaluate<boolean>(
          "document.documentElement.scrollWidth <= document.documentElement.clientWidth",
        ),
      ).toBe(true);
      const invoker = surface.getByRole("button", {
        name: ledger.name,
        exact: true,
      });
      expect(
        await invoker.evaluate((element, viewportWidth) => {
          const bounds = element.getBoundingClientRect();
          return (
            bounds.left >= 0 &&
            bounds.right <= viewportWidth &&
            element.scrollWidth <= element.clientWidth
          );
        }, width),
      ).toBe(true);
      await invoker.click();
      const menu = page.getByRole("menu");
      const ledgerChoice = menu.getByRole("menuitem", {
        name: ledger.name,
        exact: true,
      });
      await expect(ledgerChoice).toBeVisible();
      expect(
        await ledgerChoice.evaluate(
          (element) => element.scrollWidth <= element.clientWidth,
        ),
      ).toBe(true);
      await menu
        .getByRole("menuitem", {
          name: `Rename ${ledger.name} Ledger`,
          exact: true,
        })
        .click();
      const dialog = page.getByRole("dialog", { name: "Rename Ledger" });
      await expect(
        dialog.getByRole("textbox", { name: "Ledger name" }),
      ).toHaveValue(ledger.name);
      expect(
        await dialog.evaluate(
          (element) => element.scrollWidth <= element.clientWidth,
        ),
      ).toBe(true);
      await dialog.getByRole("button", { name: "Cancel" }).click();
      await expect(dialog).not.toBeVisible();
      if (width === 1024)
        await expectNoAccessibilityViolations(page, surface, testInfo);
    }
  }
  expectNoBrowserErrors(errors);
});

test("preserves Calendar focus and Quick Entry draft during an Overview refresh", async ({
  page,
}, testInfo) => {
  const errors = collectBrowserErrors(page);
  await page.setViewportSize({ height: 900, width: 1024 });
  await mockOverviewDetails(page);
  let overviewReads = 0;
  let releaseRefresh!: () => void;
  const refreshGate = new Promise<void>((resolve) => {
    releaseRefresh = resolve;
  });
  await page.route("**/api/finance/ledgers", async (route) => {
    await route.fulfill({ json: financeLedgers });
  });
  await page.route(
    "**/api/finance/ledgers/*/overview?month=*",
    async (route) => {
      overviewReads += 1;
      if (overviewReads > 1) await refreshGate;
      await route.fulfill({ json: financeOverviewForMonth("2026-08") });
    },
  );
  const initialUrl = `/finance/overview?ledger=${financeLedgers[0]!.id}&month=2026-08&date=2026-08-16`;
  await page.goto(initialUrl);
  const overview = page.getByRole("region", { exact: true, name: "Overview" });
  const calendar = overview.getByRole("grid", {
    name: "2026年8月记账日历",
  });
  const amount = overview
    .getByRole("form", { name: "快速记账" })
    .getByRole("textbox", { name: "金额" });
  await amount.fill("99.25");
  const selected = calendar.getByRole("button", {
    name: /2026-08-16.*已选/,
  });
  await selected.focus();
  await selected.press("ArrowRight");
  const nextDay = calendar.getByRole("button", { name: /2026-08-17/ });
  await expect(nextDay).toBeFocused();
  await expect(page).toHaveURL(initialUrl);
  await page.evaluate("window.dispatchEvent(new Event('visibilitychange'))");
  await expect.poll(() => overviewReads).toBe(2);
  await expect(
    overview.getByRole("status", { name: "" }).filter({
      hasText: "正在刷新 Overview",
    }),
  ).toBeVisible();
  await expect(calendar).toBeVisible();
  await expect(nextDay).toBeFocused();
  await expect(amount).toHaveValue("99.25");
  await expect(page).toHaveURL(initialUrl);
  await expectNoAccessibilityViolations(page, overview, testInfo);
  releaseRefresh();
  await expect(overview.getByText("正在刷新 Overview…")).not.toBeVisible();
  await expect(nextDay).toBeFocused();
  await nextDay.press("Enter");
  await expect(page).toHaveURL(/date=2026-08-17$/);
  await page.goBack();
  await expect(page).toHaveURL(initialUrl);
  await page.reload();
  await expect(
    calendar.getByRole("button", { name: /2026-08-16.*已选/ }),
  ).toBeVisible();
  expectNoBrowserErrors(errors);
});
