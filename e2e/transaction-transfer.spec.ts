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
import { enableFastQueryRetries } from "./support/fast-retry.ts";

const accessibilityTags = [
  "wcag2a",
  "wcag2aa",
  "wcag21a",
  "wcag21aa",
  "wcag22aa",
] as const;

type MoneyFixture = { amount: string; currency: "CNY" | "USD" };
type AccountFixture = {
  id: string;
  name: string;
  nature: "asset";
  currency: "CNY" | "USD";
  openingBalance: MoneyFixture;
  currentBalance: MoneyFixture;
  status: "active" | "archived";
  trackingStartDate: string;
};
type AccountRef = { id: string; name: string; status: string };
type TransferFixture = {
  id: string;
  ledgerId: string;
  kind: "internalTransfer";
  transactionDate: string;
  note: string | null;
  sourceAccount: AccountRef;
  destinationAccount: AccountRef;
  sourceAmount: MoneyFixture;
  destinationAmount: MoneyFixture;
};
type ProblemFixture = {
  code: string;
  status: number;
  title: string;
  detail: string;
};

const ledger = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "个人收支",
};
const currencies = [
  { code: "CNY", minorUnit: 2 },
  { code: "JPY", minorUnit: 0 },
  { code: "USD", minorUnit: 2 },
];
const account = (
  id: string,
  name: string,
  currency: "CNY" | "USD",
  status: "active" | "archived" = "active",
): AccountFixture => ({
  id,
  name,
  nature: "asset",
  currency,
  openingBalance: { amount: "0.00", currency },
  currentBalance: {
    amount: currency === "CNY" ? "200.00" : "100.00",
    currency,
  },
  status,
  trackingStartDate: "2026-01-01",
});
async function installApi(
  context: BrowserContext,
  page: Page,
  initialAccounts: AccountFixture[],
  initialTransactions: TransferFixture[] = [],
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
  let currentAccounts = [...initialAccounts];
  const transactions = [...initialTransactions];
  let rejectNextPost: ProblemFixture | null = null;
  let failAccountsOnReject = 0;
  let failAccountReads = 0;
  const accountRef = (id: string): AccountRef => {
    const found = currentAccounts.find((item) => item.id === id);
    if (!found) throw new Error(`Unknown Account fixture: ${id}`);
    return { id: found.id, name: found.name, status: found.status };
  };
  const problemBody = (problem: ProblemFixture) => ({
    type: "about:blank",
    ...problem,
  });
  await context.route("**/api/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const p = url.pathname;
    const method = request.method();
    const json = (body: unknown, status = 200) =>
      route.fulfill({ json: body, status });
    if (p === "/api/me") return json(submissionTestUser);
    if (p === "/api/finance/ledgers") return json([ledger]);
    if (p.endsWith("/currencies")) return json(currencies);
    if (p.endsWith("/categories")) return json([]);
    if (p.endsWith("/accounts")) {
      if (failAccountReads > 0) {
        failAccountReads -= 1;
        const problem = problemBody({
          code: "database_unavailable",
          status: 503,
          title: "Service Unavailable",
          detail: "Database unavailable.",
        });
        return route.fulfill({
          json: problem,
          status: 503,
        });
      }
      return json(currentAccounts);
    }
    if (p.endsWith("/overview")) {
      const month = url.searchParams.get("month") ?? "2026-12";
      return json({
        ledger,
        month,
        days: [
          {
            date: "2026-12-13",
            activityByCurrency: [],
            transactionCount: transactions.length,
            transactionCountByKind: {
              income: 0,
              expense: 0,
              internalTransfer: transactions.length,
              balanceAdjustment: 0,
            },
          },
        ],
        accounts: currentAccounts,
        financialPositionByCurrency: [],
        monthSummaryByCurrency: [],
      });
    }
    if (p.endsWith("/transactions")) {
      if (method === "POST") {
        if (rejectNextPost) {
          const problem = rejectNextPost;
          rejectNextPost = null;
          failAccountReads = failAccountsOnReject;
          failAccountsOnReject = 0;
          const body = problemBody(problem);
          return route.fulfill({
            json: {
              ...body,
              submissionReceipt: rejectedTransactionReceipt(
                request.headers()["idempotency-key"]!,
                ledger.id,
                body,
              ),
            },
            status: problem.status,
          });
        }
        const body = request.postDataJSON() as {
          amount: MoneyFixture;
          sourceAccountId: string;
          destinationAccountId: string;
          transactionDate: string;
          note: string | null;
        };
        const id = `bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb${posts.length + 1}`;
        posts.push({ key: request.headers()["idempotency-key"]!, body });
        transactions.unshift({
          id,
          ledgerId: ledger.id,
          kind: "internalTransfer",
          transactionDate: body.transactionDate,
          note: body.note,
          sourceAccount: accountRef(body.sourceAccountId),
          destinationAccount: accountRef(body.destinationAccountId),
          sourceAmount: body.amount,
          destinationAmount: body.amount,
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
      return json({ items: transactions, nextCursor: null });
    }
    const detail = /\/transactions\/([^/]+)$/.exec(p);
    if (detail && method === "GET") {
      const transaction = transactions.find((item) => item.id === detail[1]);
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
      if (index < 0) throw new Error(`Unknown Transaction: ${detail[1]}`);
      const body = request.postDataJSON() as {
        amount: MoneyFixture;
        sourceAccountId: string;
        destinationAccountId: string;
        transactionDate: string;
        note: string | null;
      };
      puts.push({ id: detail[1]!, body });
      const updated: TransferFixture = {
        ...transactions[index]!,
        transactionDate: body.transactionDate,
        note: body.note,
        sourceAccount: accountRef(body.sourceAccountId),
        destinationAccount: accountRef(body.destinationAccountId),
        sourceAmount: body.amount,
        destinationAmount: body.amount,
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
    setAccounts(next: AccountFixture[]) {
      currentAccounts = [...next];
    },
    rejectNextPost(problem: ProblemFixture, failAccounts = 0) {
      rejectNextPost = problem;
      failAccountsOnReject = failAccounts;
    },
    failNextAccountReads(count: number) {
      failAccountReads = count;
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

test("records a transfer from Transactions with localized validation and keyboard dismissal", async ({
  page,
  context,
}) => {
  const [
    sourceId,
    duplicateSourceId,
    savingsId,
    archivedId,
    cnyId,
    cnySavingsId,
  ] = [
    "22222222-2222-4222-8222-222222222231",
    "22222222-2222-4222-8222-222222222232",
    "22222222-2222-4222-8222-222222222233",
    "22222222-2222-4222-8222-222222222234",
    "22222222-2222-4222-8222-222222222235",
    "22222222-2222-4222-8222-222222222236",
  ];
  const accounts = [
    account(sourceId, "现金（已归档）", "USD"),
    account(duplicateSourceId, "现金（已归档）", "USD"),
    account(savingsId, "储蓄", "USD"),
    account(archivedId, "旧钱包", "CNY", "archived"),
    account(cnyId, "人民币钱包", "CNY"),
    account(cnySavingsId, "人民币储蓄", "CNY"),
  ];
  const api = await installApi(context, page, accounts);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`/finance/transactions?ledger=${ledger.id}`);
  const trigger = page
    .getByRole("group", { name: "Transaction 历史操作" })
    .getByRole("button", { name: "记录 Transaction", exact: true });
  await expect(trigger).toBeEnabled();
  await trigger.focus();
  await page.keyboard.press("Enter");
  const menu = page.getByRole("menu");
  await expect(menu).toBeVisible();
  await menu.getByRole("menuitem", { name: "Internal Transfer" }).focus();
  await page.keyboard.press("Enter");

  let dialog = page.getByRole("dialog", { name: "记录 Internal Transfer" });
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveAttribute("lang", "zh-CN");
  const heading = dialog.getByRole("heading", {
    name: "记录 Internal Transfer",
  });
  await expect(heading).toBeVisible();
  await expect(
    heading.getByText("Internal Transfer", { exact: true }),
  ).toHaveAttribute("lang", "en");
  const source = dialog.getByRole("combobox", { name: "转出 Account" });
  const destination = dialog.getByRole("combobox", { name: "转入 Account" });
  await expect(source).toBeFocused();
  await expect(source).toHaveValue(sourceId);
  await page.keyboard.press("Escape");
  await expect(dialog).not.toBeVisible();
  await expect(trigger).toBeFocused();

  await trigger.click();
  await menu.getByRole("menuitem", { name: "Internal Transfer" }).click();
  dialog = page.getByRole("dialog", { name: "记录 Internal Transfer" });
  await expect(dialog).toBeVisible();
  await expect(source).toHaveValue(sourceId);
  await expect(
    source.getByRole("option", {
      name: `现金（已归档）（启用）（Account ID ${sourceId}） · USD`,
    }),
  ).toHaveCount(1);
  await expect(
    source.getByRole("option", {
      name: `现金（已归档）（启用）（Account ID ${duplicateSourceId}） · USD`,
    }),
  ).toHaveCount(1);
  await expect(
    destination.getByRole("option", {
      name: `现金（已归档）（启用）（Account ID ${duplicateSourceId}） · USD`,
    }),
  ).toHaveCount(1);
  await expect(
    destination.getByRole("option", { name: "储蓄 · USD" }),
  ).toHaveCount(1);
  await expect(
    destination.getByRole("option", { name: /旧钱包|人民币钱包/ }),
  ).toHaveCount(0);
  await expect(dialog.getByRole("combobox", { name: "Category" })).toHaveCount(
    0,
  );
  const amount = dialog.getByRole("textbox", { name: "金额" });
  const date = dialog.getByLabel("Transaction 日期");
  const note = dialog.getByRole("textbox", { name: "备注" });
  await expect(amount).toHaveAccessibleDescription(
    "金额币种：USD，由转出 Account 决定。",
  );
  const submit = dialog.getByRole("button", { name: "记录 Internal Transfer" });
  await submit.click();
  await expect(destination).toBeFocused();
  await expect(destination).toHaveAccessibleErrorMessage(
    "请选择不同的、同币种的启用转入 Account。",
  );
  await destination.selectOption(savingsId);
  await amount.fill("1.234");
  await submit.click();
  await expect(amount).toBeFocused();
  await expect(amount).toHaveAccessibleErrorMessage(
    "USD 金额最多支持 2 位小数。",
  );
  await amount.fill("9007199254740993.25");
  const today = await page.evaluate(() => {
    const now = new Date();
    return [
      now.getFullYear(),
      String(now.getMonth() + 1).padStart(2, "0"),
      String(now.getDate()).padStart(2, "0"),
    ].join("-");
  });
  await expect(date).toHaveValue(today);
  await date.fill("2026-12-13");
  await note.fill("  Exact transfer note  ");
  await expectNoAxe(page);
  await submit.click();
  await expect(dialog).not.toBeVisible();
  expect(api.posts).toHaveLength(1);
  expect(api.posts[0]!.body).toEqual({
    amount: { amount: "9007199254740993.25", currency: "USD" },
    destinationAccountId: savingsId,
    kind: "internalTransfer",
    note: "Exact transfer note",
    sourceAccountId: sourceId,
    transactionDate: "2026-12-13",
  });
  await expect(
    page
      .getByRole("status")
      .filter({ hasText: /^已记录 Internal Transfer。$/ }),
  ).toHaveText("已记录 Internal Transfer。");
  const row = page.getByRole("row", {
    name: "Internal Transfer，2026-12-13，Transaction ID bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1",
  });
  await expect(row).toContainText("9,007,199,254,740,993.25 USD");
  await expect(trigger).toBeFocused();
  api.assertNoErrors();
});

test("starts Overview transfer on the selected date, preserves Quick Entry and edits archived roles", async ({
  page,
  context,
}) => {
  const archivedSourceId = "22222222-2222-4222-8222-222222222241";
  const archivedDestinationId = "22222222-2222-4222-8222-222222222242";
  const cnySourceId = "22222222-2222-4222-8222-222222222243";
  const cnyDestinationId = "22222222-2222-4222-8222-222222222244";
  const archivedTransactionId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4";
  const accounts = [
    account(archivedSourceId, "旧转出", "CNY", "archived"),
    account(archivedDestinationId, "旧转入", "CNY", "archived"),
    account(cnySourceId, "人民币钱包", "CNY"),
    account(cnyDestinationId, "人民币储蓄", "CNY"),
  ];
  const archivedTransfer: TransferFixture = {
    id: archivedTransactionId,
    ledgerId: ledger.id,
    kind: "internalTransfer",
    transactionDate: "2026-12-13",
    note: "历史转账",
    sourceAccount: {
      id: archivedSourceId,
      name: "旧转出",
      status: "archived",
    },
    destinationAccount: {
      id: archivedDestinationId,
      name: "旧转入",
      status: "archived",
    },
    sourceAmount: { amount: "35.00", currency: "CNY" },
    destinationAmount: { amount: "35.00", currency: "CNY" },
  };
  const api = await installApi(context, page, accounts, [archivedTransfer]);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(
    `/finance/overview?ledger=${ledger.id}&month=2026-12&date=2026-12-13`,
  );
  const quickEntry = page.getByRole("form", { name: "快速记账" });
  const quickAmount = quickEntry.getByRole("textbox", { name: "金额" });
  await quickAmount.fill("5.00");
  const secondary = page.getByRole("button", {
    name: "其他 Transaction 操作",
  });
  await expect(secondary).toBeEnabled();
  await secondary.click();
  await page.getByRole("menuitem", { name: "Internal Transfer" }).click();
  let dialog = page.getByRole("dialog", { name: "记录 Internal Transfer" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel("Transaction 日期")).toHaveValue("2026-12-13");
  await page.keyboard.press("Escape");
  await expect(dialog).not.toBeVisible();
  await expect(secondary).toBeFocused();
  await expect(quickAmount).toHaveValue("5.00");
  await secondary.click();
  await page.getByRole("menuitem", { name: "Internal Transfer" }).click();
  dialog = page.getByRole("dialog", { name: "记录 Internal Transfer" });
  await expect(dialog).toBeVisible();
  const source = dialog.getByRole("combobox", { name: "转出 Account" });
  const destination = dialog.getByRole("combobox", { name: "转入 Account" });
  await expect(source).toHaveValue(cnySourceId);
  await expect(dialog.getByLabel("Transaction 日期")).toHaveValue("2026-12-13");
  await expect(
    destination.getByRole("option", { name: "人民币储蓄 · CNY" }),
  ).toHaveCount(1);
  await expect(
    destination.getByRole("option", { name: /旧转出|旧转入/ }),
  ).toHaveCount(0);
  await expect(dialog.getByRole("combobox", { name: "Category" })).toHaveCount(
    0,
  );
  await destination.selectOption(cnyDestinationId);
  await dialog.getByRole("textbox", { name: "金额" }).fill("25.00");
  await dialog.getByRole("textbox", { name: "备注" }).fill("Overview transfer");
  await expectNoAxe(page);
  await dialog.getByRole("button", { name: "记录 Internal Transfer" }).click();
  await expect(dialog).not.toBeVisible();
  expect(api.posts).toHaveLength(1);
  expect(api.posts[0]!.body).toEqual({
    amount: { amount: "25.00", currency: "CNY" },
    destinationAccountId: cnyDestinationId,
    kind: "internalTransfer",
    note: "Overview transfer",
    sourceAccountId: cnySourceId,
    transactionDate: "2026-12-13",
  });
  await expect(quickAmount).toHaveValue("5.00");
  await expect(page).toHaveURL(
    `/finance/overview?ledger=${ledger.id}&month=2026-12&date=2026-12-13`,
  );
  await expect(secondary).toBeFocused();

  await page.goto(
    `/finance/transactions/${archivedTransactionId}?ledger=${ledger.id}`,
  );
  const editButton = page.getByRole("button", {
    name: /^编辑：Internal Transfer/,
  });
  await editButton.focus();
  await page.keyboard.press("Enter");
  dialog = page.getByRole("dialog", { name: "编辑 Internal Transfer" });
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveAttribute("lang", "zh-CN");
  const editSource = dialog.getByRole("combobox", { name: "转出 Account" });
  const editDestination = dialog.getByRole("combobox", {
    name: "转入 Account",
  });
  await expect(editSource).toHaveValue(archivedSourceId);
  await expect(editDestination).toHaveValue(archivedDestinationId);
  await expect(
    editSource.getByRole("option", { name: "旧转出（已归档） · CNY" }),
  ).toHaveCount(1);
  await expect(
    editSource.getByRole("option", { name: "旧转入（已归档） · CNY" }),
  ).toHaveCount(0);
  await expect(
    editDestination.getByRole("option", { name: "旧转入（已归档） · CNY" }),
  ).toHaveCount(1);
  await expect(
    editDestination.getByRole("option", { name: "旧转出（已归档） · CNY" }),
  ).toHaveCount(0);
  await expect(dialog.getByRole("combobox", { name: "Category" })).toHaveCount(
    0,
  );
  await expect(
    dialog.getByRole("textbox", { name: "金额" }),
  ).toHaveAccessibleDescription("金额币种：CNY。");
  const editNote = dialog.getByRole("textbox", { name: "备注" });
  await editNote.fill("更正后的转账");
  await expectNoAxe(page);
  await dialog.getByRole("button", { name: "保存更改" }).click();
  await expect(dialog).not.toBeVisible();
  expect(api.puts).toEqual([
    {
      id: archivedTransactionId,
      body: {
        amount: { amount: "35.00", currency: "CNY" },
        destinationAccountId: archivedDestinationId,
        kind: "internalTransfer",
        note: "更正后的转账",
        sourceAccountId: archivedSourceId,
        transactionDate: "2026-12-13",
      },
    },
  ]);
  await expect(page.getByRole("article")).toContainText("更正后的转账");
  await expect(editButton).toBeFocused();
  api.assertNoErrors();
});

test("explains the absence of a compatible pair inside the refreshed dialog without invalid choices", async ({
  page,
  context,
}) => {
  const sourceId = "22222222-2222-4222-8222-222222222271";
  const destinationId = "22222222-2222-4222-8222-222222222272";
  const accounts = [
    account(sourceId, "现金", "USD"),
    account(destinationId, "储蓄", "USD"),
  ];
  const api = await installApi(context, page, accounts);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`/finance/transactions?ledger=${ledger.id}`);
  await page
    .getByRole("group", { name: "Transaction 历史操作" })
    .getByRole("button", { name: "记录 Transaction", exact: true })
    .click();
  await page.getByRole("menuitem", { name: "Internal Transfer" }).click();
  const dialog = page.getByRole("dialog", { name: "记录 Internal Transfer" });
  const source = dialog.getByRole("combobox", { name: "转出 Account" });
  const destination = dialog.getByRole("combobox", { name: "转入 Account" });
  const amount = dialog.getByRole("textbox", { name: "金额" });
  const date = dialog.getByLabel("Transaction 日期");
  const note = dialog.getByRole("textbox", { name: "备注" });
  await destination.selectOption(destinationId);
  await amount.fill("10.00");
  await date.fill("2026-12-13");
  await note.fill("Keep no-pair draft");
  api.setAccounts([
    account(sourceId, "现金", "USD"),
    account(destinationId, "储蓄", "CNY"),
  ]);
  await page.evaluate(() =>
    window.dispatchEvent(new Event("visibilitychange")),
  );
  await expect(
    dialog.getByRole("alert").filter({ hasText: "无法完成 Internal Transfer" }),
  ).toContainText(
    "Internal Transfer 需要两个不同的启用 Account，且币种相同。请前往 Accounts 新建或取消归档 Account。",
  );
  await expect(
    dialog.getByRole("button", { name: "管理 Accounts" }),
  ).toHaveAttribute("href", `/finance/accounts?ledger=${ledger.id}`);
  await expect(source).toBeDisabled();
  await expect(destination).toBeDisabled();
  await expect(
    dialog.getByRole("button", { name: "记录 Internal Transfer" }),
  ).toBeDisabled();
  await expect(amount).toHaveValue("10.00");
  await expect(date).toHaveValue("2026-12-13");
  await expect(note).toHaveValue("Keep no-pair draft");
  await expectNoAxe(page);
  api.assertNoErrors();
});

test("recovers stale destination currency and failed Account refresh without substituting a destination", async ({
  page,
  context,
}) => {
  await enableFastQueryRetries(page);
  const sourceId = "22222222-2222-4222-8222-222222222251";
  const destinationId = "22222222-2222-4222-8222-222222222252";
  const alternateDestinationId = "22222222-2222-4222-8222-222222222253";
  const accounts = [
    account(sourceId, "现金", "USD"),
    account(destinationId, "储蓄", "USD"),
    account(alternateDestinationId, "备用金", "USD"),
  ];
  const api = await installApi(context, page, accounts);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`/finance/transactions?ledger=${ledger.id}`);
  await page
    .getByRole("group", { name: "Transaction 历史操作" })
    .getByRole("button", { name: "记录 Transaction", exact: true })
    .click();
  await page.getByRole("menuitem", { name: "Internal Transfer" }).click();
  const dialog = page.getByRole("dialog", { name: "记录 Internal Transfer" });
  const source = dialog.getByRole("combobox", { name: "转出 Account" });
  const destination = dialog.getByRole("combobox", { name: "转入 Account" });
  const amount = dialog.getByRole("textbox", { name: "金额" });
  const date = dialog.getByLabel("Transaction 日期");
  const note = dialog.getByRole("textbox", { name: "备注" });
  await destination.selectOption(destinationId);
  await amount.fill("50.00");
  await date.fill("2026-12-13");
  await note.fill("Keep stale draft");
  api.setAccounts([
    account(sourceId, "现金", "USD"),
    account(destinationId, "储蓄", "CNY"),
    account(alternateDestinationId, "备用金", "USD"),
  ]);
  api.rejectNextPost(
    {
      code: "validation_error",
      status: 422,
      title: "Unprocessable Entity",
      detail: "Transfer Accounts and amount must use the same currency.",
    },
    4,
  );
  const submit = dialog.getByRole("button", { name: "记录 Internal Transfer" });
  await submit.click();
  const retry = dialog.getByRole("button", {
    name: /重试加载\s*Account/,
  });
  await expect(retry).toBeVisible({ timeout: 15_000 });
  const recoveryAlert = dialog
    .getByRole("alert")
    .filter({ hasText: "无法刷新 Account" });
  await expect(recoveryAlert).toContainText(
    "无法刷新 Account。请先重试 Account 刷新后再提交此 Internal Transfer。",
  );
  await expectNoAxe(page);
  await expect(dialog.getByRole("button", { name: /重试/ })).toHaveCount(1);
  await expect(submit).toBeDisabled();
  await expect(source).toHaveValue(sourceId);
  await expect(destination).toHaveValue(destinationId);
  await expect(amount).toHaveValue("50.00");
  await expect(date).toHaveValue("2026-12-13");
  await expect(note).toHaveValue("Keep stale draft");
  expect(api.posts).toHaveLength(0);
  await retry.click();
  await expect(retry).toHaveAttribute("aria-disabled", "true");
  await expect(
    dialog.getByText("Account数据已恢复。", { exact: true }),
  ).toBeVisible();
  await expectNoAxe(page);
  await expect(destination).toBeFocused();
  await expect(destination).toHaveAccessibleErrorMessage(
    "所选转入 Account 储蓄 的币种已改变。请重新选择兼容的转入 Account；其他输入已保留。",
  );
  await expect(source).toHaveValue(sourceId);
  await expect(destination).toHaveValue(destinationId);
  await expect(
    destination.getByRole("option", {
      name: `储蓄（Account ID ${destinationId}）（不可用）`,
    }),
  ).toBeDisabled();
  await expect(amount).toHaveValue("50.00");
  await expect(note).toHaveValue("Keep stale draft");
  await destination.selectOption(alternateDestinationId);
  await expect(destination).not.toHaveAttribute("aria-invalid", "true");
  await submit.click();
  await expect(dialog).not.toBeVisible();
  expect(api.posts).toHaveLength(1);
  expect(api.posts[0]!.body).toEqual({
    amount: { amount: "50.00", currency: "USD" },
    destinationAccountId: alternateDestinationId,
    kind: "internalTransfer",
    note: "Keep stale draft",
    sourceAccountId: sourceId,
    transactionDate: "2026-12-13",
  });
  await expect(
    page.getByRole("row", {
      name: "Internal Transfer，2026-12-13，Transaction ID bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1",
    }),
  ).toBeVisible();
  api.assertNoErrors([
    {
      status: 503,
      statusText: "Service Unavailable",
      urls: [apiUrl(page, `/api/finance/ledgers/${ledger.id}/accounts`)],
    },
    {
      status: 422,
      statusText: "Unprocessable Entity",
      urls: [apiUrl(page, `/api/finance/ledgers/${ledger.id}/transactions`)],
    },
  ]);
});

test("requires explicit reselection after passive background currency changes without retargeting the draft", async ({
  page,
  context,
}) => {
  const sourceId = "22222222-2222-4222-8222-222222222281";
  const destinationId = "22222222-2222-4222-8222-222222222282";
  const accounts = [
    account(sourceId, "现金{account}", "USD"),
    account(destinationId, "储蓄{category}", "USD"),
  ];
  const api = await installApi(context, page, accounts);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`/finance/transactions?ledger=${ledger.id}`);
  await page
    .getByRole("group", { name: "Transaction 历史操作" })
    .getByRole("button", { name: "记录 Transaction", exact: true })
    .click();
  await page.getByRole("menuitem", { name: "Internal Transfer" }).click();
  const dialog = page.getByRole("dialog", { name: "记录 Internal Transfer" });
  const source = dialog.getByRole("combobox", { name: "转出 Account" });
  const destination = dialog.getByRole("combobox", { name: "转入 Account" });
  const amount = dialog.getByRole("textbox", { name: "金额" });
  const date = dialog.getByLabel("Transaction 日期");
  const note = dialog.getByRole("textbox", { name: "备注" });
  await destination.selectOption(destinationId);
  await amount.fill("50.00");
  await date.fill("2026-12-13");
  await note.fill("Keep passive currency draft");

  api.setAccounts([
    account(sourceId, "现金{account}", "CNY"),
    account(destinationId, "储蓄{category}", "CNY"),
  ]);
  await page.evaluate(() =>
    window.dispatchEvent(new Event("visibilitychange")),
  );
  await expect(source).toHaveAttribute("aria-invalid", "true");
  await expect(destination).toHaveAttribute("aria-invalid", "true");
  const sourceErrorId = await source.getAttribute("aria-errormessage");
  const destinationErrorId =
    await destination.getAttribute("aria-errormessage");
  await expect(dialog.locator(`#${sourceErrorId}`)).toHaveText(
    "所选转出 Account 现金{account} 的币种已改变。请重新选择有效的转出 Account；其他输入已保留。",
  );
  await expect(dialog.locator(`#${destinationErrorId}`)).toHaveText(
    "所选转入 Account 储蓄{category} 的币种已改变。请重新选择兼容的转入 Account；其他输入已保留。",
  );
  await expect(dialog).not.toContainText("现金Account");
  await expect(dialog).not.toContainText("储蓄Category");
  await expect(source).toBeFocused();
  await expect(source).toHaveValue(sourceId);
  await expect(destination).toHaveValue(destinationId);
  await expect(amount).toHaveValue("50.00");
  await expect(date).toHaveValue("2026-12-13");
  await expect(note).toHaveValue("Keep passive currency draft");
  await expect(amount).toHaveAccessibleDescription(
    "金额币种：CNY，由转出 Account 决定。",
  );
  await expect(
    source.getByRole("option", { name: "现金{account} · CNY" }),
  ).toHaveCount(1);
  await expect(
    destination.getByRole("option", { name: "储蓄{category} · CNY" }),
  ).toHaveCount(1);
  await expectNoAxe(page);
  const submit = dialog.getByRole("button", { name: "记录 Internal Transfer" });
  await submit.click();
  await expect(source).toBeFocused();
  expect(api.posts).toHaveLength(0);

  await source.selectOption("");
  await source.selectOption(sourceId);
  await destination.selectOption("");
  await destination.selectOption(destinationId);
  await expect(source).not.toHaveAttribute("aria-invalid", "true");
  await expect(destination).not.toHaveAttribute("aria-invalid", "true");
  await submit.click();
  await expect(dialog).not.toBeVisible();
  expect(api.posts).toHaveLength(1);
  expect(api.posts[0]!.body).toEqual({
    amount: { amount: "50.00", currency: "CNY" },
    destinationAccountId: destinationId,
    kind: "internalTransfer",
    note: "Keep passive currency draft",
    sourceAccountId: sourceId,
    transactionDate: "2026-12-13",
  });
  api.assertNoErrors();
});

test("recomputes refreshed transfer identities by ID across rename, swap, duplicates, blank, collisions and disappearance", async ({
  page,
  context,
}) => {
  const sourceId = "22222222-2222-4222-8222-222222222291";
  const destinationId = "22222222-2222-4222-8222-222222222292";
  const extraId = "22222222-2222-4222-8222-222222222293";
  const archivedId = "22222222-2222-4222-8222-222222222294";
  const source = account(sourceId, "现金", "USD");
  const destination = account(destinationId, "储蓄", "USD");
  const extra = account(extraId, "备用金", "USD");
  const api = await installApi(context, page, [source, destination, extra]);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`/finance/transactions?ledger=${ledger.id}`);
  await page
    .getByRole("group", { name: "Transaction 历史操作" })
    .getByRole("button", { name: "记录 Transaction", exact: true })
    .click();
  await page.getByRole("menuitem", { name: "Internal Transfer" }).click();
  const dialog = page.getByRole("dialog", { name: "记录 Internal Transfer" });
  const sourceChoice = dialog.getByRole("combobox", { name: "转出 Account" });
  const destinationChoice = dialog.getByRole("combobox", {
    name: "转入 Account",
  });
  const amount = dialog.getByRole("textbox", { name: "金额" });
  const date = dialog.getByLabel("Transaction 日期");
  const note = dialog.getByRole("textbox", { name: "备注" });
  await destinationChoice.selectOption(destinationId);
  await amount.fill("18.00");
  await date.fill("2026-12-13");
  await note.fill("Dynamic identity draft");

  api.setAccounts([
    account(sourceId, "储蓄", "USD"),
    account(destinationId, "现金", "USD"),
    extra,
  ]);
  await page.evaluate(() =>
    window.dispatchEvent(new Event("visibilitychange")),
  );
  await expect(
    sourceChoice.getByRole("option", { name: "储蓄 · USD" }),
  ).toHaveCount(1);
  await expect(
    sourceChoice.getByRole("option", { name: "现金 · USD" }),
  ).toHaveAttribute("value", destinationId);
  await expect(sourceChoice).toHaveValue(sourceId);
  await expect(destinationChoice).toHaveValue(destinationId);

  api.setAccounts([
    account(sourceId, "现金", "USD"),
    account(destinationId, "现金", "USD"),
    account(extraId, "   ", "USD"),
  ]);
  await page.evaluate(() =>
    window.dispatchEvent(new Event("visibilitychange")),
  );
  await expect(
    sourceChoice.getByRole("option", {
      name: `现金（Account ID ${sourceId}） · USD`,
    }),
  ).toHaveAttribute("value", sourceId);
  await expect(
    sourceChoice.getByRole("option", {
      name: `现金（Account ID ${destinationId}） · USD`,
    }),
  ).toHaveAttribute("value", destinationId);
  await expect(
    sourceChoice.getByRole("option", {
      name: `Account（Account ID ${extraId}） · USD`,
    }),
  ).toHaveAttribute("value", extraId);

  api.setAccounts([
    account(sourceId, "现金（已归档）", "USD"),
    account(destinationId, "现金（已归档）", "USD"),
    extra,
    account(archivedId, "现金（已归档）", "USD", "archived"),
  ]);
  await page.evaluate(() =>
    window.dispatchEvent(new Event("visibilitychange")),
  );
  await expect(
    sourceChoice.getByRole("option", {
      name: `现金（已归档）（启用）（Account ID ${sourceId}） · USD`,
    }),
  ).toHaveAttribute("value", sourceId);
  await expect(
    destinationChoice.getByRole("option", {
      name: `现金（已归档）（启用）（Account ID ${destinationId}） · USD`,
    }),
  ).toHaveAttribute("value", destinationId);
  await expect(
    sourceChoice.getByRole("option", { name: new RegExp(archivedId) }),
  ).toHaveCount(0);

  api.setAccounts([
    account(sourceId, "现金（已归档）", "USD"),
    extra,
    account(archivedId, "现金（已归档）", "USD", "archived"),
  ]);
  await page.evaluate(() =>
    window.dispatchEvent(new Event("visibilitychange")),
  );
  const unavailable = destinationChoice.getByRole("option", {
    name: `现金（已归档）（启用）（Account ID ${destinationId}）（不可用）`,
  });
  await expect(unavailable).toBeDisabled();
  await expect(destinationChoice).toHaveValue(destinationId);
  await expect(sourceChoice).toHaveValue(sourceId);
  await expect(amount).toHaveValue("18.00");
  await expect(date).toHaveValue("2026-12-13");
  await expect(note).toHaveValue("Dynamic identity draft");
  await expectNoAxe(page);
  const submit = dialog.getByRole("button", { name: "记录 Internal Transfer" });
  await submit.click();
  await expect(destinationChoice).toBeFocused();
  expect(api.posts).toHaveLength(0);
  await destinationChoice.selectOption(extraId);
  await submit.click();
  await expect(dialog).not.toBeVisible();
  expect(api.posts).toHaveLength(1);
  expect(api.posts[0]!.body).toEqual({
    amount: { amount: "18.00", currency: "USD" },
    destinationAccountId: extraId,
    kind: "internalTransfer",
    note: "Dynamic identity draft",
    sourceAccountId: sourceId,
    transactionDate: "2026-12-13",
  });
  api.assertNoErrors();
});

test("auto-recovers a failed conflict refresh on window focus without retrying manually", async ({
  page,
  context,
}) => {
  await enableFastQueryRetries(page);
  const sourceId = "22222222-2222-4222-8222-2222222222a1";
  const destinationId = "22222222-2222-4222-8222-2222222222a2";
  const alternateDestinationId = "22222222-2222-4222-8222-2222222222a3";
  const accounts = [
    account(sourceId, "现金", "USD"),
    account(destinationId, "储蓄", "USD"),
    account(alternateDestinationId, "备用金", "USD"),
  ];
  const api = await installApi(context, page, accounts);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`/finance/transactions?ledger=${ledger.id}`);
  await page
    .getByRole("group", { name: "Transaction 历史操作" })
    .getByRole("button", { name: "记录 Transaction", exact: true })
    .click();
  await page.getByRole("menuitem", { name: "Internal Transfer" }).click();
  const dialog = page.getByRole("dialog", { name: "记录 Internal Transfer" });
  const destination = dialog.getByRole("combobox", { name: "转入 Account" });
  const amount = dialog.getByRole("textbox", { name: "金额" });
  const date = dialog.getByLabel("Transaction 日期");
  const note = dialog.getByRole("textbox", { name: "备注" });
  await destination.selectOption(destinationId);
  await amount.fill("27.50");
  await date.fill("2026-12-13");
  await note.fill("Auto recovery browser draft");
  api.rejectNextPost(
    {
      code: "finance_account_archived",
      status: 409,
      title: "Conflict",
      detail: "Account is archived.",
    },
    4,
  );
  const submit = dialog.getByRole("button", { name: "记录 Internal Transfer" });
  await submit.click();
  await expect(
    dialog.getByRole("button", { name: /重试加载\s*Account/ }),
  ).toBeVisible({ timeout: 15_000 });
  expect(api.posts).toHaveLength(0);

  api.setAccounts([
    account(sourceId, "现金", "USD"),
    account(destinationId, "储蓄", "USD", "archived"),
    account(alternateDestinationId, "备用金", "USD"),
  ]);
  await page.evaluate(() =>
    window.dispatchEvent(new Event("visibilitychange")),
  );
  await expect(destination).toHaveAttribute("aria-invalid", "true");
  const destinationErrorId =
    await destination.getAttribute("aria-errormessage");
  await expect(dialog.locator(`#${destinationErrorId}`)).toHaveText(
    "所选转入 Account 储蓄（已归档） 已不可用。请选择其他兼容的启用转入 Account；其他输入已保留。",
  );
  await expect(destination).toBeFocused();
  await expect(destination).toHaveValue(destinationId);
  await expect(amount).toHaveValue("27.50");
  await expect(date).toHaveValue("2026-12-13");
  await expect(note).toHaveValue("Auto recovery browser draft");
  await expect(
    destination.getByRole("option", {
      name: `储蓄（已归档）（Account ID ${destinationId}）（不可用）`,
    }),
  ).toBeDisabled();
  await expectNoAxe(page);
  await submit.click();
  await expect(destination).toBeFocused();
  expect(api.posts).toHaveLength(0);
  await destination.selectOption(alternateDestinationId);
  await expect(destination).not.toHaveAttribute("aria-invalid", "true");
  await submit.click();
  await expect(dialog).not.toBeVisible();
  expect(api.posts).toHaveLength(1);
  expect(api.posts[0]!.body).toEqual({
    amount: { amount: "27.50", currency: "USD" },
    destinationAccountId: alternateDestinationId,
    kind: "internalTransfer",
    note: "Auto recovery browser draft",
    sourceAccountId: sourceId,
    transactionDate: "2026-12-13",
  });
  api.assertNoErrors([
    {
      status: 503,
      statusText: "Service Unavailable",
      urls: [apiUrl(page, `/api/finance/ledgers/${ledger.id}/accounts`)],
    },
    {
      status: 409,
      statusText: "Conflict",
      urls: [apiUrl(page, `/api/finance/ledgers/${ledger.id}/transactions`)],
    },
  ]);
});

test("auto-recovers from Overview on window focus and keeps Account retry focus", async ({
  page,
  context,
}) => {
  await enableFastQueryRetries(page);
  const sourceId = "22222222-2222-4222-8222-2222222222d1";
  const destinationId = "22222222-2222-4222-8222-2222222222d2";
  const alternateDestinationId = "22222222-2222-4222-8222-2222222222d3";
  const accounts = [
    account(sourceId, "现金", "CNY"),
    account(destinationId, "储蓄", "CNY"),
    account(alternateDestinationId, "备用金", "CNY"),
  ];
  const api = await installApi(context, page, accounts);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(
    `/finance/overview?ledger=${ledger.id}&month=2026-12&date=2026-12-13`,
  );
  const trigger = page.getByRole("button", { name: "其他 Transaction 操作" });
  await expect(trigger).toBeEnabled();
  await trigger.click();
  await page.getByRole("menuitem", { name: "Internal Transfer" }).click();
  const dialog = page.getByRole("dialog", { name: "记录 Internal Transfer" });
  const destination = dialog.getByRole("combobox", { name: "转入 Account" });
  const amount = dialog.getByRole("textbox", { name: "金额" });
  const note = dialog.getByRole("textbox", { name: "备注" });
  await destination.selectOption(destinationId);
  await amount.fill("12.00");
  await note.fill("Overview browser recovery");
  api.rejectNextPost(
    {
      code: "finance_account_archived",
      status: 409,
      title: "Conflict",
      detail: "Account is archived.",
    },
    4,
  );
  const submit = dialog.getByRole("button", { name: "记录 Internal Transfer" });
  await submit.focus();
  await page.keyboard.press("Enter");
  const retry = dialog.getByRole("button", { name: /重试加载\s*Account/ });
  await expect(retry).toBeFocused({ timeout: 15_000 });
  await expect(dialog).toHaveAttribute("aria-busy", "false");

  api.setAccounts([
    account(sourceId, "现金", "CNY"),
    account(destinationId, "储蓄", "CNY", "archived"),
    account(alternateDestinationId, "备用金", "CNY"),
  ]);
  await page.evaluate(() =>
    window.dispatchEvent(new Event("visibilitychange")),
  );
  await expect(destination).toHaveAttribute("aria-invalid", "true");
  await expect(destination).toBeFocused();
  await expect(destination).toHaveValue(destinationId);
  const destinationErrorId =
    await destination.getAttribute("aria-errormessage");
  await expect(dialog.locator(`#${destinationErrorId}`)).toHaveText(
    "所选转入 Account 储蓄（已归档） 已不可用。请选择其他兼容的启用转入 Account；其他输入已保留。",
  );
  await destination.selectOption(alternateDestinationId);
  await expect(destination).not.toHaveAttribute("aria-invalid", "true");
  await submit.focus();
  await page.keyboard.press("Enter");
  await expect(dialog).not.toBeVisible();
  await expect(trigger).toBeFocused();
  expect(api.posts).toHaveLength(1);
  expect(api.posts[0]!.body).toEqual({
    amount: { amount: "12.00", currency: "CNY" },
    destinationAccountId: alternateDestinationId,
    kind: "internalTransfer",
    note: "Overview browser recovery",
    sourceAccountId: sourceId,
    transactionDate: "2026-12-13",
  });
  api.assertNoErrors([
    {
      status: 503,
      statusText: "Service Unavailable",
      urls: [apiUrl(page, `/api/finance/ledgers/${ledger.id}/accounts`)],
    },
    {
      status: 409,
      statusText: "Conflict",
      urls: [apiUrl(page, `/api/finance/ledgers/${ledger.id}/transactions`)],
    },
  ]);
});

test("restores keyboard focus to the Account retry after a failed conflict refresh", async ({
  page,
  context,
}) => {
  await enableFastQueryRetries(page);
  const sourceId = "22222222-2222-4222-8222-2222222222b1";
  const destinationId = "22222222-2222-4222-8222-2222222222b2";
  const alternateDestinationId = "22222222-2222-4222-8222-2222222222b3";
  const accounts = [
    account(sourceId, "现金", "USD"),
    account(destinationId, "储蓄", "USD"),
    account(alternateDestinationId, "备用金", "USD"),
  ];
  const api = await installApi(context, page, accounts);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`/finance/transactions?ledger=${ledger.id}`);
  const trigger = page
    .getByRole("group", { name: "Transaction 历史操作" })
    .getByRole("button", { name: "记录 Transaction", exact: true });
  await trigger.focus();
  await page.keyboard.press("Enter");
  const menuItem = page.getByRole("menuitem", { name: "Internal Transfer" });
  await menuItem.focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "记录 Internal Transfer" });
  const destination = dialog.getByRole("combobox", { name: "转入 Account" });
  const amount = dialog.getByRole("textbox", { name: "金额" });
  const date = dialog.getByLabel("Transaction 日期");
  const note = dialog.getByRole("textbox", { name: "备注" });
  await destination.selectOption(destinationId);
  await amount.fill("30.00");
  await date.fill("2026-12-13");
  await note.fill("Keyboard retry draft");
  api.rejectNextPost(
    {
      code: "validation_error",
      status: 422,
      title: "Unprocessable Entity",
      detail: "Transfer Accounts and amount must use the same currency.",
    },
    4,
  );
  const submit = dialog.getByRole("button", { name: "记录 Internal Transfer" });
  await submit.focus();
  await page.keyboard.press("Enter");
  const retry = dialog.getByRole("button", { name: /重试加载\s*Account/ });
  await expect(retry).toBeVisible({ timeout: 15_000 });
  await expect(retry).toBeFocused();
  await expect(retry).toBeEnabled();
  await expect(dialog).toHaveAttribute("aria-busy", "false");

  api.failNextAccountReads(4);
  await page.keyboard.press("Enter");
  await expect(retry).toHaveAttribute("aria-disabled", "true");
  await expect(retry).toHaveAttribute("aria-disabled", "false", {
    timeout: 15_000,
  });
  await expect(retry).toBeFocused();
  await expect(amount).toHaveValue("30.00");
  await expect(note).toHaveValue("Keyboard retry draft");

  api.setAccounts([
    account(sourceId, "现金", "USD"),
    account(destinationId, "储蓄", "CNY"),
    account(alternateDestinationId, "备用金", "USD"),
  ]);
  await page.keyboard.press("Enter");
  await expect(destination).toHaveAttribute("aria-invalid", "true", {
    timeout: 15_000,
  });
  await expect(destination).toBeFocused();
  const destinationErrorId =
    await destination.getAttribute("aria-errormessage");
  await expect(dialog.locator(`#${destinationErrorId}`)).toHaveText(
    "所选转入 Account 储蓄 的币种已改变。请重新选择兼容的转入 Account；其他输入已保留。",
  );
  await destination.selectOption(alternateDestinationId);
  await expect(destination).not.toHaveAttribute("aria-invalid", "true");
  await submit.focus();
  await page.keyboard.press("Enter");
  await expect(dialog).not.toBeVisible();
  await expect(trigger).toBeFocused();
  expect(api.posts).toHaveLength(1);
  expect(api.posts[0]!.body).toEqual({
    amount: { amount: "30.00", currency: "USD" },
    destinationAccountId: alternateDestinationId,
    kind: "internalTransfer",
    note: "Keyboard retry draft",
    sourceAccountId: sourceId,
    transactionDate: "2026-12-13",
  });
  api.assertNoErrors([
    {
      status: 503,
      statusText: "Service Unavailable",
      urls: [apiUrl(page, `/api/finance/ledgers/${ledger.id}/accounts`)],
    },
    {
      status: 422,
      statusText: "Unprocessable Entity",
      urls: [apiUrl(page, `/api/finance/ledgers/${ledger.id}/transactions`)],
    },
  ]);
});

test("does not steal focus for an ordinary background Accounts refresh failure", async ({
  page,
  context,
}) => {
  await enableFastQueryRetries(page);
  const sourceId = "22222222-2222-4222-8222-2222222222c1";
  const destinationId = "22222222-2222-4222-8222-2222222222c2";
  const accounts = [
    account(sourceId, "现金", "USD"),
    account(destinationId, "储蓄", "USD"),
  ];
  const api = await installApi(context, page, accounts);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`/finance/transactions?ledger=${ledger.id}`);
  await page
    .getByRole("group", { name: "Transaction 历史操作" })
    .getByRole("button", { name: "记录 Transaction", exact: true })
    .click();
  await page.getByRole("menuitem", { name: "Internal Transfer" }).click();
  const dialog = page.getByRole("dialog", { name: "记录 Internal Transfer" });
  const destination = dialog.getByRole("combobox", { name: "转入 Account" });
  const amount = dialog.getByRole("textbox", { name: "金额" });
  const date = dialog.getByLabel("Transaction 日期");
  const note = dialog.getByRole("textbox", { name: "备注" });
  await destination.selectOption(destinationId);
  await amount.fill("12.00");
  await date.fill("2026-12-13");
  await note.fill("Editing note across background failure");
  await note.focus();
  api.failNextAccountReads(4);
  await page.evaluate(() =>
    window.dispatchEvent(new Event("visibilitychange")),
  );
  const retry = dialog.getByRole("button", { name: /重试加载\s*Account/ });
  await expect(retry).toBeVisible({ timeout: 15_000 });
  await expect(retry).toHaveAttribute("aria-disabled", "false");
  await expect(note).toBeFocused();
  await expect(note).toHaveValue("Editing note across background failure");
  await expect(amount).toHaveValue("12.00");
  api.assertNoErrors([
    {
      status: 503,
      statusText: "Service Unavailable",
      urls: [apiUrl(page, `/api/finance/ledgers/${ledger.id}/accounts`)],
    },
  ]);
});

test("requires explicit reselection after a protected transfer rejection", async ({
  page,
  context,
}) => {
  const sourceId = "22222222-2222-4222-8222-222222222261";
  const destinationId = "22222222-2222-4222-8222-222222222262";
  const alternateDestinationId = "22222222-2222-4222-8222-222222222263";
  const accounts = [
    account(sourceId, "现金", "USD"),
    account(destinationId, "储蓄", "USD"),
    account(alternateDestinationId, "备用金", "USD"),
  ];
  const api = await installApi(context, page, accounts);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`/finance/transactions?ledger=${ledger.id}`);
  await page
    .getByRole("group", { name: "Transaction 历史操作" })
    .getByRole("button", { name: "记录 Transaction", exact: true })
    .click();
  await page.getByRole("menuitem", { name: "Internal Transfer" }).click();
  const dialog = page.getByRole("dialog", { name: "记录 Internal Transfer" });
  const source = dialog.getByRole("combobox", { name: "转出 Account" });
  const destination = dialog.getByRole("combobox", { name: "转入 Account" });
  const amount = dialog.getByRole("textbox", { name: "金额" });
  const date = dialog.getByLabel("Transaction 日期");
  const note = dialog.getByRole("textbox", { name: "备注" });
  await destination.selectOption(destinationId);
  await amount.fill("42.00");
  await date.fill("2026-12-13");
  await note.fill("Protected draft");
  api.rejectNextPost({
    code: "finance_linked_record_protected",
    status: 409,
    title: "Conflict",
    detail: "Account is linked to a confirmed Advance.",
  });
  const submit = dialog.getByRole("button", { name: "记录 Internal Transfer" });
  const protectedMessage =
    "所选转出或转入 Account 受已确认的关联记录保护，无法用于 Internal Transfer。请选择其他启用的 Account；其他输入已保留。";
  await submit.click();
  await expect(source).toBeFocused();
  await expect(dialog.getByRole("alert")).toContainText(protectedMessage);
  await expect(source).not.toHaveAttribute("aria-invalid", "true");
  await expect(destination).not.toHaveAttribute("aria-invalid", "true");
  await expect(source).toHaveValue(sourceId);
  await expect(destination).toHaveValue(destinationId);
  await expect(amount).toHaveValue("42.00");
  await expect(note).toHaveValue("Protected draft");
  expect(api.posts).toHaveLength(0);
  await expectNoAxe(page);
  await note.fill("Protected draft revised");
  await expect(dialog.getByRole("alert")).toContainText(protectedMessage);
  await submit.click();
  await expect(source).toBeFocused();
  await expect(dialog.getByRole("alert")).toContainText(protectedMessage);
  expect(api.posts).toHaveLength(0);
  await destination.selectOption(alternateDestinationId);
  await expect(dialog.getByRole("alert")).toHaveCount(0);
  await expect(source).not.toHaveAttribute("aria-invalid", "true");
  await expect(destination).not.toHaveAttribute("aria-invalid", "true");
  await expect(source).toHaveValue(sourceId);
  await expect(destination).toHaveValue(alternateDestinationId);
  await expect(amount).toHaveValue("42.00");
  await expect(date).toHaveValue("2026-12-13");
  await expect(note).toHaveValue("Protected draft revised");
  await submit.click();
  await expect(dialog).not.toBeVisible();
  expect(api.posts).toHaveLength(1);
  expect(api.posts[0]!.body).toEqual({
    amount: { amount: "42.00", currency: "USD" },
    destinationAccountId: alternateDestinationId,
    kind: "internalTransfer",
    note: "Protected draft revised",
    sourceAccountId: sourceId,
    transactionDate: "2026-12-13",
  });
  api.assertNoErrors([
    {
      status: 409,
      statusText: "Conflict",
      urls: [apiUrl(page, `/api/finance/ledgers/${ledger.id}/transactions`)],
    },
  ]);
});

test("keeps a missing original transfer destination unavailable and saves only a legal replacement", async ({
  page,
  context,
}) => {
  const sourceId = "22222222-2222-4222-8222-2222222222d1";
  const missingDestinationId = "22222222-2222-4222-8222-2222222222d2";
  const alternateDestinationId = "22222222-2222-4222-8222-2222222222d3";
  const transferId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa8";
  const accounts = [
    account(sourceId, "现金", "USD"),
    account(alternateDestinationId, "备用金", "USD"),
  ];
  const original: TransferFixture = {
    id: transferId,
    ledgerId: ledger.id,
    kind: "internalTransfer",
    transactionDate: "2026-12-13",
    note: "原始转账",
    sourceAccount: { id: sourceId, name: "现金", status: "active" },
    destinationAccount: {
      id: missingDestinationId,
      name: "已删除储蓄",
      status: "active",
    },
    sourceAmount: { amount: "35.00", currency: "USD" },
    destinationAmount: { amount: "35.00", currency: "USD" },
  };
  const api = await installApi(context, page, accounts, [original]);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`/finance/transactions/${transferId}?ledger=${ledger.id}`);
  const editButton = page.getByRole("button", {
    name: /^编辑：Internal Transfer/,
  });
  await expect(editButton).toBeEnabled();
  await editButton.click();
  const dialog = page.getByRole("dialog", { name: "编辑 Internal Transfer" });
  await expect(dialog).toBeVisible();
  const source = dialog.getByRole("combobox", { name: "转出 Account" });
  const destination = dialog.getByRole("combobox", { name: "转入 Account" });
  await expect(source).toHaveValue(sourceId);
  await expect(destination).toHaveValue(missingDestinationId);
  const missingOption = destination.getByRole("option", {
    name: `已删除储蓄（Account ID ${missingDestinationId}）（不可用）`,
  });
  await expect(missingOption).toBeDisabled();
  const note = dialog.getByRole("textbox", { name: "备注" });
  await note.fill("保留缺失账户草稿");
  const save = dialog.getByRole("button", { name: "保存更改" });
  await save.click();
  await expect(destination).toBeFocused();
  await expect(destination).toHaveAccessibleErrorMessage(
    "请选择不同的原有或启用转入 Account。",
  );
  await expect(destination).toHaveAttribute("aria-invalid", "true");
  await expect(destination).toHaveValue(missingDestinationId);
  await expect(note).toHaveValue("保留缺失账户草稿");
  await expect(missingOption).toBeDisabled();
  expect(api.puts).toHaveLength(0);
  await expectNoAxe(page);
  await destination.selectOption(alternateDestinationId);
  await expect(destination).not.toHaveAttribute("aria-invalid", "true");
  await expect(missingOption).toBeDisabled();
  await expect(destination).toHaveValue(alternateDestinationId);
  await expectNoAxe(page);
  await save.click();
  await expect(dialog).not.toBeVisible();
  expect(api.puts).toEqual([
    {
      id: transferId,
      body: {
        amount: { amount: "35.00", currency: "USD" },
        destinationAccountId: alternateDestinationId,
        kind: "internalTransfer",
        note: "保留缺失账户草稿",
        sourceAccountId: sourceId,
        transactionDate: "2026-12-13",
      },
    },
  ]);
  await expect(editButton).toBeFocused();
  api.assertNoErrors();
});
