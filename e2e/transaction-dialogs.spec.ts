/// <reference lib="dom" />
import { AxeBuilder } from "@axe-core/playwright";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";

import {
  partitionFailedResourceLoads,
  type FailedResourceLoad,
} from "../src/test/browser-errors.ts";
import {
  createdTransactionReceipt,
  rejectedTransactionReceipt,
  submissionTestUser,
} from "../src/test/submission-fixtures.ts";

const accessibilityTags = [
  "wcag2a",
  "wcag2aa",
  "wcag21a",
  "wcag21aa",
  "wcag22aa",
] as const;

type MoneyFixture = { amount: string; currency: string };
type AccountFixture = {
  id: string;
  name: string;
  nature: "asset";
  currency: "USD" | "CNY";
  openingBalance: MoneyFixture;
  currentBalance: MoneyFixture;
  status: "active" | "archived";
  trackingStartDate: string;
};
type CategoryFixture = {
  id: string;
  name: string;
  status: "active" | "archived";
};
type TransactionFixture = {
  id: string;
  ledgerId: string;
  kind: "expense" | "income";
  transactionDate: string;
  note: string;
  account: { id: string; name: string; status: string };
  economicAmount: MoneyFixture;
  categoryAllocations: Array<{
    amount: MoneyFixture;
    category: { id: string; name: string; status: string } | null;
  }>;
};
const ledger = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "个人收支",
};
const accounts: AccountFixture[] = [
  {
    id: "22222222-2222-4222-8222-222222222221",
    name: "现金（已归档）",
    nature: "asset",
    currency: "USD",
    openingBalance: { amount: "0.00", currency: "USD" },
    currentBalance: { amount: "100.00", currency: "USD" },
    status: "active",
    trackingStartDate: "2026-01-01",
  },
  {
    id: "22222222-2222-4222-8222-222222222222",
    name: "现金（已归档）",
    nature: "asset",
    currency: "USD",
    openingBalance: { amount: "0.00", currency: "USD" },
    currentBalance: { amount: "50.00", currency: "USD" },
    status: "active",
    trackingStartDate: "2026-01-01",
  },
  {
    id: "22222222-2222-4222-8222-222222222223",
    name: "旧钱包",
    nature: "asset",
    currency: "CNY",
    openingBalance: { amount: "0.00", currency: "CNY" },
    currentBalance: { amount: "35.00", currency: "CNY" },
    status: "archived",
    trackingStartDate: "2026-01-01",
  },
];
const categories: CategoryFixture[] = [
  {
    id: "33333333-3333-4333-8333-333333333331",
    name: "未分类",
    status: "active",
  },
  {
    id: "33333333-3333-4333-8333-333333333332",
    name: "餐饮",
    status: "active",
  },
  {
    id: "33333333-3333-4333-8333-333333333333",
    name: "旧分类",
    status: "archived",
  },
];
const archivedExpense: TransactionFixture = {
  id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1",
  ledgerId: ledger.id,
  kind: "expense",
  transactionDate: "2026-12-13",
  note: "历史记录",
  account: {
    id: accounts[2]!.id,
    name: accounts[2]!.name,
    status: "archived",
  },
  economicAmount: { amount: "35.00", currency: "CNY" },
  categoryAllocations: [
    {
      amount: { amount: "35.00", currency: "CNY" },
      category: {
        id: categories[2]!.id,
        name: categories[2]!.name,
        status: "archived",
      },
    },
  ],
};
const overviewIncome: TransactionFixture = {
  id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2",
  ledgerId: ledger.id,
  kind: "income",
  transactionDate: "2026-12-13",
  note: "12 月工资",
  account: {
    id: accounts[0]!.id,
    name: accounts[0]!.name,
    status: "active",
  },
  economicAmount: { amount: "18620.00", currency: "USD" },
  categoryAllocations: [
    {
      amount: { amount: "18620.00", currency: "USD" },
      category: null,
    },
  ],
};

async function installApi(
  context: BrowserContext,
  page: Page,
  options: { accountMode?: "normal" | "archived-only" | "none" } = {},
) {
  const pageErrors: string[] = [];
  const consoleErrors: Array<{ location: string; message: string }> = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error")
      consoleErrors.push({
        location: message.location().url,
        message: message.text(),
      });
  });
  const posts: Array<{ key: string; body: unknown }> = [];
  const puts: Array<{ id: string; body: unknown }> = [];
  const transactions: TransactionFixture[] = [overviewIncome, archivedExpense];
  let currentCategories = [...categories];
  let mode = options.accountMode ?? "normal";
  let rejectNextPost: {
    code: string;
    detail: string;
    status: number;
    title: string;
  } | null = null;
  let failCreatedDetail = false;
  await context.route("**/api/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const p = url.pathname;
    const method = request.method();
    const json = (body: unknown, status = 200) =>
      route.fulfill({ json: body, status });
    if (p === "/api/me") return json(submissionTestUser);
    if (p === "/api/finance/ledgers") return json([ledger]);
    if (p.endsWith("/currencies"))
      return json([
        { code: "CNY", minorUnit: 2 },
        { code: "JPY", minorUnit: 0 },
        { code: "USD", minorUnit: 2 },
      ]);
    if (p.endsWith("/accounts")) {
      if (mode === "none") return json([]);
      if (mode === "archived-only") return json([accounts[2]!]);
      return json(accounts);
    }
    if (p.endsWith("/categories")) return json(currentCategories);
    if (p.endsWith("/overview")) {
      const month = url.searchParams.get("month") ?? "2026-12";
      return json({
        ledger,
        month,
        days: [
          {
            date: "2026-12-13",
            activityByCurrency: [],
            transactionCount: 1,
            transactionCountByKind: {
              income: 1,
              expense: 0,
              internalTransfer: 0,
              balanceAdjustment: 0,
            },
          },
        ],
        accounts,
        financialPositionByCurrency: [],
        monthSummaryByCurrency: [],
      });
    }
    if (p.endsWith("/transactions")) {
      if (method === "POST") {
        if (rejectNextPost) {
          const problem = {
            type: "about:blank",
            ...rejectNextPost,
          };
          rejectNextPost = null;
          return route.fulfill({
            json: {
              ...problem,
              submissionReceipt: rejectedTransactionReceipt(
                request.headers()["idempotency-key"]!,
                ledger.id,
                problem,
              ),
            },
            status: problem.status,
          });
        }
        const body = request.postDataJSON();
        const id = `bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb${posts.length + 1}`;
        posts.push({
          key: request.headers()["idempotency-key"]!,
          body,
        });
        const account = accounts.find((item) => item.id === body.accountId)!;
        transactions.unshift({
          id,
          ledgerId: ledger.id,
          kind: body.kind,
          transactionDate: body.transactionDate,
          note: body.note,
          account: {
            id: account.id,
            name: account.name,
            status: account.status,
          },
          economicAmount: body.economicAmount,
          categoryAllocations: body.categoryAllocations.map(
            (allocation: { amount: unknown; categoryId: string | null }) => ({
              amount: allocation.amount,
              category: allocation.categoryId
                ? currentCategories.find(
                    (item) => item.id === allocation.categoryId,
                  )!
                : null,
            }),
          ),
        });
        return route.fulfill({
          json: createdTransactionReceipt(
            request.headers()["idempotency-key"]!,
            ledger.id,
            id,
          ),
          status: 201,
        });
      }
      const fromDate = url.searchParams.get("fromDate");
      const toDate = url.searchParams.get("toDate");
      const items = transactions.filter(
        (item) =>
          (!fromDate || item.transactionDate >= fromDate) &&
          (!toDate || item.transactionDate <= toDate),
      );
      return json({ items, nextCursor: null });
    }
    const detail = /\/transactions\/([^/]+)$/.exec(p);
    if (detail && method === "GET") {
      const transaction = transactions.find((item) => item.id === detail[1]);
      if (failCreatedDetail && detail[1]!.startsWith("bbbbbbbb"))
        return json(
          {
            type: "about:blank",
            title: "Unavailable",
            status: 503,
            code: "database_unavailable",
          },
          503,
        );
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
    if (detail && method === "PUT") {
      const index = transactions.findIndex((item) => item.id === detail[1]);
      const body = request.postDataJSON();
      puts.push({ id: detail[1]!, body });
      const current = transactions[index]!;
      const account = accounts.find((item) => item.id === body.accountId)!;
      const categoryId = body.categoryAllocations?.[0]?.categoryId ?? null;
      const category = categoryId
        ? (currentCategories.find((item) => item.id === categoryId) ?? null)
        : null;
      const updated = {
        ...current,
        transactionDate: body.transactionDate,
        note: body.note,
        account: {
          id: account.id,
          name: account.name,
          status: account.status,
        },
        economicAmount: body.economicAmount,
        categoryAllocations: [
          {
            amount: body.economicAmount,
            category: category
              ? {
                  id: category.id,
                  name: category.name,
                  status: category.status,
                }
              : null,
          },
        ],
      };
      transactions[index] = updated;
      return json(updated);
    }
    if (p.includes("/submissions/"))
      return json(
        {
          type: "about:blank",
          title: "Not Found",
          status: 404,
          code: "finance_submission_not_found",
        },
        404,
      );
    throw new Error(`Unexpected API request: ${method} ${p}`);
  });
  return {
    posts,
    puts,
    setAccountMode(next: "normal" | "archived-only" | "none") {
      mode = next;
    },
    setCategories(next: CategoryFixture[]) {
      currentCategories = next;
    },
    rejectNextPost(problem: {
      code: string;
      detail: string;
      status: number;
      title: string;
    }) {
      rejectNextPost = problem;
    },
    failCreatedDetail(next: boolean) {
      failCreatedDetail = next;
    },
    assertNoErrors(expectedFailedLoads: FailedResourceLoad[] = []) {
      expect(pageErrors).toEqual([]);
      let remaining = consoleErrors;
      for (const expectation of expectedFailedLoads) {
        const { matched, unexpected } = partitionFailedResourceLoads(
          remaining,
          expectation,
        );
        expect(matched.length).toBeGreaterThan(0);
        remaining = unexpected;
      }
      expect(remaining).toEqual([]);
    },
  };
}

function apiUrl(page: Page, path: string) {
  return new URL(path, page.url()).href;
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

test("records ordinary Expense and Income in localized unambiguous dialogs", async ({
  page,
  context,
}) => {
  const api = await installApi(context, page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`/finance/transactions?ledger=${ledger.id}`);
  const trigger = page.getByRole("button", {
    name: "记录 Transaction",
    exact: true,
  });
  await expect(trigger).toBeEnabled();
  await trigger.focus();
  await page.keyboard.press("Enter");
  const menu = page.getByRole("menu");
  await expect(menu).toHaveAttribute("lang", "zh-CN");
  await expect(menu.getByRole("menuitem")).toHaveText([
    "支出",
    "收入",
    "Internal Transfer",
    "Balance Adjustment",
  ]);
  await expect(
    menu.locator('span[lang="en"]').filter({ hasText: "Internal Transfer" }),
  ).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();

  await trigger.click();
  await menu.getByRole("menuitem", { name: "支出" }).click();
  const expenseDialog = page.getByRole("dialog", { name: "记录支出" });
  await expect(expenseDialog).toBeVisible();
  await expect(expenseDialog).toHaveAttribute("lang", "zh-CN");
  await expect(
    expenseDialog.locator('label [lang="en"]').filter({ hasText: "Account" }),
  ).toHaveCount(1);
  const amount = expenseDialog.getByRole("textbox", { name: "金额" });
  await expect(amount).toBeFocused();
  const expectedDate = await page.evaluate(() => {
    const now = new Date();
    return [
      now.getFullYear(),
      String(now.getMonth() + 1).padStart(2, "0"),
      String(now.getDate()).padStart(2, "0"),
    ].join("-");
  });
  await expect(expenseDialog.getByLabel("Transaction 日期")).toHaveValue(
    expectedDate,
  );
  await expect(
    expenseDialog.getByRole("combobox", { name: "Account" }),
  ).toHaveValue(accounts[0]!.id);
  await expect(
    expenseDialog.getByRole("option", {
      name: `现金（已归档）（启用）（Account ID ${accounts[0]!.id}） · USD`,
    }),
  ).toHaveCount(1);
  await expect(
    expenseDialog.getByRole("option", {
      name: `现金（已归档）（启用）（Account ID ${accounts[1]!.id}） · USD`,
    }),
  ).toHaveCount(1);
  await expect(
    expenseDialog.getByRole("option", {
      name: `未分类（Category ID ${categories[0]!.id}）`,
    }),
  ).toHaveCount(1);
  await expect(
    expenseDialog
      .getByRole("combobox", { name: "Category" })
      .getByRole("option", { name: "未分类", exact: true }),
  ).toHaveAttribute("value", "");
  await expect(
    expenseDialog.getByRole("option", { name: /旧钱包/ }),
  ).toHaveCount(0);

  await expenseDialog.getByRole("button", { name: "记录支出" }).click();
  await expect(amount).toBeFocused();
  await expect(amount).toHaveAttribute("aria-invalid", "true");
  await expect(expenseDialog.getByRole("alert")).toContainText(
    "请输入大于零的普通十进制金额。",
  );
  await amount.fill("12.345");
  await expenseDialog.getByRole("button", { name: "记录支出" }).click();
  await expect(expenseDialog.getByRole("alert")).toContainText(
    "USD 金额最多支持 2 位小数。",
  );
  await amount.fill("128.50");
  await expenseDialog
    .getByRole("combobox", { name: "Account" })
    .selectOption(accounts[0]!.id);
  await expenseDialog
    .getByRole("combobox", { name: "Category" })
    .selectOption(categories[0]!.id);
  await expenseDialog.getByLabel("Transaction 日期").fill("2026-12-13");
  await expenseDialog.getByRole("textbox", { name: "备注" }).fill("团队午餐");
  await expect(amount).toHaveAccessibleDescription(
    "金额币种：USD，由所选 Account 决定。",
  );
  await expectNoAxe(page);
  await expenseDialog.getByRole("button", { name: "记录支出" }).click();
  await expect(expenseDialog).not.toBeVisible();
  expect(api.posts).toHaveLength(1);
  expect(api.posts[0]!.body).toEqual({
    accountId: accounts[0]!.id,
    categoryAllocations: [
      {
        amount: { amount: "128.50", currency: "USD" },
        categoryId: categories[0]!.id,
      },
    ],
    economicAmount: { amount: "128.50", currency: "USD" },
    kind: "expense",
    note: "团队午餐",
    transactionDate: "2026-12-13",
  });
  await expect(page.locator('p[role="status"]')).toHaveText("已记录支出。");
  await expect(
    page.getByRole("row", {
      name: "支出，2026-12-13，Transaction ID bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1",
    }),
  ).toContainText("−128.50 USD");

  await trigger.click();
  await menu.getByRole("menuitem", { name: "收入" }).click();
  const incomeDialog = page.getByRole("dialog", { name: "记录收入" });
  await incomeDialog.getByRole("textbox", { name: "金额" }).fill("18620.00");
  await incomeDialog.getByLabel("Transaction 日期").fill("2026-12-13");
  await incomeDialog.getByRole("textbox", { name: "备注" }).fill("12 月工资");
  await incomeDialog.getByRole("button", { name: "记录收入" }).click();
  await expect(incomeDialog).not.toBeVisible();
  expect(api.posts).toHaveLength(2);
  expect(api.posts[1]!.body).toEqual({
    accountId: accounts[0]!.id,
    categoryAllocations: [
      {
        amount: { amount: "18620.00", currency: "USD" },
        categoryId: null,
      },
    ],
    economicAmount: { amount: "18620.00", currency: "USD" },
    kind: "income",
    note: "12 月工资",
    transactionDate: "2026-12-13",
  });
  await expect(page.locator('p[role="status"]')).toHaveText("已记录收入。");
  api.assertNoErrors();
});

test("edits an archived ordinary Transaction and shares a localized Overview edit without touching Quick Entry", async ({
  page,
  context,
}) => {
  const api = await installApi(context, page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(
    `/finance/transactions/${archivedExpense.id}?ledger=${ledger.id}`,
  );
  const editButton = page.getByRole("button", { name: /^编辑：支出/ });
  await editButton.focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "编辑支出" });
  await expect(dialog).toHaveAttribute("lang", "zh-CN");
  const account = dialog.getByRole("combobox", { name: "Account" });
  await expect(account).toBeEnabled();
  await expect(account).toHaveValue(accounts[2]!.id);
  await expect(
    account.getByRole("option", { name: "旧钱包（已归档） · CNY" }),
  ).toHaveCount(1);
  const category = dialog.getByRole("combobox", { name: "Category" });
  await expect(category).toHaveValue(categories[2]!.id);
  await expect(
    category.getByRole("option", { name: "旧分类（已归档）" }),
  ).toHaveCount(1);
  await expect(
    category.getByRole("option", {
      name: `未分类（Category ID ${categories[0]!.id}）`,
    }),
  ).toHaveCount(1);
  await expect(
    category.getByRole("option", { name: "未分类", exact: true }),
  ).toHaveAttribute("value", "");
  await expect(account).toHaveAccessibleDescription(
    "原有已归档的 Account 可保留在此角色中；其他选择必须是已启用的 Account。 所选 Account 已归档。",
  );
  await dialog.getByRole("textbox", { name: "备注" }).fill("历史记录已更正");
  await expectNoAxe(page);
  await dialog.getByRole("button", { name: "保存更改" }).click();
  await expect(dialog).not.toBeVisible();
  expect(api.puts).toEqual([
    {
      id: archivedExpense.id,
      body: {
        accountId: accounts[2]!.id,
        categoryAllocations: [
          {
            amount: { amount: "35.00", currency: "CNY" },
            categoryId: categories[2]!.id,
          },
        ],
        economicAmount: { amount: "35.00", currency: "CNY" },
        kind: "expense",
        note: "历史记录已更正",
        transactionDate: "2026-12-13",
      },
    },
  ]);
  await expect(page.getByRole("article")).toContainText("历史记录已更正");
  await expect(page.getByRole("button", { name: /^编辑：支出/ })).toBeFocused();

  await page.goto(
    `/finance/overview?ledger=${ledger.id}&month=2026-12&date=2026-12-13`,
  );
  const quickEntry = page.getByRole("form", { name: "快速记账" });
  const quickAmount = quickEntry.getByRole("textbox", { name: "金额" });
  await quickAmount.fill("5.00");
  const selectedDay = page.getByRole("region", { name: "当日明细" });
  await selectedDay.getByRole("button", { name: /^编辑：收入/ }).click();
  const overviewDialog = page.getByRole("dialog", { name: "编辑收入" });
  await expect(overviewDialog).toBeVisible();
  await expect(overviewDialog.getByLabel("Transaction 日期")).toHaveValue(
    "2026-12-13",
  );
  await overviewDialog.getByRole("textbox", { name: "备注" }).fill("Changed");
  await overviewDialog.getByRole("button", { name: "保存更改" }).click();
  await expect(overviewDialog).not.toBeVisible();
  expect(api.puts).toHaveLength(2);
  expect(api.puts[1]).toEqual({
    id: overviewIncome.id,
    body: {
      accountId: accounts[0]!.id,
      categoryAllocations: [
        {
          amount: { amount: "18620.00", currency: "USD" },
          categoryId: null,
        },
      ],
      economicAmount: { amount: "18620.00", currency: "USD" },
      kind: "income",
      note: "Changed",
      transactionDate: "2026-12-13",
    },
  });
  await expect(quickAmount).toHaveValue("5.00");
  await expect(page).toHaveURL(
    `/finance/overview?ledger=${ledger.id}&month=2026-12&date=2026-12-13`,
  );
  await expect(selectedDay).toContainText("Changed");
  api.assertNoErrors();
});

test("keeps the ordinary create draft through cancellation and stale Category correction", async ({
  page,
  context,
}) => {
  const api = await installApi(context, page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`/finance/transactions?ledger=${ledger.id}`);
  const trigger = page.getByRole("button", {
    name: "记录 Transaction",
    exact: true,
  });
  await trigger.click();
  await page.getByRole("menuitem", { name: "支出" }).click();
  let dialog = page.getByRole("dialog", { name: "记录支出" });
  await dialog.getByRole("textbox", { name: "金额" }).fill("1.00");
  await page.keyboard.press("Escape");
  await expect(dialog).not.toBeVisible();
  await expect(trigger).toBeFocused();

  await trigger.click();
  await page.getByRole("menuitem", { name: "支出" }).click();
  dialog = page.getByRole("dialog", { name: "记录支出" });
  const amount = dialog.getByRole("textbox", { name: "金额" });
  const category = dialog.getByRole("combobox", { name: "Category" });
  const date = dialog.getByLabel("Transaction 日期");
  const note = dialog.getByRole("textbox", { name: "备注" });
  await amount.fill("25.00");
  await category.selectOption(categories[0]!.id);
  await date.fill("2026-12-13");
  await note.fill("Stale draft");
  api.setCategories([
    { ...categories[0]!, status: "archived" },
    categories[1]!,
    categories[2]!,
  ]);
  api.rejectNextPost({
    code: "finance_category_archived",
    status: 409,
    title: "Conflict",
    detail: "Category is archived.",
  });
  await dialog.getByRole("button", { name: "记录支出" }).click();
  await expect(category).toBeFocused();
  await expect(category).toHaveAttribute("aria-invalid", "true");
  await expect(dialog.getByRole("alert").first()).toContainText(
    "所选 Category 未分类（Category ID " +
      categories[0]!.id +
      "） 已归档。请选择其他启用的 Category 或未分类；其他输入已保留。",
  );
  await expect(category).toHaveValue(categories[0]!.id);
  await expect(
    category.getByRole("option", {
      name: `未分类（已归档）（Category ID ${categories[0]!.id}）（不可用）`,
    }),
  ).toBeDisabled();
  await expect(amount).toHaveValue("25.00");
  await expect(date).toHaveValue("2026-12-13");
  await expect(note).toHaveValue("Stale draft");
  await category.selectOption(categories[1]!.id);
  await dialog.getByRole("button", { name: "记录支出" }).click();
  await expect(dialog).not.toBeVisible();
  expect(api.posts).toHaveLength(1);
  expect(api.posts[0]!.body).toMatchObject({
    categoryAllocations: [
      {
        amount: { amount: "25.00", currency: "USD" },
        categoryId: categories[1]!.id,
      },
    ],
    note: "Stale draft",
  });
  api.assertNoErrors([
    {
      status: 409,
      statusText: "Conflict",
      urls: [apiUrl(page, `/api/finance/ledgers/${ledger.id}/transactions`)],
    },
  ]);
});

test("keeps protected Account rejection distinct and requires explicit reselection", async ({
  page,
  context,
}) => {
  const api = await installApi(context, page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`/finance/transactions?ledger=${ledger.id}`);
  await page
    .getByRole("button", { name: "记录 Transaction", exact: true })
    .click();
  await page.getByRole("menuitem", { name: "支出" }).click();
  const dialog = page.getByRole("dialog", { name: "记录支出" });
  const account = dialog.getByRole("combobox", { name: "Account" });
  await dialog.getByRole("textbox", { name: "金额" }).fill("42.00");
  await dialog.getByLabel("Transaction 日期").fill("2026-12-13");
  await dialog.getByRole("textbox", { name: "备注" }).fill("Protected draft");
  api.rejectNextPost({
    code: "finance_linked_record_protected",
    status: 409,
    title: "Conflict",
    detail: "Account is linked to a confirmed Advance.",
  });
  await dialog.getByRole("button", { name: "记录支出" }).click();
  await expect(account).toBeFocused();
  await expect(account).toHaveAttribute("aria-invalid", "true");
  const protectedMessage = `所选 Account 现金（已归档）（启用）（Account ID ${accounts[0]!.id}） 受关联记录保护，不能用于普通 Transaction。请选择其他启用的 Account；其他输入已保留。`;
  await expect(dialog.getByRole("alert").first()).toContainText(
    protectedMessage,
  );
  await expect(
    account.getByRole("option", {
      name: `现金（已归档）（启用）（Account ID ${accounts[0]!.id}）（不可用）`,
    }),
  ).toBeDisabled();
  await expect(dialog.getByRole("textbox", { name: "金额" })).toHaveValue(
    "42.00",
  );
  await expect(dialog.getByRole("textbox", { name: "备注" })).toHaveValue(
    "Protected draft",
  );
  await account.selectOption(accounts[1]!.id);
  await dialog.getByRole("button", { name: "记录支出" }).click();
  await expect(dialog).not.toBeVisible();
  expect(api.posts).toHaveLength(1);
  expect(api.posts[0]!.body).toMatchObject({
    accountId: accounts[1]!.id,
    note: "Protected draft",
  });
  api.assertNoErrors([
    {
      status: 409,
      statusText: "Conflict",
      urls: [apiUrl(page, `/api/finance/ledgers/${ledger.id}/transactions`)],
    },
  ]);
});

test("distinguishes confirmed-but-refresh-failed ordinary create without unlocking the same draft", async ({
  page,
  context,
}) => {
  const api = await installApi(context, page);
  api.failCreatedDetail(true);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`/finance/transactions?ledger=${ledger.id}`);
  await page
    .getByRole("button", { name: "记录 Transaction", exact: true })
    .click();
  await page.getByRole("menuitem", { name: "支出" }).click();
  const dialog = page.getByRole("dialog", { name: "记录支出" });
  const amount = dialog.getByRole("textbox", { name: "金额" });
  await amount.fill("77.00");
  await dialog.getByLabel("Transaction 日期").fill("2026-12-13");
  await dialog.getByRole("button", { name: "记录支出" }).click();
  await expect(dialog.getByRole("alert")).toContainText(
    "已确认 Transaction 创建成功。无法刷新 Transaction 列表，请重试刷新，不要再次创建。",
  );
  await expect(dialog.getByRole("button", { name: "记录支出" })).toBeDisabled();
  await expect(
    dialog.getByRole("button", { name: "另建一笔 Transaction" }),
  ).toHaveCount(0);
  await expect(amount).toHaveValue("77.00");
  await expect(dialog.getByRole("button", { name: "取消" })).toBeEnabled();
  await expectNoAxe(page);
  await dialog.getByRole("button", { name: "取消" }).click();
  await expect(dialog).not.toBeVisible();
  const recovery = page.getByRole("region", { name: "Finance 提交记录" });
  await expect(recovery).toContainText("Transaction 已创建");
  await expect(
    recovery.getByRole("button", { name: "刷新 Transaction 列表" }),
  ).toBeEnabled();
  api.failCreatedDetail(false);
  await recovery.getByRole("button", { name: "刷新 Transaction 列表" }).click();
  await expect(recovery).toContainText(
    "已确认 Transaction 创建成功。可在 Transactions 查看当前状态。",
  );
  expect(api.posts).toHaveLength(1);
  api.assertNoErrors([
    {
      status: 503,
      statusText: "Service Unavailable",
      urls: [
        apiUrl(
          page,
          `/api/finance/ledgers/${ledger.id}/transactions/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1`,
        ),
      ],
    },
  ]);
});

test("shows distinct archived-only and no-account guidance without enabling recording", async ({
  page,
  context,
}) => {
  const api = await installApi(context, page, { accountMode: "archived-only" });
  await page.setViewportSize({ width: 1024, height: 900 });
  await page.goto(`/finance/transactions?ledger=${ledger.id}`);
  await expect(
    page.getByText(
      "此 Ledger 只有已归档的 Account。请取消归档或新建 Account，再记录 Transaction。",
      { exact: true },
    ),
  ).toBeVisible();
  const triggers = page.getByRole("button", {
    name: "记录 Transaction",
    exact: true,
  });
  await expect(triggers).toHaveCount(1);
  await expect(triggers).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "管理 Accounts" }),
  ).toHaveAttribute("href", `/finance/accounts?ledger=${ledger.id}`);
  await expectNoAxe(page);

  api.setAccountMode("none");
  await page.reload();
  await expect(
    page.getByText(
      "此 Ledger 尚无 Account。请先新建 Account，再记录 Transaction。",
      { exact: true },
    ),
  ).toBeVisible();
  await expect(page.getByText(/此 Ledger 只有已归档的 Account/)).toHaveCount(0);
  for (const trigger of await triggers.all())
    await expect(trigger).toBeDisabled();
  api.assertNoErrors();
  await expectNoAxe(page);
});
