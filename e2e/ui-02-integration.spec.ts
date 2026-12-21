import { AxeBuilder } from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";

import { renderedTextLines } from "./support/rendered-text.ts";

import {
  AccountResponse,
  CategoryResponse,
  CurrencyResponse,
  FinanceOverviewResponse,
  FinanceTransactionResponse,
  LedgerResponse,
  MeResponse,
  TransactionHistoryPageResponse,
} from "../src/api/generated/schemas/index.ts";
import {
  partitionFailedResourceLoads,
  type CollectedConsoleError,
  type FailedResourceLoad,
} from "../src/test/browser-errors.ts";
import {
  createdTransactionReceipt,
  submissionTestUser,
} from "../src/test/submission-fixtures.ts";

const accessibilityTags = [
  "wcag2a",
  "wcag2aa",
  "wcag21a",
  "wcag21aa",
  "wcag22aa",
] as const;

type BrowserErrors = {
  consoleErrors: CollectedConsoleError[];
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

function expectOnlyDeliberateFailures(
  errors: BrowserErrors,
  failures: readonly FailedResourceLoad[],
) {
  expect(errors.pageErrors).toEqual([]);
  let remaining = errors.consoleErrors;
  const uniqueFailures = [
    ...new Map(
      failures.map((failure) => [
        `${failure.status}|${failure.statusText}|${failure.urls[0]}`,
        failure,
      ]),
    ).values(),
  ];
  for (const failure of uniqueFailures) {
    const { matched, unexpected } = partitionFailedResourceLoads(
      remaining,
      failure,
    );
    expect(matched.length).toBeGreaterThan(0);
    remaining = unexpected;
  }
  expect(remaining).toEqual([]);
}

async function expectNoAxe(page: Page) {
  await page.locator("body").evaluate(async (element) => {
    await Promise.all(
      element
        .getAnimations({ subtree: true })
        .map((animation) => animation.finished.catch(() => undefined)),
    );
  });
  const result = await new AxeBuilder({ page })
    .withTags([...accessibilityTags])
    .analyze();
  expect(result.violations).toEqual([]);
}

const user = MeResponse.parse(submissionTestUser);
const ledger = LedgerResponse.parse({
  id: "11111111-1111-4111-8111-111111111111",
  name: "个人收支",
});
const otherLedger = LedgerResponse.parse({
  id: "55555555-5555-4555-8555-555555555555",
  name: "团队账本",
});
const currencies = CurrencyResponse.array().parse([
  { code: "CNY", minorUnit: 2 },
  { code: "JPY", minorUnit: 0 },
  { code: "USD", minorUnit: 2 },
]);

const cnyCash = AccountResponse.parse({
  currency: "CNY",
  currentBalance: { amount: "18420.35", currency: "CNY" },
  id: "22222222-2222-4222-8222-222222222221",
  name: "工资卡",
  nature: "asset",
  openingBalance: { amount: "10000.00", currency: "CNY" },
  status: "active",
  trackingStartDate: "2026-01-01",
});
const cnySavings = AccountResponse.parse({
  currency: "CNY",
  currentBalance: { amount: "5000.00", currency: "CNY" },
  id: "22222222-2222-4222-8222-222222222222",
  name: "储蓄卡",
  nature: "asset",
  openingBalance: { amount: "0.00", currency: "CNY" },
  status: "active",
  trackingStartDate: "2026-01-01",
});
const archivedUsd = AccountResponse.parse({
  currency: "USD",
  currentBalance: { amount: "-842.10", currency: "USD" },
  id: "22222222-2222-4222-8222-222222222223",
  name: "旅行卡",
  nature: "liability",
  openingBalance: { amount: "0.00", currency: "USD" },
  status: "archived",
  trackingStartDate: "2025-11-15",
});
const jpyCash = AccountResponse.parse({
  currency: "JPY",
  currentBalance: { amount: "12000", currency: "JPY" },
  id: "22222222-2222-4222-8222-222222222224",
  name: "日元现金",
  nature: "asset",
  openingBalance: { amount: "0", currency: "JPY" },
  status: "active",
  trackingStartDate: "2026-01-01",
});
const duplicateCash = AccountResponse.parse({
  currency: "CNY",
  currentBalance: { amount: "120.00", currency: "CNY" },
  id: "22222222-2222-4222-8222-222222222225",
  name: "工资卡",
  nature: "asset",
  openingBalance: { amount: "0.00", currency: "CNY" },
  status: "active",
  trackingStartDate: "2026-01-01",
});
const matrixAccounts = [cnyCash, cnySavings, archivedUsd, jpyCash];
const matrixCategories = CategoryResponse.array().parse([
  {
    id: "33333333-3333-4333-8333-333333333331",
    name: "餐饮",
    status: "active",
  },
  {
    id: "33333333-3333-4333-8333-333333333332",
    name: "订阅",
    status: "archived",
  },
]);

const food = CategoryResponse.parse(matrixCategories[0]!);
const subscriptions = CategoryResponse.parse(matrixCategories[1]!);

function ref(account: (typeof AccountResponse)["_output"]) {
  return { id: account.id, name: account.name, status: account.status };
}

function money(amount: string, currency: "CNY" | "JPY" | "USD") {
  return { amount, currency };
}

function matrixTransactions(mode: "ordinary" | "stress") {
  if (mode === "stress") {
    const longAccount = AccountResponse.parse({
      ...cnyCash,
      id: "22222222-2222-4222-8222-222222222298",
      name: "家庭共同支出及年度旅行专项备用金·浦东分行·长期未使用但仍需追溯的历史账户",
    });
    const longCategory = CategoryResponse.parse({
      id: "33333333-3333-4333-8333-333333333398",
      name: "旅行及跨城市交通·家庭年度长途出行专项费用·含历史票据核对",
      status: "active",
    });
    const namedUnclassified = CategoryResponse.parse({
      id: "33333333-3333-4333-8333-333333333399",
      name: "未分类",
      status: "active",
    });
    const collisionAccount = AccountResponse.parse({
      ...archivedUsd,
      id: "22222222-2222-4222-8222-222222222297",
      name: "旅行卡（已归档）",
      status: "active",
    });
    const rows = [
      FinanceTransactionResponse.parse({
        account: ref(longAccount),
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
        account: ref(duplicateCash),
        categoryAllocations: [
          { amount: money("39.00", "CNY"), category: namedUnclassified },
        ],
        economicAmount: money("39.00", "CNY"),
        id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaa902",
        kind: "expense",
        ledgerId: ledger.id,
        note: "名称恰好为未分类",
        transactionDate: "2026-12-14",
      }),
      FinanceTransactionResponse.parse({
        account: ref(cnyCash),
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
        destinationAccount: ref(cnySavings),
        destinationAmount: money("9007199254740993.25", "CNY"),
        id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaa904",
        kind: "internalTransfer",
        ledgerId: ledger.id,
        note: "长金额转账",
        sourceAccount: ref(longAccount),
        sourceAmount: money("9007199254740993.25", "CNY"),
        transactionDate: "2026-12-14",
      }),
      FinanceTransactionResponse.parse({
        account: ref(collisionAccount),
        categoryAllocations: [
          { amount: money("7.50", "USD"), category: subscriptions },
        ],
        economicAmount: money("7.50", "USD"),
        id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaa905",
        kind: "expense",
        ledgerId: ledger.id,
        note: "归档状态名称碰撞",
        transactionDate: "2026-12-13",
      }),
      FinanceTransactionResponse.parse({
        account: ref(archivedUsd),
        categoryAllocations: [{ amount: money("0", "JPY"), category: null }],
        economicAmount: money("0", "USD"),
        id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaa906",
        kind: "income",
        ledgerId: ledger.id,
        note: "长名称与多币种",
        transactionDate: "2026-12-13",
      }),
    ];
    return {
      accounts: [
        longAccount,
        duplicateCash,
        collisionAccount,
        ...matrixAccounts,
      ],
      categories: [longCategory, namedUnclassified, ...matrixCategories],
      rows,
    };
  }

  const rows: FinanceTransactionResponse[] = [];
  const dates = ["2026-12-13", "2026-12-12", "2026-12-11", "2026-12-10"];
  let sequence = 1;
  const id = (suffix: string) => `aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaa${suffix}`;
  for (const transactionDate of dates) {
    rows.push(
      FinanceTransactionResponse.parse({
        account: ref(cnyCash),
        categoryAllocations: [
          { amount: money("36.80", "CNY"), category: food },
        ],
        economicAmount: money("36.80", "CNY"),
        id: id(String(sequence++).padStart(3, "0")),
        kind: "expense",
        ledgerId: ledger.id,
        note: "园区午餐",
        transactionDate,
      }),
      FinanceTransactionResponse.parse({
        account: ref(cnyCash),
        categoryAllocations: [
          { amount: money("18620.00", "CNY"), category: null },
        ],
        economicAmount: money("18620.00", "CNY"),
        id: id(String(sequence++).padStart(3, "0")),
        kind: "income",
        ledgerId: ledger.id,
        note: "12月工资",
        transactionDate,
      }),
      FinanceTransactionResponse.parse({
        destinationAccount: ref(cnySavings),
        destinationAmount: money("5000.00", "CNY"),
        id: id(String(sequence++).padStart(3, "0")),
        kind: "internalTransfer",
        ledgerId: ledger.id,
        note: "转入定期备用金",
        sourceAccount: ref(cnyCash),
        sourceAmount: money("5000.00", "CNY"),
        transactionDate,
      }),
      FinanceTransactionResponse.parse({
        account: ref(archivedUsd),
        categoryAllocations: [
          { amount: money("14.99", "USD"), category: subscriptions },
        ],
        economicAmount: money("14.99", "USD"),
        id: id(String(sequence++).padStart(3, "0")),
        kind: "expense",
        ledgerId: ledger.id,
        note: "设计软件月费",
        transactionDate,
      }),
      FinanceTransactionResponse.parse({
        account: ref(cnyCash),
        correctionDelta: money("-12.00", "CNY"),
        id: id(String(sequence++).padStart(3, "0")),
        kind: "balanceAdjustment",
        ledgerId: ledger.id,
        note: "盘点现金差额",
        transactionDate,
      }),
      FinanceTransactionResponse.parse({
        account: ref(jpyCash),
        categoryAllocations: [{ amount: money("820", "JPY"), category: food }],
        economicAmount: money("820", "JPY"),
        id: id(String(sequence++).padStart(3, "0")),
        kind: "expense",
        ledgerId: ledger.id,
        note: "新宿至羽田机场",
        transactionDate,
      }),
    );
  }
  return {
    accounts: matrixAccounts,
    categories: matrixCategories,
    rows,
  };
}

test("captures the ordinary 900px acceptance matrix across widths and both sidebars", async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000);
  const errors = collectBrowserErrors(page);
  await mkdir(".agent/t08/screenshots", { recursive: true });
  const fixture = matrixTransactions("ordinary");
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === "/api/me") return route.fulfill({ json: user });
    if (url.pathname === "/api/finance/ledgers")
      return route.fulfill({ json: [ledger] });
    if (url.pathname === "/api/finance/currencies")
      return route.fulfill({ json: currencies });
    if (url.pathname.endsWith("/accounts"))
      return route.fulfill({ json: fixture.accounts });
    if (url.pathname.endsWith("/categories"))
      return route.fulfill({ json: fixture.categories });
    if (url.pathname.endsWith("/transactions"))
      return route.fulfill({
        json: TransactionHistoryPageResponse.parse({
          items: fixture.rows,
          nextCursor: null,
        }),
      });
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
  const table = transactions.getByRole("table", {
    name: /Transaction 流水/,
  });
  const sidebar = page.getByRole("complementary", {
    name: "Core Console 侧边栏",
  });
  await expect(table).toBeVisible();
  await expect(filters).toBeVisible();
  await expect(
    transactions.getByRole("row", { name: /Transaction ID/ }),
  ).toHaveCount(24);
  await page.evaluate(() => document.fonts.ready);

  const matrix: Array<Record<string, unknown>> = [];
  for (const width of [1024, 1280, 1440, 1920]) {
    await page.setViewportSize({ height: 900, width });
    for (const collapsed of [false, true]) {
      if (collapsed) {
        await page.getByRole("button", { name: "收起侧边栏" }).click();
      }
      await expect(sidebar).toHaveCSS("width", collapsed ? "56px" : "240px");
      await page.evaluate(() => window.scrollTo(0, 0));
      await expect(table).toBeVisible();
      await expect(filters).toBeVisible();
      const completeRows = await page.locator("tbody tr").evaluateAll(
        (rows) =>
          rows.filter((row) => {
            const bounds = row.getBoundingClientRect();
            return bounds.top >= 0 && bounds.bottom <= window.innerHeight;
          }).length,
      );
      expect(
        completeRows,
        `${completeRows} complete rows at ${width}px with ${
          collapsed ? "collapsed" : "expanded"
        } sidebar`,
      ).toBeGreaterThanOrEqual(width === 1024 ? 5 : 8);
      const overflow = await page.evaluate(() => ({
        document:
          document.documentElement.scrollWidth >
          document.documentElement.clientWidth,
        table: false,
      }));
      overflow.table = await table.evaluate(
        (element) => element.scrollWidth > element.clientWidth,
      );
      expect(overflow).toEqual({ document: false, table: false });
      await expectNoAxe(page);
      const screenshot = `.agent/t08/screenshots/matrix-ordinary-${width}-${
        collapsed ? "56" : "240"
      }.png`;
      await page.screenshot({ path: screenshot, fullPage: false });
      matrix.push({
        fixture: "ordinary",
        loadedRows: fixture.rows.length,
        completeVisibleRows: completeRows,
        filtersVisible: true,
        height: 900,
        sidebar: collapsed ? "collapsed-56px" : "expanded-240px",
        viewportWidth: width,
        screenshot,
        overflow: false,
      });
      if (collapsed) {
        await page.getByRole("button", { name: "展开侧边栏" }).click();
      }
    }
  }
  const payload = {
    fixture:
      "24 records: four recurring groups of Expense, Income, Internal Transfer, archived USD Expense and Balance Adjustment, plus JPY Expense; short Ledger 个人收支, compact names and short notes, no alerts",
    viewportHeight: 900,
    defaultZoom: true,
    fontsLoaded: true,
    conditions: matrix,
  };
  await writeFile(
    ".agent/t08/acceptance-matrix-ordinary.json",
    JSON.stringify(payload, null, 2),
  );
  await testInfo.attach("acceptance-matrix-ordinary", {
    body: JSON.stringify(payload, null, 2),
    contentType: "application/json",
  });
  expectNoBrowserErrors(errors);
});

test("captures the stress 900px acceptance matrix without overflow", async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000);
  const errors = collectBrowserErrors(page);
  await mkdir(".agent/t08/screenshots", { recursive: true });
  const fixture = matrixTransactions("stress");
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === "/api/me") return route.fulfill({ json: user });
    if (url.pathname === "/api/finance/ledgers")
      return route.fulfill({ json: [ledger] });
    if (url.pathname === "/api/finance/currencies")
      return route.fulfill({ json: currencies });
    if (url.pathname.endsWith("/accounts"))
      return route.fulfill({ json: fixture.accounts });
    if (url.pathname.endsWith("/categories"))
      return route.fulfill({ json: fixture.categories });
    if (url.pathname.endsWith("/transactions"))
      return route.fulfill({
        json: TransactionHistoryPageResponse.parse({
          items: fixture.rows,
          nextCursor: null,
        }),
      });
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
  const table = transactions.getByRole("table", {
    name: /Transaction 流水/,
  });
  const sidebar = page.getByRole("complementary", {
    name: "Core Console 侧边栏",
  });
  await expect(table).toBeVisible();
  await expect(filters).toBeVisible();
  await page.evaluate(() => document.fonts.ready);

  const matrix: Array<Record<string, unknown>> = [];
  for (const width of [1024, 1280, 1440, 1920]) {
    await page.setViewportSize({ height: 900, width });
    for (const collapsed of [false, true]) {
      if (collapsed) {
        await page.getByRole("button", { name: "收起侧边栏" }).click();
      }
      await expect(sidebar).toHaveCSS("width", collapsed ? "56px" : "240px");
      await page.evaluate(() => window.scrollTo(0, 0));
      await expect(table).toBeVisible();
      await expect(filters).toBeVisible();
      const completeRows = await page.locator("tbody tr").evaluateAll(
        (rows) =>
          rows.filter((row) => {
            const bounds = row.getBoundingClientRect();
            return bounds.top >= 0 && bounds.bottom <= window.innerHeight;
          }).length,
      );
      expect(completeRows).toBeGreaterThan(0);
      const documentOverflow = await page.evaluate(
        () =>
          document.documentElement.scrollWidth >
          document.documentElement.clientWidth,
      );
      const tableOverflow = await table.evaluate(
        (element) => element.scrollWidth > element.clientWidth,
      );
      const rowOverflow = await page
        .locator("tbody tr")
        .evaluateAll((rows) =>
          rows.some((row) => row.scrollWidth > row.clientWidth + 1),
        );
      const cellOverflow = await page
        .locator("tbody tr")
        .evaluateAll((rows) =>
          rows.some((row) =>
            [...row.querySelectorAll("td")].some(
              (cell) => cell.scrollWidth > cell.clientWidth + 1,
            ),
          ),
        );
      expect({
        documentOverflow,
        tableOverflow,
        rowOverflow,
        cellOverflow,
      }).toEqual({
        documentOverflow: false,
        tableOverflow: false,
        rowOverflow: false,
        cellOverflow: false,
      });
      await expect(transactions).toContainText(
        "123,456,789,012,345,678,901,234,567,890.01 CNY",
      );
      const firstRow = page.locator("tbody tr").first();
      const amountCell = firstRow.locator("td").nth(5);
      const amountLines = await renderedTextLines(amountCell);
      expect(amountLines.length).toBeGreaterThan(1);
      expect(
        amountLines.map((line) => line.text.replace(/\s+/g, "")).join(""),
      ).toBe("−123,456,789,012,345,678,901,234,567,890.01CNY");
      const contentRight = await amountCell.evaluate((element) => {
        const rect = element.getBoundingClientRect();
        return (
          rect.right - Number.parseFloat(getComputedStyle(element).paddingRight)
        );
      });
      for (const [index, line] of amountLines.entries()) {
        expect(
          Math.abs(line.right - contentRight),
          `right-aligned Money line ${line.text} at ${width}px with ${
            collapsed ? "collapsed" : "expanded"
          } sidebar`,
        ).toBeLessThanOrEqual(1.5);
        if (line.text === "CNY") {
          expect(index).toBe(amountLines.length - 1);
          continue;
        }
        const amountText = line.text.endsWith(" CNY")
          ? line.text.slice(0, -4)
          : line.text;
        const lastAmountLine = amountLines
          .slice(index + 1)
          .every((nextLine) => nextLine.text === "CNY");
        if (lastAmountLine) {
          expect(amountText).toMatch(/^[+−-]?\d{3}(?:,\d{3})*(?:\.\d+)?$/);
        } else {
          expect(amountText).toMatch(/^[+−-]?(?:\d{3},)+$/);
        }
      }
      const amountCellCount = await page
        .locator("tbody tr td:nth-child(6)")
        .count();
      for (let index = 0; index < amountCellCount; index += 1) {
        const lines = await renderedTextLines(
          page.locator("tbody tr td:nth-child(6)").nth(index),
        );
        for (let lineIndex = 0; lineIndex < lines.length - 1; lineIndex += 1) {
          const current = lines[lineIndex]!.text;
          const next = lines[lineIndex + 1]!.text;
          expect(
            /\d$/.test(current) && /^[\d.]/.test(next),
            `Money line break inside a group: "${current}" / "${next}"`,
          ).toBe(false);
        }
      }
      if (width === 1024 && !collapsed) {
        const accountCell = firstRow.locator("td").nth(2);
        const category = accountCell
          .locator("span")
          .filter({ hasText: "旅行及跨城市交通" })
          .last();
        const note = accountCell
          .locator("span")
          .filter({ hasText: "跨区域差旅报销核对" })
          .first();
        const categoryBox = await category.boundingBox();
        const noteBox = await note.boundingBox();
        const accountMetrics = await accountCell.evaluate((element) => {
          const rect = element.getBoundingClientRect();
          const styles = getComputedStyle(element);
          return {
            contentLeft: rect.left + Number.parseFloat(styles.paddingLeft),
            contentRight: rect.right - Number.parseFloat(styles.paddingRight),
          };
        });
        expect(categoryBox).not.toBeNull();
        expect(noteBox).not.toBeNull();
        expect(categoryBox!.width).toBeGreaterThanOrEqual(
          accountMetrics.contentRight - accountMetrics.contentLeft - 1,
        );
        expect(noteBox!.y).toBeGreaterThanOrEqual(
          categoryBox!.y + categoryBox!.height - 1,
        );
        const view = firstRow.getByRole("link", { name: /^查看/ });
        const more = firstRow.getByRole("button", { name: /^更多操作/ });
        await view.focus();
        await expect(view).toBeFocused();
        await more.focus();
        await expect(more).toBeFocused();
      }
      await expectNoAxe(page);
      const screenshot = `.agent/t08/screenshots/matrix-stress-${width}-${
        collapsed ? "56" : "240"
      }.png`;
      await page.screenshot({ path: screenshot, fullPage: false });
      matrix.push({
        fixture: "stress",
        loadedRows: fixture.rows.length,
        completeVisibleRows: completeRows,
        filtersVisible: true,
        height: 900,
        sidebar: collapsed ? "collapsed-56px" : "expanded-240px",
        viewportWidth: width,
        screenshot,
        overflow: false,
      });
      if (collapsed) {
        await page.getByRole("button", { name: "展开侧边栏" }).click();
      }
    }
  }
  const payload = {
    fixture:
      "6 exceptional records: 30-integer-digit CNY Money, long reference names, long note excerpt, duplicate Account names, Category named 未分类, active label colliding with archived status, archived USD Expense, multi-currency",
    viewportHeight: 900,
    defaultZoom: true,
    fontsLoaded: true,
    conditions: matrix,
  };
  await writeFile(
    ".agent/t08/acceptance-matrix-stress.json",
    JSON.stringify(payload, null, 2),
  );
  await testInfo.attach("acceptance-matrix-stress", {
    body: JSON.stringify(payload, null, 2),
    contentType: "application/json",
  });
  expectNoBrowserErrors(errors);
});

type JourneyState = {
  accounts: AccountResponse[];
  accountsHoldStarted: boolean;
  accountsResponses: number;
  adjustmentDerived: string;
  adjustmentPuts: Array<{ id: string; body: unknown }>;
  categories: CategoryResponse[];
  deletes: string[];
  failedRequests: FailedResourceLoad[];
  holdAccounts: boolean;
  accountsGate: Promise<void> | null;
  releaseAccounts: (() => void) | null;
  puts: Array<{ id: string; body: unknown }>;
  transactions: FinanceTransactionResponse[];
  allowAppend: boolean;
};

function createJourneyState(): JourneyState {
  const missingDestinationId = "22222222-2222-4222-8222-222222222299";
  const transferDate = "2026-12-13";
  const transactionId = (suffix: string) =>
    `aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaa${suffix}`;
  const accounts = [cnyCash, cnySavings, archivedUsd, jpyCash, duplicateCash];
  const categories = [
    food,
    subscriptions,
    CategoryResponse.parse({
      id: "33333333-3333-4333-8333-333333333333",
      name: "未分类",
      status: "active",
    }),
  ];
  const cash = ref(cnyCash);
  const duplicate = ref(duplicateCash);
  const archived = ref(archivedUsd);
  const jpy = ref(jpyCash);
  const savings = ref(cnySavings);
  const missingDestination = {
    id: missingDestinationId,
    name: "备用账户",
    status: "active" as const,
  };
  const transactions: FinanceTransactionResponse[] = [
    FinanceTransactionResponse.parse({
      account: cash,
      categoryAllocations: [{ amount: money("36.80", "CNY"), category: food }],
      economicAmount: money("36.80", "CNY"),
      id: transactionId("001"),
      kind: "expense",
      ledgerId: ledger.id,
      note: "园区午餐",
      transactionDate: transferDate,
    }),
    FinanceTransactionResponse.parse({
      account: cash,
      categoryAllocations: [
        { amount: money("18620.00", "CNY"), category: null },
      ],
      economicAmount: money("18620.00", "CNY"),
      id: transactionId("002"),
      kind: "income",
      ledgerId: ledger.id,
      note: "12月工资",
      transactionDate: transferDate,
    }),
    FinanceTransactionResponse.parse({
      destinationAccount: missingDestination,
      destinationAmount: money("5000.00", "CNY"),
      id: transactionId("003"),
      kind: "internalTransfer",
      ledgerId: ledger.id,
      note: "转入备用金",
      sourceAccount: cash,
      sourceAmount: money("5000.00", "CNY"),
      transactionDate: transferDate,
    }),
    FinanceTransactionResponse.parse({
      account: archived,
      categoryAllocations: [
        { amount: money("14.99", "USD"), category: subscriptions },
      ],
      economicAmount: money("14.99", "USD"),
      id: transactionId("004"),
      kind: "expense",
      ledgerId: ledger.id,
      note: "设计软件月费",
      transactionDate: transferDate,
    }),
    FinanceTransactionResponse.parse({
      account: cash,
      correctionDelta: money("-12.00", "CNY"),
      id: transactionId("005"),
      kind: "balanceAdjustment",
      ledgerId: ledger.id,
      note: "盘点现金差额",
      transactionDate: transferDate,
    }),
    FinanceTransactionResponse.parse({
      account: cash,
      categoryAllocations: [{ amount: money("36.80", "CNY"), category: food }],
      economicAmount: money("36.80", "CNY"),
      id: transactionId("006"),
      kind: "expense",
      ledgerId: ledger.id,
      note: "同日重复记录",
      transactionDate: "2026-12-12",
    }),
    FinanceTransactionResponse.parse({
      account: duplicate,
      categoryAllocations: [{ amount: money("25.00", "CNY"), category: food }],
      economicAmount: money("25.00", "CNY"),
      id: transactionId("007"),
      kind: "expense",
      ledgerId: ledger.id,
      note: "同名账户支出",
      transactionDate: "2026-12-12",
    }),
    FinanceTransactionResponse.parse({
      account: jpy,
      categoryAllocations: [{ amount: money("820", "JPY"), category: food }],
      economicAmount: money("820", "JPY"),
      id: transactionId("008"),
      kind: "expense",
      ledgerId: ledger.id,
      note: "新宿至羽田机场",
      transactionDate: "2026-12-12",
    }),
    FinanceTransactionResponse.parse({
      account: cash,
      categoryAllocations: [{ amount: money("36.80", "CNY"), category: food }],
      economicAmount: money("36.80", "CNY"),
      id: transactionId("009"),
      kind: "expense",
      ledgerId: ledger.id,
      note: "同名同日同金额的另一笔：用于跨页消歧与完整备注核对",
      transactionDate: "2026-12-12",
    }),
    FinanceTransactionResponse.parse({
      account: cash,
      categoryAllocations: [{ amount: money("100.00", "CNY"), category: null }],
      economicAmount: money("100.00", "CNY"),
      id: transactionId("010"),
      kind: "income",
      ledgerId: ledger.id,
      note: "退款",
      transactionDate: "2026-12-11",
    }),
    FinanceTransactionResponse.parse({
      destinationAccount: savings,
      destinationAmount: money("100.00", "CNY"),
      id: transactionId("011"),
      kind: "internalTransfer",
      ledgerId: ledger.id,
      note: "转入储蓄",
      sourceAccount: cash,
      sourceAmount: money("100.00", "CNY"),
      transactionDate: "2026-12-11",
    }),
    FinanceTransactionResponse.parse({
      account: archived,
      categoryAllocations: [
        { amount: money("9.99", "USD"), category: subscriptions },
      ],
      economicAmount: money("9.99", "USD"),
      id: transactionId("012"),
      kind: "expense",
      ledgerId: ledger.id,
      note: "月度订阅",
      transactionDate: "2026-12-10",
    }),
  ];
  return {
    accounts,
    accountsHoldStarted: false,
    accountsResponses: 0,
    adjustmentDerived: "20.00",
    adjustmentPuts: [],
    categories,
    deletes: [],
    failedRequests: [],
    holdAccounts: false,
    accountsGate: null,
    releaseAccounts: null,
    puts: [],
    transactions,
    allowAppend: false,
  };
}

function overviewFor(
  state: JourneyState,
  month: string,
): FinanceOverviewResponse {
  const inMonth = state.transactions.filter((item) =>
    item.transactionDate.startsWith(month),
  );
  const days = [...new Set(inMonth.map((item) => item.transactionDate))]
    .sort()
    .map((date) => {
      const rows = inMonth.filter((item) => item.transactionDate === date);
      return {
        activityByCurrency: [],
        date,
        transactionCount: rows.length,
        transactionCountByKind: {
          balanceAdjustment: rows.filter(
            (item) => item.kind === "balanceAdjustment",
          ).length,
          expense: rows.filter((item) => item.kind === "expense").length,
          income: rows.filter((item) => item.kind === "income").length,
          internalTransfer: rows.filter(
            (item) => item.kind === "internalTransfer",
          ).length,
        },
      };
    });
  return FinanceOverviewResponse.parse({
    accounts: state.accounts,
    days,
    financialPositionByCurrency: [
      {
        assetTotal: { amount: "23420.35", currency: "CNY" },
        currency: "CNY",
        liabilityTotal: { amount: "0.00", currency: "CNY" },
        netPosition: { amount: "23420.35", currency: "CNY" },
      },
      {
        assetTotal: { amount: "12000", currency: "JPY" },
        currency: "JPY",
        liabilityTotal: { amount: "0", currency: "JPY" },
        netPosition: { amount: "12000", currency: "JPY" },
      },
      {
        assetTotal: { amount: "0.00", currency: "USD" },
        currency: "USD",
        liabilityTotal: { amount: "842.10", currency: "USD" },
        netPosition: { amount: "-842.10", currency: "USD" },
      },
    ],
    ledger,
    month,
    monthSummaryByCurrency: [],
  });
}

function matchesFilters(
  transaction: FinanceTransactionResponse,
  url: URL,
): boolean {
  const from = url.searchParams.get("fromDate");
  const to = url.searchParams.get("toDate");
  const kind = url.searchParams.get("kind");
  const accountId = url.searchParams.get("accountId");
  const categoryId = url.searchParams.get("categoryId");
  const uncategorized = url.searchParams.get("uncategorized") === "true";
  if (from && transaction.transactionDate < from) return false;
  if (to && transaction.transactionDate > to) return false;
  if (kind && transaction.kind !== kind) return false;
  if (accountId) {
    const ids =
      transaction.kind === "internalTransfer"
        ? [transaction.sourceAccount.id, transaction.destinationAccount.id]
        : [transaction.account.id];
    if (!ids.includes(accountId)) return false;
  }
  if (categoryId || uncategorized) {
    if (transaction.kind !== "income" && transaction.kind !== "expense")
      return false;
    if (
      categoryId &&
      !transaction.categoryAllocations.some(
        (allocation) => allocation.category?.id === categoryId,
      )
    )
      return false;
    if (
      uncategorized &&
      transaction.categoryAllocations.some(
        (allocation) => allocation.category !== null,
      )
    )
      return false;
  }
  return true;
}

function buildReplacementTransaction(
  state: JourneyState,
  id: string,
  body: Record<string, unknown>,
): FinanceTransactionResponse {
  const existing = state.transactions.find((item) => item.id === id);
  if (!existing) throw new Error(`Unknown Transaction ${id}`);
  const accountRefById = (accountId: string) => {
    const account = state.accounts.find((item) => item.id === accountId);
    return account
      ? ref(account)
      : { id: accountId, name: "Unknown Account", status: "active" as const };
  };
  if (existing.kind === "internalTransfer") {
    const amount = body.amount as { amount: string; currency: string };
    return FinanceTransactionResponse.parse({
      destinationAccount: accountRefById(String(body.destinationAccountId)),
      destinationAmount: amount,
      id: existing.id,
      kind: "internalTransfer",
      ledgerId: existing.ledgerId,
      note: body.note,
      sourceAccount: accountRefById(String(body.sourceAccountId)),
      sourceAmount: amount,
      transactionDate: body.transactionDate,
    });
  }
  const economicAmount = body.economicAmount as {
    amount: string;
    currency: string;
  };
  const allocations = body.categoryAllocations as Array<{
    amount: { amount: string; currency: string };
    categoryId: string | null;
  }>;
  return FinanceTransactionResponse.parse({
    account: accountRefById(String(body.accountId)),
    categoryAllocations: allocations.map((allocation) => ({
      amount: allocation.amount,
      category: allocation.categoryId
        ? (state.categories.find(
            (category) => category.id === allocation.categoryId,
          ) ?? {
            id: allocation.categoryId,
            name: "Category",
            status: "active" as const,
          })
        : null,
    })),
    economicAmount,
    id: existing.id,
    kind: existing.kind,
    ledgerId: existing.ledgerId,
    note: body.note,
    transactionDate: body.transactionDate,
  });
}

test("runs one integrated desktop reconciliation journey across transactions, Overview and Quick Entry", async ({
  page,
}, testInfo) => {
  test.setTimeout(180_000);
  const errors = collectBrowserErrors(page);
  await mkdir(".agent/t08/screenshots", { recursive: true });
  const state = createJourneyState();
  const adjustmentUrl = () =>
    `${new URL(page.url()).origin}/api/finance/ledgers/${ledger.id}/balance-adjustments/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaa005`;
  const txId = (suffix: string) => `aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaa${suffix}`;

  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const method = request.method();
    const path = url.pathname;
    const json = (body: unknown, status = 200) =>
      route.fulfill({ json: body, status });
    if (path === "/api/me") return json(user);
    if (path === "/api/finance/ledgers") return json([ledger, otherLedger]);
    if (path.endsWith("/currencies")) return json(currencies);
    if (path.endsWith("/categories")) return json(state.categories);
    if (path.endsWith("/accounts")) {
      if (state.holdAccounts && state.accountsGate) {
        state.accountsHoldStarted = true;
        await state.accountsGate;
      }
      state.accountsResponses += 1;
      return json(state.accounts);
    }
    if (path.endsWith("/overview")) {
      const month = url.searchParams.get("month") ?? "2026-12";
      return json(overviewFor(state, month));
    }
    if (path.endsWith("/overview/day")) {
      const date = url.searchParams.get("date") ?? "2026-12-13";
      return json({
        activityByCurrency: [],
        date,
        transactionCount: 0,
        transactionCountByKind: {
          balanceAdjustment: 0,
          expense: 0,
          income: 0,
          internalTransfer: 0,
        },
        transactions: [],
      });
    }
    const contextMatch =
      /\/accounts\/([^/]+)\/balance-adjustment-context$/.exec(path);
    if (contextMatch) {
      const account = state.accounts.find(
        (item) => item.id === contextMatch[1],
      );
      return json({
        account: {
          id: account?.id ?? contextMatch[1],
          name: account?.name ?? "工资卡",
          status: account?.status ?? "active",
        },
        accountNature: "asset",
        derivedComparisonBalance: money(state.adjustmentDerived, "CNY"),
        transactionDate: url.searchParams.get("transactionDate"),
      });
    }
    const adjustmentMatch = /\/balance-adjustments\/([^/]+)$/.exec(path);
    if (adjustmentMatch && method === "PUT") {
      const body = request.postDataJSON() as Record<string, unknown>;
      state.adjustmentPuts.push({ id: adjustmentMatch[1]!, body });
      if (state.adjustmentPuts.length === 1) {
        state.adjustmentDerived = "24.00";
        state.failedRequests.push({
          status: 409,
          statusText: "Conflict",
          urls: [adjustmentUrl()],
        });
        return json(
          {
            type: "about:blank",
            title: "Conflict",
            status: 409,
            code: "account_balance_changed",
            detail: "The comparison balance changed.",
          },
          409,
        );
      }
      const index = state.transactions.findIndex(
        (item) => item.id === adjustmentMatch[1],
      );
      const updated = FinanceTransactionResponse.parse({
        account: ref(cnyCash),
        correctionDelta: money("6.00", "CNY"),
        id: adjustmentMatch[1],
        kind: "balanceAdjustment",
        ledgerId: ledger.id,
        note: body.note,
        transactionDate: body.transactionDate,
      });
      if (index >= 0) state.transactions[index] = updated;
      return json({ outcome: "updated", transaction: updated });
    }
    if (path.endsWith("/transactions")) {
      if (method === "POST")
        return json(
          {
            type: "about:blank",
            title: "Not Found",
            status: 404,
            code: "finance_submission_not_found",
          },
          404,
        );
      const filtered =
        url.searchParams.has("accountId") ||
        url.searchParams.has("fromDate") ||
        url.searchParams.has("toDate") ||
        url.searchParams.has("kind") ||
        url.searchParams.has("categoryId") ||
        url.searchParams.has("uncategorized");
      const matching = state.transactions.filter((item) =>
        matchesFilters(item, url),
      );
      if (filtered) return json({ items: matching, nextCursor: null });
      const cursor = url.searchParams.get("cursor");
      if (cursor !== null && !state.allowAppend) {
        state.failedRequests.push({
          status: 503,
          statusText: "Service Unavailable",
          urls: [request.url()],
        });
        return json(
          {
            type: "about:blank",
            title: "Service Unavailable",
            status: 503,
            code: "database_unavailable",
            detail: "private database address",
          },
          503,
        );
      }
      if (cursor === null)
        return json({
          items: state.transactions.slice(0, 8),
          nextCursor: "page-2",
        });
      return json({
        items: state.transactions.slice(8),
        nextCursor: null,
      });
    }
    const transactionMatch = /\/transactions\/([^/]+)$/.exec(path);
    if (transactionMatch) {
      const id = transactionMatch[1]!;
      if (method === "GET") {
        const transaction = state.transactions.find((item) => item.id === id);
        if (!transaction)
          return json(
            {
              type: "about:blank",
              title: "Not Found",
              status: 404,
              code: "finance_transaction_not_found",
              detail: "Transaction not found.",
            },
            404,
          );
        return json(transaction);
      }
      if (method === "PUT") {
        const body = request.postDataJSON() as Record<string, unknown>;
        state.puts.push({ id, body });
        const updated = buildReplacementTransaction(state, id, body);
        const index = state.transactions.findIndex((item) => item.id === id);
        if (index >= 0) state.transactions[index] = updated;
        return json(updated);
      }
      if (method === "DELETE") {
        state.deletes.push(id);
        state.transactions = state.transactions.filter(
          (item) => item.id !== id,
        );
        return route.fulfill({ status: 204 });
      }
    }
    if (path.includes("/submissions/"))
      return json(
        {
          type: "about:blank",
          title: "Not Found",
          status: 404,
          code: "finance_submission_not_found",
        },
        404,
      );
    throw new Error(`Unexpected API request: ${method} ${path}`);
  });

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`/finance/transactions?ledger=${ledger.id}`);
  const transactions = page.getByRole("region", {
    exact: true,
    name: "Transactions",
  });
  const filters = transactions.getByRole("form", {
    name: "筛选 Transaction",
  });
  const table = transactions.getByRole("table", {
    name: /Transaction 流水/,
  });
  const sidebar = page.getByRole("complementary", {
    name: "Core Console 侧边栏",
  });
  const financeNav = page.getByRole("navigation", {
    name: "Finance navigation",
  });
  await expect(sidebar).toHaveCSS("width", "240px");
  await expect(financeNav).toBeVisible();
  await expect(
    financeNav.getByRole("link", { name: "Transactions" }),
  ).toHaveAttribute("aria-current", "page");
  await expect(table).toBeVisible();
  await expect(filters).toBeVisible();
  await expect(
    transactions.getByRole("row", { name: /Transaction ID/ }),
  ).toHaveCount(8);

  // Duplicate Account names produce distinct summaries and result sets.
  const accountFilter = filters.getByRole("combobox", { name: "Account" });
  const applied = transactions.getByRole("group", { name: "已应用筛选" });
  await accountFilter.selectOption(cnyCash.id);
  await expect(
    filters.getByText("筛选修改尚未应用，结果仍对应已应用的筛选。"),
  ).toBeVisible();
  await expect(page).not.toHaveURL(/account_id=/);
  await filters.getByRole("button", { name: "应用", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`account_id=${cnyCash.id}`));
  await expect(applied).toContainText(
    `Account 工资卡（Account ID ${cnyCash.id}）`,
  );
  await expect(
    transactions.getByRole("row", { name: /Transaction ID/ }),
  ).toHaveCount(8);
  await accountFilter.selectOption(duplicateCash.id);
  await filters.getByRole("button", { name: "应用", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`account_id=${duplicateCash.id}`));
  await expect(applied).toContainText(
    `Account 工资卡（Account ID ${duplicateCash.id}）`,
  );
  await expect(
    transactions.getByRole("row", { name: /Transaction ID/ }),
  ).toHaveCount(1);
  await expect(
    transactions.getByRole("row", { name: /Transaction ID/ }),
  ).toContainText(`Account ID ${duplicateCash.id}`);

  // Invalid range focuses the first invalid date and leaves URL/results intact.
  const appliedUrl = page.url();
  await filters.getByLabel("起始日期").fill("2026-12-20");
  await filters.getByLabel("结束日期").fill("2026-12-10");
  await filters.getByRole("button", { name: "应用", exact: true }).click();
  await expect(filters.getByRole("alert")).toHaveText(
    "起始日期不能晚于结束日期。",
  );
  await expect(filters.getByLabel("起始日期")).toBeFocused();
  await expect(page).toHaveURL(appliedUrl);
  await filters.getByRole("button", { name: "清除", exact: true }).click();
  await expect(page).toHaveURL(`/finance/transactions?ledger=${ledger.id}`);
  await expect(applied).toContainText("全部 Transaction，按后端顺序显示。");
  await expect(
    transactions.getByRole("row", { name: /Transaction ID/ }),
  ).toHaveCount(8);

  // Failed append retains loaded rows and retries the same cursor.
  await transactions.getByRole("button", { name: "加载更多" }).click();
  await expect(transactions.getByRole("alert")).toContainText(
    "无法加载更多 Transaction。已加载的结果仍保留。",
    { timeout: 20_000 },
  );
  await expect(
    transactions.getByRole("row", { name: /Transaction ID/ }),
  ).toHaveCount(8);
  state.allowAppend = true;
  await transactions.getByRole("button", { name: "重试加载更多" }).click();
  await expect(
    transactions.getByRole("row", { name: /Transaction ID/ }),
  ).toHaveCount(12);
  await expect(transactions.getByRole("status")).toContainText(
    "新增 4 笔，已加载 12 笔。",
  );
  const duplicatePageRow = transactions.getByRole("row", {
    name: new RegExp(`Transaction ID ${txId("009")}$`),
  });
  const earlierDuplicateRow = transactions.getByRole("row", {
    name: new RegExp(`Transaction ID ${txId("006")}$`),
  });
  await expect(duplicatePageRow.getByRole("cell").nth(1)).toContainText(
    "Transaction ID",
  );
  await expect(earlierDuplicateRow.getByRole("cell").nth(1)).toContainText(
    "Transaction ID",
  );
  await expect(
    transactions.getByRole("row", {
      name: new RegExp(`Transaction ID ${txId("007")}$`),
    }),
  ).toContainText(`Account ID ${duplicateCash.id}`);
  await expectNoAxe(page);
  await page.screenshot({
    path: ".agent/t08/screenshots/journey-history-appended.png",
  });

  // Keyboard detail entry from the appended page, browser return, and stable link return.
  await page.evaluate(() => window.scrollTo(0, 240));
  const savedScroll = await page.evaluate(() => window.scrollY);
  expect(savedScroll).toBeGreaterThan(0);
  const detailLink = duplicatePageRow.getByRole("link", { name: /^查看/ });
  await detailLink.focus();
  await page.keyboard.press("Enter");
  const detail = page.getByRole("article", { name: "Transaction 明细" });
  await expect(detail).toBeVisible();
  await expect(detail).toContainText(
    "同名同日同金额的另一笔：用于跨页消歧与完整备注核对",
  );
  await expect(detail).toContainText(txId("009"));
  await page.goBack();
  await expect(page).toHaveURL(`/finance/transactions?ledger=${ledger.id}`);
  await expect(
    transactions.getByRole("row", { name: /Transaction ID/ }),
  ).toHaveCount(12);
  await expect(
    transactions
      .getByRole("row", { name: new RegExp(`Transaction ID ${txId("009")}$`) })
      .getByRole("link", { name: /^查看/ }),
  ).toBeFocused();
  expect(
    Math.abs((await page.evaluate(() => window.scrollY)) - savedScroll),
  ).toBeLessThanOrEqual(2);
  await page.goForward();
  await expect(detail).toBeVisible();
  await page.getByRole("link", { name: "返回 Transactions" }).click();
  await expect(page).toHaveURL(`/finance/transactions?ledger=${ledger.id}`);
  await expect(
    transactions.getByRole("row", { name: /Transaction ID/ }),
  ).toHaveCount(12);
  await expect(
    transactions
      .getByRole("row", { name: new RegExp(`Transaction ID ${txId("009")}$`) })
      .getByRole("link", { name: /^查看/ }),
  ).toBeFocused();

  // T05 follow-up: confirmed-missing original stays unavailable through a held background refresh.
  const transferRow = transactions.getByRole("row", {
    name: new RegExp(`Transaction ID ${txId("003")}$`),
  });
  const transferTrigger = transferRow.getByRole("button", {
    name: /^更多操作/,
  });
  await transferTrigger.click();
  await page.getByRole("menuitem", { name: /^编辑/ }).click();
  const editDialog = page.getByRole("dialog", {
    name: "编辑 Internal Transfer",
  });
  await expect(editDialog).toBeVisible();
  await expect(editDialog).toHaveAttribute("lang", "zh-CN");
  const destinationSelect = editDialog.getByRole("combobox", {
    name: "转入 Account",
  });
  const missingOption = destinationSelect.getByRole("option", {
    name: "备用账户（Account ID 22222222-2222-4222-8222-222222222299）（不可用）",
  });
  await expect(missingOption).toBeDisabled();
  await expect(destinationSelect).toHaveValue(
    "22222222-2222-4222-8222-222222222299",
  );
  await destinationSelect.selectOption(cnySavings.id);
  const editNote = editDialog.getByRole("textbox", { name: "备注" });
  await editNote.fill("保留缺失账户草稿并改为储蓄卡");
  await editNote.focus();
  state.holdAccounts = true;
  state.accountsHoldStarted = false;
  state.accountsGate = new Promise<void>((resolve) => {
    state.releaseAccounts = resolve;
  });
  await page.evaluate(() =>
    window.dispatchEvent(new Event("visibilitychange")),
  );
  await expect.poll(() => state.accountsHoldStarted).toBe(true);
  await expect(missingOption).toBeDisabled();
  await expect(destinationSelect).toBeEnabled();
  await expect(destinationSelect).toHaveValue(cnySavings.id);
  await expect(editNote).toHaveValue("保留缺失账户草稿并改为储蓄卡");
  await expect(editNote).toBeFocused();
  expect(state.puts).toHaveLength(0);
  await page.screenshot({
    path: ".agent/t08/screenshots/journey-t05-missing-account-in-flight.png",
  });
  const accountsBeforeRelease = state.accountsResponses;
  state.releaseAccounts?.();
  state.holdAccounts = false;
  state.accountsGate = null;
  await expect
    .poll(() => state.accountsResponses)
    .toBeGreaterThan(accountsBeforeRelease);
  await expect(missingOption).toBeDisabled();
  await expect(destinationSelect).toHaveValue(cnySavings.id);
  await expect(editNote).toHaveValue("保留缺失账户草稿并改为储蓄卡");
  await expect(editNote).toBeFocused();
  await editDialog.getByRole("button", { name: "保存更改" }).click();
  await expect(editDialog).not.toBeVisible();
  expect(state.puts).toEqual([
    {
      id: txId("003"),
      body: {
        amount: { amount: "5000.00", currency: "CNY" },
        destinationAccountId: cnySavings.id,
        kind: "internalTransfer",
        note: "保留缺失账户草稿并改为储蓄卡",
        sourceAccountId: cnyCash.id,
        transactionDate: "2026-12-13",
      },
    },
  ]);
  await expect(transferTrigger).toBeFocused();
  await expect(transferRow).toContainText("保留缺失账户草稿并改为储蓄卡");
  await expect(transferRow).toContainText("转入 储蓄卡");

  // Independent deletion from the row menu with Escape cancellation and focus restoration.
  const deleteTrigger = transactions
    .getByRole("row", { name: new RegExp(`Transaction ID ${txId("007")}$`) })
    .getByRole("button", { name: /^更多操作/ });
  await deleteTrigger.click();
  await page.getByRole("menuitem", { name: /^删除/ }).click();
  let confirmation = page.getByRole("alertdialog", {
    name: /^删除 Transaction/,
  });
  await expect(confirmation).toBeVisible();
  await expect(
    confirmation.getByRole("button", { name: "取消" }),
  ).toBeFocused();
  await expectNoAxe(page);
  await page.screenshot({
    path: ".agent/t08/screenshots/journey-delete-confirmation.png",
  });
  await page.keyboard.press("Escape");
  await expect(confirmation).not.toBeVisible();
  await expect(deleteTrigger).toBeFocused();
  await deleteTrigger.click();
  await page.getByRole("menuitem", { name: /^删除/ }).click();
  confirmation = page.getByRole("alertdialog", { name: /^删除 Transaction/ });
  await confirmation.getByRole("button", { name: "删除 Transaction" }).click();
  await expect(
    transactions.getByRole("row", {
      name: new RegExp(`Transaction ID ${txId("007")}$`),
    }),
  ).toHaveCount(0);
  expect(state.deletes).toEqual([txId("007")]);

  // Overview navigation keeps the shell; shared Adjustment dialog reviews a conflict and preserves Quick Entry.
  await financeNav.getByRole("link", { name: "Overview" }).click();
  await expect(page).toHaveURL(
    new RegExp(`/finance/overview\\?ledger=${ledger.id}`),
  );
  await page.goto(
    `/finance/overview?ledger=${ledger.id}&month=2026-12&date=2026-12-13`,
  );
  const quickEntry = page.getByRole("form", { name: "快速记账" });
  await expect(quickEntry).toBeVisible();
  const quickAmount = quickEntry.getByRole("textbox", { name: "金额" });
  const quickNote = quickEntry.getByRole("textbox", { name: "备注" });
  await quickAmount.fill("88.50");
  await quickNote.fill("Quick Entry draft intact");
  const selectedDay = page.getByRole("region", { name: "当日明细" });
  await expect(selectedDay).toContainText("转入 储蓄卡");
  await selectedDay
    .getByRole("button", {
      name: new RegExp(`^编辑：Balance Adjustment.*${txId("005")}$`),
    })
    .click();
  const adjustmentDialog = page.getByRole("dialog", {
    name: "编辑 Balance Adjustment",
  });
  await expect(adjustmentDialog).toBeVisible();
  await expect(adjustmentDialog).toHaveAttribute("lang", "zh-CN");
  const target = adjustmentDialog.getByRole("textbox", { name: "目标余额" });
  const adjustmentNote = adjustmentDialog.getByRole("textbox", {
    name: "备注",
  });
  await expect(target).toBeEnabled();
  await target.fill("30.00");
  await adjustmentNote.fill("Reviewed adjustment note");
  await adjustmentDialog.getByRole("button", { name: "保存调整" }).click();
  await expect(
    adjustmentDialog.getByText("推导比较余额已从 20.00 CNY 变为 24.00 CNY。"),
  ).toBeVisible();
  await expect(target).toHaveValue("30.00");
  await expect(adjustmentNote).toHaveValue("Reviewed adjustment note");
  await expect(target).toBeFocused();
  await expectNoAxe(page);
  await page.screenshot({
    path: ".agent/t08/screenshots/journey-overview-conflict-review.png",
  });
  await adjustmentDialog.getByRole("button", { name: "保存调整" }).click();
  await expect(adjustmentDialog).not.toBeVisible();
  expect(state.adjustmentPuts).toHaveLength(2);
  expect(state.adjustmentPuts[0]!.body).toMatchObject({
    expectedAccountNature: "asset",
    expectedDerivedBalance: { amount: "20.00", currency: "CNY" },
    note: "Reviewed adjustment note",
    targetBalance: { amount: "30.00", currency: "CNY" },
  });
  expect(state.adjustmentPuts[1]!.body).toMatchObject({
    expectedAccountNature: "asset",
    expectedDerivedBalance: { amount: "24.00", currency: "CNY" },
    note: "Reviewed adjustment note",
    targetBalance: { amount: "30.00", currency: "CNY" },
  });
  await expect(selectedDay).toContainText("Reviewed adjustment note");
  await expect(quickAmount).toHaveValue("88.50");
  await expect(quickNote).toHaveValue("Quick Entry draft intact");
  await expect(page).toHaveURL(
    `/finance/overview?ledger=${ledger.id}&month=2026-12&date=2026-12-13`,
  );
  await expectNoAxe(page);
  await page.screenshot({
    path: ".agent/t08/screenshots/journey-overview-quick-entry-intact.png",
  });
  await expect(page.getByRole("button", { name: "记录支出" })).toBeEnabled();
  await testInfo.attach("journey-summary", {
    body: JSON.stringify(
      {
        historyRowsLoaded: 12,
        deleteConfirmed: txId("007"),
        editPut: txId("003"),
        adjustmentPuts: state.adjustmentPuts.length,
        quickEntryDraftPreserved: true,
      },
      null,
      2,
    ),
    contentType: "application/json",
  });
  expectOnlyDeliberateFailures(errors, state.failedRequests);
});

test("distinguishes an uncertain submission from a confirmed create with failed refresh using synthetic responses", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors = collectBrowserErrors(page);
  type PostRecord = { key: string; body: Record<string, unknown> };
  const posts: PostRecord[] = [];
  const created = new Map<string, FinanceTransactionResponse>();
  const failedRequests: FailedResourceLoad[] = [];
  let mode: "idle" | "uncertain" | "replayed" | "confirmed" = "idle";
  let failDetailId: string | null = null;
  let failCreatedDetail = false;
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const method = request.method();
    const path = url.pathname;
    const json = (body: unknown, status = 200) =>
      route.fulfill({ json: body, status });
    if (path === "/api/me") return json(user);
    if (path === "/api/finance/ledgers") return json([ledger]);
    if (path.endsWith("/currencies")) return json(currencies);
    if (path.endsWith("/accounts"))
      return json([cnyCash, cnySavings, archivedUsd, jpyCash]);
    if (path.endsWith("/categories")) return json([food, subscriptions]);
    if (path.endsWith("/overview")) {
      const month = url.searchParams.get("month") ?? "2026-12";
      return json(
        FinanceOverviewResponse.parse({
          accounts: [cnyCash, cnySavings, archivedUsd, jpyCash],
          days: [],
          financialPositionByCurrency: [],
          ledger,
          month,
          monthSummaryByCurrency: [],
        }),
      );
    }
    if (path.endsWith("/transactions")) {
      if (method === "POST") {
        const key = request.headers()["idempotency-key"]!;
        const body = request.postDataJSON() as Record<string, unknown>;
        posts.push({ key, body });
        if (mode === "uncertain")
          return route.fulfill({ json: {}, status: 201 });
        const responseMode = mode;
        mode = "idle";
        const createdId =
          responseMode === "replayed"
            ? "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1"
            : "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2";
        const transaction = FinanceTransactionResponse.parse({
          account: ref(cnyCash),
          categoryAllocations: (
            body.categoryAllocations as Array<{
              amount: { amount: string; currency: string };
              categoryId: string | null;
            }>
          ).map((allocation) => ({
            amount: allocation.amount,
            category: allocation.categoryId
              ? allocation.categoryId === food.id
                ? food
                : null
              : null,
          })),
          economicAmount: body.economicAmount,
          id: createdId,
          kind: body.kind,
          ledgerId: ledger.id,
          note: body.note,
          transactionDate: body.transactionDate,
        });
        created.set(createdId, transaction);
        if (responseMode === "confirmed") failDetailId = createdId;
        return route.fulfill({
          json: createdTransactionReceipt(key, ledger.id, createdId),
          status: 201,
        });
      }
      return json({ items: [...created.values()], nextCursor: null });
    }
    if (path.includes("/submissions/")) {
      const key = path.split("/").at(-1)!;
      return route.fulfill({
        headers: { "Cache-Control": "no-store" },
        json: {
          admittedAt: "2026-10-05T00:00:00Z",
          commandVersion: "1",
          operation: "createFinanceTransaction",
          state: "unfinished",
          submissionId: key,
          targetLedgerId: ledger.id,
        },
      });
    }
    const detail = /\/transactions\/([^/]+)$/.exec(path);
    if (detail && method === "GET") {
      const id = detail[1]!;
      if (id === failDetailId && failCreatedDetail) {
        failedRequests.push({
          status: 503,
          statusText: "Service Unavailable",
          urls: [request.url()],
        });
        return json(
          {
            type: "about:blank",
            title: "Service Unavailable",
            status: 503,
            code: "database_unavailable",
            detail: "private database address",
          },
          503,
        );
      }
      const transaction = created.get(id);
      return transaction
        ? json(transaction)
        : json(
            {
              type: "about:blank",
              title: "Not Found",
              status: 404,
              code: "finance_transaction_not_found",
            },
            404,
          );
    }
    throw new Error(`Unexpected API request: ${method} ${path}`);
  });

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`/finance/transactions?ledger=${ledger.id}`);
  const recordTrigger = page
    .getByRole("button", { name: "记录 Transaction", exact: true })
    .first();

  // Uncertain response keeps the draft unresolved and only explicit retry replays it.
  await recordTrigger.click();
  await page.getByRole("menuitem", { name: "支出" }).click();
  let dialog = page.getByRole("dialog", { name: "记录支出" });
  await dialog.getByRole("textbox", { name: "金额" }).fill("12.00");
  await dialog.getByLabel("Transaction 日期").fill("2026-12-13");
  await dialog.getByRole("textbox", { name: "备注" }).fill("不确定提交草稿");
  mode = "uncertain";
  await dialog.getByRole("button", { name: "记录支出" }).click();
  await expect(dialog.getByRole("alert").first()).toContainText("结果未知");
  await expect(dialog.getByRole("alert").first()).not.toContainText(
    "已确认 Transaction 创建成功",
  );
  await expect(dialog.getByRole("button", { name: "记录支出" })).toBeDisabled();
  expect(posts).toHaveLength(1);
  const originalPost = posts[0]!;
  await dialog.getByRole("button", { name: "取消" }).click();
  await expect(dialog).not.toBeVisible();
  const recovery = page.getByRole("region", { name: "Finance 提交记录" });
  await expect(recovery).toContainText("Transaction 结果未知");
  await expectNoAxe(page);
  await page.screenshot({
    path: ".agent/t08/screenshots/journey-uncertain-submission.png",
  });
  mode = "replayed";
  await recovery.getByRole("button", { name: "重试原始提交" }).click();
  await expect(
    recovery.getByRole("status", { name: /^Transaction 已创建/ }),
  ).toBeVisible();
  expect(posts).toHaveLength(2);
  expect(posts[1]).toEqual(originalPost);

  // Confirmed creation followed by failed resource refresh stays distinct and never re-POSTs.
  await recordTrigger.click();
  await page.getByRole("menuitem", { name: "收入" }).click();
  dialog = page.getByRole("dialog", { name: "记录收入" });
  await dialog.getByRole("textbox", { name: "金额" }).fill("25.00");
  await dialog.getByLabel("Transaction 日期").fill("2026-12-13");
  await dialog.getByRole("textbox", { name: "备注" }).fill("刷新失败草稿");
  failCreatedDetail = true;
  mode = "confirmed";
  await dialog.getByRole("button", { name: "记录收入" }).click();
  await expect(dialog.getByRole("alert").first()).toContainText(
    "已确认 Transaction 创建成功。无法刷新 Transaction 列表，请重试刷新，不要再次创建。",
  );
  await expect(dialog.getByRole("button", { name: "记录收入" })).toBeDisabled();
  await expect(
    dialog.getByRole("button", { name: "另建一笔 Transaction" }),
  ).toHaveCount(0);
  await expect(dialog.getByRole("textbox", { name: "金额" })).toHaveValue(
    "25.00",
  );
  expect(posts).toHaveLength(3);
  expect(posts[2]!.key).not.toBe(originalPost.key);
  await dialog.getByRole("button", { name: "取消" }).click();
  await expect(dialog).not.toBeVisible();
  const incomeRecord = recovery
    .getByRole("status")
    .filter({ hasText: "收入 25.00 CNY · 2026-12-13" });
  await expect(incomeRecord).toBeVisible();
  const refresh = incomeRecord.getByRole("button", {
    name: "刷新 Transaction 列表",
  });
  await expect(refresh).toBeEnabled();
  await page.screenshot({
    path: ".agent/t08/screenshots/journey-confirmed-refresh-failed.png",
  });
  failCreatedDetail = false;
  await refresh.click();
  await expect(incomeRecord).toContainText(
    "已确认 Transaction 创建成功。可在 Transactions 查看当前状态。",
  );
  expect(posts).toHaveLength(3);
  expectOnlyDeliberateFailures(errors, failedRequests);
});
