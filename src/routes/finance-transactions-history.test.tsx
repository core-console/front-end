import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";

import {
  getGetCurrentUserMockHandler,
  getGetFinanceTransactionMockHandler,
  getListFinanceAccountsMockHandler,
  getListFinanceCategoriesMockHandler,
  getListFinanceCurrenciesMockHandler,
  getListFinanceLedgersMockHandler,
  getListFinanceTransactionsMockHandler,
} from "@/api/generated/core-console.msw";
import { server } from "@/mocks/server";
import { renderRoute } from "@/test/render";
import { submissionTestUser } from "@/test/submission-fixtures";
import {
  findHistoryRow,
  getHistoryRow,
  getHistoryRows,
  historyRows,
  transactionKindCell,
} from "@/test/transaction-history";
import {
  ledger,
  accountId,
  duplicateAccountId,
  destinationAccountId,
  cnyAccountId,
  categoryId,
  duplicateCategoryId,
  accounts,
  categories,
  currencies,
  history,
} from "@/test/transactions";

beforeEach(() => server.use(getGetCurrentUserMockHandler(submissionTestUser)));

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
});
