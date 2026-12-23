import { expect, test } from "@playwright/test";

import {
  AccountResponse,
  AdjustmentSubmissionReceipt,
  BalanceAdjustmentContextResponse,
  FinanceTransactionResponse,
} from "../src/api/generated/schemas/index.ts";
import { createdTransactionReceipt } from "../src/test/submission-fixtures.ts";

import {
  collectBrowserErrors,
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
  financeTransactionPages,
  longTransactionAccountName,
  mockOverviewDetails,
} from "./support/finance-fixtures.ts";

test.beforeEach(async ({ page }) => {
  await mockCurrentUser(page);
});

test("replaces an archived Account Adjustment in an accessible narrow dialog", async ({
  page,
}, testInfo) => {
  const errors = collectBrowserErrors(page);
  const original = financeTransactionPages[1]!.items[1]!;
  if (original.kind !== "balanceAdjustment")
    throw new Error("Expected an Adjustment fixture");
  const archivedAccount = AccountResponse.parse({
    ...financeAccounts[1]!,
    name: longTransactionAccountName,
  });
  const adjustment = FinanceTransactionResponse.parse({
    ...original,
    account: {
      id: archivedAccount.id,
      name: archivedAccount.name,
      status: "archived",
    },
    correctionDelta: { amount: "-27.00", currency: "USD" },
  });
  if (adjustment.kind !== "balanceAdjustment")
    throw new Error("Expected an Adjustment");
  const updated = FinanceTransactionResponse.parse({
    ...adjustment,
    correctionDelta: { amount: "1.00", currency: "USD" },
  });
  if (updated.kind !== "balanceAdjustment")
    throw new Error("Expected an updated Adjustment");
  let current = adjustment;
  await page.setViewportSize({ height: 812, width: 375 });
  await page.route("**/api/finance/ledgers", async (route) => {
    await route.fulfill({ json: financeLedgers });
  });
  await page.route("**/api/finance/ledgers/*/accounts", async (route) => {
    await route.fulfill({ json: [archivedAccount, financeAccounts[0]!] });
  });
  await page.route("**/api/finance/currencies", async (route) => {
    await route.fulfill({ json: financeCurrencies });
  });
  await page.route("**/api/finance/ledgers/*/transactions/*", async (route) => {
    await route.fulfill({ json: current });
  });
  await page.route(
    "**/api/finance/ledgers/*/accounts/*/balance-adjustment-context**",
    async (route) => {
      const url = new URL(route.request().url());
      expect(url.searchParams.get("replacingTransactionId")).toBe(
        adjustment.id,
      );
      expect(url.searchParams.get("transactionDate")).toBe(
        adjustment.transactionDate,
      );
      await route.fulfill({
        json: BalanceAdjustmentContextResponse.parse({
          account: adjustment.account,
          accountNature: "liability",
          derivedComparisonBalance: {
            amount: "9007199254740993.25",
            currency: "USD",
          },
          transactionDate: adjustment.transactionDate,
        }),
      });
    },
  );
  await page.route(
    "**/api/finance/ledgers/*/balance-adjustments/*",
    async (route) => {
      const body = route.request().postDataJSON();
      expect(body).toMatchObject({
        accountId: archivedAccount.id,
        expectedAccountNature: "liability",
        expectedDerivedBalance: {
          amount: "9007199254740993.25",
          currency: "USD",
        },
        targetBalance: { amount: "9007199254740994.25", currency: "USD" },
      });
      current = updated;
      await route.fulfill({
        json: { outcome: "updated", transaction: updated },
      });
    },
  );

  await page.goto(
    `/finance/transactions/${adjustment.id}?ledger=${financeLedgers[0]!.id}`,
  );
  await page.getByRole("button", { name: /^编辑：Balance Adjustment/ }).click();
  const dialog = page.getByRole("dialog", { name: "编辑 Balance Adjustment" });
  await expect(dialog.getByRole("combobox", { name: "Account" })).toHaveValue(
    archivedAccount.id,
  );
  await expect(dialog.getByRole("option", { name: /已归档/ })).toBeAttached();
  await expect(dialog.getByText("9,007,199,254,740,993.25 USD")).toBeVisible();
  await dialog
    .getByRole("textbox", { name: "目标余额" })
    .fill("9007199254740994.25");
  await expect(dialog.getByText("+1.00 USD")).toBeVisible();
  expect(
    await dialog.evaluate(
      (element) => element.scrollWidth <= element.clientWidth,
    ),
  ).toBe(true);
  expect(
    await dialog.evaluate((element) => {
      const bounds = element.getBoundingClientRect();
      return (
        bounds.left >= 0 &&
        bounds.right <= element.ownerDocument.documentElement.clientWidth
      );
    }),
  ).toBe(true);
  await expectNoAccessibilityViolations(page, dialog, testInfo);
  await dialog.getByRole("button", { name: "保存调整" }).click();
  await expect(
    page.getByRole("region", { name: "Transactions" }).getByRole("status"),
  ).toContainText("已更新Balance Adjustment。");
  expectNoBrowserErrors(errors);
});

test("keeps an Adjustment draft and exact context through a browser conflict", async ({
  page,
}, testInfo) => {
  const errors = collectBrowserErrors(page);
  await page.setViewportSize({ height: 900, width: 1024 });
  const submitted: unknown[] = [];
  let contextReads = 0;
  await page.route("**/api/finance/ledgers", async (route) => {
    await route.fulfill({ json: financeLedgers });
  });
  await page.route("**/api/finance/currencies", async (route) => {
    await route.fulfill({ json: financeCurrencies });
  });
  await page.route("**/api/finance/ledgers/*/accounts", async (route) => {
    await route.fulfill({ json: [financeAccounts[0]] });
  });
  await page.route("**/api/finance/ledgers/*/categories", async (route) => {
    await route.fulfill({ json: financeCategories });
  });
  await page.route("**/api/finance/ledgers/*/transactions?*", async (route) => {
    await route.fulfill({ json: { items: [], nextCursor: null } });
  });
  await page.route(
    "**/api/finance/ledgers/*/accounts/*/balance-adjustment-context**",
    async (route) => {
      contextReads += 1;
      await route.fulfill({
        json: BalanceAdjustmentContextResponse.parse({
          account: {
            id: financeAccounts[0]!.id,
            name: financeAccounts[0]!.name,
            status: "active",
          },
          accountNature: "asset",
          derivedComparisonBalance: {
            amount: contextReads === 1 ? "20.00" : "27.50",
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
      if (submitted.length === 1) {
        await route.fulfill({
          json: {
            code: "account_balance_changed",
            detail: "Authoritative context changed.",
            status: 409,
            title: "Conflict",
            type: "about:blank",
            submissionReceipt: AdjustmentSubmissionReceipt.parse({
              ...createdTransactionReceipt(
                route.request().headers()["idempotency-key"]!,
                financeLedgers[0]!.id,
                financeLedgers[0]!.id,
              ),
              operation: "createBalanceAdjustment",
              outcome: {
                kind: "rejected",
                problem: {
                  code: "account_balance_changed",
                  detail: "Authoritative context changed.",
                  status: 409,
                  title: "Conflict",
                  type: "about:blank",
                },
              },
            }),
          },
          status: 409,
        });
      } else {
        await route.fulfill({
          json: AdjustmentSubmissionReceipt.parse({
            ...createdTransactionReceipt(
              route.request().headers()["idempotency-key"]!,
              financeLedgers[0]!.id,
              financeLedgers[0]!.id,
            ),
            operation: "createBalanceAdjustment",
            outcome: { kind: "noChange" },
          }),
        });
      }
    },
  );
  await page.goto(`/finance/transactions?ledger=${financeLedgers[0]!.id}`);
  await page
    .getByRole("group", { name: "Transaction 历史操作" })
    .getByRole("button", { name: "记录 Transaction", exact: true })
    .click();
  await page.getByRole("menuitem", { name: "Balance Adjustment" }).click();
  const dialog = page.getByRole("dialog", {
    name: "记录 Balance Adjustment",
  });
  const target = dialog.getByRole("textbox", { name: "目标余额" });
  const note = dialog.getByRole("textbox", { name: "备注" });
  await target.fill("25.00");
  await note.fill("Counted independently");
  await expect(dialog.getByText("+5.00 CNY")).toBeVisible();
  await dialog.getByRole("button", { name: "记录 Balance Adjustment" }).click();
  const conflict = dialog.getByRole("alert");
  await expect(conflict).toContainText("余额已变化");
  await expect(conflict).toContainText(
    "推导比较余额已从 20.00 CNY 变为 27.50 CNY。",
  );
  await expect(dialog.getByText("-2.50 CNY")).toBeVisible();
  await expect(target).toHaveValue("25.00");
  await expect(note).toHaveValue("Counted independently");
  expect(submitted).toHaveLength(1);
  await expectNoAccessibilityViolations(page, dialog, testInfo);
  await dialog.getByRole("button", { name: "记录 Balance Adjustment" }).click();
  await expect(dialog).not.toBeVisible();
  expect(submitted).toEqual([
    expect.objectContaining({
      expectedDerivedBalance: { amount: "20.00", currency: "CNY" },
      targetBalance: { amount: "25.00", currency: "CNY" },
    }),
    expect.objectContaining({
      expectedDerivedBalance: { amount: "27.50", currency: "CNY" },
      targetBalance: { amount: "25.00", currency: "CNY" },
    }),
  ]);
  expect(errors.pageErrors).toEqual([]);
  expect(errors.consoleErrors).toEqual([
    expect.stringMatching(/Failed to load resource:.*409/),
  ]);
});

test("keeps history usable after a database error and handles a removed detail", async ({
  page,
}, testInfo) => {
  test.setTimeout(75_000);
  const errors = collectBrowserErrors(page);
  await enableFastQueryRetries(page);
  let allowNextPage = false;
  let failedPageRequests = 0;
  await page.setViewportSize({ height: 900, width: 1024 });
  await page.route("**/api/finance/ledgers", async (route) => {
    await route.fulfill({ json: financeLedgers });
  });
  await page.route("**/api/finance/currencies", async (route) => {
    await route.fulfill({ json: financeCurrencies });
  });
  await page.route("**/api/finance/ledgers/*/accounts", async (route) => {
    await route.fulfill({ json: financeAccounts });
  });
  await page.route("**/api/finance/ledgers/*/categories", async (route) => {
    await route.fulfill({ json: financeCategories });
  });
  await page.route("**/api/finance/ledgers/*/transactions?*", async (route) => {
    const cursor = new URL(route.request().url()).searchParams.get("cursor");
    if (cursor && !allowNextPage) {
      failedPageRequests += 1;
      await route.fulfill({
        json: {
          code: "database_unavailable",
          detail: "constraint internal secret 7fca",
          status: 503,
          title: "Service unavailable",
          type: "about:blank",
        },
        status: 503,
      });
    } else {
      await route.fulfill({
        json: cursor ? financeTransactionPages[1] : financeTransactionPages[0],
      });
    }
  });
  await page.route("**/api/finance/ledgers/*/transactions/*", async (route) => {
    await route.fulfill({
      json: {
        code: "finance_transaction_not_found",
        detail: "constraint internal secret 7fca",
        status: 404,
        title: "Not found",
        type: "about:blank",
      },
      status: 404,
    });
  });
  await page.goto(`/finance/transactions?ledger=${financeLedgers[0]!.id}`);
  const transactions = page.getByRole("region", {
    exact: true,
    name: "Transactions",
  });
  await expect(
    transactions.getByRole("row", { name: /Transaction ID/ }),
  ).toHaveCount(2);
  await transactions.getByRole("button", { name: "加载更多" }).click();
  const failure = transactions.getByRole("alert").filter({
    hasText: "无法加载更多 Transaction。",
  });
  await expect(failure).toContainText(
    "无法加载更多 Transaction。已加载的结果仍保留。",
    { timeout: 20_000 },
  );
  await expect(
    transactions.getByRole("row", { name: /Transaction ID/ }),
  ).toHaveCount(2);
  await expect(page.getByText("constraint internal secret 7fca")).toHaveCount(
    0,
  );
  await expectNoAccessibilityViolations(page, transactions, testInfo);
  allowNextPage = true;
  await transactions.getByRole("button", { name: "重试加载更多" }).click();
  await expect(
    transactions.getByRole("row", { name: /Transaction ID/ }),
  ).toHaveCount(4);
  await transactions
    .getByRole("row", { name: /^Balance Adjustment/ })
    .getByRole("link", { name: /^查看/ })
    .click();
  const unavailable = page.getByRole("heading", {
    name: "Transaction 不可用",
  });
  await expect(unavailable).toBeVisible();
  await expect(unavailable).toBeFocused();
  await expect(page.getByText("constraint internal secret 7fca")).toHaveCount(
    0,
  );
  await expectNoAccessibilityViolations(
    page,
    page.getByRole("region", { name: "Transactions" }),
    testInfo,
  );
  expect(failedPageRequests).toBeGreaterThan(0);
  expect(errors.pageErrors).toEqual([]);
  expect(errors.consoleErrors.length).toBeGreaterThanOrEqual(2);
  expect(
    errors.consoleErrors.filter(
      (message) => !/Failed to load resource:.*(503|404)/.test(message),
    ),
  ).toEqual([]);
});

test("does not resurrect detail after pending deletion across Back, Forward, and reload", async ({
  page,
}, testInfo) => {
  const errors = collectBrowserErrors(page);
  const transaction = financeTransactionPages[0]!.items[0]!;
  let deleted = false;
  let detailReads = 0;
  let deletes = 0;
  let releaseDelete!: () => void;
  const deleteResponse = new Promise<void>((resolve) => {
    releaseDelete = resolve;
  });
  await mockOverviewDetails(page);
  await page.route("**/api/finance/ledgers", async (route) => {
    await route.fulfill({ json: financeLedgers });
  });
  await page.route("**/api/finance/ledgers/*/transactions?*", async (route) => {
    await route.fulfill({
      json: { items: deleted ? [] : [transaction], nextCursor: null },
    });
  });
  await page.route(
    `**/api/finance/ledgers/*/transactions/${transaction.id}`,
    async (route) => {
      if (route.request().method() === "DELETE") {
        deletes += 1;
        await deleteResponse;
        deleted = true;
        await route.fulfill({ status: 204 });
        return;
      }
      detailReads += 1;
      if (!deleted) await route.fulfill({ json: transaction });
      else {
        await route.fulfill({ json: { detail: "Not found" }, status: 404 });
      }
    },
  );
  await page.goto(`/finance/transactions?ledger=${financeLedgers[0]!.id}`);
  await page.getByRole("link", { name: /^查看/ }).click();
  await page.getByRole("button", { name: /^删除：/ }).click();
  const deleteStarted = page.waitForRequest(
    (request) =>
      request.method() === "DELETE" && request.url().endsWith(transaction.id),
  );
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "删除 Transaction", exact: true })
    .click();
  await deleteStarted;
  await page.goBack();
  await expect(
    page.getByRole("row", {
      name: /^收入，2026-08-16，Transaction ID /,
    }),
  ).toBeVisible();
  const deletionConfirmed = page.waitForResponse(
    (response) =>
      response.request().method() === "DELETE" && response.status() === 204,
  );
  releaseDelete();
  await deletionConfirmed;
  await expect(
    page.getByRole("heading", { name: "尚无 Transaction" }),
  ).toBeVisible();
  expect(detailReads).toBe(1);

  await page.goForward();
  await expect(page.getByRole("button", { name: /^删除：/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^编辑：收入/ })).toHaveCount(
    0,
  );
  await expect(
    page.getByRole("heading", { name: "Transaction 明细", exact: true }),
  ).toHaveCount(0);
  const unavailable = page.getByRole("heading", {
    name: "Transaction 不可用",
  });
  await expect(unavailable).toBeVisible();
  await expect(unavailable).toBeFocused();
  await expect(unavailable).toHaveAccessibleDescription("已删除 Transaction。");
  await expect(page.getByRole("status")).toHaveText("已删除 Transaction。");
  await expect(page).toHaveURL(
    `/finance/transactions/${transaction.id}?ledger=${financeLedgers[0]!.id}`,
  );
  for (let navigation = 0; navigation < 2; navigation += 1) {
    await page.goBack();
    await expect(
      page.getByRole("heading", { name: "尚无 Transaction" }),
    ).toBeVisible();
    await page.goForward();
    await expect(unavailable).toBeFocused();
  }
  expect(detailReads).toBe(1);
  expect(deletes).toBe(1);
  await page.reload();
  await expect(unavailable).toBeVisible();
  await expect(unavailable).toBeFocused();
  await expect(page.getByRole("button", { name: /^删除：/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^编辑：收入/ })).toHaveCount(
    0,
  );
  expect(detailReads).toBe(2);
  await expectNoAccessibilityViolations(page, unavailable, testInfo);
  expect(errors.pageErrors).toEqual([]);
  expect(errors.consoleErrors).toEqual([
    expect.stringMatching(/Failed to load resource:.*404/),
  ]);
});

test("keeps ordinary Expense dialog and archived edit keyboard focus, locale boundaries and axe coverage", async ({
  page,
}, testInfo) => {
  const errors = collectBrowserErrors(page);
  const expense = financeTransactionPages[0]!.items[1]!;
  if (expense.kind !== "expense")
    throw new Error("Expected an archived Expense fixture");
  let posts = 0;
  let puts = 0;
  let savedNote = expense.note;
  const created = {
    account: {
      id: financeAccounts[0]!.id,
      name: financeAccounts[0]!.name,
      status: financeAccounts[0]!.status,
    },
    categoryAllocations: [
      {
        amount: { amount: "128.50", currency: "CNY" },
        category: {
          id: financeCategories[0]!.id,
          name: financeCategories[0]!.name,
          status: financeCategories[0]!.status,
        },
      },
    ],
    economicAmount: { amount: "128.50", currency: "CNY" },
    id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1",
    kind: "expense",
    ledgerId: financeLedgers[0]!.id,
    note: "团队午餐",
    transactionDate: "2026-12-13",
  };
  let items: unknown[] = [expense];
  await page.route("**/api/finance/ledgers", async (route) => {
    await route.fulfill({ json: financeLedgers });
  });
  await page.route("**/api/finance/currencies", async (route) => {
    await route.fulfill({ json: financeCurrencies });
  });
  await page.route("**/api/finance/ledgers/*/accounts", async (route) => {
    await route.fulfill({ json: financeAccounts });
  });
  await page.route("**/api/finance/ledgers/*/categories", async (route) => {
    await route.fulfill({ json: financeCategories });
  });
  await page.route("**/api/finance/ledgers/*/transactions*", async (route) => {
    if (route.request().method() === "POST") {
      posts += 1;
      items = [created, ...items];
      await route.fulfill({
        json: createdTransactionReceipt(
          route.request().headers()["idempotency-key"]!,
          financeLedgers[0]!.id,
          created.id,
        ),
        status: 201,
      });
      return;
    }
    await route.fulfill({ json: { items, nextCursor: null } });
  });
  await page.route("**/api/finance/ledgers/*/transactions/*", async (route) => {
    const id = new URL(route.request().url()).pathname.split("/").at(-1);
    if (route.request().method() === "PUT") {
      puts += 1;
      const body = route.request().postDataJSON() as { note: string };
      savedNote = body.note;
      await route.fulfill({ json: { ...expense, note: savedNote } });
      return;
    }
    await route.fulfill({
      json: id === created.id ? created : { ...expense, note: savedNote },
    });
  });

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`/finance/transactions?ledger=${financeLedgers[0]!.id}`);
  const trigger = page.getByRole("button", {
    name: "记录 Transaction",
    exact: true,
  });
  await expect(trigger).toBeEnabled();
  await trigger.focus();
  await page.keyboard.press("Enter");
  const menu = page.getByRole("menu");
  await expect(menu).toBeVisible();
  await expect(menu.getByRole("menuitem")).toHaveText([
    "支出",
    "收入",
    "Internal Transfer",
    "Balance Adjustment",
  ]);
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();

  await trigger.click();
  await menu.getByRole("menuitem", { name: "支出" }).click();
  const dialog = page.getByRole("dialog", { name: "记录支出" });
  await expect(dialog).toHaveAttribute("lang", "zh-CN");
  const amount = dialog.getByRole("textbox", { name: "金额" });
  await expect(amount).toBeFocused();
  await dialog.getByRole("button", { name: "记录支出" }).click();
  await expect(amount).toBeFocused();
  await expect(amount).toHaveAttribute("aria-invalid", "true");
  await amount.fill("128.50");
  await dialog
    .getByRole("combobox", { name: "Account" })
    .selectOption(financeAccounts[0]!.id);
  await dialog
    .getByRole("combobox", { name: "Category" })
    .selectOption(financeCategories[0]!.id);
  await dialog.getByLabel("Transaction 日期").fill("2026-12-13");
  await dialog.getByRole("textbox", { name: "备注" }).fill("团队午餐");
  await expectNoAccessibilityViolations(page, dialog, testInfo);
  await dialog.getByRole("button", { name: "记录支出" }).click();
  await expect(dialog).not.toBeVisible();
  expect(posts).toBe(1);
  await expect(page.locator('p[role="status"]')).toHaveText("已记录支出。");
  await expect(
    page.getByRole("row", {
      name: `支出，2026-12-13，Transaction ID ${created.id}`,
    }),
  ).toContainText("−128.50 CNY");

  await page.goto(
    `/finance/transactions/${expense.id}?ledger=${financeLedgers[0]!.id}`,
  );
  const editButton = page.getByRole("button", { name: /^编辑：支出/ });
  await editButton.focus();
  await page.keyboard.press("Enter");
  let editDialog = page.getByRole("dialog", { name: "编辑支出" });
  await expect(editDialog).toHaveAttribute("lang", "zh-CN");
  const account = editDialog.getByRole("combobox", { name: "Account" });
  await expect(account).toHaveValue(expense.account.id);
  await expect(
    account.getByRole("option", { name: "Travel card（已归档） · USD" }),
  ).toHaveCount(1);
  await expect(
    editDialog
      .getByRole("combobox", { name: "Category" })
      .getByRole("option", { name: "Subscriptions（已归档）" }),
  ).toHaveCount(1);
  await expectNoAccessibilityViolations(page, editDialog, testInfo);
  await page.keyboard.press("Escape");
  await expect(editDialog).not.toBeVisible();
  await expect(editButton).toBeFocused();

  await page.keyboard.press("Enter");
  editDialog = page.getByRole("dialog", { name: "编辑支出" });
  await editDialog
    .getByRole("textbox", { name: "备注" })
    .fill("历史记录已更正");
  await editDialog.getByRole("button", { name: "保存更改" }).click();
  await expect(editDialog).not.toBeVisible();
  await expect(editButton).toBeFocused();
  expect(puts).toBe(1);
  await expect(page.getByRole("article")).toContainText("历史记录已更正");
  expectNoBrowserErrors(errors);
});
