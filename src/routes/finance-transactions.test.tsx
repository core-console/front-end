import {
  adjustmentCreateHandler,
  type AdjustmentFixtureResult,
} from "@/test/adjustment-handlers";
import { transactionCreateHandler } from "@/test/transaction-handlers";
import {
  rejectedTransactionReceipt,
  submissionTestUser,
} from "@/test/submission-fixtures";
import { getGetCurrentUserMockHandler } from "@/api/generated/core-console.msw";
import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw/http";
import { beforeEach, describe, expect, it } from "vitest";

import {
  getGetBalanceAdjustmentContextQueryKey,
  getListFinanceAccountsQueryKey,
  getListFinanceCategoriesQueryKey,
  getListFinanceCurrenciesQueryKey,
} from "@/api/generated/core-console";
import {
  getGetFinanceTransactionMockHandler,
  getListFinanceAccountsMockHandler,
  getListFinanceCategoriesMockHandler,
  getListFinanceCurrenciesMockHandler,
  getListFinanceLedgersMockHandler,
  getListFinanceTransactionsMockHandler,
  getListFinanceTransactionsMockHandler503,
} from "@/api/generated/core-console.msw";
import type { BalanceAdjustmentContextResponse } from "@/api/generated/schemas";
import { TransactionHistoryPageResponse } from "@/api/generated/schemas";
import { server } from "@/mocks/server";
import { renderRoute } from "@/test/render";

beforeEach(() => server.use(getGetCurrentUserMockHandler(submissionTestUser)));

const ledger = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "Personal",
} as const;

const teamLedger = {
  id: "55555555-5555-4555-8555-555555555555",
  name: "Team fund",
} as const;

const accountId = "22222222-2222-4222-8222-222222222222";
const duplicateAccountId = "22222222-2222-4222-8222-222222222223";
const destinationAccountId = "22222222-2222-4222-8222-222222222224";
const cnyAccountId = "22222222-2222-4222-8222-222222222225";
const categoryId = "77777777-7777-4777-8777-777777777777";
const activeCategoryId = "88888888-8888-4888-8888-888888888888";
const duplicateCategoryId = "88888888-8888-4888-8888-888888888889";

const accounts = [
  {
    currency: "USD",
    currentBalance: { amount: "20.00", currency: "USD" },
    id: accountId,
    name: "Cash",
    nature: "asset",
    openingBalance: { amount: "0.00", currency: "USD" },
    status: "active",
    trackingStartDate: "2026-01-01",
  },
  {
    currency: "CNY",
    currentBalance: { amount: "0.00", currency: "CNY" },
    id: "33333333-3333-4333-8333-333333333333",
    name: "Old wallet",
    nature: "asset",
    openingBalance: { amount: "0.00", currency: "CNY" },
    status: "archived",
    trackingStartDate: "2026-01-01",
  },
] as const;

const categories = [
  { id: activeCategoryId, name: "Groceries", status: "active" },
  { id: categoryId, name: "Salary", status: "archived" },
] as const;

const currencies = [
  { code: "CNY", minorUnit: 2 },
  { code: "JPY", minorUnit: 0 },
  { code: "USD", minorUnit: 2 },
] as const;

const history = {
  items: [
    {
      account: {
        id: "22222222-2222-4222-8222-222222222222",
        name: "Cash",
        status: "active",
      },
      categoryAllocations: [
        {
          amount: { amount: "9007199254740993.25", currency: "USD" },
          category: {
            id: "77777777-7777-4777-8777-777777777777",
            name: "Salary",
            status: "archived",
          },
        },
      ],
      economicAmount: {
        amount: "9007199254740993.25",
        currency: "USD",
      },
      id: "aaaaaaa1-aaaa-4aaa-8aaa-aaaaaaaaaaa1",
      kind: "income",
      ledgerId: ledger.id,
      note: "Annual award",
      transactionDate: "2026-08-16",
    },
    {
      account: {
        id: "33333333-3333-4333-8333-333333333333",
        name: "Old wallet",
        status: "archived",
      },
      categoryAllocations: [
        {
          amount: { amount: "35.00", currency: "CNY" },
          category: null,
        },
      ],
      economicAmount: { amount: "35.00", currency: "CNY" },
      id: "aaaaaaa2-aaaa-4aaa-8aaa-aaaaaaaaaaa2",
      kind: "expense",
      ledgerId: ledger.id,
      note: null,
      transactionDate: "2026-08-16",
    },
    {
      destinationAccount: {
        id: "44444444-4444-4444-8444-444444444444",
        name: "Savings",
        status: "active",
      },
      destinationAmount: { amount: "1000.00", currency: "CNY" },
      id: "aaaaaaa3-aaaa-4aaa-8aaa-aaaaaaaaaaa3",
      kind: "internalTransfer",
      ledgerId: ledger.id,
      note: "Move reserve",
      sourceAccount: {
        id: "33333333-3333-4333-8333-333333333333",
        name: "Old wallet",
        status: "archived",
      },
      sourceAmount: { amount: "1000.00", currency: "CNY" },
      transactionDate: "2026-08-15",
    },
    {
      account: {
        id: "22222222-2222-4222-8222-222222222222",
        name: "Cash",
        status: "active",
      },
      correctionDelta: { amount: "-27.00", currency: "CNY" },
      id: "aaaaaaa4-aaaa-4aaa-8aaa-aaaaaaaaaaa4",
      kind: "balanceAdjustment",
      ledgerId: ledger.id,
      note: "Balance correction",
      transactionDate: "2026-08-14",
    },
  ],
  nextCursor: null,
} satisfies TransactionHistoryPageResponse;

const kindLabel = {
  balanceAdjustment: "Balance Adjustment",
  expense: "支出",
  income: "收入",
  internalTransfer: "Internal Transfer",
} as const;

function historyRows() {
  return screen
    .getAllByRole("row")
    .filter((row) => row.hasAttribute("aria-label"));
}

async function findHistoryRow(
  kind: keyof typeof kindLabel,
  date: string,
  id?: string,
) {
  const label = id
    ? `${kindLabel[kind]}，${date}，Transaction ID ${id}`
    : new RegExp(`^${kindLabel[kind]}，${date}，Transaction ID `);
  return screen.findByRole("row", { name: label }, { timeout: 5_000 });
}

function getHistoryRow(kind: keyof typeof kindLabel, date: string, id: string) {
  return screen.getByRole("row", {
    name: `${kindLabel[kind]}，${date}，Transaction ID ${id}`,
  });
}

function getHistoryRows(kind: keyof typeof kindLabel, date: string) {
  return screen.getAllByRole("row", {
    name: new RegExp(`^${kindLabel[kind]}，${date}，Transaction ID `),
  });
}

async function openTransactionsTransfer(
  user: ReturnType<typeof userEvent.setup>,
) {
  const rendered = renderRoute(`/finance/transactions?ledger=${ledger.id}`);
  const trigger = await screen.findByRole(
    "button",
    { name: "记录 Transaction" },
    { timeout: 5_000 },
  );
  await waitFor(() => expect(trigger).toBeEnabled());
  await user.click(trigger);
  await user.click(
    await screen.findByRole("menuitem", { name: "Internal Transfer" }),
  );
  const dialog = screen.getByRole("dialog", {
    name: "记录 Internal Transfer",
  });
  return {
    ...rendered,
    dialog,
    source: within(dialog).getByRole("combobox", { name: "转出 Account" }),
    destination: within(dialog).getByRole("combobox", {
      name: "转入 Account",
    }),
    amount: within(dialog).getByRole("textbox", { name: "金额" }),
    date: within(dialog).getByLabelText("Transaction 日期"),
    note: within(dialog).getByRole("textbox", { name: "备注" }),
    submit: within(dialog).getByRole("button", {
      name: "记录 Internal Transfer",
    }),
  };
}

function transactionKindCell(row: HTMLElement) {
  return within(row).getAllByRole("cell")[1]!;
}

describe("Finance Transactions destination", () => {
  it("disambiguates names that collide with an archived status label", async () => {
    const base = history.items[0]!;
    const archived = {
      ...base,
      account: { id: accountId, name: "Cash", status: "archived" as const },
      categoryAllocations: [
        {
          ...base.categoryAllocations![0]!,
          category: {
            id: categoryId,
            name: "Food",
            status: "archived" as const,
          },
        },
      ],
    };
    const active = {
      ...base,
      id: "aaaaaaa1-aaaa-4aaa-8aaa-aaaaaaaaaaa9",
      account: {
        id: duplicateAccountId,
        name: "Cash（已归档）",
        status: "active" as const,
      },
      categoryAllocations: [
        {
          ...base.categoryAllocations![0]!,
          category: {
            id: duplicateCategoryId,
            name: "Food（已归档）",
            status: "active" as const,
          },
        },
      ],
    };
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([]),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler({
        items: [archived, active],
        nextCursor: null,
      }),
    );
    renderRoute(`/finance/transactions?ledger=${ledger.id}`);
    const rows = await screen.findAllByRole(
      "row",
      { name: /^收入，2026-08-16，Transaction ID / },
      { timeout: 5_000 },
    );
    expect(rows[0]).toHaveTextContent(
      `计入 Cash（已归档）（Account ID ${accountId}）`,
    );
    expect(rows[1]).toHaveTextContent(
      `计入 Cash（已归档）（启用）（Account ID ${duplicateAccountId}）`,
    );
    expect(rows[0]).toHaveTextContent(
      `Food（已归档）（Category ID ${categoryId}）`,
    );
    expect(rows[1]).toHaveTextContent(
      `Food（已归档）（启用）（Category ID ${duplicateCategoryId}）`,
    );
  });

  it("distinguishes a Category named 未分类 from an unclassified entry", async () => {
    const base = history.items[0]!;
    const named = {
      ...base,
      categoryAllocations: [
        {
          ...base.categoryAllocations![0]!,
          category: {
            id: categoryId,
            name: "未分类",
            status: "active" as const,
          },
        },
      ],
    };
    const uncategorized = {
      ...base,
      id: "aaaaaaa1-aaaa-4aaa-8aaa-aaaaaaaaaaa9",
      categoryAllocations: [
        {
          ...base.categoryAllocations![0]!,
          category: null,
        },
      ],
    };
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([...accounts]),
      getListFinanceCategoriesMockHandler([
        { id: categoryId, name: "未分类", status: "active" },
      ]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler({
        items: [named, uncategorized],
        nextCursor: null,
      }),
    );
    renderRoute(`/finance/transactions?ledger=${ledger.id}`);
    const rows = await screen.findAllByRole(
      "row",
      { name: /^收入，2026-08-16，Transaction ID / },
      { timeout: 5_000 },
    );
    expect(rows[0]).toHaveTextContent(`未分类（Category ID ${categoryId}）`);
    expect(rows[1]).toHaveTextContent("未分类");
    expect(rows[1]).not.toHaveTextContent("Category ID");
  });

  it("disambiguates references and similar records when another history page arrives", async () => {
    const user = userEvent.setup();
    const first = history.items[0]!;
    const similar = {
      ...first,
      id: "aaaaaaa1-aaaa-4aaa-8aaa-aaaaaaaaaaa9",
      note: "Another award",
    };
    const otherCategory = {
      ...first,
      id: "aaaaaaa1-aaaa-4aaa-8aaa-aaaaaaaaaaa8",
      categoryAllocations: [
        {
          ...first.categoryAllocations![0]!,
          category: {
            ...first.categoryAllocations![0]!.category!,
            id: duplicateCategoryId,
          },
        },
      ],
    };
    const transfer = {
      ...history.items[2]!,
      destinationAccount: {
        id: duplicateAccountId,
        name: "Cash",
        status: "active" as const,
      },
    };
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([]),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(({ request }) =>
        request.url.includes("cursor=")
          ? { items: [similar, otherCategory, transfer], nextCursor: null }
          : { items: [first], nextCursor: "next" },
      ),
    );
    renderRoute(`/finance/transactions?ledger=${ledger.id}`);
    const initial = await findHistoryRow("income", "2026-08-16");
    expect(
      within(transactionKindCell(initial)).queryByText(/Transaction ID/),
    ).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "加载更多" }));
    await waitFor(() =>
      expect(getHistoryRows("income", "2026-08-16")).toHaveLength(3),
    );
    const rows = getHistoryRows("income", "2026-08-16");
    expect(transactionKindCell(rows[0]!)).toHaveTextContent(
      `Transaction ID ${first.id}`,
    );
    expect(transactionKindCell(rows[1]!)).toHaveTextContent(
      `Transaction ID ${similar.id}`,
    );
    expect(rows[0]).toHaveTextContent(`计入 Cash（Account ID ${accountId}）`);
    expect(rows[0]).toHaveTextContent(
      `Salary（已归档）（Category ID ${categoryId}）`,
    );
    expect(rows[2]).toHaveTextContent(
      `Salary（已归档）（Category ID ${duplicateCategoryId}）`,
    );
    expect(transactionKindCell(rows[2]!)).not.toHaveTextContent(
      `Transaction ID ${otherCategory.id}`,
    );
    const transferRow = getHistoryRow(
      "internalTransfer",
      "2026-08-15",
      transfer.id,
    );
    expect(transferRow).toHaveTextContent(
      `转入 Cash（Account ID ${duplicateAccountId}）`,
    );
    expect(transactionKindCell(rows[1]!)).toHaveTextContent(
      `Transaction ID ${similar.id}`,
    );
    expect(
      within(rows[1]!).getByRole("link", {
        name: new RegExp(`Transaction ID ${similar.id}$`),
      }),
    ).toHaveAttribute(
      "href",
      `/finance/transactions/${similar.id}?ledger=${ledger.id}`,
    );
  });

  it("keeps ordinary history focused on financial facts while actions retain exact identity", async () => {
    const user = userEvent.setup();
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([...accounts]),
      getListFinanceCategoriesMockHandler([...categories]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
    );
    renderRoute(`/finance/transactions?ledger=${ledger.id}`);
    const row = await findHistoryRow(
      "income",
      "2026-08-16",
      history.items[0]!.id,
    );
    expect(row).toHaveTextContent("9,007,199,254,740,993.25 USD");
    expect(row).toHaveTextContent("计入 Cash");
    expect(row).toHaveTextContent("Salary（已归档）");
    expect(row).toHaveTextContent("Annual award");
    expect(
      within(transactionKindCell(row)).queryByText(/Transaction ID/),
    ).not.toBeInTheDocument();
    const id = history.items[0]!.id;
    expect(
      within(row).getByRole("link", {
        name: `查看明细：收入，2026-08-16，Transaction ID ${id}`,
      }),
    ).toHaveAttribute(
      "href",
      `/finance/transactions/${id}?ledger=${ledger.id}`,
    );
    const more = within(row).getByRole("button", {
      name: `更多操作：收入，2026-08-16，Transaction ID ${id}`,
    });
    await user.click(more);
    expect(
      await screen.findByRole("menuitem", {
        name: `编辑：收入，2026-08-16，Transaction ID ${id}`,
      }),
    ).toBeEnabled();
    expect(
      screen.getByRole("menuitem", {
        name: `删除：收入，2026-08-16，Transaction ID ${id}`,
      }),
    ).toBeEnabled();
    await user.keyboard("{Escape}");
    expect(more).toHaveFocus();
  });

  it("renders a semantic compact history table with complete dates and exact Money", async () => {
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([...accounts]),
      getListFinanceCategoriesMockHandler([...categories]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
    );
    renderRoute(`/finance/transactions?ledger=${ledger.id}`);

    const table = await screen.findByRole(
      "table",
      { name: /Transaction 流水/ },
      { timeout: 5_000 },
    );
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((header) => header.textContent),
    ).toEqual(["日期", "类型", "Account", "Category", "备注", "金额", "操作"]);
    expect(within(table).getAllByRole("row")).toHaveLength(5);

    const income = getHistoryRow("income", "2026-08-16", history.items[0]!.id);
    expect(within(income).getByText("2026-08-16")).toHaveAttribute(
      "dateTime",
      "2026-08-16",
    );
    expect(income).toHaveTextContent("+9,007,199,254,740,993.25 USD");
    expect(income).toHaveTextContent("计入 Cash");
    expect(income).toHaveTextContent("Salary（已归档）");
    expect(income).toHaveTextContent("Annual award");

    const expense = getHistoryRow(
      "expense",
      "2026-08-16",
      history.items[1]!.id,
    );
    expect(expense).toHaveTextContent("−35.00 CNY");
    expect(expense).toHaveTextContent("自 Old wallet（已归档）");
    expect(expense).toHaveTextContent("未分类");

    const transfer = getHistoryRow(
      "internalTransfer",
      "2026-08-15",
      history.items[2]!.id,
    );
    expect(transfer).toHaveTextContent("转出 Old wallet（已归档）");
    expect(transfer).toHaveTextContent("转入 Savings");
    expect(transfer).toHaveTextContent("1,000.00 CNY");
    expect(transfer).toHaveTextContent("转入 1,000.00 CNY");
    expect(transfer).toHaveTextContent("不适用");

    const adjustment = getHistoryRow(
      "balanceAdjustment",
      "2026-08-14",
      history.items[3]!.id,
    );
    expect(adjustment).toHaveTextContent("-27.00 CNY");
    expect(adjustment).toHaveTextContent("Cash");
    expect(adjustment).not.toHaveTextContent(/target balance|目标余额/i);
  });

  it("preserves exact exceptional Money text while allowing breaks only at grouping boundaries", async () => {
    const base = history.items[0]!;
    const longAmount = {
      amount: "123456789012345678901234567890.01",
      currency: "CNY" as const,
    };
    const longCategory = {
      id: "99999999-9999-4999-8999-999999999999",
      name: "旅行及跨城市交通·家庭年度长途出行专项费用·含历史票据核对",
      status: "archived" as const,
    };
    const stress = {
      ...base,
      account: { id: cnyAccountId, name: "工资卡", status: "active" as const },
      categoryAllocations: [{ amount: longAmount, category: longCategory }],
      economicAmount: longAmount,
      id: "aaaaaaa9-aaaa-4aaa-8aaa-aaaaaaaaaaa9",
      kind: "expense" as const,
      note: "跨区域差旅报销核对·票据编号 TP2026121300001743",
    };
    const transferAmount = {
      amount: "9007199254740993.25",
      currency: "CNY" as const,
    };
    const transfer = {
      destinationAccount: {
        id: destinationAccountId,
        name: "Savings",
        status: "active" as const,
      },
      destinationAmount: transferAmount,
      id: "aaaaaaa9-aaaa-4aaa-8aaa-aaaaaaaaaaa8",
      kind: "internalTransfer" as const,
      ledgerId: ledger.id,
      note: "Long amount transfer",
      sourceAccount: {
        id: cnyAccountId,
        name: "工资卡",
        status: "active" as const,
      },
      sourceAmount: transferAmount,
      transactionDate: "2026-08-15",
    };
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([...accounts]),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler({
        items: [stress, transfer],
        nextCursor: null,
      }),
    );
    renderRoute(`/finance/transactions?ledger=${ledger.id}`);
    const row = await findHistoryRow("expense", "2026-08-16", stress.id);
    expect(row).toHaveTextContent(`${longCategory.name}（已归档）`);
    expect(row).toHaveTextContent(stress.note);

    function breakPositions(cell: HTMLElement) {
      const breaks: number[] = [];
      let text = "";
      const walker = document.createTreeWalker(
        cell,
        NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
      );
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (node.nodeType === Node.TEXT_NODE) {
          text += node.textContent ?? "";
        } else if (node.nodeName === "WBR") {
          breaks.push(text.length);
        }
      }
      return { breaks, text };
    }

    const amountCell = within(row).getAllByRole("cell")[5]!;
    const expected = "−123,456,789,012,345,678,901,234,567,890.01 CNY";
    expect(amountCell.textContent).toBe(expected);
    const expenseBreaks = breakPositions(amountCell);
    expect(expenseBreaks.text).toBe(expected);
    expect(expenseBreaks.breaks).toHaveLength(9);
    for (const index of expenseBreaks.breaks) {
      expect(expenseBreaks.text[index - 1]).toBe(",");
    }

    const transferRow = await findHistoryRow(
      "internalTransfer",
      "2026-08-15",
      transfer.id,
    );
    const transferCell = within(transferRow).getAllByRole("cell")[5]!;
    const transferExpected =
      "9,007,199,254,740,993.25 CNY转入 9,007,199,254,740,993.25 CNY";
    expect(transferCell.textContent).toBe(transferExpected);
    const transferBreaks = breakPositions(transferCell);
    expect(transferBreaks.text).toBe(transferExpected);
    expect(transferBreaks.breaks).toHaveLength(10);
    for (const index of transferBreaks.breaks) {
      expect(transferBreaks.text[index - 1]).toBe(",");
    }
  });

  it("opens Edit from the row menu and restores the invoking control on dismissal", async () => {
    const user = userEvent.setup();
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([...accounts]),
      getListFinanceCategoriesMockHandler([...categories]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
      getGetFinanceTransactionMockHandler(history.items[0]!),
    );
    renderRoute(`/finance/transactions?ledger=${ledger.id}`);

    const row = await findHistoryRow(
      "income",
      "2026-08-16",
      history.items[0]!.id,
    );
    const trigger = within(row).getByRole("button", {
      name: `更多操作：收入，2026-08-16，Transaction ID ${history.items[0]!.id}`,
    });
    await user.click(trigger);
    await user.click(
      await screen.findByRole("menuitem", {
        name: `编辑：收入，2026-08-16，Transaction ID ${history.items[0]!.id}`,
      }),
    );
    const dialog = await screen.findByRole("dialog", { name: "编辑收入" });
    await user.click(within(dialog).getByRole("button", { name: "取消" }));
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
    expect(trigger).toHaveFocus();
  });

  it("keeps other failed dependencies untouched when a manual retry fails again", async () => {
    const user = userEvent.setup();
    const requests: string[] = [];
    let accountAvailable = false;
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
      http.get("*/api/finance/ledgers/:ledgerId/accounts", () => {
        requests.push("accounts");
        return accountAvailable
          ? HttpResponse.json(accounts)
          : HttpResponse.json(
              { detail: "private database address" },
              { status: 503 },
            );
      }),
      http.get("*/api/finance/ledgers/:ledgerId/categories", () => {
        requests.push("categories");
        return HttpResponse.json({}, { status: 503 });
      }),
    );
    renderRoute(`/finance/transactions?ledger=${ledger.id}`);
    const retry = await screen.findByRole(
      "button",
      { name: "重试加载Account" },
      { timeout: 5_000 },
    );
    await screen.findByRole("button", { name: "重试加载Category" });
    expect(
      screen
        .getAllByRole("alert")
        .map((alert) => alert.textContent)
        .join(),
    ).not.toContain("private database address");
    const before = [...requests];
    await user.click(retry);
    await waitFor(() =>
      expect(retry).not.toHaveAttribute("aria-disabled", "true"),
    );
    expect(screen.getAllByRole("alert")).toHaveLength(2);
    expect(requests).toEqual([...before, "accounts"]);
    accountAvailable = true;
    await user.click(retry);
    await screen.findByText(
      (_, element) => element?.textContent === "Account数据已恢复。",
    );
    expect(screen.getByRole("alert")).toHaveTextContent("无法加载Category");
    expect(requests).toEqual([...before, "accounts", "accounts"]);
  });

  it("recovers a failed Category refresh inside an open form without losing its draft or focus", async () => {
    const user = userEvent.setup();
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([...accounts]),
      getListFinanceCategoriesMockHandler([...categories]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
    );
    const { queryClient } = renderRoute(
      `/finance/transactions?ledger=${ledger.id}`,
    );
    const trigger = await screen.findByRole(
      "button",
      { name: "记录 Transaction" },
      { timeout: 5_000 },
    );
    await waitFor(() => expect(trigger).toBeEnabled());
    await user.click(trigger);
    await user.click(await screen.findByRole("menuitem", { name: "支出" }));
    const dialog = screen.getByRole("dialog", { name: "记录支出" });
    const amount = within(dialog).getByLabelText("金额");
    const note = within(dialog).getByLabelText("备注");
    await user.type(amount, "42.25");
    await user.selectOptions(
      within(dialog).getByLabelText("Category"),
      activeCategoryId,
    );
    await user.type(note, "Keep this draft");
    server.use(
      http.get("*/api/finance/ledgers/:ledgerId/categories", () =>
        HttpResponse.json({}, { status: 503 }),
      ),
    );
    await act(async () => {
      await queryClient.refetchQueries({
        queryKey: getListFinanceCategoriesQueryKey(ledger.id),
        exact: true,
      });
    });
    expect(note).toHaveFocus();
    const retry = await within(dialog).findByRole("button", {
      name: "重试加载Category",
    });
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.use(
      getListFinanceCategoriesMockHandler(async () => {
        await gate;
        return [...categories];
      }),
    );
    await user.click(retry);
    await within(dialog).findByText(
      (_, element) => element?.textContent === "正在重试加载Category…",
    );
    await user.click(note);
    release();
    await within(dialog).findByText(
      (_, element) => element?.textContent === "Category数据已恢复。",
    );
    expect(note).toHaveFocus();
    expect(note).toHaveValue("Keep this draft");
    expect(amount).toHaveValue("42.25");
    expect(within(dialog).getByLabelText("Category")).toHaveValue(
      activeCategoryId,
    );
    expect(screen.getByRole("dialog")).toBe(dialog);
  });

  it.each([
    ["currencies", "币种"],
    ["accounts", "Account"],
    ["categories", "Category"],
  ])(
    "recovers only failed %s and distinguishes later background loading without resetting work",
    async (path, label) => {
      const user = userEvent.setup();
      const requests: string[] = [];
      let fail = true;
      let release!: () => void;
      let gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      server.use(
        getListFinanceLedgersMockHandler([ledger]),
        http.get("*/api/finance/currencies", async () =>
          dependency("currencies", currencies),
        ),
        http.get("*/api/finance/ledgers/:ledgerId/accounts", async () =>
          dependency("accounts", accounts),
        ),
        http.get("*/api/finance/ledgers/:ledgerId/categories", async () =>
          dependency("categories", categories),
        ),
        getListFinanceTransactionsMockHandler(({ request }) => {
          requests.push("history");
          return new URL(request.url).searchParams.has("cursor")
            ? { items: [history.items[3]!], nextCursor: null }
            : { items: [history.items[0]!], nextCursor: "preserved.cursor" };
        }),
      );
      async function dependency(
        name: string,
        data: typeof currencies | typeof accounts | typeof categories,
      ) {
        requests.push(name);
        if (name === path) {
          if (fail) return HttpResponse.json({}, { status: 503 });
          await gate;
        }
        return HttpResponse.json(data);
      }
      const entry = `/finance/transactions?ledger=${ledger.id}&from=2026-08-01&to=2026-08-31`;
      const { router, queryClient } = renderRoute(entry);
      const retry = await screen.findByRole(
        "button",
        { name: `重试加载${label}` },
        { timeout: 5_000 },
      );
      expect(screen.getByRole("alert")).toHaveTextContent(`无法加载${label}`);
      await user.click(screen.getByRole("button", { name: "加载更多" }));
      await findHistoryRow("balanceAdjustment", "2026-08-14");
      await user.clear(screen.getByLabelText("起始日期"));
      await user.type(screen.getByLabelText("起始日期"), "2026-08-03");
      const before = [...requests];
      fail = false;
      await user.click(retry);
      expect(
        await screen.findByText(
          (_, element) => element?.textContent === `正在重试加载${label}…`,
        ),
      ).toBeVisible();
      expect(retry).toHaveAttribute("aria-disabled", "true");
      expect(retry).toHaveFocus();
      await user.keyboard("{Enter}");
      expect(requests).toEqual([...before, path]);
      release();
      expect(
        await screen.findByText(
          (_, element) => element?.textContent === `${label}数据已恢复。`,
        ),
      ).toBeVisible();
      expect(retry).toHaveFocus();
      expect(screen.getByLabelText("起始日期")).toHaveValue("2026-08-03");
      expect(historyRows()).toHaveLength(2);
      expect(
        router.state.location.pathname + router.state.location.search,
      ).toBe(entry);
      expect(requests).toEqual([...before, path]);
      gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      const queryKey =
        path === "currencies"
          ? getListFinanceCurrenciesQueryKey()
          : path === "accounts"
            ? getListFinanceAccountsQueryKey(ledger.id)
            : getListFinanceCategoriesQueryKey(ledger.id);
      let background!: Promise<void>;
      act(() => {
        background = queryClient.refetchQueries({ queryKey, exact: true });
      });
      expect(
        await screen.findByText(
          (_, element) => element?.textContent === `正在加载${label}…`,
        ),
      ).toBeVisible();
      expect(
        screen.queryByText(
          (_, element) => element?.textContent === `正在重试加载${label}…`,
        ),
      ).not.toBeInTheDocument();
      expect(retry).toHaveFocus();
      expect(retry).toHaveAttribute("aria-disabled", "true");
      release();
      await act(async () => background);
      expect(
        await screen.findByText(
          (_, element) => element?.textContent === `${label}数据已恢复。`,
        ),
      ).toBeVisible();
      expect(retry).toHaveFocus();
      expect(screen.getByLabelText("起始日期")).toHaveValue("2026-08-03");
      expect(historyRows()).toHaveLength(2);
      expect(
        router.state.location.pathname + router.state.location.search,
      ).toBe(entry);
      expect(requests).toEqual([...before, path, path]);
    },
  );

  it("distinguishes duplicate references and associates each picker description", async () => {
    const user = userEvent.setup();
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([
        accounts[0],
        {
          ...accounts[0],
          id: duplicateAccountId,
        },
      ]),
      getListFinanceCategoriesMockHandler([
        categories[0],
        {
          ...categories[0],
          id: duplicateCategoryId,
        },
      ]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
    );
    renderRoute(`/finance/transactions?ledger=${ledger.id}`);

    const trigger = await screen.findByRole(
      "button",
      { name: "记录 Transaction" },
      { timeout: 5_000 },
    );
    await waitFor(() => expect(trigger).toBeEnabled());
    await user.click(trigger);
    await user.click(await screen.findByRole("menuitem", { name: "支出" }));

    const dialog = screen.getByRole("dialog", { name: "记录支出" });
    const account = within(dialog).getByRole("combobox", { name: "Account" });
    const category = within(dialog).getByRole("combobox", {
      name: "Category",
    });
    expect(
      within(account).getByRole("option", {
        name: `Cash（Account ID ${accountId}） · USD`,
      }),
    ).toBeInTheDocument();
    expect(
      within(account).getByRole("option", {
        name: `Cash（Account ID ${duplicateAccountId}） · USD`,
      }),
    ).toBeInTheDocument();
    expect(
      within(category).getByRole("option", {
        name: `Groceries（Category ID ${activeCategoryId}）`,
      }),
    ).toBeInTheDocument();
    expect(
      within(category).getByRole("option", {
        name: `Groceries（Category ID ${duplicateCategoryId}）`,
      }),
    ).toBeInTheDocument();
    expect(account).toHaveAccessibleDescription(
      "仅可选择启用的 Account。所选 Account 决定金额币种。",
    );
    expect(category).toHaveAccessibleDescription(
      "Category 可选；未分类即可完成分配。",
    );
  });

  it("records a fixed Expense with exact Account currency and complete Category allocation", async () => {
    const user = userEvent.setup();
    let created = false;
    let submittedBody: unknown;
    const createdExpense = {
      account: {
        id: accountId,
        name: "Cash",
        status: "active",
      },
      categoryAllocations: [
        {
          amount: { amount: "9007199254740993.25", currency: "USD" },
          category: {
            id: activeCategoryId,
            name: "Groceries",
            status: "active",
          },
        },
      ],
      economicAmount: {
        amount: "9007199254740993.25",
        currency: "USD",
      },
      id: "99999999-9999-4999-8999-999999999999",
      kind: "expense",
      ledgerId: ledger.id,
      note: "Large exact purchase",
      transactionDate: "2027-01-02",
    } satisfies TransactionHistoryPageResponse["items"][number];
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([...accounts]),
      getListFinanceCategoriesMockHandler([...categories]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(() => ({
        items: created ? [createdExpense, ...history.items] : history.items,
        nextCursor: null,
      })),
      transactionCreateHandler(async ({ request }) => {
        submittedBody = await request.json();
        created = true;
        return HttpResponse.json(createdExpense, { status: 201 });
      }),
    );
    renderRoute(`/finance/transactions?ledger=${ledger.id}`);

    await findHistoryRow("income", "2026-08-16");
    const recordTransaction = screen.getByRole("button", {
      name: "记录 Transaction",
    });
    await waitFor(() => expect(recordTransaction).toBeEnabled());
    await user.click(recordTransaction);
    await user.click(await screen.findByRole("menuitem", { name: "支出" }));

    const dialog = screen.getByRole("dialog", { name: "记录支出" });
    expect(
      within(dialog).queryByRole("combobox", { name: /kind/i }),
    ).not.toBeInTheDocument();
    expect(
      within(dialog).queryByRole("option", { name: /Old wallet/ }),
    ).not.toBeInTheDocument();
    expect(
      within(dialog).queryByRole("option", { name: /Salary/ }),
    ).not.toBeInTheDocument();

    await user.type(
      within(dialog).getByRole("textbox", { name: "金额" }),
      "9007199254740993.25",
    );
    await user.selectOptions(
      within(dialog).getByRole("combobox", { name: "Account" }),
      accountId,
    );
    expect(
      within(dialog).getByRole("textbox", { name: "金额" }),
    ).toHaveAccessibleDescription("金额币种：USD，由所选 Account 决定。");
    await user.selectOptions(
      within(dialog).getByRole("combobox", { name: "Category" }),
      activeCategoryId,
    );
    await user.clear(within(dialog).getByLabelText("Transaction 日期"));
    await user.type(
      within(dialog).getByLabelText("Transaction 日期"),
      "2027-01-02",
    );
    await user.type(
      within(dialog).getByRole("textbox", { name: "备注" }),
      "  Large exact purchase  ",
    );
    await user.click(within(dialog).getByRole("button", { name: "记录支出" }));

    await waitFor(() =>
      expect(submittedBody).toEqual({
        accountId,
        categoryAllocations: [
          {
            amount: { amount: "9007199254740993.25", currency: "USD" },
            categoryId: activeCategoryId,
          },
        ],
        economicAmount: {
          amount: "9007199254740993.25",
          currency: "USD",
        },
        kind: "expense",
        note: "Large exact purchase",
        transactionDate: "2027-01-02",
      }),
    );
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "记录支出" }),
      ).not.toBeInTheDocument(),
    );
    expect(screen.getByRole("status", { name: "" })).toHaveTextContent(
      "已记录支出。",
    );
    expect(await findHistoryRow("expense", "2027-01-02")).toHaveTextContent(
      "9,007,199,254,740,993.25 USD",
    );
  });

  it("records Income as explicit Uncategorized and focuses the first invalid field", async () => {
    const user = userEvent.setup();
    let submittedBody: unknown;
    const today = new Date();
    const localToday = [
      today.getFullYear(),
      String(today.getMonth() + 1).padStart(2, "0"),
      String(today.getDate()).padStart(2, "0"),
    ].join("-");
    const createdIncome = {
      account: { id: accountId, name: "Cash", status: "active" },
      categoryAllocations: [
        {
          amount: { amount: "12.5", currency: "USD" },
          category: null,
        },
      ],
      economicAmount: { amount: "12.5", currency: "USD" },
      id: "99999999-9999-4999-8999-999999999998",
      kind: "income",
      ledgerId: ledger.id,
      note: null,
      transactionDate: localToday,
    } satisfies TransactionHistoryPageResponse["items"][number];
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([...accounts]),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
      transactionCreateHandler(async ({ request }) => {
        submittedBody = await request.json();
        return HttpResponse.json(createdIncome, { status: 201 });
      }),
    );
    renderRoute(`/finance/transactions?ledger=${ledger.id}`);

    const trigger = await screen.findByRole("button", {
      name: "记录 Transaction",
    });
    await waitFor(() => expect(trigger).toBeEnabled());
    await user.click(trigger);
    await user.click(await screen.findByRole("menuitem", { name: "收入" }));

    const dialog = screen.getByRole("dialog", { name: "记录收入" });
    const amount = within(dialog).getByRole("textbox", { name: "金额" });
    expect(within(dialog).getByLabelText("Transaction 日期")).toHaveValue(
      localToday,
    );
    expect(
      within(dialog).getByRole("combobox", { name: "Category" }),
    ).toHaveValue("");
    await user.type(amount, "1.234");
    await user.click(within(dialog).getByRole("button", { name: "记录收入" }));
    expect(
      within(dialog).getByText("USD 金额最多支持 2 位小数。"),
    ).toBeVisible();
    expect(amount).toHaveFocus();
    expect(submittedBody).toBeUndefined();

    await user.clear(amount);
    await user.type(amount, "12.5");
    await user.type(
      within(dialog).getByRole("textbox", { name: "备注" }),
      "   ",
    );
    await user.click(within(dialog).getByRole("button", { name: "记录收入" }));

    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "记录收入" }),
      ).not.toBeInTheDocument(),
    );
    await waitFor(() =>
      expect(submittedBody).toEqual({
        accountId,
        categoryAllocations: [
          {
            amount: { amount: "12.5", currency: "USD" },
            categoryId: null,
          },
        ],
        economicAmount: { amount: "12.5", currency: "USD" },
        kind: "income",
        note: null,
        transactionDate: localToday,
      }),
    );
    expect(screen.getByRole("status", { name: "" })).toHaveTextContent(
      "已记录收入。",
    );
  });

  it("offers four localized workflows with unambiguous choices and local date defaults", async () => {
    const user = userEvent.setup();
    const today = new Date();
    const localToday = [
      today.getFullYear(),
      String(today.getMonth() + 1).padStart(2, "0"),
      String(today.getDate()).padStart(2, "0"),
    ].join("-");
    const collidingAccounts = [
      { ...accounts[0], name: "Cash（已归档）" },
      {
        ...accounts[0],
        id: duplicateAccountId,
        name: "Cash（已归档）",
      },
    ];
    const namedUncategorized = {
      id: categoryId,
      name: "未分类",
      status: "active" as const,
    };
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler(collidingAccounts),
      getListFinanceCategoriesMockHandler([namedUncategorized]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
    );
    renderRoute(`/finance/transactions?ledger=${ledger.id}`);

    const trigger = await screen.findByRole(
      "button",
      { name: "记录 Transaction" },
      { timeout: 5_000 },
    );
    await waitFor(() => expect(trigger).toBeEnabled());
    expect(trigger).toHaveAttribute("lang", "zh-CN");
    expect(within(trigger).getByText("Transaction")).toHaveAttribute(
      "lang",
      "en",
    );
    await user.click(trigger);
    const menu = await screen.findByRole("menu");
    expect(menu).toHaveAttribute("lang", "zh-CN");
    expect(
      within(menu)
        .getAllByRole("menuitem")
        .map((item) => item.textContent),
    ).toEqual(["支出", "收入", "Internal Transfer", "Balance Adjustment"]);
    await user.click(within(menu).getByRole("menuitem", { name: "支出" }));

    const dialog = await screen.findByRole("dialog", { name: "记录支出" });
    expect(dialog).toHaveAttribute("lang", "zh-CN");
    expect(dialog).toHaveTextContent(
      "在此 Ledger 中记录一笔完整的支出。所选 Account 决定币种，Transaction 日期可以晚于今天。",
    );
    expect(
      within(dialog).getByRole("textbox", { name: "金额" }),
    ).toHaveAccessibleDescription("金额币种：USD，由所选 Account 决定。");
    expect(within(dialog).getByLabelText("Transaction 日期")).toHaveValue(
      localToday,
    );
    expect(
      within(dialog).queryByRole("combobox", { name: /kind|类型/i }),
    ).not.toBeInTheDocument();
    const account = within(dialog).getByRole("combobox", { name: "Account" });
    expect(
      within(account).getByRole("option", {
        name: `Cash（已归档）（启用）（Account ID ${accountId}） · USD`,
      }),
    ).toBeInTheDocument();
    expect(
      within(account).getByRole("option", {
        name: `Cash（已归档）（启用）（Account ID ${duplicateAccountId}） · USD`,
      }),
    ).toBeInTheDocument();
    expect(
      within(account).queryByRole("option", { name: /Old wallet/ }),
    ).not.toBeInTheDocument();
    const category = within(dialog).getByRole("combobox", {
      name: "Category",
    });
    expect(
      within(category).getByRole("option", { name: "未分类" }),
    ).toHaveValue("");
    expect(
      within(category).getByRole("option", {
        name: `未分类（Category ID ${categoryId}）`,
      }),
    ).toHaveValue(categoryId);
  });

  it("distinguishes archived-only and no-account guidance while recording stays unavailable", async () => {
    let accountMode: "archived-only" | "none" = "archived-only";
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      http.get("*/api/finance/ledgers/:ledgerId/accounts", () =>
        HttpResponse.json(accountMode === "archived-only" ? [accounts[1]] : []),
      ),
      getListFinanceCategoriesMockHandler([...categories]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler({ items: [], nextCursor: null }),
    );
    const { unmount } = renderRoute(
      `/finance/transactions?ledger=${ledger.id}`,
    );
    expect(
      await screen.findByText(
        (_, element) =>
          element?.textContent ===
          "此 Ledger 只有已归档的 Account。请取消归档或新建 Account，再记录 Transaction。",
      ),
    ).toBeVisible();
    expect(
      screen.getAllByRole("button", { name: "记录 Transaction" }),
    ).toSatisfy((buttons: HTMLElement[]) =>
      buttons.every((button) => button.hasAttribute("disabled")),
    );
    expect(
      screen.getByRole("button", { name: "管理 Accounts" }),
    ).toHaveAttribute("href", `/finance/accounts?ledger=${ledger.id}`);
    unmount();

    accountMode = "none";
    renderRoute(`/finance/transactions?ledger=${ledger.id}`);
    expect(
      await screen.findByText(
        (_, element) =>
          element?.textContent ===
          "此 Ledger 尚无 Account。请先新建 Account，再记录 Transaction。",
      ),
    ).toBeVisible();
    expect(screen.queryByText(/只有已归档的 Account/)).not.toBeInTheDocument();
  });

  it("keeps protected Account rejection distinct and preserves the ordinary draft", async () => {
    const user = userEvent.setup();
    let posts = 0;
    const problem = {
      type: "about:blank",
      title: "Conflict",
      status: 409,
      code: "finance_linked_record_protected",
      detail: "Account is linked to a confirmed Advance.",
    };
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([...accounts]),
      getListFinanceCategoriesMockHandler([...categories]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
      http.post(
        "*/api/finance/ledgers/:ledgerId/transactions",
        ({ request }) => {
          posts += 1;
          return HttpResponse.json(
            {
              ...problem,
              submissionReceipt: rejectedTransactionReceipt(
                request.headers.get("Idempotency-Key")!,
                ledger.id,
                problem,
              ),
            },
            { status: 409 },
          );
        },
      ),
    );
    renderRoute(`/finance/transactions?ledger=${ledger.id}`);
    const trigger = await screen.findByRole("button", {
      name: "记录 Transaction",
    });
    await waitFor(() => expect(trigger).toBeEnabled());
    await user.click(trigger);
    await user.click(await screen.findByRole("menuitem", { name: "支出" }));
    const dialog = screen.getByRole("dialog", { name: "记录支出" });
    const account = within(dialog).getByRole("combobox", { name: "Account" });
    await user.type(
      within(dialog).getByRole("textbox", { name: "金额" }),
      "42.00",
    );
    await user.selectOptions(
      within(dialog).getByRole("combobox", { name: "Category" }),
      activeCategoryId,
    );
    const date = within(dialog).getByLabelText("Transaction 日期");
    await user.clear(date);
    await user.type(date, "2027-02-01");
    await user.type(
      within(dialog).getByRole("textbox", { name: "备注" }),
      "Keep protected draft",
    );
    await user.click(within(dialog).getByRole("button", { name: "记录支出" }));

    const message =
      "所选 Account Cash 受关联记录保护，不能用于普通 Transaction。请选择其他启用的 Account；其他输入已保留。";
    await waitFor(() => expect(account).toHaveFocus());
    expect(account).toHaveAccessibleErrorMessage(message);
    expect(
      within(account).getByRole("option", {
        name: `Cash（Account ID ${accountId}）（不可用）`,
      }),
    ).toBeDisabled();
    expect(within(dialog).getByRole("textbox", { name: "金额" })).toHaveValue(
      "42.00",
    );
    expect(within(dialog).getByRole("textbox", { name: "备注" })).toHaveValue(
      "Keep protected draft",
    );
    expect(posts).toBe(1);

    await user.click(within(dialog).getByRole("button", { name: "记录支出" }));
    await waitFor(() =>
      expect(account).toHaveAccessibleErrorMessage("请选择启用的 Account。"),
    );
    expect(posts).toBe(1);
    await user.click(within(dialog).getByRole("button", { name: "取消" }));
    const rejected = await screen.findByRole("status", {
      name: /^Transaction 创建被拒绝:/,
    });
    expect(rejected).toHaveTextContent("请检查草稿");
    expect(rejected).toHaveAttribute("lang", "zh-CN");
    expect(
      screen.getByRole("button", { name: "确认结果" }),
    ).toBeInTheDocument();
  });

  it("records one exact same-currency Internal Transfer and reconciles history", async () => {
    const user = userEvent.setup();
    let created = false;
    let submittedBody: unknown;
    const transferAccounts = [
      accounts[0],
      {
        ...accounts[0],
        currentBalance: { amount: "125.00", currency: "USD" },
        id: destinationAccountId,
        name: "Savings",
      },
      {
        ...accounts[0],
        currency: "CNY",
        currentBalance: { amount: "80.00", currency: "CNY" },
        id: cnyAccountId,
        name: "CNY wallet",
        openingBalance: { amount: "0.00", currency: "CNY" },
      },
      accounts[1],
    ] as const;
    const createdTransfer = {
      destinationAccount: {
        id: destinationAccountId,
        name: "Savings",
        status: "active",
      },
      destinationAmount: {
        amount: "9007199254740993.25",
        currency: "USD",
      },
      id: "99999999-9999-4999-8999-999999999993",
      kind: "internalTransfer",
      ledgerId: ledger.id,
      note: "Move exact reserve",
      sourceAccount: { id: accountId, name: "Cash", status: "active" },
      sourceAmount: {
        amount: "9007199254740993.25",
        currency: "USD",
      },
      transactionDate: "2027-04-07",
    } satisfies TransactionHistoryPageResponse["items"][number];
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([...transferAccounts]),
      getListFinanceCategoriesMockHandler([...categories]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(() => ({
        items: created ? [createdTransfer, ...history.items] : history.items,
        nextCursor: null,
      })),
      transactionCreateHandler(async ({ request }) => {
        submittedBody = await request.json();
        created = true;
        return HttpResponse.json(createdTransfer, { status: 201 });
      }),
    );
    renderRoute(`/finance/transactions?ledger=${ledger.id}`);

    const trigger = await screen.findByRole(
      "button",
      { name: "记录 Transaction" },
      { timeout: 5_000 },
    );
    await waitFor(() => expect(trigger).toBeEnabled());
    await user.click(trigger);
    await user.click(
      await screen.findByRole("menuitem", { name: "Internal Transfer" }),
    );

    const dialog = screen.getByRole("dialog", {
      name: "记录 Internal Transfer",
    });
    const source = within(dialog).getByRole("combobox", {
      name: "转出 Account",
    });
    const destination = within(dialog).getByRole("combobox", {
      name: "转入 Account",
    });
    expect(source).toHaveValue(accountId);
    expect(
      within(destination).queryByRole("option", { name: /Cash/ }),
    ).not.toBeInTheDocument();
    expect(
      within(destination).queryByRole("option", { name: /CNY wallet/ }),
    ).not.toBeInTheDocument();
    expect(
      within(destination).getByRole("option", { name: "Savings · USD" }),
    ).toBeInTheDocument();
    await user.selectOptions(destination, destinationAccountId);
    await user.type(
      within(dialog).getByRole("textbox", { name: "金额" }),
      "9007199254740993.25",
    );
    expect(
      within(dialog).getByRole("textbox", { name: "金额" }),
    ).toHaveAccessibleDescription("金额币种：USD，由转出 Account 决定。");
    await user.clear(within(dialog).getByLabelText("Transaction 日期"));
    await user.type(
      within(dialog).getByLabelText("Transaction 日期"),
      "2027-04-07",
    );
    await user.type(
      within(dialog).getByRole("textbox", { name: "备注" }),
      "  Move exact reserve  ",
    );
    await user.click(
      within(dialog).getByRole("button", { name: "记录 Internal Transfer" }),
    );

    await waitFor(() =>
      expect(submittedBody).toEqual({
        amount: { amount: "9007199254740993.25", currency: "USD" },
        destinationAccountId,
        kind: "internalTransfer",
        note: "Move exact reserve",
        sourceAccountId: accountId,
        transactionDate: "2027-04-07",
      }),
    );
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "记录 Internal Transfer" }),
      ).not.toBeInTheDocument(),
    );
    expect(screen.getByRole("status", { name: "" })).toHaveTextContent(
      "已记录 Internal Transfer。",
    );
    expect(
      await findHistoryRow("internalTransfer", "2027-04-07"),
    ).toHaveTextContent("9,007,199,254,740,993.25 USD");
  });

  it("validates compatible transfer roles, exact Money, date and note with localized errors", async () => {
    const user = userEvent.setup();
    let created = false;
    let submittedBody: unknown;
    const cnyReserveId = "22222222-2222-4222-8222-222222222226";
    const transferAccounts = [
      accounts[0],
      {
        ...accounts[0],
        id: destinationAccountId,
        name: "Savings",
        trackingStartDate: "2027-05-01",
      },
      {
        ...accounts[0],
        currency: "CNY",
        currentBalance: { amount: "50.00", currency: "CNY" },
        id: cnyAccountId,
        name: "CNY wallet",
        openingBalance: { amount: "0.00", currency: "CNY" },
      },
      {
        ...accounts[0],
        currency: "CNY",
        currentBalance: { amount: "60.00", currency: "CNY" },
        id: cnyReserveId,
        name: "CNY reserve",
        openingBalance: { amount: "0.00", currency: "CNY" },
      },
      accounts[1],
    ] as const;
    const createdTransfer = {
      destinationAccount: {
        id: destinationAccountId,
        name: "Savings",
        status: "active",
      },
      destinationAmount: { amount: "12.50", currency: "USD" },
      id: "99999999-9999-4999-8999-999999999994",
      kind: "internalTransfer",
      ledgerId: ledger.id,
      note: "Valid note",
      sourceAccount: { id: accountId, name: "Cash", status: "active" },
      sourceAmount: { amount: "12.50", currency: "USD" },
      transactionDate: "2027-05-02",
    } satisfies TransactionHistoryPageResponse["items"][number];
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([...transferAccounts]),
      getListFinanceCategoriesMockHandler([...categories]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(() => ({
        items: created ? [createdTransfer, ...history.items] : history.items,
        nextCursor: null,
      })),
      transactionCreateHandler(async ({ request }) => {
        submittedBody = await request.json();
        created = true;
        return HttpResponse.json(createdTransfer, { status: 201 });
      }),
    );
    renderRoute(`/finance/transactions?ledger=${ledger.id}`);
    const trigger = await screen.findByRole(
      "button",
      { name: "记录 Transaction" },
      { timeout: 5_000 },
    );
    await waitFor(() => expect(trigger).toBeEnabled());
    await user.click(trigger);
    await user.click(
      await screen.findByRole("menuitem", { name: "Internal Transfer" }),
    );
    const dialog = screen.getByRole("dialog", {
      name: "记录 Internal Transfer",
    });
    expect(dialog).toHaveAttribute("lang", "zh-CN");
    const heading = within(dialog).getByRole("heading", {
      name: "记录 Internal Transfer",
    });
    expect(
      within(heading).getByText("Internal Transfer", { exact: true }),
    ).toHaveAttribute("lang", "en");
    expect(
      within(dialog).queryByRole("combobox", { name: /Category/ }),
    ).not.toBeInTheDocument();
    expect(dialog).not.toHaveTextContent(/余额不足|资金不足/);
    const source = within(dialog).getByRole("combobox", {
      name: "转出 Account",
    });
    const destination = within(dialog).getByRole("combobox", {
      name: "转入 Account",
    });
    const amount = within(dialog).getByRole("textbox", { name: "金额" });
    const date = within(dialog).getByLabelText("Transaction 日期");
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    expect(
      within(source).getByRole("option", { name: "Cash · USD" }),
    ).toBeInTheDocument();
    expect(
      within(source).getByRole("option", { name: "CNY wallet · CNY" }),
    ).toBeInTheDocument();
    expect(
      within(source).queryByRole("option", { name: /Old wallet/ }),
    ).not.toBeInTheDocument();
    expect(
      within(destination).queryByRole("option", { name: /CNY wallet/ }),
    ).not.toBeInTheDocument();
    expect(
      within(destination).getByRole("option", { name: "Savings · USD" }),
    ).toBeInTheDocument();

    await user.selectOptions(source, cnyAccountId);
    expect(amount).toHaveAccessibleDescription(
      "金额币种：CNY，由转出 Account 决定。",
    );
    expect(
      within(destination).getByRole("option", { name: "CNY reserve · CNY" }),
    ).toBeInTheDocument();
    await user.selectOptions(source, accountId);
    expect(amount).toHaveAccessibleDescription(
      "金额币种：USD，由转出 Account 决定。",
    );

    const submit = within(dialog).getByRole("button", {
      name: "记录 Internal Transfer",
    });
    await user.click(submit);
    await waitFor(() => expect(destination).toHaveFocus());
    expect(destination).toHaveAccessibleErrorMessage(
      "请选择不同的、同币种的启用转入 Account。",
    );
    await user.selectOptions(destination, destinationAccountId);
    await user.click(submit);
    await waitFor(() => expect(amount).toHaveFocus());
    expect(amount).toHaveAccessibleErrorMessage(
      "请输入大于零的普通十进制金额。",
    );
    await user.type(amount, "0");
    await user.click(submit);
    expect(amount).toHaveAccessibleErrorMessage(
      "请输入大于零的普通十进制金额。",
    );
    await user.clear(amount);
    await user.type(amount, "1.234");
    await user.click(submit);
    expect(amount).toHaveAccessibleErrorMessage("USD 金额最多支持 2 位小数。");
    await user.clear(amount);
    await user.type(amount, "12.50");
    await user.clear(date);
    await user.type(date, "2027-04-01");
    await user.click(submit);
    await waitFor(() => expect(date).toHaveFocus());
    expect(date).toHaveAccessibleErrorMessage(
      "请选择不早于转入 Account 跟踪起始日期的 Transaction 日期。",
    );
    await user.clear(date);
    await user.type(date, "2027-05-02");
    await user.type(note, "x".repeat(501));
    await user.click(submit);
    await waitFor(() => expect(note).toHaveFocus());
    expect(note).toHaveAccessibleErrorMessage("备注不能超过 500 个字符。");
    expect(amount).toHaveValue("12.50");
    expect(date).toHaveValue("2027-05-02");
    expect(submittedBody).toBeUndefined();

    await user.clear(note);
    await user.type(note, "  Valid note  ");
    await user.click(submit);
    await waitFor(() =>
      expect(submittedBody).toEqual({
        amount: { amount: "12.50", currency: "USD" },
        destinationAccountId,
        kind: "internalTransfer",
        note: "Valid note",
        sourceAccountId: accountId,
        transactionDate: "2027-05-02",
      }),
    );
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "记录 Internal Transfer" }),
      ).not.toBeInTheDocument(),
    );
  });

  it("requires explicit account reselection after a protected Internal Transfer rejection", async () => {
    const user = userEvent.setup();
    let posts = 0;
    let submittedBody: unknown;
    const alternativeDestinationId = "22222222-2222-4222-8222-222222222226";
    const transferAccounts = [
      accounts[0],
      { ...accounts[0], id: destinationAccountId, name: "Savings" },
      {
        ...accounts[0],
        id: alternativeDestinationId,
        name: "Other savings",
      },
    ] as const;
    const createdTransfer = {
      destinationAccount: {
        id: alternativeDestinationId,
        name: "Other savings",
        status: "active",
      },
      destinationAmount: { amount: "42.00", currency: "USD" },
      id: "99999999-9999-4999-8999-999999999995",
      kind: "internalTransfer",
      ledgerId: ledger.id,
      note: "Protected draft",
      sourceAccount: { id: accountId, name: "Cash", status: "active" },
      sourceAmount: { amount: "42.00", currency: "USD" },
      transactionDate: "2027-06-01",
    } satisfies TransactionHistoryPageResponse["items"][number];
    const problem = {
      type: "about:blank",
      title: "Conflict",
      status: 409,
      code: "finance_linked_record_protected",
      detail: "Account is linked to a confirmed Advance.",
    };
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([...transferAccounts]),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(() => ({
        items: posts > 1 ? [createdTransfer, ...history.items] : history.items,
        nextCursor: null,
      })),
      transactionCreateHandler(async ({ request }) => {
        posts += 1;
        if (posts === 1) return HttpResponse.json(problem, { status: 409 });
        submittedBody = await request.json();
        return HttpResponse.json(createdTransfer, { status: 201 });
      }),
    );
    renderRoute(`/finance/transactions?ledger=${ledger.id}`);
    const trigger = await screen.findByRole(
      "button",
      { name: "记录 Transaction" },
      { timeout: 5_000 },
    );
    await waitFor(() => expect(trigger).toBeEnabled());
    await user.click(trigger);
    await user.click(
      await screen.findByRole("menuitem", { name: "Internal Transfer" }),
    );
    const dialog = screen.getByRole("dialog", {
      name: "记录 Internal Transfer",
    });
    const source = within(dialog).getByRole("combobox", {
      name: "转出 Account",
    });
    const destination = within(dialog).getByRole("combobox", {
      name: "转入 Account",
    });
    const amount = within(dialog).getByRole("textbox", { name: "金额" });
    const date = within(dialog).getByLabelText("Transaction 日期");
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    await user.selectOptions(destination, destinationAccountId);
    await user.type(amount, "42.00");
    await user.clear(date);
    await user.type(date, "2027-06-01");
    await user.type(note, "Protected draft");
    const submit = within(dialog).getByRole("button", {
      name: "记录 Internal Transfer",
    });
    await user.click(submit);

    const message =
      "所选转出或转入 Account 受已确认的关联记录保护，无法用于 Internal Transfer。请选择其他启用的 Account；其他输入已保留。";
    await waitFor(() => expect(source).toHaveFocus());
    expect(within(dialog).getByRole("alert")).toHaveTextContent(message);
    expect(source).not.toHaveAttribute("aria-invalid", "true");
    expect(destination).not.toHaveAttribute("aria-invalid", "true");
    expect(source).toHaveValue(accountId);
    expect(destination).toHaveValue(destinationAccountId);
    expect(amount).toHaveValue("42.00");
    expect(date).toHaveValue("2027-06-01");
    expect(note).toHaveValue("Protected draft");
    expect(posts).toBe(1);

    await user.clear(note);
    await user.type(note, "Protected draft revised");
    expect(within(dialog).getByRole("alert")).toHaveTextContent(message);
    await user.click(submit);
    expect(posts).toBe(1);
    expect(destination).toHaveValue(destinationAccountId);
    expect(within(dialog).getByRole("alert")).toHaveTextContent(message);

    await user.selectOptions(destination, alternativeDestinationId);
    expect(within(dialog).queryByRole("alert")).not.toBeInTheDocument();
    expect(source).not.toHaveAttribute("aria-invalid", "true");
    expect(destination).not.toHaveAttribute("aria-invalid", "true");
    expect(source).toHaveValue(accountId);
    expect(destination).toHaveValue(alternativeDestinationId);
    expect(amount).toHaveValue("42.00");
    expect(date).toHaveValue("2027-06-01");
    expect(note).toHaveValue("Protected draft revised");
    await user.click(submit);
    await waitFor(() =>
      expect(submittedBody).toEqual({
        amount: { amount: "42.00", currency: "USD" },
        destinationAccountId: alternativeDestinationId,
        kind: "internalTransfer",
        note: "Protected draft revised",
        sourceAccountId: accountId,
        transactionDate: "2027-06-01",
      }),
    );
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "记录 Internal Transfer" }),
      ).not.toBeInTheDocument(),
    );
  });

  it("explains inside the transfer dialog when refresh leaves no compatible Account pair", async () => {
    const user = userEvent.setup();
    let paired = true;
    const transferAccounts = [
      accounts[0],
      { ...accounts[0], id: destinationAccountId, name: "Savings" },
    ] as const;
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      http.get("*/api/finance/ledgers/:ledgerId/accounts", () =>
        HttpResponse.json(paired ? transferAccounts : [transferAccounts[0]]),
      ),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
    );
    renderRoute(`/finance/transactions?ledger=${ledger.id}`);
    const trigger = await screen.findByRole(
      "button",
      { name: "记录 Transaction" },
      { timeout: 5_000 },
    );
    await waitFor(() => expect(trigger).toBeEnabled());
    await user.click(trigger);
    await user.click(
      await screen.findByRole("menuitem", { name: "Internal Transfer" }),
    );
    const dialog = screen.getByRole("dialog", {
      name: "记录 Internal Transfer",
    });
    const destination = within(dialog).getByRole("combobox", {
      name: "转入 Account",
    });
    const amount = within(dialog).getByRole("textbox", { name: "金额" });
    const date = within(dialog).getByLabelText("Transaction 日期");
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    await user.selectOptions(destination, destinationAccountId);
    await user.type(amount, "10.00");
    await user.clear(date);
    await user.type(date, "2027-04-07");
    await user.type(note, "Keep no-pair draft");

    paired = false;
    act(() => window.dispatchEvent(new Event("visibilitychange")));
    expect(
      await screen.findByText(
        (_, element) => element?.textContent === "无法完成 Internal Transfer",
      ),
    ).toBeVisible();
    expect(
      screen.getByText(
        (_, element) =>
          element?.textContent ===
          "Internal Transfer 需要两个不同的启用 Account，且币种相同。请前往 Accounts 新建或取消归档 Account。",
      ),
    ).toBeVisible();
    expect(
      within(dialog).getByRole("button", { name: "管理 Accounts" }),
    ).toHaveAttribute("href", `/finance/accounts?ledger=${ledger.id}`);
    expect(
      within(dialog).getByRole("combobox", { name: "转出 Account" }),
    ).toBeDisabled();
    expect(destination).toBeDisabled();
    expect(
      within(dialog).getByRole("button", { name: "记录 Internal Transfer" }),
    ).toBeDisabled();
    expect(amount).toHaveValue("10.00");
    expect(date).toHaveValue("2027-04-07");
    expect(note).toHaveValue("Keep no-pair draft");
  });

  it("records a Balance Adjustment from reviewed authoritative context", async () => {
    const user = userEvent.setup();
    let created = false;
    let submittedBody: unknown;
    const context = {
      account: { id: accountId, name: "Cash", status: "active" },
      accountNature: "asset",
      derivedComparisonBalance: {
        amount: "9007199254740993.25",
        currency: "USD",
      },
      transactionDate: "2027-04-10",
    } satisfies BalanceAdjustmentContextResponse;
    const adjustment = {
      account: context.account,
      correctionDelta: { amount: "5.25", currency: "USD" },
      id: "99999999-9999-4999-8999-999999999991",
      kind: "balanceAdjustment",
      ledgerId: ledger.id,
      note: "Counted cash",
      transactionDate: context.transactionDate,
    } satisfies TransactionHistoryPageResponse["items"][number];
    const result = {
      outcome: "created",
      transaction: adjustment,
    } satisfies AdjustmentFixtureResult;
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([...accounts]),
      getListFinanceCategoriesMockHandler([...categories]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(() => ({
        items: created ? [adjustment, ...history.items] : history.items,
        nextCursor: null,
      })),
      http.get(
        "*/api/finance/ledgers/:ledgerId/accounts/:accountId/balance-adjustment-context",
        ({ request }) => {
          const transactionDate = new URL(request.url).searchParams.get(
            "transactionDate",
          );
          return HttpResponse.json({ ...context, transactionDate });
        },
      ),
      adjustmentCreateHandler(async ({ request }) => {
        submittedBody = await request.json();
        created = true;
        return HttpResponse.json(result);
      }),
    );
    renderRoute(`/finance/transactions?ledger=${ledger.id}`);

    const trigger = await screen.findByRole(
      "button",
      { name: "记录 Transaction" },
      { timeout: 5_000 },
    );
    await waitFor(() => expect(trigger).toBeEnabled());
    await user.click(trigger);
    await user.click(
      await screen.findByRole("menuitem", { name: "Balance Adjustment" }),
    );

    const dialog = screen.getByRole("dialog", {
      name: "记录 Balance Adjustment",
    });
    const date = within(dialog).getByLabelText("Transaction 日期");
    await user.clear(date);
    await user.type(date, context.transactionDate);
    expect(
      await within(dialog).findByText(
        "9,007,199,254,740,993.25 USD",
        undefined,
        {
          timeout: 5_000,
        },
      ),
    ).toBeVisible();
    expect(within(dialog).getByText("资产")).toBeVisible();
    await user.type(
      within(dialog).getByRole("textbox", { name: "目标余额" }),
      "9007199254740998.50",
    );
    expect(within(dialog).getByText("+5.25 USD")).toBeVisible();
    await user.type(
      within(dialog).getByRole("textbox", { name: "备注" }),
      "  Counted cash  ",
    );
    await user.click(
      within(dialog).getByRole("button", { name: "记录 Balance Adjustment" }),
    );

    await waitFor(() =>
      expect(submittedBody).toEqual({
        accountId,
        expectedAccountNature: "asset",
        expectedDerivedBalance: {
          amount: "9007199254740993.25",
          currency: "USD",
        },
        note: "Counted cash",
        targetBalance: {
          amount: "9007199254740998.50",
          currency: "USD",
        },
        transactionDate: "2027-04-10",
      }),
    );
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", {
          name: "记录 Balance Adjustment",
        }),
      ).not.toBeInTheDocument(),
    );
    expect(screen.getByRole("status", { name: "" })).toHaveTextContent(
      "已记录 Balance Adjustment。",
    );
    expect(
      await findHistoryRow("balanceAdjustment", "2027-04-10"),
    ).toHaveTextContent("+5.25 USD");
  });

  it("completes a zero-delta noChange adjustment without creating history", async () => {
    const user = userEvent.setup();
    const today = new Date();
    const transactionDate = [
      today.getFullYear(),
      String(today.getMonth() + 1).padStart(2, "0"),
      String(today.getDate()).padStart(2, "0"),
    ].join("-");
    let submittedBody: unknown;
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([...accounts]),
      getListFinanceCategoriesMockHandler([...categories]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
      http.get(
        "*/api/finance/ledgers/:ledgerId/accounts/:accountId/balance-adjustment-context",
        ({ request }) =>
          HttpResponse.json({
            account: { id: accountId, name: "Cash", status: "active" },
            accountNature: "asset",
            derivedComparisonBalance: {
              amount: "-12.30",
              currency: "USD",
            },
            transactionDate:
              new URL(request.url).searchParams.get("transactionDate") ?? "",
          } satisfies BalanceAdjustmentContextResponse),
      ),
      adjustmentCreateHandler(async ({ request }) => {
        submittedBody = await request.json();
        return HttpResponse.json({
          outcome: "noChange",
          transaction: null,
        } satisfies AdjustmentFixtureResult);
      }),
    );
    renderRoute(`/finance/transactions?ledger=${ledger.id}`);

    const trigger = await screen.findByRole("button", {
      name: "记录 Transaction",
    });
    await waitFor(() => expect(trigger).toBeEnabled());
    await user.click(trigger);
    await user.click(
      await screen.findByRole("menuitem", { name: "Balance Adjustment" }),
    );
    const dialog = screen.getByRole("dialog", {
      name: "记录 Balance Adjustment",
    });
    expect(await within(dialog).findByText("-12.30 USD")).toBeVisible();
    await user.type(
      within(dialog).getByRole("textbox", { name: "目标余额" }),
      "-12.30",
    );
    expect(within(dialog).getByText("0.00 USD")).toBeVisible();
    await user.click(
      within(dialog).getByRole("button", { name: "记录 Balance Adjustment" }),
    );

    await waitFor(() =>
      expect(submittedBody).toEqual({
        accountId,
        expectedAccountNature: "asset",
        expectedDerivedBalance: { amount: "-12.30", currency: "USD" },
        note: null,
        targetBalance: { amount: "-12.30", currency: "USD" },
        transactionDate,
      }),
    );
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", {
          name: "记录 Balance Adjustment",
        }),
      ).not.toBeInTheDocument(),
    );
    expect(screen.getByRole("status", { name: "" })).toHaveTextContent(
      "余额已与目标一致，未创建 Balance Adjustment。",
    );
  });

  it("validates the Adjustment date, target precision, and note", async () => {
    const user = userEvent.setup();
    const today = new Date();
    const transactionDate = [
      today.getFullYear(),
      String(today.getMonth() + 1).padStart(2, "0"),
      String(today.getDate()).padStart(2, "0"),
    ].join("-");
    let adjustmentRequests = 0;
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([...accounts]),
      getListFinanceCategoriesMockHandler([...categories]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
      http.get(
        "*/api/finance/ledgers/:ledgerId/accounts/:accountId/balance-adjustment-context",
        ({ request }) =>
          HttpResponse.json({
            account: { id: accountId, name: "Cash", status: "active" },
            accountNature: "asset",
            derivedComparisonBalance: { amount: "20.00", currency: "USD" },
            transactionDate:
              new URL(request.url).searchParams.get("transactionDate") ?? "",
          } satisfies BalanceAdjustmentContextResponse),
      ),
      adjustmentCreateHandler(() => {
        adjustmentRequests += 1;
        return HttpResponse.json({
          outcome: "noChange",
          transaction: null,
        } satisfies AdjustmentFixtureResult);
      }),
    );
    renderRoute(`/finance/transactions?ledger=${ledger.id}`);

    const trigger = await screen.findByRole("button", {
      name: "记录 Transaction",
    });
    await waitFor(() => expect(trigger).toBeEnabled());
    await user.click(trigger);
    await user.click(
      await screen.findByRole("menuitem", { name: "Balance Adjustment" }),
    );
    const dialog = screen.getByRole("dialog", {
      name: "记录 Balance Adjustment",
    });
    const date = within(dialog).getByLabelText("Transaction 日期");
    const target = within(dialog).getByRole("textbox", {
      name: "目标余额",
    });
    await user.clear(date);
    await user.type(date, "2025-12-31");
    expect(
      within(dialog).getByText(
        (_, element) =>
          element?.getAttribute("data-slot") === "field-error" &&
          element.textContent ===
            "请选择不早于 Account 跟踪起始日期的 Transaction 日期。",
      ),
    ).toBeVisible();
    expect(target).toBeDisabled();

    await user.clear(date);
    await user.type(date, transactionDate);
    await waitFor(() => expect(target).toBeEnabled());
    await user.type(target, "12.345");
    fireEvent.change(within(dialog).getByRole("textbox", { name: "备注" }), {
      target: { value: "x".repeat(501) },
    });
    await user.click(
      within(dialog).getByRole("button", { name: "记录 Balance Adjustment" }),
    );

    expect(
      within(dialog).getByText("USD 余额最多支持 2 位小数。"),
    ).toBeVisible();
    expect(within(dialog).getByText("备注不能超过 500 个字符。")).toBeVisible();
    expect(target).toHaveFocus();
    expect(adjustmentRequests).toBe(0);
  });

  it.each([
    {
      code: "account_balance_changed",
      expectedChange: /推导比较余额已从 20.00 USD 变为 27.50 USD/,
      expectedPreview: "-2.50 USD",
      expectedTitle: /余额已变化/,
      refreshedBalance: "27.50",
      refreshedNature: "asset" as const,
    },
    {
      code: "finance_account_semantics_changed",
      expectedChange: /性质已从资产变为负债/,
      expectedPreview: "+5.00 USD",
      expectedTitle: /性质已变化/,
      refreshedBalance: "20.00",
      refreshedNature: "liability" as const,
    },
  ])(
    "refreshes and requires explicit resubmission after $code",
    async ({
      code,
      expectedChange,
      expectedPreview,
      expectedTitle,
      refreshedBalance,
      refreshedNature,
    }) => {
      const user = userEvent.setup();
      const today = new Date();
      const transactionDate = [
        today.getFullYear(),
        String(today.getMonth() + 1).padStart(2, "0"),
        String(today.getDate()).padStart(2, "0"),
      ].join("-");
      let contextRequests = 0;
      let releaseRefresh!: () => void;
      const refreshGate = new Promise<void>((resolve) => {
        releaseRefresh = resolve;
      });
      const submittedBodies: unknown[] = [];
      server.use(
        getListFinanceLedgersMockHandler([ledger]),
        getListFinanceAccountsMockHandler([...accounts]),
        getListFinanceCategoriesMockHandler([...categories]),
        getListFinanceCurrenciesMockHandler([...currencies]),
        getListFinanceTransactionsMockHandler(history),
        http.get(
          "*/api/finance/ledgers/:ledgerId/accounts/:accountId/balance-adjustment-context",
          async ({ request }) => {
            contextRequests += 1;
            if (contextRequests > 1) await refreshGate;
            return HttpResponse.json({
              account: { id: accountId, name: "Cash", status: "active" },
              accountNature: contextRequests === 1 ? "asset" : refreshedNature,
              derivedComparisonBalance: {
                amount: contextRequests === 1 ? "20.00" : refreshedBalance,
                currency: "USD",
              },
              transactionDate: new URL(request.url).searchParams.get(
                "transactionDate",
              ),
            });
          },
        ),
        adjustmentCreateHandler(async ({ request }) => {
          submittedBodies.push(await request.json());
          if (submittedBodies.length === 1) {
            return HttpResponse.json(
              {
                code,
                detail: "Authoritative adjustment context changed.",
                status: 409,
                title: "Conflict",
                type: "about:blank",
              },
              { status: 409 },
            );
          }
          return HttpResponse.json({
            outcome: "noChange",
            transaction: null,
          } satisfies AdjustmentFixtureResult);
        }),
      );
      renderRoute(`/finance/transactions?ledger=${ledger.id}`);

      const trigger = await screen.findByRole(
        "button",
        { name: "记录 Transaction" },
        { timeout: 5_000 },
      );
      await waitFor(() => expect(trigger).toBeEnabled());
      await user.click(trigger);
      await user.click(
        await screen.findByRole("menuitem", { name: "Balance Adjustment" }),
      );
      const dialog = screen.getByRole("dialog", {
        name: "记录 Balance Adjustment",
      });
      const account = within(dialog).getByRole("combobox", { name: "Account" });
      const target = await within(dialog).findByRole(
        "textbox",
        { name: "目标余额" },
        { timeout: 5_000 },
      );
      const note = within(dialog).getByRole("textbox", { name: "备注" });
      await user.type(target, "25.00");
      expect(within(dialog).getByText("+5.00 USD")).toBeVisible();
      await user.type(note, "Preserve this reconciliation note");
      await user.click(
        within(dialog).getByRole("button", { name: "记录 Balance Adjustment" }),
      );

      expect(
        await within(dialog).findByRole("status", {
          name: "正在刷新 Balance Adjustment 上下文",
        }),
      ).toBeVisible();
      expect(within(dialog).queryByText("+5.00 USD")).not.toBeInTheDocument();
      expect(account).toHaveValue(accountId);
      expect(target).toHaveValue("25.00");
      expect(note).toHaveValue("Preserve this reconciliation note");
      expect(submittedBodies).toHaveLength(1);
      releaseRefresh();

      const conflict = await within(dialog).findByRole("alert");
      expect(within(conflict).getByText(expectedTitle)).toBeVisible();
      expect(within(conflict).getByText(expectedChange)).toBeVisible();
      expect(within(dialog).getByText(expectedPreview)).toBeVisible();
      expect(contextRequests).toBe(2);
      expect(submittedBodies).toHaveLength(1);
      expect(account).toHaveValue(accountId);
      expect(target).toHaveValue("25.00");
      expect(note).toHaveValue("Preserve this reconciliation note");

      await user.click(
        within(dialog).getByRole("button", { name: "记录 Balance Adjustment" }),
      );
      await waitFor(() => expect(submittedBodies).toHaveLength(2));
      expect(submittedBodies).toEqual([
        {
          accountId,
          expectedAccountNature: "asset",
          expectedDerivedBalance: { amount: "20.00", currency: "USD" },
          note: "Preserve this reconciliation note",
          targetBalance: { amount: "25.00", currency: "USD" },
          transactionDate,
        },
        {
          accountId,
          expectedAccountNature: refreshedNature,
          expectedDerivedBalance: {
            amount: refreshedBalance,
            currency: "USD",
          },
          note: "Preserve this reconciliation note",
          targetBalance: { amount: "25.00", currency: "USD" },
          transactionDate,
        },
      ]);
      await waitFor(() =>
        expect(screen.getByRole("status", { name: "" })).toHaveTextContent(
          "余额已与目标一致，未创建 Balance Adjustment。",
        ),
      );
    },
  );

  it("blocks stale resubmission until a failed conflict refresh is retried", async () => {
    const user = userEvent.setup();
    let contextRequests = 0;
    let refreshAvailable = false;
    let adjustmentRequests = 0;
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([...accounts]),
      getListFinanceCategoriesMockHandler([...categories]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
      http.get(
        "*/api/finance/ledgers/:ledgerId/accounts/:accountId/balance-adjustment-context",
        ({ request }) => {
          contextRequests += 1;
          if (contextRequests > 1 && !refreshAvailable) {
            return HttpResponse.json(
              {
                code: "database_unavailable",
                detail: "private database detail",
                status: 503,
                title: "Service Unavailable",
                type: "about:blank",
              },
              { status: 503 },
            );
          }
          return HttpResponse.json({
            account: { id: accountId, name: "Cash", status: "active" },
            accountNature: "asset",
            derivedComparisonBalance: {
              amount: contextRequests === 1 ? "20.00" : "22.00",
              currency: "USD",
            },
            transactionDate: new URL(request.url).searchParams.get(
              "transactionDate",
            ),
          });
        },
      ),
      adjustmentCreateHandler(() => {
        adjustmentRequests += 1;
        if (adjustmentRequests === 1) {
          return HttpResponse.json(
            {
              code: "account_balance_changed",
              detail: "The balance changed.",
              status: 409,
              title: "Conflict",
              type: "about:blank",
            },
            { status: 409 },
          );
        }
        return HttpResponse.json({
          outcome: "noChange",
          transaction: null,
        } satisfies AdjustmentFixtureResult);
      }),
    );
    renderRoute(`/finance/transactions?ledger=${ledger.id}`);

    const trigger = await screen.findByRole("button", {
      name: "记录 Transaction",
    });
    await waitFor(() => expect(trigger).toBeEnabled());
    await user.click(trigger);
    await user.click(
      await screen.findByRole("menuitem", { name: "Balance Adjustment" }),
    );
    const dialog = screen.getByRole("dialog", {
      name: "记录 Balance Adjustment",
    });
    const target = await within(dialog).findByRole("textbox", {
      name: "目标余额",
    });
    await user.type(target, "25.00");
    expect(within(dialog).getByText("+5.00 USD")).toBeVisible();
    await user.type(
      within(dialog).getByRole("textbox", { name: "备注" }),
      "Keep this draft",
    );
    await user.click(
      within(dialog).getByRole("button", { name: "记录 Balance Adjustment" }),
    );

    expect(await within(dialog).findByText("后端上下文刷新失败")).toBeVisible();
    expect(within(dialog).queryByText("+5.00 USD")).not.toBeInTheDocument();
    expect(within(dialog).getByText(/无法加载刷新后的/)).toBeVisible();
    expect(
      within(dialog).getByRole("button", { name: "记录 Balance Adjustment" }),
    ).toBeDisabled();
    await user.type(target, "{enter}");
    expect(adjustmentRequests).toBe(1);
    expect(target).toHaveValue("25.00");
    expect(within(dialog).getByRole("textbox", { name: "备注" })).toHaveValue(
      "Keep this draft",
    );

    refreshAvailable = true;
    await user.click(
      within(dialog).getByRole("button", { name: "重试上下文刷新" }),
    );
    expect(
      await within(dialog).findByText(
        "推导比较余额已从 20.00 USD 变为 22.00 USD。",
      ),
    ).toBeVisible();
    expect(within(dialog).getByText("+3.00 USD")).toBeVisible();
    expect(contextRequests).toBe(3);
    expect(adjustmentRequests).toBe(1);
    const record = within(dialog).getByRole("button", {
      name: "记录 Balance Adjustment",
    });
    expect(record).toBeEnabled();
    await user.click(record);
    await waitFor(() => expect(adjustmentRequests).toBe(2));
  });

  it("keeps cached context invalid after failed conflict refresh and a date change", async () => {
    const user = userEvent.setup();
    const submittedDate = "2027-04-09";
    const cachedDate = "2027-04-10";
    const cachedContext = {
      account: { id: accountId, name: "Cash", status: "active" },
      accountNature: "asset",
      derivedComparisonBalance: { amount: "22.00", currency: "USD" },
      transactionDate: cachedDate,
    } satisfies BalanceAdjustmentContextResponse;
    let releaseFreshDate!: () => void;
    const freshDateGate = new Promise<void>((resolve) => {
      releaseFreshDate = resolve;
    });
    let submittedDateRequests = 0;
    const submittedBodies: unknown[] = [];
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([...accounts]),
      getListFinanceCategoriesMockHandler([...categories]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
      http.get(
        "*/api/finance/ledgers/:ledgerId/accounts/:accountId/balance-adjustment-context",
        async ({ request }) => {
          const transactionDate = new URL(request.url).searchParams.get(
            "transactionDate",
          );
          if (transactionDate === cachedDate) {
            await freshDateGate;
            return HttpResponse.json({
              ...cachedContext,
              derivedComparisonBalance: { amount: "24.00", currency: "USD" },
            } satisfies BalanceAdjustmentContextResponse);
          }
          if (transactionDate === submittedDate) {
            submittedDateRequests += 1;
            if (submittedDateRequests > 1) {
              return HttpResponse.json(
                {
                  code: "database_unavailable",
                  detail: "Context refresh failed.",
                  status: 503,
                  title: "Service Unavailable",
                  type: "about:blank",
                },
                { status: 503 },
              );
            }
          }
          return HttpResponse.json({
            ...cachedContext,
            derivedComparisonBalance: { amount: "20.00", currency: "USD" },
            transactionDate: transactionDate ?? "",
          } satisfies BalanceAdjustmentContextResponse);
        },
      ),
      adjustmentCreateHandler(async ({ request }) => {
        submittedBodies.push(await request.json());
        if (submittedBodies.length === 1) {
          return HttpResponse.json(
            {
              code: "account_balance_changed",
              detail: "The balance changed.",
              status: 409,
              title: "Conflict",
              type: "about:blank",
            },
            { status: 409 },
          );
        }
        return HttpResponse.json({
          outcome: "noChange",
          transaction: null,
        } satisfies AdjustmentFixtureResult);
      }),
    );
    const { queryClient } = renderRoute(
      `/finance/transactions?ledger=${ledger.id}`,
    );
    queryClient.setQueryData(
      getGetBalanceAdjustmentContextQueryKey(ledger.id, accountId, {
        transactionDate: cachedDate,
      }),
      { data: cachedContext, headers: new Headers(), status: 200 },
    );

    const trigger = await screen.findByRole(
      "button",
      { name: "记录 Transaction" },
      { timeout: 5_000 },
    );
    await waitFor(() => expect(trigger).toBeEnabled());
    await user.click(trigger);
    await user.click(
      await screen.findByRole("menuitem", { name: "Balance Adjustment" }),
    );
    const dialog = screen.getByRole("dialog", {
      name: "记录 Balance Adjustment",
    });
    const date = within(dialog).getByLabelText("Transaction 日期");
    fireEvent.change(date, { target: { value: submittedDate } });
    expect(await within(dialog).findByText("20.00 USD")).toBeVisible();
    const account = within(dialog).getByRole("combobox", { name: "Account" });
    const target = within(dialog).getByRole("textbox", {
      name: "目标余额",
    });
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    await user.type(target, "25.00");
    await user.type(note, "Preserve this note");
    await user.click(
      within(dialog).getByRole("button", { name: "记录 Balance Adjustment" }),
    );
    expect(await within(dialog).findByText("后端上下文刷新失败")).toBeVisible();

    fireEvent.change(date, { target: { value: cachedDate } });
    expect(date).toHaveValue(cachedDate);
    expect(within(dialog).queryByText("+3.00 USD")).not.toBeInTheDocument();
    expect(
      within(dialog).getByRole("button", { name: "记录 Balance Adjustment" }),
    ).toBeDisabled();
    expect(account).toHaveValue(accountId);
    expect(target).toHaveValue("25.00");
    expect(note).toHaveValue("Preserve this note");
    expect(submittedBodies).toHaveLength(1);

    releaseFreshDate();
    expect(await within(dialog).findByText("+1.00 USD")).toBeVisible();
    const record = within(dialog).getByRole("button", {
      name: "记录 Balance Adjustment",
    });
    expect(record).toBeEnabled();
    await user.click(record);
    await waitFor(() => expect(submittedBodies).toHaveLength(2));
    expect(submittedBodies[1]).toMatchObject({
      accountId,
      expectedAccountNature: "asset",
      expectedDerivedBalance: { amount: "24.00", currency: "USD" },
      targetBalance: { amount: "25.00", currency: "USD" },
      transactionDate: cachedDate,
    });
  });

  it("does not let an old pending conflict refresh authorize a cached date", async () => {
    const user = userEvent.setup();
    const submittedDate = "2027-04-09";
    const cachedDate = "2027-04-10";
    const account = { id: accountId, name: "Cash", status: "active" } as const;
    let releaseOldRefresh!: () => void;
    const oldRefreshGate = new Promise<void>((resolve) => {
      releaseOldRefresh = resolve;
    });
    let releaseFreshDate!: () => void;
    const freshDateGate = new Promise<void>((resolve) => {
      releaseFreshDate = resolve;
    });
    let oldDateRequests = 0;
    let oldRefreshResponded = false;
    let adjustmentRequests = 0;
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([...accounts]),
      getListFinanceCategoriesMockHandler([...categories]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
      http.get(
        "*/api/finance/ledgers/:ledgerId/accounts/:accountId/balance-adjustment-context",
        async ({ request }) => {
          const transactionDate = new URL(request.url).searchParams.get(
            "transactionDate",
          );
          if (transactionDate === cachedDate) {
            await freshDateGate;
            return HttpResponse.json({
              account,
              accountNature: "asset",
              derivedComparisonBalance: { amount: "24.00", currency: "USD" },
              transactionDate: cachedDate,
            } satisfies BalanceAdjustmentContextResponse);
          }
          if (transactionDate === submittedDate) {
            oldDateRequests += 1;
            if (oldDateRequests > 1) {
              await oldRefreshGate;
              oldRefreshResponded = true;
            }
          }
          return HttpResponse.json({
            account,
            accountNature: "asset",
            derivedComparisonBalance: {
              amount: oldDateRequests > 1 ? "27.00" : "20.00",
              currency: "USD",
            },
            transactionDate: transactionDate ?? "",
          } satisfies BalanceAdjustmentContextResponse);
        },
      ),
      adjustmentCreateHandler(() => {
        adjustmentRequests += 1;
        return HttpResponse.json(
          {
            code: "account_balance_changed",
            detail: "The balance changed.",
            status: 409,
            title: "Conflict",
            type: "about:blank",
          },
          { status: 409 },
        );
      }),
    );
    const { queryClient } = renderRoute(
      `/finance/transactions?ledger=${ledger.id}`,
    );
    queryClient.setQueryData(
      getGetBalanceAdjustmentContextQueryKey(ledger.id, accountId, {
        transactionDate: cachedDate,
      }),
      {
        data: {
          account,
          accountNature: "asset",
          derivedComparisonBalance: { amount: "22.00", currency: "USD" },
          transactionDate: cachedDate,
        } satisfies BalanceAdjustmentContextResponse,
        headers: new Headers(),
        status: 200,
      },
    );

    const trigger = await screen.findByRole(
      "button",
      { name: "记录 Transaction" },
      { timeout: 5_000 },
    );
    await waitFor(() => expect(trigger).toBeEnabled());
    await user.click(trigger);
    await user.click(
      await screen.findByRole("menuitem", { name: "Balance Adjustment" }),
    );
    const dialog = screen.getByRole("dialog", {
      name: "记录 Balance Adjustment",
    });
    const date = within(dialog).getByLabelText("Transaction 日期");
    fireEvent.change(date, { target: { value: submittedDate } });
    expect(await within(dialog).findByText("20.00 USD")).toBeVisible();
    const target = within(dialog).getByRole("textbox", {
      name: "目标余额",
    });
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    await user.type(target, "25.00");
    await user.type(note, "Preserve pending draft");
    await user.click(
      within(dialog).getByRole("button", { name: "记录 Balance Adjustment" }),
    );
    expect(
      await within(dialog).findByRole("status", {
        name: "正在刷新 Balance Adjustment 上下文",
      }),
    ).toBeVisible();
    expect(adjustmentRequests).toBe(1);
    await waitFor(() => expect(oldDateRequests).toBeGreaterThan(1));

    fireEvent.change(date, { target: { value: cachedDate } });
    expect(date).toHaveValue(cachedDate);
    expect(within(dialog).queryByText("+3.00 USD")).not.toBeInTheDocument();
    expect(
      within(dialog).getByRole("button", { name: /Balance Adjustment/ }),
    ).toBeDisabled();
    expect(target).toHaveValue("25.00");
    expect(note).toHaveValue("Preserve pending draft");

    releaseOldRefresh();
    await waitFor(() => expect(oldRefreshResponded).toBe(true));
    expect(within(dialog).queryByText("+3.00 USD")).not.toBeInTheDocument();
    expect(
      within(dialog).getByRole("button", { name: /Balance Adjustment/ }),
    ).toBeDisabled();

    releaseFreshDate();
    expect(await within(dialog).findByText("+1.00 USD")).toBeVisible();
    expect(
      within(dialog).getByRole("button", { name: "记录 Balance Adjustment" }),
    ).toBeEnabled();
    expect(adjustmentRequests).toBe(1);
  });

  it("preserves duplicate Account identity when the selected reference becomes stale", async () => {
    const user = userEvent.setup();
    let selectedAccountArchived = false;
    const duplicateAccounts = [
      accounts[0],
      {
        ...accounts[0],
        id: duplicateAccountId,
      },
    ] as const;
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler(() =>
        selectedAccountArchived
          ? [
              duplicateAccounts[0],
              { ...duplicateAccounts[1], status: "archived" as const },
            ]
          : [...duplicateAccounts],
      ),
      getListFinanceCategoriesMockHandler([...categories]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
      http.get(
        "*/api/finance/ledgers/:ledgerId/accounts/:accountId/balance-adjustment-context",
        ({ params, request }) =>
          HttpResponse.json({
            account: {
              id: String(params.accountId),
              name: "Cash",
              status: "active",
            },
            accountNature: "asset",
            derivedComparisonBalance: { amount: "20.00", currency: "USD" },
            transactionDate: new URL(request.url).searchParams.get(
              "transactionDate",
            ),
          }),
      ),
      adjustmentCreateHandler(() => {
        selectedAccountArchived = true;
        return HttpResponse.json(
          {
            code: "finance_account_archived",
            detail: "The selected Account is archived.",
            status: 409,
            title: "Conflict",
            type: "about:blank",
          },
          { status: 409 },
        );
      }),
    );
    renderRoute(`/finance/transactions?ledger=${ledger.id}`);

    const trigger = await screen.findByRole("button", {
      name: "记录 Transaction",
    });
    await waitFor(() => expect(trigger).toBeEnabled());
    await user.click(trigger);
    await user.click(
      await screen.findByRole("menuitem", { name: "Balance Adjustment" }),
    );
    const dialog = screen.getByRole("dialog", {
      name: "记录 Balance Adjustment",
    });
    const account = within(dialog).getByRole("combobox", { name: "Account" });
    await user.selectOptions(account, duplicateAccountId);
    const target = await within(dialog).findByRole("textbox", {
      name: "目标余额",
    });
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    await user.type(target, "25.00");
    await user.type(note, "Keep duplicate identity");
    await user.click(
      within(dialog).getByRole("button", { name: "记录 Balance Adjustment" }),
    );

    expect(
      await within(dialog).findByText(
        (_, element) =>
          element?.getAttribute("data-slot") === "field-error" &&
          element.textContent ===
            `所选 Account Cash（Account ID ${duplicateAccountId}） 已归档。请选择其他启用的 Account；目标余额和备注已保留。`,
      ),
    ).toBeVisible();
    expect(account).toHaveValue(duplicateAccountId);
    expect(
      within(account).getByRole("option", {
        name: `Cash（已归档）（Account ID ${duplicateAccountId}）（不可用）`,
      }),
    ).toBeDisabled();
    expect(target).toHaveValue("25.00");
    expect(note).toHaveValue("Keep duplicate identity");
    expect(
      within(dialog).getByRole("button", { name: "记录 Balance Adjustment" }),
    ).toBeDisabled();
    expect(account).toHaveFocus();
  });

  it("keeps target entry blocked until an initial context failure is retried", async () => {
    const user = userEvent.setup();
    let contextAvailable = false;
    let contextRequests = 0;
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([...accounts]),
      getListFinanceCategoriesMockHandler([...categories]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
      http.get(
        "*/api/finance/ledgers/:ledgerId/accounts/:accountId/balance-adjustment-context",
        ({ request }) => {
          contextRequests += 1;
          if (!contextAvailable) {
            return HttpResponse.json(
              {
                code: "database_unavailable",
                detail: "private database detail",
                status: 503,
                title: "Service Unavailable",
                type: "about:blank",
              },
              { status: 503 },
            );
          }
          return HttpResponse.json({
            account: { id: accountId, name: "Cash", status: "active" },
            accountNature: "asset",
            derivedComparisonBalance: { amount: "20.00", currency: "USD" },
            transactionDate: new URL(request.url).searchParams.get(
              "transactionDate",
            ),
          });
        },
      ),
    );
    renderRoute(`/finance/transactions?ledger=${ledger.id}`);

    const trigger = await screen.findByRole("button", {
      name: "记录 Transaction",
    });
    await waitFor(() => expect(trigger).toBeEnabled());
    await user.click(trigger);
    await user.click(
      await screen.findByRole("menuitem", { name: "Balance Adjustment" }),
    );
    const dialog = screen.getByRole("dialog", {
      name: "记录 Balance Adjustment",
    });
    expect(await within(dialog).findByText("无法加载调整上下文")).toBeVisible();
    expect(
      within(dialog).queryByText(/private database/i),
    ).not.toBeInTheDocument();
    expect(
      within(dialog).getByRole("textbox", { name: "目标余额" }),
    ).toBeDisabled();
    expect(
      within(dialog).getByRole("button", { name: "记录 Balance Adjustment" }),
    ).toBeDisabled();

    contextAvailable = true;
    await user.click(
      within(dialog).getByRole("button", { name: "重试上下文" }),
    );
    expect(await within(dialog).findByText("20.00 USD")).toBeVisible();
    expect(contextRequests).toBe(2);
    expect(
      within(dialog).getByRole("textbox", { name: "目标余额" }),
    ).toBeEnabled();
  });

  it("keeps cached Adjustment context and its preview invalid until a fresh refresh succeeds", async () => {
    const user = userEvent.setup();
    const today = new Date();
    const transactionDate = [
      today.getFullYear(),
      String(today.getMonth() + 1).padStart(2, "0"),
      String(today.getDate()).padStart(2, "0"),
    ].join("-");
    let releaseContext!: () => void;
    const contextGate = new Promise<void>((resolve) => {
      releaseContext = resolve;
    });
    let contextRequests = 0;
    let posts = 0;
    const cached = {
      account: { id: accountId, name: "Cash", status: "active" },
      accountNature: "asset",
      derivedComparisonBalance: { amount: "20.00", currency: "USD" },
      transactionDate,
    } satisfies BalanceAdjustmentContextResponse;
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([...accounts]),
      getListFinanceCategoriesMockHandler([...categories]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
      http.get(
        "*/api/finance/ledgers/:ledgerId/accounts/:accountId/balance-adjustment-context",
        async ({ request }) => {
          contextRequests += 1;
          await contextGate;
          return HttpResponse.json({
            ...cached,
            derivedComparisonBalance: { amount: "24.00", currency: "USD" },
            transactionDate:
              new URL(request.url).searchParams.get("transactionDate") ?? "",
          } satisfies BalanceAdjustmentContextResponse);
        },
      ),
      adjustmentCreateHandler(() => {
        posts += 1;
        return HttpResponse.json({
          outcome: "noChange",
          transaction: null,
        } satisfies AdjustmentFixtureResult);
      }),
    );
    const { queryClient } = renderRoute(
      `/finance/transactions?ledger=${ledger.id}`,
    );
    queryClient.setQueryData(
      getGetBalanceAdjustmentContextQueryKey(ledger.id, accountId, {
        transactionDate,
      }),
      { data: cached, headers: new Headers(), status: 200 },
    );
    const trigger = await screen.findByRole(
      "button",
      { name: "记录 Transaction" },
      { timeout: 5_000 },
    );
    await waitFor(() => expect(trigger).toBeEnabled());
    await user.click(trigger);
    await user.click(
      await screen.findByRole("menuitem", { name: "Balance Adjustment" }),
    );
    const dialog = screen.getByRole("dialog", {
      name: "记录 Balance Adjustment",
    });
    expect(
      await within(dialog).findByRole("status", {
        name: "正在加载 Balance Adjustment 上下文",
      }),
    ).toBeVisible();
    expect(within(dialog).queryByText("20.00 USD")).not.toBeInTheDocument();
    const target = within(dialog).getByRole("textbox", {
      name: "目标余额",
    });
    const record = within(dialog).getByRole("button", {
      name: "记录 Balance Adjustment",
    });
    expect(target).toBeDisabled();
    expect(record).toBeDisabled();
    expect(contextRequests).toBe(1);
    releaseContext();
    expect(await within(dialog).findByText("24.00 USD")).toBeVisible();
    await waitFor(() => expect(target).toBeEnabled());
    await user.type(target, "25.00");
    expect(within(dialog).getByText("+1.00 USD")).toBeVisible();
    expect(posts).toBe(0);
    expect(record).toBeEnabled();
  });

  it("hides cached Adjustment context after a failed refresh and recovers through retry", async () => {
    const user = userEvent.setup();
    const today = new Date();
    const transactionDate = [
      today.getFullYear(),
      String(today.getMonth() + 1).padStart(2, "0"),
      String(today.getDate()).padStart(2, "0"),
    ].join("-");
    let refreshAvailable = false;
    let contextRequests = 0;
    const cached = {
      account: { id: accountId, name: "Cash", status: "active" },
      accountNature: "asset",
      derivedComparisonBalance: { amount: "20.00", currency: "USD" },
      transactionDate,
    } satisfies BalanceAdjustmentContextResponse;
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([...accounts]),
      getListFinanceCategoriesMockHandler([...categories]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
      http.get(
        "*/api/finance/ledgers/:ledgerId/accounts/:accountId/balance-adjustment-context",
        ({ request }) => {
          contextRequests += 1;
          if (!refreshAvailable)
            return HttpResponse.json(
              {
                code: "database_unavailable",
                detail: "Unavailable",
                status: 503,
                title: "Service Unavailable",
                type: "about:blank",
              },
              { status: 503 },
            );
          return HttpResponse.json({
            ...cached,
            derivedComparisonBalance: { amount: "24.00", currency: "USD" },
            transactionDate:
              new URL(request.url).searchParams.get("transactionDate") ?? "",
          } satisfies BalanceAdjustmentContextResponse);
        },
      ),
    );
    const { queryClient } = renderRoute(
      `/finance/transactions?ledger=${ledger.id}`,
    );
    queryClient.setQueryData(
      getGetBalanceAdjustmentContextQueryKey(ledger.id, accountId, {
        transactionDate,
      }),
      { data: cached, headers: new Headers(), status: 200 },
    );
    const trigger = await screen.findByRole(
      "button",
      { name: "记录 Transaction" },
      { timeout: 5_000 },
    );
    await waitFor(() => expect(trigger).toBeEnabled());
    await user.click(trigger);
    await user.click(
      await screen.findByRole("menuitem", { name: "Balance Adjustment" }),
    );
    const dialog = screen.getByRole("dialog", {
      name: "记录 Balance Adjustment",
    });
    expect(await within(dialog).findByText("无法加载调整上下文")).toBeVisible();
    expect(within(dialog).queryByText("20.00 USD")).not.toBeInTheDocument();
    const target = within(dialog).getByRole("textbox", {
      name: "目标余额",
    });
    expect(target).toBeDisabled();
    expect(
      within(dialog).getByRole("button", { name: "记录 Balance Adjustment" }),
    ).toBeDisabled();
    refreshAvailable = true;
    await user.click(
      within(dialog).getByRole("button", { name: "重试上下文" }),
    );
    expect(await within(dialog).findByText("24.00 USD")).toBeVisible();
    expect(contextRequests).toBe(2);
    await waitFor(() => expect(target).toBeEnabled());
  });

  it("keeps archived Accounts out of creation and validates signed targets, currency precision and note", async () => {
    const user = userEvent.setup();
    const jpyAccountId = "22222222-2222-4222-8222-222222222226";
    const jpyAccount = {
      currency: "JPY",
      currentBalance: { amount: "0", currency: "JPY" },
      id: jpyAccountId,
      name: "Yen cash",
      nature: "asset",
      openingBalance: { amount: "0", currency: "JPY" },
      status: "active",
      trackingStartDate: "2026-01-01",
    } as const;
    const today = new Date();
    const transactionDate = [
      today.getFullYear(),
      String(today.getMonth() + 1).padStart(2, "0"),
      String(today.getDate()).padStart(2, "0"),
    ].join("-");
    const posted: unknown[] = [];
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([...accounts, jpyAccount]),
      getListFinanceCategoriesMockHandler([...categories]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
      http.get(
        "*/api/finance/ledgers/:ledgerId/accounts/:accountId/balance-adjustment-context",
        ({ params, request }) => {
          const jpy = params.accountId === jpyAccountId;
          return HttpResponse.json({
            account: {
              id: String(params.accountId),
              name: jpy ? "Yen cash" : "Cash",
              status: "active",
            },
            accountNature: "asset",
            derivedComparisonBalance: jpy
              ? { amount: "1000", currency: "JPY" }
              : { amount: "20.00", currency: "USD" },
            transactionDate:
              new URL(request.url).searchParams.get("transactionDate") ??
              transactionDate,
          } satisfies BalanceAdjustmentContextResponse);
        },
      ),
      adjustmentCreateHandler(async ({ request }) => {
        posted.push(await request.json());
        return HttpResponse.json({
          outcome: "noChange",
          transaction: null,
        } satisfies AdjustmentFixtureResult);
      }),
    );
    renderRoute(`/finance/transactions?ledger=${ledger.id}`);
    const trigger = await screen.findByRole(
      "button",
      { name: "记录 Transaction" },
      { timeout: 5_000 },
    );
    await waitFor(() => expect(trigger).toBeEnabled());
    await user.click(trigger);
    await user.click(
      await screen.findByRole("menuitem", { name: "Balance Adjustment" }),
    );
    const dialog = screen.getByRole("dialog", {
      name: "记录 Balance Adjustment",
    });
    const account = within(dialog).getByRole("combobox", { name: "Account" });
    expect(
      within(account).queryByRole("option", { name: /Old wallet/ }),
    ).not.toBeInTheDocument();
    expect(
      within(account).getByRole("option", { name: "Yen cash · JPY" }),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByText(/目标余额指该日期结束时已知的实际/),
    ).toBeVisible();
    const target = await within(dialog).findByRole("textbox", {
      name: "目标余额",
    });
    await waitFor(() => expect(target).toBeEnabled());
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    const record = within(dialog).getByRole("button", {
      name: "记录 Balance Adjustment",
    });
    await user.type(target, "12.345");
    await user.click(record);
    expect(
      within(dialog).getByText("USD 余额最多支持 2 位小数。"),
    ).toBeVisible();
    expect(target).toHaveFocus();
    expect(posted).toEqual([]);

    await user.clear(target);
    await user.selectOptions(account, jpyAccountId);
    expect(await within(dialog).findByText("1,000 JPY")).toBeVisible();
    await user.type(target, "-12.5");
    await user.click(record);
    expect(within(dialog).getByText("JPY 余额不能包含小数位。")).toBeVisible();
    expect(target).toHaveFocus();
    expect(posted).toEqual([]);

    await user.clear(target);
    await user.type(target, "-12");
    fireEvent.change(note, { target: { value: "x".repeat(501) } });
    await user.click(record);
    expect(within(dialog).getByText("备注不能超过 500 个字符。")).toBeVisible();
    expect(note).toHaveFocus();
    expect(posted).toEqual([]);

    fireEvent.change(note, { target: { value: "  Signed target  " } });
    await user.click(record);
    await waitFor(() =>
      expect(posted).toEqual([
        {
          accountId: jpyAccountId,
          expectedAccountNature: "asset",
          expectedDerivedBalance: { amount: "1000", currency: "JPY" },
          note: "Signed target",
          targetBalance: { amount: "-12", currency: "JPY" },
          transactionDate,
        },
      ]),
    );
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "记录 Balance Adjustment" }),
      ).not.toBeInTheDocument(),
    );
  });

  it("blocks Balance Adjustment submission when an Account dependency fails and preserves the draft through retry", async () => {
    const user = userEvent.setup();
    let failAccounts = false;
    let posts = 0;
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      http.get("*/api/finance/ledgers/:ledgerId/accounts", () => {
        if (failAccounts)
          return HttpResponse.json(
            {
              code: "database_unavailable",
              detail: "Unavailable",
              status: 503,
              title: "Service Unavailable",
              type: "about:blank",
            },
            { status: 503 },
          );
        return HttpResponse.json(accounts);
      }),
      getListFinanceCategoriesMockHandler([...categories]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
      http.get(
        "*/api/finance/ledgers/:ledgerId/accounts/:accountId/balance-adjustment-context",
        ({ request }) =>
          HttpResponse.json({
            account: { id: accountId, name: "Cash", status: "active" },
            accountNature: "asset",
            derivedComparisonBalance: { amount: "20.00", currency: "USD" },
            transactionDate:
              new URL(request.url).searchParams.get("transactionDate") ?? "",
          } satisfies BalanceAdjustmentContextResponse),
      ),
      adjustmentCreateHandler(() => {
        posts += 1;
        return HttpResponse.json({
          outcome: "noChange",
          transaction: null,
        } satisfies AdjustmentFixtureResult);
      }),
    );
    const { queryClient } = renderRoute(
      `/finance/transactions?ledger=${ledger.id}`,
    );
    const trigger = await screen.findByRole(
      "button",
      { name: "记录 Transaction" },
      { timeout: 5_000 },
    );
    await waitFor(() => expect(trigger).toBeEnabled());
    await user.click(trigger);
    await user.click(
      await screen.findByRole("menuitem", { name: "Balance Adjustment" }),
    );
    const dialog = screen.getByRole("dialog", {
      name: "记录 Balance Adjustment",
    });
    const target = await within(dialog).findByRole("textbox", {
      name: "目标余额",
    });
    await waitFor(() => expect(target).toBeEnabled());
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    const record = within(dialog).getByRole("button", {
      name: "记录 Balance Adjustment",
    });
    await user.type(target, "25.00");
    await user.type(note, "Keep dependency draft");
    expect(within(dialog).getByText("+5.00 USD")).toBeVisible();

    failAccounts = true;
    await act(async () => {
      await queryClient.refetchQueries({
        queryKey: getListFinanceAccountsQueryKey(ledger.id),
        exact: true,
      });
    });
    const retry = await within(dialog).findByRole("button", {
      name: "重试加载Account",
    });
    expect(record).toBeDisabled();
    expect(target).toHaveValue("25.00");
    expect(note).toHaveValue("Keep dependency draft");

    failAccounts = false;
    await user.click(retry);
    await within(dialog).findByText(
      (_, element) => element?.textContent === "Account数据已恢复。",
    );
    await waitFor(() => expect(record).toBeEnabled());
    expect(target).toHaveValue("25.00");
    expect(note).toHaveValue("Keep dependency draft");
    expect(posts).toBe(0);
    await user.click(record);
    await waitFor(() => expect(posts).toBe(1));
  });

  it("keeps the target and note after a failed Account recovery refresh and retries the rejection", async () => {
    const user = userEvent.setup();
    let failAccountRefresh = true;
    let accountReads = 0;
    const submitted: unknown[] = [];
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      http.get("*/api/finance/ledgers/:ledgerId/accounts", () => {
        accountReads += 1;
        if (accountReads > 1 && failAccountRefresh)
          return HttpResponse.json(
            {
              code: "database_unavailable",
              detail: "Unavailable",
              status: 503,
              title: "Service Unavailable",
              type: "about:blank",
            },
            { status: 503 },
          );
        return HttpResponse.json(accounts);
      }),
      getListFinanceCategoriesMockHandler([...categories]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
      http.get(
        "*/api/finance/ledgers/:ledgerId/accounts/:accountId/balance-adjustment-context",
        ({ request }) =>
          HttpResponse.json({
            account: { id: accountId, name: "Cash", status: "active" },
            accountNature: "asset",
            derivedComparisonBalance: { amount: "20.00", currency: "USD" },
            transactionDate:
              new URL(request.url).searchParams.get("transactionDate") ?? "",
          } satisfies BalanceAdjustmentContextResponse),
      ),
      adjustmentCreateHandler(async ({ request }) => {
        submitted.push(await request.json());
        if (submitted.length === 1)
          return HttpResponse.json(
            {
              code: "finance_account_archived",
              detail: "Account archived.",
              status: 409,
              title: "Conflict",
              type: "about:blank",
            },
            { status: 409 },
          );
        return HttpResponse.json({
          outcome: "noChange",
          transaction: null,
        } satisfies AdjustmentFixtureResult);
      }),
    );
    renderRoute(`/finance/transactions?ledger=${ledger.id}`);
    const trigger = await screen.findByRole(
      "button",
      { name: "记录 Transaction" },
      { timeout: 5_000 },
    );
    await waitFor(() => expect(trigger).toBeEnabled());
    await user.click(trigger);
    await user.click(
      await screen.findByRole("menuitem", { name: "Balance Adjustment" }),
    );
    const dialog = screen.getByRole("dialog", {
      name: "记录 Balance Adjustment",
    });
    const target = await within(dialog).findByRole("textbox", {
      name: "目标余额",
    });
    await waitFor(() => expect(target).toBeEnabled());
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    await user.type(target, "25.00");
    await user.type(note, "Keep rejected draft");
    await user.click(
      within(dialog).getByRole("button", { name: "记录 Balance Adjustment" }),
    );
    expect(
      await within(dialog).findByText(
        (_, element) =>
          element?.textContent ===
          "请先重试 Account 刷新，再提交此目标余额。所选 Account、目标余额和备注已保留。",
      ),
    ).toBeVisible();
    expect(submitted).toHaveLength(1);
    expect(target).toHaveValue("25.00");
    expect(note).toHaveValue("Keep rejected draft");
    expect(
      within(dialog).getByRole("button", { name: "记录 Balance Adjustment" }),
    ).toBeDisabled();
    failAccountRefresh = false;
    await user.click(
      within(dialog).getByRole("button", { name: "重试 Account 刷新" }),
    );
    await waitFor(() =>
      expect(
        within(dialog).getByRole("button", {
          name: "记录 Balance Adjustment",
        }),
      ).toBeEnabled(),
    );
    expect(target).toHaveValue("25.00");
    expect(note).toHaveValue("Keep rejected draft");
    await user.click(
      within(dialog).getByRole("button", { name: "记录 Balance Adjustment" }),
    );
    await waitFor(() => expect(submitted).toHaveLength(2));
    expect(submitted[1]).toEqual(submitted[0]);
  });

  it("uses the latest context after conflict recovery and blocks stale preview during a later refresh", async () => {
    const user = userEvent.setup();
    const today = new Date();
    const transactionDate = [
      today.getFullYear(),
      String(today.getMonth() + 1).padStart(2, "0"),
      String(today.getDate()).padStart(2, "0"),
    ].join("-");
    let contextReads = 0;
    let backgroundStarted = false;
    let releaseBackground!: () => void;
    const backgroundGate = new Promise<void>((resolve) => {
      releaseBackground = resolve;
    });
    const posted: unknown[] = [];
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([...accounts]),
      getListFinanceCategoriesMockHandler([...categories]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
      http.get(
        "*/api/finance/ledgers/:ledgerId/accounts/:accountId/balance-adjustment-context",
        async ({ request }) => {
          contextReads += 1;
          const amount =
            contextReads === 1
              ? "20.00"
              : contextReads === 2
                ? "24.00"
                : "26.00";
          if (contextReads >= 3) {
            backgroundStarted = true;
            await backgroundGate;
          }
          return HttpResponse.json({
            account: { id: accountId, name: "Cash", status: "active" },
            accountNature: contextReads >= 3 ? "liability" : "asset",
            derivedComparisonBalance: { amount, currency: "USD" },
            transactionDate:
              new URL(request.url).searchParams.get("transactionDate") ?? "",
          } satisfies BalanceAdjustmentContextResponse);
        },
      ),
      adjustmentCreateHandler(async ({ request }) => {
        posted.push(await request.json());
        if (posted.length === 1)
          return HttpResponse.json(
            {
              code: "account_balance_changed",
              detail: "Balance changed.",
              status: 409,
              title: "Conflict",
              type: "about:blank",
            },
            { status: 409 },
          );
        return HttpResponse.json({
          outcome: "noChange",
          transaction: null,
        } satisfies AdjustmentFixtureResult);
      }),
    );
    const { queryClient } = renderRoute(
      `/finance/transactions?ledger=${ledger.id}`,
    );
    const trigger = await screen.findByRole(
      "button",
      { name: "记录 Transaction" },
      { timeout: 5_000 },
    );
    await waitFor(() => expect(trigger).toBeEnabled());
    await user.click(trigger);
    await user.click(
      await screen.findByRole("menuitem", { name: "Balance Adjustment" }),
    );
    const dialog = screen.getByRole("dialog", {
      name: "记录 Balance Adjustment",
    });
    const target = await within(dialog).findByRole("textbox", {
      name: "目标余额",
    });
    await waitFor(() => expect(target).toBeEnabled());
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    const submit = within(dialog).getByRole("button", {
      name: "记录 Balance Adjustment",
    });
    await user.type(target, "25.00");
    await user.type(note, "Keep reconciliation note");
    await user.click(submit);
    await waitFor(() => expect(posted).toHaveLength(1));
    expect(await within(dialog).findByText("24.00 USD")).toBeVisible();
    expect(within(dialog).getByText("+1.00 USD")).toBeVisible();
    expect(target).toHaveValue("25.00");
    expect(note).toHaveValue("Keep reconciliation note");
    await waitFor(() => expect(target).toHaveFocus());
    expect(contextReads).toBe(2);

    note.focus();
    expect(note).toHaveFocus();
    act(() => {
      void queryClient.refetchQueries({
        queryKey: getGetBalanceAdjustmentContextQueryKey(ledger.id, accountId, {
          transactionDate,
        }),
        exact: true,
      });
    });
    await waitFor(() => expect(backgroundStarted).toBe(true));
    expect(within(dialog).queryByText("+1.00 USD")).not.toBeInTheDocument();
    expect(target).toBeDisabled();
    expect(submit).toBeDisabled();
    expect(target).toHaveValue("25.00");
    expect(note).toHaveValue("Keep reconciliation note");
    expect(note).toHaveFocus();
    expect(
      within(dialog).getByRole("status", {
        name: "正在加载 Balance Adjustment 上下文",
      }),
    ).toBeVisible();
    await act(async () => {
      releaseBackground();
      await Promise.resolve();
    });
    expect(await within(dialog).findByText("26.00 USD")).toBeVisible();
    expect(within(dialog).getByText("负债")).toBeVisible();
    expect(
      within(dialog).getByText("推导比较余额已从 20.00 USD 变为 26.00 USD。"),
    ).toBeVisible();
    expect(within(dialog).getByText(/性质已从资产变为负债/)).toBeVisible();
    expect(within(dialog).getByText("-1.00 USD")).toBeVisible();
    await waitFor(() => expect(target).toBeEnabled());
    expect(submit).toBeEnabled();
    expect(note).toHaveFocus();
    await user.click(submit);
    await waitFor(() => expect(posted).toHaveLength(2));
    expect(posted[0]).toMatchObject({
      expectedAccountNature: "asset",
      expectedDerivedBalance: { amount: "20.00", currency: "USD" },
      note: "Keep reconciliation note",
      targetBalance: { amount: "25.00", currency: "USD" },
    });
    expect(posted[1]).toMatchObject({
      expectedAccountNature: "liability",
      expectedDerivedBalance: { amount: "26.00", currency: "USD" },
      note: "Keep reconciliation note",
      targetBalance: { amount: "25.00", currency: "USD" },
    });
  });

  it("blocks stale preview after a later conflict context refresh fails and recovers through retry", async () => {
    const user = userEvent.setup();
    const today = new Date();
    const transactionDate = [
      today.getFullYear(),
      String(today.getMonth() + 1).padStart(2, "0"),
      String(today.getDate()).padStart(2, "0"),
    ].join("-");
    let contextReads = 0;
    const posted: unknown[] = [];
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([...accounts]),
      getListFinanceCategoriesMockHandler([...categories]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
      http.get(
        "*/api/finance/ledgers/:ledgerId/accounts/:accountId/balance-adjustment-context",
        ({ request }) => {
          contextReads += 1;
          if (contextReads === 3)
            return HttpResponse.json(
              {
                code: "database_unavailable",
                detail: "Unavailable",
                status: 503,
                title: "Service Unavailable",
                type: "about:blank",
              },
              { status: 503 },
            );
          const amount =
            contextReads === 1
              ? "20.00"
              : contextReads === 2
                ? "24.00"
                : "26.00";
          return HttpResponse.json({
            account: { id: accountId, name: "Cash", status: "active" },
            accountNature: "asset",
            derivedComparisonBalance: { amount, currency: "USD" },
            transactionDate:
              new URL(request.url).searchParams.get("transactionDate") ?? "",
          } satisfies BalanceAdjustmentContextResponse);
        },
      ),
      adjustmentCreateHandler(async ({ request }) => {
        posted.push(await request.json());
        if (posted.length === 1)
          return HttpResponse.json(
            {
              code: "account_balance_changed",
              detail: "Balance changed.",
              status: 409,
              title: "Conflict",
              type: "about:blank",
            },
            { status: 409 },
          );
        return HttpResponse.json({
          outcome: "noChange",
          transaction: null,
        } satisfies AdjustmentFixtureResult);
      }),
    );
    const { queryClient } = renderRoute(
      `/finance/transactions?ledger=${ledger.id}`,
    );
    const trigger = await screen.findByRole(
      "button",
      { name: "记录 Transaction" },
      { timeout: 5_000 },
    );
    await waitFor(() => expect(trigger).toBeEnabled());
    await user.click(trigger);
    await user.click(
      await screen.findByRole("menuitem", { name: "Balance Adjustment" }),
    );
    const dialog = screen.getByRole("dialog", {
      name: "记录 Balance Adjustment",
    });
    const target = await within(dialog).findByRole("textbox", {
      name: "目标余额",
    });
    await waitFor(() => expect(target).toBeEnabled());
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    const submit = within(dialog).getByRole("button", {
      name: "记录 Balance Adjustment",
    });
    await user.type(target, "25.00");
    await user.type(note, "Keep failed refresh draft");
    await user.click(submit);
    await waitFor(() => expect(posted).toHaveLength(1));
    expect(await within(dialog).findByText("24.00 USD")).toBeVisible();
    expect(within(dialog).getByText("+1.00 USD")).toBeVisible();
    expect(contextReads).toBe(2);

    await act(async () => {
      await queryClient.refetchQueries({
        queryKey: getGetBalanceAdjustmentContextQueryKey(ledger.id, accountId, {
          transactionDate,
        }),
        exact: true,
      });
    });
    expect(await within(dialog).findByText("无法加载调整上下文")).toBeVisible();
    expect(within(dialog).queryByText("+1.00 USD")).not.toBeInTheDocument();
    expect(target).toBeDisabled();
    expect(submit).toBeDisabled();
    expect(target).toHaveValue("25.00");
    expect(note).toHaveValue("Keep failed refresh draft");
    expect(contextReads).toBe(3);
    expect(posted).toHaveLength(1);

    await user.click(
      within(dialog).getByRole("button", { name: "重试上下文" }),
    );
    expect(await within(dialog).findByText("26.00 USD")).toBeVisible();
    expect(within(dialog).getByText("-1.00 USD")).toBeVisible();
    expect(
      within(dialog).getByText("推导比较余额已从 20.00 USD 变为 26.00 USD。"),
    ).toBeVisible();
    await waitFor(() => expect(target).toBeEnabled());
    expect(submit).toBeEnabled();
    expect(contextReads).toBe(4);
    expect(posted).toHaveLength(1);
    await user.click(submit);
    await waitFor(() => expect(posted).toHaveLength(2));
    expect(posted[1]).toMatchObject({
      expectedDerivedBalance: { amount: "26.00", currency: "USD" },
      targetBalance: { amount: "25.00", currency: "USD" },
      note: "Keep failed refresh draft",
    });
  });

  it("moves focus to conflict retry on refresh failures and to the target after retry success", async () => {
    const user = userEvent.setup();
    let releaseRetry!: () => void;
    const retryGate = new Promise<void>((resolve) => {
      releaseRetry = resolve;
    });
    let contextReads = 0;
    const posted: unknown[] = [];
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([...accounts]),
      getListFinanceCategoriesMockHandler([...categories]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
      http.get(
        "*/api/finance/ledgers/:ledgerId/accounts/:accountId/balance-adjustment-context",
        async ({ request }) => {
          contextReads += 1;
          if (contextReads === 2 || contextReads === 3)
            return HttpResponse.json(
              {
                code: "database_unavailable",
                detail: "Unavailable",
                status: 503,
                title: "Service Unavailable",
                type: "about:blank",
              },
              { status: 503 },
            );
          if (contextReads === 4) await retryGate;
          const amount = contextReads === 1 ? "20.00" : "24.00";
          return HttpResponse.json({
            account: { id: accountId, name: "Cash", status: "active" },
            accountNature: "asset",
            derivedComparisonBalance: { amount, currency: "USD" },
            transactionDate:
              new URL(request.url).searchParams.get("transactionDate") ?? "",
          } satisfies BalanceAdjustmentContextResponse);
        },
      ),
      adjustmentCreateHandler(async ({ request }) => {
        posted.push(await request.json());
        if (posted.length === 1)
          return HttpResponse.json(
            {
              code: "account_balance_changed",
              detail: "Balance changed.",
              status: 409,
              title: "Conflict",
              type: "about:blank",
            },
            { status: 409 },
          );
        return HttpResponse.json({
          outcome: "noChange",
          transaction: null,
        } satisfies AdjustmentFixtureResult);
      }),
    );
    renderRoute(`/finance/transactions?ledger=${ledger.id}`);
    const trigger = await screen.findByRole(
      "button",
      { name: "记录 Transaction" },
      { timeout: 5_000 },
    );
    await waitFor(() => expect(trigger).toBeEnabled());
    await user.click(trigger);
    await user.click(
      await screen.findByRole("menuitem", { name: "Balance Adjustment" }),
    );
    const dialog = screen.getByRole("dialog", {
      name: "记录 Balance Adjustment",
    });
    const target = await within(dialog).findByRole("textbox", {
      name: "目标余额",
    });
    await waitFor(() => expect(target).toBeEnabled());
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    const submit = within(dialog).getByRole("button", {
      name: "记录 Balance Adjustment",
    });
    await user.type(target, "25.00");
    await user.type(note, "Keep focus draft");
    await user.click(submit);
    expect(await within(dialog).findByText("后端上下文刷新失败")).toBeVisible();
    const firstRetry = within(dialog).getByRole("button", {
      name: "重试上下文刷新",
    });
    await waitFor(() => expect(firstRetry).toHaveFocus());
    expect(target).toBeDisabled();
    expect(target).toHaveValue("25.00");
    expect(note).toHaveValue("Keep focus draft");
    expect(contextReads).toBe(2);

    await user.click(firstRetry);
    await waitFor(() => expect(contextReads).toBe(3));
    const secondRetry = await within(dialog).findByRole("button", {
      name: "重试上下文刷新",
    });
    await waitFor(() => expect(secondRetry).toHaveFocus());
    expect(target).toBeDisabled();
    expect(target).toHaveValue("25.00");
    expect(note).toHaveValue("Keep focus draft");

    await user.click(secondRetry);
    expect(
      await within(dialog).findByRole("status", {
        name: "正在刷新 Balance Adjustment 上下文",
      }),
    ).toBeVisible();
    expect(target).toBeDisabled();
    expect(target).not.toHaveFocus();
    expect(contextReads).toBe(4);
    await act(async () => {
      releaseRetry();
      await Promise.resolve();
    });
    expect(await within(dialog).findByText("24.00 USD")).toBeVisible();
    await waitFor(() => expect(target).toBeEnabled());
    await waitFor(() => expect(target).toHaveFocus());
    expect(target).toHaveValue("25.00");
    expect(note).toHaveValue("Keep focus draft");
    expect(within(dialog).getByText("+1.00 USD")).toBeVisible();
    await user.click(submit);
    await waitFor(() => expect(posted).toHaveLength(2));
    expect(posted[1]).toMatchObject({
      expectedDerivedBalance: { amount: "24.00", currency: "USD" },
      targetBalance: { amount: "25.00", currency: "USD" },
      note: "Keep focus draft",
    });
  });

  it("clears the target and requires confirmation when a passive refresh changes the selected Account currency", async () => {
    const user = userEvent.setup();
    let accountCurrency: "CNY" | "USD" = "USD";
    const posted: unknown[] = [];
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      http.get("*/api/finance/ledgers/:ledgerId/accounts", () =>
        HttpResponse.json([
          { ...accounts[0], currency: accountCurrency },
          accounts[1],
        ]),
      ),
      getListFinanceCategoriesMockHandler([...categories]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
      http.get(
        "*/api/finance/ledgers/:ledgerId/accounts/:accountId/balance-adjustment-context",
        ({ request }) =>
          HttpResponse.json({
            account: { id: accountId, name: "Cash", status: "active" },
            accountNature: "asset",
            derivedComparisonBalance: {
              amount: accountCurrency === "CNY" ? "100.00" : "20.00",
              currency: accountCurrency,
            },
            transactionDate:
              new URL(request.url).searchParams.get("transactionDate") ?? "",
          } satisfies BalanceAdjustmentContextResponse),
      ),
      adjustmentCreateHandler(async ({ request }) => {
        posted.push(await request.json());
        return HttpResponse.json({
          outcome: "noChange",
          transaction: null,
        } satisfies AdjustmentFixtureResult);
      }),
    );
    const { queryClient } = renderRoute(
      `/finance/transactions?ledger=${ledger.id}`,
    );
    const trigger = await screen.findByRole(
      "button",
      { name: "记录 Transaction" },
      { timeout: 5_000 },
    );
    await waitFor(() => expect(trigger).toBeEnabled());
    await user.click(trigger);
    await user.click(
      await screen.findByRole("menuitem", { name: "Balance Adjustment" }),
    );
    const dialog = screen.getByRole("dialog", {
      name: "记录 Balance Adjustment",
    });
    const target = await within(dialog).findByRole("textbox", {
      name: "目标余额",
    });
    await waitFor(() => expect(target).toBeEnabled());
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    const submit = within(dialog).getByRole("button", {
      name: "记录 Balance Adjustment",
    });
    await user.type(target, "30.00");
    await user.type(note, "Keep currency drift");
    expect(within(dialog).getByText("+10.00 USD")).toBeVisible();

    accountCurrency = "CNY";
    await act(async () => {
      await queryClient.refetchQueries({
        queryKey: getListFinanceAccountsQueryKey(ledger.id),
        exact: true,
      });
    });
    expect(await within(dialog).findByText(/币种已变化/)).toBeVisible();
    expect(within(dialog).getByText(/旧目标金额已清空/)).toBeVisible();
    expect(target).toHaveValue("");
    expect(target).toBeDisabled();
    expect(within(dialog).queryByText("+10.00 USD")).not.toBeInTheDocument();
    expect(note).toHaveValue("Keep currency drift");
    expect(submit).toBeDisabled();
    expect(posted).toEqual([]);

    await user.click(
      within(dialog).getByRole("button", {
        name: "确认刷新后的 Account 币种",
      }),
    );
    expect(await within(dialog).findByText("100.00 CNY")).toBeVisible();
    await waitFor(() => expect(target).toBeEnabled());
    expect(target).toHaveValue("");
    expect(note).toHaveValue("Keep currency drift");
    expect(within(dialog).queryByText("+10.00 USD")).not.toBeInTheDocument();
    await user.type(target, "150.00");
    expect(within(dialog).getByText("+50.00 CNY")).toBeVisible();
    await user.click(submit);
    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toMatchObject({
      accountId,
      expectedAccountNature: "asset",
      expectedDerivedBalance: { amount: "100.00", currency: "CNY" },
      note: "Keep currency drift",
      targetBalance: { amount: "150.00", currency: "CNY" },
    });
  });

  it.each(["archived", "missing"] as const)(
    "blocks creation and shows the Account error when the selected reference becomes passively %s",
    async (mode) => {
      const user = userEvent.setup();
      let inactive = false;
      server.use(
        getListFinanceLedgersMockHandler([ledger]),
        http.get("*/api/finance/ledgers/:ledgerId/accounts", () =>
          HttpResponse.json(
            inactive
              ? mode === "archived"
                ? [{ ...accounts[0], status: "archived" }, accounts[1]]
                : [accounts[1]]
              : [...accounts],
          ),
        ),
        getListFinanceCategoriesMockHandler([...categories]),
        getListFinanceCurrenciesMockHandler([...currencies]),
        getListFinanceTransactionsMockHandler(history),
        http.get(
          "*/api/finance/ledgers/:ledgerId/accounts/:accountId/balance-adjustment-context",
          ({ request }) =>
            HttpResponse.json({
              account: { id: accountId, name: "Cash", status: "active" },
              accountNature: "asset",
              derivedComparisonBalance: { amount: "20.00", currency: "USD" },
              transactionDate:
                new URL(request.url).searchParams.get("transactionDate") ?? "",
            } satisfies BalanceAdjustmentContextResponse),
        ),
      );
      const { queryClient } = renderRoute(
        `/finance/transactions?ledger=${ledger.id}`,
      );
      const trigger = await screen.findByRole(
        "button",
        { name: "记录 Transaction" },
        { timeout: 5_000 },
      );
      await waitFor(() => expect(trigger).toBeEnabled());
      await user.click(trigger);
      await user.click(
        await screen.findByRole("menuitem", { name: "Balance Adjustment" }),
      );
      const dialog = screen.getByRole("dialog", {
        name: "记录 Balance Adjustment",
      });
      const target = await within(dialog).findByRole("textbox", {
        name: "目标余额",
      });
      await waitFor(() => expect(target).toBeEnabled());
      const note = within(dialog).getByRole("textbox", { name: "备注" });
      const submit = within(dialog).getByRole("button", {
        name: "记录 Balance Adjustment",
      });
      await user.type(target, "25.00");
      await user.type(note, "Keep account drift");
      expect(within(dialog).getByText("+5.00 USD")).toBeVisible();

      inactive = true;
      await act(async () => {
        await queryClient.refetchQueries({
          queryKey: getListFinanceAccountsQueryKey(ledger.id),
          exact: true,
        });
      });
      const expectedError =
        mode === "archived"
          ? "所选 Account Cash 已归档。请选择其他启用的 Account；目标余额和备注已保留。"
          : "所选 Account Cash 已不可用。请选择其他启用的 Account；目标余额和备注已保留。";
      expect(
        await within(dialog).findByText(
          (_, element) =>
            element?.getAttribute("data-slot") === "field-error" &&
            element.textContent === expectedError,
        ),
      ).toBeVisible();
      expect(target).toBeDisabled();
      expect(target).toHaveValue("25.00");
      expect(note).toHaveValue("Keep account drift");
      expect(within(dialog).queryByText("20.00 USD")).not.toBeInTheDocument();
      expect(within(dialog).queryByText("+5.00 USD")).not.toBeInTheDocument();
      expect(submit).toBeDisabled();
      expect(
        within(dialog).getByRole("option", { name: /（不可用）/ }),
      ).toBeDisabled();
    },
  );

  it("keeps the Account error when confirming simultaneous archived currency drift during creation", async () => {
    const user = userEvent.setup();
    let archivedAndChanged = false;
    const posted: unknown[] = [];
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      http.get("*/api/finance/ledgers/:ledgerId/accounts", () =>
        HttpResponse.json(
          archivedAndChanged
            ? [
                { ...accounts[0], currency: "CNY", status: "archived" },
                accounts[1],
              ]
            : [...accounts],
        ),
      ),
      getListFinanceCategoriesMockHandler([...categories]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
      http.get(
        "*/api/finance/ledgers/:ledgerId/accounts/:accountId/balance-adjustment-context",
        ({ request }) =>
          HttpResponse.json({
            account: { id: accountId, name: "Cash", status: "active" },
            accountNature: "asset",
            derivedComparisonBalance: { amount: "20.00", currency: "USD" },
            transactionDate:
              new URL(request.url).searchParams.get("transactionDate") ?? "",
          } satisfies BalanceAdjustmentContextResponse),
      ),
      adjustmentCreateHandler(async ({ request }) => {
        posted.push(await request.json());
        return HttpResponse.json({
          outcome: "noChange",
          transaction: null,
        } satisfies AdjustmentFixtureResult);
      }),
    );
    const { queryClient } = renderRoute(
      `/finance/transactions?ledger=${ledger.id}`,
    );
    const trigger = await screen.findByRole(
      "button",
      { name: "记录 Transaction" },
      { timeout: 5_000 },
    );
    await waitFor(() => expect(trigger).toBeEnabled());
    await user.click(trigger);
    await user.click(
      await screen.findByRole("menuitem", { name: "Balance Adjustment" }),
    );
    const dialog = screen.getByRole("dialog", {
      name: "记录 Balance Adjustment",
    });
    const target = await within(dialog).findByRole("textbox", {
      name: "目标余额",
    });
    await waitFor(() => expect(target).toBeEnabled());
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    const submit = within(dialog).getByRole("button", {
      name: "记录 Balance Adjustment",
    });
    await user.type(target, "30.00");
    await user.type(note, "Keep combined drift");
    expect(within(dialog).getByText("+10.00 USD")).toBeVisible();

    archivedAndChanged = true;
    await act(async () => {
      await queryClient.refetchQueries({
        queryKey: getListFinanceAccountsQueryKey(ledger.id),
        exact: true,
      });
    });
    const expectedError =
      "所选 Account Cash 已归档。请选择其他启用的 Account；目标余额和备注已保留。";
    const accountError = () =>
      within(dialog).getByText(
        (_, element) =>
          element?.getAttribute("data-slot") === "field-error" &&
          element.textContent === expectedError,
      );
    expect(await within(dialog).findByText(/币种已变化/)).toBeVisible();
    expect(accountError()).toBeVisible();
    const accountSelect = within(dialog).getByRole("combobox", {
      name: "Account",
    });
    expect(accountSelect).toHaveAttribute("aria-invalid", "true");
    expect(target).toHaveValue("");
    expect(target).toBeDisabled();
    expect(within(dialog).queryByText("+10.00 USD")).not.toBeInTheDocument();
    expect(note).toHaveValue("Keep combined drift");
    expect(submit).toBeDisabled();

    await user.click(
      within(dialog).getByRole("button", {
        name: "确认刷新后的 Account 币种",
      }),
    );
    expect(within(dialog).queryByText(/币种已变化/)).not.toBeInTheDocument();
    expect(accountError()).toBeVisible();
    expect(accountSelect).toHaveAttribute("aria-invalid", "true");
    expect(target).toHaveValue("");
    expect(target).toBeDisabled();
    expect(note).toHaveValue("Keep combined drift");
    expect(submit).toBeDisabled();
    expect(posted).toEqual([]);
  });

  it("cancels an in-flight pre-conflict context refresh and uses the post-conflict response", async () => {
    const user = userEvent.setup();
    const today = new Date();
    const transactionDate = [
      today.getFullYear(),
      String(today.getMonth() + 1).padStart(2, "0"),
      String(today.getDate()).padStart(2, "0"),
    ].join("-");
    let contextReads = 0;
    let releaseStale!: () => void;
    const staleGate = new Promise<void>((resolve) => {
      releaseStale = resolve;
    });
    let releasePost!: () => void;
    const postGate = new Promise<void>((resolve) => {
      releasePost = resolve;
    });
    const posted: unknown[] = [];
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([...accounts]),
      getListFinanceCategoriesMockHandler([...categories]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
      http.get(
        "*/api/finance/ledgers/:ledgerId/accounts/:accountId/balance-adjustment-context",
        async ({ request }) => {
          contextReads += 1;
          const read = contextReads;
          if (read === 2) await staleGate;
          const amount = read <= 2 ? "20.00" : "24.00";
          return HttpResponse.json({
            account: { id: accountId, name: "Cash", status: "active" },
            accountNature: "asset",
            derivedComparisonBalance: { amount, currency: "USD" },
            transactionDate:
              new URL(request.url).searchParams.get("transactionDate") ?? "",
          } satisfies BalanceAdjustmentContextResponse);
        },
      ),
      adjustmentCreateHandler(async ({ request }) => {
        posted.push(await request.json());
        if (posted.length === 1) {
          await postGate;
          return HttpResponse.json(
            {
              code: "account_balance_changed",
              detail: "Balance changed.",
              status: 409,
              title: "Conflict",
              type: "about:blank",
            },
            { status: 409 },
          );
        }
        return HttpResponse.json({
          outcome: "noChange",
          transaction: null,
        } satisfies AdjustmentFixtureResult);
      }),
    );
    const { queryClient } = renderRoute(
      `/finance/transactions?ledger=${ledger.id}`,
    );
    const trigger = await screen.findByRole(
      "button",
      { name: "记录 Transaction" },
      { timeout: 5_000 },
    );
    await waitFor(() => expect(trigger).toBeEnabled());
    await user.click(trigger);
    await user.click(
      await screen.findByRole("menuitem", { name: "Balance Adjustment" }),
    );
    const dialog = screen.getByRole("dialog", {
      name: "记录 Balance Adjustment",
    });
    const target = await within(dialog).findByRole("textbox", {
      name: "目标余额",
    });
    await waitFor(() => expect(target).toBeEnabled());
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    const submit = within(dialog).getByRole("button", {
      name: "记录 Balance Adjustment",
    });
    await user.type(target, "25.00");
    await user.type(note, "Resolve stale fetch");
    await user.click(submit);
    await waitFor(() => expect(posted).toHaveLength(1));

    act(() => {
      void queryClient
        .refetchQueries({
          queryKey: getGetBalanceAdjustmentContextQueryKey(
            ledger.id,
            accountId,
            { transactionDate },
          ),
          exact: true,
        })
        .catch(() => undefined);
    });
    await waitFor(() => expect(contextReads).toBe(2));
    expect(target).toBeDisabled();
    expect(within(dialog).queryByText("+5.00 USD")).not.toBeInTheDocument();

    await act(async () => {
      releasePost();
      await Promise.resolve();
    });
    expect(await within(dialog).findByText("24.00 USD")).toBeVisible();
    expect(
      within(dialog).getByText("推导比较余额已从 20.00 USD 变为 24.00 USD。"),
    ).toBeVisible();
    expect(within(dialog).getByText("+1.00 USD")).toBeVisible();
    await waitFor(() => expect(target).toBeEnabled());
    expect(target).toHaveValue("25.00");
    expect(note).toHaveValue("Resolve stale fetch");
    expect(contextReads).toBeGreaterThanOrEqual(3);

    await act(async () => {
      releaseStale();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(within(dialog).getByText("24.00 USD")).toBeVisible();
    expect(within(dialog).queryByText("20.00 USD")).not.toBeInTheDocument();
    expect(within(dialog).getByText("+1.00 USD")).toBeVisible();
    await user.click(submit);
    await waitFor(() => expect(posted).toHaveLength(2));
    expect(posted[1]).toMatchObject({
      expectedDerivedBalance: { amount: "24.00", currency: "USD" },
      targetBalance: { amount: "25.00", currency: "USD" },
      note: "Resolve stale fetch",
    });
  });

  it("clears the target and blocks resubmission when conflict recovery returns another currency", async () => {
    const user = userEvent.setup();
    let contextReads = 0;
    const posted: unknown[] = [];
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([...accounts]),
      getListFinanceCategoriesMockHandler([...categories]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
      http.get(
        "*/api/finance/ledgers/:ledgerId/accounts/:accountId/balance-adjustment-context",
        ({ request }) => {
          contextReads += 1;
          const mismatch = contextReads === 2;
          return HttpResponse.json({
            account: { id: accountId, name: "Cash", status: "active" },
            accountNature: "asset",
            derivedComparisonBalance: mismatch
              ? { amount: "100.00", currency: "CNY" }
              : {
                  amount: contextReads === 1 ? "20.00" : "24.00",
                  currency: "USD",
                },
            transactionDate:
              new URL(request.url).searchParams.get("transactionDate") ?? "",
          } satisfies BalanceAdjustmentContextResponse);
        },
      ),
      adjustmentCreateHandler(async ({ request }) => {
        posted.push(await request.json());
        if (posted.length === 1)
          return HttpResponse.json(
            {
              code: "account_balance_changed",
              detail: "Balance changed.",
              status: 409,
              title: "Conflict",
              type: "about:blank",
            },
            { status: 409 },
          );
        return HttpResponse.json({
          outcome: "noChange",
          transaction: null,
        } satisfies AdjustmentFixtureResult);
      }),
    );
    renderRoute(`/finance/transactions?ledger=${ledger.id}`);
    const trigger = await screen.findByRole(
      "button",
      { name: "记录 Transaction" },
      { timeout: 5_000 },
    );
    await waitFor(() => expect(trigger).toBeEnabled());
    await user.click(trigger);
    await user.click(
      await screen.findByRole("menuitem", { name: "Balance Adjustment" }),
    );
    const dialog = screen.getByRole("dialog", {
      name: "记录 Balance Adjustment",
    });
    const target = await within(dialog).findByRole("textbox", {
      name: "目标余额",
    });
    await waitFor(() => expect(target).toBeEnabled());
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    const submit = within(dialog).getByRole("button", {
      name: "记录 Balance Adjustment",
    });
    await user.type(target, "30.00");
    await user.type(note, "Keep mismatch");
    await user.click(submit);
    expect(await within(dialog).findByText("推导余额币种不一致")).toBeVisible();
    expect(within(dialog).getByText(/旧目标金额已清空/)).toBeVisible();
    expect(target).toHaveValue("");
    expect(target).toBeDisabled();
    expect(within(dialog).queryByText("+10.00 USD")).not.toBeInTheDocument();
    expect(note).toHaveValue("Keep mismatch");
    expect(submit).toBeDisabled();
    expect(posted).toHaveLength(1);
    expect(contextReads).toBe(2);

    await user.click(
      within(dialog).getByRole("button", { name: "重试上下文" }),
    );
    expect(await within(dialog).findByText("24.00 USD")).toBeVisible();
    await waitFor(() => expect(target).toBeEnabled());
    expect(target).toHaveValue("");
    expect(note).toHaveValue("Keep mismatch");
    await user.type(target, "25.00");
    expect(within(dialog).getByText("+1.00 USD")).toBeVisible();
    await user.click(submit);
    await waitFor(() => expect(posted).toHaveLength(2));
    expect(posted[1]).toMatchObject({
      expectedDerivedBalance: { amount: "24.00", currency: "USD" },
      targetBalance: { amount: "25.00", currency: "USD" },
      note: "Keep mismatch",
    });
  });

  it("keeps a Balance Adjustment pending across route remount", async () => {
    const user = userEvent.setup();
    const today = new Date();
    const transactionDate = [
      today.getFullYear(),
      String(today.getMonth() + 1).padStart(2, "0"),
      String(today.getDate()).padStart(2, "0"),
    ].join("-");
    let releaseRequest!: () => void;
    const requestGate = new Promise<void>((resolve) => {
      releaseRequest = resolve;
    });
    let requests = 0;
    let created = false;
    const adjustment = {
      account: { id: accountId, name: "Cash", status: "active" },
      correctionDelta: { amount: "1.00", currency: "USD" },
      id: "99999999-9999-4999-8999-999999999990",
      kind: "balanceAdjustment",
      ledgerId: ledger.id,
      note: null,
      transactionDate,
    } satisfies TransactionHistoryPageResponse["items"][number];
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([...accounts]),
      getListFinanceCategoriesMockHandler([...categories]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(() => ({
        items: created ? [adjustment, ...history.items] : history.items,
        nextCursor: null,
      })),
      http.get(
        "*/api/finance/ledgers/:ledgerId/accounts/:accountId/balance-adjustment-context",
        ({ request }) =>
          HttpResponse.json({
            account: adjustment.account,
            accountNature: "asset",
            derivedComparisonBalance: { amount: "20.00", currency: "USD" },
            transactionDate: new URL(request.url).searchParams.get(
              "transactionDate",
            ),
          }),
      ),
      adjustmentCreateHandler(async () => {
        requests += 1;
        await requestGate;
        created = true;
        return HttpResponse.json({
          outcome: "created",
          transaction: adjustment,
        } satisfies AdjustmentFixtureResult);
      }),
    );
    const { router } = renderRoute(`/finance/transactions?ledger=${ledger.id}`);

    const trigger = await screen.findByRole("button", {
      name: "记录 Transaction",
    });
    await waitFor(() => expect(trigger).toBeEnabled());
    await user.click(trigger);
    await user.click(
      await screen.findByRole("menuitem", { name: "Balance Adjustment" }),
    );
    const dialog = screen.getByRole("dialog", {
      name: "记录 Balance Adjustment",
    });
    const target = await within(dialog).findByRole("textbox", {
      name: "目标余额",
    });
    await user.type(target, "21.00");
    await user.click(
      within(dialog).getByRole("button", { name: "记录 Balance Adjustment" }),
    );

    expect(
      await within(dialog).findByRole("button", {
        name: "正在记录 Balance Adjustment…",
      }),
    ).toBeDisabled();
    expect(within(dialog).getByRole("button", { name: "取消" })).toBeDisabled();
    await user.keyboard("{Escape}");
    expect(dialog).toBeVisible();
    await waitFor(() => expect(requests).toBe(1));

    await act(async () => {
      await router.navigate(`/finance/accounts?ledger=${ledger.id}`);
    });
    await screen.findByRole("heading", { level: 1, name: "Accounts" });
    await act(async () => {
      await router.navigate(`/finance/transactions?ledger=${ledger.id}`);
    });
    await screen.findByRole("heading", { level: 1, name: "Transactions" });
    const remountedTrigger = await screen.findByRole("button", {
      name: "记录 Transaction",
    });
    expect(remountedTrigger).toBeDisabled();
    await waitFor(() => expect(requests).toBe(1));

    releaseRequest();
    await waitFor(() => expect(remountedTrigger).toBeEnabled());
    await waitFor(() => expect(requests).toBe(1));
    expect(
      await findHistoryRow("balanceAdjustment", transactionDate),
    ).toHaveTextContent("+1.00 USD");
  });

  it("preserves duplicate transfer identities when refresh removes the destination", async () => {
    const user = userEvent.setup();
    let referencesPresent = true;
    let accountRequests = 0;
    let releaseResponse!: () => void;
    const responseGate = new Promise<void>((resolve) => {
      releaseResponse = resolve;
    });
    const duplicateAccounts = [
      accounts[0],
      { ...accounts[0], id: duplicateAccountId },
      {
        ...accounts[0],
        id: destinationAccountId,
        name: "Savings",
      },
    ] as const;
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      http.get("*/api/finance/ledgers/:ledgerId/accounts", () => {
        accountRequests += 1;
        return HttpResponse.json(
          referencesPresent
            ? duplicateAccounts
            : [duplicateAccounts[0], duplicateAccounts[2]],
        );
      }),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
      transactionCreateHandler(async () => {
        await responseGate;
        return HttpResponse.json(
          {
            code: "finance_account_not_found",
            detail: "Account was not found.",
            status: 404,
            title: "Not found",
            type: "about:blank",
          },
          { status: 404 },
        );
      }),
    );
    renderRoute(`/finance/transactions?ledger=${ledger.id}`);

    const trigger = await screen.findByRole(
      "button",
      { name: "记录 Transaction" },
      { timeout: 5_000 },
    );
    await waitFor(() => expect(trigger).toBeEnabled());
    await user.click(trigger);
    await user.click(
      await screen.findByRole("menuitem", { name: "Internal Transfer" }),
    );
    const dialog = screen.getByRole("dialog", {
      name: "记录 Internal Transfer",
    });
    const source = within(dialog).getByRole("combobox", {
      name: "转出 Account",
    });
    const destination = within(dialog).getByRole("combobox", {
      name: "转入 Account",
    });
    const amount = within(dialog).getByRole("textbox", { name: "金额" });
    const date = within(dialog).getByLabelText("Transaction 日期");
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    await user.selectOptions(destination, duplicateAccountId);
    await user.type(amount, "27.50");
    await user.clear(date);
    await user.type(date, "2027-04-08");
    await user.type(note, "Keep transfer draft");
    await user.click(
      within(dialog).getByRole("button", { name: "记录 Internal Transfer" }),
    );

    referencesPresent = false;
    act(() => window.dispatchEvent(new Event("visibilitychange")));
    await waitFor(() => expect(accountRequests).toBeGreaterThan(1));
    expect(source).toHaveValue(accountId);
    expect(
      within(source).getByRole("option", {
        name: `Cash（Account ID ${accountId}） · USD`,
      }),
    ).not.toHaveAttribute("disabled");
    expect(destination).toHaveValue(duplicateAccountId);
    expect(
      within(destination).getByRole("option", {
        name: `Cash（Account ID ${duplicateAccountId}）（不可用）`,
      }),
    ).toBeDisabled();
    expect(amount).toHaveValue("27.50");
    expect(date).toHaveValue("2027-04-08");
    expect(note).toHaveValue("Keep transfer draft");

    releaseResponse();
    const message = `所选转入 Account Cash（Account ID ${duplicateAccountId}） 已不可用。请选择其他兼容的启用转入 Account；其他输入已保留。`;
    await waitFor(() =>
      expect(destination).toHaveAccessibleErrorMessage(message),
    );
    expect(
      within(dialog).getByText(
        (_, element) => element?.textContent === message,
      ),
    ).toBeVisible();
    await waitFor(() => expect(destination).toHaveFocus());
    expect(amount).toHaveValue("27.50");
    expect(date).toHaveValue("2027-04-08");
    expect(note).toHaveValue("Keep transfer draft");
  });

  it("refreshes Accounts and requires explicit source reselection when the source disappears", async () => {
    const user = userEvent.setup();
    const alternateSourceId = "22222222-2222-4222-8222-222222222226";
    let created = false;
    let accountRequests = 0;
    let postRequests = 0;
    let submittedBody: unknown;
    const transferAccounts = [
      accounts[0],
      {
        ...accounts[0],
        id: alternateSourceId,
        name: "Other source",
      },
      {
        ...accounts[0],
        id: destinationAccountId,
        name: "Savings",
      },
    ] as const;
    const createdTransfer = {
      destinationAccount: {
        id: destinationAccountId,
        name: "Savings",
        status: "active",
      },
      destinationAmount: { amount: "17.25", currency: "USD" },
      id: "99999999-9999-4999-8999-999999999996",
      kind: "internalTransfer",
      ledgerId: ledger.id,
      note: "Keep source missing draft",
      sourceAccount: {
        id: alternateSourceId,
        name: "Other source",
        status: "active",
      },
      sourceAmount: { amount: "17.25", currency: "USD" },
      transactionDate: "2027-04-04",
    } satisfies TransactionHistoryPageResponse["items"][number];
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      http.get("*/api/finance/ledgers/:ledgerId/accounts", () => {
        accountRequests += 1;
        return HttpResponse.json(
          accountRequests === 1
            ? transferAccounts
            : [transferAccounts[1], transferAccounts[2]],
        );
      }),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(() => ({
        items: created ? [createdTransfer, ...history.items] : history.items,
        nextCursor: null,
      })),
      transactionCreateHandler(async ({ request }) => {
        postRequests += 1;
        if (postRequests === 1)
          return HttpResponse.json(
            {
              type: "about:blank",
              title: "Not Found",
              status: 404,
              code: "finance_account_not_found",
              detail: "Account was not found.",
            },
            { status: 404 },
          );
        submittedBody = await request.json();
        created = true;
        return HttpResponse.json(createdTransfer, { status: 201 });
      }),
    );
    renderRoute(`/finance/transactions?ledger=${ledger.id}`);
    const trigger = await screen.findByRole(
      "button",
      { name: "记录 Transaction" },
      { timeout: 5_000 },
    );
    await waitFor(() => expect(trigger).toBeEnabled());
    await user.click(trigger);
    await user.click(
      await screen.findByRole("menuitem", { name: "Internal Transfer" }),
    );
    const dialog = screen.getByRole("dialog", {
      name: "记录 Internal Transfer",
    });
    const source = within(dialog).getByRole("combobox", {
      name: "转出 Account",
    });
    const destination = within(dialog).getByRole("combobox", {
      name: "转入 Account",
    });
    const amount = within(dialog).getByRole("textbox", { name: "金额" });
    const date = within(dialog).getByLabelText("Transaction 日期");
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    await user.selectOptions(destination, destinationAccountId);
    await user.type(amount, "17.25");
    await user.clear(date);
    await user.type(date, "2027-04-04");
    await user.type(note, "Keep source missing draft");
    await user.click(
      within(dialog).getByRole("button", { name: "记录 Internal Transfer" }),
    );
    const message =
      "所选转出 Account Cash 已不可用。请选择其他启用的转出 Account；其他输入已保留。";
    await waitFor(() => expect(source).toHaveAccessibleErrorMessage(message));
    await waitFor(() => expect(source).toHaveFocus());
    expect(source).toHaveValue(accountId);
    expect(
      within(source).getByRole("option", {
        name: `Cash（Account ID ${accountId}）（不可用）`,
      }),
    ).toBeDisabled();
    expect(destination).toHaveValue(destinationAccountId);
    expect(amount).toHaveValue("17.25");
    expect(date).toHaveValue("2027-04-04");
    expect(note).toHaveValue("Keep source missing draft");
    expect(postRequests).toBe(1);
    await user.selectOptions(source, alternateSourceId);
    expect(source).not.toHaveAttribute("aria-invalid", "true");
    expect(source).toHaveValue(alternateSourceId);
    expect(destination).toHaveValue(destinationAccountId);
    await user.click(
      within(dialog).getByRole("button", { name: "记录 Internal Transfer" }),
    );
    await waitFor(() =>
      expect(submittedBody).toEqual({
        amount: { amount: "17.25", currency: "USD" },
        destinationAccountId,
        kind: "internalTransfer",
        note: "Keep source missing draft",
        sourceAccountId: alternateSourceId,
        transactionDate: "2027-04-04",
      }),
    );
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "记录 Internal Transfer" }),
      ).not.toBeInTheDocument(),
    );
  });

  it("refreshes Accounts and requires source re-selection after its currency changes", async () => {
    const user = userEvent.setup();
    let sourceCurrencyChanged = false;
    let accountRequests = 0;
    let transactionRequests = 0;
    const duplicateAccounts = [
      accounts[0],
      { ...accounts[0], id: duplicateAccountId },
      {
        ...accounts[0],
        currency: "CNY",
        currentBalance: { amount: "18.00", currency: "CNY" },
        id: cnyAccountId,
        name: "Yuan reserve",
        openingBalance: { amount: "0.00", currency: "CNY" },
      },
    ] as const;
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      http.get("*/api/finance/ledgers/:ledgerId/accounts", () => {
        accountRequests += 1;
        return HttpResponse.json(
          sourceCurrencyChanged
            ? [
                {
                  ...duplicateAccounts[0],
                  currency: "CNY",
                  currentBalance: { amount: "20.00", currency: "CNY" },
                  openingBalance: { amount: "0.00", currency: "CNY" },
                },
                duplicateAccounts[1],
                duplicateAccounts[2],
              ]
            : duplicateAccounts,
        );
      }),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
      transactionCreateHandler(() => {
        transactionRequests += 1;
        sourceCurrencyChanged = true;
        return HttpResponse.json(
          {
            code: "validation_error",
            detail: "Transfer Accounts and amount must use the same currency.",
            status: 422,
            title: "Validation error",
            type: "about:blank",
          },
          { status: 422 },
        );
      }),
    );
    renderRoute(`/finance/transactions?ledger=${ledger.id}`);

    const trigger = await screen.findByRole(
      "button",
      { name: "记录 Transaction" },
      { timeout: 5_000 },
    );
    await waitFor(() => expect(trigger).toBeEnabled());
    await user.click(trigger);
    await user.click(
      await screen.findByRole("menuitem", { name: "Internal Transfer" }),
    );
    const dialog = screen.getByRole("dialog", {
      name: "记录 Internal Transfer",
    });
    const source = within(dialog).getByRole("combobox", {
      name: "转出 Account",
    });
    const destination = within(dialog).getByRole("combobox", {
      name: "转入 Account",
    });
    const amount = within(dialog).getByRole("textbox", { name: "金额" });
    const date = within(dialog).getByLabelText("Transaction 日期");
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    await user.selectOptions(destination, duplicateAccountId);
    await user.type(amount, "27.50");
    await user.clear(date);
    await user.type(date, "2027-04-10");
    await user.type(note, "Keep source currency draft");
    await user.click(
      within(dialog).getByRole("button", { name: "记录 Internal Transfer" }),
    );

    const message = `所选转出 Account Cash（Account ID ${accountId}） 的币种已改变。请重新选择有效的转出 Account；其他输入已保留。`;
    await waitFor(() => expect(source).toHaveAccessibleErrorMessage(message));
    expect(
      within(dialog).getByText(
        (_, element) => element?.textContent === message,
      ),
    ).toBeVisible();
    await waitFor(() => expect(accountRequests).toBeGreaterThan(1));
    await waitFor(() => expect(source).toHaveFocus());
    expect(source).toHaveValue(accountId);
    expect(
      within(source).getByRole("option", {
        name: `Cash（Account ID ${accountId}） · CNY`,
      }),
    ).not.toBeDisabled();
    expect(destination).toHaveValue(duplicateAccountId);
    expect(
      within(destination).getByRole("option", {
        name: `Cash（Account ID ${duplicateAccountId}）（不可用）`,
      }),
    ).toBeDisabled();
    expect(amount).toHaveValue("27.50");
    expect(date).toHaveValue("2027-04-10");
    expect(note).toHaveValue("Keep source currency draft");
    expect(
      within(dialog).getByRole("textbox", { name: "金额" }),
    ).toHaveAccessibleDescription("金额币种：CNY，由转出 Account 决定。");

    await user.click(
      within(dialog).getByRole("button", { name: "记录 Internal Transfer" }),
    );
    expect(transactionRequests).toBe(1);
    expect(source).toHaveValue(accountId);
    expect(destination).toHaveValue(duplicateAccountId);
    await user.selectOptions(source, cnyAccountId);
    expect(source).toHaveValue(cnyAccountId);
    expect(destination).toHaveValue("");
    expect(
      within(dialog).queryByText(
        (_, element) => element?.textContent === message,
      ),
    ).not.toBeInTheDocument();
    expect(amount).toHaveValue("27.50");
    expect(date).toHaveValue("2027-04-10");
    expect(note).toHaveValue("Keep source currency draft");
  });

  it("refreshes Accounts and requires destination re-selection after its currency changes", async () => {
    const user = userEvent.setup();
    let destinationCurrencyChanged = false;
    let accountRequests = 0;
    let transactionRequests = 0;
    const duplicateAccounts = [
      accounts[0],
      { ...accounts[0], id: duplicateAccountId },
      {
        ...accounts[0],
        id: destinationAccountId,
        name: "Savings",
      },
    ] as const;
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      http.get("*/api/finance/ledgers/:ledgerId/accounts", () => {
        accountRequests += 1;
        return HttpResponse.json(
          destinationCurrencyChanged
            ? [
                duplicateAccounts[0],
                {
                  ...duplicateAccounts[1],
                  currency: "CNY",
                  currentBalance: { amount: "20.00", currency: "CNY" },
                  openingBalance: { amount: "0.00", currency: "CNY" },
                },
                duplicateAccounts[2],
              ]
            : duplicateAccounts,
        );
      }),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
      transactionCreateHandler(() => {
        transactionRequests += 1;
        destinationCurrencyChanged = true;
        return HttpResponse.json(
          {
            code: "validation_error",
            detail: "Transfer Accounts and amount must use the same currency.",
            status: 422,
            title: "Validation error",
            type: "about:blank",
          },
          { status: 422 },
        );
      }),
    );
    renderRoute(`/finance/transactions?ledger=${ledger.id}`);

    const trigger = await screen.findByRole(
      "button",
      { name: "记录 Transaction" },
      { timeout: 5_000 },
    );
    await waitFor(() => expect(trigger).toBeEnabled());
    await user.click(trigger);
    await user.click(
      await screen.findByRole("menuitem", { name: "Internal Transfer" }),
    );
    const dialog = screen.getByRole("dialog", {
      name: "记录 Internal Transfer",
    });
    const source = within(dialog).getByRole("combobox", {
      name: "转出 Account",
    });
    const destination = within(dialog).getByRole("combobox", {
      name: "转入 Account",
    });
    const amount = within(dialog).getByRole("textbox", { name: "金额" });
    const date = within(dialog).getByLabelText("Transaction 日期");
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    await user.selectOptions(destination, duplicateAccountId);
    await user.type(amount, "63.25");
    await user.clear(date);
    await user.type(date, "2027-04-11");
    await user.type(note, "Keep destination currency draft");
    await user.click(
      within(dialog).getByRole("button", { name: "记录 Internal Transfer" }),
    );

    const message = `所选转入 Account Cash（Account ID ${duplicateAccountId}） 的币种已改变。请重新选择兼容的转入 Account；其他输入已保留。`;
    await waitFor(() =>
      expect(destination).toHaveAccessibleErrorMessage(message),
    );
    expect(
      within(dialog).getByText(
        (_, element) => element?.textContent === message,
      ),
    ).toBeVisible();
    await waitFor(() => expect(accountRequests).toBeGreaterThan(1));
    await waitFor(() => expect(destination).toHaveFocus());
    expect(source).toHaveValue(accountId);
    expect(destination).toHaveValue(duplicateAccountId);
    expect(
      within(destination).getByRole("option", {
        name: `Cash（Account ID ${duplicateAccountId}）（不可用）`,
      }),
    ).toBeDisabled();
    expect(amount).toHaveValue("63.25");
    expect(date).toHaveValue("2027-04-11");
    expect(note).toHaveValue("Keep destination currency draft");
    expect(
      within(dialog).getByRole("textbox", { name: "金额" }),
    ).toHaveAccessibleDescription("金额币种：USD，由转出 Account 决定。");

    await user.click(
      within(dialog).getByRole("button", { name: "记录 Internal Transfer" }),
    );
    expect(transactionRequests).toBe(1);
    await user.selectOptions(destination, destinationAccountId);
    expect(destination).toHaveValue(destinationAccountId);
    expect(
      within(dialog).queryByText(
        (_, element) => element?.textContent === message,
      ),
    ).not.toBeInTheDocument();
    expect(amount).toHaveValue("63.25");
    expect(date).toHaveValue("2027-04-11");
    expect(note).toHaveValue("Keep destination currency draft");
  });

  it("fails closed when currency recovery cannot refresh Accounts", async () => {
    const user = userEvent.setup();
    let accountRequests = 0;
    let transactionRequests = 0;
    const duplicateAccounts = [
      accounts[0],
      { ...accounts[0], id: duplicateAccountId },
    ] as const;
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      http.get("*/api/finance/ledgers/:ledgerId/accounts", () => {
        accountRequests += 1;
        if (accountRequests > 1) {
          return HttpResponse.json(
            {
              code: "database_unavailable",
              detail: "Database unavailable.",
              status: 503,
              title: "Service unavailable",
              type: "about:blank",
            },
            { status: 503 },
          );
        }
        return HttpResponse.json(duplicateAccounts);
      }),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
      transactionCreateHandler(() => {
        transactionRequests += 1;
        return HttpResponse.json(
          {
            code: "validation_error",
            detail: "Transfer Accounts and amount must use the same currency.",
            status: 422,
            title: "Validation error",
            type: "about:blank",
          },
          { status: 422 },
        );
      }),
    );
    renderRoute(`/finance/transactions?ledger=${ledger.id}`);

    const trigger = await screen.findByRole(
      "button",
      { name: "记录 Transaction" },
      { timeout: 5_000 },
    );
    await waitFor(() => expect(trigger).toBeEnabled());
    await user.click(trigger);
    await user.click(
      await screen.findByRole("menuitem", { name: "Internal Transfer" }),
    );
    const dialog = screen.getByRole("dialog", {
      name: "记录 Internal Transfer",
    });
    const source = within(dialog).getByRole("combobox", {
      name: "转出 Account",
    });
    const destination = within(dialog).getByRole("combobox", {
      name: "转入 Account",
    });
    const amount = within(dialog).getByRole("textbox", { name: "金额" });
    const date = within(dialog).getByLabelText("Transaction 日期");
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    await user.selectOptions(destination, duplicateAccountId);
    await user.type(amount, "71.25");
    await user.clear(date);
    await user.type(date, "2027-04-12");
    await user.type(note, "Keep failed refresh draft");
    await user.click(
      within(dialog).getByRole("button", { name: "记录 Internal Transfer" }),
    );

    const retry = await within(dialog).findByRole("button", {
      name: "重试加载Account",
    });
    expect(within(dialog).getAllByRole("button", { name: /重试/ })).toEqual([
      retry,
    ]);
    const recoveryAlert = await within(dialog).findByText(
      (_, element) =>
        element?.tagName === "P" &&
        element.textContent ===
          "无法刷新 Account。请先重试 Account 刷新后再提交此 Internal Transfer。",
    );
    expect(recoveryAlert).toBeVisible();
    expect(retry).toBeEnabled();
    expect(
      within(dialog).getByRole("button", { name: "记录 Internal Transfer" }),
    ).toBeDisabled();
    expect(accountRequests).toBe(2);
    expect(transactionRequests).toBe(1);
    expect(source).toHaveValue(accountId);
    expect(destination).toHaveValue(duplicateAccountId);
    expect(
      within(source).getByRole("option", {
        name: `Cash（Account ID ${accountId}） · USD`,
      }),
    ).not.toBeDisabled();
    expect(
      within(destination).getByRole("option", {
        name: `Cash（Account ID ${duplicateAccountId}） · USD`,
      }),
    ).not.toBeDisabled();
    expect(amount).toHaveValue("71.25");
    expect(date).toHaveValue("2027-04-12");
    expect(note).toHaveValue("Keep failed refresh draft");
    await user.type(note, " revised");
    expect(note).toHaveValue("Keep failed refresh draft revised");
    expect(recoveryAlert).toBeVisible();
    expect(retry).toBeEnabled();
    expect(
      within(dialog).getByRole("button", { name: "记录 Internal Transfer" }),
    ).toBeDisabled();
    expect(source).toHaveValue(accountId);
    expect(destination).toHaveValue(duplicateAccountId);
  });

  it("re-evaluates the preserved draft after Account recovery retry succeeds", async () => {
    const user = userEvent.setup();
    let accountRequests = 0;
    let transactionRequests = 0;
    const duplicateAccounts = [
      accounts[0],
      { ...accounts[0], id: duplicateAccountId },
      {
        ...accounts[0],
        id: destinationAccountId,
        name: "Savings",
      },
    ] as const;
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      http.get("*/api/finance/ledgers/:ledgerId/accounts", () => {
        accountRequests += 1;
        if (accountRequests === 2) {
          return HttpResponse.json(
            {
              code: "database_unavailable",
              detail: "Database unavailable.",
              status: 503,
              title: "Service unavailable",
              type: "about:blank",
            },
            { status: 503 },
          );
        }
        if (accountRequests > 2) {
          return HttpResponse.json([
            duplicateAccounts[0],
            {
              ...duplicateAccounts[1],
              currency: "CNY",
              currentBalance: { amount: "20.00", currency: "CNY" },
              openingBalance: { amount: "0.00", currency: "CNY" },
            },
            duplicateAccounts[2],
          ]);
        }
        return HttpResponse.json(duplicateAccounts);
      }),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
      transactionCreateHandler(() => {
        transactionRequests += 1;
        return HttpResponse.json(
          {
            code: "validation_error",
            detail: "Transfer Accounts and amount must use the same currency.",
            status: 422,
            title: "Validation error",
            type: "about:blank",
          },
          { status: 422 },
        );
      }),
    );
    renderRoute(`/finance/transactions?ledger=${ledger.id}`);

    const trigger = await screen.findByRole(
      "button",
      { name: "记录 Transaction" },
      { timeout: 5_000 },
    );
    await waitFor(() => expect(trigger).toBeEnabled());
    await user.click(trigger);
    await user.click(
      await screen.findByRole("menuitem", { name: "Internal Transfer" }),
    );
    const dialog = screen.getByRole("dialog", {
      name: "记录 Internal Transfer",
    });
    const source = within(dialog).getByRole("combobox", {
      name: "转出 Account",
    });
    const destination = within(dialog).getByRole("combobox", {
      name: "转入 Account",
    });
    const amount = within(dialog).getByRole("textbox", { name: "金额" });
    const date = within(dialog).getByLabelText("Transaction 日期");
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    await user.selectOptions(destination, duplicateAccountId);
    await user.type(amount, "82.75");
    await user.clear(date);
    await user.type(date, "2027-04-13");
    await user.type(note, "Keep retry recovery draft");
    await user.click(
      within(dialog).getByRole("button", { name: "记录 Internal Transfer" }),
    );

    const retry = await within(dialog).findByRole("button", {
      name: "重试加载Account",
    });
    expect(within(dialog).getAllByRole("button", { name: /重试/ })).toEqual([
      retry,
    ]);
    expect(
      within(dialog).getByRole("button", { name: "记录 Internal Transfer" }),
    ).toBeDisabled();
    await user.click(retry);

    const message = `所选转入 Account Cash（Account ID ${duplicateAccountId}） 的币种已改变。请重新选择兼容的转入 Account；其他输入已保留。`;
    await waitFor(() =>
      expect(destination).toHaveAccessibleErrorMessage(message),
    );
    expect(
      within(dialog).getByText(
        (_, element) => element?.textContent === message,
      ),
    ).toBeVisible();
    await waitFor(() => expect(destination).toHaveFocus());
    expect(accountRequests).toBe(3);
    expect(transactionRequests).toBe(1);
    expect(
      await within(dialog).findByText(
        (_, element) => element?.textContent === "Account数据已恢复。",
      ),
    ).toBeVisible();
    expect(
      within(dialog).getByRole("button", { name: "重试加载Account" }),
    ).toHaveAttribute("aria-disabled", "true");
    const recordTransfer = within(dialog).getByRole("button", {
      name: "记录 Internal Transfer",
    });
    expect(recordTransfer).toBeEnabled();
    expect(source).toHaveValue(accountId);
    expect(destination).toHaveValue(duplicateAccountId);
    expect(
      within(destination).getByRole("option", {
        name: `Cash（Account ID ${duplicateAccountId}）（不可用）`,
      }),
    ).toBeDisabled();
    expect(amount).toHaveValue("82.75");
    expect(date).toHaveValue("2027-04-13");
    expect(note).toHaveValue("Keep retry recovery draft");

    await user.click(recordTransfer);
    expect(transactionRequests).toBe(1);
    expect(destination).toHaveAccessibleErrorMessage(message);
    await user.selectOptions(destination, destinationAccountId);
    expect(destination).toHaveValue(destinationAccountId);
    expect(
      within(dialog).queryByText(
        (_, element) => element?.textContent === message,
      ),
    ).not.toBeInTheDocument();
    expect(amount).toHaveValue("82.75");
    expect(date).toHaveValue("2027-04-13");
    expect(note).toHaveValue("Keep retry recovery draft");
  });

  it("blocks passive currency changes for both roles and requires explicit reselection before exact submission", async () => {
    const user = userEvent.setup();
    let currenciesChanged = false;
    let accountRequests = 0;
    let postRequests = 0;
    let submittedBody: unknown;
    const source = { ...accounts[0], name: "现金{account}" };
    const destination = {
      ...accounts[0],
      id: destinationAccountId,
      name: "储蓄{category}",
    };
    const changedAccounts = [
      {
        ...source,
        currency: "CNY",
        currentBalance: { amount: "20.00", currency: "CNY" },
        openingBalance: { amount: "0.00", currency: "CNY" },
      },
      {
        ...destination,
        currency: "CNY",
        currentBalance: { amount: "30.00", currency: "CNY" },
        openingBalance: { amount: "0.00", currency: "CNY" },
      },
    ] as const;
    const transfer = {
      destinationAccount: {
        id: destinationAccountId,
        name: destination.name,
        status: "active",
      },
      destinationAmount: { amount: "27.50", currency: "CNY" },
      id: "99999999-9999-4999-8999-999999999997",
      kind: "internalTransfer",
      ledgerId: ledger.id,
      note: "Keep passive currency draft",
      sourceAccount: {
        id: accountId,
        name: source.name,
        status: "active",
      },
      sourceAmount: { amount: "27.50", currency: "CNY" },
      transactionDate: "2027-04-14",
    } satisfies TransactionHistoryPageResponse["items"][number];
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      http.get("*/api/finance/ledgers/:ledgerId/accounts", () => {
        accountRequests += 1;
        return HttpResponse.json(
          currenciesChanged ? changedAccounts : [source, destination],
        );
      }),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
      transactionCreateHandler(async ({ request }) => {
        postRequests += 1;
        submittedBody = await request.json();
        return HttpResponse.json(transfer, { status: 201 });
      }),
    );
    renderRoute(`/finance/transactions?ledger=${ledger.id}`);
    const trigger = await screen.findByRole(
      "button",
      { name: "记录 Transaction" },
      { timeout: 5_000 },
    );
    await waitFor(() => expect(trigger).toBeEnabled());
    await user.click(trigger);
    await user.click(
      await screen.findByRole("menuitem", { name: "Internal Transfer" }),
    );
    const dialog = screen.getByRole("dialog", {
      name: "记录 Internal Transfer",
    });
    const sourceChoice = within(dialog).getByRole("combobox", {
      name: "转出 Account",
    });
    const destinationChoice = within(dialog).getByRole("combobox", {
      name: "转入 Account",
    });
    const amount = within(dialog).getByRole("textbox", { name: "金额" });
    const date = within(dialog).getByLabelText("Transaction 日期");
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    await user.selectOptions(destinationChoice, destinationAccountId);
    await user.type(amount, "27.50");
    await user.clear(date);
    await user.type(date, "2027-04-14");
    await user.type(note, "Keep passive currency draft");
    expect(
      within(sourceChoice).getByRole("option", {
        name: "现金{account} · USD",
      }),
    ).toHaveValue(accountId);

    currenciesChanged = true;
    act(() => window.dispatchEvent(new Event("visibilitychange")));
    await waitFor(() => expect(accountRequests).toBeGreaterThan(1));
    const sourceMessage =
      "所选转出 Account 现金{account} 的币种已改变。请重新选择有效的转出 Account；其他输入已保留。";
    const destinationMessage =
      "所选转入 Account 储蓄{category} 的币种已改变。请重新选择兼容的转入 Account；其他输入已保留。";
    await waitFor(() =>
      expect(sourceChoice).toHaveAccessibleErrorMessage(sourceMessage),
    );
    await waitFor(() =>
      expect(destinationChoice).toHaveAccessibleErrorMessage(
        destinationMessage,
      ),
    );
    expect(sourceChoice).toHaveAttribute("aria-invalid", "true");
    expect(destinationChoice).toHaveAttribute("aria-invalid", "true");
    expect(
      within(dialog).getByText(
        (_, element) => element?.textContent === sourceMessage,
      ),
    ).toBeVisible();
    expect(
      within(dialog).getByText(
        (_, element) => element?.textContent === destinationMessage,
      ),
    ).toBeVisible();
    expect(
      within(dialog).queryByText(/现金Account|储蓄Category/),
    ).not.toBeInTheDocument();
    await waitFor(() => expect(sourceChoice).toHaveFocus());
    expect(sourceChoice).toHaveValue(accountId);
    expect(destinationChoice).toHaveValue(destinationAccountId);
    expect(amount).toHaveValue("27.50");
    expect(date).toHaveValue("2027-04-14");
    expect(note).toHaveValue("Keep passive currency draft");
    expect(amount).toHaveAccessibleDescription(
      "金额币种：CNY，由转出 Account 决定。",
    );
    expect(
      within(sourceChoice).getByRole("option", {
        name: "现金{account} · CNY",
      }),
    ).toHaveValue(accountId);
    expect(
      within(destinationChoice).getByRole("option", {
        name: "储蓄{category} · CNY",
      }),
    ).toHaveValue(destinationAccountId);
    await user.click(
      within(dialog).getByRole("button", { name: "记录 Internal Transfer" }),
    );
    expect(postRequests).toBe(0);
    expect(sourceChoice).toHaveFocus();

    await user.selectOptions(sourceChoice, "");
    await user.selectOptions(sourceChoice, accountId);
    await user.selectOptions(destinationChoice, "");
    await user.selectOptions(destinationChoice, destinationAccountId);
    await waitFor(() =>
      expect(sourceChoice).not.toHaveAttribute("aria-invalid", "true"),
    );
    expect(destinationChoice).not.toHaveAttribute("aria-invalid", "true");
    await user.click(
      within(dialog).getByRole("button", { name: "记录 Internal Transfer" }),
    );
    await waitFor(() =>
      expect(submittedBody).toEqual({
        amount: { amount: "27.50", currency: "CNY" },
        destinationAccountId,
        kind: "internalTransfer",
        note: "Keep passive currency draft",
        sourceAccountId: accountId,
        transactionDate: "2027-04-14",
      }),
    );
    expect(postRequests).toBe(1);
  });

  it("revalidates a single passively changed role through the single Account retry", async () => {
    const user = userEvent.setup();
    const alternateDestinationId = "22222222-2222-4222-8222-222222222226";
    let accountMode: "initial" | "fail" | "changed" = "initial";
    let postRequests = 0;
    let submittedBody: unknown;
    const source = { ...accounts[0], name: "Cash" };
    const destination = {
      ...accounts[0],
      id: destinationAccountId,
      name: "Savings",
    };
    const alternateDestination = {
      ...accounts[0],
      id: alternateDestinationId,
      name: "Other savings",
    };
    const changedDestination = {
      ...destination,
      currency: "CNY",
      currentBalance: { amount: "30.00", currency: "CNY" },
      openingBalance: { amount: "0.00", currency: "CNY" },
    };
    const transfer = {
      destinationAccount: {
        id: alternateDestinationId,
        name: alternateDestination.name,
        status: "active",
      },
      destinationAmount: { amount: "31.25", currency: "USD" },
      id: "99999999-9999-4999-8999-999999999995",
      kind: "internalTransfer",
      ledgerId: ledger.id,
      note: "Keep dependency retry draft",
      sourceAccount: { id: accountId, name: source.name, status: "active" },
      sourceAmount: { amount: "31.25", currency: "USD" },
      transactionDate: "2027-04-15",
    } satisfies TransactionHistoryPageResponse["items"][number];
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      http.get("*/api/finance/ledgers/:ledgerId/accounts", () => {
        if (accountMode === "fail")
          return HttpResponse.json({ detail: "Unavailable" }, { status: 503 });
        return HttpResponse.json(
          accountMode === "changed"
            ? [source, changedDestination, alternateDestination]
            : [source, destination, alternateDestination],
        );
      }),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
      transactionCreateHandler(async ({ request }) => {
        postRequests += 1;
        submittedBody = await request.json();
        return HttpResponse.json(transfer, { status: 201 });
      }),
    );
    const { queryClient } = renderRoute(
      `/finance/transactions?ledger=${ledger.id}`,
    );
    const trigger = await screen.findByRole(
      "button",
      { name: "记录 Transaction" },
      { timeout: 5_000 },
    );
    await waitFor(() => expect(trigger).toBeEnabled());
    await user.click(trigger);
    await user.click(
      await screen.findByRole("menuitem", { name: "Internal Transfer" }),
    );
    const dialog = screen.getByRole("dialog", {
      name: "记录 Internal Transfer",
    });
    const sourceChoice = within(dialog).getByRole("combobox", {
      name: "转出 Account",
    });
    const destinationChoice = within(dialog).getByRole("combobox", {
      name: "转入 Account",
    });
    const amount = within(dialog).getByRole("textbox", { name: "金额" });
    const date = within(dialog).getByLabelText("Transaction 日期");
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    await user.selectOptions(destinationChoice, destinationAccountId);
    await user.type(amount, "31.25");
    await user.clear(date);
    await user.type(date, "2027-04-15");
    await user.type(note, "Keep dependency retry draft");

    accountMode = "fail";
    await act(async () => {
      await queryClient.refetchQueries({
        queryKey: getListFinanceAccountsQueryKey(ledger.id),
        exact: true,
      });
    });
    const retry = await within(dialog).findByRole("button", {
      name: "重试加载Account",
    });
    expect(within(dialog).getAllByRole("button", { name: /重试/ })).toEqual([
      retry,
    ]);
    expect(
      within(dialog).getByRole("button", { name: "记录 Internal Transfer" }),
    ).toBeDisabled();

    accountMode = "changed";
    await user.click(retry);
    const message =
      "所选转入 Account Savings 的币种已改变。请重新选择兼容的转入 Account；其他输入已保留。";
    await waitFor(() =>
      expect(destinationChoice).toHaveAccessibleErrorMessage(message),
    );
    await waitFor(() => expect(destinationChoice).toHaveFocus());
    expect(sourceChoice).not.toHaveAttribute("aria-invalid", "true");
    expect(sourceChoice).toHaveValue(accountId);
    expect(destinationChoice).toHaveValue(destinationAccountId);
    expect(amount).toHaveValue("31.25");
    expect(date).toHaveValue("2027-04-15");
    expect(note).toHaveValue("Keep dependency retry draft");
    expect(amount).toHaveAccessibleDescription(
      "金额币种：USD，由转出 Account 决定。",
    );
    expect(
      await within(dialog).findByText(
        (_, element) => element?.textContent === "Account数据已恢复。",
      ),
    ).toBeVisible();
    expect(
      within(destinationChoice).getByRole("option", {
        name: `Savings（Account ID ${destinationAccountId}）（不可用）`,
      }),
    ).toBeDisabled();
    await user.click(
      within(dialog).getByRole("button", { name: "记录 Internal Transfer" }),
    );
    expect(postRequests).toBe(0);
    expect(destinationChoice).toHaveFocus();
    await user.selectOptions(destinationChoice, alternateDestinationId);
    await waitFor(() =>
      expect(destinationChoice).not.toHaveAttribute("aria-invalid", "true"),
    );
    await user.click(
      within(dialog).getByRole("button", { name: "记录 Internal Transfer" }),
    );
    await waitFor(() =>
      expect(submittedBody).toEqual({
        amount: { amount: "31.25", currency: "USD" },
        destinationAccountId: alternateDestinationId,
        kind: "internalTransfer",
        note: "Keep dependency retry draft",
        sourceAccountId: accountId,
        transactionDate: "2027-04-15",
      }),
    );
    expect(postRequests).toBe(1);
  });

  it("recomputes transfer identities from refreshed resources by ID without substituting references", async () => {
    const user = userEvent.setup();
    const extraAccountId = "22222222-2222-4222-8222-222222222227";
    const archivedAccountId = "22222222-2222-4222-8222-222222222228";
    let stage = 0;
    let postRequests = 0;
    let submittedBody: unknown;
    const source = { ...accounts[0], name: "Cash" };
    const destination = {
      ...accounts[0],
      id: destinationAccountId,
      name: "Savings",
    };
    const extra = { ...accounts[0], id: extraAccountId, name: "Reserve" };
    const archived = {
      ...accounts[0],
      id: archivedAccountId,
      name: "Cash（已归档）",
      status: "archived" as const,
    };
    const accountsForStage = () => {
      if (stage === 1)
        return [
          { ...source, name: "Savings" },
          { ...destination, name: "Cash" },
          extra,
        ];
      if (stage === 2)
        return [
          { ...source, name: "Cash" },
          { ...destination, name: "Cash" },
          { ...extra, name: "   " },
        ];
      if (stage === 3)
        return [
          { ...source, name: "Cash（已归档）" },
          { ...destination, name: "Cash（已归档）" },
          extra,
          archived,
        ];
      if (stage === 4)
        return [{ ...source, name: "Cash（已归档）" }, extra, archived];
      return [source, destination, extra];
    };
    const transfer = {
      destinationAccount: {
        id: extraAccountId,
        name: extra.name,
        status: "active",
      },
      destinationAmount: { amount: "18.00", currency: "USD" },
      id: "99999999-9999-4999-8999-999999999994",
      kind: "internalTransfer",
      ledgerId: ledger.id,
      note: "Identity draft",
      sourceAccount: { id: accountId, name: source.name, status: "active" },
      sourceAmount: { amount: "18.00", currency: "USD" },
      transactionDate: "2027-04-16",
    } satisfies TransactionHistoryPageResponse["items"][number];
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      http.get("*/api/finance/ledgers/:ledgerId/accounts", () =>
        HttpResponse.json(accountsForStage()),
      ),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
      transactionCreateHandler(async ({ request }) => {
        postRequests += 1;
        submittedBody = await request.json();
        return HttpResponse.json(transfer, { status: 201 });
      }),
    );
    const { queryClient } = renderRoute(
      `/finance/transactions?ledger=${ledger.id}`,
    );
    const refreshAccounts = async () => {
      await act(async () => {
        await queryClient.refetchQueries({
          queryKey: getListFinanceAccountsQueryKey(ledger.id),
          exact: true,
        });
      });
    };
    const trigger = await screen.findByRole(
      "button",
      { name: "记录 Transaction" },
      { timeout: 5_000 },
    );
    await waitFor(() => expect(trigger).toBeEnabled());
    await user.click(trigger);
    await user.click(
      await screen.findByRole("menuitem", { name: "Internal Transfer" }),
    );
    const dialog = screen.getByRole("dialog", {
      name: "记录 Internal Transfer",
    });
    const sourceChoice = within(dialog).getByRole("combobox", {
      name: "转出 Account",
    });
    const destinationChoice = within(dialog).getByRole("combobox", {
      name: "转入 Account",
    });
    const amount = within(dialog).getByRole("textbox", { name: "金额" });
    const date = within(dialog).getByLabelText("Transaction 日期");
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    await user.selectOptions(destinationChoice, destinationAccountId);
    await user.type(amount, "18.00");
    await user.clear(date);
    await user.type(date, "2027-04-16");
    await user.type(note, "Identity draft");

    stage = 1;
    await refreshAccounts();
    await waitFor(() =>
      expect(
        within(sourceChoice).getByRole("option", { name: "Savings · USD" }),
      ).toHaveValue(accountId),
    );
    expect(
      within(sourceChoice).getByRole("option", { name: "Cash · USD" }),
    ).toHaveValue(destinationAccountId);
    expect(
      within(destinationChoice).getByRole("option", { name: "Cash · USD" }),
    ).toHaveValue(destinationAccountId);
    expect(sourceChoice).toHaveValue(accountId);
    expect(destinationChoice).toHaveValue(destinationAccountId);

    stage = 2;
    await refreshAccounts();
    await waitFor(() =>
      expect(
        within(sourceChoice).getByRole("option", {
          name: `Cash（Account ID ${accountId}） · USD`,
        }),
      ).toHaveValue(accountId),
    );
    expect(
      within(sourceChoice).getByRole("option", {
        name: `Cash（Account ID ${destinationAccountId}） · USD`,
      }),
    ).toHaveValue(destinationAccountId);
    expect(
      within(sourceChoice).getByRole("option", {
        name: `Account（Account ID ${extraAccountId}） · USD`,
      }),
    ).toHaveValue(extraAccountId);
    expect(
      within(destinationChoice).getByRole("option", {
        name: `Cash（Account ID ${destinationAccountId}） · USD`,
      }),
    ).toHaveValue(destinationAccountId);

    stage = 3;
    await refreshAccounts();
    await waitFor(() =>
      expect(
        within(sourceChoice).getByRole("option", {
          name: `Cash（已归档）（启用）（Account ID ${accountId}） · USD`,
        }),
      ).toHaveValue(accountId),
    );
    expect(
      within(destinationChoice).getByRole("option", {
        name: `Cash（已归档）（启用）（Account ID ${destinationAccountId}） · USD`,
      }),
    ).toHaveValue(destinationAccountId);
    expect(
      within(sourceChoice).queryByRole("option", {
        name: new RegExp(archivedAccountId),
      }),
    ).not.toBeInTheDocument();

    stage = 4;
    await refreshAccounts();
    const unavailableName = `Cash（已归档）（启用）（Account ID ${destinationAccountId}）（不可用）`;
    await waitFor(() =>
      expect(
        within(destinationChoice).getByRole("option", {
          name: unavailableName,
        }),
      ).toBeDisabled(),
    );
    expect(destinationChoice).toHaveValue(destinationAccountId);
    expect(sourceChoice).toHaveValue(accountId);
    expect(amount).toHaveValue("18.00");
    expect(date).toHaveValue("2027-04-16");
    expect(note).toHaveValue("Identity draft");
    await user.click(
      within(dialog).getByRole("button", { name: "记录 Internal Transfer" }),
    );
    expect(postRequests).toBe(0);
    expect(destinationChoice).toHaveFocus();
    await user.selectOptions(destinationChoice, extraAccountId);
    await waitFor(() =>
      expect(
        within(destinationChoice).getByRole("option", {
          name: "Reserve · USD",
        }),
      ).toHaveValue(extraAccountId),
    );
    await user.click(
      within(dialog).getByRole("button", { name: "记录 Internal Transfer" }),
    );
    await waitFor(() =>
      expect(submittedBody).toEqual({
        amount: { amount: "18.00", currency: "USD" },
        destinationAccountId: extraAccountId,
        kind: "internalTransfer",
        note: "Identity draft",
        sourceAccountId: accountId,
        transactionDate: "2027-04-16",
      }),
    );
    expect(postRequests).toBe(1);
  });

  it("auto-recovers on window focus after a failed conflict refresh and allows explicit correction and submission", async () => {
    const user = userEvent.setup();
    const alternateDestinationId = "22222222-2222-4222-8222-222222222229";
    let mode: "initial" | "failRefresh" | "archivedDestination" = "initial";
    let accountReads = 0;
    let postRequests = 0;
    let submittedBody: unknown;
    const source = { ...accounts[0], name: "Cash" };
    const destination = {
      ...accounts[0],
      id: destinationAccountId,
      name: "Savings",
    };
    const alternate = {
      ...accounts[0],
      id: alternateDestinationId,
      name: "Reserve",
    };
    const archivedDestination = {
      ...destination,
      status: "archived" as const,
    };
    const transfer = {
      destinationAccount: {
        id: alternateDestinationId,
        name: alternate.name,
        status: "active",
      },
      destinationAmount: { amount: "27.50", currency: "USD" },
      id: "99999999-9999-4999-8999-999999999990",
      kind: "internalTransfer",
      ledgerId: ledger.id,
      note: "Auto recovery draft",
      sourceAccount: { id: accountId, name: source.name, status: "active" },
      sourceAmount: { amount: "27.50", currency: "USD" },
      transactionDate: "2027-04-20",
    } satisfies TransactionHistoryPageResponse["items"][number];
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      http.get("*/api/finance/ledgers/:ledgerId/accounts", () => {
        accountReads += 1;
        if (mode === "failRefresh")
          return HttpResponse.json({ detail: "Unavailable" }, { status: 503 });
        return HttpResponse.json(
          mode === "archivedDestination"
            ? [source, archivedDestination, alternate]
            : [source, destination, alternate],
        );
      }),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
      transactionCreateHandler(async ({ request }) => {
        postRequests += 1;
        if (postRequests === 1) {
          mode = "failRefresh";
          return HttpResponse.json(
            {
              type: "about:blank",
              title: "Conflict",
              status: 409,
              code: "finance_account_archived",
              detail: "Account is archived.",
            },
            { status: 409 },
          );
        }
        submittedBody = await request.json();
        return HttpResponse.json(transfer, { status: 201 });
      }),
    );
    const {
      dialog,
      destination: destinationChoice,
      amount,
      date,
      note,
      submit,
    } = await openTransactionsTransfer(user);
    await user.selectOptions(destinationChoice, destinationAccountId);
    await user.type(amount, "27.50");
    await user.clear(date);
    await user.type(date, "2027-04-20");
    await user.type(note, "Auto recovery draft");
    await user.click(submit);
    await within(dialog).findByRole("button", { name: "重试加载Account" });
    await waitFor(() => expect(accountReads).toBeGreaterThan(1));

    mode = "archivedDestination";
    const readsBeforeAutoRefresh = accountReads;
    act(() => window.dispatchEvent(new Event("visibilitychange")));
    await waitFor(() =>
      expect(accountReads).toBeGreaterThan(readsBeforeAutoRefresh),
    );
    const message =
      "所选转入 Account Savings（已归档） 已不可用。请选择其他兼容的启用转入 Account；其他输入已保留。";
    await waitFor(() =>
      expect(destinationChoice).toHaveAccessibleErrorMessage(message),
    );
    await waitFor(() => expect(destinationChoice).toHaveFocus());
    expect(destinationChoice).toHaveValue(destinationAccountId);
    expect(
      within(destinationChoice).getByRole("option", {
        name: `Savings（已归档）（Account ID ${destinationAccountId}）（不可用）`,
      }),
    ).toBeDisabled();
    expect(amount).toHaveValue("27.50");
    expect(date).toHaveValue("2027-04-20");
    expect(note).toHaveValue("Auto recovery draft");
    expect(submit).toBeEnabled();
    await user.click(submit);
    expect(postRequests).toBe(1);
    expect(destinationChoice).toHaveFocus();
    await user.selectOptions(destinationChoice, alternateDestinationId);
    await waitFor(() =>
      expect(destinationChoice).not.toHaveAttribute("aria-invalid", "true"),
    );
    await user.click(submit);
    await waitFor(() =>
      expect(submittedBody).toEqual({
        amount: { amount: "27.50", currency: "USD" },
        destinationAccountId: alternateDestinationId,
        kind: "internalTransfer",
        note: "Auto recovery draft",
        sourceAccountId: accountId,
        transactionDate: "2027-04-20",
      }),
    );
    expect(postRequests).toBe(2);
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "记录 Internal Transfer" }),
      ).not.toBeInTheDocument(),
    );
  });

  it("auto-recovers both changed currencies without allowing resubmission before explicit reselection", async () => {
    const user = userEvent.setup();
    let changed = false;
    let accountMode: "initial" | "failRefresh" | "changed" = "initial";
    let postRequests = 0;
    let submittedBody: unknown;
    const source = { ...accounts[0], name: "Cash" };
    const destination = {
      ...accounts[0],
      id: destinationAccountId,
      name: "Savings",
    };
    const changedAccounts = [
      {
        ...source,
        currency: "CNY",
        currentBalance: { amount: "20.00", currency: "CNY" },
        openingBalance: { amount: "0.00", currency: "CNY" },
      },
      {
        ...destination,
        currency: "CNY",
        currentBalance: { amount: "30.00", currency: "CNY" },
        openingBalance: { amount: "0.00", currency: "CNY" },
      },
    ] as const;
    const transfer = {
      destinationAccount: {
        id: destinationAccountId,
        name: destination.name,
        status: "active",
      },
      destinationAmount: { amount: "27.50", currency: "CNY" },
      id: "99999999-9999-4999-8999-999999999989",
      kind: "internalTransfer",
      ledgerId: ledger.id,
      note: "Auto recovered currency draft",
      sourceAccount: { id: accountId, name: source.name, status: "active" },
      sourceAmount: { amount: "27.50", currency: "CNY" },
      transactionDate: "2027-04-21",
    } satisfies TransactionHistoryPageResponse["items"][number];
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      http.get("*/api/finance/ledgers/:ledgerId/accounts", () => {
        if (accountMode === "failRefresh")
          return HttpResponse.json({ detail: "Unavailable" }, { status: 503 });
        return HttpResponse.json(
          accountMode === "changed" ? changedAccounts : [source, destination],
        );
      }),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
      transactionCreateHandler(async ({ request }) => {
        postRequests += 1;
        if (postRequests === 1) {
          accountMode = "failRefresh";
          return HttpResponse.json(
            {
              type: "about:blank",
              title: "Unprocessable Entity",
              status: 422,
              code: "validation_error",
              detail:
                "Transfer Accounts and amount must use the same currency.",
            },
            { status: 422 },
          );
        }
        submittedBody = await request.json();
        return HttpResponse.json(transfer, { status: 201 });
      }),
    );
    const {
      dialog,
      source: sourceChoice,
      destination: destinationChoice,
      amount,
      date,
      note,
      submit,
    } = await openTransactionsTransfer(user);
    await user.selectOptions(destinationChoice, destinationAccountId);
    await user.type(amount, "27.50");
    await user.clear(date);
    await user.type(date, "2027-04-21");
    await user.type(note, "Auto recovered currency draft");
    expect(changed).toBe(false);
    await user.click(submit);
    await within(dialog).findByRole("button", { name: "重试加载Account" });

    changed = true;
    accountMode = "changed";
    act(() => window.dispatchEvent(new Event("visibilitychange")));
    const sourceMessage =
      "所选转出 Account Cash 的币种已改变。请重新选择有效的转出 Account；其他输入已保留。";
    const destinationMessage =
      "所选转入 Account Savings 的币种已改变。请重新选择兼容的转入 Account；其他输入已保留。";
    await waitFor(() =>
      expect(sourceChoice).toHaveAccessibleErrorMessage(sourceMessage),
    );
    await waitFor(() =>
      expect(destinationChoice).toHaveAccessibleErrorMessage(
        destinationMessage,
      ),
    );
    await waitFor(() => expect(sourceChoice).toHaveFocus());
    expect(sourceChoice).toHaveAttribute("aria-invalid", "true");
    expect(destinationChoice).toHaveAttribute("aria-invalid", "true");
    expect(sourceChoice).toHaveValue(accountId);
    expect(destinationChoice).toHaveValue(destinationAccountId);
    expect(amount).toHaveAccessibleDescription(
      "金额币种：CNY，由转出 Account 决定。",
    );
    expect(submit).toBeEnabled();
    await user.click(submit);
    expect(postRequests).toBe(1);
    expect(sourceChoice).toHaveFocus();
    await user.selectOptions(sourceChoice, "");
    await user.selectOptions(sourceChoice, accountId);
    await user.selectOptions(destinationChoice, "");
    await user.selectOptions(destinationChoice, destinationAccountId);
    await waitFor(() =>
      expect(sourceChoice).not.toHaveAttribute("aria-invalid", "true"),
    );
    await user.click(submit);
    await waitFor(() =>
      expect(submittedBody).toEqual({
        amount: { amount: "27.50", currency: "CNY" },
        destinationAccountId,
        kind: "internalTransfer",
        note: "Auto recovered currency draft",
        sourceAccountId: accountId,
        transactionDate: "2027-04-21",
      }),
    );
    expect(postRequests).toBe(2);
    expect(changed).toBe(true);
  });

  it("auto-recovers a disappeared destination while preserving its identity and requiring explicit replacement", async () => {
    const user = userEvent.setup();
    const alternateDestinationId = "22222222-2222-4222-8222-222222222230";
    let accountMode: "initial" | "failRefresh" | "missing" = "initial";
    let postRequests = 0;
    let submittedBody: unknown;
    const source = { ...accounts[0], name: "Cash" };
    const destination = {
      ...accounts[0],
      id: destinationAccountId,
      name: "Savings",
    };
    const alternate = {
      ...accounts[0],
      id: alternateDestinationId,
      name: "Reserve",
    };
    const transfer = {
      destinationAccount: {
        id: alternateDestinationId,
        name: alternate.name,
        status: "active",
      },
      destinationAmount: { amount: "19.25", currency: "USD" },
      id: "99999999-9999-4999-8999-999999999988",
      kind: "internalTransfer",
      ledgerId: ledger.id,
      note: "Auto recovered missing destination",
      sourceAccount: { id: accountId, name: source.name, status: "active" },
      sourceAmount: { amount: "19.25", currency: "USD" },
      transactionDate: "2027-04-22",
    } satisfies TransactionHistoryPageResponse["items"][number];
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      http.get("*/api/finance/ledgers/:ledgerId/accounts", () => {
        if (accountMode === "failRefresh")
          return HttpResponse.json({ detail: "Unavailable" }, { status: 503 });
        return HttpResponse.json(
          accountMode === "missing"
            ? [source, alternate]
            : [source, destination, alternate],
        );
      }),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
      transactionCreateHandler(async ({ request }) => {
        postRequests += 1;
        if (postRequests === 1) {
          accountMode = "failRefresh";
          return HttpResponse.json(
            {
              type: "about:blank",
              title: "Not Found",
              status: 404,
              code: "finance_account_not_found",
              detail: "Account was not found.",
            },
            { status: 404 },
          );
        }
        submittedBody = await request.json();
        return HttpResponse.json(transfer, { status: 201 });
      }),
    );
    const {
      dialog,
      destination: destinationChoice,
      amount,
      date,
      note,
      submit,
    } = await openTransactionsTransfer(user);
    await user.selectOptions(destinationChoice, destinationAccountId);
    await user.type(amount, "19.25");
    await user.clear(date);
    await user.type(date, "2027-04-22");
    await user.type(note, "Auto recovered missing destination");
    await user.click(submit);
    await within(dialog).findByRole("button", { name: "重试加载Account" });

    accountMode = "missing";
    act(() => window.dispatchEvent(new Event("visibilitychange")));
    const message =
      "所选转入 Account Savings 已不可用。请选择其他兼容的启用转入 Account；其他输入已保留。";
    await waitFor(() =>
      expect(destinationChoice).toHaveAccessibleErrorMessage(message),
    );
    await waitFor(() => expect(destinationChoice).toHaveFocus());
    expect(destinationChoice).toHaveValue(destinationAccountId);
    expect(
      within(destinationChoice).getByRole("option", {
        name: `Savings（Account ID ${destinationAccountId}）（不可用）`,
      }),
    ).toBeDisabled();
    expect(amount).toHaveValue("19.25");
    expect(date).toHaveValue("2027-04-22");
    expect(note).toHaveValue("Auto recovered missing destination");
    await user.click(submit);
    expect(postRequests).toBe(1);
    await user.selectOptions(destinationChoice, alternateDestinationId);
    await waitFor(() =>
      expect(destinationChoice).not.toHaveAttribute("aria-invalid", "true"),
    );
    await user.click(submit);
    await waitFor(() =>
      expect(submittedBody).toEqual({
        amount: { amount: "19.25", currency: "USD" },
        destinationAccountId: alternateDestinationId,
        kind: "internalTransfer",
        note: "Auto recovered missing destination",
        sourceAccountId: accountId,
        transactionDate: "2027-04-22",
      }),
    );
    expect(postRequests).toBe(2);
  });

  it("keeps the draft, submit block and retry entry when automatic recovery fails again", async () => {
    const user = userEvent.setup();
    let accountReads = 0;
    let accountMode: "initial" | "failRefresh" | "failAgain" = "initial";
    let postRequests = 0;
    const source = { ...accounts[0], name: "Cash" };
    const destination = {
      ...accounts[0],
      id: destinationAccountId,
      name: "Savings",
    };
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      http.get("*/api/finance/ledgers/:ledgerId/accounts", () => {
        accountReads += 1;
        if (accountMode !== "initial")
          return HttpResponse.json({ detail: "Unavailable" }, { status: 503 });
        return HttpResponse.json([source, destination]);
      }),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
      transactionCreateHandler(async () => {
        postRequests += 1;
        accountMode = "failRefresh";
        return HttpResponse.json(
          {
            type: "about:blank",
            title: "Unprocessable Entity",
            status: 422,
            code: "validation_error",
            detail: "Transfer Accounts and amount must use the same currency.",
          },
          { status: 422 },
        );
      }),
    );
    const {
      dialog,
      destination: destinationChoice,
      amount,
      date,
      note,
      submit,
    } = await openTransactionsTransfer(user);
    await user.selectOptions(destinationChoice, destinationAccountId);
    await user.type(amount, "22.00");
    await user.clear(date);
    await user.type(date, "2027-04-23");
    await user.type(note, "Keep through auto retry failure");
    await user.click(submit);
    const retry = await within(dialog).findByRole("button", {
      name: "重试加载Account",
    });
    await waitFor(() => expect(accountReads).toBeGreaterThan(1));
    await waitFor(() =>
      expect(retry).toHaveAttribute("aria-disabled", "false"),
    );
    await user.click(note);
    expect(note).toHaveFocus();
    const readsBeforeAutoFailure = accountReads;
    accountMode = "failAgain";
    act(() => window.dispatchEvent(new Event("visibilitychange")));
    await waitFor(() =>
      expect(accountReads).toBeGreaterThan(readsBeforeAutoFailure),
    );
    await waitFor(() =>
      expect(
        within(dialog).getByRole("button", { name: "重试加载Account" }),
      ).toHaveAttribute("aria-disabled", "false"),
    );
    expect(note).toHaveFocus();
    expect(note).toHaveValue("Keep through auto retry failure");
    expect(amount).toHaveValue("22.00");
    expect(date).toHaveValue("2027-04-23");
    expect(destinationChoice).toHaveValue(destinationAccountId);
    expect(submit).toBeDisabled();
    const retryButton = within(dialog).getByRole("button", {
      name: "重试加载Account",
    });
    expect(retryButton).toBeVisible();
    expect(postRequests).toBe(1);
    accountMode = "initial";
    retryButton.focus();
    await user.keyboard("{Enter}");
    await waitFor(() =>
      expect(
        within(dialog).getByText(
          (_, element) => element?.textContent === "Account数据已恢复。",
        ),
      ).toBeVisible(),
    );
    expect(retryButton).toHaveFocus();
    expect(submit).toBeEnabled();
    expect(note).toHaveValue("Keep through auto retry failure");
  });

  it("does not duplicate or prematurely unlock recovery when manual retry overlaps background focus", async () => {
    const user = userEvent.setup();
    let phase: "initial" | "failRefresh" | "retry" = "initial";
    let retryRequests = 0;
    let postRequests = 0;
    let submittedBody: unknown;
    let releaseRetry!: () => void;
    const retryGate = new Promise<void>((resolve) => {
      releaseRetry = resolve;
    });
    const source = { ...accounts[0], name: "Cash" };
    const destination = {
      ...accounts[0],
      id: destinationAccountId,
      name: "Savings",
    };
    const changedAccounts = [
      {
        ...source,
        currency: "CNY",
        currentBalance: { amount: "20.00", currency: "CNY" },
        openingBalance: { amount: "0.00", currency: "CNY" },
      },
      {
        ...destination,
        currency: "CNY",
        currentBalance: { amount: "30.00", currency: "CNY" },
        openingBalance: { amount: "0.00", currency: "CNY" },
      },
    ] as const;
    const transfer = {
      destinationAccount: {
        id: destinationAccountId,
        name: destination.name,
        status: "active",
      },
      destinationAmount: { amount: "23.25", currency: "CNY" },
      id: "99999999-9999-4999-8999-999999999986",
      kind: "internalTransfer",
      ledgerId: ledger.id,
      note: "Interleaved recovery draft",
      sourceAccount: { id: accountId, name: source.name, status: "active" },
      sourceAmount: { amount: "23.25", currency: "CNY" },
      transactionDate: "2027-04-24",
    } satisfies TransactionHistoryPageResponse["items"][number];
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      http.get("*/api/finance/ledgers/:ledgerId/accounts", async () => {
        if (phase === "failRefresh")
          return HttpResponse.json({ detail: "Unavailable" }, { status: 503 });
        if (phase === "retry") {
          retryRequests += 1;
          await retryGate;
          return HttpResponse.json(changedAccounts);
        }
        return HttpResponse.json([source, destination]);
      }),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
      transactionCreateHandler(async ({ request }) => {
        postRequests += 1;
        if (postRequests === 1) {
          phase = "failRefresh";
          return HttpResponse.json(
            {
              type: "about:blank",
              title: "Unprocessable Entity",
              status: 422,
              code: "validation_error",
              detail:
                "Transfer Accounts and amount must use the same currency.",
            },
            { status: 422 },
          );
        }
        submittedBody = await request.json();
        return HttpResponse.json(transfer, { status: 201 });
      }),
    );
    const {
      dialog,
      source: sourceChoice,
      destination: destinationChoice,
      amount,
      date,
      note,
      submit,
    } = await openTransactionsTransfer(user);
    await user.selectOptions(destinationChoice, destinationAccountId);
    await user.type(amount, "23.25");
    await user.clear(date);
    await user.type(date, "2027-04-24");
    await user.type(note, "Interleaved recovery draft");
    await user.click(submit);
    const retry = await within(dialog).findByRole("button", {
      name: "重试加载Account",
    });
    await waitFor(() =>
      expect(retry).toHaveAttribute("aria-disabled", "false"),
    );
    phase = "retry";
    await user.click(retry);
    await waitFor(() => expect(retryRequests).toBe(1));
    expect(submit).toBeDisabled();
    await act(async () => {
      window.dispatchEvent(new Event("visibilitychange"));
      await Promise.resolve();
    });
    expect(retryRequests).toBe(1);
    expect(submit).toBeDisabled();
    expect(sourceChoice).toHaveValue(accountId);
    expect(destinationChoice).toHaveValue(destinationAccountId);
    expect(amount).toHaveValue("23.25");
    expect(date).toHaveValue("2027-04-24");
    expect(note).toHaveValue("Interleaved recovery draft");
    // Stop counting manual retry attempts before the pending retry resolves;
    // the successful creation legitimately refreshes Accounts afterwards.
    phase = "initial";
    releaseRetry();
    const sourceMessage =
      "所选转出 Account Cash 的币种已改变。请重新选择有效的转出 Account；其他输入已保留。";
    const destinationMessage =
      "所选转入 Account Savings 的币种已改变。请重新选择兼容的转入 Account；其他输入已保留。";
    await waitFor(() =>
      expect(sourceChoice).toHaveAccessibleErrorMessage(sourceMessage),
    );
    await waitFor(() =>
      expect(destinationChoice).toHaveAccessibleErrorMessage(
        destinationMessage,
      ),
    );
    await waitFor(() => expect(sourceChoice).toHaveFocus());
    expect(postRequests).toBe(1);
    expect(submit).toBeEnabled();
    await user.click(submit);
    expect(postRequests).toBe(1);
    expect(sourceChoice).toHaveFocus();
    await user.selectOptions(sourceChoice, "");
    await user.selectOptions(sourceChoice, accountId);
    await user.selectOptions(destinationChoice, "");
    await user.selectOptions(destinationChoice, destinationAccountId);
    await waitFor(() =>
      expect(sourceChoice).not.toHaveAttribute("aria-invalid", "true"),
    );
    await user.click(submit);
    await waitFor(() =>
      expect(submittedBody).toEqual({
        amount: { amount: "23.25", currency: "CNY" },
        destinationAccountId,
        kind: "internalTransfer",
        note: "Interleaved recovery draft",
        sourceAccountId: accountId,
        transactionDate: "2027-04-24",
      }),
    );
    expect(postRequests).toBe(2);
    expect(retryRequests).toBe(1);
  });

  it("explains when no compatible transfer pair is available", async () => {
    const user = userEvent.setup();
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([...accounts]),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
    );
    renderRoute(`/finance/transactions?ledger=${ledger.id}`);

    const trigger = await screen.findByRole(
      "button",
      { name: "记录 Transaction" },
      { timeout: 5_000 },
    );
    await waitFor(() => expect(trigger).toBeEnabled());
    expect(
      screen.getByText(
        (_, element) =>
          element?.textContent ===
          "Internal Transfer 需要两个不同的启用 Account，且币种相同。",
      ),
    ).toBeVisible();
    expect(
      screen.getByRole("button", { name: "管理 Accounts" }),
    ).toHaveAttribute("href", `/finance/accounts?ledger=${ledger.id}`);
    await user.click(trigger);
    expect(
      await screen.findByRole("menuitem", { name: "Internal Transfer" }),
    ).toHaveAttribute("data-disabled");
  });

  it("keeps a transfer pending across route remount without allowing another submit", async () => {
    const user = userEvent.setup();
    let releaseRequest!: () => void;
    const requestGate = new Promise<void>((resolve) => {
      releaseRequest = resolve;
    });
    let requests = 0;
    let created = false;
    const transferAccounts = [
      accounts[0],
      {
        ...accounts[0],
        id: destinationAccountId,
        name: "Savings",
      },
    ] as const;
    const createdTransfer = {
      destinationAccount: {
        id: destinationAccountId,
        name: "Savings",
        status: "active",
      },
      destinationAmount: { amount: "31.00", currency: "USD" },
      id: "99999999-9999-4999-8999-999999999992",
      kind: "internalTransfer",
      ledgerId: ledger.id,
      note: null,
      sourceAccount: { id: accountId, name: "Cash", status: "active" },
      sourceAmount: { amount: "31.00", currency: "USD" },
      transactionDate: "2027-04-09",
    } satisfies TransactionHistoryPageResponse["items"][number];
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([...transferAccounts]),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(() => ({
        items: created ? [createdTransfer, ...history.items] : history.items,
        nextCursor: null,
      })),
      transactionCreateHandler(async () => {
        requests += 1;
        await requestGate;
        created = true;
        return HttpResponse.json(createdTransfer, { status: 201 });
      }),
    );
    const { router } = renderRoute(`/finance/transactions?ledger=${ledger.id}`);

    const trigger = await screen.findByRole(
      "button",
      { name: "记录 Transaction" },
      { timeout: 5_000 },
    );
    await waitFor(() => expect(trigger).toBeEnabled());
    await user.click(trigger);
    await user.click(
      await screen.findByRole("menuitem", { name: "Internal Transfer" }),
    );
    const dialog = screen.getByRole("dialog", {
      name: "记录 Internal Transfer",
    });
    await user.selectOptions(
      within(dialog).getByRole("combobox", { name: "转入 Account" }),
      destinationAccountId,
    );
    await user.type(
      within(dialog).getByRole("textbox", { name: "金额" }),
      "31.00",
    );
    const date = within(dialog).getByLabelText("Transaction 日期");
    await user.clear(date);
    await user.type(date, "2027-04-09");
    await user.click(
      within(dialog).getByRole("button", { name: "记录 Internal Transfer" }),
    );

    expect(
      await within(dialog).findByRole("button", {
        name: "正在记录 Internal Transfer…",
      }),
    ).toBeDisabled();
    expect(within(dialog).getByRole("button", { name: "取消" })).toBeDisabled();
    await user.keyboard("{Escape}");
    expect(dialog).toBeVisible();
    await waitFor(() => expect(requests).toBe(1));

    await act(async () => {
      await router.navigate(`/finance/accounts?ledger=${ledger.id}`);
    });
    await screen.findByRole("heading", { level: 1, name: "Accounts" });
    await act(async () => {
      await router.navigate(`/finance/transactions?ledger=${ledger.id}`);
    });
    await screen.findByRole("heading", { level: 1, name: "Transactions" });
    const remountedTrigger = await screen.findByRole("button", {
      name: "记录 Transaction",
    });
    expect(remountedTrigger).toBeDisabled();
    await waitFor(() => expect(requests).toBe(1));

    releaseRequest();
    await waitFor(() => expect(remountedTrigger).toBeEnabled());
    await waitFor(() => expect(requests).toBe(1));
    expect(
      await findHistoryRow("internalTransfer", "2027-04-09"),
    ).toBeVisible();
  });

  it("preserves the draft and requires explicit correction after a Category is archived", async () => {
    const user = userEvent.setup();
    let categoryArchived = false;
    let requests = 0;
    const recoveredExpense = {
      account: { id: accountId, name: "Cash", status: "active" },
      categoryAllocations: [
        {
          amount: { amount: "42.00", currency: "USD" },
          category: null,
        },
      ],
      economicAmount: { amount: "42.00", currency: "USD" },
      id: "99999999-9999-4999-8999-999999999997",
      kind: "expense",
      ledgerId: ledger.id,
      note: "Preserve this draft",
      transactionDate: "2027-03-04",
    } satisfies TransactionHistoryPageResponse["items"][number];
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([...accounts]),
      getListFinanceCategoriesMockHandler(() =>
        categoryArchived
          ? [
              { id: activeCategoryId, name: "Groceries", status: "archived" },
              {
                id: duplicateCategoryId,
                name: "Groceries",
                status: "active",
              },
              categories[1],
            ]
          : [
              categories[0],
              {
                id: duplicateCategoryId,
                name: "Groceries",
                status: "active",
              },
              categories[1],
            ],
      ),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
      transactionCreateHandler(async () => {
        requests += 1;
        if (requests === 1) {
          categoryArchived = true;
          return HttpResponse.json(
            {
              code: "finance_category_archived",
              detail: "Category is archived.",
              status: 409,
              title: "Conflict",
              type: "about:blank",
            },
            { status: 409 },
          );
        }
        return HttpResponse.json(recoveredExpense, { status: 201 });
      }),
    );
    renderRoute(`/finance/transactions?ledger=${ledger.id}`);

    const trigger = await screen.findByRole("button", {
      name: "记录 Transaction",
    });
    await waitFor(() => expect(trigger).toBeEnabled());
    await user.click(trigger);
    await user.click(await screen.findByRole("menuitem", { name: "支出" }));
    const dialog = screen.getByRole("dialog", { name: "记录支出" });
    await user.type(
      within(dialog).getByRole("textbox", { name: "金额" }),
      "42.00",
    );
    const category = within(dialog).getByRole("combobox", {
      name: "Category",
    });
    await user.selectOptions(category, activeCategoryId);
    const date = within(dialog).getByLabelText("Transaction 日期");
    await user.clear(date);
    await user.type(date, "2027-03-04");
    await user.type(
      within(dialog).getByRole("textbox", { name: "备注" }),
      "Preserve this draft",
    );
    await user.click(within(dialog).getByRole("button", { name: "记录支出" }));

    const message = `所选 Category Groceries（Category ID ${activeCategoryId}） 已归档。请选择其他启用的 Category 或未分类；其他输入已保留。`;
    expect(
      (await within(dialog).findAllByRole("alert")).some(
        (alert) => alert.textContent === message,
      ),
    ).toBe(true);
    await waitFor(() => expect(category).toHaveFocus());
    expect(category).toHaveAccessibleErrorMessage(message);
    expect(category).toHaveValue(activeCategoryId);
    expect(
      within(category).getByRole("option", {
        name: `Groceries（已归档）（Category ID ${activeCategoryId}）（不可用）`,
      }),
    ).toBeDisabled();
    expect(within(dialog).getByRole("textbox", { name: "金额" })).toHaveValue(
      "42.00",
    );
    expect(date).toHaveValue("2027-03-04");
    expect(within(dialog).getByRole("textbox", { name: "备注" })).toHaveValue(
      "Preserve this draft",
    );

    await user.selectOptions(category, "");
    await user.click(within(dialog).getByRole("button", { name: "记录支出" }));
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "记录支出" }),
      ).not.toBeInTheDocument(),
    );
    expect(requests).toBe(2);
  });

  it("keeps duplicate Account identity in stale-reference recovery", async () => {
    const user = userEvent.setup();
    let accountArchived = false;
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler(() => [
        {
          ...accounts[0],
          status: accountArchived ? "archived" : "active",
        },
        {
          ...accounts[0],
          id: duplicateAccountId,
        },
      ]),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
      transactionCreateHandler(() => {
        accountArchived = true;
        return HttpResponse.json(
          {
            code: "finance_account_archived",
            detail: "Account is archived.",
            status: 409,
            title: "Conflict",
            type: "about:blank",
          },
          { status: 409 },
        );
      }),
    );
    renderRoute(`/finance/transactions?ledger=${ledger.id}`);

    const trigger = await screen.findByRole("button", {
      name: "记录 Transaction",
    });
    await waitFor(() => expect(trigger).toBeEnabled());
    await user.click(trigger);
    await user.click(await screen.findByRole("menuitem", { name: "收入" }));
    const dialog = screen.getByRole("dialog", { name: "记录收入" });
    const account = within(dialog).getByRole("combobox", { name: "Account" });
    await user.type(
      within(dialog).getByRole("textbox", { name: "金额" }),
      "19.00",
    );
    await user.click(within(dialog).getByRole("button", { name: "记录收入" }));

    const message = `所选 Account Cash（Account ID ${accountId}） 已归档。请选择其他启用的 Account；其他输入已保留。`;
    expect(
      (await within(dialog).findAllByRole("alert")).some(
        (alert) => alert.textContent === message,
      ),
    ).toBe(true);
    await waitFor(() => expect(account).toHaveFocus());
    expect(account).toHaveAccessibleErrorMessage(message);
    expect(account).toHaveValue(accountId);
    expect(
      within(account).getByRole("option", {
        name: `Cash（已归档）（Account ID ${accountId}）（不可用）`,
      }),
    ).toBeDisabled();
    expect(within(dialog).getByRole("textbox", { name: "金额" })).toHaveValue(
      "19.00",
    );
  });

  it("keeps the selected duplicate Account identity when a background refresh removes it", async () => {
    const user = userEvent.setup();
    let referencesPresent = true;
    let accountRequests = 0;
    let releaseResponse!: () => void;
    const responseGate = new Promise<void>((resolve) => {
      releaseResponse = resolve;
    });
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler(() => {
        accountRequests += 1;
        return referencesPresent
          ? [
              accounts[0],
              {
                ...accounts[0],
                id: duplicateAccountId,
              },
            ]
          : [accounts[0]];
      }),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
      transactionCreateHandler(async () => {
        await responseGate;
        return HttpResponse.json(
          {
            code: "finance_account_not_found",
            detail: "Account was not found.",
            status: 404,
            title: "Not found",
            type: "about:blank",
          },
          { status: 404 },
        );
      }),
    );
    renderRoute(`/finance/transactions?ledger=${ledger.id}`);

    const trigger = await screen.findByRole(
      "button",
      { name: "记录 Transaction" },
      { timeout: 5_000 },
    );
    await waitFor(() => expect(trigger).toBeEnabled());
    await user.click(trigger);
    await user.click(await screen.findByRole("menuitem", { name: "收入" }));
    const dialog = screen.getByRole("dialog", { name: "记录收入" });
    const account = within(dialog).getByRole("combobox", { name: "Account" });
    await user.selectOptions(account, duplicateAccountId);
    await user.type(
      within(dialog).getByRole("textbox", { name: "金额" }),
      "21.00",
    );
    await user.click(within(dialog).getByRole("button", { name: "记录收入" }));

    referencesPresent = false;
    act(() => window.dispatchEvent(new Event("visibilitychange")));
    await waitFor(() => expect(accountRequests).toBeGreaterThan(1));
    expect(account).toHaveValue(duplicateAccountId);
    expect(
      within(account).getByRole("option", {
        name: `Cash（Account ID ${duplicateAccountId}）（不可用）`,
      }),
    ).toBeDisabled();

    releaseResponse();
    const message = `所选 Account Cash（Account ID ${duplicateAccountId}） 已不可用。请选择其他启用的 Account；其他输入已保留。`;
    expect(
      (await within(dialog).findAllByRole("alert")).some(
        (alert) => alert.textContent === message,
      ),
    ).toBe(true);
    await waitFor(() => expect(account).toHaveFocus());
    expect(account).toHaveAccessibleErrorMessage(message);
  });

  it("keeps the selected duplicate Category identity when a background refresh removes it", async () => {
    const user = userEvent.setup();
    let referencesPresent = true;
    let categoryRequests = 0;
    let releaseResponse!: () => void;
    const responseGate = new Promise<void>((resolve) => {
      releaseResponse = resolve;
    });
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([...accounts]),
      getListFinanceCategoriesMockHandler(() => {
        categoryRequests += 1;
        return referencesPresent
          ? [
              categories[0],
              {
                ...categories[0],
                id: duplicateCategoryId,
              },
            ]
          : [categories[0]];
      }),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
      transactionCreateHandler(async () => {
        await responseGate;
        return HttpResponse.json(
          {
            code: "finance_category_not_found",
            detail: "Category was not found.",
            status: 404,
            title: "Not found",
            type: "about:blank",
          },
          { status: 404 },
        );
      }),
    );
    renderRoute(`/finance/transactions?ledger=${ledger.id}`);

    const trigger = await screen.findByRole(
      "button",
      { name: "记录 Transaction" },
      { timeout: 5_000 },
    );
    await waitFor(() => expect(trigger).toBeEnabled());
    await user.click(trigger);
    await user.click(await screen.findByRole("menuitem", { name: "支出" }));
    const dialog = screen.getByRole("dialog", { name: "记录支出" });
    const category = within(dialog).getByRole("combobox", {
      name: "Category",
    });
    await user.selectOptions(category, duplicateCategoryId);
    await user.type(
      within(dialog).getByRole("textbox", { name: "金额" }),
      "22.00",
    );
    await user.click(within(dialog).getByRole("button", { name: "记录支出" }));

    referencesPresent = false;
    act(() => window.dispatchEvent(new Event("visibilitychange")));
    await waitFor(() => expect(categoryRequests).toBeGreaterThan(1));
    expect(category).toHaveValue(duplicateCategoryId);
    expect(
      within(category).getByRole("option", {
        name: `Groceries（Category ID ${duplicateCategoryId}）（不可用）`,
      }),
    ).toBeDisabled();

    releaseResponse();
    const message = `所选 Category Groceries（Category ID ${duplicateCategoryId}） 已不可用。请选择其他启用的 Category 或未分类；其他输入已保留。`;
    expect(
      (await within(dialog).findAllByRole("alert")).some(
        (alert) => alert.textContent === message,
      ),
    ).toBe(true);
    await waitFor(() => expect(category).toHaveFocus());
    expect(category).toHaveAccessibleErrorMessage(message);
  });

  it("excludes duplicate submission and cancellation while recording is pending", async () => {
    const user = userEvent.setup();
    let releaseRequest!: () => void;
    const requestGate = new Promise<void>((resolve) => {
      releaseRequest = resolve;
    });
    let requests = 0;
    const createdExpense = {
      account: { id: accountId, name: "Cash", status: "active" },
      categoryAllocations: [
        {
          amount: { amount: "8.00", currency: "USD" },
          category: null,
        },
      ],
      economicAmount: { amount: "8.00", currency: "USD" },
      id: "99999999-9999-4999-8999-999999999996",
      kind: "expense",
      ledgerId: ledger.id,
      note: null,
      transactionDate: "2027-03-05",
    } satisfies TransactionHistoryPageResponse["items"][number];
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([...accounts]),
      getListFinanceCategoriesMockHandler([...categories]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
      transactionCreateHandler(async () => {
        requests += 1;
        await requestGate;
        return HttpResponse.json(createdExpense, { status: 201 });
      }),
    );
    renderRoute(`/finance/transactions?ledger=${ledger.id}`);

    const trigger = await screen.findByRole("button", {
      name: "记录 Transaction",
    });
    await waitFor(() => expect(trigger).toBeEnabled());
    await user.click(trigger);
    await user.click(await screen.findByRole("menuitem", { name: "支出" }));
    const dialog = screen.getByRole("dialog", { name: "记录支出" });
    await user.type(
      within(dialog).getByRole("textbox", { name: "金额" }),
      "8.00",
    );
    const date = within(dialog).getByLabelText("Transaction 日期");
    await user.clear(date);
    await user.type(date, "2027-03-05");
    await user.click(within(dialog).getByRole("button", { name: "记录支出" }));

    const pendingButton = await within(dialog).findByRole("button", {
      name: "正在记录支出…",
    });
    expect(pendingButton).toBeDisabled();
    expect(within(dialog).getByRole("button", { name: "取消" })).toBeDisabled();
    expect(
      within(dialog).getByRole("textbox", { name: "金额" }),
    ).toBeDisabled();
    expect(
      within(dialog).queryByRole("button", { name: "关闭" }),
    ).not.toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(screen.getByRole("dialog", { name: "记录支出" })).toBeVisible();
    await waitFor(() => expect(requests).toBe(1));

    releaseRequest();
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "记录支出" }),
      ).not.toBeInTheDocument(),
    );
    await waitFor(() => expect(requests).toBe(1));
  });

  it("restores successful empty-state focus only after recording is usable again", async () => {
    const user = userEvent.setup();
    let created = false;
    let accountRequests = 0;
    let releaseRefresh!: () => void;
    const refreshGate = new Promise<void>((resolve) => {
      releaseRefresh = resolve;
    });
    const createdExpense = {
      account: { id: accountId, name: "Cash", status: "active" },
      categoryAllocations: [
        {
          amount: { amount: "6.00", currency: "USD" },
          category: null,
        },
      ],
      economicAmount: { amount: "6.00", currency: "USD" },
      id: "99999999-9999-4999-8999-999999999995",
      kind: "expense",
      ledgerId: ledger.id,
      note: null,
      transactionDate: "2027-03-06",
    } satisfies TransactionHistoryPageResponse["items"][number];
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      http.get("*/api/finance/ledgers/:ledgerId/accounts", async () => {
        accountRequests += 1;
        if (accountRequests > 1) await refreshGate;
        return HttpResponse.json(accounts);
      }),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(() => ({
        items: created ? [createdExpense] : [],
        nextCursor: null,
      })),
      transactionCreateHandler(() => {
        created = true;
        return HttpResponse.json(createdExpense, { status: 201 });
      }),
    );
    renderRoute(`/finance/transactions?ledger=${ledger.id}`);

    await waitFor(() =>
      expect(
        screen.getAllByRole("button", { name: "记录 Transaction" }),
      ).toHaveLength(2),
    );
    const triggers = screen.getAllByRole("button", {
      name: "记录 Transaction",
    });
    expect(triggers[1]).toBeEnabled();
    const emptyStateTrigger = triggers[1]!;
    await user.click(emptyStateTrigger);
    await user.click(await screen.findByRole("menuitem", { name: "支出" }));
    const dialog = screen.getByRole("dialog", { name: "记录支出" });
    await user.type(
      within(dialog).getByRole("textbox", { name: "金额" }),
      "6.00",
    );
    const date = within(dialog).getByLabelText("Transaction 日期");
    await user.clear(date);
    await user.type(date, "2027-03-06");
    await user.click(within(dialog).getByRole("button", { name: "记录支出" }));

    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "记录支出" }),
      ).not.toBeInTheDocument(),
    );
    expect(emptyStateTrigger.isConnected).toBe(false);
    const fallback = screen.getByRole("button", { name: "记录 Transaction" });
    expect(fallback).toBeDisabled();
    expect(fallback).not.toHaveFocus();

    releaseRefresh();
    await waitFor(() => expect(fallback).toBeEnabled());
    expect(fallback).toHaveFocus();
  });

  it("falls back to the Finance heading when the connected invoker stays disabled", async () => {
    const user = userEvent.setup();
    let accountsEligible = true;
    let accountRequests = 0;
    let releaseRefresh!: () => void;
    const refreshGate = new Promise<void>((resolve) => {
      releaseRefresh = resolve;
    });
    const createdExpense = {
      account: { id: accountId, name: "Cash", status: "active" },
      categoryAllocations: [
        {
          amount: { amount: "7.00", currency: "USD" },
          category: null,
        },
      ],
      economicAmount: { amount: "7.00", currency: "USD" },
      id: "99999999-9999-4999-8999-999999999994",
      kind: "expense",
      ledgerId: ledger.id,
      note: null,
      transactionDate: "2027-03-07",
    } satisfies TransactionHistoryPageResponse["items"][number];
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      http.get("*/api/finance/ledgers/:ledgerId/accounts", async () => {
        accountRequests += 1;
        if (accountRequests > 1) await refreshGate;
        return HttpResponse.json(accountsEligible ? accounts : []);
      }),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
      transactionCreateHandler(() => {
        accountsEligible = false;
        return HttpResponse.json(createdExpense, { status: 201 });
      }),
    );
    renderRoute(`/finance/transactions?ledger=${ledger.id}`);

    const trigger = await screen.findByRole(
      "button",
      { name: "记录 Transaction" },
      { timeout: 5_000 },
    );
    await waitFor(() => expect(trigger).toBeEnabled());
    await user.click(trigger);
    await user.click(await screen.findByRole("menuitem", { name: "支出" }));
    const dialog = screen.getByRole("dialog", { name: "记录支出" });
    await user.type(
      within(dialog).getByRole("textbox", { name: "金额" }),
      "7.00",
    );
    const date = within(dialog).getByLabelText("Transaction 日期");
    await user.clear(date);
    await user.type(date, "2027-03-07");
    await user.click(within(dialog).getByRole("button", { name: "记录支出" }));

    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "记录支出" }),
      ).not.toBeInTheDocument(),
    );
    expect(trigger.isConnected).toBe(true);
    expect(trigger).toBeDisabled();
    expect(trigger).not.toHaveFocus();

    releaseRefresh();
    await screen.findByText(
      (_, element) =>
        element?.textContent ===
        "此 Ledger 尚无 Account。请先新建 Account，再记录 Transaction。",
    );
    expect(trigger).toBeDisabled();
    await waitFor(() =>
      expect(
        screen.getByRole("heading", { level: 1, name: "Transactions" }),
      ).toHaveFocus(),
    );
  });

  it("keeps every value through backend validation and a later server error", async () => {
    const user = userEvent.setup();
    let requests = 0;
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([...accounts]),
      getListFinanceCategoriesMockHandler([...categories]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
      transactionCreateHandler(() => {
        requests += 1;
        if (requests === 1) {
          return HttpResponse.json(
            {
              code: "validation_error",
              detail:
                "Transaction Date cannot be before the Account Tracking Start Date.",
              status: 422,
              title: "Validation error",
              type: "about:blank",
            },
            { status: 422 },
          );
        }
        return HttpResponse.json(
          {
            code: "database_unavailable",
            detail: "internal database host unavailable",
            status: 503,
            title: "Service unavailable",
            type: "about:blank",
          },
          { status: 503 },
        );
      }),
    );
    renderRoute(`/finance/transactions?ledger=${ledger.id}`);

    const trigger = await screen.findByRole("button", {
      name: "记录 Transaction",
    });
    await waitFor(() => expect(trigger).toBeEnabled());
    await user.click(trigger);
    await user.click(await screen.findByRole("menuitem", { name: "收入" }));
    const dialog = screen.getByRole("dialog", { name: "记录收入" });
    const amount = within(dialog).getByRole("textbox", { name: "金额" });
    const category = within(dialog).getByRole("combobox", {
      name: "Category",
    });
    const date = within(dialog).getByLabelText("Transaction 日期");
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    await user.type(amount, "25.00");
    await user.selectOptions(category, activeCategoryId);
    await user.clear(date);
    await user.type(date, "2027-04-05");
    await user.type(note, "Keep after every failure");
    await user.click(within(dialog).getByRole("button", { name: "记录收入" }));

    expect(
      (await within(dialog).findAllByRole("alert")).some(
        (alert) =>
          alert.textContent ===
          "请选择不早于 Account 跟踪起始日期的 Transaction 日期。",
      ),
    ).toBe(true);
    await waitFor(() => expect(date).toHaveFocus());
    expect(amount).toHaveValue("25.00");
    expect(category).toHaveValue(activeCategoryId);
    expect(note).toHaveValue("Keep after every failure");

    await user.clear(date);
    await user.type(date, "2027-04-06");
    await user.click(within(dialog).getByRole("button", { name: "记录收入" }));
    expect(
      await within(dialog).findByRole("alert", {
        name: "",
      }),
    ).toHaveTextContent("结果未知");
    expect(amount).toHaveValue("25.00");
    expect(category).toHaveValue(activeCategoryId);
    expect(date).toHaveValue("2027-04-06");
    expect(note).toHaveValue("Keep after every failure");
    expect(
      within(dialog).queryByText("internal database host unavailable"),
    ).not.toBeInTheDocument();
    expect(requests).toBe(2);
  });

  it("renders all four backend projections without flattening their semantics", async () => {
    const user = userEvent.setup();
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([]),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceTransactionsMockHandler(history),
    );

    renderRoute(`/finance/transactions?ledger=${ledger.id}`);

    const income = await findHistoryRow("income", "2026-08-16");
    expect(historyRows().map((row) => row.getAttribute("aria-label"))).toEqual([
      `收入，2026-08-16，Transaction ID ${history.items[0]!.id}`,
      `支出，2026-08-16，Transaction ID ${history.items[1]!.id}`,
      `Internal Transfer，2026-08-15，Transaction ID ${history.items[2]!.id}`,
      `Balance Adjustment，2026-08-14，Transaction ID ${history.items[3]!.id}`,
    ]);
    expect(income).toHaveTextContent("9,007,199,254,740,993.25 USD");
    expect(income).toHaveTextContent("计入 Cash");
    expect(income).toHaveTextContent("Salary（已归档）");
    expect(income).toHaveTextContent("Annual award");

    const expense = getHistoryRow(
      "expense",
      "2026-08-16",
      history.items[1]!.id,
    );
    expect(expense).toHaveTextContent("−35.00 CNY");
    expect(expense).toHaveTextContent("自 Old wallet（已归档）");
    expect(expense).toHaveTextContent("未分类");

    const transfer = getHistoryRow(
      "internalTransfer",
      "2026-08-15",
      history.items[2]!.id,
    );
    expect(transfer).toHaveTextContent("转出 Old wallet（已归档）");
    expect(transfer).toHaveTextContent("转入 Savings");
    expect(transfer).toHaveTextContent("1,000.00 CNY");
    expect(transfer).toHaveTextContent("转入 1,000.00 CNY");
    expect(transfer).toHaveTextContent("—");
    expect(transfer).toHaveTextContent("Move reserve");

    const adjustment = getHistoryRow(
      "balanceAdjustment",
      "2026-08-14",
      history.items[3]!.id,
    );
    expect(adjustment).toHaveTextContent("-27.00 CNY");
    expect(adjustment).toHaveTextContent("Cash");
    expect(adjustment).not.toHaveTextContent(/target balance|目标余额/i);

    for (const [index, transaction] of [
      income,
      expense,
      transfer,
      adjustment,
    ].entries()) {
      const id = history.items[index]!.id;
      expect(
        within(transaction).getByRole("link", { name: /^查看明细：/ }),
      ).toHaveAttribute(
        "href",
        `/finance/transactions/${id}?ledger=${ledger.id}`,
      );
      const more = within(transaction).getByRole("button", {
        name: new RegExp(`^更多操作：.*Transaction ID ${id}$`),
      });
      expect(more).toBeEnabled();
      await user.click(more);
      const edit = await screen.findByRole("menuitem", {
        name: new RegExp(`^编辑：.*Transaction ID ${id}$`),
      });
      expect(edit).toBeEnabled();
      expect(
        screen.getByRole("menuitem", {
          name: new RegExp(`^删除：.*Transaction ID ${id}$`),
        }),
      ).toBeEnabled();
      await user.keyboard("{Escape}");
      expect(more).toHaveFocus();
    }
  });

  it("keeps edits local until Apply and makes Category and Uncategorized exclusive", async () => {
    const user = userEvent.setup();
    const requestUrls: URL[] = [];
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([...accounts]),
      getListFinanceCategoriesMockHandler([...categories]),
      getListFinanceTransactionsMockHandler(({ request }) => {
        requestUrls.push(new URL(request.url));
        return { items: [], nextCursor: null };
      }),
    );
    const { router } = renderRoute(
      `/finance/transactions?ledger=${ledger.id}&from=2026-08-01&to=2026-08-31&kind=expense&account_id=${accountId}&uncategorized=true`,
    );

    await screen.findByRole(
      "heading",
      { name: "没有匹配的 Transaction" },
      { timeout: 5_000 },
    );
    expect(requestUrls).toHaveLength(1);
    expect(Object.fromEntries(requestUrls[0]!.searchParams)).toEqual({
      accountId,
      fromDate: "2026-08-01",
      kind: "expense",
      pageSize: "50",
      toDate: "2026-08-31",
      uncategorized: "true",
    });
    expect(screen.getByRole("group", { name: "已应用筛选" })).toHaveTextContent(
      "已应用筛选：从 2026-08-01 · 至 2026-08-31 · Account Cash · 支出 · Category 未分类",
    );

    const category = screen.getByRole("combobox", { name: "Category" });
    expect(
      within(category).getByRole("option", {
        name: "Salary（已归档）",
      }),
    ).toBeInTheDocument();
    await user.selectOptions(category, `category:${categoryId}`);
    await user.selectOptions(
      screen.getByRole("combobox", { name: "类型" }),
      "income",
    );

    expect(requestUrls).toHaveLength(1);
    expect(router.state.location.search).toContain("uncategorized=true");
    expect(router.state.location.search).not.toContain("category_id");

    await user.click(screen.getByRole("button", { name: "应用" }));

    await waitFor(() => expect(requestUrls).toHaveLength(2));
    expect(router.state.location.search).toContain(`category_id=${categoryId}`);
    expect(router.state.location.search).toContain("kind=income");
    expect(router.state.location.search).not.toContain("uncategorized");
    expect(Object.fromEntries(requestUrls[1]!.searchParams)).toEqual({
      accountId,
      categoryId,
      fromDate: "2026-08-01",
      kind: "income",
      pageSize: "50",
      toDate: "2026-08-31",
    });

    await user.click(
      within(screen.getByRole("form", { name: "筛选 Transaction" })).getByRole(
        "button",
        { name: "清除" },
      ),
    );
    await waitFor(() => expect(requestUrls).toHaveLength(3));
    expect(router.state.location.search).toBe(`?ledger=${ledger.id}`);
    expect(Object.fromEntries(requestUrls[2]!.searchParams)).toEqual({
      pageSize: "50",
    });
  });

  it("blocks a reversed draft date range without changing results or URL", async () => {
    const user = userEvent.setup();
    let requests = 0;
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([]),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceTransactionsMockHandler(() => {
        requests += 1;
        return history;
      }),
    );
    const { router } = renderRoute(`/finance/transactions?ledger=${ledger.id}`);
    await findHistoryRow("income", "2026-08-16");

    await user.type(screen.getByLabelText("起始日期"), "2026-09-01");
    await user.type(screen.getByLabelText("结束日期"), "2026-08-01");
    await user.click(screen.getByRole("button", { name: "应用" }));

    expect(screen.getByRole("alert")).toHaveTextContent(
      "起始日期不能晚于结束日期。",
    );
    expect(screen.getByLabelText("起始日期")).toHaveFocus();
    await waitFor(() => expect(requests).toBe(1));
    expect(router.state.location.search).toBe(`?ledger=${ledger.id}`);
  });

  it("normalizes malformed addressed filters before making a request", async () => {
    const requestUrls: URL[] = [];
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([]),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceTransactionsMockHandler(({ request }) => {
        requestUrls.push(new URL(request.url));
        return { items: [], nextCursor: null };
      }),
    );
    const { router } = renderRoute(
      `/finance/transactions?ledger=${ledger.id}&from=2026-09-01&to=2026-08-01&kind=not-a-kind&account_id=not-an-account&category_id=${categoryId}&uncategorized=true&cursor=client-cursor`,
    );

    await screen.findByRole(
      "heading",
      { name: "没有匹配的 Transaction" },
      { timeout: 5_000 },
    );

    expect(requestUrls).toHaveLength(1);
    expect(Object.fromEntries(requestUrls[0]!.searchParams)).toEqual({
      pageSize: "50",
      uncategorized: "true",
    });
    expect(router.state.location.search).toBe(
      `?ledger=${ledger.id}&uncategorized=true`,
    );
    expect(screen.getByLabelText("起始日期")).toHaveValue("");
    expect(screen.getByLabelText("结束日期")).toHaveValue("");
    expect(screen.getByRole("combobox", { name: "Category" })).toHaveValue(
      "uncategorized",
    );
    expect(screen.getByRole("group", { name: "已应用筛选" })).toHaveTextContent(
      "已应用筛选：Category 未分类",
    );
  });

  it("keeps drafts separate from applied filters and restores them on Back and Forward", async () => {
    const user = userEvent.setup();
    const requests: URL[] = [];
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([...accounts]),
      getListFinanceCategoriesMockHandler([...categories]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(({ request }) => {
        const url = new URL(request.url);
        requests.push(url);
        return {
          items:
            url.searchParams.get("kind") === "expense"
              ? [history.items[1]!]
              : history.items,
          nextCursor: null,
        };
      }),
    );
    const { router } = renderRoute(`/finance/transactions?ledger=${ledger.id}`);
    await findHistoryRow("income", "2026-08-16");
    expect(screen.getByRole("group", { name: "已应用筛选" })).toHaveTextContent(
      "全部 Transaction，按后端顺序显示。",
    );
    expect(
      screen.queryByText("筛选修改尚未应用，结果仍对应已应用的筛选。"),
    ).not.toBeInTheDocument();

    const kind = screen.getByRole("combobox", { name: "类型" });
    await user.selectOptions(kind, "expense");
    expect(
      screen.getByText("筛选修改尚未应用，结果仍对应已应用的筛选。"),
    ).toBeVisible();
    expect(kind).toHaveValue("expense");
    expect(requests).toHaveLength(1);
    expect(router.state.location.search).toBe(`?ledger=${ledger.id}`);
    expect(
      getHistoryRow("income", "2026-08-16", history.items[0]!.id),
    ).toBeVisible();

    const apply = screen.getByRole("button", { name: "应用" });
    apply.focus();
    await user.click(apply);
    await waitFor(() => expect(requests).toHaveLength(2));
    expect(router.state.location.search).toBe(
      `?ledger=${ledger.id}&kind=expense`,
    );
    expect(requests[1]!.searchParams.get("kind")).toBe("expense");
    expect(
      screen.queryByText("筛选修改尚未应用，结果仍对应已应用的筛选。"),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("group", { name: "已应用筛选" })).toHaveTextContent(
      "已应用筛选：支出",
    );
    expect(
      screen.queryByRole("row", { name: /^收入，2026-08-16/ }),
    ).not.toBeInTheDocument();
    expect(apply).toHaveFocus();

    await router.navigate(-1);
    await waitFor(() =>
      expect(screen.getByRole("combobox", { name: "类型" })).toHaveValue(""),
    );
    expect(router.state.location.search).toBe(`?ledger=${ledger.id}`);
    expect(screen.getByRole("group", { name: "已应用筛选" })).toHaveTextContent(
      "全部 Transaction，按后端顺序显示。",
    );
    expect(
      await findHistoryRow("income", "2026-08-16", history.items[0]!.id),
    ).toBeVisible();

    await router.navigate(1);
    await waitFor(() =>
      expect(screen.getByRole("combobox", { name: "类型" })).toHaveValue(
        "expense",
      ),
    );
    expect(screen.getByRole("group", { name: "已应用筛选" })).toHaveTextContent(
      "已应用筛选：支出",
    );

    const clear = screen.getByRole("button", { name: "清除" });
    clear.focus();
    await user.click(clear);
    await waitFor(() =>
      expect(router.state.location.search).toBe(`?ledger=${ledger.id}`),
    );
    expect(screen.getByRole("combobox", { name: "类型" })).toHaveValue("");
    expect(clear).toHaveFocus();
    expect(screen.getByRole("group", { name: "已应用筛选" })).toHaveTextContent(
      "全部 Transaction，按后端顺序显示。",
    );
    expect(
      screen.getByRole("button", { name: "记录 Transaction" }),
    ).toBeEnabled();
  });

  it("returns distinct result sets and summaries for two same-name Accounts", async () => {
    const user = userEvent.setup();
    const firstCash = {
      ...accounts[0],
      id: accountId,
      name: "现金",
    };
    const secondCash = {
      ...accounts[0],
      id: duplicateAccountId,
      name: "现金",
    };
    const incomeForFirst = {
      ...history.items[0]!,
      account: {
        id: firstCash.id,
        name: firstCash.name,
        status: firstCash.status,
      },
      id: "aaaaaaa5-aaaa-4aaa-8aaa-aaaaaaaaaaa5",
    };
    const transferIntoSecond = {
      destinationAccount: {
        id: secondCash.id,
        name: secondCash.name,
        status: secondCash.status,
      },
      destinationAmount: { amount: "25.00", currency: "USD" },
      id: "aaaaaaa6-aaaa-4aaa-8aaa-aaaaaaaaaaa6",
      kind: "internalTransfer" as const,
      ledgerId: ledger.id,
      note: "转入同名 Account",
      sourceAccount: {
        id: destinationAccountId,
        name: "储蓄",
        status: "active" as const,
      },
      sourceAmount: { amount: "25.00", currency: "USD" },
      transactionDate: "2026-08-15",
    };
    const requests: URL[] = [];
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([firstCash, secondCash]),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(({ request }) => {
        const url = new URL(request.url);
        requests.push(url);
        const selected = url.searchParams.get("accountId");
        return TransactionHistoryPageResponse.parse({
          items:
            selected === firstCash.id
              ? [incomeForFirst]
              : selected === secondCash.id
                ? [transferIntoSecond]
                : [incomeForFirst, transferIntoSecond],
          nextCursor: null,
        });
      }),
    );
    renderRoute(`/finance/transactions?ledger=${ledger.id}`);
    await findHistoryRow("income", "2026-08-16", incomeForFirst.id);
    const account = screen.getByRole("combobox", { name: "Account" });
    expect(
      within(account).getByRole("option", {
        name: `现金（Account ID ${firstCash.id}）`,
      }),
    ).toBeInTheDocument();
    expect(
      within(account).getByRole("option", {
        name: `现金（Account ID ${secondCash.id}）`,
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "记录 Transaction" }),
    ).toBeEnabled();

    await user.selectOptions(account, firstCash.id);
    await user.click(screen.getByRole("button", { name: "应用" }));
    await waitFor(() => expect(requests).toHaveLength(2));
    expect(requests[1]!.searchParams.get("accountId")).toBe(firstCash.id);
    expect(
      await findHistoryRow("income", "2026-08-16", incomeForFirst.id),
    ).toBeVisible();
    expect(
      screen.queryByRole("row", {
        name: new RegExp(`Transaction ID ${transferIntoSecond.id}$`),
      }),
    ).not.toBeInTheDocument();
    const summary = screen.getByRole("group", { name: "已应用筛选" });
    expect(summary).toHaveAttribute("lang", "zh-CN");
    expect(summary).toHaveTextContent(
      `Account 现金（Account ID ${firstCash.id}）`,
    );
    expect(within(summary).getByText("Account ID")).toHaveAttribute(
      "lang",
      "en",
    );

    await user.selectOptions(account, secondCash.id);
    await user.click(screen.getByRole("button", { name: "应用" }));
    await waitFor(() => expect(requests).toHaveLength(3));
    expect(requests[2]!.searchParams.get("accountId")).toBe(secondCash.id);
    const transfer = await findHistoryRow(
      "internalTransfer",
      "2026-08-15",
      transferIntoSecond.id,
    );
    expect(transfer).toHaveTextContent("转入 现金");
    expect(
      screen.queryByRole("row", {
        name: new RegExp(`Transaction ID ${incomeForFirst.id}$`),
      }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("group", { name: "已应用筛选" })).toHaveTextContent(
      `Account 现金（Account ID ${secondCash.id}）`,
    );
  });

  it("matches either side of an Internal Transfer for the Account filter", async () => {
    const user = userEvent.setup();
    const sourceAccount = {
      ...accounts[0],
      id: accountId,
      name: "转出账户",
    };
    const destinationAccount = {
      ...accounts[0],
      id: duplicateAccountId,
      name: "转入账户",
    };
    const transfer = TransactionHistoryPageResponse.parse({
      items: [
        {
          destinationAccount: {
            id: destinationAccount.id,
            name: destinationAccount.name,
            status: destinationAccount.status,
          },
          destinationAmount: { amount: "88.00", currency: "USD" },
          id: "aaaaaaa7-aaaa-4aaa-8aaa-aaaaaaaaaaa7",
          kind: "internalTransfer",
          ledgerId: ledger.id,
          note: "任一方向均可筛选",
          sourceAccount: {
            id: sourceAccount.id,
            name: sourceAccount.name,
            status: sourceAccount.status,
          },
          sourceAmount: { amount: "88.00", currency: "USD" },
          transactionDate: "2026-08-15",
        },
      ],
      nextCursor: null,
    }).items[0]!;
    const requests: URL[] = [];
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([sourceAccount, destinationAccount]),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(({ request }) => {
        const url = new URL(request.url);
        requests.push(url);
        const selected = url.searchParams.get("accountId");
        return TransactionHistoryPageResponse.parse({
          items:
            selected === sourceAccount.id || selected === destinationAccount.id
              ? [transfer]
              : [],
          nextCursor: null,
        });
      }),
    );
    renderRoute(`/finance/transactions?ledger=${ledger.id}`);
    await screen.findByRole(
      "heading",
      { name: "尚无 Transaction" },
      { timeout: 5_000 },
    );
    const account = screen.getByRole("combobox", { name: "Account" });

    await user.selectOptions(account, sourceAccount.id);
    await user.click(screen.getByRole("button", { name: "应用" }));
    await waitFor(() => expect(requests).toHaveLength(2));
    expect(requests[1]!.searchParams.get("accountId")).toBe(sourceAccount.id);
    expect(
      await findHistoryRow("internalTransfer", "2026-08-15", transfer.id),
    ).toHaveTextContent("转出 转出账户");
    expect(screen.getByRole("group", { name: "已应用筛选" })).toHaveTextContent(
      "Account 转出账户",
    );

    await user.selectOptions(account, destinationAccount.id);
    await user.click(screen.getByRole("button", { name: "应用" }));
    await waitFor(() => expect(requests).toHaveLength(3));
    expect(requests[2]!.searchParams.get("accountId")).toBe(
      destinationAccount.id,
    );
    expect(
      await findHistoryRow("internalTransfer", "2026-08-15", transfer.id),
    ).toHaveTextContent("转入 转入账户");
    expect(screen.getByRole("group", { name: "已应用筛选" })).toHaveTextContent(
      "Account 转入账户",
    );
  });

  it("distinguishes archived, label-colliding, unclassified and unavailable filter resources", async () => {
    const user = userEvent.setup();
    const archivedCash = {
      ...accounts[0],
      id: accountId,
      name: "现金",
      status: "archived" as const,
    };
    const activeCollidingCash = {
      ...accounts[0],
      id: duplicateAccountId,
      name: "现金（已归档）",
      status: "active" as const,
    };
    const namedUnclassified = {
      id: categoryId,
      name: "未分类",
      status: "active" as const,
    };
    const duplicateUnclassified = {
      id: "88888888-8888-4888-8888-888888888890",
      name: "未分类",
      status: "active" as const,
    };
    const archivedSubscription = {
      id: activeCategoryId,
      name: "订阅",
      status: "archived" as const,
    };
    const activeCollidingSubscription = {
      id: duplicateCategoryId,
      name: "订阅（已归档）",
      status: "active" as const,
    };
    const missingAccountId = "22222222-2222-4222-8222-222222222299";
    const missingCategoryId = "77777777-7777-4777-8777-777777777799";
    const requests: URL[] = [];
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([archivedCash, activeCollidingCash]),
      getListFinanceCategoriesMockHandler([
        namedUnclassified,
        duplicateUnclassified,
        archivedSubscription,
        activeCollidingSubscription,
      ]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(({ request }) => {
        requests.push(new URL(request.url));
        return { items: [], nextCursor: null };
      }),
    );
    renderRoute(
      `/finance/transactions?ledger=${ledger.id}&account_id=${missingAccountId}&category_id=${missingCategoryId}`,
    );
    await screen.findByRole(
      "heading",
      { name: "没有匹配的 Transaction" },
      { timeout: 5_000 },
    );

    const account = screen.getByRole("combobox", { name: "Account" });
    expect(account).toHaveValue(missingAccountId);
    expect(
      within(account).getByRole("option", {
        name: `所选 Account 不可用（Account ID ${missingAccountId}）`,
      }),
    ).toBeInTheDocument();
    expect(
      within(account).getByRole("option", {
        name: `现金（已归档）（Account ID ${archivedCash.id}）`,
      }),
    ).toBeInTheDocument();
    expect(
      within(account).getByRole("option", {
        name: `现金（已归档）（启用）（Account ID ${activeCollidingCash.id}）`,
      }),
    ).toBeInTheDocument();

    const category = screen.getByRole("combobox", { name: "Category" });
    expect(category).toHaveValue(`category:${missingCategoryId}`);
    expect(
      within(category).getByRole("option", {
        name: `所选 Category 不可用（Category ID ${missingCategoryId}）`,
      }),
    ).toBeInTheDocument();
    expect(
      within(category).getByRole("option", {
        name: `未分类（Category ID ${namedUnclassified.id}）`,
      }),
    ).toBeInTheDocument();
    expect(
      within(category).getByRole("option", {
        name: `未分类（Category ID ${duplicateUnclassified.id}）`,
      }),
    ).toBeInTheDocument();
    expect(
      within(category).getByRole("option", {
        name: `订阅（已归档）（Category ID ${archivedSubscription.id}）`,
      }),
    ).toBeInTheDocument();
    expect(
      within(category).getByRole("option", {
        name: `订阅（已归档）（启用）（Category ID ${activeCollidingSubscription.id}）`,
      }),
    ).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "已应用筛选" })).toHaveTextContent(
      `所选 Account 不可用（Account ID ${missingAccountId}） · 所选 Category 不可用（Category ID ${missingCategoryId}）`,
    );

    await user.selectOptions(account, archivedCash.id);
    await user.selectOptions(category, `category:${namedUnclassified.id}`);
    await user.click(screen.getByRole("button", { name: "应用" }));
    await waitFor(() => expect(requests).toHaveLength(2));
    expect(requests[1]!.searchParams.get("accountId")).toBe(archivedCash.id);
    expect(requests[1]!.searchParams.get("categoryId")).toBe(
      namedUnclassified.id,
    );
    expect(screen.getByRole("group", { name: "已应用筛选" })).toHaveTextContent(
      `Account 现金（已归档）（Account ID ${archivedCash.id}） · Category 未分类（Category ID ${namedUnclassified.id}）`,
    );
  });

  it("keeps inclusive dates and resets pagination when applied filters change", async () => {
    const user = userEvent.setup();
    const requests: URL[] = [];
    const firstPage = {
      items: [history.items[0]!],
      nextCursor: "old-page",
    };
    const secondPage = {
      items: [history.items[3]!],
      nextCursor: null,
    };
    const filteredPage = {
      items: [history.items[1]!],
      nextCursor: null,
    };
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([]),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceTransactionsMockHandler(({ request }) => {
        const url = new URL(request.url);
        requests.push(url);
        if (url.searchParams.has("fromDate")) return filteredPage;
        if (url.searchParams.has("cursor")) return secondPage;
        return firstPage;
      }),
    );
    renderRoute(`/finance/transactions?ledger=${ledger.id}`);
    await findHistoryRow("income", "2026-08-16", history.items[0]!.id);
    await user.click(screen.getByRole("button", { name: "加载更多" }));
    await findHistoryRow(
      "balanceAdjustment",
      "2026-08-14",
      history.items[3]!.id,
    );
    expect(requests).toHaveLength(2);

    await user.type(screen.getByLabelText("起始日期"), "2026-08-16");
    await user.type(screen.getByLabelText("结束日期"), "2026-08-16");
    await user.click(screen.getByRole("button", { name: "应用" }));
    await waitFor(() => expect(requests).toHaveLength(3));
    const appliedRequest = requests[2]!;
    expect(appliedRequest.searchParams.get("fromDate")).toBe("2026-08-16");
    expect(appliedRequest.searchParams.get("toDate")).toBe("2026-08-16");
    expect(appliedRequest.searchParams.has("cursor")).toBe(false);
    expect(
      await findHistoryRow("expense", "2026-08-16", history.items[1]!.id),
    ).toBeVisible();
    expect(
      screen.queryByRole("row", {
        name: new RegExp(`Transaction ID ${history.items[3]!.id}$`),
      }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("group", { name: "已应用筛选" })).toHaveTextContent(
      "已应用筛选：从 2026-08-16 · 至 2026-08-16",
    );
  });

  it("starts a separate Ledger result set while preserving only portable filters", async () => {
    const user = userEvent.setup();
    const requests: Array<{ ledgerId: string; search: string }> = [];
    server.use(
      getListFinanceLedgersMockHandler([ledger, teamLedger]),
      getListFinanceAccountsMockHandler([]),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceTransactionsMockHandler(({ request, params }) => {
        requests.push({
          ledgerId: String(params.ledgerId),
          search: new URL(request.url).search,
        });
        return { items: [], nextCursor: null };
      }),
    );
    const { router } = renderRoute(
      `/finance/transactions?ledger=${ledger.id}&month=2026-08&date=2026-08-16&from=2026-08-01&kind=expense&uncategorized=true&account_id=${accountId}`,
    );

    await screen.findByRole(
      "heading",
      { name: "没有匹配的 Transaction" },
      { timeout: 5_000 },
    );
    await user.click(screen.getByRole("button", { name: "Personal" }));
    await user.click(
      await screen.findByRole("menuitem", { name: "Team fund" }),
    );

    await waitFor(() => expect(requests).toHaveLength(2));
    expect(requests[0]!.ledgerId).toBe(ledger.id);
    expect(requests[0]!.search).toContain(`accountId=${accountId}`);
    expect(requests[1]).toEqual({
      ledgerId: teamLedger.id,
      search:
        "?fromDate=2026-08-01&kind=expense&uncategorized=true&pageSize=50",
    });
    expect(router.state.location.search).toBe(
      `?ledger=${teamLedger.id}&month=2026-08&date=2026-08-16&from=2026-08-01&kind=expense&uncategorized=true`,
    );
    expect(screen.getByLabelText("起始日期")).toHaveValue("2026-08-01");
    expect(screen.getByRole("combobox", { name: "Account" })).toHaveValue("");
    expect(screen.getByRole("combobox", { name: "类型" })).toHaveValue(
      "expense",
    );
    expect(screen.getByRole("combobox", { name: "Category" })).toHaveValue(
      "uncategorized",
    );
    expect(screen.getByRole("group", { name: "已应用筛选" })).toHaveTextContent(
      "已应用筛选：从 2026-08-01 · 支出 · Category 未分类",
    );
  });

  it("contains an initial failure and retries only the history region", async () => {
    const user = userEvent.setup();
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([]),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceTransactionsMockHandler503({
        type: "about:blank",
        title: "Service Unavailable",
        status: 503,
        code: "database_unavailable",
        detail: "postgres.internal.example refused the connection",
      }),
    );
    renderRoute(`/finance/transactions?ledger=${ledger.id}`);

    const error = await screen.findByRole("alert", undefined, {
      timeout: 5_000,
    });
    expect(error).toHaveTextContent("无法加载 Transaction 流水");
    expect(error).not.toHaveTextContent(/postgres\.internal/i);
    expect(
      screen.getByRole("form", { name: "筛选 Transaction" }),
    ).toBeVisible();

    server.use(getListFinanceTransactionsMockHandler(history));
    await user.click(within(error).getByRole("button", { name: "重试" }));
    expect(await findHistoryRow("income", "2026-08-16")).toBeVisible();
  });

  it("keeps filters visible during initial loading and distinguishes an empty Ledger", async () => {
    let releaseHistory!: () => void;
    const historyPending = new Promise<void>((resolve) => {
      releaseHistory = resolve;
    });
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([]),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceTransactionsMockHandler(async () => {
        await historyPending;
        return { items: [], nextCursor: null };
      }),
    );
    renderRoute(`/finance/transactions?ledger=${ledger.id}`);

    expect(
      await screen.findByRole("form", { name: "筛选 Transaction" }),
    ).toBeVisible();
    expect(
      screen
        .getAllByRole("status")
        .some((status) =>
          status.textContent?.includes("正在加载 Transaction 流水"),
        ),
    ).toBe(true);

    releaseHistory();
    expect(
      await screen.findByRole("heading", { name: "尚无 Transaction" }),
    ).toBeVisible();
    expect(
      screen.getAllByRole("button", { name: "记录 Transaction" }),
    ).toSatisfy((buttons: HTMLElement[]) =>
      buttons.every((button) => button.hasAttribute("disabled")),
    );
  });

  it("loads the opaque next cursor once, appends in order, and announces unique additions", async () => {
    const user = userEvent.setup();
    const requestedCursors: Array<string | null> = [];
    let releaseNextPage!: () => void;
    const nextPagePending = new Promise<void>((resolve) => {
      releaseNextPage = resolve;
    });
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([]),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceTransactionsMockHandler(async ({ request }) => {
        const cursor = new URL(request.url).searchParams.get("cursor");
        requestedCursors.push(cursor);
        if (cursor === null) {
          return {
            items: [history.items[0]!],
            nextCursor: "opaque.cursor/value",
          };
        }
        await nextPagePending;
        return {
          items: [history.items[0]!, history.items[3]!],
          nextCursor: null,
        };
      }),
    );
    renderRoute(`/finance/transactions?ledger=${ledger.id}`);

    const income = await findHistoryRow("income", "2026-08-16");
    const loadMore = screen.getByRole("button", { name: "加载更多" });
    await user.click(loadMore);

    expect(requestedCursors).toEqual([null, "opaque.cursor/value"]);
    expect(income).toBeVisible();
    expect(
      screen.getByRole("button", { name: "正在加载更多…" }),
    ).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "正在加载更多…" }));
    expect(requestedCursors).toHaveLength(2);

    releaseNextPage();
    expect(
      await findHistoryRow("balanceAdjustment", "2026-08-14"),
    ).toBeVisible();
    expect(getHistoryRows("income", "2026-08-16")).toHaveLength(1);
    expect(screen.getByRole("status", { name: "" })).toHaveTextContent(
      "新增 1 笔，已加载 2 笔。",
    );
    expect(
      screen.queryByRole("button", { name: "加载更多" }),
    ).not.toBeInTheDocument();
    expect(requestedCursors).toEqual([null, "opaque.cursor/value"]);
  });

  it("announces each equal-sized append and ignores cross-page duplicate IDs", async () => {
    const user = userEvent.setup();
    const cursors: Array<string | null> = [];
    const many = Array.from({ length: 24 }, (_, index) => ({
      ...history.items[0]!,
      id: `bbbbbbbb-bbbb-4bbb-8bbb-${String(index + 1).padStart(12, "0")}`,
      note: `Append note ${index + 1}`,
    }));
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([]),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceTransactionsMockHandler(({ request }) => {
        const cursor = new URL(request.url).searchParams.get("cursor");
        cursors.push(cursor);
        if (cursor === null)
          return { items: many.slice(0, 16), nextCursor: "append.1" };
        if (cursor === "append.1")
          return {
            items: [...many.slice(16, 20), many[0]!],
            nextCursor: "append.2",
          };
        return {
          items: [...many.slice(20, 24), many[16]!],
          nextCursor: null,
        };
      }),
    );
    renderRoute(`/finance/transactions?ledger=${ledger.id}`);

    await waitFor(() => expect(historyRows()).toHaveLength(16));
    await user.click(screen.getByRole("button", { name: "加载更多" }));
    await waitFor(() => expect(historyRows()).toHaveLength(20));
    expect(screen.getByRole("status", { name: "" })).toHaveTextContent(
      "新增 4 笔，已加载 20 笔。",
    );

    await user.click(screen.getByRole("button", { name: "加载更多" }));
    await waitFor(() => expect(historyRows()).toHaveLength(24));
    expect(screen.getByRole("status", { name: "" })).toHaveTextContent(
      "新增 4 笔，已加载 24 笔。",
    );
    expect(cursors).toEqual([null, "append.1", "append.2"]);
  });

  it("contains a failed next page and retries the same opaque cursor", async () => {
    const user = userEvent.setup();
    const cursors: Array<string | null> = [];
    let failNextPage = true;
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([]),
      getListFinanceCategoriesMockHandler([]),
      http.get(
        "*/api/finance/ledgers/:ledgerId/transactions",
        ({ request }) => {
          const cursor = new URL(request.url).searchParams.get("cursor");
          cursors.push(cursor);
          if (cursor === null) {
            return HttpResponse.json({
              items: [history.items[0]!],
              nextCursor: "still.opaque",
            });
          }
          if (failNextPage) {
            return HttpResponse.json(
              {
                type: "about:blank",
                title: "Service Unavailable",
                status: 503,
                code: "database_unavailable",
                detail: "private database detail",
              },
              { status: 503 },
            );
          }
          return HttpResponse.json({
            items: [history.items[3]!],
            nextCursor: null,
          });
        },
      ),
    );
    renderRoute(`/finance/transactions?ledger=${ledger.id}`);

    await findHistoryRow("income", "2026-08-16");
    await user.click(screen.getByRole("button", { name: "加载更多" }));

    const paginationError = await screen.findByRole("alert");
    expect(paginationError).toHaveTextContent("无法加载更多 Transaction");
    expect(paginationError).not.toHaveTextContent(/private database detail/i);
    expect(
      getHistoryRow("income", "2026-08-16", history.items[0]!.id),
    ).toBeVisible();
    expect(cursors).toEqual([null, "still.opaque"]);

    failNextPage = false;
    await user.click(
      within(paginationError).getByRole("button", {
        name: "重试加载更多",
      }),
    );
    expect(
      await findHistoryRow("balanceAdjustment", "2026-08-14"),
    ).toBeVisible();
    expect(cursors).toEqual([null, "still.opaque", "still.opaque"]);
  });
});
