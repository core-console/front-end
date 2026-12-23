import { expect, test } from "@playwright/test";

import { BalanceAdjustmentContextResponse } from "../src/api/generated/schemas/index.ts";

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
  financeTransactionPages,
  longReferenceTransactionPage,
  longTransactionAccount,
  longTransactionAccountName,
  longTransactionCategory,
  longTransactionCategoryName,
} from "./support/finance-fixtures.ts";

test.beforeEach(async ({ page }) => {
  await mockCurrentUser(page);
});

test("renders accessible responsive Finance Transactions with opaque pagination", async ({
  page,
}, testInfo) => {
  const errors = collectBrowserErrors(page);
  await page.setViewportSize({ height: 900, width: 1024 });
  await page.route("**/api/finance/ledgers", async (route) => {
    await route.fulfill({ json: financeLedgers });
  });
  await page.route("**/api/finance/ledgers/*/accounts", async (route) => {
    await route.fulfill({ json: financeAccounts });
  });
  await page.route(
    "**/api/finance/ledgers/*/accounts/*/balance-adjustment-context**",
    async (route) => {
      const transactionDate = new URL(route.request().url()).searchParams.get(
        "transactionDate",
      );
      await route.fulfill({
        json: BalanceAdjustmentContextResponse.parse({
          account: {
            id: financeAccounts[0]!.id,
            name: financeAccounts[0]!.name,
            status: financeAccounts[0]!.status,
          },
          accountNature: financeAccounts[0]!.nature,
          derivedComparisonBalance: financeAccounts[0]!.currentBalance,
          transactionDate,
        }),
      });
    },
  );
  await page.route("**/api/finance/ledgers/*/categories", async (route) => {
    await route.fulfill({ json: financeCategories });
  });
  await page.route("**/api/finance/currencies", async (route) => {
    await route.fulfill({ json: financeCurrencies });
  });
  await page.route("**/api/finance/ledgers/*/transactions**", async (route) => {
    const cursor = new URL(route.request().url()).searchParams.get("cursor");
    await route.fulfill({
      json:
        cursor === "opaque-browser-cursor"
          ? financeTransactionPages[1]
          : financeTransactionPages[0],
    });
  });
  await page.route("**/api/finance/ledgers/*/transactions/*", async (route) => {
    const id = route.request().url().split("/").at(-1);
    const transaction = financeTransactionPages[0]!.items.find(
      (item) => item.id === id,
    );
    await route.fulfill({ json: transaction, status: transaction ? 200 : 404 });
  });
  const transactions = page.getByRole("region", {
    exact: true,
    name: "Transactions",
  });

  await page.goto(
    `/finance/transactions?ledger=${financeLedgers[0]!.id}&uncategorized=true`,
  );

  await expect(
    transactions.getByRole("row", {
      name: /收入，2026-08-16，Transaction ID /,
    }),
  ).toBeVisible();
  await expect(
    transactions
      .getByRole("row", { name: /支出，2026-08-15，Transaction ID / })
      .getByText("自 Travel card（已归档）"),
  ).toBeVisible();
  expect(
    await page.evaluate<boolean>(
      "document.documentElement.scrollWidth <= document.documentElement.clientWidth",
    ),
  ).toBe(true);
  await expectNoAccessibilityViolations(page, transactions, testInfo);

  const expenseRow = transactions.getByRole("row", {
    name: /^支出，2026-08-15，Transaction ID /,
  });
  const editExpenseMenu = expenseRow.getByRole("button", {
    name: /^更多操作.*支出，2026-08-15/,
  });
  await editExpenseMenu.click();
  await page.getByRole("menuitem", { name: /^编辑.*支出，2026-08-15/ }).click();
  const editDialog = page.getByRole("dialog", { name: "编辑支出" });
  await expect(editDialog.getByLabel("Account")).toHaveValue(
    financeAccounts[1]!.id,
  );
  await expect(
    editDialog.getByRole("option", { name: /Travel card.*已归档/ }),
  ).toHaveCount(1);
  await expect(editDialog.getByLabel("金额")).toBeEditable();
  for (const width of [1024, 1440]) {
    await page.setViewportSize({ height: 900, width });
    expect(
      await editDialog.evaluate(
        (element) => element.scrollWidth <= element.clientWidth,
      ),
    ).toBe(true);
  }
  await expectNoAccessibilityViolations(page, editDialog, testInfo);
  await editDialog.press("Escape");
  await expect(editDialog).not.toBeVisible();
  await expect(editExpenseMenu).toBeFocused();
  await page.setViewportSize({ height: 900, width: 1024 });

  const recordTransaction = transactions
    .getByRole("group", { name: "Transaction 历史操作" })
    .getByRole("button", { name: "记录 Transaction", exact: true });
  await expect(recordTransaction).toBeEnabled();
  await recordTransaction.click();
  await page.getByRole("menuitem", { name: "支出" }).click();
  const expenseDialog = page.getByRole("dialog", { name: "记录支出" });
  await expect(expenseDialog.getByLabel("金额")).toBeEditable();
  await expect(expenseDialog.getByLabel("Transaction 日期")).toBeEditable();
  await expect(
    expenseDialog.getByRole("option", { name: /Travel card/ }),
  ).toHaveCount(0);
  await expect(
    expenseDialog.getByRole("option", { name: /Subscriptions/ }),
  ).toHaveCount(0);
  expect(
    await expenseDialog.evaluate(
      (element) => element.scrollWidth <= element.clientWidth,
    ),
  ).toBe(true);
  await expectNoAccessibilityViolations(page, expenseDialog, testInfo);
  await expenseDialog.press("Escape");
  await expect(expenseDialog).not.toBeVisible();
  await expect(recordTransaction).toBeFocused();

  await recordTransaction.click();
  await page.getByRole("menuitem", { name: "Internal Transfer" }).click();
  const transferDialog = page.getByRole("dialog", {
    name: "记录 Internal Transfer",
  });
  await expect(transferDialog.getByLabel("转出 Account")).toHaveValue(
    financeAccounts[0]!.id,
  );
  const transferDestination = transferDialog.getByLabel("转入 Account");
  await expect(transferDestination).toBeEditable();
  await expect(
    transferDestination.getByRole("option", { name: "Reserve cash · CNY" }),
  ).toHaveCount(1);
  await expect(
    transferDestination.getByRole("option", { name: /Operating cash/ }),
  ).toHaveCount(0);
  await expect(
    transferDestination.getByRole("option", { name: /Travel card/ }),
  ).toHaveCount(0);
  await expect(transferDialog.getByLabel("金额")).toHaveAccessibleDescription(
    "金额币种：CNY，由转出 Account 决定。",
  );
  expect(
    await transferDialog.evaluate(
      (element) => element.scrollWidth <= element.clientWidth,
    ),
  ).toBe(true);
  await expectNoAccessibilityViolations(page, transferDialog, testInfo);
  await transferDialog.press("Escape");
  await expect(transferDialog).not.toBeVisible();
  await expect(recordTransaction).toBeFocused();

  await recordTransaction.click();
  await page.getByRole("menuitem", { name: "Balance Adjustment" }).click();
  const adjustmentDialog = page.getByRole("dialog", {
    name: "记录 Balance Adjustment",
  });
  await expect(adjustmentDialog.getByLabel("Account")).toHaveValue(
    financeAccounts[0]!.id,
  );
  await expect(adjustmentDialog.getByText("18,420.35 CNY")).toBeVisible();
  await expect(adjustmentDialog.getByText("资产")).toBeVisible();
  await expect(
    adjustmentDialog.getByText(/目标余额指该日期结束时已知的实际/),
  ).toBeVisible();
  await adjustmentDialog.getByLabel("目标余额").fill("18421.35");
  await expect(adjustmentDialog.getByText("+1.00 CNY")).toBeVisible();
  expect(
    await adjustmentDialog.evaluate(
      (element) => element.scrollWidth <= element.clientWidth,
    ),
  ).toBe(true);
  await expectNoAccessibilityViolations(page, adjustmentDialog, testInfo);
  await adjustmentDialog.press("Escape");
  await expect(adjustmentDialog).not.toBeVisible();
  await expect(recordTransaction).toBeFocused();

  await transactions.getByRole("button", { name: "加载更多" }).click();
  await expect(
    transactions.getByRole("row", {
      name: /^Balance Adjustment，2026-08-13，Transaction ID /,
    }),
  ).toBeVisible();
  await expect(transactions.getByRole("status")).toContainText(
    "新增 2 笔，已加载 4 笔。",
  );

  await transactions
    .getByRole("combobox", { name: "类型" })
    .selectOption("expense");
  await expect(page).not.toHaveURL(/kind=expense/);
  await transactions.getByRole("button", { name: "应用" }).click();
  await expect(page).toHaveURL(/kind=expense/);
  expectNoBrowserErrors(errors);
});

test("fits Transaction history and long references at desktop widths without horizontal scroll", async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000);
  const errors = collectBrowserErrors(page);

  await test.step("Transaction history", async () => {
    await page.setViewportSize({ height: 1024, width: 1024 });
    await page.route("**/api/finance/ledgers", (route) =>
      route.fulfill({ json: financeLedgers }),
    );
    await page.route("**/api/finance/currencies", (route) =>
      route.fulfill({ json: financeCurrencies }),
    );
    await page.route("**/api/finance/ledgers/*/accounts", (route) =>
      route.fulfill({ json: financeAccounts }),
    );
    await page.route("**/api/finance/ledgers/*/categories", (route) =>
      route.fulfill({ json: financeCategories }),
    );
    await page.route("**/api/finance/ledgers/*/transactions?*", (route) =>
      route.fulfill({
        json: {
          items: financeTransactionPages.flatMap((history) => history.items),
          nextCursor: null,
        },
      }),
    );
    await page.route("**/api/finance/ledgers/*/transactions/*", (route) =>
      route.fulfill({
        json: financeTransactionPages
          .flatMap((history) => history.items)
          .find((transaction) =>
            route.request().url().endsWith(transaction.id),
          ),
      }),
    );
    const transactions = page.getByRole("region", {
      exact: true,
      name: "Transactions",
    });
    const table = transactions.getByRole("table", {
      name: /Transaction 流水/,
    });
    const rows = table.getByRole("row", { name: /Transaction ID/ });
    await page.goto(`/finance/transactions?ledger=${financeLedgers[0]!.id}`);
    await expect(rows).toHaveCount(4);
    await expect(table.locator("thead th")).toHaveText([
      "日期",
      "类型",
      "Account",
      "Category",
      "备注",
      "金额",
      "操作",
    ]);

    for (const state of [
      { collapsed: false, width: 1024 },
      { collapsed: true, width: 1024 },
      { collapsed: false, width: 1440 },
    ] as const) {
      await page.setViewportSize({ height: 1024, width: state.width });
      if (state.collapsed) {
        await page.getByRole("button", { name: "收起侧边栏" }).click();
      }
      await expect(page.getByRole("complementary")).toHaveCSS(
        "width",
        state.collapsed ? "56px" : "240px",
      );
      await expectNoAccessibilityViolations(page, transactions, testInfo);
      // At the same viewport width, the collapsed shell may reveal more columns;
      // every visible layout must still fit without horizontal scrolling.
      for (const row of await rows.all()) {
        const bounds = await row.boundingBox();
        expect(bounds).not.toBeNull();
        expect(bounds!.height).toBeLessThanOrEqual(144);
        expect(
          await row.evaluate((element) => {
            const bounds = element.getBoundingClientRect();
            return [...element.children].every((child) => {
              if (!child.checkVisibility()) return true;
              const childBounds = child.getBoundingClientRect();
              return (
                childBounds.left >= bounds.left &&
                childBounds.right <= bounds.right
              );
            });
          }),
        ).toBe(true);
        const view = row.getByRole("link", { name: /^查看/ });
        const more = row.getByRole("button", { name: /^更多操作/ });
        const viewBounds = (await view.boundingBox())!;
        const moreBounds = (await more.boundingBox())!;
        expect(moreBounds.y).toBe(viewBounds.y);
        expect(moreBounds.x).toBeGreaterThanOrEqual(
          viewBounds.x + viewBounds.width,
        );
        expect(moreBounds.x + moreBounds.width).toBeLessThanOrEqual(
          bounds!.x + bounds!.width,
        );
      }
      const firstRow = rows.first();
      expect(firstRow).toContainText("2026-08-16");
      expect(firstRow).toContainText("收入");
      const amountCell = firstRow.locator("td").filter({
        hasText: "+8,500.00 CNY",
      });
      await expect(amountCell).toHaveCSS("text-align", "right");
      await expect(firstRow).toContainText("+8,500.00 CNY");
      await expect(firstRow).toContainText("未分类");
      await expect(
        transactions.getByText("自 Travel card（已归档）", { exact: true }),
      ).toBeVisible();
      await expect(
        transactions.getByText("转出 Old wallet（已归档）", {
          exact: true,
        }),
      ).toBeVisible();
      await expect(
        transactions.getByText("转入 Operating cash", { exact: true }),
      ).toBeVisible();
      await expect(
        transactions.getByText("-27.00 CNY", { exact: true }),
      ).toBeVisible();
      const view = firstRow.getByRole("link", { name: /^查看/ });
      await view.focus();
      await page.keyboard.press("Tab");
      const more = firstRow.getByRole("button", { name: /^更多操作/ });
      await expect(more).toBeFocused();
      await more.press("Enter");
      const edit = page.getByRole("menuitem", { name: /^编辑/ }).first();
      await expect(edit).toBeFocused();
      await edit.press("Enter");
      const editDialog = page.getByRole("dialog", {
        name: "编辑收入",
        exact: true,
      });
      await expect(editDialog).toBeVisible();
      await editDialog.press("Escape");
      await expect(more).toBeFocused();
      await more.press("Enter");
      const remove = page.getByRole("menuitem", { name: /^删除/ }).first();
      await remove.press("Enter");
      const confirmation = page.getByRole("alertdialog", {
        name: "删除 Transaction？",
      });
      await expect(
        confirmation.getByRole("button", { name: "取消" }),
      ).toBeFocused();
      await confirmation.press("Escape");
      await expect(more).toBeFocused();
      expect(
        await page.evaluate(
          () =>
            document.documentElement.scrollWidth <=
            document.documentElement.clientWidth,
        ),
      ).toBe(true);
      if (state.collapsed) {
        await page.getByRole("button", { name: "展开侧边栏" }).click();
        await expect(page.getByRole("complementary")).toHaveCSS(
          "width",
          "240px",
        );
      }
    }
  });

  await test.step("Long Transaction references", async () => {
    await page.setViewportSize({ height: 900, width: 1024 });
    await page.route("**/api/finance/ledgers/*/accounts", (route) =>
      route.fulfill({ json: [longTransactionAccount] }),
    );
    await page.route("**/api/finance/ledgers/*/categories", (route) =>
      route.fulfill({ json: [longTransactionCategory] }),
    );
    await page.route(
      "**/api/finance/ledgers/*/transactions**",
      async (route) => {
        await route.fulfill({ json: longReferenceTransactionPage });
      },
    );
    const transactions = page.getByRole("region", {
      exact: true,
      name: "Transactions",
    });

    await page.goto(
      `/finance/transactions?ledger=${financeLedgers[0]!.id}&account_id=${longTransactionAccount.id}&category_id=${longTransactionCategory.id}`,
    );

    const appliedFilters = transactions.getByRole("group", {
      name: "已应用筛选",
    });
    await expect(appliedFilters).toContainText(
      `已应用筛选：Account ${longTransactionAccountName} · Category ${longTransactionCategoryName}`,
    );
    const transaction = transactions.getByRole("row", {
      name: /^收入，2026-08-16，Transaction ID /,
    });
    const accountReference = transaction.getByText(
      `计入 ${longTransactionAccountName}`,
      { exact: true },
    );

    await expect(appliedFilters).toBeVisible();
    await expect(accountReference).toBeVisible();
    await expect(transaction).toContainText(longTransactionCategoryName);
    for (const state of [
      { collapsed: false, width: 1024 },
      { collapsed: true, width: 1024 },
      { collapsed: false, width: 1440 },
    ] as const) {
      await page.setViewportSize({ height: 900, width: state.width });
      if (state.collapsed) {
        await page.getByRole("button", { name: "收起侧边栏" }).click();
        await expect(page.getByRole("complementary")).toHaveCSS(
          "width",
          "56px",
        );
      }
      for (const reference of [appliedFilters, accountReference]) {
        expect(
          await reference.evaluate(
            (element) => element.scrollWidth <= element.clientWidth,
          ),
        ).toBe(true);
      }
      expect(
        await transaction.evaluate((element) => {
          const row = element.getBoundingClientRect();
          return [...element.querySelectorAll("a, button")].every((action) => {
            const bounds = action.getBoundingClientRect();
            return bounds.left >= row.left && bounds.right <= row.right;
          });
        }),
      ).toBe(true);
      expect(
        await page.evaluate<boolean>(
          "document.documentElement.scrollWidth <= document.documentElement.clientWidth",
        ),
      ).toBe(true);
      if (state.collapsed) {
        await page.getByRole("button", { name: "展开侧边栏" }).click();
        await expect(page.getByRole("complementary")).toHaveCSS(
          "width",
          "240px",
        );
      }
    }
  });

  expectNoBrowserErrors(errors);
});

test("shows accessible Transaction detail and delete confirmation from narrow to desktop", async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000);
  const errors = collectBrowserErrors(page);
  const expense = financeTransactionPages[0]!.items[1]!;

  await test.step("Desktop detail", async () => {
    await page.route("**/api/finance/ledgers", async (route) => {
      await route.fulfill({ json: financeLedgers });
    });
    await page.route("**/api/finance/ledgers/*/accounts", async (route) => {
      await route.fulfill({ json: financeAccounts });
    });
    await page.route("**/api/finance/ledgers/*/categories", async (route) => {
      await route.fulfill({ json: financeCategories });
    });
    await page.route("**/api/finance/currencies", async (route) => {
      await route.fulfill({ json: financeCurrencies });
    });
    await page.route(
      "**/api/finance/ledgers/*/transactions**",
      async (route) => {
        await route.fulfill({ json: financeTransactionPages[0] });
      },
    );
    await page.route(
      "**/api/finance/ledgers/*/transactions/*",
      async (route) => {
        await route.fulfill({ json: expense });
      },
    );

    for (const viewportWidth of [1024, 1440]) {
      await page.setViewportSize({ height: 900, width: viewportWidth });
      await page.goto(
        `/finance/transactions/${expense.id}?ledger=${financeLedgers[0]!.id}`,
      );
      await expect(
        page.getByRole("heading", { name: "Transaction 明细" }),
      ).toBeVisible();
      await expect(
        page
          .getByRole("heading", { name: "Transaction 明细" })
          .locator('[lang="en"]'),
      ).toHaveText("Transaction");
      await expect(
        page.getByRole("button", {
          name: `编辑：支出，Transaction ID ${expense.id}`,
        }),
      ).toBeVisible();
      await expect(
        page.getByRole("button", {
          name: `删除：支出，Transaction ID ${expense.id}`,
        }),
      ).toBeVisible();
      await expect(page.getByText("Travel card（已归档）")).toBeVisible();
      await expect(page.getByText("Subscriptions（已归档）")).toBeVisible();
      expect(
        await page.evaluate<boolean>(
          "document.documentElement.scrollWidth <= document.documentElement.clientWidth",
        ),
      ).toBe(true);
      await expectNoAccessibilityViolations(
        page,
        page.getByRole("region", { name: "Transactions" }),
        testInfo,
      );

      await page.getByRole("button", { name: /^删除：/ }).click();
      const confirmation = page.getByRole("alertdialog", {
        name: "删除 Transaction？",
      });
      await expect(
        confirmation.getByRole("button", { name: "取消" }),
      ).toBeFocused();
      await expect(confirmation).toContainText(
        "删除会立即改变相关 Account 余额与统计，且无法撤销或恢复。",
      );
      await expectNoAccessibilityViolations(page, confirmation, testInfo);
      await confirmation.getByRole("button", { name: "取消" }).click();
      await expect(confirmation).not.toBeVisible();
      await page.getByRole("link", { name: "返回 Transactions" }).click();
      await expect(page).toHaveURL(
        `/finance/transactions?ledger=${financeLedgers[0]!.id}`,
      );
      await page.goBack();
      await expect(
        page.getByRole("heading", { name: "Transaction 明细" }),
      ).toBeVisible();
    }
  });

  await test.step("Narrow delete confirmation", async () => {
    const transaction = longReferenceTransactionPage.items[0]!;
    await page.route(
      "**/api/finance/ledgers/*/transactions/*",
      async (route) => {
        await route.fulfill({ json: transaction });
      },
    );
    await page.setViewportSize({ height: 812, width: 375 });
    await page.goto(
      `/finance/transactions/${transaction.id}?ledger=${financeLedgers[0]!.id}`,
    );
    await page.getByRole("button", { name: /^删除：/ }).click();
    const confirmation = page.getByRole("alertdialog", {
      name: "删除 Transaction？",
    });
    await expect(confirmation).toContainText(longTransactionAccountName);
    await expect(confirmation).toContainText(
      `Transaction ID ${transaction.id}`,
    );
    await expect(
      confirmation.getByRole("button", { name: "取消" }),
    ).toBeFocused();
    for (const locator of [
      confirmation,
      confirmation.locator('[data-slot="alert-dialog-description"]'),
    ]) {
      expect(
        await locator.evaluate(
          (element) => element.scrollWidth <= element.clientWidth,
        ),
      ).toBe(true);
    }
    expect(
      await confirmation.evaluate((element) => {
        const bounds = element.getBoundingClientRect();
        return (
          bounds.left >= 0 &&
          bounds.right <= element.ownerDocument.documentElement.clientWidth
        );
      }),
    ).toBe(true);
    await expectNoAccessibilityViolations(page, confirmation, testInfo);
  });

  expectNoBrowserErrors(errors);
});
