/// <reference lib="dom" />
import { AxeBuilder } from "@axe-core/playwright";
import {
  expect,
  test,
  type BrowserContext,
  type Page,
  type Route,
} from "@playwright/test";

import {
  AccountResponse,
  BalanceAdjustmentTransactionResponse,
  FinanceTransactionResponse,
} from "../src/api/generated/schemas/index.ts";
import { adjustmentReceipt } from "../src/test/adjustment-submission-fixtures.ts";
import { submissionTestUser } from "../src/test/submission-fixtures.ts";
import {
  transactionTestAccounts as baseAccounts,
  transactionTestDay,
  transactionTestLedger as ledger,
  transactionTestOverview,
} from "../src/test/transaction-submission-fixtures.ts";

type Account = ReturnType<typeof AccountResponse.parse>;
type AdjustmentTransaction = ReturnType<
  typeof BalanceAdjustmentTransactionResponse.parse
>;
type Transaction = ReturnType<typeof FinanceTransactionResponse.parse>;

const accessibilityTags = [
  "wcag2a",
  "wcag2aa",
  "wcag21a",
  "wcag21aa",
  "wcag22aa",
] as const;

const currencies = [
  { code: "CNY", minorUnit: 2 },
  { code: "JPY", minorUnit: 0 },
  { code: "USD", minorUnit: 2 },
];

type ContextValue = {
  amount: string;
  currency: "CNY" | "JPY" | "USD";
};

type PostOutcome =
  | { kind: "created"; transaction: Transaction }
  | { kind: "noChange" }
  | {
      kind: "rejected";
      code: string;
      status?: number;
      title?: string;
      detail?: string;
    };

type PutOutcome =
  | { outcome: "updated"; transaction: Transaction }
  | { outcome: "removed" }
  | { outcome: "problem"; code: string; status?: number; detail?: string };

type ContextArgs = {
  route: Route;
  url: URL;
  accountId: string;
  transactionDate: string;
  count: number;
};

function accountFixture(
  account: (typeof baseAccounts)[number],
  input: {
    id?: string;
    name?: string;
    status?: "active" | "archived";
    currency?: Account["currency"];
  } = {},
): Account {
  return AccountResponse.parse({
    ...account,
    ...input,
  });
}

function adjustmentTransaction(
  input: Partial<AdjustmentTransaction> &
    Pick<AdjustmentTransaction, "id" | "account" | "correctionDelta">,
): AdjustmentTransaction {
  return BalanceAdjustmentTransactionResponse.parse({
    kind: "balanceAdjustment",
    ledgerId: ledger.id,
    note: null,
    transactionDate: "2026-10-05",
    ...input,
  });
}

function contextFixture(input: {
  accountId?: string;
  accountNature?: "asset" | "liability";
  amount: string;
  currency: "CNY" | "JPY" | "USD";
  name?: string;
  status?: "active" | "archived";
  transactionDate: string | null;
}) {
  return {
    account: {
      id: input.accountId ?? baseAccounts[0].id,
      name: input.name ?? baseAccounts[0].name,
      status: input.status ?? "active",
    },
    accountNature: input.accountNature ?? "asset",
    derivedComparisonBalance: {
      amount: input.amount,
      currency: input.currency,
    },
    transactionDate: input.transactionDate,
  };
}

async function installApi(
  context: BrowserContext,
  page: Page,
  options: {
    accounts?: Account[];
    transactions?: Transaction[];
    contextValue?: ContextValue;
  } = {},
) {
  const pageErrors: string[] = [];
  const consoleErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  const api = {
    accounts:
      options.accounts ?? baseAccounts.map((item) => accountFixture(item)),
    transactions: [...(options.transactions ?? [])],
    details: new Map(
      (options.transactions ?? []).map((item) => [item.id, item]),
    ),
    contextValue: options.contextValue ?? {
      amount: "20.00",
      currency: "USD" as const,
    },
    contextRequests: 0,
    posts: [] as Array<{ key: string; body: unknown }>,
    puts: [] as Array<{ id: string; body: unknown }>,
    contextResponse: null as
      null | ((args: ContextArgs) => Promise<void> | void),
    postOutcome: null as
      | null
      | ((
          body: unknown,
          key: string,
          index: number,
        ) => Promise<PostOutcome> | PostOutcome),
    putOutcome: null as
      | null
      | ((
          body: unknown,
          id: string,
          index: number,
        ) => Promise<PutOutcome> | PutOutcome),
    pageErrors,
    consoleErrors,
  };

  await context.route("**/api/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    const method = request.method();
    const json = (body: unknown, status = 200) =>
      route.fulfill({ json: body, status });

    if (path === "/api/me") return json(submissionTestUser);
    if (path === "/api/finance/ledgers") return json([ledger]);
    if (path.endsWith("/currencies")) return json(currencies);
    if (path === `/api/finance/ledgers/${ledger.id}/accounts`)
      return json(api.accounts);
    if (path === `/api/finance/ledgers/${ledger.id}/categories`)
      return json([]);
    if (path === `/api/finance/ledgers/${ledger.id}/overview`) {
      const month = url.searchParams.get("month") ?? "2026-10";
      return json({
        ...transactionTestOverview,
        month,
        accounts: api.accounts,
      });
    }
    if (path === `/api/finance/ledgers/${ledger.id}/overview/day`) {
      const date = url.searchParams.get("date") ?? "";
      const items = api.transactions.filter(
        (transaction) => transaction.transactionDate === date,
      );
      return json({
        ...transactionTestDay,
        date,
        transactionCount: items.length,
        transactions: [],
      });
    }
    if (path === `/api/finance/ledgers/${ledger.id}/transactions`)
      return json({ items: api.transactions, nextCursor: null });
    if (path.startsWith(`/api/finance/ledgers/${ledger.id}/transactions/`)) {
      const id = path.split("/").at(-1)!;
      const transaction = api.details.get(id);
      if (!transaction)
        return json(
          {
            code: "finance_transaction_not_found",
            detail: "Missing",
            status: 404,
            title: "Not found",
            type: "about:blank",
          },
          404,
        );
      return json(transaction);
    }
    if (path.endsWith("/balance-adjustment-context")) {
      const accountId = path.split("/").at(-2)!;
      const transactionDate = url.searchParams.get("transactionDate") ?? "";
      api.contextRequests += 1;
      const args: ContextArgs = {
        accountId,
        count: api.contextRequests,
        route,
        transactionDate,
        url,
      };
      if (api.contextResponse) {
        await api.contextResponse(args);
        return;
      }
      const account = api.accounts.find((item) => item.id === accountId);
      const currency =
        account?.currency === "JPY" ? "JPY" : api.contextValue.currency;
      return json({
        account: {
          id: accountId,
          name: account?.name ?? "Account",
          status: account?.status ?? "active",
        },
        accountNature: "asset",
        derivedComparisonBalance:
          currency === "JPY"
            ? { amount: "1000", currency: "JPY" }
            : { ...api.contextValue, currency },
        transactionDate,
      });
    }
    if (
      method === "POST" &&
      path === `/api/finance/ledgers/${ledger.id}/balance-adjustments`
    ) {
      const key = request.headers()["idempotency-key"]!;
      const body = request.postDataJSON();
      api.posts.push({ key, body });
      const outcome = api.postOutcome
        ? await api.postOutcome(body, key, api.posts.length)
        : ({ kind: "noChange" } satisfies PostOutcome);
      if (outcome.kind === "rejected") {
        const problem = {
          code: outcome.code,
          detail: outcome.detail ?? "Conflict",
          status: outcome.status ?? 409,
          title: outcome.title ?? "Conflict",
          type: "about:blank",
        };
        return route.fulfill({
          json: {
            ...problem,
            submissionReceipt: adjustmentReceipt(key, {
              kind: "rejected",
              problem,
            } as unknown as Parameters<typeof adjustmentReceipt>[1]),
          },
          status: problem.status,
        });
      }
      if (outcome.kind === "created") {
        api.details.set(outcome.transaction.id, outcome.transaction);
        if (
          !api.transactions.some((item) => item.id === outcome.transaction.id)
        )
          api.transactions.unshift(outcome.transaction);
        return json(
          adjustmentReceipt(key, {
            kind: "created",
            resource: { type: "transaction", id: outcome.transaction.id },
          }),
        );
      }
      return json(adjustmentReceipt(key, { kind: "noChange" }));
    }
    const putMatch = path.match(
      new RegExp(
        `^/api/finance/ledgers/${ledger.id}/balance-adjustments/([^/]+)$`,
      ),
    );
    if (method === "PUT" && putMatch) {
      const id = putMatch[1]!;
      const body = request.postDataJSON();
      api.puts.push({ id, body });
      const result = api.putOutcome
        ? await api.putOutcome(body, id, api.puts.length)
        : ({
            outcome: "updated",
            transaction: api.details.get(id)!,
          } as PutOutcome);
      if (result.outcome === "updated") {
        api.details.set(id, result.transaction);
        const index = api.transactions.findIndex((item) => item.id === id);
        if (index >= 0) api.transactions[index] = result.transaction;
        return json(result);
      }
      if (result.outcome === "removed") {
        api.details.delete(id);
        api.transactions = api.transactions.filter((item) => item.id !== id);
        return json({ outcome: "removed", transaction: null });
      }
      const problem = {
        code: result.code,
        detail: result.detail ?? "Conflict",
        status: result.status ?? 409,
        title: "Conflict",
        type: "about:blank",
      };
      return json(problem, problem.status);
    }
    throw new Error(`Unexpected API request: ${method} ${path}`);
  });
  return api;
}

async function expectAccessible(page: Page) {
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

test("records a signed Balance Adjustment from Overview after a failed context retry", async ({
  page,
  context,
}) => {
  await page.setViewportSize({ height: 900, width: 1280 });
  const archived = accountFixture(baseAccounts[0], {
    id: "22222222-2222-4222-8222-222222222229",
    name: "Old wallet",
    status: "archived",
  });
  const api = await installApi(context, page, {
    accounts: [...baseAccounts.map((item) => accountFixture(item)), archived],
  });
  api.contextResponse = async ({ route, url }) => {
    if (api.contextRequests === 1)
      return route.fulfill({
        json: {
          code: "database_unavailable",
          detail: "Unavailable",
          status: 503,
          title: "Service Unavailable",
          type: "about:blank",
        },
        status: 503,
      });
    return route.fulfill({
      json: {
        account: {
          id: baseAccounts[0].id,
          name: baseAccounts[0].name,
          status: "active",
        },
        accountNature: "asset",
        derivedComparisonBalance: { amount: "20.00", currency: "USD" },
        transactionDate: url.searchParams.get("transactionDate"),
      },
    });
  };
  const created = adjustmentTransaction({
    id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    account: {
      id: baseAccounts[0].id,
      name: baseAccounts[0].name,
      status: "active",
    },
    correctionDelta: { amount: "-32.50", currency: "USD" },
    note: "Server confirmed adjustment",
    transactionDate: "2026-10-05",
  });
  api.postOutcome = () => ({ kind: "created", transaction: created });

  await page.goto(
    `/finance/overview?ledger=${ledger.id}&month=2026-10&date=2026-10-05`,
  );
  const actions = page.getByRole("button", { name: "其他 Transaction 操作" });
  await expect(actions).toBeEnabled();
  await actions.click();
  await page.getByRole("menuitem", { name: "Balance Adjustment" }).click();
  const dialog = page.getByRole("dialog", { name: "记录 Balance Adjustment" });
  await expect(dialog.getByLabel("Transaction 日期")).toHaveValue("2026-10-05");
  await expect(
    dialog.getByText(/目标余额指该日期结束时已知的实际/),
  ).toBeVisible();
  await expect(dialog.getByText("无法加载调整上下文")).toBeVisible();
  const target = dialog.getByRole("textbox", { name: "目标余额" });
  await expect(target).toBeDisabled();
  const retry = dialog.getByRole("button", { name: "重试上下文" });
  await retry.focus();
  await page.keyboard.press("Enter");
  await expect(dialog.getByText("20.00 USD")).toBeVisible();
  await expect(dialog.getByText("资产")).toBeVisible();
  await expect(target).toBeEnabled();
  await expect(
    dialog.getByRole("combobox", { name: "Account" }).getByRole("option", {
      name: /Old wallet/,
    }),
  ).toHaveCount(0);
  await expectAccessible(page);

  const submit = dialog.getByRole("button", {
    name: "记录 Balance Adjustment",
  });
  await target.fill("12.345");
  await submit.click();
  await expect(dialog.getByText("USD 余额最多支持 2 位小数。")).toBeVisible();
  await expect(target).toBeFocused();
  const note = dialog.getByRole("textbox", { name: "备注" });
  await target.fill("-12.50");
  await note.fill("x".repeat(501));
  await submit.click();
  await expect(dialog.getByText("备注不能超过 500 个字符。")).toBeVisible();
  await expect(note).toBeFocused();
  await note.fill("Counted correction");
  await expect(dialog.getByText("-32.50 USD")).toBeVisible();
  await page.screenshot({
    path: "test-results/t06-overview-signed-adjustment.png",
    fullPage: true,
  });
  await submit.click();
  await expect(dialog).not.toBeVisible();
  expect(api.posts).toHaveLength(1);
  expect(api.posts[0]!.body).toEqual({
    accountId: baseAccounts[0].id,
    expectedAccountNature: "asset",
    expectedDerivedBalance: { amount: "20.00", currency: "USD" },
    note: "Counted correction",
    targetBalance: { amount: "-12.50", currency: "USD" },
    transactionDate: "2026-10-05",
  });
  await expect(
    page.getByRole("status", { name: "Finance Overview 状态通知" }),
  ).toContainText("已记录");
  await page
    .getByRole("navigation", { name: "Finance navigation" })
    .getByRole("link", { name: "Transactions", exact: true })
    .click();
  const row = page.getByRole("row", {
    name: new RegExp(
      `^Balance Adjustment，2026-10-05，Transaction ID ${created.id}`,
    ),
  });
  await expect(row).toContainText("-32.50 USD");
  await expect(row).toContainText("Server confirmed adjustment");
  expect(api.pageErrors).toEqual([]);
  expect(
    api.consoleErrors.filter(
      (message) => !/Failed to load resource.*503/.test(message),
    ),
  ).toEqual([]);
});

for (const scenario of [
  {
    code: "account_balance_changed",
    expectedChange: "推导比较余额已从 20.00 USD 变为 27.50 USD。",
    expectedPreview: "-2.50 USD",
    expectedTitle: /余额已变化/,
    refreshed: { amount: "27.50", currency: "USD" as const },
    refreshedNature: "asset" as const,
  },
  {
    code: "finance_account_semantics_changed",
    expectedChange: /性质已从资产变为负债/,
    expectedPreview: "+5.00 USD",
    expectedTitle: /性质已变化/,
    refreshed: { amount: "20.00", currency: "USD" as const },
    refreshedNature: "liability" as const,
  },
] as const) {
  test(`requires explicit fresh review after ${scenario.code}`, async ({
    page,
    context,
  }) => {
    await page.setViewportSize({ height: 900, width: 1280 });
    const api = await installApi(context, page);
    let releaseRefresh!: () => void;
    const refreshGate = new Promise<void>((resolve) => {
      releaseRefresh = resolve;
    });
    api.contextResponse = async ({ route, url }) => {
      if (api.posts.length === 0)
        return route.fulfill({
          json: {
            account: {
              id: baseAccounts[0].id,
              name: baseAccounts[0].name,
              status: "active",
            },
            accountNature: "asset",
            derivedComparisonBalance: { amount: "20.00", currency: "USD" },
            transactionDate: url.searchParams.get("transactionDate"),
          },
        });
      await refreshGate;
      return route.fulfill({
        json: {
          account: {
            id: baseAccounts[0].id,
            name: baseAccounts[0].name,
            status: "active",
          },
          accountNature: scenario.refreshedNature,
          derivedComparisonBalance: scenario.refreshed,
          transactionDate: url.searchParams.get("transactionDate"),
        },
      });
    };
    const created = adjustmentTransaction({
      id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
      account: {
        id: baseAccounts[0].id,
        name: baseAccounts[0].name,
        status: "active",
      },
      correctionDelta: {
        amount: scenario.expectedPreview.replace(/[+ USD]/g, ""),
        currency: "USD",
      },
      note: "Server confirmed replacement",
      transactionDate: "2026-10-05",
    });
    api.postOutcome = (_body, _key, index) =>
      index === 1
        ? {
            code: scenario.code,
            detail: "Changed",
            kind: "rejected",
            status: 409,
            title: "Conflict",
          }
        : { kind: "created", transaction: created };

    await page.goto(`/finance/transactions?ledger=${ledger.id}`);
    const trigger = page
      .getByRole("button", { name: "记录 Transaction" })
      .first();
    await expect(trigger).toBeEnabled();
    await trigger.click();
    await page.getByRole("menuitem", { name: "Balance Adjustment" }).click();
    const dialog = page.getByRole("dialog", {
      name: "记录 Balance Adjustment",
    });
    await dialog.getByLabel("Transaction 日期").fill("2026-10-05");
    await expect(dialog.getByText("20.00 USD")).toBeVisible();
    const target = dialog.getByRole("textbox", { name: "目标余额" });
    const note = dialog.getByRole("textbox", { name: "备注" });
    const submit = dialog.getByRole("button", {
      name: "记录 Balance Adjustment",
    });
    await target.fill("25.00");
    await note.fill("Keep reconciliation note");
    await expect(dialog.getByText("+5.00 USD")).toBeVisible();
    await submit.click();
    await expect.poll(() => api.posts.length).toBe(1);
    await expect(
      dialog.getByRole("status", {
        name: "正在刷新 Balance Adjustment 上下文",
      }),
    ).toBeVisible();
    await expect(dialog.getByText("+5.00 USD")).toHaveCount(0);
    await expect(target).toHaveValue("25.00");
    await expect(note).toHaveValue("Keep reconciliation note");
    expect(api.posts).toHaveLength(1);
    releaseRefresh();
    const conflict = dialog.getByRole("alert");
    await expect(conflict).toContainText(scenario.expectedTitle);
    await expect(conflict).toContainText(scenario.expectedChange);
    await expect(dialog.getByText(scenario.expectedPreview)).toBeVisible();
    await expect(target).toHaveValue("25.00");
    await expect(note).toHaveValue("Keep reconciliation note");
    await expect(target).toBeFocused();
    expect(api.posts).toHaveLength(1);
    await expectAccessible(page);
    if (scenario.code === "account_balance_changed")
      await page.screenshot({
        path: "test-results/t06-conflict-review.png",
        fullPage: true,
      });
    await submit.click();
    await expect(dialog).not.toBeVisible();
    expect(api.posts).toHaveLength(2);
    expect(api.posts[0]!.body).toMatchObject({
      expectedAccountNature: "asset",
      expectedDerivedBalance: { amount: "20.00", currency: "USD" },
      note: "Keep reconciliation note",
      targetBalance: { amount: "25.00", currency: "USD" },
      transactionDate: "2026-10-05",
    });
    expect(api.posts[1]!.body).toMatchObject({
      expectedAccountNature: scenario.refreshedNature,
      expectedDerivedBalance: scenario.refreshed,
      note: "Keep reconciliation note",
      targetBalance: { amount: "25.00", currency: "USD" },
      transactionDate: "2026-10-05",
    });
    expect(api.posts[1]!.key).not.toBe(api.posts[0]!.key);
    await expect(
      page.getByRole("row", {
        name: new RegExp(
          `^Balance Adjustment，2026-10-05，Transaction ID ${created.id}`,
        ),
      }),
    ).toContainText("Server confirmed replacement");
    expect(api.pageErrors).toEqual([]);
    expect(
      api.consoleErrors.filter(
        (message) => !/Failed to load resource.*409/.test(message),
      ),
    ).toEqual([]);
  });
}

test("retains an archived original Account role and distinguishes updated and removed replacements", async ({
  page,
  context,
}) => {
  await page.setViewportSize({ height: 900, width: 1280 });
  const originalAccount = {
    id: baseAccounts[0].id,
    name: "Old cash",
    status: "archived" as const,
  };
  const activeAccount = {
    id: baseAccounts[1].id,
    name: "Operating cash",
    status: "active" as const,
  };
  const archivedOther = {
    id: "22222222-2222-4222-8222-222222222228",
    name: "Old savings",
    status: "archived" as const,
  };
  const accounts = [
    accountFixture(baseAccounts[0], originalAccount),
    accountFixture(baseAccounts[1], activeAccount),
    accountFixture(baseAccounts[0], archivedOther),
  ];
  const original = adjustmentTransaction({
    id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
    account: originalAccount,
    correctionDelta: { amount: "5.00", currency: "USD" },
    note: "Original note",
  });
  const updated = adjustmentTransaction({
    ...original,
    note: "Confirmed replacement",
  });
  const api = await installApi(context, page, {
    accounts,
    transactions: [original],
  });
  api.putOutcome = (body) => {
    const target = (body as { targetBalance: { amount: string } }).targetBalance
      .amount;
    return target === "20.00"
      ? { outcome: "removed" }
      : { outcome: "updated", transaction: updated };
  };

  await page.goto(`/finance/transactions/${original.id}?ledger=${ledger.id}`);
  await page.getByRole("button", { name: /^编辑：Balance Adjustment/ }).click();
  let dialog = page.getByRole("dialog", { name: "编辑 Balance Adjustment" });
  const accountSelect = dialog.getByRole("combobox", { name: "Account" });
  await expect(accountSelect).toHaveValue(originalAccount.id);
  await expect(
    accountSelect.getByRole("option", { name: /Old cash.*已归档/ }),
  ).toBeAttached();
  await expect(
    accountSelect.getByRole("option", { name: "Operating cash · USD" }),
  ).toBeAttached();
  await expect(
    accountSelect.getByRole("option", { name: /Old savings/ }),
  ).toHaveCount(0);
  const target = dialog.getByRole("textbox", { name: "目标余额" });
  await expect(target).toBeEnabled();
  await target.fill("25.00");
  await expect(dialog.getByText("+5.00 USD")).toBeVisible();
  await expectAccessible(page);
  await page.screenshot({
    path: "test-results/t06-archived-adjustment-edit.png",
    fullPage: true,
  });
  await dialog.getByRole("button", { name: "保存调整" }).click();
  await expect(dialog).not.toBeVisible();
  await expect(
    page.getByRole("status").filter({ hasText: "已更新Balance Adjustment。" }),
  ).toBeVisible();
  await expect(page.getByRole("article")).toContainText(
    "Confirmed replacement",
  );
  expect(api.puts).toHaveLength(1);
  expect(api.puts[0]!.body).toMatchObject({
    accountId: originalAccount.id,
    expectedAccountNature: "asset",
    expectedDerivedBalance: { amount: "20.00", currency: "USD" },
    note: "Original note",
    targetBalance: { amount: "25.00", currency: "USD" },
  });

  await page.getByRole("button", { name: /^编辑：Balance Adjustment/ }).click();
  dialog = page.getByRole("dialog", { name: "编辑 Balance Adjustment" });
  const nextTarget = dialog.getByRole("textbox", { name: "目标余额" });
  await expect(nextTarget).toBeEnabled();
  await nextTarget.fill("20.00");
  await dialog.getByRole("button", { name: "保存调整" }).click();
  await expect(dialog).not.toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Transaction 不可用" }),
  ).toBeVisible();
  await expect(
    page.getByRole("status").filter({ hasText: "已移除Balance Adjustment。" }),
  ).toBeVisible();
  expect(api.puts).toHaveLength(2);
  expect(api.puts[1]!.body).toMatchObject({
    accountId: originalAccount.id,
    targetBalance: { amount: "20.00", currency: "USD" },
  });
  expect(api.pageErrors).toEqual([]);
  expect(api.consoleErrors).toEqual([]);
});

test("uses the latest authoritative context after conflict recovery and a later background refresh", async ({
  page,
  context,
}) => {
  await page.setViewportSize({ height: 900, width: 1280 });
  const api = await installApi(context, page);
  let releaseRecovery!: () => void;
  const recoveryGate = new Promise<void>((resolve) => {
    releaseRecovery = resolve;
  });
  let releaseBackground!: () => void;
  const backgroundGate = new Promise<void>((resolve) => {
    releaseBackground = resolve;
  });
  let backgroundPhase = false;
  let backgroundStarted = false;
  api.contextResponse = async ({ route, transactionDate }) => {
    if (api.posts.length === 0)
      return route.fulfill({
        json: contextFixture({
          amount: "20.00",
          currency: "USD",
          transactionDate,
        }),
      });
    if (!backgroundPhase) {
      await recoveryGate;
      return route.fulfill({
        json: contextFixture({
          amount: "24.00",
          currency: "USD",
          transactionDate,
        }),
      });
    }
    backgroundStarted = true;
    await backgroundGate;
    return route.fulfill({
      json: contextFixture({
        amount: "30.00",
        currency: "USD",
        transactionDate,
      }),
    });
  };
  const created = adjustmentTransaction({
    id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
    account: {
      id: baseAccounts[0].id,
      name: baseAccounts[0].name,
      status: "active",
    },
    correctionDelta: { amount: "-5.00", currency: "USD" },
    note: "Server latest context",
    transactionDate: "2026-10-05",
  });
  api.postOutcome = (_body, _key, index) =>
    index === 1
      ? {
          code: "account_balance_changed",
          detail: "Changed",
          kind: "rejected",
          status: 409,
          title: "Conflict",
        }
      : { kind: "created", transaction: created };

  await page.goto(`/finance/transactions?ledger=${ledger.id}`);
  await page.getByRole("button", { name: "记录 Transaction" }).first().click();
  await page.getByRole("menuitem", { name: "Balance Adjustment" }).click();
  const dialog = page.getByRole("dialog", { name: "记录 Balance Adjustment" });
  await dialog.getByLabel("Transaction 日期").fill("2026-10-05");
  await expect(dialog.getByText("20.00 USD", { exact: true })).toBeVisible();
  const target = dialog.getByRole("textbox", { name: "目标余额" });
  const note = dialog.getByRole("textbox", { name: "备注" });
  const submit = dialog.getByRole("button", {
    name: "记录 Balance Adjustment",
  });
  await target.fill("25.00");
  await note.fill("Keep latest context");
  await expect(dialog.getByText("+5.00 USD")).toBeVisible();
  await submit.click();
  await expect.poll(() => api.posts.length).toBe(1);
  await expect(
    dialog.getByRole("status", {
      name: "正在刷新 Balance Adjustment 上下文",
    }),
  ).toBeVisible();
  await expect(dialog.getByText("+5.00 USD")).toHaveCount(0);
  releaseRecovery();
  await expect(dialog.getByText("24.00 USD", { exact: true })).toBeVisible();
  await expect(
    dialog.getByText("推导比较余额已从 20.00 USD 变为 24.00 USD。"),
  ).toBeVisible();
  await expect(dialog.getByText("+1.00 USD")).toBeVisible();
  await expect(target).toBeEnabled();
  await expect(target).toBeFocused();
  await expect(target).toHaveValue("25.00");
  await expect(note).toHaveValue("Keep latest context");

  await note.focus();
  await expect(note).toBeFocused();
  backgroundPhase = true;
  await page.evaluate(() =>
    window.dispatchEvent(new Event("visibilitychange")),
  );
  await expect.poll(() => backgroundStarted).toBe(true);
  await expect(dialog.getByText("+1.00 USD")).toHaveCount(0);
  await expect(target).toBeDisabled();
  await expect(submit).toBeDisabled();
  await expect(target).toHaveValue("25.00");
  await expect(note).toHaveValue("Keep latest context");
  await expect(note).toBeFocused();
  releaseBackground();
  await expect(dialog.getByText("30.00 USD", { exact: true })).toBeVisible();
  await expect(
    dialog.getByText("推导比较余额已从 20.00 USD 变为 30.00 USD。"),
  ).toBeVisible();
  await expect(dialog.getByText("-5.00 USD")).toBeVisible();
  await expect(target).toBeEnabled();
  await expect(submit).toBeEnabled();
  await expect(note).toBeFocused();
  await submit.click();
  await expect(dialog).not.toBeVisible();
  expect(api.posts).toHaveLength(2);
  expect(api.posts[1]!.body).toMatchObject({
    expectedAccountNature: "asset",
    expectedDerivedBalance: { amount: "30.00", currency: "USD" },
    note: "Keep latest context",
    targetBalance: { amount: "25.00", currency: "USD" },
  });
  await expect(
    page.getByRole("row", {
      name: new RegExp(
        `^Balance Adjustment，2026-10-05，Transaction ID ${created.id}`,
      ),
    }),
  ).toContainText("Server latest context");
  expect(api.pageErrors).toEqual([]);
  expect(
    api.consoleErrors.filter(
      (message) => !/Failed to load resource.*409/.test(message),
    ),
  ).toEqual([]);
});

test("focuses conflict refresh retry after failure and the target after keyboard retry", async ({
  page,
  context,
}) => {
  await page.setViewportSize({ height: 900, width: 1280 });
  const api = await installApi(context, page);
  let retryFailed = false;
  api.contextResponse = async ({ route, transactionDate }) => {
    if (api.posts.length === 0)
      return route.fulfill({
        json: contextFixture({
          amount: "20.00",
          currency: "USD",
          transactionDate,
        }),
      });
    if (!retryFailed) {
      retryFailed = true;
      return route.fulfill({
        json: {
          code: "database_unavailable",
          detail: "Unavailable",
          status: 503,
          title: "Service Unavailable",
          type: "about:blank",
        },
        status: 503,
      });
    }
    return route.fulfill({
      json: contextFixture({
        amount: "24.00",
        currency: "USD",
        transactionDate,
      }),
    });
  };
  api.postOutcome = (_body, _key, index) =>
    index === 1
      ? {
          code: "account_balance_changed",
          detail: "Changed",
          kind: "rejected",
          status: 409,
          title: "Conflict",
        }
      : { kind: "noChange" };

  await page.goto(`/finance/transactions?ledger=${ledger.id}`);
  await page.getByRole("button", { name: "记录 Transaction" }).first().click();
  await page.getByRole("menuitem", { name: "Balance Adjustment" }).click();
  const dialog = page.getByRole("dialog", { name: "记录 Balance Adjustment" });
  await dialog.getByLabel("Transaction 日期").fill("2026-10-05");
  await expect(dialog.getByText("20.00 USD", { exact: true })).toBeVisible();
  const target = dialog.getByRole("textbox", { name: "目标余额" });
  const note = dialog.getByRole("textbox", { name: "备注" });
  await target.fill("25.00");
  await note.fill("Keep retry focus");
  await dialog.getByRole("button", { name: "记录 Balance Adjustment" }).click();
  await expect(dialog.getByText("后端上下文刷新失败")).toBeVisible();
  const retry = dialog.getByRole("button", { name: "重试上下文刷新" });
  await expect(retry).toBeFocused();
  await expect(target).toBeDisabled();
  await expect(target).toHaveValue("25.00");
  await expect(note).toHaveValue("Keep retry focus");
  await expect(
    dialog.getByRole("button", { name: "记录 Balance Adjustment" }),
  ).toBeDisabled();
  await expectAccessible(page);
  await page.keyboard.press("Enter");
  await expect(dialog.getByText("24.00 USD", { exact: true })).toBeVisible();
  await expect(target).toBeEnabled();
  await expect(target).toBeFocused();
  await expect(
    dialog.getByText("推导比较余额已从 20.00 USD 变为 24.00 USD。"),
  ).toBeVisible();
  await expect(dialog.getByText("+1.00 USD")).toBeVisible();
  await expectAccessible(page);
  await dialog.getByRole("button", { name: "记录 Balance Adjustment" }).click();
  await expect(dialog).not.toBeVisible();
  expect(api.posts).toHaveLength(2);
  expect(api.posts[1]!.body).toMatchObject({
    expectedDerivedBalance: { amount: "24.00", currency: "USD" },
    targetBalance: { amount: "25.00", currency: "USD" },
    note: "Keep retry focus",
  });
  expect(api.pageErrors).toEqual([]);
  expect(
    api.consoleErrors.filter(
      (message) => !/Failed to load resource.*(409|503)/.test(message),
    ),
  ).toEqual([]);
});

test("clears the target when switching to an Account with another currency", async ({
  page,
  context,
}) => {
  await page.setViewportSize({ height: 900, width: 1280 });
  const originalAccount = {
    id: baseAccounts[0].id,
    name: "Old cash",
    status: "archived" as const,
  };
  const cnyAccount = {
    id: baseAccounts[1].id,
    name: "Yuan cash",
    status: "active" as const,
  };
  const accounts = [
    accountFixture(baseAccounts[0], originalAccount),
    accountFixture(baseAccounts[1], { ...cnyAccount, currency: "CNY" }),
  ];
  const original = adjustmentTransaction({
    id: "ffffffff-ffff-4fff-8fff-ffffffffffff",
    account: originalAccount,
    correctionDelta: { amount: "5.00", currency: "USD" },
    note: "Original note",
  });
  const updated = adjustmentTransaction({
    ...original,
    account: cnyAccount,
    correctionDelta: { amount: "50.00", currency: "CNY" },
    note: "Cross currency replacement",
  });
  const api = await installApi(context, page, {
    accounts,
    transactions: [original],
  });
  api.contextResponse = async ({ accountId, route, transactionDate }) => {
    const selected = api.accounts.find((item) => item.id === accountId)!;
    const cny = selected.currency === "CNY";
    return route.fulfill({
      json: contextFixture({
        accountId: selected.id,
        amount: cny ? "100.00" : "20.00",
        currency: selected.currency,
        name: selected.name,
        status: selected.status,
        transactionDate,
      }),
    });
  };
  api.putOutcome = () => ({ outcome: "updated", transaction: updated });

  await page.goto(`/finance/transactions/${original.id}?ledger=${ledger.id}`);
  await page.getByRole("button", { name: /^编辑：Balance Adjustment/ }).click();
  const dialog = page.getByRole("dialog", { name: "编辑 Balance Adjustment" });
  const target = dialog.getByRole("textbox", { name: "目标余额" });
  await expect(target).toBeEnabled();
  const note = dialog.getByRole("textbox", { name: "备注" });
  await target.fill("30.00");
  await note.fill("Keep target note");
  await expect(dialog.getByText("+10.00 USD")).toBeVisible();
  const accountSelect = dialog.getByRole("combobox", { name: "Account" });
  await accountSelect.selectOption(cnyAccount.id);
  await expect(target).toHaveValue("");
  await expect(dialog.getByRole("button", { name: "保存调整" })).toBeDisabled();
  await expect(dialog.getByText("+50.00 CNY")).toHaveCount(0);
  await expect(dialog.getByText("100.00 CNY", { exact: true })).toBeVisible();
  await expect(target).toBeEnabled();
  await expect(target).toHaveValue("");
  await expect(note).toHaveValue("Keep target note");
  await target.fill("150.00");
  await expect(dialog.getByText("+50.00 CNY")).toBeVisible();
  await dialog.getByRole("button", { name: "保存调整" }).click();
  await expect(dialog).not.toBeVisible();
  await expect(
    page.getByRole("status").filter({ hasText: "已更新Balance Adjustment。" }),
  ).toBeVisible();
  expect(api.puts).toHaveLength(1);
  expect(api.puts[0]!.body).toEqual({
    accountId: cnyAccount.id,
    expectedAccountNature: "asset",
    expectedDerivedBalance: { amount: "100.00", currency: "CNY" },
    note: "Keep target note",
    targetBalance: { amount: "150.00", currency: "CNY" },
    transactionDate: original.transactionDate,
  });
  expect(api.pageErrors).toEqual([]);
  expect(api.consoleErrors).toEqual([]);
});

test("requires confirmation when a passive Account refresh changes the currency", async ({
  page,
  context,
}) => {
  await page.setViewportSize({ height: 900, width: 1280 });
  const activeOriginal = {
    id: baseAccounts[0].id,
    name: "Operating cash",
    status: "active" as const,
  };
  const accounts = [
    accountFixture(baseAccounts[0], activeOriginal),
    accountFixture(baseAccounts[1], {
      id: baseAccounts[1].id,
      name: "Reserve cash",
      status: "active",
    }),
  ];
  const original = adjustmentTransaction({
    id: "abababab-abab-4bab-8bab-abababababab",
    account: activeOriginal,
    correctionDelta: { amount: "5.00", currency: "USD" },
    note: "Original note",
  });
  const updated = adjustmentTransaction({
    ...original,
    correctionDelta: { amount: "50.00", currency: "CNY" },
    note: "Confirmed currency replacement",
  });
  const api = await installApi(context, page, {
    accounts,
    transactions: [original],
  });
  api.contextResponse = async ({ accountId, route, transactionDate }) => {
    const selected = api.accounts.find((item) => item.id === accountId)!;
    const cny = selected.currency === "CNY";
    return route.fulfill({
      json: contextFixture({
        accountId: selected.id,
        amount: cny ? "100.00" : "20.00",
        currency: selected.currency,
        name: selected.name,
        status: selected.status,
        transactionDate,
      }),
    });
  };
  api.putOutcome = () => ({ outcome: "updated", transaction: updated });

  await page.goto(`/finance/transactions/${original.id}?ledger=${ledger.id}`);
  await page.getByRole("button", { name: /^编辑：Balance Adjustment/ }).click();
  const dialog = page.getByRole("dialog", { name: "编辑 Balance Adjustment" });
  const target = dialog.getByRole("textbox", { name: "目标余额" });
  await expect(target).toBeEnabled();
  const note = dialog.getByRole("textbox", { name: "备注" });
  await target.fill("30.00");
  await note.fill("Keep currency note");
  await expect(dialog.getByText("+10.00 USD")).toBeVisible();

  api.accounts = api.accounts.map((item) =>
    item.id === original.account.id
      ? accountFixture(baseAccounts[0], { ...activeOriginal, currency: "CNY" })
      : item,
  );
  await page.evaluate(() =>
    window.dispatchEvent(new Event("visibilitychange")),
  );
  await expect(dialog.getByText(/币种已变化/)).toBeVisible();
  await expect(dialog.getByText(/旧目标金额已清空/)).toBeVisible();
  await expect(target).toHaveValue("");
  await expect(target).toBeDisabled();
  await expect(dialog.getByText("+10.00 USD")).toHaveCount(0);
  await expect(note).toHaveValue("Keep currency note");
  await expect(dialog.getByRole("button", { name: "保存调整" })).toBeDisabled();
  expect(api.puts).toEqual([]);
  const confirm = dialog.getByRole("button", {
    name: "确认刷新后的 Account 币种",
  });
  await confirm.focus();
  await page.keyboard.press("Enter");
  await expect(dialog.getByText("100.00 CNY", { exact: true })).toBeVisible();
  await expect(target).toBeEnabled();
  await expect(target).toHaveValue("");
  await expect(note).toHaveValue("Keep currency note");
  await target.fill("150.00");
  await expect(dialog.getByText("+50.00 CNY")).toBeVisible();
  await dialog.getByRole("button", { name: "保存调整" }).click();
  await expect(dialog).not.toBeVisible();
  await expect(
    page.getByRole("status").filter({ hasText: "已更新Balance Adjustment。" }),
  ).toBeVisible();
  expect(api.puts).toHaveLength(1);
  expect(api.puts[0]!.body).toEqual({
    accountId: activeOriginal.id,
    expectedAccountNature: "asset",
    expectedDerivedBalance: { amount: "100.00", currency: "CNY" },
    note: "Keep currency note",
    targetBalance: { amount: "150.00", currency: "CNY" },
    transactionDate: original.transactionDate,
  });
  expect(api.pageErrors).toEqual([]);
  expect(api.consoleErrors).toEqual([]);
});

test("focuses replacement conflict retry after failure and the target after keyboard retry", async ({
  page,
  context,
}) => {
  await page.setViewportSize({ height: 900, width: 1280 });
  const originalAccount = {
    id: baseAccounts[0].id,
    name: "Old cash",
    status: "archived" as const,
  };
  const activeAccount = {
    id: baseAccounts[1].id,
    name: "Operating cash",
    status: "active" as const,
  };
  const accounts = [
    accountFixture(baseAccounts[0], originalAccount),
    accountFixture(baseAccounts[1], activeAccount),
  ];
  const original = adjustmentTransaction({
    id: "acacacac-acac-4cac-8cac-acacacacacac",
    account: originalAccount,
    correctionDelta: { amount: "5.00", currency: "USD" },
    note: "Original note",
  });
  const updated = adjustmentTransaction({
    ...original,
    note: "Keep edit retry focus",
    correctionDelta: { amount: "1.00", currency: "USD" },
  });
  const api = await installApi(context, page, {
    accounts,
    transactions: [original],
  });
  let retryFailed = false;
  api.contextResponse = async ({ accountId, route, transactionDate }) => {
    const selected = api.accounts.find((item) => item.id === accountId)!;
    if (api.puts.length > 0 && !retryFailed) {
      retryFailed = true;
      return route.fulfill({
        json: {
          code: "database_unavailable",
          detail: "Unavailable",
          status: 503,
          title: "Service Unavailable",
          type: "about:blank",
        },
        status: 503,
      });
    }
    return route.fulfill({
      json: contextFixture({
        accountId: selected.id,
        amount: api.puts.length === 0 ? "20.00" : "24.00",
        currency: "USD",
        name: selected.name,
        status: selected.status,
        transactionDate,
      }),
    });
  };
  api.putOutcome = (_body, _id, index) =>
    index === 1
      ? {
          code: "account_balance_changed",
          detail: "Changed",
          outcome: "problem",
          status: 409,
        }
      : { outcome: "updated", transaction: updated };

  await page.goto(`/finance/transactions/${original.id}?ledger=${ledger.id}`);
  await page.getByRole("button", { name: /^编辑：Balance Adjustment/ }).click();
  const dialog = page.getByRole("dialog", { name: "编辑 Balance Adjustment" });
  const target = dialog.getByRole("textbox", { name: "目标余额" });
  await expect(target).toBeEnabled();
  const note = dialog.getByRole("textbox", { name: "备注" });
  const save = dialog.getByRole("button", { name: "保存调整" });
  await target.fill("25.00");
  await note.fill("Keep edit retry focus");
  await save.click();
  await expect(dialog.getByText("调整上下文刷新失败")).toBeVisible();
  const retry = dialog.getByRole("button", { name: "重试上下文刷新" });
  await expect(retry).toBeFocused();
  await expect(target).toBeDisabled();
  await expect(target).toHaveValue("25.00");
  await expect(note).toHaveValue("Keep edit retry focus");
  await expect(save).toBeDisabled();
  expect(api.puts).toHaveLength(1);
  await expectAccessible(page);

  await page.keyboard.press("Enter");
  await expect(dialog.getByText("24.00 USD", { exact: true })).toBeVisible();
  await expect(target).toBeEnabled();
  await expect(target).toBeFocused();
  await expect(
    dialog.getByText("推导比较余额已从 20.00 USD 变为 24.00 USD。"),
  ).toBeVisible();
  await expect(dialog.getByText("+1.00 USD")).toBeVisible();
  await expect(save).toBeEnabled();
  await expectAccessible(page);
  await save.click();
  await expect(dialog).not.toBeVisible();
  await expect(
    page.getByRole("status").filter({ hasText: "已更新Balance Adjustment。" }),
  ).toBeVisible();
  expect(api.puts).toHaveLength(2);
  expect(api.puts[1]!.body).toMatchObject({
    accountId: originalAccount.id,
    expectedAccountNature: "asset",
    expectedDerivedBalance: { amount: "24.00", currency: "USD" },
    note: "Keep edit retry focus",
    targetBalance: { amount: "25.00", currency: "USD" },
  });
  expect(api.pageErrors).toEqual([]);
  expect(
    api.consoleErrors.filter(
      (message) => !/Failed to load resource.*(409|503)/.test(message),
    ),
  ).toEqual([]);
});

test("clears a creation target and requires currency confirmation after a passive refresh", async ({
  page,
  context,
}) => {
  await page.setViewportSize({ height: 900, width: 1280 });
  const selected = {
    id: baseAccounts[0].id,
    name: "Cash",
    status: "active" as const,
  };
  const accounts = [
    accountFixture(baseAccounts[0], selected),
    accountFixture(baseAccounts[1], {
      id: "22222222-2222-4222-8222-222222222227",
      name: "Old wallet",
      status: "archived",
      currency: "CNY",
    }),
  ];
  const api = await installApi(context, page, { accounts });
  api.contextResponse = async ({ accountId, route, transactionDate }) => {
    const account = api.accounts.find((item) => item.id === accountId)!;
    const cny = account.currency === "CNY";
    return route.fulfill({
      json: contextFixture({
        accountId: account.id,
        amount: cny ? "100.00" : "20.00",
        currency: account.currency,
        name: account.name,
        status: account.status,
        transactionDate,
      }),
    });
  };
  api.postOutcome = () => ({ kind: "noChange" });

  await page.goto(`/finance/transactions?ledger=${ledger.id}`);
  await page.getByRole("button", { name: "记录 Transaction" }).first().click();
  await page.getByRole("menuitem", { name: "Balance Adjustment" }).click();
  const dialog = page.getByRole("dialog", { name: "记录 Balance Adjustment" });
  await dialog.getByLabel("Transaction 日期").fill("2026-10-05");
  await expect(dialog.getByText("20.00 USD", { exact: true })).toBeVisible();
  const target = dialog.getByRole("textbox", { name: "目标余额" });
  const note = dialog.getByRole("textbox", { name: "备注" });
  const submit = dialog.getByRole("button", {
    name: "记录 Balance Adjustment",
  });
  await target.fill("30.00");
  await note.fill("Keep creation currency note");
  await expect(dialog.getByText("+10.00 USD")).toBeVisible();

  api.accounts = api.accounts.map((item) =>
    item.id === selected.id
      ? accountFixture(baseAccounts[0], { ...selected, currency: "CNY" })
      : item,
  );
  await page.evaluate(() =>
    window.dispatchEvent(new Event("visibilitychange")),
  );
  await expect(dialog.getByText(/币种已变化/)).toBeVisible();
  await expect(dialog.getByText(/旧目标金额已清空/)).toBeVisible();
  await expect(target).toHaveValue("");
  await expect(target).toBeDisabled();
  await expect(dialog.getByText("+10.00 USD")).toHaveCount(0);
  await expect(note).toHaveValue("Keep creation currency note");
  await expect(submit).toBeDisabled();
  expect(api.posts).toHaveLength(0);
  await expectAccessible(page);
  const confirm = dialog.getByRole("button", {
    name: "确认刷新后的 Account 币种",
  });
  await confirm.focus();
  await page.keyboard.press("Enter");
  await expect(dialog.getByText("100.00 CNY", { exact: true })).toBeVisible();
  await expect(target).toBeEnabled();
  await expect(target).toHaveValue("");
  await expect(note).toHaveValue("Keep creation currency note");
  await expectAccessible(page);
  await target.fill("150.00");
  await expect(dialog.getByText("+50.00 CNY")).toBeVisible();
  await submit.click();
  await expect(dialog).not.toBeVisible();
  expect(api.posts).toHaveLength(1);
  expect(api.posts[0]!.body).toEqual({
    accountId: selected.id,
    expectedAccountNature: "asset",
    expectedDerivedBalance: { amount: "100.00", currency: "CNY" },
    note: "Keep creation currency note",
    targetBalance: { amount: "150.00", currency: "CNY" },
    transactionDate: "2026-10-05",
  });
  expect(api.pageErrors).toEqual([]);
  expect(api.consoleErrors).toEqual([]);
});
