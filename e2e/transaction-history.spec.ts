import { AxeBuilder } from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";

import { partitionFailedResourceLoads } from "../src/test/browser-errors.ts";
import {
  expectCategoryPriority,
  expectGroupedMoneyLines,
  expectNoMidGroupMoneyBreaks,
  renderedTextLines,
} from "./support/rendered-text.ts";
import { enableFastQueryRetries } from "./support/fast-retry.ts";
import {
  AccountResponse,
  CategoryResponse,
  CurrencyResponse,
  FinanceTransactionResponse,
  LedgerResponse,
  MeResponse,
  TransactionHistoryPageResponse,
} from "../src/api/generated/schemas/index.ts";

const accessibilityTags = [
  "wcag2a",
  "wcag2aa",
  "wcag21a",
  "wcag21aa",
  "wcag22aa",
] as const;

type BrowserErrors = {
  consoleErrors: Array<{ location: string; message: string }>;
  pageErrors: string[];
};

function collectBrowserErrors(page: Page): BrowserErrors {
  const errors: BrowserErrors = {
    consoleErrors: [],
    pageErrors: [],
  };
  page.on("pageerror", (error) => errors.pageErrors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error")
      errors.consoleErrors.push({
        location: message.location().url,
        message: message.text(),
      });
  });
  return errors;
}

function expectNoBrowserErrors(errors: BrowserErrors) {
  expect(errors.pageErrors).toEqual([]);
  expect(errors.consoleErrors).toEqual([]);
}

function expectOnlyDeliberateServiceFailures(
  errors: BrowserErrors,
  deliberateUrls: readonly string[],
) {
  expect(errors.pageErrors).toEqual([]);
  const { matched, unexpected } = partitionFailedResourceLoads(
    errors.consoleErrors,
    {
      status: 503,
      statusText: "Service Unavailable",
      urls: [...new Set(deliberateUrls)],
    },
  );
  expect(matched.length).toBeGreaterThan(0);
  expect(unexpected).toEqual([]);
}

const user = MeResponse.parse({
  displayName: "Core Console Operator",
  email: "operator@example.com",
  id: "edb4ee80-17c6-46b5-863e-2afa18e84043",
  username: "operator",
});

const ledger = LedgerResponse.parse({
  id: "11111111-1111-4111-8111-111111111111",
  name: "Personal",
});

const currencies = CurrencyResponse.array().parse([
  { code: "CNY", minorUnit: 2 },
  { code: "JPY", minorUnit: 0 },
  { code: "USD", minorUnit: 2 },
]);

const cnyCash = {
  id: "22222222-2222-4222-8222-222222222221",
  name: "工资卡",
  status: "active",
} as const;
const cnySavings = {
  id: "22222222-2222-4222-8222-222222222222",
  name: "储蓄卡",
  status: "active",
} as const;
const usdCard = {
  id: "22222222-2222-4222-8222-222222222223",
  name: "旅行卡",
  status: "archived",
} as const;
const jpyCash = {
  id: "22222222-2222-4222-8222-222222222224",
  name: "日元现金",
  status: "active",
} as const;

const accounts = AccountResponse.array().parse([
  {
    currency: "CNY",
    currentBalance: { amount: "18420.35", currency: "CNY" },
    id: cnyCash.id,
    name: cnyCash.name,
    nature: "asset",
    openingBalance: { amount: "10000.00", currency: "CNY" },
    status: "active",
    trackingStartDate: "2026-01-01",
  },
  {
    currency: "CNY",
    currentBalance: { amount: "5000.00", currency: "CNY" },
    id: cnySavings.id,
    name: cnySavings.name,
    nature: "asset",
    openingBalance: { amount: "0.00", currency: "CNY" },
    status: "active",
    trackingStartDate: "2026-01-01",
  },
  {
    currency: "USD",
    currentBalance: { amount: "-842.10", currency: "USD" },
    id: usdCard.id,
    name: usdCard.name,
    nature: "liability",
    openingBalance: { amount: "0.00", currency: "USD" },
    status: "archived",
    trackingStartDate: "2025-11-15",
  },
  {
    currency: "JPY",
    currentBalance: { amount: "12000", currency: "JPY" },
    id: jpyCash.id,
    name: jpyCash.name,
    nature: "asset",
    openingBalance: { amount: "0", currency: "JPY" },
    status: "active",
    trackingStartDate: "2026-01-01",
  },
]);

const food = {
  id: "33333333-3333-4333-8333-333333333331",
  name: "餐饮",
  status: "active",
} as const;
const subscriptions = {
  id: "33333333-3333-4333-8333-333333333332",
  name: "订阅",
  status: "archived",
} as const;

const categories = CategoryResponse.array().parse([food, subscriptions]);

function money(amount: string, currency: "CNY" | "JPY" | "USD") {
  return { amount, currency };
}

function ordinaryTransactions() {
  const rows: FinanceTransactionResponse[] = [];
  const dates = ["2026-12-13", "2026-12-12", "2026-12-11", "2026-12-10"];
  let sequence = 1;

  for (const transactionDate of dates) {
    const id = (suffix: string) => `aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaa${suffix}`;
    rows.push(
      FinanceTransactionResponse.parse({
        account: cnyCash,
        categoryAllocations: [
          { amount: money("36.80", "CNY"), category: food },
        ],
        economicAmount: money("36.80", "CNY"),
        id: id(`${String(sequence++).padStart(3, "0")}`),
        kind: "expense",
        ledgerId: ledger.id,
        note: "园区午餐",
        transactionDate,
      }),
      FinanceTransactionResponse.parse({
        account: cnyCash,
        categoryAllocations: [
          { amount: money("18620.00", "CNY"), category: null },
        ],
        economicAmount: money("18620.00", "CNY"),
        id: id(`${String(sequence++).padStart(3, "0")}`),
        kind: "income",
        ledgerId: ledger.id,
        note: "12月工资",
        transactionDate,
      }),
      FinanceTransactionResponse.parse({
        destinationAccount: cnySavings,
        destinationAmount: money("5000.00", "CNY"),
        id: id(`${String(sequence++).padStart(3, "0")}`),
        kind: "internalTransfer",
        ledgerId: ledger.id,
        note: "转入定期备用金",
        sourceAccount: cnyCash,
        sourceAmount: money("5000.00", "CNY"),
        transactionDate,
      }),
      FinanceTransactionResponse.parse({
        account: usdCard,
        categoryAllocations: [
          { amount: money("14.99", "USD"), category: subscriptions },
        ],
        economicAmount: money("14.99", "USD"),
        id: id(`${String(sequence++).padStart(3, "0")}`),
        kind: "expense",
        ledgerId: ledger.id,
        note: "设计软件月费",
        transactionDate,
      }),
      FinanceTransactionResponse.parse({
        account: cnyCash,
        correctionDelta: money("-12.00", "CNY"),
        id: id(`${String(sequence++).padStart(3, "0")}`),
        kind: "balanceAdjustment",
        ledgerId: ledger.id,
        note: "盘点现金差额",
        transactionDate,
      }),
      FinanceTransactionResponse.parse({
        account: jpyCash,
        categoryAllocations: [{ amount: money("820", "JPY"), category: food }],
        economicAmount: money("820", "JPY"),
        id: id(`${String(sequence++).padStart(3, "0")}`),
        kind: "expense",
        ledgerId: ledger.id,
        note: "新宿至羽田机场",
        transactionDate,
      }),
    );
  }

  return rows;
}

const ordinaryPage = TransactionHistoryPageResponse.parse({
  items: ordinaryTransactions(),
  nextCursor: null,
});

async function installApi(
  page: Page,
  options: {
    pages?: TransactionHistoryPageResponse[];
    failAppendOnce?: boolean;
    empty?: boolean;
    initialFailure?: boolean;
  } = {},
) {
  const pages = options.pages ?? [ordinaryPage];
  const cursors: Array<string | null> = [];
  const deliberateFailureUrls: string[] = [];
  let appendAllowed = !options.failAppendOnce;
  let initialAllowed = !options.initialFailure;

  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === "/api/me") return route.fulfill({ json: user });
    if (url.pathname === "/api/finance/ledgers")
      return route.fulfill({ json: [ledger] });
    if (url.pathname === "/api/finance/currencies")
      return route.fulfill({ json: currencies });
    if (url.pathname.endsWith("/accounts"))
      return route.fulfill({ json: accounts });
    if (url.pathname.endsWith("/categories"))
      return route.fulfill({ json: categories });
    if (url.pathname.endsWith("/transactions") && request.method() === "GET") {
      if (!initialAllowed) {
        deliberateFailureUrls.push(request.url());
        return route.fulfill({
          status: 503,
          json: {
            code: "database_unavailable",
            detail: "private database address",
            status: 503,
            title: "Service Unavailable",
            type: "about:blank",
          },
        });
      }
      if (options.empty)
        return route.fulfill({ json: { items: [], nextCursor: null } });
      const cursor = url.searchParams.get("cursor");
      cursors.push(cursor);
      if (!appendAllowed && cursor !== null) {
        deliberateFailureUrls.push(request.url());
        return route.fulfill({
          status: 503,
          json: {
            code: "database_unavailable",
            detail: "private database address",
            status: 503,
            title: "Service Unavailable",
            type: "about:blank",
          },
        });
      }
      const index = cursor === null ? 0 : Number(cursor);
      return route.fulfill({ json: pages[index] ?? pages[0] });
    }
    if (
      /\/transactions\/[^/]+$/.test(url.pathname) &&
      request.method() === "GET"
    ) {
      const id = url.pathname.split("/").at(-1);
      const transaction = pages
        .flatMap((historyPage) => historyPage.items)
        .find((item) => item.id === id);
      return route.fulfill({ json: transaction });
    }
    throw new Error(
      `Unexpected API request: ${request.method()} ${url.pathname}`,
    );
  });

  return {
    cursors,
    deliberateFailureUrls,
    allowAppend() {
      appendAllowed = true;
    },
    allowInitial() {
      initialAllowed = true;
    },
  };
}

async function accessible(page: Page) {
  await page.locator("body").evaluate(async (element) => {
    await Promise.all(
      element
        .getAnimations({ subtree: true })
        .map((animation) => animation.finished.catch(() => undefined)),
    );
  });
  expect(
    (await new AxeBuilder({ page }).withTags([...accessibilityTags]).analyze())
      .violations,
  ).toEqual([]);
}

async function fullyVisibleRows(page: Page) {
  return page.locator("tbody tr").evaluateAll(
    (rows) =>
      rows.filter((row) => {
        const bounds = row.getBoundingClientRect();
        return bounds.top >= 0 && bounds.bottom <= window.innerHeight;
      }).length,
  );
}

test("compact history keeps its table, filters, and both sidebars usable at every desktop width", async ({
  page,
}, testInfo) => {
  const errors = collectBrowserErrors(page);
  await installApi(page);
  await page.goto(`/finance/transactions?ledger=${ledger.id}`);
  const transactions = page.getByRole("region", {
    exact: true,
    name: "Transactions",
  });
  const table = transactions.getByRole("table", {
    name: /Transaction 流水/,
  });
  await expect(table).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await expect(
    page.getByRole("form", { name: "筛选 Transaction" }),
  ).toBeVisible();
  const jpyRow = page
    .getByRole("row", { name: /^支出，2026-12-13，Transaction ID / })
    .filter({ hasText: "−820 JPY" });
  await expect(jpyRow).toHaveCount(1);
  await expect(jpyRow).toContainText("自 日元现金");
  await expect(jpyRow).not.toContainText("820.00");

  for (const width of [1024, 1280, 1440, 1920]) {
    await page.setViewportSize({ height: 900, width });
    for (const collapsed of [false, true]) {
      if (collapsed) {
        await page.getByRole("button", { name: "收起侧边栏" }).click();
      }
      await expect(
        page.getByRole("complementary", { name: "Core Console 侧边栏" }),
      ).toHaveCSS("width", collapsed ? "56px" : "240px");
      await page.evaluate(() => window.scrollTo(0, 0));
      await expect(table).toBeVisible();
      expect(
        await page.evaluate(
          () =>
            document.documentElement.scrollWidth <=
            document.documentElement.clientWidth,
        ),
      ).toBe(true);
      await expectNoAxeViolations(page, transactions);
      const visibleRows = await fullyVisibleRows(page);
      await testInfo.attach(`density-${width}-${collapsed ? "56" : "240"}`, {
        body: JSON.stringify({ collapsed, visibleRows, width }),
        contentType: "application/json",
      });
      expect(
        visibleRows,
        `${visibleRows} complete rows at ${width}px with ${
          collapsed ? "collapsed" : "expanded"
        } sidebar`,
      ).toBeGreaterThanOrEqual(width === 1024 ? 5 : 8);
      await page.screenshot({
        path: testInfo.outputPath(
          `history-${width}-${collapsed ? "56" : "240"}.png`,
        ),
        fullPage: false,
      });
      if (collapsed) {
        await page.getByRole("button", { name: "展开侧边栏" }).click();
      }
    }
  }
  await page.evaluate(() => window.scrollTo(0, 900));
  const stickyHeader = await table.locator("thead").boundingBox();
  expect(stickyHeader).not.toBeNull();
  expect(stickyHeader!.y).toBeGreaterThanOrEqual(0);
  expect(stickyHeader!.y).toBeLessThanOrEqual(1);
  await page.evaluate(() => window.scrollTo(0, 0));
  await jpyRow.scrollIntoViewIfNeeded();
  await jpyRow.screenshot({
    path: testInfo.outputPath("history-jpy-row.png"),
  });
  await page.evaluate(() => window.scrollTo(0, 0));
  expectNoBrowserErrors(errors);
});

test("applies unambiguous filters and preserves portable Ledger context", async ({
  page,
}, testInfo) => {
  const errors = collectBrowserErrors(page);
  const teamLedger = LedgerResponse.parse({
    id: "55555555-5555-4555-8555-555555555555",
    name: "Team fund",
  });
  const firstCash = AccountResponse.parse({
    ...accounts[0]!,
    id: "22222222-2222-4222-8222-222222222231",
    name: "现金",
  });
  const secondCash = AccountResponse.parse({
    ...accounts[0]!,
    id: "22222222-2222-4222-8222-222222222232",
    name: "现金",
  });
  const archivedCash = AccountResponse.parse({
    ...accounts[0]!,
    id: "22222222-2222-4222-8222-222222222233",
    name: "备用现金",
    status: "archived",
  });
  const collidingCash = AccountResponse.parse({
    ...archivedCash,
    id: "22222222-2222-4222-8222-222222222234",
    name: "备用现金（已归档）",
    status: "active",
  });
  const namedUnclassified = CategoryResponse.parse({
    id: "33333333-3333-4333-8333-333333333341",
    name: "未分类",
    status: "active",
  });
  const archivedSubscription = CategoryResponse.parse({
    id: "33333333-3333-4333-8333-333333333342",
    name: "订阅",
    status: "archived",
  });
  const collidingSubscription = CategoryResponse.parse({
    ...archivedSubscription,
    id: "33333333-3333-4333-8333-333333333343",
    name: "订阅（已归档）",
    status: "active",
  });
  const allAccounts = AccountResponse.array().parse([
    firstCash,
    secondCash,
    archivedCash,
    collidingCash,
    ...accounts.filter(
      (account) =>
        !new Set<string>([usdCard.id, cnyCash.id, jpyCash.id]).has(account.id),
    ),
  ]);
  const allCategories = CategoryResponse.array().parse([
    namedUnclassified,
    archivedSubscription,
    collidingSubscription,
  ]);
  const cashReference = (account: typeof firstCash) => ({
    id: account.id,
    name: account.name,
    status: account.status,
  });
  const incomeForFirst = FinanceTransactionResponse.parse({
    account: cashReference(firstCash),
    categoryAllocations: [{ amount: money("120.00", "CNY"), category: null }],
    economicAmount: money("120.00", "CNY"),
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaa931",
    kind: "income",
    ledgerId: ledger.id,
    note: "同名 Account 收入",
    transactionDate: "2026-12-10",
  });
  const transferIntoSecond = FinanceTransactionResponse.parse({
    destinationAccount: cashReference(secondCash),
    destinationAmount: money("50.00", "CNY"),
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaa932",
    kind: "internalTransfer",
    ledgerId: ledger.id,
    note: "同名 Account 转入",
    sourceAccount: cnySavings,
    sourceAmount: money("50.00", "CNY"),
    transactionDate: "2026-12-10",
  });
  const namedUnclassifiedExpense = FinanceTransactionResponse.parse({
    account: cashReference(firstCash),
    categoryAllocations: [
      { amount: money("30.00", "CNY"), category: namedUnclassified },
    ],
    economicAmount: money("30.00", "CNY"),
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaa933",
    kind: "expense",
    ledgerId: ledger.id,
    note: "名称恰好为未分类",
    transactionDate: "2026-12-09",
  });
  const uncategorizedExpense = FinanceTransactionResponse.parse({
    account: cashReference(firstCash),
    categoryAllocations: [{ amount: money("20.00", "CNY"), category: null }],
    economicAmount: money("20.00", "CNY"),
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaa934",
    kind: "expense",
    ledgerId: ledger.id,
    note: "未分类午餐",
    transactionDate: "2026-12-09",
  });
  const olderSecondAccountIncome = FinanceTransactionResponse.parse({
    ...incomeForFirst,
    account: cashReference(secondCash),
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaa935",
    note: "较早的同名 Account 收入",
    transactionDate: "2026-12-01",
  });
  const allTransactions = [
    incomeForFirst,
    transferIntoSecond,
    namedUnclassifiedExpense,
    uncategorizedExpense,
    olderSecondAccountIncome,
  ];
  const requests: URL[] = [];

  const matches = (transaction: FinanceTransactionResponse, url: URL) => {
    const accountId = url.searchParams.get("accountId");
    const categoryId = url.searchParams.get("categoryId");
    const kind = url.searchParams.get("kind");
    const from = url.searchParams.get("fromDate");
    const to = url.searchParams.get("toDate");
    const uncategorized = url.searchParams.get("uncategorized") === "true";
    if (from && transaction.transactionDate < from) return false;
    if (to && transaction.transactionDate > to) return false;
    if (kind && transaction.kind !== kind) return false;
    if (accountId) {
      const accountIds =
        transaction.kind === "internalTransfer"
          ? [transaction.sourceAccount.id, transaction.destinationAccount.id]
          : [transaction.account.id];
      if (!accountIds.includes(accountId)) return false;
    }
    if (categoryId || uncategorized) {
      if (
        transaction.kind === "internalTransfer" ||
        transaction.kind === "balanceAdjustment"
      ) {
        return false;
      }
      if (
        categoryId &&
        !transaction.categoryAllocations.some(
          (allocation) => allocation.category?.id === categoryId,
        )
      ) {
        return false;
      }
      if (
        uncategorized &&
        transaction.categoryAllocations.some(
          (allocation) => allocation.category !== null,
        )
      ) {
        return false;
      }
    }
    return true;
  };

  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === "/api/me") return route.fulfill({ json: user });
    if (url.pathname === "/api/finance/ledgers")
      return route.fulfill({ json: [ledger, teamLedger] });
    if (url.pathname === "/api/finance/currencies")
      return route.fulfill({ json: currencies });
    if (url.pathname.endsWith("/accounts"))
      return route.fulfill({ json: allAccounts });
    if (url.pathname.endsWith("/categories"))
      return route.fulfill({ json: allCategories });
    if (url.pathname.endsWith("/transactions") && request.method() === "GET") {
      requests.push(url);
      if (url.pathname.includes(teamLedger.id))
        return route.fulfill({ json: { items: [], nextCursor: null } });
      const filtered =
        url.searchParams.has("accountId") ||
        url.searchParams.has("fromDate") ||
        url.searchParams.has("toDate") ||
        url.searchParams.has("kind") ||
        url.searchParams.has("categoryId") ||
        url.searchParams.has("uncategorized");
      if (!filtered && url.searchParams.get("cursor") === null) {
        return route.fulfill({
          json: { items: allTransactions.slice(0, 4), nextCursor: "more" },
        });
      }
      if (!filtered && url.searchParams.get("cursor") === "more") {
        return route.fulfill({
          json: { items: [olderSecondAccountIncome], nextCursor: null },
        });
      }
      return route.fulfill({
        json: {
          items: allTransactions.filter((transaction) =>
            matches(transaction, url),
          ),
          nextCursor: null,
        },
      });
    }
    throw new Error(
      `Unexpected API request: ${request.method()} ${url.pathname}`,
    );
  });

  await page.setViewportSize({ height: 900, width: 1280 });
  await page.goto(`/finance/transactions?ledger=${ledger.id}`);
  const transactions = page.getByRole("region", {
    exact: true,
    name: "Transactions",
  });
  const filters = transactions.getByRole("form", {
    name: "筛选 Transaction",
  });
  const applied = transactions.getByRole("group", { name: "已应用筛选" });
  const account = filters.getByRole("combobox", { name: "Account" });
  const fromDate = filters.getByLabel("起始日期");
  const toDate = filters.getByLabel("结束日期");
  const kind = filters.getByRole("combobox", { name: "类型" });
  const category = filters.getByRole("combobox", { name: "Category" });
  const apply = filters.getByRole("button", { name: "应用", exact: true });
  const clear = filters.getByRole("button", { name: "清除", exact: true });

  await expect(transactions.getByRole("table")).toBeVisible();
  await expect(filters).toBeVisible();
  await expect(
    transactions.getByRole("button", { name: "记录 Transaction" }),
  ).toBeEnabled();
  await expect(applied).toContainText("全部 Transaction，按后端顺序显示。");
  for (const label of ["起始日期", "结束日期", "Account", "类型", "Category"]) {
    await expect(filters.getByText(label, { exact: true })).toBeVisible();
  }

  await expect(
    account.getByRole("option", {
      name: `现金（Account ID ${firstCash.id}）`,
      exact: true,
    }),
  ).toHaveCount(1);
  await expect(
    account.getByRole("option", {
      name: `现金（Account ID ${secondCash.id}）`,
      exact: true,
    }),
  ).toHaveCount(1);
  await expect(
    account.getByRole("option", {
      name: `备用现金（已归档）（Account ID ${archivedCash.id}）`,
      exact: true,
    }),
  ).toHaveCount(1);
  await expect(
    account.getByRole("option", {
      name: `备用现金（已归档）（启用）（Account ID ${collidingCash.id}）`,
      exact: true,
    }),
  ).toHaveCount(1);
  await expect(
    category.getByRole("option", {
      name: `未分类（Category ID ${namedUnclassified.id}）`,
      exact: true,
    }),
  ).toHaveCount(1);
  await expect(
    category.getByRole("option", {
      name: `订阅（已归档）（Category ID ${archivedSubscription.id}）`,
      exact: true,
    }),
  ).toHaveCount(1);
  await expect(
    category.getByRole("option", {
      name: `订阅（已归档）（启用）（Category ID ${collidingSubscription.id}）`,
      exact: true,
    }),
  ).toHaveCount(1);

  await transactions.getByRole("button", { name: "加载更多" }).click();
  await expect(
    transactions.getByRole("row", {
      name: new RegExp(`Transaction ID ${olderSecondAccountIncome.id}$`),
    }),
  ).toBeVisible();

  await account.selectOption(firstCash.id);
  await expect(
    filters.getByText("筛选修改尚未应用，结果仍对应已应用的筛选。"),
  ).toBeVisible();
  await expect(page).not.toHaveURL(/account_id=/);
  await expect(
    transactions.getByRole("row", { name: /Transaction ID/ }),
  ).toHaveCount(5);
  await apply.click();
  await expect(page).toHaveURL(new RegExp(`account_id=${firstCash.id}`));
  await expect(applied).toContainText(
    `Account 现金（Account ID ${firstCash.id}）`,
  );
  await expect(
    transactions.getByRole("row", { name: /Transaction ID/ }),
  ).toHaveCount(3);
  await expect(
    transactions.getByRole("row", {
      name: new RegExp(`Transaction ID ${olderSecondAccountIncome.id}$`),
    }),
  ).toHaveCount(0);
  expect(requests.at(-1)!.searchParams.has("cursor")).toBe(false);
  await transactions.screenshot({
    path: testInfo.outputPath("filters-applied-first-account.png"),
  });

  await account.selectOption(secondCash.id);
  await apply.click();
  await expect(page).toHaveURL(new RegExp(`account_id=${secondCash.id}`));
  await expect(applied).toContainText(
    `Account 现金（Account ID ${secondCash.id}）`,
  );
  await expect(
    transactions.getByRole("row", {
      name: new RegExp(`Transaction ID ${transferIntoSecond.id}$`),
    }),
  ).toContainText("转入 现金");
  await expect(
    transactions.getByRole("row", { name: /Transaction ID/ }),
  ).toHaveCount(2);
  await transactions.screenshot({
    path: testInfo.outputPath("filters-applied-second-account.png"),
  });

  await account.selectOption(cnySavings.id);
  await apply.click();
  await expect(page).toHaveURL(new RegExp(`account_id=${cnySavings.id}`));
  await expect(applied).toContainText("Account 储蓄卡");
  await expect(
    transactions.getByRole("row", {
      name: new RegExp(`Transaction ID ${transferIntoSecond.id}$`),
    }),
  ).toContainText("转出 储蓄卡");

  await account.selectOption(secondCash.id);
  await apply.click();
  await expect(page).toHaveURL(new RegExp(`account_id=${secondCash.id}`));
  await expect(applied).toContainText(
    `Account 现金（Account ID ${secondCash.id}）`,
  );
  const secondAccountUrl = page.url();

  await fromDate.fill("2026-12-20");
  await toDate.fill("2026-12-10");
  await expect(fromDate).toHaveValue("2026-12-20");
  await expect(toDate).toHaveValue("2026-12-10");
  await apply.click();
  await expect(filters.getByRole("alert")).toHaveText(
    "起始日期不能晚于结束日期。",
  );
  await expect(fromDate).toBeFocused();
  await expect(page).toHaveURL(secondAccountUrl);
  await expect(applied).toContainText(
    `Account 现金（Account ID ${secondCash.id}）`,
  );

  await fromDate.fill("2026-12-10");
  await toDate.fill("2026-12-10");
  await apply.click();
  await expect(page).toHaveURL(/from=2026-12-10/);
  await expect(page).toHaveURL(/to=2026-12-10/);
  await expect(applied).toContainText("从 2026-12-10 · 至 2026-12-10");
  expect(requests.at(-1)!.searchParams.get("fromDate")).toBe("2026-12-10");
  expect(requests.at(-1)!.searchParams.get("toDate")).toBe("2026-12-10");

  await page.goBack();
  await expect(fromDate).toHaveValue("");
  await expect(account).toHaveValue(secondCash.id);
  await expect(applied).toContainText(
    `Account 现金（Account ID ${secondCash.id}）`,
  );
  await page.goForward();
  await expect(fromDate).toHaveValue("2026-12-10");
  await expect(toDate).toHaveValue("2026-12-10");
  await expect(applied).toContainText("从 2026-12-10 · 至 2026-12-10");

  await clear.click();
  await expect(page).toHaveURL(`/finance/transactions?ledger=${ledger.id}`);
  await expect(applied).toContainText("全部 Transaction，按后端顺序显示。");
  await expect(account).toHaveValue("");
  await expect(clear).toBeFocused();

  await fromDate.fill("2026-12-09");
  await category.selectOption(`category:${namedUnclassified.id}`);
  await kind.selectOption("expense");
  await apply.click();
  await expect(applied).toContainText(
    `Category 未分类（Category ID ${namedUnclassified.id}）`,
  );
  await expect(
    transactions.getByRole("row", {
      name: new RegExp(`Transaction ID ${namedUnclassifiedExpense.id}$`),
    }),
  ).toBeVisible();

  await category.selectOption("uncategorized");
  await expect(category).toHaveValue("uncategorized");
  await apply.click();
  await expect(page).toHaveURL(/uncategorized=true/);
  await expect(page).not.toHaveURL(/category_id=/);
  await expect(applied).toContainText("Category 未分类");
  await expect(applied).not.toContainText("Category ID");
  await expect(
    transactions.getByRole("row", {
      name: new RegExp(`Transaction ID ${uncategorizedExpense.id}$`),
    }),
  ).toBeVisible();
  await transactions.screenshot({
    path: testInfo.outputPath("filters-unclassified.png"),
  });

  await page.getByRole("button", { name: ledger.name, exact: true }).click();
  await page.getByRole("menuitem", { name: teamLedger.name }).click();
  await expect(page).toHaveURL(new RegExp(`ledger=${teamLedger.id}`));
  await expect(page).toHaveURL(/from=2026-12-09/);
  await expect(page).toHaveURL(/kind=expense/);
  await expect(page).toHaveURL(/uncategorized=true/);
  await expect(page).not.toHaveURL(/account_id=/);
  await expect(page).not.toHaveURL(/category_id=/);
  await expect(fromDate).toHaveValue("2026-12-09");
  await expect(kind).toHaveValue("expense");
  await expect(category).toHaveValue("uncategorized");
  await expect(account).toHaveValue("");
  await expect(applied).toContainText(
    "已应用筛选：从 2026-12-09 · 支出 · Category 未分类",
  );
  await expectNoAxeViolations(page, transactions);
  await expectNoBrowserErrors(errors);
});

test("long Money, references, collisions, and archived roles never overflow the history", async ({
  page,
}, testInfo) => {
  const errors = collectBrowserErrors(page);
  const longAccount = AccountResponse.parse({
    ...accounts[0]!,
    id: "22222222-2222-4222-8222-222222222299",
    name: "家庭共同支出及年度旅行专项备用金·浦东分行·长期未使用但仍需追溯的历史账户",
  });
  const longCategory = CategoryResponse.parse({
    id: "33333333-3333-4333-8333-333333333399",
    name: "旅行及跨城市交通·家庭年度长途出行专项费用·含历史票据核对",
    status: "active",
  });
  const duplicateAccount = AccountResponse.parse({
    ...accounts[0]!,
    id: "22222222-2222-4222-8222-222222222298",
  });
  const longAccountReference = {
    id: longAccount.id,
    name: longAccount.name,
    status: longAccount.status,
  } as const;
  const duplicateAccountReference = {
    id: duplicateAccount.id,
    name: duplicateAccount.name,
    status: duplicateAccount.status,
  } as const;
  const cnyCashReference = {
    id: cnyCash.id,
    name: cnyCash.name,
    status: cnyCash.status,
  } as const;
  const namedUncategorized = CategoryResponse.parse({
    id: "33333333-3333-4333-8333-333333333398",
    name: "未分类",
    status: "active",
  });
  const stressPages = [
    TransactionHistoryPageResponse.parse({
      items: [
        FinanceTransactionResponse.parse({
          account: longAccountReference,
          categoryAllocations: [
            {
              amount: money("123456789012345678901234567890.01", "CNY"),
              category: longCategory,
            },
          ],
          economicAmount: money("123456789012345678901234567890.01", "CNY"),
          id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaa901",
          kind: "expense",
          ledgerId: ledger.id,
          note: "跨区域差旅报销核对·票据编号 TP2026121300001743·请与原始回单逐项核对".repeat(
            4,
          ),
          transactionDate: "2026-12-14",
        }),
        FinanceTransactionResponse.parse({
          account: duplicateAccountReference,
          categoryAllocations: [
            { amount: money("39.00", "CNY"), category: namedUncategorized },
          ],
          economicAmount: money("39.00", "CNY"),
          id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaa902",
          kind: "expense",
          ledgerId: ledger.id,
          note: "名称恰好为未分类",
          transactionDate: "2026-12-14",
        }),
        FinanceTransactionResponse.parse({
          account: cnyCashReference,
          categoryAllocations: [
            { amount: money("39.00", "CNY"), category: null },
          ],
          economicAmount: money("39.00", "CNY"),
          id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaa903",
          kind: "expense",
          ledgerId: ledger.id,
          note: "同日午餐",
          transactionDate: "2026-12-14",
        }),
        FinanceTransactionResponse.parse({
          destinationAccount: cnySavings,
          destinationAmount: money("9007199254740993.25", "CNY"),
          id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaa904",
          kind: "internalTransfer",
          ledgerId: ledger.id,
          note: "长金额转账",
          sourceAccount: longAccountReference,
          sourceAmount: money("9007199254740993.25", "CNY"),
          transactionDate: "2026-12-14",
        }),
      ],
      nextCursor: null,
    }),
  ];
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === "/api/me") return route.fulfill({ json: user });
    if (url.pathname === "/api/finance/ledgers")
      return route.fulfill({ json: [ledger] });
    if (url.pathname === "/api/finance/currencies")
      return route.fulfill({ json: currencies });
    if (url.pathname.endsWith("/accounts"))
      return route.fulfill({
        json: [longAccount, duplicateAccount, ...accounts],
      });
    if (url.pathname.endsWith("/categories"))
      return route.fulfill({
        json: [longCategory, namedUncategorized, ...categories],
      });
    if (url.pathname.endsWith("/transactions"))
      return route.fulfill({ json: stressPages[0] });
    throw new Error(
      `Unexpected API request: ${request.method()} ${url.pathname}`,
    );
  });
  await page.goto(`/finance/transactions?ledger=${ledger.id}`);
  const transactions = page.getByRole("region", {
    exact: true,
    name: "Transactions",
  });
  const table = transactions.getByRole("table", {
    name: /Transaction 流水/,
  });
  await expect(table).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  const sidebar = page.getByRole("complementary", {
    name: "Core Console 侧边栏",
  });

  for (const width of [1024, 1280, 1440, 1920]) {
    await page.setViewportSize({ height: 900, width });
    for (const collapsed of [false, true]) {
      if (collapsed) {
        await page.getByRole("button", { name: "收起侧边栏" }).click();
      }
      await expect(sidebar).toHaveCSS("width", collapsed ? "56px" : "240px");
      expect(
        await page.evaluate(
          () =>
            document.documentElement.scrollWidth <=
            document.documentElement.clientWidth,
        ),
      ).toBe(true);
      expect(
        await table.evaluate(
          (element) => element.scrollWidth <= element.clientWidth,
        ),
      ).toBe(true);
      for (const row of await page.locator("tbody tr").all()) {
        expect(
          await row.evaluate(
            (element) => element.scrollWidth <= element.clientWidth,
          ),
        ).toBe(true);
        for (const cell of await row.getByRole("cell").all()) {
          expect(
            await cell.evaluate(
              (element) => element.scrollWidth <= element.clientWidth + 1,
            ),
          ).toBe(true);
        }
      }
      await expect(transactions).toContainText(
        "123,456,789,012,345,678,901,234,567,890.01 CNY",
      );
      const firstRow = transactions.getByRole("row", {
        name: /^支出，2026-12-14，Transaction ID aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaa901$/,
      });
      await expectGroupedMoneyLines(
        firstRow.getByRole("cell").filter({
          hasText: "123,456,789,012,345,678,901,234,567,890.01 CNY",
        }),
        "−123,456,789,012,345,678,901,234,567,890.01 CNY",
        { rightAligned: true },
      );
      const dataRows = transactions.getByRole("row", {
        name: /Transaction ID/,
      });
      for (const row of await dataRows.all()) {
        const cell = row.getByRole("cell").filter({
          hasText: /\b(?:CNY|JPY|USD)\b/,
        });
        expectNoMidGroupMoneyBreaks(await renderedTextLines(cell));
      }
      if (width === 1024 && !collapsed) {
        const accountCell = firstRow.getByRole("cell").filter({
          hasText: "家庭共同支出",
        });
        await expectCategoryPriority(accountCell, {
          categoryText: "旅行及跨城市交通",
          noteText: "跨区域差旅报销核对",
        });
      }
      await expect(transactions).toContainText("Account ID");
      await expect(transactions).toContainText("Category ID");
      await expect(
        transactions.getByRole("row", {
          name: /^支出，2026-12-14，Transaction ID aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaa903$/,
        }),
      ).toContainText("未分类");
      await expect(
        transactions.getByRole("row", {
          name: /^支出，2026-12-14，Transaction ID aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaa902$/,
        }),
      ).toContainText(
        "未分类（Category ID 33333333-3333-4333-8333-333333333398）",
      );
      const duplicateExpense = transactions.getByRole("row", {
        name: /^支出，2026-12-14，Transaction ID aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaa902$/,
      });
      await expect(
        duplicateExpense
          .locator('span[lang="en"]')
          .filter({ hasText: "Account ID" })
          .first(),
      ).toHaveAttribute("lang", "en");
      await expect(
        duplicateExpense
          .locator('span[lang="en"]')
          .filter({ hasText: "Category ID" })
          .first(),
      ).toHaveAttribute("lang", "en");
      await expect(duplicateExpense).toContainText("工资卡");
      await expectNoAxeViolations(page, transactions);
      if (collapsed) {
        await page.getByRole("button", { name: "展开侧边栏" }).click();
        await expect(sidebar).toHaveCSS("width", "240px");
      }
    }
  }
  await table.screenshot({
    path: testInfo.outputPath("history-stress.png"),
  });
  expectNoBrowserErrors(errors);
});

test("retries the same append cursor, keeps earlier rows, and announces unique additions", async ({
  page,
}, testInfo) => {
  const errors = collectBrowserErrors(page);
  await enableFastQueryRetries(page);
  const firstPage = TransactionHistoryPageResponse.parse({
    items: ordinaryTransactions().slice(0, 10),
    nextCursor: "1",
  });
  const secondPage = TransactionHistoryPageResponse.parse({
    items: ordinaryTransactions().slice(10, 15),
    nextCursor: null,
  });
  const api = await installApi(page, {
    pages: [firstPage, secondPage],
    failAppendOnce: true,
  });
  await page.goto(`/finance/transactions?ledger=${ledger.id}`);
  const transactions = page.getByRole("region", {
    exact: true,
    name: "Transactions",
  });
  const rows = transactions.getByRole("row", { name: /Transaction ID/ });
  await expect(rows).toHaveCount(10);
  await transactions.getByRole("button", { name: "加载更多" }).click();
  const failure = transactions.getByRole("alert");
  await expect(failure).toContainText("无法加载更多 Transaction。", {
    timeout: 20_000,
  });
  await expect(rows).toHaveCount(10);
  await expect(failure).not.toContainText("private database address");
  api.allowAppend();
  await transactions.getByRole("button", { name: "重试加载更多" }).click();
  await expect(rows).toHaveCount(15);
  await expect(transactions.getByRole("status")).toContainText(
    "新增 5 笔，已加载 15 笔。",
  );
  expect(api.cursors[0]).toBeNull();
  expect(new Set(api.cursors.slice(1))).toEqual(new Set(["1"]));
  await expectNoAxeViolations(page, transactions);
  await page.screenshot({
    path: testInfo.outputPath("history-append.png"),
  });
  expectOnlyDeliberateServiceFailures(errors, api.deliberateFailureUrls);
});

test("announces consecutive equal-sized appends and deduplicates cross-page IDs", async ({
  page,
}, testInfo) => {
  const errors = collectBrowserErrors(page);
  const items = ordinaryTransactions();
  const firstPage = TransactionHistoryPageResponse.parse({
    items: items.slice(0, 16),
    nextCursor: "1",
  });
  const secondPage = TransactionHistoryPageResponse.parse({
    items: [...items.slice(16, 20), items[0]!],
    nextCursor: "2",
  });
  const thirdPage = TransactionHistoryPageResponse.parse({
    items: [...items.slice(20, 24), items[16]!],
    nextCursor: null,
  });
  await installApi(page, { pages: [firstPage, secondPage, thirdPage] });
  await page.goto(`/finance/transactions?ledger=${ledger.id}`);
  const transactions = page.getByRole("region", {
    exact: true,
    name: "Transactions",
  });
  const rows = transactions.getByRole("row", { name: /Transaction ID/ });
  const status = transactions.getByRole("status");
  await expect(rows).toHaveCount(16);

  await transactions.getByRole("button", { name: "加载更多" }).click();
  await expect(rows).toHaveCount(20);
  await expect(status).toHaveText("新增 4 笔，已加载 20 笔。");

  await transactions.getByRole("button", { name: "加载更多" }).click();
  await expect(rows).toHaveCount(24);
  await expect(status).toHaveText("新增 4 笔，已加载 24 笔。");
  await expectNoAxeViolations(page, transactions);
  await page.screenshot({
    path: testInfo.outputPath("history-repeat-append.png"),
  });
  expectNoBrowserErrors(errors);
});

test("contains initial failure and empty states without losing the filter region", async ({
  page,
}) => {
  const errors = collectBrowserErrors(page);
  await enableFastQueryRetries(page);
  const api = await installApi(page, { initialFailure: true });
  await page.goto(`/finance/transactions?ledger=${ledger.id}`);
  const transactions = page.getByRole("region", {
    exact: true,
    name: "Transactions",
  });
  const error = transactions.getByRole("alert");
  await expect(error).toContainText("无法加载 Transaction 流水", {
    timeout: 20_000,
  });
  await expect(error).not.toContainText("private database address");
  await expect(
    page.getByRole("form", { name: "筛选 Transaction" }),
  ).toBeVisible();
  api.allowInitial();
  await error.getByRole("button", { name: "重试" }).click();
  await expect(
    transactions.getByRole("row", { name: /Transaction ID/ }),
  ).toHaveCount(24);

  await page.unroute("**/api/**");
  await installApi(page, { empty: true });
  await page.reload();
  await expect(
    transactions.getByRole("heading", { name: "尚无 Transaction" }),
  ).toBeVisible();
  await expect(
    transactions.getByRole("button", { name: "加载更多" }),
  ).toHaveCount(0);
  await expectNoAxeViolations(page, transactions);
  expectOnlyDeliberateServiceFailures(errors, api.deliberateFailureUrls);
});

test("recovers a failed Account dependency through keyboard retry without losing filter work", async ({
  page,
}) => {
  const errors = collectBrowserErrors(page);
  const deliberateFailureUrls: string[] = [];
  const requests: string[] = [];
  let accountsFail = true;
  let accountsGate: Promise<void> | null = null;
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    requests.push(`${request.method()} ${url.pathname}${url.search}`);
    if (url.pathname === "/api/me") return route.fulfill({ json: user });
    if (url.pathname === "/api/finance/ledgers")
      return route.fulfill({ json: [ledger] });
    if (url.pathname === "/api/finance/currencies")
      return route.fulfill({ json: currencies });
    if (url.pathname.endsWith("/accounts")) {
      if (accountsFail) {
        deliberateFailureUrls.push(request.url());
        return route.fulfill({
          status: 503,
          json: {
            code: "database_unavailable",
            detail: "private database address",
            status: 503,
            title: "Service Unavailable",
            type: "about:blank",
          },
        });
      }
      if (accountsGate) await accountsGate;
      return route.fulfill({ json: accounts });
    }
    if (url.pathname.endsWith("/categories"))
      return route.fulfill({ json: categories });
    if (url.pathname.endsWith("/transactions") && request.method() === "GET")
      return route.fulfill({ json: ordinaryPage });
    throw new Error(
      `Unexpected API request: ${request.method()} ${url.pathname}`,
    );
  });
  const entry = `/finance/transactions?ledger=${ledger.id}&from=2026-12-01&to=2026-12-31&account_id=${cnyCash.id}&category_id=${food.id}`;
  await page.goto(entry);
  const transactions = page.getByRole("region", {
    exact: true,
    name: "Transactions",
  });
  const retry = page.getByRole("button", { name: /重试加载\s*Account/ });
  await expect(retry).toBeEnabled({ timeout: 20_000 });
  await expect(transactions.getByRole("alert")).not.toContainText(
    "private database address",
  );
  await expect(
    transactions.getByRole("row", { name: /Transaction ID/ }).first(),
  ).toBeVisible();
  const date = page.getByLabel("起始日期");
  await date.fill("2026-12-03");
  await accessible(page);
  const before = requests.length;
  accountsFail = false;
  let releaseAccounts!: () => void;
  accountsGate = new Promise<void>((resolve) => {
    releaseAccounts = resolve;
  });
  await retry.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByText("正在重试加载Account…")).toBeVisible();
  await expect(retry).toBeDisabled();
  await expect(retry).toBeFocused();
  await page.keyboard.press("Enter");
  releaseAccounts();
  await expect(page.getByText("Account数据已恢复。")).toBeVisible();
  await expect(retry).toBeFocused();
  await expect(date).toHaveValue("2026-12-03");
  await expect(page).toHaveURL(entry);
  expect(requests.slice(before)).toEqual([
    `GET /api/finance/ledgers/${ledger.id}/accounts`,
  ]);
  expect(
    requests.filter((request) => /^(POST|PUT|DELETE) /.test(request)),
  ).toEqual([]);
  await accessible(page);
  expectOnlyDeliberateServiceFailures(errors, deliberateFailureUrls);
});

test("keeps the Transaction table and filters within 1024, 1280, and 1440 viewports", async ({
  page,
}) => {
  const errors = collectBrowserErrors(page);
  await installApi(page);
  await page.goto(`/finance/transactions?ledger=${ledger.id}`);
  const transactions = page.getByRole("region", {
    exact: true,
    name: "Transactions",
  });
  const table = transactions.getByRole("table", {
    name: /Transaction 流水/,
  });
  const filters = transactions.getByRole("form", {
    name: "筛选 Transaction",
  });
  const sidebar = page.getByRole("complementary", {
    name: "Core Console 侧边栏",
  });
  await expect(table).toBeVisible();
  await expect(filters).toBeVisible();
  for (const width of [1024, 1280, 1440]) {
    await page.setViewportSize({ height: 900, width });
    for (const collapsed of [false, true]) {
      if (collapsed) {
        await page.getByRole("button", { name: "收起侧边栏" }).click();
      }
      await expect(sidebar).toHaveCSS("width", collapsed ? "56px" : "240px");
      for (const surface of [table, filters]) {
        expect(
          await surface.evaluate(
            (element) => element.scrollWidth <= element.clientWidth,
          ),
        ).toBe(true);
        const bounds = await surface.boundingBox();
        expect(bounds).not.toBeNull();
        expect(bounds!.x).toBeGreaterThanOrEqual(-1);
        expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width + 1);
      }
      expect(
        await page.evaluate(
          () =>
            document.documentElement.scrollWidth <=
            document.documentElement.clientWidth,
        ),
      ).toBe(true);
      if (collapsed) {
        await page.getByRole("button", { name: "展开侧边栏" }).click();
      }
    }
  }
  expectNoBrowserErrors(errors);
});

test("keyboard menu activation restores the invoking row control after edit and delete dismissal", async ({
  page,
}, testInfo) => {
  const errors = collectBrowserErrors(page);
  await installApi(page);
  await page.goto(`/finance/transactions?ledger=${ledger.id}`);
  const expenseId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaa001";
  const row = page.getByRole("row", {
    name: `支出，2026-12-13，Transaction ID ${expenseId}`,
  });
  const view = row.getByRole("link", { name: /^查看/ });
  await expect(view).toHaveAccessibleName(
    new RegExp(`查看.*Transaction ID ${expenseId}`),
  );
  await expect(
    view.locator('[lang="en"]').filter({ hasText: "Transaction ID" }),
  ).toHaveAttribute("lang", "en");
  const trigger = row.getByRole("button", { name: /^更多操作/ });
  await expect(trigger).toHaveAccessibleName(
    new RegExp(`更多操作.*Transaction ID ${expenseId}`),
  );
  await trigger.focus();
  await page.keyboard.press("Enter");
  const menu = page.getByRole("menu");
  await expect(menu).toHaveAttribute("lang", "zh-CN");
  await expect(
    menu.locator('[lang="en"]').filter({ hasText: "Transaction ID" }).first(),
  ).toHaveAttribute("lang", "en");
  const editItem = menu.getByRole("menuitem", { name: /^编辑/ });
  await expect(editItem).toHaveAccessibleName(
    new RegExp(`编辑.*Transaction ID ${expenseId}`),
  );
  await expect(editItem).toBeFocused();
  await page.keyboard.press("Enter");
  const editDialog = page.getByRole("dialog", { name: "编辑支出" });
  await expect(editDialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(editDialog).not.toBeVisible();
  await expect(trigger).toBeFocused();

  await page.keyboard.press("Enter");
  await expect(page.getByRole("menuitem", { name: /^编辑/ })).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("menuitem", { name: /^删除/ })).toBeFocused();
  await page.keyboard.press("Enter");
  const confirmation = page.getByRole("alertdialog", {
    name: "删除 Transaction？",
  });
  await expect(
    confirmation.getByRole("button", { name: "取消" }),
  ).toBeFocused();
  await expectNoAxeViolations(page, confirmation);
  await page.keyboard.press("Escape");
  await expect(confirmation).not.toBeVisible();
  await expect(trigger).toBeFocused();

  const adjustmentRow = page.getByRole("row", {
    name: /^Balance Adjustment，2026-12-13，Transaction ID /,
  });
  await adjustmentRow.getByRole("button", { name: /^更多操作/ }).click();
  const adjustmentMenu = page.getByRole("menu");
  await expect(adjustmentMenu).toHaveAttribute("lang", "zh-CN");
  await expect(
    adjustmentMenu
      .locator('span[lang="en"]')
      .filter({ hasText: "Balance Adjustment" })
      .first(),
  ).toHaveAttribute("lang", "en");
  await expect(
    adjustmentMenu
      .locator('span[lang="en"]')
      .filter({ hasText: "Transaction ID" })
      .first(),
  ).toHaveAttribute("lang", "en");
  await page.keyboard.press("Escape");
  await page.screenshot({
    path: testInfo.outputPath("history-menu-focus.png"),
  });
  expectNoBrowserErrors(errors);
});

test("returns from a later history page with filters, loaded rows, scroll and exact focus", async ({
  page,
}, testInfo) => {
  const errors = collectBrowserErrors(page);
  const allRows = ordinaryTransactions();
  const pages = [
    TransactionHistoryPageResponse.parse({
      items: allRows.slice(0, 12),
      nextCursor: "1",
    }),
    TransactionHistoryPageResponse.parse({
      items: allRows.slice(12),
      nextCursor: null,
    }),
  ];
  const target = pages[1]!.items[5]!;
  const initialUrl = `/finance/transactions?ledger=${ledger.id}&from=2026-12-10&to=2026-12-13`;
  await installApi(page, { pages });
  await page.setViewportSize({ height: 900, width: 1280 });
  await page.goto(initialUrl);
  const transactions = page.getByRole("region", {
    exact: true,
    name: "Transactions",
  });
  await expect(
    transactions.getByRole("row", { name: /Transaction ID/ }),
  ).toHaveCount(12, { timeout: 20_000 });
  await transactions.getByRole("button", { name: "加载更多" }).click();
  await expect(
    transactions.getByRole("row", { name: /Transaction ID/ }),
  ).toHaveCount(24);
  const targetRow = transactions.getByRole("row", {
    name: new RegExp(`Transaction ID ${target.id}$`),
  });
  await targetRow.scrollIntoViewIfNeeded();
  const savedScroll = await page.evaluate(() => window.scrollY);
  expect(savedScroll).toBeGreaterThan(0);
  await targetRow.getByRole("link", { name: /^查看/ }).click();
  await expect(
    page.getByRole("heading", { name: "Transaction 明细" }),
  ).toBeVisible();
  expect(new URL(page.url()).pathname).toBe(
    `/finance/transactions/${target.id}`,
  );

  await page.goBack();
  await expect(page).toHaveURL(initialUrl);
  const returnedRow = page.getByRole("row", {
    name: new RegExp(`Transaction ID ${target.id}$`),
  });
  await expect(returnedRow).toBeVisible();
  await expect(returnedRow.getByRole("link", { name: /^查看/ })).toBeFocused();
  await expect(
    transactions.getByRole("row", { name: /Transaction ID/ }),
  ).toHaveCount(24);
  expect(
    Math.abs((await page.evaluate(() => window.scrollY)) - savedScroll),
  ).toBeLessThanOrEqual(2);
  expect(page.url()).not.toMatch(/cursor|scroll|page=/);
  await expectNoAxeViolations(page, transactions);
  await transactions.screenshot({
    path: testInfo.outputPath("returned-from-detail.png"),
  });

  await page.goForward();
  await expect(
    page.getByRole("heading", { name: "Transaction 明细" }),
  ).toBeVisible();
  await page.getByRole("link", { name: "返回 Transactions" }).click();
  await expect(page).toHaveURL(initialUrl);
  await expect(
    transactions.getByRole("row", { name: /Transaction ID/ }),
  ).toHaveCount(24);
  await expect(
    page
      .getByRole("row", { name: new RegExp(`Transaction ID ${target.id}$`) })
      .getByRole("link", { name: /^查看/ }),
  ).toBeFocused();

  await page
    .getByRole("row", { name: new RegExp(`Transaction ID ${target.id}$`) })
    .getByRole("link", { name: /^查看/ })
    .click();
  await expect(
    page.getByRole("heading", { name: "Transaction 明细" }),
  ).toBeVisible();
  await page.getByRole("link", { name: "返回 Transactions" }).click();
  await expect(page).toHaveURL(initialUrl);
  await expect(
    page
      .getByRole("row", { name: new RegExp(`Transaction ID ${target.id}$`) })
      .getByRole("link", { name: /^查看/ }),
  ).toBeFocused();
  expectNoBrowserErrors(errors);
});

test("reloads direct detail and switches Ledger without carrying Transaction identity", async ({
  page,
}) => {
  const errors = collectBrowserErrors(page);
  const teamLedger = LedgerResponse.parse({
    id: "55555555-5555-4555-8555-555555555555",
    name: "Team fund",
  });
  const transaction = ordinaryTransactions()[0]!;
  const detailUrl = `/finance/transactions/${transaction.id}?ledger=${ledger.id}&from=2026-12-01&to=2026-12-31&kind=expense&account_id=${cnyCash.id}`;
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === "/api/me") return route.fulfill({ json: user });
    if (url.pathname === "/api/finance/ledgers")
      return route.fulfill({ json: [ledger, teamLedger] });
    if (url.pathname === "/api/finance/currencies")
      return route.fulfill({ json: currencies });
    if (url.pathname.endsWith("/accounts"))
      return route.fulfill({ json: accounts });
    if (url.pathname.endsWith("/categories"))
      return route.fulfill({ json: categories });
    if (url.pathname.endsWith("/transactions"))
      return route.fulfill({ json: { items: [], nextCursor: null } });
    if (url.pathname.endsWith(`/transactions/${transaction.id}`))
      return route.fulfill({ json: transaction });
    throw new Error(
      `Unexpected API request: ${request.method()} ${url.pathname}`,
    );
  });

  await page.goto(detailUrl);
  const detail = page.getByRole("article", { name: "Transaction 明细" });
  await expect(detail).toBeVisible();
  await expect(detail).toContainText(transaction.id);
  const back = page.getByRole("link", { name: "返回 Transactions" });
  await expect(back).toHaveAttribute(
    "href",
    `/finance/transactions?ledger=${ledger.id}&from=2026-12-01&to=2026-12-31&kind=expense&account_id=${cnyCash.id}`,
  );

  await page.reload();
  await expect(detail).toBeVisible();
  await expect(detail).toContainText(transaction.id);
  await expect(back).toHaveAttribute(
    "href",
    `/finance/transactions?ledger=${ledger.id}&from=2026-12-01&to=2026-12-31&kind=expense&account_id=${cnyCash.id}`,
  );

  await page.getByRole("button", { name: ledger.name }).click();
  await page.getByRole("menuitem", { name: teamLedger.name }).click();
  await expect(page).toHaveURL(
    `/finance/transactions?ledger=${teamLedger.id}&from=2026-12-01&to=2026-12-31&kind=expense`,
  );
  await expect(detail).toHaveCount(0);
  await expect(
    page.getByRole("region", { exact: true, name: "Transactions" }),
  ).toBeVisible();
  expectNoBrowserErrors(errors);
});

async function expectNoAxeViolations(page: Page, surface: Locator) {
  await expect(surface).toBeVisible();
  await accessible(page);
}
