import { expect, test } from "@playwright/test";

import {
  AccountResponse,
  AdjustmentSubmissionReceipt,
  BalanceAdjustmentContextResponse,
  FinanceTransactionResponse,
  FinanceOverviewResponse,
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
  financeOverviewForMonth,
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

for (const scenario of [
  { detail: "success", status: 204 },
  { detail: "pending", status: 204 },
  { detail: "success", status: 404 },
] as const) {
  test(`keeps remounted detail terminal after ${scenario.status} with a ${scenario.detail} GET`, async ({
    page,
  }, testInfo) => {
    const errors = collectBrowserErrors(page);
    const transaction = financeTransactionPages[0]!.items[0]!;
    let deleted = false;
    let detailReads = 0;
    let deletes = 0;
    let releaseDelete!: () => void;
    let releaseDetail!: () => void;
    const deleteResponse = new Promise<void>((resolve) => {
      releaseDelete = resolve;
    });
    const detailResponse = new Promise<void>((resolve) => {
      releaseDetail = resolve;
    });
    await mockOverviewDetails(page);
    await page.route("**/api/finance/ledgers", async (route) => {
      await route.fulfill({ json: financeLedgers });
    });
    await page.route(
      "**/api/finance/ledgers/*/transactions?*",
      async (route) => {
        await route.fulfill({
          json: { items: deleted ? [] : [transaction], nextCursor: null },
        });
      },
    );
    await page.route(
      `**/api/finance/ledgers/*/transactions/${transaction.id}`,
      async (route) => {
        if (route.request().method() === "DELETE") {
          deletes += 1;
          await deleteResponse;
          deleted = true;
          if (scenario.status === 204) await route.fulfill({ status: 204 });
          else
            await route.fulfill({
              status: 404,
              json: {
                type: "about:blank",
                title: "Not Found",
                status: 404,
                code: "finance_transaction_not_found",
                detail: "Transaction was already removed.",
              },
            });
          return;
        }
        detailReads += 1;
        if (detailReads === 2 && scenario.detail === "pending") {
          await detailResponse;
          if (route.request().failure()) return;
        }
        await route.fulfill({
          json: {
            ...transaction,
            note:
              detailReads === 1
                ? "Original projection"
                : "Remounted projection",
          },
        });
      },
    );
    const detailUrl = `/finance/transactions/${transaction.id}?ledger=${financeLedgers[0]!.id}`;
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
    const remountedRead = page.waitForRequest(
      (request) =>
        request.method() === "GET" && request.url().endsWith(transaction.id),
    );
    await page.goForward();
    await remountedRead;
    await expect(
      page.getByText(
        scenario.detail === "pending"
          ? "Original projection"
          : "Remounted projection",
        { exact: true },
      ),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: /^编辑：收入/ }),
    ).toBeEnabled();
    await expect(page.getByRole("button", { name: /^删除：/ })).toBeEnabled();
    expect(detailReads).toBe(2);
    const abortedRead =
      scenario.detail === "pending"
        ? page.waitForEvent("requestfailed", {
            predicate: (request) =>
              request.method() === "GET" &&
              request.url().endsWith(transaction.id),
          })
        : undefined;
    const deletionConfirmed = page.waitForResponse(
      (response) =>
        response.request().method() === "DELETE" &&
        response.status() === scenario.status,
    );
    releaseDelete();
    await deletionConfirmed;
    const unavailable = page.getByRole("heading", {
      name: "Transaction 不可用",
    });
    const completion =
      scenario.status === 204
        ? "已删除 Transaction。"
        : "此 Transaction 不可用，可能已被移除。";
    await expect(unavailable).toBeVisible();
    await expect(unavailable).toBeFocused();
    await expect(unavailable).toHaveAccessibleDescription(completion);
    await expect(page.getByRole("status")).toHaveText(completion);
    if (abortedRead) {
      expect((await abortedRead).failure()?.errorText).toContain("ERR_ABORTED");
      releaseDetail();
    }
    await expect(page.getByRole("button", { name: /^编辑：收入/ })).toHaveCount(
      0,
    );
    await expect(page.getByRole("button", { name: /^删除：/ })).toHaveCount(0);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByRole("alertdialog")).toHaveCount(0);
    await expect(
      page.getByText(/Original projection|Remounted projection/),
    ).toHaveCount(0);
    await expect(page).toHaveURL(detailUrl);
    for (let navigation = 0; navigation < 2; navigation += 1) {
      await page.goBack();
      await expect(
        page.getByRole("heading", { name: "尚无 Transaction" }),
      ).toBeVisible();
      await page.goForward();
      await expect(unavailable).toBeFocused();
      await expect(page).toHaveURL(detailUrl);
      await expect(page.getByRole("button", { name: /^删除：/ })).toHaveCount(
        0,
      );
    }
    expect(detailReads).toBe(2);
    expect(deletes).toBe(1);
    await expectNoAccessibilityViolations(page, unavailable, testInfo);
    expect(errors.pageErrors).toEqual([]);
    expect(errors.consoleErrors).toEqual(
      scenario.status === 404
        ? [expect.stringMatching(/Failed to load resource:.*404/)]
        : [],
    );
  });
}

test("restores Overview dialog invokers and announces detail deletion on return", async ({
  page,
}, testInfo) => {
  const errors = collectBrowserErrors(page);
  const transaction = financeTransactionPages[0]!.items[0]!;
  let deleted = false;
  let detailReads = 0;
  await page.setViewportSize({ height: 900, width: 1024 });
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
    "**/api/finance/ledgers/*/overview?month=*",
    async (route) => {
      const month = new URL(route.request().url()).searchParams.get("month")!;
      const total = { amount: deleted ? "0.00" : "8500.00", currency: "CNY" };
      const summary = {
        currency: "CNY",
        expense: { amount: "0.00", currency: "CNY" },
        income: total,
        net: total,
      };
      await route.fulfill({
        json: FinanceOverviewResponse.parse({
          ...financeOverviewForMonth(month),
          days: deleted
            ? []
            : [
                {
                  activityByCurrency: [{ ...summary, transactionCount: 1 }],
                  date: transaction.transactionDate,
                  transactionCount: 1,
                  transactionCountByKind: {
                    balanceAdjustment: 0,
                    expense: 0,
                    income: 1,
                    internalTransfer: 0,
                  },
                },
              ],
          monthSummaryByCurrency: [summary],
        }),
      });
    },
  );
  await page.route(
    "**/api/finance/ledgers/*/accounts/*/balance-adjustment-context**",
    async (route) => {
      await route.fulfill({
        json: BalanceAdjustmentContextResponse.parse({
          account: {
            id: financeAccounts[0]!.id,
            name: financeAccounts[0]!.name,
            status: "active",
          },
          accountNature: "asset",
          derivedComparisonBalance: financeAccounts[0]!.currentBalance,
          transactionDate: new URL(route.request().url()).searchParams.get(
            "transactionDate",
          ),
        }),
      });
    },
  );
  await page.route(
    `**/api/finance/ledgers/*/transactions/${transaction.id}`,
    async (route) => {
      if (route.request().method() === "DELETE") {
        deleted = true;
        await route.fulfill({ status: 204 });
      } else {
        detailReads += 1;
        await route.fulfill({ json: transaction });
      }
    },
  );
  await page.goto(
    `/finance/overview?ledger=${financeLedgers[0]!.id}&month=2026-08&date=2026-08-16`,
  );
  const invoker = page.getByRole("button", {
    name: "其他 Transaction 操作",
    exact: true,
  });
  await expect(invoker).toBeEnabled();
  for (const kind of ["Internal Transfer", "Balance Adjustment"] as const) {
    await invoker.press("Enter");
    await page.getByRole("menuitem", { name: kind, exact: true }).click();
    const transfer = kind === "Internal Transfer";
    const dialog = page.getByRole("dialog", {
      name: transfer ? "记录 Internal Transfer" : "记录 Balance Adjustment",
      exact: true,
    });
    await expect(
      dialog.getByLabel(transfer ? "Transaction 日期" : "Transaction 日期"),
    ).toHaveValue("2026-08-16");
    if (transfer)
      await dialog.getByRole("button", { name: "取消", exact: true }).click();
    else await dialog.press("Escape");
    await expect(dialog).not.toBeVisible();
    await expect(invoker).toBeFocused();
  }
  await page
    .getByRole("region", { name: "当日明细" })
    .getByRole("button", {
      name: `查看明细：收入，Transaction ID ${transaction.id}`,
      exact: true,
    })
    .click();
  await page.getByRole("button", { name: /^删除：/ }).click();
  const confirmation = page.getByRole("alertdialog", {
    name: "删除 Transaction？",
  });
  await confirmation
    .getByRole("button", { name: "删除 Transaction", exact: true })
    .click();
  await expect(page).toHaveURL(
    `/finance/overview?ledger=${financeLedgers[0]!.id}&month=2026-08&date=2026-08-16`,
  );
  await expect(page.getByRole("status", { name: "删除结果" })).toHaveText(
    "已删除 Transaction。",
  );
  const heading = page.getByRole("heading", { name: "Overview", level: 1 });
  await expect(heading).toBeFocused();
  await expect(heading).toHaveAccessibleDescription("已删除 Transaction。");
  await expect(page.getByRole("region", { name: "当日明细" })).toContainText(
    "此日期没有 Transaction",
  );
  expect(detailReads).toBe(1);
  await expectNoAccessibilityViolations(page, heading, testInfo);
  expectNoBrowserErrors(errors);
});
