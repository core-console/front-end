import { AxeBuilder } from "@axe-core/playwright";
import {
  expect,
  test,
  type Locator,
  type Page,
  type TestInfo,
} from "@playwright/test";

import {
  AccountResponse,
  CategoryResponse,
  CurrencyResponse,
  FinanceOverviewResponse,
  FinanceTransactionResponse,
  LedgerResponse,
  MeResponse,
} from "../src/api/generated/schemas/index.ts";
import { partitionFailedResourceLoads } from "../src/test/browser-errors.ts";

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
  const errors: BrowserErrors = { consoleErrors: [], pageErrors: [] };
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

async function expectNoAccessibilityViolations(
  page: Page,
  surface: Locator,
  testInfo?: TestInfo,
) {
  await expect(surface).toBeVisible();
  await page.locator("body").evaluate(async (element) => {
    await Promise.all(
      element
        .getAnimations({ subtree: true })
        .map((animation) => animation.finished.catch(() => undefined)),
    );
  });
  const results = await new AxeBuilder({ page })
    .withTags([...accessibilityTags])
    .analyze();
  if (results.violations.length && testInfo) {
    await testInfo.attach("axe-violations", {
      body: JSON.stringify(results.violations, null, 2),
      contentType: "application/json",
    });
  }
  expect(results.violations).toEqual([]);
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

const operatingCash = AccountResponse.parse({
  currency: "CNY",
  currentBalance: { amount: "18420.35", currency: "CNY" },
  id: "22222222-2222-4222-8222-222222222221",
  name: "Operating cash",
  nature: "asset",
  openingBalance: { amount: "10000.00", currency: "CNY" },
  status: "active",
  trackingStartDate: "2026-01-01",
});

const travelCard = AccountResponse.parse({
  currency: "USD",
  currentBalance: { amount: "-842.10", currency: "USD" },
  id: "22222222-2222-4222-8222-222222222222",
  name: "Travel card",
  nature: "liability",
  openingBalance: { amount: "0.00", currency: "USD" },
  status: "archived",
  trackingStartDate: "2025-11-15",
});

const reserveCash = AccountResponse.parse({
  currency: "CNY",
  currentBalance: { amount: "3200.00", currency: "CNY" },
  id: "22222222-2222-4222-8222-222222222223",
  name: "Reserve cash",
  nature: "asset",
  openingBalance: { amount: "0.00", currency: "CNY" },
  status: "active",
  trackingStartDate: "2026-01-01",
});

const accounts = [operatingCash, travelCard, reserveCash];

const food = CategoryResponse.parse({
  id: "33333333-3333-4333-8333-333333333331",
  name: "Food",
  status: "active",
});

const reference = (account: (typeof accounts)[number]) => ({
  id: account.id,
  name: account.name,
  status: account.status,
});

const income = FinanceTransactionResponse.parse({
  account: reference(operatingCash),
  categoryAllocations: [
    { amount: { amount: "8500.00", currency: "CNY" }, category: null },
  ],
  economicAmount: { amount: "8500.00", currency: "CNY" },
  id: "aaaaaaa1-aaaa-4aaa-8aaa-aaaaaaaaaaa1",
  kind: "income",
  ledgerId: ledger.id,
  note: "August salary",
  transactionDate: "2026-08-16",
});

const expense = FinanceTransactionResponse.parse({
  account: reference(travelCard),
  categoryAllocations: [
    {
      amount: { amount: "12.99", currency: "USD" },
      category: { id: food.id, name: food.name, status: food.status },
    },
  ],
  economicAmount: { amount: "12.99", currency: "USD" },
  id: "aaaaaaa2-aaaa-4aaa-8aaa-aaaaaaaaaaa2",
  kind: "expense",
  ledgerId: ledger.id,
  note: "Design software",
  transactionDate: "2026-08-15",
});

const transfer = FinanceTransactionResponse.parse({
  destinationAccount: reference(operatingCash),
  destinationAmount: { amount: "5000.00", currency: "CNY" },
  id: "aaaaaaa3-aaaa-4aaa-8aaa-aaaaaaaaaaa3",
  kind: "internalTransfer",
  ledgerId: ledger.id,
  note: "Move to operating cash",
  sourceAccount: reference(reserveCash),
  sourceAmount: { amount: "5000.00", currency: "CNY" },
  transactionDate: "2026-08-14",
});

const adjustment = FinanceTransactionResponse.parse({
  account: reference(operatingCash),
  correctionDelta: { amount: "-27.00", currency: "CNY" },
  id: "aaaaaaa4-aaaa-4aaa-8aaa-aaaaaaaaaaa4",
  kind: "balanceAdjustment",
  ledgerId: ledger.id,
  note: "Counted cash",
  transactionDate: "2026-08-13",
});

const transactions = [income, expense, transfer, adjustment];

function overview(includeDay: boolean) {
  return FinanceOverviewResponse.parse({
    accounts,
    days: includeDay
      ? [
          {
            activityByCurrency: [
              {
                currency: "CNY",
                expense: { amount: "0.00", currency: "CNY" },
                income: { amount: "8500.00", currency: "CNY" },
                net: { amount: "8500.00", currency: "CNY" },
                transactionCount: 1,
              },
            ],
            date: "2026-08-16",
            transactionCount: 1,
            transactionCountByKind: {
              balanceAdjustment: 0,
              expense: 0,
              income: 1,
              internalTransfer: 0,
            },
          },
        ]
      : [],
    financialPositionByCurrency: [
      {
        assetTotal: { amount: "21620.35", currency: "CNY" },
        currency: "CNY",
        liabilityTotal: { amount: "0.00", currency: "CNY" },
        netPosition: { amount: "21620.35", currency: "CNY" },
      },
      {
        assetTotal: { amount: "0.00", currency: "USD" },
        currency: "USD",
        liabilityTotal: { amount: "842.10", currency: "USD" },
        netPosition: { amount: "-842.10", currency: "USD" },
      },
    ],
    ledger,
    month: "2026-08",
    monthSummaryByCurrency: [
      {
        currency: "CNY",
        expense: { amount: "0.00", currency: "CNY" },
        income: { amount: "8500.00", currency: "CNY" },
        net: { amount: "8500.00", currency: "CNY" },
      },
    ],
  });
}

test("localizes the deletion confirmation for every kind and cancels with Escape from detail", async ({
  page,
}, testInfo) => {
  const errors = collectBrowserErrors(page);
  let deletes = 0;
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
      return route.fulfill({ json: [food] });
    const detail =
      /\/api\/finance\/ledgers\/[^/]+\/transactions\/([^/]+)$/.exec(
        url.pathname,
      );
    if (detail && request.method() === "GET") {
      const transaction = transactions.find((item) => item.id === detail[1]);
      return transaction
        ? route.fulfill({ json: transaction })
        : route.fulfill({ status: 404, json: { detail: "Not found" } });
    }
    if (detail && request.method() === "DELETE") {
      deletes += 1;
      return route.fulfill({ status: 204 });
    }
    if (url.pathname.endsWith("/transactions"))
      return route.fulfill({ json: { items: transactions, nextCursor: null } });
    throw new Error(`Unexpected request: ${request.method()} ${url.pathname}`);
  });

  const expectations = [
    {
      accountIds: [operatingCash.id],
      amount: "+8,500.00 CNY",
      kind: "收入",
      kindLang: "zh-CN",
      role: "计入",
      text: "Operating cash",
      transaction: income,
    },
    {
      accountIds: [travelCard.id],
      amount: "−12.99 USD",
      kind: "支出",
      kindLang: "zh-CN",
      role: "自",
      text: "Travel card（已归档）",
      transaction: expense,
    },
    {
      accountIds: [reserveCash.id, operatingCash.id],
      amounts: ["5,000.00 CNY", "5,000.00 CNY"],
      kind: "Internal Transfer",
      kindLang: "en",
      roles: ["转出 Account", "转入 Account"],
      transaction: transfer,
    },
    {
      accountIds: [operatingCash.id],
      amount: "-27.00 CNY",
      kind: "Balance Adjustment",
      kindLang: "en",
      transaction: adjustment,
    },
  ] as const;

  for (const expected of expectations) {
    await page.goto(
      `/finance/transactions/${expected.transaction.id}?ledger=${ledger.id}`,
    );
    const article = page.getByRole("article", { name: "Transaction 明细" });
    await expect(article).toBeVisible();
    const deleteButton = page.getByRole("button", {
      name: `删除：${expected.kind}，Transaction ID ${expected.transaction.id}`,
    });
    await deleteButton.click();
    const confirmation = page.getByRole("alertdialog", {
      name: "删除 Transaction？",
    });
    await expect(confirmation).toHaveAttribute("lang", "zh-CN");
    await expect(
      confirmation.locator('[data-slot="alert-dialog-title"] [lang="en"]'),
    ).toHaveText("Transaction");
    await expect(confirmation).toContainText("2026-08-");
    await expect(
      confirmation
        .locator('[lang="en"]')
        .filter({ hasText: "Account" })
        .first(),
    ).toHaveAttribute("lang", "en");
    await expect(
      confirmation.locator('[lang="en"]').filter({ hasText: expected.kind }),
    ).toHaveCount(expected.kindLang === "en" ? 1 : 0);
    await expect(
      confirmation.getByText(expected.kind, { exact: true }),
    ).toHaveAttribute("lang", expected.kindLang);
    if ("amount" in expected)
      await expect(confirmation).toContainText(expected.amount);
    if ("amounts" in expected)
      for (const amount of expected.amounts)
        await expect(confirmation).toContainText(amount);
    if ("role" in expected && expected.role)
      await expect(confirmation).toContainText(expected.role);
    if ("roles" in expected && expected.roles)
      for (const role of expected.roles)
        await expect(confirmation).toContainText(role);
    if ("text" in expected)
      await expect(confirmation).toContainText(expected.text);
    for (const accountId of expected.accountIds)
      await expect(confirmation).toContainText(`Account ID ${accountId}`);
    await expect(confirmation).toContainText(
      `Transaction ID ${expected.transaction.id}`,
    );
    await expect(confirmation).toContainText(
      "删除会立即改变相关 Account 余额与统计，且无法撤销或恢复。",
    );
    const cancel = confirmation.getByRole("button", { name: "取消" });
    await expect(cancel).toBeFocused();
    await expect(
      confirmation.getByRole("button", {
        name: "删除 Transaction",
        exact: true,
      }),
    ).toBeEnabled();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expectNoAccessibilityViolations(page, confirmation, testInfo);
    await page.keyboard.press("Escape");
    await expect(confirmation).not.toBeVisible();
    await expect(deleteButton).toBeFocused();
  }
  expect(deletes).toBe(0);
  expectNoBrowserErrors(errors);
});

test("holds a pending detail deletion once, reports protected rejection, then reconciles success", async ({
  page,
}, testInfo) => {
  const errors = collectBrowserErrors(page);
  let deletes = 0;
  let posts = 0;
  let protectedUrl = "";
  let mode: "protected" | "pending" = "protected";
  let deleted = false;
  let releaseDelete!: () => void;
  let deleteStarted!: () => void;
  const pendingResponse = new Promise<void>((resolve) => {
    releaseDelete = resolve;
  });
  const started = new Promise<void>((resolve) => {
    deleteStarted = resolve;
  });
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
      return route.fulfill({ json: [food] });
    if (url.pathname.endsWith("/overview"))
      return route.fulfill({ json: overview(!deleted) });
    const detail =
      /\/api\/finance\/ledgers\/[^/]+\/transactions\/([^/]+)$/.exec(
        url.pathname,
      );
    if (detail && request.method() === "GET") {
      return route.fulfill({
        status: deleted ? 404 : 200,
        json: deleted
          ? { detail: "Not found" }
          : (transactions.find((item) => item.id === detail[1]) ?? expense),
      });
    }
    if (detail && request.method() === "DELETE") {
      deletes += 1;
      if (mode === "protected") {
        protectedUrl = request.url();
        return route.fulfill({
          status: 409,
          json: {
            code: "finance_linked_record_protected",
            detail:
              "This record belongs to a confirmed Advance or Settlement and requires a coordinated Correction.",
            status: 409,
            title: "Conflict",
            type: "about:blank",
          },
        });
      }
      deleteStarted();
      await pendingResponse;
      deleted = true;
      return route.fulfill({ status: 204 });
    }
    if (url.pathname.endsWith("/transactions") && request.method() === "POST") {
      posts += 1;
      return route.fulfill({ status: 500, json: {} });
    }
    if (url.pathname.endsWith("/transactions"))
      return route.fulfill({
        json: { items: deleted ? [] : [expense], nextCursor: null },
      });
    throw new Error(`Unexpected request: ${request.method()} ${url.pathname}`);
  });

  await page.goto(`/finance/transactions/${expense.id}?ledger=${ledger.id}`);
  const article = page.getByRole("article", { name: "Transaction 明细" });
  await expect(article).toContainText("Design software");
  const deleteButton = page.getByRole("button", {
    name: `删除：支出，Transaction ID ${expense.id}`,
  });
  await deleteButton.click();
  let confirmation = page.getByRole("alertdialog", {
    name: "删除 Transaction？",
  });
  await expect(
    confirmation.getByRole("button", { name: "取消" }),
  ).toBeFocused();
  await confirmation
    .getByRole("button", { name: "删除 Transaction", exact: true })
    .click();
  const alert = confirmation.getByRole("alert");
  await expect(alert).toHaveText(
    "此 Transaction 受已确认的关联记录保护，无法删除。取消即可保持原记录不变。",
  );
  await expect(alert.locator('[lang="en"]')).toHaveText("Transaction");
  await expect(page.getByText("Design software")).toBeVisible();
  expect(deletes).toBe(1);
  await expectNoAccessibilityViolations(page, confirmation, testInfo);
  await confirmation.getByRole("button", { name: "取消" }).click();
  await expect(confirmation).not.toBeVisible();
  await expect(deleteButton).toBeFocused();
  await expect(article).toContainText("Design software");
  await expect(
    page.getByRole("heading", { name: "Transaction 不可用" }),
  ).toHaveCount(0);

  mode = "pending";
  await deleteButton.click();
  confirmation = page.getByRole("alertdialog", {
    name: "删除 Transaction？",
  });
  await confirmation
    .getByRole("button", { name: "删除 Transaction", exact: true })
    .click();
  await started;
  expect(deletes).toBe(2);
  const pendingConfirm = confirmation.getByRole("button", {
    name: "正在删除…",
  });
  const cancel = confirmation.getByRole("button", { name: "取消" });
  await expect(confirmation).toHaveAttribute("aria-busy", "true");
  await expect(pendingConfirm).toBeDisabled();
  await expect(cancel).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(confirmation).toBeVisible();
  expect(deletes).toBe(2);
  releaseDelete();
  await expect(confirmation).not.toBeVisible();
  await expect(page).toHaveURL(`/finance/transactions?ledger=${ledger.id}`);
  await expect(page.getByRole("status", { name: "删除结果" })).toHaveText(
    "已删除 Transaction。",
  );
  const heading = page.getByRole("heading", {
    level: 1,
    name: "Transactions",
  });
  await expect(heading).toBeFocused();
  await expect(heading).toHaveAccessibleDescription("已删除 Transaction。");
  await expect(
    page.getByRole("region", { name: "Transactions", exact: true }),
  ).toContainText("尚无 Transaction");
  expect(posts).toBe(0);
  expect(errors.pageErrors).toEqual([]);
  const failed = partitionFailedResourceLoads(errors.consoleErrors, {
    status: 409,
    statusText: "Conflict",
    urls: [protectedUrl],
  });
  expect(failed.matched.length).toBeGreaterThan(0);
  expect(failed.unexpected).toEqual([]);
});

test("cancels, confirms and refreshes selected-day Overview deletion without stale history", async ({
  page,
}, testInfo) => {
  const errors = collectBrowserErrors(page);
  let deleted = false;
  let deletes = 0;
  let overviewReads = 0;
  const historyRequests: URL[] = [];
  let posts = 0;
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
      return route.fulfill({ json: [food] });
    if (url.pathname.endsWith("/overview")) {
      overviewReads += 1;
      return route.fulfill({ json: overview(!deleted) });
    }
    if (url.pathname.endsWith("/transactions") && request.method() === "POST") {
      posts += 1;
      return route.fulfill({ status: 500, json: {} });
    }
    if (url.pathname.endsWith("/transactions")) {
      historyRequests.push(url);
      return route.fulfill({
        json: { items: deleted ? [] : [income], nextCursor: null },
      });
    }
    if (
      url.pathname.endsWith(`/transactions/${income.id}`) &&
      request.method() === "DELETE"
    ) {
      deletes += 1;
      deleted = true;
      return route.fulfill({ status: 204 });
    }
    throw new Error(`Unexpected request: ${request.method()} ${url.pathname}`);
  });

  const overviewUrl = `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-16`;
  await page.goto(overviewUrl);
  const selectedDay = page.getByRole("region", { name: "当日明细" });
  const remove = selectedDay.getByRole("button", {
    name: `删除：收入，Transaction ID ${income.id}`,
  });
  await expect(remove).toBeEnabled();
  await remove.focus();
  await page.keyboard.press("Enter");
  let confirmation = page.getByRole("alertdialog", {
    name: "删除 Transaction？",
  });
  await expect(
    confirmation.getByRole("button", { name: "取消" }),
  ).toBeFocused();
  await expect(confirmation).toContainText("+8,500.00 CNY");
  await expect(confirmation).toContainText("Operating cash");
  await expect(confirmation).toContainText(`Account ID ${operatingCash.id}`);
  await expect(confirmation).toContainText(`Transaction ID ${income.id}`);
  await expect(confirmation).toContainText(
    "删除会立即改变相关 Account 余额与统计，且无法撤销或恢复。",
  );
  await expectNoAccessibilityViolations(page, confirmation, testInfo);
  await page.keyboard.press("Escape");
  await expect(confirmation).not.toBeVisible();
  await expect(remove).toBeFocused();
  expect(deletes).toBe(0);

  await page.keyboard.press("Enter");
  confirmation = page.getByRole("alertdialog", {
    name: "删除 Transaction？",
  });
  await confirmation
    .getByRole("button", { name: "删除 Transaction", exact: true })
    .click();
  await expect(confirmation).not.toBeVisible();
  expect(deletes).toBe(1);
  await expect.poll(() => overviewReads).toBeGreaterThanOrEqual(2);
  await expect(
    page.getByRole("status").filter({ hasText: "已删除 Transaction。" }),
  ).toBeVisible();
  await expect(selectedDay).toContainText("此日期没有 Transaction");
  await expect(remove).toHaveCount(0);
  await expect(
    page.getByRole("heading", { level: 1, name: "Overview" }),
  ).toBeFocused();
  await expect(page).toHaveURL(overviewUrl);
  await expectNoAccessibilityViolations(page, selectedDay, testInfo);

  const historyRequestsBeforeNavigation = historyRequests.length;
  await page
    .getByRole("navigation", { name: "Finance navigation" })
    .getByRole("link", { name: "Transactions", exact: true })
    .click();
  const transactionsRegion = page.getByRole("region", {
    name: "Transactions",
    exact: true,
  });
  await expect(transactionsRegion).toContainText("尚无 Transaction");
  await expect
    .poll(() => historyRequests.length)
    .toBeGreaterThan(historyRequestsBeforeNavigation);
  const historyRequest = historyRequests.at(-1)!;
  expect(historyRequest.pathname).toBe(
    `/api/finance/ledgers/${ledger.id}/transactions`,
  );
  expect(historyRequest.searchParams.get("fromDate")).toBeNull();
  expect(historyRequest.searchParams.get("toDate")).toBeNull();
  await expect(
    transactionsRegion.getByRole("row", { name: /收入，2026-08-16/ }),
  ).toHaveCount(0);
  expect(posts).toBe(0);
  expectNoBrowserErrors(errors);
});

test("deletes from the history row overflow menu, restores the stable heading focus and refreshes Overview", async ({
  page,
}, testInfo) => {
  const errors = collectBrowserErrors(page);
  let deleted = false;
  let deletes = 0;
  let overviewReads = 0;
  let deletedHistoryReads = 0;
  let posts = 0;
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
      return route.fulfill({ json: [food] });
    if (url.pathname.endsWith("/overview")) {
      overviewReads += 1;
      return route.fulfill({ json: overview(!deleted) });
    }
    if (url.pathname.endsWith("/transactions") && request.method() === "POST") {
      posts += 1;
      return route.fulfill({ status: 500, json: {} });
    }
    if (url.pathname.endsWith("/transactions")) {
      if (deleted) deletedHistoryReads += 1;
      const fromDate = url.searchParams.get("fromDate");
      const toDate = url.searchParams.get("toDate");
      const items = (deleted ? [expense] : [income, expense]).filter(
        (item) =>
          (!fromDate || item.transactionDate >= fromDate) &&
          (!toDate || item.transactionDate <= toDate),
      );
      return route.fulfill({ json: { items, nextCursor: null } });
    }
    if (
      url.pathname.endsWith(`/transactions/${income.id}`) &&
      request.method() === "DELETE"
    ) {
      deletes += 1;
      deleted = true;
      return route.fulfill({ status: 204 });
    }
    throw new Error(`Unexpected request: ${request.method()} ${url.pathname}`);
  });

  const overviewUrl = `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-16`;
  await page.goto(overviewUrl);
  const selectedDay = page.getByRole("region", { name: "当日明细" });
  await expect(selectedDay).toContainText("8,500.00 CNY 计入 Operating cash");
  await page
    .getByRole("navigation", { name: "Finance navigation" })
    .getByRole("link", { name: "Transactions", exact: true })
    .click();
  const transactionsRegion = page.getByRole("region", {
    name: "Transactions",
    exact: true,
  });
  const incomeRow = transactionsRegion.getByRole("row", {
    name: `收入，2026-08-16，Transaction ID ${income.id}`,
  });
  const expenseRow = transactionsRegion.getByRole("row", {
    name: `支出，2026-08-15，Transaction ID ${expense.id}`,
  });
  await expect(incomeRow).toBeVisible();
  await expect(expenseRow).toBeVisible();
  const trigger = incomeRow.getByRole("button", { name: /^更多操作/ });
  await trigger.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menu")).toBeVisible();
  await page.keyboard.press("ArrowDown");
  const remove = page.getByRole("menuitem", {
    name: new RegExp(`^删除.*Transaction ID ${income.id}$`),
  });
  await expect(remove).toBeFocused();
  await page.keyboard.press("Enter");
  const confirmation = page.getByRole("alertdialog", {
    name: "删除 Transaction？",
  });
  await expect(confirmation).toHaveAttribute("lang", "zh-CN");
  await expect(confirmation).toContainText("2026-08-16");
  await expect(confirmation).toContainText("收入");
  await expect(confirmation).toContainText("+8,500.00 CNY");
  await expect(confirmation).toContainText("计入");
  await expect(confirmation).toContainText("Operating cash");
  await expect(confirmation).toContainText(`Account ID ${operatingCash.id}`);
  await expect(confirmation).toContainText(`Transaction ID ${income.id}`);
  await expect(confirmation).toContainText(
    "删除会立即改变相关 Account 余额与统计，且无法撤销或恢复。",
  );
  await expect(
    confirmation.getByRole("button", { name: "取消" }),
  ).toBeFocused();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expectNoAccessibilityViolations(page, confirmation, testInfo);
  await confirmation
    .getByRole("button", { name: "删除 Transaction", exact: true })
    .click();
  await expect(confirmation).not.toBeVisible();
  expect(deletes).toBe(1);
  await expect(
    page.getByRole("status").filter({ hasText: "已删除收入。" }),
  ).toBeVisible();
  await expect(incomeRow).toHaveCount(0);
  await expect(expenseRow).toBeVisible();
  await expect.poll(() => deletedHistoryReads).toBeGreaterThanOrEqual(1);
  await expect(incomeRow).toHaveCount(0);
  await expect(
    transactionsRegion.getByRole("row", { name: /收入，2026-08-16/ }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("heading", { level: 1, name: "Transactions" }),
  ).toBeFocused();
  await page.goBack();
  await expect(page).toHaveURL(overviewUrl);
  await expect.poll(() => overviewReads).toBeGreaterThanOrEqual(2);
  await expect(selectedDay).toContainText("此日期没有 Transaction");
  await expect(
    selectedDay.getByRole("button", { name: new RegExp(income.id) }),
  ).toHaveCount(0);
  expect(posts).toBe(0);
  expectNoBrowserErrors(errors);
});

test("keeps the localized delete confirmation contained at every desktop width and sidebar state", async ({
  page,
}, testInfo) => {
  const errors = collectBrowserErrors(page);
  const longAccountName = "A".repeat(100);
  const stressAccountId = "22222222-2222-4222-8222-222222222229";
  const stressTransaction = FinanceTransactionResponse.parse({
    account: {
      id: stressAccountId,
      name: longAccountName,
      status: "archived",
    },
    categoryAllocations: [
      {
        amount: {
          amount: "123456789012345678901234567890.12",
          currency: "USD",
        },
        category: null,
      },
    ],
    economicAmount: {
      amount: "123456789012345678901234567890.12",
      currency: "USD",
    },
    id: "aaaaaaa9-aaaa-4aaa-8aaa-aaaaaaaaaaa9",
    kind: "expense",
    ledgerId: ledger.id,
    note: "N".repeat(500),
    transactionDate: "2026-08-16",
  });
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === "/api/me") return route.fulfill({ json: user });
    if (url.pathname === "/api/finance/ledgers")
      return route.fulfill({ json: [ledger] });
    if (url.pathname.endsWith(`/transactions/${stressTransaction.id}`))
      return route.fulfill({ json: stressTransaction });
    throw new Error(`Unexpected request: ${request.method()} ${url.pathname}`);
  });
  await page.goto(
    `/finance/transactions/${stressTransaction.id}?ledger=${ledger.id}`,
  );
  const deleteButton = page.getByRole("button", {
    name: `删除：支出，Transaction ID ${stressTransaction.id}`,
  });
  await expect(deleteButton).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  let collapsed = false;
  for (const width of [1024, 1280, 1440, 1920]) {
    await page.setViewportSize({ height: 900, width });
    for (const nextCollapsed of [false, true]) {
      if (nextCollapsed !== collapsed) {
        await page
          .getByRole("button", {
            name: nextCollapsed ? "收起侧边栏" : "展开侧边栏",
          })
          .click();
        await expect(page.getByRole("complementary")).toHaveCSS(
          "width",
          nextCollapsed ? "56px" : "240px",
        );
        collapsed = nextCollapsed;
      }
      await deleteButton.click();
      const confirmation = page.getByRole("alertdialog", {
        name: "删除 Transaction？",
      });
      await expect(confirmation).toBeVisible();
      await expect(confirmation).toContainText(longAccountName);
      await expect(confirmation).toContainText(
        "123,456,789,012,345,678,901,234,567,890.12 USD",
      );
      await expect(confirmation).toContainText(`Account ID ${stressAccountId}`);
      await expect(confirmation).toContainText(
        `Transaction ID ${stressTransaction.id}`,
      );
      await expect(confirmation).toContainText(
        "删除会立即改变相关 Account 余额与统计，且无法撤销或恢复。",
      );
      expect(
        await confirmation.evaluate((element) => {
          const bounds = element.getBoundingClientRect();
          return (
            bounds.left >= 0 &&
            bounds.right <= element.ownerDocument.defaultView!.innerWidth &&
            bounds.top >= 0 &&
            bounds.bottom <= element.ownerDocument.defaultView!.innerHeight &&
            element.scrollWidth <= element.clientWidth
          );
        }),
      ).toBe(true);
      expect(
        await confirmation
          .locator('[data-slot="alert-dialog-description"]')
          .evaluate((element) => element.scrollWidth <= element.clientWidth),
      ).toBe(true);
      expect(
        await page.evaluate(
          () =>
            document.documentElement.scrollWidth <=
            document.documentElement.clientWidth,
        ),
      ).toBe(true);
      await expectNoAccessibilityViolations(page, confirmation, testInfo);
      await page.screenshot({
        path: testInfo.outputPath(
          `delete-confirmation-${width}-${collapsed ? "56" : "240"}.png`,
        ),
      });
      await page.keyboard.press("Escape");
      await expect(confirmation).not.toBeVisible();
      await expect(deleteButton).toBeFocused();
    }
  }
  expectNoBrowserErrors(errors);
});
