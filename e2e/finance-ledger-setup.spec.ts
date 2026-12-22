import { expect, test } from "@playwright/test";

import {
  AdjustmentSubmissionReceipt,
  BalanceAdjustmentContextResponse,
  FinanceTransactionResponse,
  LedgerResponse,
} from "../src/api/generated/schemas/index.ts";
import {
  createdAccountReceipt,
  createdCategoryReceipt,
  createdLedgerReceipt,
  createdTransactionReceipt,
} from "../src/test/submission-fixtures.ts";

import {
  collectBrowserErrors,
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
} from "./support/finance-fixtures.ts";

test.beforeEach(async ({ page }) => {
  await mockCurrentUser(page);
});

test("carries a new Ledger through setup, four entries, history, detail, and navigation", async ({
  page,
}, testInfo) => {
  test.setTimeout(60_000);
  const errors = collectBrowserErrors(page);
  const missingResources: string[] = [];
  page.on("response", (response) => {
    if (response.status() === 404) missingResources.push(response.url());
  });
  await page.setViewportSize({ height: 900, width: 1024 });
  const secondLedger = LedgerResponse.parse({
    id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    name: "Projects",
  });
  const ledgers: Array<(typeof financeLedgers)[number]> = [];
  const accounts: Array<(typeof financeAccounts)[number]> = [];
  const categories: Array<(typeof financeCategories)[number]> = [];
  const entries: Array<ReturnType<typeof FinanceTransactionResponse.parse>> =
    [];
  const submitted: unknown[] = [];
  const accountRef = (account: (typeof financeAccounts)[number]) => ({
    id: account.id,
    name: account.name,
    status: account.status,
  });
  const expense = FinanceTransactionResponse.parse({
    account: accountRef(financeAccounts[0]!),
    categoryAllocations: [
      {
        amount: { amount: "12.99", currency: "CNY" },
        category: {
          id: financeCategories[0]!.id,
          name: financeCategories[0]!.name,
          status: "active",
        },
      },
    ],
    economicAmount: { amount: "12.99", currency: "CNY" },
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    kind: "expense",
    ledgerId: financeLedgers[0]!.id,
    note: "Cafe",
    transactionDate: "2026-08-16",
  });
  const income = FinanceTransactionResponse.parse({
    account: accountRef(financeAccounts[0]!),
    categoryAllocations: [
      { amount: { amount: "40.00", currency: "CNY" }, category: null },
    ],
    economicAmount: { amount: "40.00", currency: "CNY" },
    id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbc",
    kind: "income",
    ledgerId: financeLedgers[0]!.id,
    note: "Pay",
    transactionDate: "2026-08-15",
  });
  const transfer = FinanceTransactionResponse.parse({
    destinationAccount: accountRef(financeAccounts[2]!),
    destinationAmount: { amount: "5.00", currency: "CNY" },
    id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
    kind: "internalTransfer",
    ledgerId: financeLedgers[0]!.id,
    note: null,
    sourceAccount: accountRef(financeAccounts[0]!),
    sourceAmount: { amount: "5.00", currency: "CNY" },
    transactionDate: "2026-08-14",
  });
  const adjustment = FinanceTransactionResponse.parse({
    account: accountRef(financeAccounts[0]!),
    correctionDelta: { amount: "1.00", currency: "CNY" },
    id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
    kind: "balanceAdjustment",
    ledgerId: financeLedgers[0]!.id,
    note: "Counted",
    transactionDate: "2026-08-13",
  });
  await page.route("**/api/finance/ledgers", async (route) => {
    if (route.request().method() === "POST") {
      const next = ledgers.length === 0 ? financeLedgers[0]! : secondLedger;
      ledgers.push(next);
      await route.fulfill({
        json: createdLedgerReceipt(
          route.request().headers()["idempotency-key"]!,
          next.id,
        ),
        status: 201,
      });
    } else await route.fulfill({ json: ledgers });
  });
  await page.route("**/api/finance/currencies", async (route) => {
    await route.fulfill({ json: financeCurrencies });
  });
  await page.route("**/api/finance/ledgers/*/accounts", async (route) => {
    if (route.request().method() === "POST") {
      const next =
        accounts.length === 0 ? financeAccounts[0]! : financeAccounts[2]!;
      accounts.push(next);
      await route.fulfill({
        json: createdAccountReceipt(
          route.request().headers()["idempotency-key"]!,
          new URL(route.request().url()).pathname.split("/")[4]!,
          next.id,
        ),
        status: 201,
      });
    } else {
      const isPersonal = route.request().url().includes(financeLedgers[0]!.id);
      await route.fulfill({ json: isPersonal ? accounts : [] });
    }
  });
  await page.route("**/api/finance/ledgers/*/categories", async (route) => {
    if (route.request().method() === "POST") {
      categories.push(financeCategories[0]!);
      await route.fulfill({
        json: createdCategoryReceipt(
          route.request().headers()["idempotency-key"]!,
          new URL(route.request().url()).pathname.split("/")[4]!,
          financeCategories[0]!.id,
        ),
        status: 201,
      });
    } else await route.fulfill({ json: categories });
  });
  await page.route(
    "**/api/finance/ledgers/*/overview?month=*",
    async (route) => {
      const url = new URL(route.request().url());
      const month = url.searchParams.get("month")!;
      const ledger = url.pathname.includes(financeLedgers[0]!.id)
        ? financeLedgers[0]!
        : secondLedger;
      const visible = ledger.id === financeLedgers[0]!.id ? entries : [];
      const template = financeOverviewForMonth(month);
      await route.fulfill({
        json: {
          ...template,
          accounts: ledger.id === financeLedgers[0]!.id ? accounts : [],
          days: visible
            .filter((entry) => entry.transactionDate.startsWith(month))
            .map((entry) => ({
              activityByCurrency: [],
              date: entry.transactionDate,
              transactionCount: 1,
              transactionCountByKind: {
                balanceAdjustment: Number(entry.kind === "balanceAdjustment"),
                expense: Number(entry.kind === "expense"),
                income: Number(entry.kind === "income"),
                internalTransfer: Number(entry.kind === "internalTransfer"),
              },
            })),
          financialPositionByCurrency:
            ledger.id === financeLedgers[0]!.id && accounts.length > 0
              ? template.financialPositionByCurrency.slice(0, 1)
              : [],
          ledger,
          monthSummaryByCurrency:
            ledger.id === financeLedgers[0]!.id && accounts.length > 0
              ? template.monthSummaryByCurrency.slice(0, 1)
              : [],
        },
      });
    },
  );
  await page.route(
    "**/api/finance/ledgers/*/accounts/*/balance-adjustment-context**",
    async (route) => {
      await route.fulfill({
        json: BalanceAdjustmentContextResponse.parse({
          account: accountRef(financeAccounts[0]!),
          accountNature: "asset",
          derivedComparisonBalance: {
            amount: "18420.35",
            currency: "CNY",
          },
          transactionDate: new URL(route.request().url()).searchParams.get(
            "transactionDate",
          ),
        }),
      });
    },
  );
  await page.route(
    "**/api/finance/ledgers/*/balance-adjustments",
    async (route) => {
      submitted.push(route.request().postDataJSON());
      entries.unshift(adjustment);
      await route.fulfill({
        json: AdjustmentSubmissionReceipt.parse({
          ...createdTransactionReceipt(
            route.request().headers()["idempotency-key"]!,
            adjustment.ledgerId,
            adjustment.id,
          ),
          operation: "createBalanceAdjustment",
        }),
        status: 200,
      });
    },
  );
  await page.route("**/api/finance/ledgers/*/transactions", async (route) => {
    if (route.request().method() === "POST") {
      const body = route.request().postDataJSON() as { kind: string };
      submitted.push(body);
      const created =
        body.kind === "expense"
          ? expense
          : body.kind === "income"
            ? income
            : transfer;
      entries.unshift(created);
      await route.fulfill({
        json: createdTransactionReceipt(
          route.request().headers()["idempotency-key"]!,
          created.ledgerId,
          created.id,
        ),
        status: 201,
      });
    } else await route.fulfill({ json: { items: entries, nextCursor: null } });
  });
  await page.route("**/api/finance/ledgers/*/transactions?*", async (route) => {
    const url = new URL(route.request().url());
    const isPersonal = url.pathname.includes(financeLedgers[0]!.id);
    const kind = url.searchParams.get("kind");
    const from = url.searchParams.get("fromDate");
    const to = url.searchParams.get("toDate");
    const cursor = url.searchParams.get("cursor");
    const filtered = (isPersonal ? entries : []).filter(
      (entry) =>
        (!kind || entry.kind === kind) &&
        (!from || entry.transactionDate >= from) &&
        (!to || entry.transactionDate <= to),
    );
    const offset = cursor === "opaque-journey-cursor" ? 2 : 0;
    await route.fulfill({
      json: {
        items: filtered.slice(offset, offset + 2),
        nextCursor:
          filtered.length > offset + 2 ? "opaque-journey-cursor" : null,
      },
    });
  });
  await page.route("**/api/finance/ledgers/*/transactions/*", async (route) => {
    const id = new URL(route.request().url()).pathname.split("/").at(-1);
    const index = entries.findIndex((entry) => entry.id === id);
    if (index < 0) {
      await route.fulfill({ json: { detail: "Not found" }, status: 404 });
    } else if (route.request().method() === "DELETE") {
      entries.splice(index, 1);
      await route.fulfill({ status: 204 });
    } else if (route.request().method() === "PUT") {
      const body = route.request().postDataJSON() as { note: string };
      entries[index] = FinanceTransactionResponse.parse({
        ...entries[index],
        note: body.note,
      });
      await route.fulfill({ json: entries[index] });
    } else await route.fulfill({ json: entries[index] });
  });

  await page.goto("/finance/overview");
  await expect(
    page.getByRole("heading", { name: "Create your first Ledger" }),
  ).toBeVisible();
  await page.getByRole("textbox", { name: "Ledger name" }).fill("Personal");
  await page.getByRole("button", { name: "Create Ledger" }).click();
  await expect(page).toHaveURL(new RegExp(`ledger=${financeLedgers[0]!.id}`));
  await page.getByRole("link", { name: "Accounts", exact: true }).click();
  for (const account of [financeAccounts[0]!, financeAccounts[2]!]) {
    await page.getByRole("button", { name: "Create account" }).click();
    const dialog = page.getByRole("dialog", { name: "Create account" });
    await dialog
      .getByRole("textbox", { name: "Account name" })
      .fill(account.name);
    await dialog
      .getByRole("textbox", { name: "Opening balance" })
      .fill(account.openingBalance.amount);
    await dialog
      .getByLabel("Tracking start date")
      .fill(account.trackingStartDate);
    await dialog.getByRole("button", { name: "Create account" }).click();
    await expect(dialog).not.toBeVisible();
  }
  await page.getByRole("link", { name: "Categories", exact: true }).click();
  await page.getByRole("button", { name: "Create category" }).click();
  const categoryDialog = page.getByRole("dialog", { name: "Create category" });
  await categoryDialog
    .getByRole("textbox", { name: "Category name" })
    .fill("Food");
  await categoryDialog.getByRole("button", { name: "Create category" }).click();
  await expect(categoryDialog).not.toBeVisible();

  await page.getByRole("link", { name: "Transactions", exact: true }).click();
  const transactions = page.getByRole("region", {
    exact: true,
    name: "Transactions",
  });
  await expect(
    page.getByRole("heading", { name: "尚无 Transaction" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "记录 Transaction", exact: true }),
  ).toHaveCount(2);
  const record = transactions
    .getByRole("group", { name: "Transaction 历史操作" })
    .getByRole("button", { name: "记录 Transaction", exact: true });
  for (const [kind, amount, date, note] of [
    ["支出", "12.99", "2026-08-16", "Cafe"],
    ["收入", "40.00", "2026-08-15", "Pay"],
  ] as const) {
    const dialogName = `记录${kind}`;
    await record.click();
    await page.getByRole("menuitem", { name: kind }).click();
    const dialog = page.getByRole("dialog", {
      name: dialogName,
    });
    if (kind === "收入")
      await expectNoAccessibilityViolations(page, dialog, testInfo);
    await dialog.getByRole("textbox", { name: "金额" }).fill(amount);
    await dialog.getByLabel("Transaction 日期").fill(date);
    await dialog.getByRole("textbox", { name: "备注" }).fill(note);
    if (kind === "支出")
      await dialog
        .getByRole("combobox", { name: "Category" })
        .selectOption(financeCategories[0]!.id);
    await dialog.getByRole("button", { name: dialogName }).click();
    await expect(dialog).not.toBeVisible();
  }
  await record.click();
  await page.getByRole("menuitem", { name: "Internal Transfer" }).click();
  const transferDialog = page.getByRole("dialog", {
    name: "记录 Internal Transfer",
  });
  await expectNoAccessibilityViolations(page, transferDialog, testInfo);
  await transferDialog
    .getByRole("combobox", { name: "转入 Account" })
    .selectOption(financeAccounts[2]!.id);
  await transferDialog.getByRole("textbox", { name: "金额" }).fill("5.00");
  await transferDialog.getByLabel("Transaction 日期").fill("2026-08-14");
  await transferDialog
    .getByRole("button", { name: "记录 Internal Transfer" })
    .click();
  await expect(transferDialog).not.toBeVisible();
  await record.click();
  await page.getByRole("menuitem", { name: "Balance Adjustment" }).click();
  const adjustmentDialog = page.getByRole("dialog", {
    name: "记录 Balance Adjustment",
  });
  await adjustmentDialog.getByLabel("Transaction 日期").fill("2026-08-13");
  await adjustmentDialog
    .getByRole("textbox", { name: "目标余额" })
    .fill("18421.35");
  await adjustmentDialog.getByRole("textbox", { name: "备注" }).fill("Counted");
  await adjustmentDialog
    .getByRole("button", { name: "记录 Balance Adjustment" })
    .click();
  await expect(adjustmentDialog).not.toBeVisible();
  expect(submitted).toHaveLength(4);
  await expect(
    transactions.getByRole("row", { name: /Transaction ID/ }),
  ).toHaveCount(2);
  await transactions.getByRole("button", { name: "加载更多" }).click();
  await expect(
    transactions.getByRole("row", { name: /Transaction ID/ }),
  ).toHaveCount(4);
  for (const kind of [
    "支出",
    "收入",
    "Internal Transfer",
    "Balance Adjustment",
  ]) {
    await expect(
      transactions.getByRole("row", {
        name: new RegExp(`^${kind}，2026-08-1[3-6]，Transaction ID `),
      }),
    ).toBeVisible();
  }
  await expectNoAccessibilityViolations(page, transactions, testInfo);

  await transactions
    .getByRole("row", { name: /^支出，2026-08-16/ })
    .getByRole("link", { name: /^查看/ })
    .click();
  await expect(page).toHaveURL(new RegExp(`/transactions/${expense.id}`));
  await page.getByRole("button", { name: /^编辑：支出/ }).click();
  const editDialog = page.getByRole("dialog", { name: "编辑支出" });
  await editDialog.getByRole("textbox", { name: "备注" }).fill("Cafe revised");
  await editDialog.getByRole("button", { name: "保存更改" }).click();
  await expect(editDialog).not.toBeVisible();
  await expect(page.getByRole("article")).toContainText("Cafe revised");
  await page.reload();
  await expect(page.getByRole("article")).toContainText("Cafe revised");
  await page.getByRole("button", { name: /^删除：/ }).click();
  const confirmation = page.getByRole("alertdialog", {
    name: "删除 Transaction？",
  });
  await expect(
    confirmation.getByRole("button", { name: "取消" }),
  ).toBeFocused();
  await confirmation.getByRole("button", { name: "删除 Transaction" }).click();
  await expect(page).toHaveURL(
    new RegExp(`/finance/transactions\\?ledger=${financeLedgers[0]!.id}`),
  );
  await expect(transactions.getByRole("row", { name: /^支出，/ })).toHaveCount(
    0,
  );
  await expect(page.getByRole("status", { name: "删除结果" })).toHaveText(
    "已删除 Transaction。",
  );
  await expect(
    page.getByRole("heading", { name: "Transactions", level: 1 }),
  ).toBeFocused();
  await expect(
    page.getByRole("heading", { name: "Transactions", level: 1 }),
  ).toHaveAccessibleDescription("已删除 Transaction。");

  await page.getByRole("link", { name: "Overview", exact: true }).click();
  await page.goto(
    `/finance/overview?ledger=${financeLedgers[0]!.id}&month=2026-08&date=2026-08-15`,
  );
  await expect(page.getByRole("region", { name: "当日明细" })).toContainText(
    "40.00 CNY",
  );
  await page.getByRole("button", { name: "Personal" }).click();
  await page.getByRole("menuitem", { name: "Create Ledger" }).click();
  const ledgerDialog = page.getByRole("dialog", { name: "Create Ledger" });
  await expectNoAccessibilityViolations(page, ledgerDialog, testInfo);
  await ledgerDialog
    .getByRole("textbox", { name: "Ledger name" })
    .fill("Projects");
  await ledgerDialog
    .getByRole("button", { name: "Create", exact: true })
    .click();
  await expect(page).toHaveURL(new RegExp(`ledger=${secondLedger.id}`));
  await expect(
    page.getByRole("region", { name: "Account 余额" }),
  ).toContainText("此 Ledger 尚无 Account");
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`ledger=${financeLedgers[0]!.id}`));
  await page.goForward();
  await expect(page).toHaveURL(new RegExp(`ledger=${secondLedger.id}`));
  await page.reload();
  await expect(page.getByRole("button", { name: "Projects" })).toBeVisible();
  await page.getByRole("button", { name: "Projects" }).click();
  await page.getByRole("menuitem", { name: "Personal" }).click();
  await expect(page).toHaveURL(new RegExp(`ledger=${financeLedgers[0]!.id}`));
  for (const width of [1024, 1280, 1440]) {
    await page.setViewportSize({ height: 900, width });
    for (const destination of [
      "Overview",
      "Transactions",
      "Accounts",
      "Categories",
    ]) {
      await page.getByRole("link", { name: destination, exact: true }).click();
      await expect(
        page.getByRole("region", { name: destination, exact: true }),
      ).toBeVisible();
      expect(
        await page.evaluate<boolean>(
          "document.documentElement.scrollWidth <= document.documentElement.clientWidth",
        ),
      ).toBe(true);
    }
  }
  expect(
    await page.evaluate<boolean>(
      "document.documentElement.scrollWidth <= document.documentElement.clientWidth",
    ),
  ).toBe(true);
  expect(missingResources).toEqual([]);
  expectNoBrowserErrors(errors);
});
