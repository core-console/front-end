import {
  adjustmentCreateHandler,
  type AdjustmentFixtureResult,
} from "@/test/adjustment-handlers";
import { transactionCreateHandler } from "@/test/transaction-handlers";
import { submissionTestUser } from "@/test/submission-fixtures";
import { getGetCurrentUserMockHandler } from "@/api/generated/core-console.msw";
import { act, screen, waitFor, within } from "@testing-library/react";
import { onlineManager } from "@tanstack/react-query";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw/http";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  getGetFinanceOverviewMockHandler503,
  getGetFinanceOverviewMockHandler,
  getGetFinanceTransactionMockHandler,
  getListFinanceLedgersMockHandler,
  getListFinanceTransactionsMockHandler,
  getListFinanceTransactionsMockHandler503,
  getListFinanceAccountsMockHandler,
  getListFinanceAccountsMockHandler503,
  getListFinanceCategoriesMockHandler,
  getListFinanceCategoriesMockHandler503,
  getListFinanceCurrenciesMockHandler,
} from "@/api/generated/core-console.msw";
import {
  getGetFinanceOverviewQueryKey,
  getListFinanceAccountsQueryKey,
  getListFinanceCategoriesQueryKey,
  getListFinanceTransactionsQueryKey,
} from "@/api/generated/core-console";
import {
  type FinanceOverviewResponse,
  type BalanceAdjustmentContextResponse,
  type TransactionHistoryPageResponse,
} from "@/api/generated/schemas";
import { server } from "@/mocks/server";
import { renderRoute } from "@/test/render";

beforeEach(() => server.use(getGetCurrentUserMockHandler(submissionTestUser)));

const ledger = {
  id: "a40a626a-99f1-4e81-940b-66f9e0d45c90",
  name: "Personal",
};

const overview: FinanceOverviewResponse = {
  accounts: [
    {
      currency: "CNY",
      currentBalance: { amount: "123456789012345.67", currency: "CNY" },
      id: "11111111-1111-4111-8111-111111111111",
      name: "Savings",
      nature: "asset",
      openingBalance: { amount: "0.00", currency: "CNY" },
      status: "archived",
      trackingStartDate: "2025-01-01",
    },
  ],
  days: [
    {
      activityByCurrency: [
        {
          currency: "CNY",
          expense: { amount: "0.00", currency: "CNY" },
          income: { amount: "0.00", currency: "CNY" },
          net: { amount: "0.00", currency: "CNY" },
          transactionCount: 1,
        },
      ],
      date: "2026-08-16",
      transactionCount: 1,
      transactionCountByKind: {
        balanceAdjustment: 0,
        expense: 0,
        income: 0,
        internalTransfer: 1,
      },
    },
  ],
  financialPositionByCurrency: [
    {
      assetTotal: { amount: "123456789012345.67", currency: "CNY" },
      currency: "CNY",
      liabilityTotal: { amount: "245.00", currency: "CNY" },
      netPosition: { amount: "123456789012100.67", currency: "CNY" },
    },
    {
      assetTotal: { amount: "1.00", currency: "USD" },
      currency: "USD",
      liabilityTotal: { amount: "0.00", currency: "USD" },
      netPosition: { amount: "1.00", currency: "USD" },
    },
  ],
  ledger,
  month: "2026-08",
  monthSummaryByCurrency: [
    {
      currency: "CNY",
      expense: { amount: "40.00", currency: "CNY" },
      income: { amount: "100.00", currency: "CNY" },
      net: { amount: "60.00", currency: "CNY" },
    },
    {
      currency: "USD",
      expense: { amount: "0.00", currency: "USD" },
      income: { amount: "0.00", currency: "USD" },
      net: { amount: "0.00", currency: "USD" },
    },
  ],
};

const dayTransactions = [
  {
    account: {
      id: overview.accounts[0]!.id,
      name: "Savings",
      status: "archived",
    },
    categoryAllocations: [
      {
        amount: { amount: "9007199254740993.25", currency: "CNY" },
        category: {
          id: "77777777-7777-4777-8777-777777777777",
          name: "Food",
          status: "archived",
        },
      },
    ],
    economicAmount: { amount: "9007199254740993.25", currency: "CNY" },
    id: "aaaaaaa1-aaaa-4aaa-8aaa-aaaaaaaaaaa1",
    kind: "income",
    ledgerId: ledger.id,
    note: "Award",
    transactionDate: "2026-08-16",
  },
  {
    account: {
      id: overview.accounts[0]!.id,
      name: "Savings",
      status: "archived",
    },
    categoryAllocations: [
      { amount: { amount: "35.00", currency: "CNY" }, category: null },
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
      name: "Cash",
      status: "active",
    },
    destinationAmount: { amount: "1000.00", currency: "CNY" },
    id: "aaaaaaa3-aaaa-4aaa-8aaa-aaaaaaaaaaa3",
    kind: "internalTransfer",
    ledgerId: ledger.id,
    note: "Reserve",
    sourceAccount: {
      id: overview.accounts[0]!.id,
      name: "Savings",
      status: "archived",
    },
    sourceAmount: { amount: "1000.00", currency: "CNY" },
    transactionDate: "2026-08-16",
  },
  {
    account: {
      id: overview.accounts[0]!.id,
      name: "Savings",
      status: "archived",
    },
    correctionDelta: { amount: "-27.00", currency: "CNY" },
    id: "aaaaaaa4-aaaa-4aaa-8aaa-aaaaaaaaaaa4",
    kind: "balanceAdjustment",
    ledgerId: ledger.id,
    note: "Correction",
    transactionDate: "2026-08-16",
  },
] as const satisfies TransactionHistoryPageResponse["items"];

describe("Finance Overview", () => {
  it("keeps selected-day names and notes visible without routine UUIDs and opens exact detail", async () => {
    const user = userEvent.setup();
    const transaction = dayTransactions[0]!;
    server.use(
      getGetFinanceOverviewMockHandler(overview),
      getListFinanceAccountsMockHandler([...overview.accounts]),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([{ code: "CNY", minorUnit: 2 }]),
      getListFinanceTransactionsMockHandler({
        items: [...dayTransactions],
        nextCursor: null,
      }),
      getGetFinanceTransactionMockHandler(transaction),
    );
    renderRoute(
      `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-16`,
    );
    const day = await screen.findByRole(
      "region",
      { name: "当日明细" },
      { timeout: 5_000 },
    );
    await within(day).findByText("Award");
    expect(
      within(day).getByText(
        "9,007,199,254,740,993.25 CNY 计入 Savings（已归档）",
      ),
    ).toBeVisible();
    expect(
      within(day).getByText(
        "Category Food（已归档）：9,007,199,254,740,993.25 CNY",
      ),
    ).toBeVisible();
    expect(
      within(day).queryByText(/Account ID|Category ID|Transaction ID/),
    ).not.toBeInTheDocument();
    expect(
      within(day).getByRole("button", {
        name: `编辑：收入，Transaction ID ${transaction.id}`,
      }),
    ).toBeEnabled();
    expect(
      within(day).getByRole("button", {
        name: `删除：收入，Transaction ID ${transaction.id}`,
      }),
    ).toBeEnabled();
    await user.click(
      within(day).getByRole("button", {
        name: `查看明细：收入，Transaction ID ${transaction.id}`,
      }),
    );
    const detail = await screen.findByRole("article", {
      name: "Transaction 明细",
    });
    expect(within(detail).getByText(transaction.id)).toBeVisible();
    expect(detail).toHaveTextContent(transaction.account.id);
    expect(detail).toHaveTextContent(
      transaction.categoryAllocations[0]!.category!.id,
    );
  });

  it("keeps exact identity for duplicate selected-day references, similar records, and unnamed Accounts", async () => {
    const first = dayTransactions[0]!;
    const similar = { ...first, id: "aaaaaaa1-aaaa-4aaa-8aaa-aaaaaaaaaaa9" };
    const transfer = {
      ...dayTransactions[2]!,
      destinationAccount: {
        ...dayTransactions[2]!.destinationAccount,
        name: "Savings",
      },
    };
    const otherCategory = {
      ...first,
      id: "aaaaaaa1-aaaa-4aaa-8aaa-aaaaaaaaaaa8",
      categoryAllocations: [
        {
          ...first.categoryAllocations[0]!,
          category: {
            ...first.categoryAllocations[0]!.category!,
            id: "77777777-7777-4777-8777-777777777778",
          },
        },
      ],
    };
    const unnamed = {
      ...dayTransactions[3]!,
      account: { ...first.account, name: " " },
    };
    server.use(
      getGetFinanceOverviewMockHandler(overview),
      getListFinanceAccountsMockHandler([]),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([]),
      getListFinanceTransactionsMockHandler({
        items: [first, similar, transfer, otherCategory, unnamed],
        nextCursor: null,
      }),
    );
    renderRoute(
      `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-16`,
    );
    const day = await screen.findByRole(
      "region",
      { name: "当日明细" },
      { timeout: 5_000 },
    );
    await within(day).findByText(`Transaction ID ${similar.id}`);
    const rows = within(day).getAllByRole("listitem");
    expect(
      within(rows[0]!).getByText(`Transaction ID ${first.id}`),
    ).toBeVisible();
    expect(
      within(rows[0]!).getByText(
        `9,007,199,254,740,993.25 CNY 计入 Savings（已归档）（Account ID ${first.account.id}）`,
      ),
    ).toBeVisible();
    expect(
      within(rows[0]!).getByText(
        `Category Food（已归档）（Category ID ${first.categoryAllocations[0]!.category!.id}）：9,007,199,254,740,993.25 CNY`,
      ),
    ).toBeVisible();
    expect(rows[2]).toHaveTextContent(
      `转入 Savings（Account ID ${transfer.destinationAccount.id}）`,
    );
    expect(rows[3]).toHaveTextContent(
      "Category ID 77777777-7777-4777-8777-777777777778",
    );
    expect(rows[4]).toHaveTextContent(
      `调整金额 -27.00 CNY，Account（已归档）（Account ID ${unnamed.account.id}）`,
    );
  });

  beforeEach(() => {
    localStorage.clear();
    server.use(getListFinanceLedgersMockHandler([ledger]));
  });

  it.each([
    ["2026-02", "2026-02-28"],
    ["2024-02", "2024-02-29"],
    ["1900-02", "1900-02-28"],
    ["2000-02", "2000-02-29"],
    ["2026-04", "2026-04-30"],
    ["2026-12", "2026-12-31"],
    ["2027-01", "2027-01-31"],
  ])(
    "opens all history for selected month %s in the addressed Ledger",
    async (month, lastDate) => {
      const user = userEvent.setup();
      const selectedLedger = {
        id: "b9aa59ad-aa6b-49f5-9f4c-8ed071ea3f74",
        name: "Travel",
      };
      const historyRequests: URL[] = [];
      server.use(
        getListFinanceLedgersMockHandler([ledger, selectedLedger]),
        getGetFinanceOverviewMockHandler({
          ...overview,
          days: [],
          ledger: selectedLedger,
          month,
        }),
        getListFinanceAccountsMockHandler([]),
        getListFinanceCategoriesMockHandler([]),
        getListFinanceCurrenciesMockHandler([]),
        http.get(
          "*/api/finance/ledgers/:ledgerId/transactions",
          ({ request }) => {
            historyRequests.push(new URL(request.url));
            return HttpResponse.json({ items: [], nextCursor: null });
          },
        ),
      );
      const { router } = renderRoute(
        `/finance/overview?ledger=${selectedLedger.id}&month=${month}&date=${month}-16&from=2020-01-01&to=2020-01-02&kind=expense&uncategorized=true&account_id=${overview.accounts[0]!.id}`,
      );
      const calendar = await screen.findByRole(
        "region",
        { name: "记账日历" },
        { timeout: 5_000 },
      );
      const drilldown = within(calendar).getByRole("link", {
        name: "查看本月流水",
      });
      expect(drilldown).toHaveAttribute(
        "href",
        `/finance/transactions?ledger=${selectedLedger.id}&from=${month}-01&to=${lastDate}`,
      );
      await user.click(drilldown);
      expect(await screen.findByLabelText("起始日期")).toHaveValue(
        `${month}-01`,
      );
      expect(screen.getByLabelText("结束日期")).toHaveValue(lastDate);
      await waitFor(() => {
        const request = historyRequests.find(
          (url) => url.searchParams.get("toDate") === lastDate,
        );
        expect(request?.pathname).toBe(
          `/api/finance/ledgers/${selectedLedger.id}/transactions`,
        );
        expect(Object.fromEntries(request!.searchParams)).toEqual({
          fromDate: `${month}-01`,
          pageSize: "50",
          toDate: lastDate,
        });
      });
      await router.navigate(-1);
      expect(
        await screen.findByRole("region", { name: "月度收支" }),
      ).toBeVisible();
      expect(router.state.location.search).toContain(
        `month=${month}&date=${month}-16`,
      );
      expect(
        screen.getByRole("button", { name: selectedLedger.name }),
      ).toBeVisible();
    },
  );

  it("shows exact present position separately from selected-month activity and every Account", async () => {
    server.use(getGetFinanceOverviewMockHandler(overview));
    renderRoute(
      `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-16`,
    );

    expect(
      await screen.findByRole("heading", { level: 1, name: "Overview" }),
    ).toBeVisible();
    expect(
      await screen.findByRole("button", { name: ledger.name }),
    ).toBeVisible();
    const position = await screen.findByRole("region", {
      name: "当前资产与负债",
    });
    const positionTable = within(position).getByRole("table", {
      name: "当前资产与负债，按币种",
    });
    expect(
      within(positionTable)
        .getAllByRole("rowheader")
        .map((cell) => cell.textContent),
    ).toEqual(["CNY", "USD"]);
    for (const column of ["币种", "资产", "负债", "净资产"]) {
      expect(
        within(positionTable).getByRole("columnheader", { name: column }),
      ).toBeVisible();
    }
    expect(
      within(positionTable).getByRole("cell", {
        name: "123,456,789,012,345.67 CNY",
      }),
    ).toBeVisible();
    expect(
      within(positionTable).getByRole("cell", { name: "245.00 CNY" }),
    ).toBeVisible();
    expect(
      within(positionTable).getAllByRole("cell", { name: "1.00 USD" }),
    ).toHaveLength(2);

    const month = screen.getByRole("region", {
      name: "月度收支",
    });
    const monthTable = within(month).getByRole("table", {
      name: "月度收支，2026-08，按币种",
    });
    expect(
      within(month).getByRole("group", { name: "Overview 月份导航" }),
    ).toBeVisible();
    for (const column of ["币种", "收入", "支出", "结余"]) {
      expect(
        within(monthTable).getByRole("columnheader", { name: column }),
      ).toBeVisible();
    }
    expect(
      within(monthTable).getByRole("cell", { name: "100.00 CNY" }),
    ).toBeVisible();
    expect(
      within(monthTable).getAllByRole("cell", { name: "0.00 USD" }),
    ).toHaveLength(3);
    expect(
      within(month).queryByRole("link", { name: "查看本月流水" }),
    ).not.toBeInTheDocument();
    expect(
      within(screen.getByRole("region", { name: "记账日历" })).getByRole(
        "link",
        { name: "查看本月流水" },
      ),
    ).toHaveAttribute(
      "href",
      `/finance/transactions?ledger=${ledger.id}&from=2026-08-01&to=2026-08-31`,
    );

    const accounts = screen.getByRole("region", { name: "Account 余额" });
    expect(within(accounts).getByText("Savings")).toBeVisible();
    expect(within(accounts).getByText(/资产 · 已归档/)).toBeVisible();
  });

  it("lists every Account with its nature, status and signed Current Balance", async () => {
    const accounts: FinanceOverviewResponse["accounts"] = [
      {
        ...overview.accounts[0]!,
        currentBalance: { amount: "-25.00", currency: "CNY" },
        id: "11111111-1111-4111-8111-111111111112",
        name: "Overdrawn cash",
        status: "active" as const,
      },
      {
        ...overview.accounts[0]!,
        currency: "USD" as const,
        currentBalance: { amount: "1200.00", currency: "USD" as const },
        id: "11111111-1111-4111-8111-111111111113",
        name: "Travel card",
        nature: "liability" as const,
        status: "active" as const,
      },
      {
        ...overview.accounts[0]!,
        currency: "USD" as const,
        currentBalance: { amount: "-842.10", currency: "USD" as const },
        id: "11111111-1111-4111-8111-111111111114",
        name: "Old card",
        nature: "liability" as const,
        status: "archived" as const,
      },
    ];
    server.use(getGetFinanceOverviewMockHandler({ ...overview, accounts }));
    renderRoute(
      `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-16`,
    );

    const summary = await screen.findByRole("region", { name: "Account 余额" });
    expect(within(summary).getByText("当前余额")).toBeVisible();
    expect(
      within(summary).getByRole("link", { name: "管理 Accounts" }),
    ).toHaveAttribute("href", `/finance/accounts?ledger=${ledger.id}`);
    expect(within(summary).getByText("Overdrawn cash")).toBeVisible();
    expect(within(summary).getByText(/资产 · 启用/)).toBeVisible();
    expect(within(summary).getByText("-25.00 CNY")).toBeVisible();
    expect(within(summary).getByText("Travel card")).toBeVisible();
    expect(within(summary).getByText(/负债 · 启用/)).toBeVisible();
    expect(within(summary).getByText("1,200.00 USD")).toBeVisible();
    expect(within(summary).getByText("Old card")).toBeVisible();
    expect(within(summary).getByText(/负债 · 已归档/)).toBeVisible();
    expect(within(summary).getByText("-842.10 USD")).toBeVisible();
  });

  it("distinguishes a Ledger with only archived Accounts from one without Accounts", async () => {
    server.use(
      getGetFinanceOverviewMockHandler({
        ...overview,
        accounts: [{ ...overview.accounts[0]!, status: "archived" }],
      }),
    );
    renderRoute(
      `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-16`,
    );

    const summary = await screen.findByRole("region", { name: "Account 余额" });
    expect(within(summary).getByText(/只有已归档的 Account/)).toBeVisible();
    expect(
      within(summary).getByText("123,456,789,012,345.67 CNY"),
    ).toBeVisible();
    expect(
      within(summary).getByRole("link", { name: "管理 Accounts" }),
    ).toBeVisible();
    expect(
      within(summary).queryByText(/此 Ledger 尚无 Account/),
    ).not.toBeInTheDocument();
  });

  it("lists each represented currency once in ascending order with exact precision and zero activity", async () => {
    const precise = {
      ...overview,
      financialPositionByCurrency: [
        overview.financialPositionByCurrency[1]!,
        {
          assetTotal: { amount: "12000", currency: "JPY" },
          currency: "JPY",
          liabilityTotal: { amount: "0", currency: "JPY" },
          netPosition: { amount: "12000", currency: "JPY" },
        },
        overview.financialPositionByCurrency[0]!,
      ],
      monthSummaryByCurrency: [
        {
          currency: "USD",
          expense: { amount: "0.00", currency: "USD" },
          income: { amount: "0.00", currency: "USD" },
          net: { amount: "0.00", currency: "USD" },
        },
        {
          currency: "JPY",
          expense: { amount: "0", currency: "JPY" },
          income: { amount: "0", currency: "JPY" },
          net: { amount: "0", currency: "JPY" },
        },
        {
          currency: "CNY",
          expense: { amount: "40.00", currency: "CNY" },
          income: { amount: "100.00", currency: "CNY" },
          net: { amount: "60.00", currency: "CNY" },
        },
      ],
    } satisfies FinanceOverviewResponse;
    server.use(getGetFinanceOverviewMockHandler(precise));
    renderRoute(
      `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-16`,
    );

    const position = await screen.findByRole("region", {
      name: "当前资产与负债",
    });
    const positionTable = within(position).getByRole("table", {
      name: "当前资产与负债，按币种",
    });
    expect(
      within(positionTable)
        .getAllByRole("rowheader")
        .map((cell) => cell.textContent),
    ).toEqual(["CNY", "JPY", "USD"]);
    expect(
      within(positionTable).getAllByRole("cell", { name: "12,000 JPY" }),
    ).toHaveLength(2);
    expect(
      within(positionTable).getByRole("cell", { name: "0 JPY" }),
    ).toBeVisible();
    expect(
      within(positionTable).queryByRole("cell", { name: "12,000.00 JPY" }),
    ).not.toBeInTheDocument();

    const month = screen.getByRole("region", { name: "月度收支" });
    const monthTable = within(month).getByRole("table", {
      name: "月度收支，2026-08，按币种",
    });
    expect(
      within(monthTable)
        .getAllByRole("rowheader")
        .map((cell) => cell.textContent),
    ).toEqual(["CNY", "JPY", "USD"]);
    expect(
      within(monthTable).getAllByRole("cell", { name: "0.00 USD" }),
    ).toHaveLength(3);
    expect(
      within(monthTable).getAllByRole("cell", { name: "0 JPY" }),
    ).toHaveLength(3);
    expect(
      within(monthTable).getByRole("cell", { name: "60.00 CNY" }),
    ).toBeVisible();
    expect(
      within(monthTable).queryByRole("cell", { name: "12,000 JPY" }),
    ).not.toBeInTheDocument();
  });

  it("keeps the present position while browsing an older month's activity", async () => {
    const user = userEvent.setup();
    server.use(
      getGetFinanceOverviewMockHandler(({ request }) => {
        const month =
          new URL(request.url).searchParams.get("month") ?? "2026-08";
        return {
          ...overview,
          days: [],
          month,
          monthSummaryByCurrency:
            month === "2026-07"
              ? [
                  {
                    currency: "CNY",
                    expense: { amount: "7.00", currency: "CNY" },
                    income: { amount: "70.00", currency: "CNY" },
                    net: { amount: "63.00", currency: "CNY" },
                  },
                ]
              : overview.monthSummaryByCurrency,
        };
      }),
    );
    renderRoute(
      `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-16`,
    );

    const position = await screen.findByRole("region", {
      name: "当前资产与负债",
    });
    expect(
      within(position).getByRole("cell", {
        name: "123,456,789,012,345.67 CNY",
      }),
    ).toBeVisible();
    expect(
      within(screen.getByRole("region", { name: "月度收支" })).getByRole(
        "cell",
        { name: "100.00 CNY" },
      ),
    ).toBeVisible();

    await user.click(screen.getByRole("button", { name: "上个月" }));
    expect(await screen.findByLabelText("所选月份 2026-07")).toBeVisible();
    const historicPosition = screen.getByRole("region", {
      name: "当前资产与负债",
    });
    expect(
      within(historicPosition).getByRole("cell", {
        name: "123,456,789,012,345.67 CNY",
      }),
    ).toBeVisible();
    expect(
      within(historicPosition).getByRole("cell", {
        name: "123,456,789,012,100.67 CNY",
      }),
    ).toBeVisible();
    const historicMonth = screen.getByRole("region", { name: "月度收支" });
    expect(
      within(historicMonth).getByRole("cell", { name: "70.00 CNY" }),
    ).toBeVisible();
    expect(
      within(historicMonth).queryByRole("cell", { name: "100.00 CNY" }),
    ).not.toBeInTheDocument();
  });

  it("shows selected-day activity and moves an empty day's action to Quick Entry", async () => {
    const user = userEvent.setup();
    server.use(
      getGetFinanceOverviewMockHandler({
        ...overview,
        accounts: [{ ...overview.accounts[0]!, status: "active" }],
      }),
    );
    server.use(
      getListFinanceAccountsMockHandler([
        { ...overview.accounts[0]!, status: "active" },
      ]),
    );
    server.use(getListFinanceCategoriesMockHandler([]));
    server.use(
      getListFinanceCurrenciesMockHandler([{ code: "CNY", minorUnit: 2 }]),
    );
    server.use(
      getListFinanceTransactionsMockHandler({ items: [], nextCursor: null }),
    );
    renderRoute(
      `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-17`,
    );

    const day = await screen.findByRole("region", {
      name: "当日明细",
    });
    expect(day.querySelector("time")).toHaveAttribute("datetime", "2026-08-17");
    expect(day).toHaveTextContent("0 笔 Transaction");
    await user.click(
      await within(day).findByRole("button", { name: "为此日期记账" }),
    );
    const amount = await screen.findByRole("textbox", { name: "金额" });
    expect(amount).toHaveFocus();
    expect(amount).toHaveAccessibleDescription(/2026年8月17日/);
  });

  it("keeps the date and Quick Entry draft when 记一笔 focuses Amount", async () => {
    const user = userEvent.setup();
    const account = { ...overview.accounts[0]!, status: "active" as const };
    let createRequests = 0;
    server.use(
      getGetFinanceOverviewMockHandler({ ...overview, accounts: [account] }),
      getListFinanceAccountsMockHandler([account]),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([{ code: "CNY", minorUnit: 2 }]),
      getListFinanceTransactionsMockHandler({ items: [], nextCursor: null }),
      http.post("*/api/finance/ledgers/:ledgerId/transactions", () => {
        createRequests += 1;
        return HttpResponse.json({}, { status: 500 });
      }),
    );
    const { router } = renderRoute(
      `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-17`,
    );
    const form = await screen.findByRole("form", { name: "快速记账" });
    const amount = within(form).getByRole("textbox", { name: "金额" });
    const note = within(form).getByRole("textbox", { name: "备注" });
    expect(amount).not.toHaveFocus();
    await user.type(amount, "12.34");
    await user.type(note, "Lunch");
    await user.click(within(form).getByRole("button", { name: "收入" }));

    const shortcut = await screen.findByRole("button", { name: "记一笔" });
    shortcut.focus();
    expect(shortcut).toHaveFocus();
    await user.keyboard("{Enter}");

    expect(amount).toHaveFocus();
    expect(amount).toHaveValue("12.34");
    expect(note).toHaveValue("Lunch");
    expect(within(form).getByRole("button", { name: "收入" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(
      screen.getByRole("button", { name: /2026-08-17.*已选/ }),
    ).toHaveAttribute("aria-pressed", "true");
    expect(router.state.location.search).toBe(
      `?ledger=${ledger.id}&month=2026-08&date=2026-08-17`,
    );
    expect(createRequests).toBe(0);
  });

  it("keeps the no-active-Account remedy reachable from 记一笔", async () => {
    const user = userEvent.setup();
    const archived = overview.accounts[0]!;
    server.use(
      getGetFinanceOverviewMockHandler({ ...overview, accounts: [archived] }),
      getListFinanceAccountsMockHandler([archived]),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([{ code: "CNY", minorUnit: 2 }]),
      getListFinanceTransactionsMockHandler({ items: [], nextCursor: null }),
    );
    renderRoute(
      `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-17`,
    );
    const quickEntry = await screen.findByRole("region", {
      name: "快速记账",
    });
    const remedy =
      await within(quickEntry).findByText(/快速记账需要启用的 Account/);

    await user.click(await screen.findByRole("button", { name: "记一笔" }));

    expect(
      screen.getByRole("heading", { level: 2, name: "快速记账" }),
    ).toHaveFocus();
    expect(remedy).toBeVisible();
    expect(
      screen.queryByRole("form", { name: "快速记账" }),
    ).not.toBeInTheDocument();
  });

  it("shows exact currency-labelled daily net for single-currency economic days", async () => {
    const account = { ...overview.accounts[0]!, status: "active" as const };
    server.use(
      getGetFinanceOverviewMockHandler({
        ...overview,
        accounts: [account],
        days: [
          {
            activityByCurrency: [
              {
                currency: "CNY",
                expense: { amount: "35.80", currency: "CNY" },
                income: { amount: "0.00", currency: "CNY" },
                net: { amount: "-35.80", currency: "CNY" },
                transactionCount: 1,
              },
            ],
            date: "2026-08-16",
            transactionCount: 1,
            transactionCountByKind: {
              balanceAdjustment: 0,
              expense: 1,
              income: 0,
              internalTransfer: 0,
            },
          },
          {
            activityByCurrency: [
              {
                currency: "JPY",
                expense: { amount: "0", currency: "JPY" },
                income: { amount: "1280", currency: "JPY" },
                net: { amount: "1280", currency: "JPY" },
                transactionCount: 1,
              },
            ],
            date: "2026-08-17",
            transactionCount: 1,
            transactionCountByKind: {
              balanceAdjustment: 0,
              expense: 0,
              income: 1,
              internalTransfer: 0,
            },
          },
        ],
      }),
      getListFinanceAccountsMockHandler([account]),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([
        { code: "CNY", minorUnit: 2 },
        { code: "JPY", minorUnit: 0 },
      ]),
      getListFinanceTransactionsMockHandler({ items: [], nextCursor: null }),
    );
    renderRoute(
      `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-16`,
    );
    const calendar = await screen.findByRole("grid", {
      name: "2026年8月记账日历",
    });
    await waitFor(() =>
      expect(
        within(calendar).getByRole("button", { name: /2026-08-16/ }),
      ).toHaveAccessibleName(/1 笔 Transaction/),
    );
    const expenseDay = await within(calendar).findByRole("button", {
      name: /2026-08-16.*1 笔 Transaction.*支出.*-35\.80 CNY/,
    });
    expect(expenseDay).toHaveTextContent("-35.80 CNY");
    expect(expenseDay).toHaveAccessibleName(/净额 -35\.80 CNY/);
    expect(expenseDay).not.toHaveTextContent(/0\.00/);
    const incomeDay = await within(calendar).findByRole("button", {
      name: /2026-08-17.*1 笔 Transaction.*收入.*净额 \+1,280 JPY/,
    });
    expect(incomeDay).toHaveTextContent("+1,280 JPY");
  });

  it("does not duplicate a pending submission through 记一笔", async () => {
    const user = userEvent.setup();
    const account = { ...overview.accounts[0]!, status: "active" as const };
    const createdExpense = {
      ...dayTransactions[1]!,
      id: "99999999-9999-4999-8999-999999999998",
      transactionDate: "2026-08-17",
    };
    let createRequests = 0;
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.use(
      getGetFinanceOverviewMockHandler({
        ...overview,
        accounts: [account],
        days: [],
      }),
      getListFinanceAccountsMockHandler([account]),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([{ code: "CNY", minorUnit: 2 }]),
      getListFinanceTransactionsMockHandler({ items: [], nextCursor: null }),
      transactionCreateHandler(async () => {
        createRequests += 1;
        await held;
        return HttpResponse.json(createdExpense, { status: 201 });
      }),
    );
    renderRoute(
      `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-17`,
    );
    const form = await screen.findByRole("form", { name: "快速记账" });
    const amount = within(form).getByRole("textbox", { name: "金额" });
    await user.type(amount, "35.00");
    await user.click(within(form).getByRole("button", { name: "记录支出" }));
    await waitFor(() => expect(createRequests).toBe(1));
    expect(amount).toBeDisabled();

    await user.click(await screen.findByRole("button", { name: "记一笔" }));

    expect(
      screen.getByRole("heading", { level: 2, name: "快速记账" }),
    ).toHaveFocus();
    expect(createRequests).toBe(1);
    release();
    await waitFor(() => expect(amount).toHaveValue(""));
  });

  it("keeps backend order and kind-specific meaning across selected-day pages", async () => {
    const user = userEvent.setup();
    let overviewRequests = 0;
    let releaseOverview!: () => void;
    const deferredOverview = new Promise<void>((resolve) => {
      releaseOverview = resolve;
    });
    server.use(
      getGetFinanceOverviewMockHandler(async () => {
        overviewRequests += 1;
        if (overviewRequests > 1) await deferredOverview;
        return {
          ...overview,
          days: [{ ...overview.days[0]!, transactionCount: 4 }],
        };
      }),
    );
    server.use(
      getListFinanceTransactionsMockHandler(({ request }) =>
        request.url.includes("cursor=next")
          ? { items: dayTransactions.slice(2), nextCursor: null }
          : { items: dayTransactions.slice(0, 2), nextCursor: "next" },
      ),
    );
    const { queryClient } = renderRoute(
      `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-16`,
    );
    const day = await screen.findByRole("region", {
      name: "当日明细",
    });
    expect(
      await within(day).findByText(
        /9,007,199,254,740,993\.25 CNY 计入 Savings/,
      ),
    ).toBeVisible();
    expect(within(day).getByText(/Category Food（已归档）：/)).toBeVisible();
    expect(within(day).getByText(/未分类：35.00 CNY/)).toBeVisible();
    await user.click(within(day).getByRole("button", { name: "加载更多" }));
    expect(
      await within(day).findByText(/1,000.00 CNY 从 Savings（已归档）/),
    ).toBeVisible();
    expect(within(day).getByText(/调整金额 -27.00 CNY/)).toBeVisible();
    expect(
      within(day)
        .getAllByRole("listitem")
        .map(
          (item) =>
            within(item)
              .getByRole("button", { name: /查看明细/ })
              .getAttribute("aria-label")
              ?.match(/Transaction ID ([-a-f0-9]+)/)?.[1],
        ),
    ).toEqual(dayTransactions.map((item) => item.id));
    expect(
      within(day).getAllByRole("button", { name: /查看明细/ }),
    ).toHaveLength(4);
    expect(within(day).getAllByRole("button", { name: /编辑/ })).toHaveLength(
      4,
    );
    expect(within(day).getAllByRole("button", { name: /删除/ })).toHaveLength(
      4,
    );
    expect(day).toHaveTextContent("4 笔 Transaction");
    const refresh = queryClient.invalidateQueries({
      queryKey: getGetFinanceOverviewQueryKey(ledger.id, { month: "2026-08" }),
    });
    await waitFor(() => expect(overviewRequests).toBe(2));
    expect(within(day).getAllByRole("listitem")).toHaveLength(4);
    expect(
      within(day).getByText(/正在更新当日 Transaction 计数…/),
    ).toBeVisible();
    expect(day).not.toHaveTextContent("4 笔 Transaction");
    releaseOverview();
    await refresh;
    await waitFor(() => expect(day).toHaveTextContent("4 笔 Transaction"));
  });

  it("keeps loaded selected-day rows when the next page fails and retries only that page", async () => {
    const user = userEvent.setup();
    const account = { ...overview.accounts[0]!, status: "active" as const };
    let firstPageRequests = 0;
    let nextPageRequests = 0;
    server.use(
      getGetFinanceOverviewMockHandler({
        ...overview,
        accounts: [account],
        days: [{ ...overview.days[0]!, transactionCount: 4 }],
      }),
      getListFinanceAccountsMockHandler([account]),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([{ code: "CNY", minorUnit: 2 }]),
      http.get(
        "*/api/finance/ledgers/:ledgerId/transactions",
        ({ request }) => {
          const url = new URL(request.url);
          if (url.searchParams.get("cursor") === "next") {
            nextPageRequests += 1;
            if (nextPageRequests === 1) {
              return HttpResponse.json(
                { type: "about:blank", title: "Unavailable", status: 503 },
                { status: 503 },
              );
            }
            return HttpResponse.json({
              items: dayTransactions.slice(2),
              nextCursor: null,
            });
          }
          firstPageRequests += 1;
          return HttpResponse.json({
            items: dayTransactions.slice(0, 2),
            nextCursor: "next",
          });
        },
      ),
    );
    renderRoute(
      `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-16`,
    );
    const form = await screen.findByRole("form", { name: "快速记账" });
    const amount = within(form).getByRole("textbox", { name: "金额" });
    await user.type(amount, "12.34");
    const day = await screen.findByRole("region", { name: "当日明细" });
    await within(day).findByText(/9,007,199,254,740,993\.25 CNY 计入 Savings/);
    expect(within(day).getAllByRole("listitem")).toHaveLength(2);
    await user.click(within(day).getByRole("button", { name: "加载更多" }));
    const alert = await within(day).findByRole("alert");
    expect(alert).toHaveTextContent("无法加载更多 Transaction。");
    expect(within(day).getAllByRole("listitem")).toHaveLength(2);
    expect(amount).toHaveValue("12.34");
    expect(firstPageRequests).toBe(1);
    expect(nextPageRequests).toBe(1);
    await user.click(
      within(alert).getByRole("button", { name: "重试加载更多" }),
    );
    await waitFor(() =>
      expect(within(day).getAllByRole("listitem")).toHaveLength(4),
    );
    expect(nextPageRequests).toBe(2);
    expect(firstPageRequests).toBe(1);
    expect(amount).toHaveValue("12.34");
    expect(
      within(day)
        .getAllByRole("listitem")
        .map(
          (item) =>
            within(item)
              .getByRole("button", { name: /查看明细/ })
              .getAttribute("aria-label")
              ?.match(/Transaction ID ([-a-f0-9]+)/)?.[1],
        ),
    ).toEqual(dayTransactions.map((item) => item.id));
  });

  it("returns from selected-day detail and its deletion to the same Overview date", async () => {
    const user = userEvent.setup();
    let deleted = false;
    server.use(
      getGetFinanceOverviewMockHandler(overview),
      getListFinanceTransactionsMockHandler(() => ({
        items: deleted ? [] : [dayTransactions[0]],
        nextCursor: null,
      })),
      getGetFinanceTransactionMockHandler(dayTransactions[0]),
      http.delete(
        "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
        () => {
          deleted = true;
          return new HttpResponse(null, { status: 204 });
        },
      ),
    );
    const { router } = renderRoute(
      `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-16`,
    );
    const view = await screen.findByRole("button", {
      name: /查看明细：收入.*aaaaaaa1/,
    });
    await user.click(view);
    const back = await screen.findByRole("link", { name: "返回 Overview" });
    expect(back).toHaveAttribute(
      "href",
      `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-16`,
    );
    await user.click(back);
    expect(router.state.location.pathname).toBe("/finance/overview");
    await user.click(
      await screen.findByRole("button", {
        name: /查看明细：收入.*aaaaaaa1/,
      }),
    );
    await user.click(await screen.findByRole("button", { name: /^删除：/ }));
    const dialog = await screen.findByRole("alertdialog", {
      name: "删除 Transaction？",
    });
    await user.click(
      within(dialog).getByRole("button", { name: "删除 Transaction" }),
    );
    await waitFor(() =>
      expect(router.state.location.pathname).toBe("/finance/overview"),
    );
    expect(router.state.location.search).toBe(
      `?ledger=${ledger.id}&month=2026-08&date=2026-08-16`,
    );
  });

  it.each(["mouse", "keyboard"] as const)(
    "deletes selected-day activity with %s activation and restores stable destination focus",
    async (activation) => {
      const user = userEvent.setup();
      let deleted = false;
      let deletes = 0;
      let releaseDelete!: () => void;
      const deleteResponse = new Promise<void>((resolve) => {
        releaseDelete = resolve;
      });
      server.use(
        getGetFinanceOverviewMockHandler(() => ({
          ...overview,
          days: deleted ? [] : overview.days,
        })),
        getListFinanceTransactionsMockHandler(() => ({
          items: deleted ? [] : [dayTransactions[0]],
          nextCursor: null,
        })),
        http.delete(
          "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
          async () => {
            deletes += 1;
            await deleteResponse;
            deleted = true;
            return new HttpResponse(null, { status: 204 });
          },
        ),
      );
      const { router } = renderRoute(
        `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-16`,
      );
      const action = await screen.findByRole(
        "button",
        { name: /删除：收入.*aaaaaaa1/ },
        { timeout: 5_000 },
      );
      const heading = screen.getByRole("heading", {
        level: 1,
        name: "Overview",
      });
      if (activation === "keyboard") {
        action.focus();
        await user.keyboard("{Enter}");
      } else await user.click(action);
      const dialog = screen.getByRole("alertdialog", {
        name: "删除 Transaction？",
      });
      await waitFor(() =>
        expect(
          within(dialog).getByRole("button", { name: "取消" }),
        ).toHaveFocus(),
      );
      const confirm = within(dialog).getByRole("button", {
        name: "删除 Transaction",
      });
      if (activation === "keyboard") {
        await user.tab();
        expect(confirm).toHaveFocus();
        await user.keyboard("{Enter}");
      } else await user.click(confirm);
      await waitFor(() => expect(deletes).toBe(1));
      expect(action).toBeInTheDocument();
      expect(heading).not.toHaveFocus();
      releaseDelete();
      const announcement = await screen.findByText(/已删除/);
      const liveRegion = announcement.closest<HTMLElement>(
        "[aria-live='polite']",
      );
      expect(liveRegion).toHaveTextContent("已删除 Transaction。");
      expect(liveRegion).toHaveAttribute("aria-live", "polite");
      expect(liveRegion).toHaveAttribute("lang", "zh-CN");
      expect(within(liveRegion!).getByText("Transaction")).toHaveAttribute(
        "lang",
        "en",
      );
      expect(await screen.findByText(/此日期没有/)).toBeVisible();
      expect(action).not.toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: /删除：收入.*aaaaaaa1/ }),
      ).not.toBeInTheDocument();
      await waitFor(() => expect(heading).toHaveFocus());
      expect(heading.isConnected).toBe(true);
      expect(heading).not.toHaveAttribute("aria-disabled", "true");
      expect(document.body).not.toHaveFocus();
      expect(router.state.location.pathname).toBe("/finance/overview");
      expect(router.state.location.search).toBe(
        `?ledger=${ledger.id}&month=2026-08&date=2026-08-16`,
      );
    },
  );

  it("restores focus to the selected-day Delete action when its confirmation is cancelled", async () => {
    const user = userEvent.setup();
    server.use(
      getGetFinanceOverviewMockHandler(overview),
      getListFinanceTransactionsMockHandler({
        items: [dayTransactions[0]],
        nextCursor: null,
      }),
    );
    renderRoute(
      `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-16`,
    );
    const remove = await screen.findByRole("button", {
      name: /删除：收入.*aaaaaaa1/,
    });
    await user.click(remove);
    const dialog = await screen.findByRole("alertdialog", {
      name: "删除 Transaction？",
    });
    await waitFor(() =>
      expect(
        within(dialog).getByRole("button", { name: "取消" }),
      ).toHaveFocus(),
    );
    await user.click(within(dialog).getByRole("button", { name: "取消" }));
    await waitFor(() => expect(remove).toHaveFocus());
    expect(
      screen.queryByRole("alertdialog", { name: "删除 Transaction？" }),
    ).not.toBeInTheDocument();
  });

  it("restores focus to the selected-day Edit action when its dialog is cancelled", async () => {
    const user = userEvent.setup();
    const account = { ...overview.accounts[0]!, status: "active" as const };
    const original = {
      ...dayTransactions[0],
      account: {
        id: account.id,
        name: account.name,
        status: "active" as const,
      },
      categoryAllocations: [
        { amount: dayTransactions[0].economicAmount, category: null },
      ],
    };
    server.use(
      getGetFinanceOverviewMockHandler({ ...overview, accounts: [account] }),
      getListFinanceAccountsMockHandler([account]),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([{ code: "CNY", minorUnit: 2 }]),
      getListFinanceTransactionsMockHandler({
        items: [original],
        nextCursor: null,
      }),
      getGetFinanceTransactionMockHandler(original),
    );
    renderRoute(
      `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-16`,
    );
    const edit = await screen.findByRole("button", {
      name: /编辑：收入.*aaaaaaa1/,
    });
    await user.click(edit);
    const dialog = await screen.findByRole("dialog", { name: "编辑收入" });
    await user.click(within(dialog).getByRole("button", { name: "取消" }));
    await waitFor(() => expect(edit).toHaveFocus());
    expect(
      screen.queryByRole("dialog", { name: "编辑收入" }),
    ).not.toBeInTheDocument();
  });

  it("suppresses cached Calendar counts after direct Delete until Overview confirms the removal", async () => {
    const user = userEvent.setup();
    let deleted = false;
    let requests = 0;
    let releaseRefresh!: () => void;
    const deferred = new Promise<void>((resolve) => {
      releaseRefresh = resolve;
    });
    server.use(
      getListFinanceTransactionsMockHandler(() => ({
        items: deleted ? [] : [dayTransactions[0]],
        nextCursor: null,
      })),
      http.get("*/api/finance/ledgers/:ledgerId/overview", async () => {
        requests += 1;
        if (requests > 1) await deferred;
        return HttpResponse.json({
          ...overview,
          days: deleted ? [] : overview.days,
        });
      }),
      http.delete(
        "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
        () => {
          deleted = true;
          return new HttpResponse(null, { status: 204 });
        },
      ),
    );
    renderRoute(
      `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-16`,
    );
    await screen.findByRole("button", { name: /2026-08-16.*1 笔 Transaction/ });
    await user.click(
      await screen.findByRole("button", { name: /删除：收入.*aaaaaaa1/ }),
    );
    const dialog = await screen.findByRole("alertdialog", {
      name: "删除 Transaction？",
    });
    await user.click(
      within(dialog).getByRole("button", { name: "删除 Transaction" }),
    );
    await waitFor(() => expect(requests).toBe(2));
    expect(
      screen.getByRole("button", { name: /2026-08-16.*正在更新活动/ }),
    ).toBeVisible();
    expect(screen.getByRole("region", { name: "当日明细" })).toHaveTextContent(
      "正在更新当日 Transaction 计数…",
    );
    releaseRefresh();
    expect(
      await screen.findByRole("button", {
        name: /2026-08-16.*无 Transaction/,
      }),
    ).toBeVisible();
  });

  it("submits Quick Entry from the keyboard with the selected date and retains its reusable choices", async () => {
    const user = userEvent.setup();
    let created = false;
    let submitted: unknown;
    const account = { ...overview.accounts[0]!, status: "active" as const };
    const category = {
      id: "77777777-7777-4777-8777-777777777777",
      name: "Food",
      status: "active" as const,
    };
    const createdIncome = {
      account: { id: account.id, name: account.name, status: "active" },
      categoryAllocations: [
        {
          amount: { amount: "9007199254740993.25", currency: "CNY" },
          category,
        },
      ],
      economicAmount: { amount: "9007199254740993.25", currency: "CNY" },
      id: "99999999-9999-4999-8999-999999999999",
      kind: "income",
      ledgerId: ledger.id,
      note: "Award",
      transactionDate: "2026-08-17",
    } satisfies TransactionHistoryPageResponse["items"][number];
    server.use(
      getGetFinanceOverviewMockHandler(() => ({
        ...overview,
        days: created
          ? [
              {
                ...overview.days[0]!,
                date: "2026-08-17",
                transactionCount: 1,
                transactionCountByKind: {
                  balanceAdjustment: 0,
                  expense: 0,
                  income: 1,
                  internalTransfer: 0,
                },
              },
            ]
          : [],
      })),
      getListFinanceAccountsMockHandler([account]),
      getListFinanceCategoriesMockHandler([category]),
      getListFinanceCurrenciesMockHandler([{ code: "CNY", minorUnit: 2 }]),
      getListFinanceTransactionsMockHandler(() => ({
        items: created ? [createdIncome] : [],
        nextCursor: null,
      })),
      transactionCreateHandler(async ({ request }) => {
        submitted = await request.json();
        created = true;
        return HttpResponse.json(createdIncome, { status: 201 });
      }),
    );
    renderRoute(
      `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-17`,
    );
    const form = await screen.findByRole("form", { name: "快速记账" });
    await user.click(within(form).getByRole("button", { name: "收入" }));
    const amount = within(form).getByRole("textbox", { name: "金额" });
    await user.type(amount, "9007199254740993.25");
    await user.selectOptions(
      within(form).getByRole("combobox", { name: "Category" }),
      category.id,
    );
    await user.type(
      within(form).getByRole("textbox", { name: "备注" }),
      "Award{Enter}",
    );
    await waitFor(() =>
      expect(submitted).toEqual({
        accountId: account.id,
        categoryAllocations: [
          {
            amount: { amount: "9007199254740993.25", currency: "CNY" },
            categoryId: category.id,
          },
        ],
        economicAmount: { amount: "9007199254740993.25", currency: "CNY" },
        kind: "income",
        note: "Award",
        transactionDate: "2026-08-17",
      }),
    );
    await waitFor(() => expect(amount).toHaveValue(""));
    await waitFor(() => expect(amount).toHaveFocus());
    expect(within(form).getByRole("textbox", { name: "备注" })).toHaveValue("");
    expect(within(form).getByRole("button", { name: "收入" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(
      within(form).getByRole("combobox", { name: "Category" }),
    ).toHaveValue(category.id);
    expect(await screen.findByText("已记录收入。")).toBeInTheDocument();
    expect(
      await within(screen.getByRole("region", { name: "当日明细" })).findByText(
        /9,007,199,254,740,993.25 CNY 计入 Savings/,
      ),
    ).toBeVisible();
    expect(
      screen.getByRole("button", {
        name: /2026-08-17.*1 笔 Transaction.*收入/,
      }),
    ).toBeVisible();
  });

  it("announces a confirmed Quick Entry write and hides stale activity counts until a failed Overview refresh is retried", async () => {
    const user = userEvent.setup();
    let created = false;
    let requests = 0;
    let releaseRefresh!: () => void;
    const deferred = new Promise<void>((resolve) => {
      releaseRefresh = resolve;
    });
    const account = { ...overview.accounts[0]!, status: "active" as const };
    const createdExpense = {
      account: { id: account.id, name: account.name, status: "active" },
      categoryAllocations: [
        { amount: { amount: "12.34", currency: "CNY" }, category: null },
      ],
      economicAmount: { amount: "12.34", currency: "CNY" },
      id: "99999999-9999-4999-8999-999999999999",
      kind: "expense",
      ledgerId: ledger.id,
      note: null,
      transactionDate: "2026-08-17",
    } satisfies TransactionHistoryPageResponse["items"][number];
    server.use(
      getListFinanceAccountsMockHandler([account]),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([{ code: "CNY", minorUnit: 2 }]),
      getListFinanceTransactionsMockHandler(() => ({
        items: created ? [createdExpense] : [],
        nextCursor: null,
      })),
      http.get("*/api/finance/ledgers/:ledgerId/overview", async () => {
        requests += 1;
        if (requests === 2) {
          await deferred;
          return HttpResponse.json(
            { type: "about:blank", title: "Unavailable", status: 503 },
            { status: 503 },
          );
        }
        return HttpResponse.json({
          ...overview,
          accounts: [account],
          days: created
            ? [
                {
                  ...overview.days[0]!,
                  date: "2026-08-17",
                  transactionCount: 1,
                  transactionCountByKind: {
                    balanceAdjustment: 0,
                    expense: 1,
                    income: 0,
                    internalTransfer: 0,
                  },
                },
              ]
            : [],
        });
      }),
      transactionCreateHandler(() => {
        created = true;
        return HttpResponse.json(createdExpense, { status: 201 });
      }),
    );
    renderRoute(
      `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-17`,
    );
    const form = await screen.findByRole("form", { name: "快速记账" });
    const amount = within(form).getByRole("textbox", { name: "金额" });
    await screen.findByText(/此日期没有/);
    await user.type(amount, "12.34{Enter}");
    expect(await screen.findByText("已记录支出。")).toBeInTheDocument();
    await waitFor(() => expect(amount).toHaveValue(""));
    await waitFor(() => expect(amount).toHaveFocus());
    expect(requests).toBe(2);
    const day = screen.getByRole("region", { name: "当日明细" });
    expect(await within(day).findByText(/12.34 CNY 自 Savings/)).toBeVisible();
    expect(within(day).queryByText(/0 笔/)).not.toBeInTheDocument();
    expect(
      within(day).getByText(/正在更新当日 Transaction 计数…/),
    ).toBeVisible();
    expect(
      screen.getByRole("button", { name: /2026-08-17.*正在更新活动/ }),
    ).toBeVisible();
    releaseRefresh();
    await screen.findByRole("alert", { name: "Finance Overview 错误" });
    expect(within(day).getByText(/当日 Transaction 计数不可用/)).toBeVisible();
    await user.click(screen.getByRole("button", { name: "重试 Overview" }));
    await waitFor(() => expect(requests).toBe(3));
    expect(within(day).getByText(/1 笔/)).toBeVisible();
    expect(
      screen.getByRole("button", { name: /2026-08-17.*1 笔 Transaction/ }),
    ).toBeVisible();
  });

  it("keeps counts unavailable across consecutive writes and ignores the older delayed Overview response", async () => {
    const user = userEvent.setup();
    const account = { ...overview.accounts[0]!, status: "active" as const };
    const recorded: TransactionHistoryPageResponse["items"] = [];
    let requests = 0;
    let olderReturned = false;
    let releaseOlder!: () => void;
    let releaseLatest!: () => void;
    const older = new Promise<void>((resolve) => {
      releaseOlder = resolve;
    });
    const latest = new Promise<void>((resolve) => {
      releaseLatest = resolve;
    });
    server.use(
      getListFinanceAccountsMockHandler([account]),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([{ code: "CNY", minorUnit: 2 }]),
      getListFinanceTransactionsMockHandler(() => ({
        items: [...recorded].reverse(),
        nextCursor: null,
      })),
      http.get("*/api/finance/ledgers/:ledgerId/overview", async () => {
        requests += 1;
        const count = recorded.length;
        if (requests === 2) {
          await older;
          olderReturned = true;
        }
        if (requests === 3) await latest;
        return HttpResponse.json({
          ...overview,
          accounts: [account],
          days: count
            ? [
                {
                  ...overview.days[0]!,
                  date: "2026-08-17",
                  transactionCount: count,
                  transactionCountByKind: {
                    balanceAdjustment: 0,
                    expense: count,
                    income: 0,
                    internalTransfer: 0,
                  },
                },
              ]
            : [],
        });
      }),
      transactionCreateHandler(async ({ request }) => {
        const body = (await request.json()) as {
          economicAmount: { amount: string };
        };
        const transaction = {
          ...dayTransactions[1],
          id: `99999999-9999-4999-8999-99999999999${recorded.length + 1}`,
          account: {
            id: account.id,
            name: account.name,
            status: "active" as const,
          },
          categoryAllocations: [
            {
              amount: { amount: body.economicAmount.amount, currency: "CNY" },
              category: null,
            },
          ],
          economicAmount: {
            amount: body.economicAmount.amount,
            currency: "CNY",
          },
          transactionDate: "2026-08-17",
        } satisfies TransactionHistoryPageResponse["items"][number];
        recorded.push(transaction);
        return HttpResponse.json(transaction, { status: 201 });
      }),
    );
    renderRoute(
      `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-17`,
    );
    const form = await screen.findByRole("form", { name: "快速记账" });
    const amount = within(form).getByRole("textbox", { name: "金额" });
    await screen.findByText(/此日期没有/);
    await user.type(amount, "10.00{Enter}");
    await waitFor(() => expect(requests).toBe(2));
    await waitFor(() => expect(amount).toHaveValue(""));
    await waitFor(() =>
      expect(
        within(form).getByRole("button", { name: "记录支出" }),
      ).toBeEnabled(),
    );
    await user.type(amount, "20.00{Enter}");
    await waitFor(() => expect(requests).toBe(3));
    const calendarDay = screen.getByRole("button", {
      name: /2026-08-17.*正在更新活动/,
    });
    expect(calendarDay).toBeVisible();
    expect(screen.getByRole("region", { name: "当日明细" })).toHaveTextContent(
      "正在更新当日 Transaction 计数…",
    );
    releaseOlder();
    await waitFor(() => expect(olderReturned).toBe(true));
    expect(calendarDay).toHaveAccessibleName(/正在更新活动/);
    releaseLatest();
    await waitFor(() =>
      expect(calendarDay).toHaveAccessibleName(/2 笔 Transaction.*支出/),
    );
  });

  it("announces each consecutive confirmed Expense with a distinct status update", async () => {
    const user = userEvent.setup();
    const account = { ...overview.accounts[0]!, status: "active" as const };
    const recorded: TransactionHistoryPageResponse["items"] = [];
    server.use(
      getListFinanceAccountsMockHandler([account]),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([{ code: "CNY", minorUnit: 2 }]),
      getListFinanceTransactionsMockHandler(() => ({
        items: [...recorded].reverse(),
        nextCursor: null,
      })),
      transactionCreateHandler(async ({ request }) => {
        const body = (await request.json()) as {
          economicAmount: { amount: string; currency: "CNY" };
        };
        const transaction = {
          ...dayTransactions[1],
          id: `99999999-9999-4999-8999-99999999999${recorded.length + 1}`,
          account: {
            id: account.id,
            name: account.name,
            status: "active" as const,
          },
          categoryAllocations: [
            { amount: body.economicAmount, category: null },
          ],
          economicAmount: body.economicAmount,
          transactionDate: "2026-08-17",
        } satisfies TransactionHistoryPageResponse["items"][number];
        recorded.push(transaction);
        return HttpResponse.json(transaction, { status: 201 });
      }),
    );
    renderRoute(
      `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-17`,
    );
    const form = await screen.findByRole("form", { name: "快速记账" });
    const amount = within(form).getByRole("textbox", { name: "金额" });
    const announcement = await screen.findByRole("status", {
      name: "Finance Overview 状态通知",
    });
    // DOM-level evidence only: each confirmation must mutate the polite status
    // region. Actual screen-reader announcement still needs manual verification.
    const updates: string[] = [];
    const observer = new MutationObserver(() => {
      updates.push(announcement.textContent ?? "");
    });
    observer.observe(announcement, {
      characterData: true,
      childList: true,
      subtree: true,
    });
    await screen.findByText(/此日期没有/);

    await user.type(amount, "10.00{Enter}");
    await waitFor(() => expect(recorded).toHaveLength(1));
    await waitFor(() => expect(announcement).toHaveTextContent("已记录支出。"));
    await waitFor(() => expect(updates).toEqual(["已记录支出。"]));
    await waitFor(() => expect(amount).toHaveValue(""));
    await waitFor(() => expect(amount).toHaveFocus());

    await user.type(amount, "20.00{Enter}");
    await waitFor(() => expect(recorded).toHaveLength(2));
    await waitFor(() =>
      expect(updates).toEqual(["已记录支出。", "已记录支出。"]),
    );
    expect(announcement).toHaveTextContent("已记录支出。");
    await waitFor(() => expect(amount).toHaveFocus());
    observer.disconnect();
  });

  it("retargets one draft across date history and abandons it at a Ledger boundary", async () => {
    const user = userEvent.setup();
    const otherLedger = {
      id: "b9aa59ad-aa6b-49f5-9f4c-8ed071ea3f74",
      name: "Team fund",
    };
    server.use(
      getListFinanceLedgersMockHandler([ledger, otherLedger]),
      getGetFinanceOverviewMockHandler(({ request }) => ({
        ...overview,
        ledger: request.url.includes(otherLedger.id) ? otherLedger : ledger,
        month: new URL(request.url).searchParams.get("month") ?? "2026-08",
        days: [],
      })),
      getListFinanceAccountsMockHandler([
        { ...overview.accounts[0]!, status: "active" },
      ]),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([{ code: "CNY", minorUnit: 2 }]),
      getListFinanceTransactionsMockHandler({ items: [], nextCursor: null }),
    );
    const { router } = renderRoute(
      `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-16`,
    );
    const form = await screen.findByRole("form", { name: "快速记账" });
    const amount = within(form).getByRole("textbox", { name: "金额" });
    await user.type(amount, "12.34");
    await user.type(
      within(form).getByRole("textbox", { name: "备注" }),
      "Lunch",
    );
    await user.click(
      await screen.findByRole("button", {
        name: /2026-08-17.*无 Transaction/,
      }),
    );
    expect(router.state.location.search).toContain("date=2026-08-17");
    expect(amount).toHaveValue("12.34");
    expect(within(form).getByRole("textbox", { name: "备注" })).toHaveValue(
      "Lunch",
    );
    expect(form.querySelector("time")).toHaveAttribute(
      "datetime",
      "2026-08-17",
    );
    await router.navigate(-1);
    await waitFor(() =>
      expect(form.querySelector("time")).toHaveAttribute(
        "datetime",
        "2026-08-16",
      ),
    );
    expect(amount).toHaveValue("12.34");
    await router.navigate(1);
    await waitFor(() =>
      expect(form.querySelector("time")).toHaveAttribute(
        "datetime",
        "2026-08-17",
      ),
    );
    expect(amount).toHaveValue("12.34");
    await user.click(screen.getByRole("button", { name: "下个月" }));
    await waitFor(() =>
      expect(form.querySelector("time")).toHaveAttribute(
        "datetime",
        "2026-09-17",
      ),
    );
    expect(amount).toHaveValue("12.34");
    await router.navigate(-1);
    await waitFor(() =>
      expect(form.querySelector("time")).toHaveAttribute(
        "datetime",
        "2026-08-17",
      ),
    );
    expect(amount).toHaveValue("12.34");
    await user.click(screen.getByRole("button", { name: "Personal" }));
    await user.click(
      await screen.findByRole("menuitem", { name: "Team fund" }),
    );
    expect(router.state.location.search).toContain(`ledger=${otherLedger.id}`);
    const nextForm = await screen.findByRole("form", { name: "快速记账" });
    expect(within(nextForm).getByRole("textbox", { name: "金额" })).toHaveValue(
      "",
    );
    expect(nextForm.querySelector("time")).toHaveAttribute(
      "datetime",
      "2026-08-17",
    );
  });

  it("preserves focused draft fields and requires explicit replacement of archived references", async () => {
    const user = userEvent.setup();
    let archived = false;
    let submissions = 0;
    const first = { ...overview.accounts[0]!, status: "active" as const };
    const second = { ...first, id: "22222222-2222-4222-8222-222222222222" };
    const category = {
      id: "77777777-7777-4777-8777-777777777777",
      name: "Food",
      status: "active" as const,
    };
    server.use(
      getGetFinanceOverviewMockHandler(overview),
      getListFinanceAccountsMockHandler(() => [
        archived ? { ...first, status: "archived" } : first,
        second,
      ]),
      getListFinanceCategoriesMockHandler(() => [
        archived ? { ...category, status: "archived" } : category,
      ]),
      getListFinanceCurrenciesMockHandler([{ code: "CNY", minorUnit: 2 }]),
      getListFinanceTransactionsMockHandler({ items: [], nextCursor: null }),
      transactionCreateHandler(() => {
        submissions += 1;
        return HttpResponse.json({}, { status: 500 });
      }),
    );
    const { queryClient } = renderRoute(
      `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-17`,
    );
    const form = await screen.findByRole("form", { name: "快速记账" });
    const amount = within(form).getByRole("textbox", { name: "金额" });
    const accountSelect = within(form).getByRole("combobox", {
      name: "Account",
    });
    const categorySelect = within(form).getByRole("combobox", {
      name: "Category",
    });
    await user.type(amount, "12.34");
    await user.selectOptions(categorySelect, category.id);
    amount.focus();
    archived = true;
    await Promise.all([
      queryClient.invalidateQueries({
        queryKey: getListFinanceAccountsQueryKey(ledger.id),
      }),
      queryClient.invalidateQueries({
        queryKey: getListFinanceCategoriesQueryKey(ledger.id),
      }),
    ]);
    expect(amount).toHaveFocus();
    expect(amount).toHaveValue("12.34");
    expect(accountSelect).toHaveValue(first.id);
    expect(categorySelect).toHaveValue(category.id);
    await waitFor(() =>
      expect(
        within(accountSelect).getByRole("option", { name: /不可用/ }),
      ).toBeDisabled(),
    );
    expect(
      within(categorySelect).getByRole("option", { name: /不可用/ }),
    ).toBeDisabled();
    await user.click(within(form).getByRole("button", { name: "记录支出" }));
    expect(submissions).toBe(0);
    expect(accountSelect).toHaveFocus();
    await user.selectOptions(accountSelect, second.id);
    await user.click(within(form).getByRole("button", { name: "记录支出" }));
    expect(submissions).toBe(0);
    expect(categorySelect).toHaveFocus();
  });

  it("isolates a selected-day request failure and retries only that region", async () => {
    const user = userEvent.setup();
    let overviewRequests = 0;
    server.use(
      getGetFinanceOverviewMockHandler(() => {
        overviewRequests += 1;
        return overview;
      }),
    );
    server.use(getListFinanceTransactionsMockHandler503());
    renderRoute(
      `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-17`,
    );
    const calendar = await screen.findByRole("grid", {
      name: "2026年8月记账日历",
    });
    const quickEntry = screen.getByRole("region", { name: "快速记账" });
    const dayError = await screen.findByRole("alert", {
      name: "当日明细错误",
    });
    expect(calendar).toBeVisible();
    expect(quickEntry).toBeVisible();
    expect(overviewRequests).toBe(1);
    server.use(
      getListFinanceTransactionsMockHandler({ items: [], nextCursor: null }),
    );
    await user.click(
      within(dayError).getByRole("button", { name: "重试当日明细" }),
    );
    expect(await screen.findByText(/此日期没有/)).toBeVisible();
    expect(calendar).toBeVisible();
    expect(quickEntry).toBeVisible();
    expect(overviewRequests).toBe(1);
  });

  it("keeps loaded selected-day rows with a retry when their background refresh fails", async () => {
    const user = userEvent.setup();
    server.use(
      getGetFinanceOverviewMockHandler(overview),
      getListFinanceTransactionsMockHandler({
        items: [dayTransactions[0]],
        nextCursor: null,
      }),
    );
    const { queryClient } = renderRoute(
      `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-16`,
    );
    const activity = await screen.findByRole("region", {
      name: "当日明细",
    });
    expect(await within(activity).findByText("Award")).toBeVisible();
    server.use(getListFinanceTransactionsMockHandler503());
    await queryClient.invalidateQueries({
      queryKey: getListFinanceTransactionsQueryKey(ledger.id),
    });
    expect(within(activity).getByText("Award")).toBeVisible();
    const alert = await within(activity).findByRole("alert");
    expect(alert).toHaveTextContent("仍显示上次加载的结果");
    server.use(
      getListFinanceTransactionsMockHandler({
        items: [dayTransactions[0]],
        nextCursor: null,
      }),
    );
    await user.click(
      within(alert).getByRole("button", { name: "重试当日明细" }),
    );
    await waitFor(() =>
      expect(within(activity).queryByRole("alert")).not.toBeInTheDocument(),
    );
  });

  it("blocks every Overview creation entry when the Ledger has no active Account", async () => {
    server.use(
      getGetFinanceOverviewMockHandler(overview),
      getListFinanceAccountsMockHandler(overview.accounts),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([{ code: "CNY", minorUnit: 2 }]),
      getListFinanceTransactionsMockHandler({ items: [], nextCursor: null }),
    );
    renderRoute(
      `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-17`,
    );
    const quickEntry = await screen.findByRole("region", {
      name: "快速记账",
    });
    expect(
      await within(quickEntry).findByText(/快速记账需要启用的 Account/),
    ).toBeVisible();
    expect(
      within(quickEntry).getByRole("link", {
        name: "新建或取消归档 Account",
      }),
    ).toHaveAttribute("href", expect.stringContaining("/finance/accounts"));
    expect(
      within(quickEntry).getByRole("button", {
        name: "其他 Transaction 操作",
      }),
    ).toBeDisabled();
    expect(
      await screen.findByRole("button", { name: "为此日期记账" }),
    ).toBeDisabled();
    expect(
      screen.queryByRole("form", { name: "快速记账" }),
    ).not.toBeInTheDocument();
  });

  it("preserves the Quick Entry draft when its last active Account becomes archived", async () => {
    const user = userEvent.setup();
    let archived = false;
    const account = { ...overview.accounts[0]!, status: "active" as const };
    server.use(
      getGetFinanceOverviewMockHandler(overview),
      getListFinanceAccountsMockHandler(() => [
        archived ? { ...account, status: "archived" } : account,
      ]),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([{ code: "CNY", minorUnit: 2 }]),
      getListFinanceTransactionsMockHandler({ items: [], nextCursor: null }),
    );
    const { queryClient } = renderRoute(
      `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-17`,
    );
    const form = await screen.findByRole("form", { name: "快速记账" });
    const amount = within(form).getByRole("textbox", { name: "金额" });
    await user.type(amount, "12.34");
    amount.focus();
    archived = true;
    await queryClient.invalidateQueries({
      queryKey: getListFinanceAccountsQueryKey(ledger.id),
    });
    expect(form).toBeInTheDocument();
    expect(amount).toHaveFocus();
    expect(amount).toHaveValue("12.34");
    await waitFor(() =>
      expect(
        within(form).getByRole("button", { name: "记录支出" }),
      ).toBeDisabled(),
    );
    expect(
      screen.getByRole("link", { name: "新建或取消归档 Account" }),
    ).toBeVisible();
    expect(screen.getByRole("button", { name: "为此日期记账" })).toBeDisabled();
  });

  it("keeps cached Quick Entry references and keyboard focus after an Accounts refetch failure", async () => {
    const user = userEvent.setup();
    const account = { ...overview.accounts[0]!, status: "active" as const };
    server.use(
      getGetFinanceOverviewMockHandler({ ...overview, accounts: [account] }),
      getListFinanceAccountsMockHandler([account]),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([{ code: "CNY", minorUnit: 2 }]),
      getListFinanceTransactionsMockHandler({ items: [], nextCursor: null }),
    );
    const { queryClient } = renderRoute(
      `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-17`,
    );
    const form = await screen.findByRole("form", { name: "快速记账" });
    const amount = within(form).getByRole("textbox", { name: "金额" });
    await user.type(amount, "12.34");
    amount.focus();
    server.use(getListFinanceAccountsMockHandler503());
    await queryClient.invalidateQueries({
      queryKey: getListFinanceAccountsQueryKey(ledger.id),
    });
    expect(form).toBeInTheDocument();
    expect(amount).toHaveValue("12.34");
    expect(amount).toHaveFocus();
    expect(await screen.findByText(/无法刷新快速记账所需数据/)).toBeVisible();
    expect(
      within(form).getByRole("button", { name: "记录支出" }),
    ).toBeDisabled();
    server.use(getListFinanceAccountsMockHandler([account]));
    await user.click(
      screen.getByRole("button", { name: "重试加载快速记账数据" }),
    );
    await waitFor(() =>
      expect(
        within(form).getByRole("button", { name: "记录支出" }),
      ).toBeEnabled(),
    );
    expect(amount).toHaveValue("12.34");
  });

  it("keeps the open transfer dialog through an Accounts refetch failure and retries only Accounts", async () => {
    const user = userEvent.setup();
    const first = { ...overview.accounts[0]!, status: "active" as const };
    const second = {
      ...first,
      id: "22222222-2222-4222-8222-222222222222",
      name: "Cash",
    };
    server.use(
      getGetFinanceOverviewMockHandler({
        ...overview,
        accounts: [first, second],
      }),
      getListFinanceAccountsMockHandler([first, second]),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([{ code: "CNY", minorUnit: 2 }]),
      getListFinanceTransactionsMockHandler({ items: [], nextCursor: null }),
    );
    const { queryClient } = renderRoute(
      `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-17`,
    );
    const menu = await screen.findByRole("button", {
      name: "其他 Transaction 操作",
    });
    await waitFor(() => expect(menu).toBeEnabled());
    await user.click(menu);
    await user.click(
      await screen.findByRole("menuitem", { name: "Internal Transfer" }),
    );
    const dialog = screen.getByRole("dialog", {
      name: "记录 Internal Transfer",
    });
    await user.selectOptions(
      within(dialog).getByRole("combobox", { name: "转入 Account" }),
      second.id,
    );
    await user.type(
      within(dialog).getByRole("textbox", { name: "金额" }),
      "25.00",
    );
    await user.type(
      within(dialog).getByRole("textbox", { name: "备注" }),
      "Keep Overview transfer draft",
    );
    server.use(getListFinanceAccountsMockHandler503());
    await queryClient.invalidateQueries({
      queryKey: getListFinanceAccountsQueryKey(ledger.id),
    });
    const retry = await within(dialog).findByRole("button", {
      name: "重试加载Account",
    });
    expect(
      within(dialog).getByRole("button", { name: "记录 Internal Transfer" }),
    ).toBeDisabled();
    expect(
      within(dialog).getByRole("combobox", { name: "转出 Account" }),
    ).toHaveValue(first.id);
    expect(
      within(dialog).getByRole("combobox", { name: "转入 Account" }),
    ).toHaveValue(second.id);
    expect(within(dialog).getByRole("textbox", { name: "金额" })).toHaveValue(
      "25.00",
    );
    expect(within(dialog).getByRole("textbox", { name: "备注" })).toHaveValue(
      "Keep Overview transfer draft",
    );
    server.use(getListFinanceAccountsMockHandler([first, second]));
    await user.click(retry);
    await waitFor(() =>
      expect(
        within(dialog).getByRole("button", { name: "记录 Internal Transfer" }),
      ).toBeEnabled(),
    );
    expect(within(dialog).getByRole("textbox", { name: "备注" })).toHaveValue(
      "Keep Overview transfer draft",
    );
  });

  it("starts secondary dialogs on the selected date and restores their menu invoker on cancellation", async () => {
    const user = userEvent.setup();
    const first = { ...overview.accounts[0]!, status: "active" as const };
    const second = {
      ...first,
      id: "22222222-2222-4222-8222-222222222222",
      name: "Cash",
    };
    server.use(
      getGetFinanceOverviewMockHandler(overview),
      getListFinanceAccountsMockHandler([first, second]),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([{ code: "CNY", minorUnit: 2 }]),
      getListFinanceTransactionsMockHandler({ items: [], nextCursor: null }),
    );
    renderRoute(
      `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-17`,
    );
    const menu = await screen.findByRole("button", {
      name: "其他 Transaction 操作",
    });
    await waitFor(() => expect(menu).toBeEnabled());
    await user.click(menu);
    await user.click(
      await screen.findByRole("menuitem", { name: "Internal Transfer" }),
    );
    const transfer = screen.getByRole("dialog", {
      name: "记录 Internal Transfer",
    });
    expect(within(transfer).getByLabelText("Transaction 日期")).toHaveValue(
      "2026-08-17",
    );
    await user.click(within(transfer).getByRole("button", { name: "取消" }));
    await waitFor(() => expect(menu).toHaveFocus());
    await user.click(
      await screen.findByRole("button", { name: "其他 Transaction 操作" }),
    );
    await user.click(
      await screen.findByRole("menuitem", { name: "Balance Adjustment" }),
    );
    const adjustment = screen.getByRole("dialog", {
      name: /Balance Adjustment/i,
    });
    expect(within(adjustment).getByLabelText("Transaction 日期")).toHaveValue(
      "2026-08-17",
    );
    await user.click(within(adjustment).getByRole("button", { name: "取消" }));
    await waitFor(() => expect(menu).toHaveFocus());
  });

  it("keeps counts authoritative for no-change Adjustment and suppresses them for a created Adjustment", async () => {
    const user = userEvent.setup();
    const account = { ...overview.accounts[0]!, status: "active" as const };
    const adjustment = {
      ...dayTransactions[3],
      account: {
        id: account.id,
        name: account.name,
        status: "active" as const,
      },
      correctionDelta: { amount: "5.00", currency: "CNY" },
      transactionDate: "2026-08-17",
    } satisfies TransactionHistoryPageResponse["items"][number];
    let created = false;
    let requests = 0;
    let releaseRefresh!: () => void;
    const deferred = new Promise<void>((resolve) => {
      releaseRefresh = resolve;
    });
    server.use(
      getListFinanceAccountsMockHandler([account]),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([{ code: "CNY", minorUnit: 2 }]),
      getListFinanceTransactionsMockHandler(() => ({
        items: created ? [adjustment] : [],
        nextCursor: null,
      })),
      http.get("*/api/finance/ledgers/:ledgerId/overview", async () => {
        requests += 1;
        if (requests > 1) await deferred;
        return HttpResponse.json({
          ...overview,
          accounts: [account],
          days: created
            ? [
                {
                  ...overview.days[0]!,
                  date: "2026-08-17",
                  transactionCountByKind: {
                    balanceAdjustment: 1,
                    expense: 0,
                    income: 0,
                    internalTransfer: 0,
                  },
                },
              ]
            : [],
        });
      }),
      http.get(
        "*/api/finance/ledgers/:ledgerId/accounts/:accountId/balance-adjustment-context",
        ({ request }) =>
          HttpResponse.json({
            account: { id: account.id, name: account.name, status: "active" },
            accountNature: "asset",
            derivedComparisonBalance: { amount: "20.00", currency: "CNY" },
            transactionDate:
              new URL(request.url).searchParams.get("transactionDate") ?? "",
          } satisfies BalanceAdjustmentContextResponse),
      ),
      adjustmentCreateHandler(async ({ request }) => {
        const body = (await request.json()) as {
          targetBalance: { amount: string };
        };
        if (body.targetBalance.amount === "20.00")
          return HttpResponse.json({
            outcome: "noChange",
            transaction: null,
          } satisfies AdjustmentFixtureResult);
        created = true;
        return HttpResponse.json({
          outcome: "created",
          transaction: adjustment,
        } satisfies AdjustmentFixtureResult);
      }),
    );
    renderRoute(
      `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-17`,
    );
    const openAdjustment = async () => {
      const menu = await screen.findByRole("button", {
        name: "其他 Transaction 操作",
      });
      await waitFor(() => expect(menu).toBeEnabled());
      await user.click(menu);
      await user.click(
        await screen.findByRole("menuitem", { name: "Balance Adjustment" }),
      );
      const dialog = screen.getByRole("dialog", {
        name: "记录 Balance Adjustment",
      });
      await within(dialog).findByText("20.00 CNY");
      return dialog;
    };
    let dialog = await openAdjustment();
    await user.type(
      within(dialog).getByRole("textbox", { name: "目标余额" }),
      "20.00",
    );
    await user.click(
      within(dialog).getByRole("button", { name: "记录 Balance Adjustment" }),
    );
    const announcement = await screen.findByRole("status", {
      name: "Finance Overview 状态通知",
    });
    await waitFor(() =>
      expect(announcement).toHaveTextContent(
        "余额已与目标一致，未创建 Balance Adjustment。",
      ),
    );
    expect(announcement).not.toHaveTextContent("已记录");
    expect(announcement).not.toHaveTextContent("Transaction");
    expect(announcement).toHaveAttribute("lang", "zh-CN");
    expect(
      within(announcement).getByText("Balance Adjustment"),
    ).toHaveAttribute("lang", "en");
    expect(requests).toBe(1);
    expect(
      screen.getByRole("button", { name: /2026-08-17.*无 Transaction/ }),
    ).toBeVisible();

    dialog = await openAdjustment();
    await user.type(
      within(dialog).getByRole("textbox", { name: "目标余额" }),
      "25.00",
    );
    await user.click(
      within(dialog).getByRole("button", { name: "记录 Balance Adjustment" }),
    );
    await waitFor(() =>
      expect(announcement).toHaveTextContent("已记录 Balance Adjustment。"),
    );
    await waitFor(() => expect(requests).toBe(2));
    expect(
      screen.getByRole("button", { name: /2026-08-17.*正在更新活动/ }),
    ).toBeVisible();
    expect(screen.getByRole("region", { name: "当日明细" })).toHaveTextContent(
      "正在更新当日 Transaction 计数…",
    );
    releaseRefresh();
    expect(
      await screen.findByRole("button", {
        name: /2026-08-17.*1 笔 Transaction.*Balance Adjustment/,
      }),
    ).toBeVisible();
  });

  it("explains why Internal Transfer is unavailable without a same-currency Account pair", async () => {
    const user = userEvent.setup();
    const first = { ...overview.accounts[0]!, status: "active" as const };
    const second = {
      ...first,
      id: "22222222-2222-4222-8222-222222222222",
      name: "USD Cash",
      currency: "USD" as const,
      currentBalance: { amount: "0.00", currency: "USD" as const },
      openingBalance: { amount: "0.00", currency: "USD" as const },
    };
    server.use(
      getGetFinanceOverviewMockHandler({
        ...overview,
        accounts: [first, second],
      }),
      getListFinanceAccountsMockHandler([first, second]),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([
        { code: "CNY", minorUnit: 2 },
        { code: "USD", minorUnit: 2 },
      ]),
      getListFinanceTransactionsMockHandler({ items: [], nextCursor: null }),
    );
    renderRoute(
      `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-17`,
    );
    const menu = await screen.findByRole("button", {
      name: "其他 Transaction 操作",
    });
    await waitFor(() => expect(menu).toBeEnabled());
    await user.click(menu);
    expect(
      await screen.findByRole("menuitem", { name: "Internal Transfer" }),
    ).toHaveAttribute("aria-disabled", "true");
    expect(
      screen.getByText(/两个不同的启用 Account，且币种相同/),
    ).toBeVisible();
    expect(
      screen.getByRole("link", {
        name: "管理用于 Internal Transfer 的 Accounts",
      }),
    ).toHaveAttribute(
      "href",
      `/finance/accounts?ledger=${ledger.id}&month=2026-08&date=2026-08-17`,
    );
  });

  it("keeps Internal Transfer available when only Categories fail to load", async () => {
    const user = userEvent.setup();
    const source = { ...overview.accounts[0]!, status: "active" as const };
    const destination = {
      ...source,
      id: "22222222-2222-4222-8222-222222222222",
      name: "Cash",
    };
    const transfer = {
      destinationAccount: {
        id: destination.id,
        name: destination.name,
        status: "active" as const,
      },
      destinationAmount: { amount: "25.00", currency: "CNY" as const },
      id: "99999999-9999-4999-8999-999999999997",
      kind: "internalTransfer",
      ledgerId: ledger.id,
      note: "Category-independent transfer",
      sourceAccount: {
        id: source.id,
        name: source.name,
        status: "active" as const,
      },
      sourceAmount: { amount: "25.00", currency: "CNY" as const },
      transactionDate: "2026-08-17",
    } satisfies TransactionHistoryPageResponse["items"][number];
    let submittedBody: unknown;
    server.use(
      getGetFinanceOverviewMockHandler({
        ...overview,
        accounts: [source, destination],
      }),
      getListFinanceAccountsMockHandler([source, destination]),
      getListFinanceCategoriesMockHandler503(),
      getListFinanceCurrenciesMockHandler([{ code: "CNY", minorUnit: 2 }]),
      getListFinanceTransactionsMockHandler({ items: [], nextCursor: null }),
      transactionCreateHandler(async ({ request }) => {
        submittedBody = await request.json();
        return HttpResponse.json(transfer, { status: 201 });
      }),
    );
    renderRoute(
      `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-17`,
    );
    expect(
      await screen.findByText("无法加载快速记账所需数据，请重试。"),
    ).toBeVisible();
    const menu = screen.getByRole("button", { name: "其他 Transaction 操作" });
    await waitFor(() => expect(menu).toBeEnabled());
    await user.click(menu);
    const transferItem = await screen.findByRole("menuitem", {
      name: "Internal Transfer",
    });
    expect(transferItem).not.toHaveAttribute("aria-disabled", "true");
    await user.click(transferItem);
    const dialog = await screen.findByRole("dialog", {
      name: "记录 Internal Transfer",
    });
    await user.selectOptions(
      within(dialog).getByRole("combobox", { name: "转入 Account" }),
      destination.id,
    );
    await user.type(
      within(dialog).getByRole("textbox", { name: "金额" }),
      "25.00",
    );
    await user.type(
      within(dialog).getByRole("textbox", { name: "备注" }),
      "Category-independent transfer",
    );
    await user.click(
      within(dialog).getByRole("button", { name: "记录 Internal Transfer" }),
    );
    await waitFor(() =>
      expect(submittedBody).toEqual({
        amount: { amount: "25.00", currency: "CNY" },
        destinationAccountId: destination.id,
        kind: "internalTransfer",
        note: "Category-independent transfer",
        sourceAccountId: source.id,
        transactionDate: "2026-08-17",
      }),
    );
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "记录 Internal Transfer" }),
      ).not.toBeInTheDocument(),
    );
    expect(
      screen.getByText("无法加载快速记账所需数据，请重试。"),
    ).toBeVisible();
  });

  it("auto-recovers a failed transfer conflict refresh from Overview and allows explicit replacement", async () => {
    const user = userEvent.setup();
    const source = {
      ...overview.accounts[0]!,
      name: "Cash",
      status: "active" as const,
    };
    const destination = {
      ...source,
      id: "22222222-2222-4222-8222-222222222222",
      name: "Savings",
    };
    const alternateDestination = {
      ...source,
      id: "22222222-2222-4222-8222-222222222223",
      name: "Reserve",
    };
    let mode: "initial" | "failRefresh" | "archivedDestination" = "initial";
    let postRequests = 0;
    let submittedBody: unknown;
    const transfer = {
      destinationAccount: {
        id: alternateDestination.id,
        name: alternateDestination.name,
        status: "active" as const,
      },
      destinationAmount: { amount: "25.00", currency: "CNY" as const },
      id: "99999999-9999-4999-8999-999999999987",
      kind: "internalTransfer",
      ledgerId: ledger.id,
      note: "Overview auto recovery draft",
      sourceAccount: {
        id: source.id,
        name: source.name,
        status: "active" as const,
      },
      sourceAmount: { amount: "25.00", currency: "CNY" as const },
      transactionDate: "2026-08-17",
    } satisfies TransactionHistoryPageResponse["items"][number];
    server.use(
      getGetFinanceOverviewMockHandler({
        ...overview,
        accounts: [source, destination, alternateDestination],
      }),
      http.get("*/api/finance/ledgers/:ledgerId/accounts", () => {
        if (mode === "failRefresh")
          return HttpResponse.json({ detail: "Unavailable" }, { status: 503 });
        return HttpResponse.json(
          mode === "archivedDestination"
            ? [
                source,
                { ...destination, status: "archived" as const },
                alternateDestination,
              ]
            : [source, destination, alternateDestination],
        );
      }),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([{ code: "CNY", minorUnit: 2 }]),
      getListFinanceTransactionsMockHandler({ items: [], nextCursor: null }),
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
    renderRoute(
      `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-17`,
    );
    const menu = await screen.findByRole("button", {
      name: "其他 Transaction 操作",
    });
    await waitFor(() => expect(menu).toBeEnabled());
    await user.click(menu);
    await user.click(
      await screen.findByRole("menuitem", { name: "Internal Transfer" }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "记录 Internal Transfer",
    });
    const destinationChoice = within(dialog).getByRole("combobox", {
      name: "转入 Account",
    });
    await user.selectOptions(destinationChoice, destination.id);
    await user.type(
      within(dialog).getByRole("textbox", { name: "金额" }),
      "25.00",
    );
    await user.type(
      within(dialog).getByRole("textbox", { name: "备注" }),
      "Overview auto recovery draft",
    );
    const submit = within(dialog).getByRole("button", {
      name: "记录 Internal Transfer",
    });
    await user.click(submit);
    await within(dialog).findByRole("button", { name: "重试加载Account" });

    mode = "archivedDestination";
    expect(postRequests).toBe(1);
    act(() => window.dispatchEvent(new Event("visibilitychange")));
    const message =
      "所选转入 Account Savings（已归档） 已不可用。请选择其他兼容的启用转入 Account；其他输入已保留。";
    await waitFor(() =>
      expect(destinationChoice).toHaveAccessibleErrorMessage(message),
    );
    await waitFor(() => expect(destinationChoice).toHaveFocus());
    expect(destinationChoice).toHaveValue(destination.id);
    expect(
      within(destinationChoice).getByRole("option", {
        name: `Savings（已归档）（Account ID ${destination.id}）（不可用）`,
      }),
    ).toBeDisabled();
    expect(submit).toBeEnabled();
    await user.click(submit);
    expect(postRequests).toBe(1);
    await user.selectOptions(destinationChoice, alternateDestination.id);
    await waitFor(() =>
      expect(destinationChoice).not.toHaveAttribute("aria-invalid", "true"),
    );
    await user.click(submit);
    await waitFor(() =>
      expect(submittedBody).toEqual({
        amount: { amount: "25.00", currency: "CNY" },
        destinationAccountId: alternateDestination.id,
        kind: "internalTransfer",
        note: "Overview auto recovery draft",
        sourceAccountId: source.id,
        transactionDate: "2026-08-17",
      }),
    );
    expect(postRequests).toBe(2);
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "记录 Internal Transfer" }),
      ).not.toBeInTheDocument(),
    );
  });

  it("announces a recorded Internal Transfer with a localized catalog message", async () => {
    const user = userEvent.setup();
    const source = {
      ...overview.accounts[0]!,
      status: "active" as const,
      currentBalance: { amount: "20.00", currency: "CNY" as const },
    };
    const destination = {
      ...source,
      id: "22222222-2222-4222-8222-222222222222",
      name: "Cash",
      currentBalance: { amount: "5.00", currency: "CNY" as const },
    };
    const transfer = {
      destinationAccount: {
        id: destination.id,
        name: destination.name,
        status: "active" as const,
      },
      destinationAmount: { amount: "25.00", currency: "CNY" as const },
      id: "99999999-9999-4999-8999-999999999998",
      kind: "internalTransfer",
      ledgerId: ledger.id,
      note: null,
      sourceAccount: {
        id: source.id,
        name: source.name,
        status: "active" as const,
      },
      sourceAmount: { amount: "25.00", currency: "CNY" as const },
      transactionDate: "2026-08-17",
    } satisfies TransactionHistoryPageResponse["items"][number];
    server.use(
      getGetFinanceOverviewMockHandler({
        ...overview,
        accounts: [source, destination],
      }),
      getListFinanceAccountsMockHandler([source, destination]),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([{ code: "CNY", minorUnit: 2 }]),
      getListFinanceTransactionsMockHandler({ items: [], nextCursor: null }),
      transactionCreateHandler(() =>
        HttpResponse.json(transfer, { status: 201 }),
      ),
    );
    renderRoute(
      `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-17`,
    );
    const menu = await screen.findByRole("button", {
      name: "其他 Transaction 操作",
    });
    await waitFor(() => expect(menu).toBeEnabled());
    await user.click(menu);
    await user.click(
      await screen.findByRole("menuitem", { name: "Internal Transfer" }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "记录 Internal Transfer",
    });
    expect(within(dialog).getByLabelText("Transaction 日期")).toHaveValue(
      "2026-08-17",
    );
    await user.selectOptions(
      within(dialog).getByRole("combobox", { name: "转入 Account" }),
      destination.id,
    );
    await user.type(
      within(dialog).getByRole("textbox", { name: "金额" }),
      "25.00",
    );
    await user.click(
      within(dialog).getByRole("button", { name: "记录 Internal Transfer" }),
    );
    const announcement = await screen.findByRole("status", {
      name: "Finance Overview 状态通知",
    });
    await waitFor(() =>
      expect(announcement).toHaveTextContent("已记录 Internal Transfer。"),
    );
    expect(announcement).toHaveAttribute("lang", "zh-CN");
    expect(within(announcement).getByText("Internal Transfer")).toHaveAttribute(
      "lang",
      "en",
    );
  });

  it("clamps month navigation, updates URL history, and hides the old month while the next request is pending", async () => {
    const user = userEvent.setup();
    let releaseFebruary!: () => void;
    const February = new Promise<void>((resolve) => {
      releaseFebruary = resolve;
    });
    server.use(
      getGetFinanceOverviewMockHandler(async ({ request }) => {
        const month = new URL(request.url).searchParams.get("month");
        if (month === "2026-02") {
          await February;
          return { ...overview, days: [], month: "2026-02" };
        }
        return { ...overview, days: [], month: month ?? "2026-08" };
      }),
    );
    const { router } = renderRoute(
      `/finance/overview?ledger=${ledger.id}&month=2026-01&date=2026-01-31`,
    );
    expect(
      await screen.findByRole("region", { name: "当前资产与负债" }),
    ).toBeVisible();
    await user.click(screen.getByRole("button", { name: "下个月" }));
    expect(router.state.location.search).toBe(
      `?ledger=${ledger.id}&month=2026-02&date=2026-02-28`,
    );
    expect(screen.getByLabelText("所选月份 2026-02")).toBeVisible();
    expect(
      screen.getByRole("status", { name: "正在加载 Finance Overview" }),
    ).toBeVisible();
    expect(screen.getByLabelText("所选月份 2026-02")).toBeVisible();
    expect(
      screen.getByRole("region", { name: "当前资产与负债" }),
    ).not.toHaveTextContent("123,456,789,012,345.67");
    expect(
      screen.getByRole("region", { name: "月度收支" }),
    ).not.toHaveTextContent("100.00");

    releaseFebruary();
    expect(
      await screen.findByRole("grid", { name: "2026年2月记账日历" }),
    ).toBeVisible();
    expect(
      screen.getByRole("button", { name: /2026-02-28.*已选/ }),
    ).toHaveFocus();

    await router.navigate(-1);
    expect(
      await screen.findByRole("grid", { name: "2026年1月记账日历" }),
    ).toBeVisible();
    expect(router.state.location.search).toBe(
      `?ledger=${ledger.id}&month=2026-01&date=2026-01-31`,
    );
    await router.navigate(1);
    expect(
      await screen.findByRole("grid", { name: "2026年2月记账日历" }),
    ).toBeVisible();
    expect(router.state.location.search).toBe(
      `?ledger=${ledger.id}&month=2026-02&date=2026-02-28`,
    );
  });

  it("keeps an invalidated month's cached Calendar counts suppressed across month remount", async () => {
    const user = userEvent.setup();
    let augustRequests = 0;
    let releaseAugust!: () => void;
    const deferred = new Promise<void>((resolve) => {
      releaseAugust = resolve;
    });
    server.use(
      getGetFinanceOverviewMockHandler(async ({ request }) => {
        const month = new URL(request.url).searchParams.get("month");
        if (month === "2026-09")
          return { ...overview, month: "2026-09", days: [] };
        augustRequests += 1;
        if (augustRequests > 1) await deferred;
        return {
          ...overview,
          days:
            augustRequests > 1
              ? [
                  {
                    ...overview.days[0]!,
                    transactionCount: 2,
                    transactionCountByKind: {
                      balanceAdjustment: 0,
                      expense: 0,
                      income: 0,
                      internalTransfer: 2,
                    },
                  },
                ]
              : overview.days,
        };
      }),
    );
    const { queryClient } = renderRoute(
      `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-16`,
    );
    await screen.findByRole("button", { name: /2026-08-16.*1 笔 Transaction/ });
    await queryClient.invalidateQueries({
      queryKey: getGetFinanceOverviewQueryKey(ledger.id, { month: "2026-08" }),
      refetchType: "none",
    });
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: /2026-08-16.*正在更新活动/ }),
      ).toBeVisible(),
    );
    await user.click(screen.getByRole("button", { name: "下个月" }));
    await screen.findByRole("grid", { name: "2026年9月记账日历" });
    await user.click(screen.getByRole("button", { name: "上个月" }));
    await waitFor(() => expect(augustRequests).toBe(2));
    const day = screen.getByRole("button", {
      name: /2026-08-16.*正在更新活动/,
    });
    expect(day).toBeVisible();
    expect(day).not.toHaveAccessibleName(/1 笔 Transaction/);
    releaseAugust();
    await waitFor(() => expect(day).toHaveAccessibleName(/2 笔 Transaction/));
  });

  it("preserves month and date while switching to the new Ledger's Overview data", async () => {
    const user = userEvent.setup();
    const otherLedger = {
      id: "b9aa59ad-aa6b-49f5-9f4c-8ed071ea3f74",
      name: "Team fund",
    };
    server.use(getListFinanceLedgersMockHandler([ledger, otherLedger]));
    server.use(
      getGetFinanceOverviewMockHandler(({ request }) => {
        if (request.url.includes(otherLedger.id)) {
          return {
            ...overview,
            accounts: [],
            days: [],
            financialPositionByCurrency: [],
            ledger: otherLedger,
            monthSummaryByCurrency: [],
          };
        }
        return overview;
      }),
    );
    const { router } = renderRoute(
      `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-16`,
    );
    expect(
      await screen.findByRole("region", { name: "当前资产与负债" }),
    ).toHaveTextContent("123,456,789,012,345.67");
    await user.click(screen.getByRole("button", { name: "Personal" }));
    await user.click(
      await screen.findByRole("menuitem", { name: "Team fund" }),
    );
    expect(router.state.location.search).toBe(
      `?ledger=${otherLedger.id}&month=2026-08&date=2026-08-16`,
    );
    expect(
      await screen.findByRole("region", { name: "当前资产与负债" }),
    ).toHaveTextContent("尚无 Account 余额");
    expect(
      screen.queryByRole("cell", {
        name: "123,456,789,012,345.67 CNY",
      }),
    ).not.toBeInTheDocument();
  });

  it("keeps Calendar focus separate from selection while exposing activity and instructions", async () => {
    const user = userEvent.setup();
    const account = { ...overview.accounts[0]!, status: "active" as const };
    server.use(
      getGetFinanceOverviewMockHandler({ ...overview, accounts: [account] }),
      getListFinanceAccountsMockHandler([account]),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([{ code: "CNY", minorUnit: 2 }]),
      getListFinanceTransactionsMockHandler({ items: [], nextCursor: null }),
    );
    const { router } = renderRoute(
      `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-16`,
    );
    const form = await screen.findByRole("form", { name: "快速记账" });
    const amount = within(form).getByRole("textbox", { name: "金额" });
    await user.type(amount, "12.34");
    const calendar = await screen.findByRole("grid", {
      name: "2026年8月记账日历",
    });
    expect(
      screen.getByRole("region", { name: "记账日历" }),
    ).toBeInTheDocument();
    expect(
      screen.getAllByRole("group", { name: "Overview 月份导航" }),
    ).toHaveLength(1);
    expect(
      screen.getByRole("link", { name: "查看本月流水" }),
    ).toBeInTheDocument();
    expect(calendar).toHaveAttribute(
      "aria-describedby",
      expect.stringContaining("calendar-instructions"),
    );
    expect(screen.getByText(/使用方向键在本月内移动焦点/)).toBeInTheDocument();
    expect(within(calendar).getAllByRole("button")).toHaveLength(31);
    expect(
      within(calendar)
        .getAllByRole("button")
        .filter((button) => button.getAttribute("tabindex") === "0"),
    ).toHaveLength(1);
    expect(
      within(calendar).getAllByRole("button", { pressed: true }),
    ).toHaveLength(1);
    const selected = within(calendar).getByRole("button", {
      name: /2026-08-16.*已选.*1 笔 Transaction.*Internal Transfer.*CNY/,
    });
    expect(selected).toHaveAttribute("tabindex", "0");
    selected.focus();
    await user.keyboard("{ArrowRight}");
    expect(
      within(calendar).getByRole("button", { name: /2026-08-17/ }),
    ).toHaveFocus();
    expect(router.state.location.search).toContain("date=2026-08-16");
    await user.keyboard("{End}");
    expect(
      within(calendar).getByRole("button", { name: /2026-08-22/ }),
    ).toHaveFocus();
    await user.keyboard(" ");
    await waitFor(() =>
      expect(router.state.location.search).toContain("date=2026-08-22"),
    );
    expect(
      within(calendar).getByRole("button", { name: /2026-08-22.*已选/ }),
    ).toHaveAttribute("aria-pressed", "true");
    expect(amount).toHaveValue("12.34");
    expect(amount).toHaveAccessibleDescription(/2026年8月22日/);
    await user.keyboard("{ArrowLeft}{Home}");
    expect(
      within(calendar).getByRole("button", { name: /2026-08-16/ }),
    ).toHaveFocus();
    expect(router.state.location.search).toContain("date=2026-08-22");
    await user.keyboard("{Enter}");
    await waitFor(() =>
      expect(router.state.location.search).toContain("date=2026-08-16"),
    );
    expect(amount).toHaveAccessibleDescription(/2026年8月16日/);
    const lastDay = within(calendar).getByRole("button", {
      name: /2026-08-31/,
    });
    lastDay.focus();
    await user.keyboard("{ArrowRight}");
    expect(lastDay).toHaveFocus();
    expect(router.state.location.search).toContain("date=2026-08-16");
    expect(amount).toHaveValue("12.34");
  });

  it("distinguishes today from the selected Calendar date in text", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 7, 15, 12));
    try {
      server.use(getGetFinanceOverviewMockHandler(overview));
      renderRoute(
        `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-16`,
      );
      const calendar = await screen.findByRole("grid", {
        name: "2026年8月记账日历",
      });
      const today = await within(calendar).findByRole("button", {
        name: /2026-08-15.*今天/,
      });
      expect(today).toHaveAttribute("aria-current", "date");
      expect(today).toHaveAccessibleName(/无 Transaction/);
      expect(today).not.toHaveAccessibleName(/已选/);
      expect(today).toHaveTextContent("今天");
      const selected = within(calendar).getByRole("button", {
        name: /2026-08-16.*已选/,
      });
      expect(selected).not.toHaveAttribute("aria-current");
      expect(selected).not.toHaveAccessibleName(/今天/);
      expect(selected).toHaveTextContent("已选");
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps a focused Calendar day mounted and operable during a same-month background refresh", async () => {
    const user = userEvent.setup();
    let requestCount = 0;
    let releaseRefresh!: () => void;
    const pendingRefresh = new Promise<void>((resolve) => {
      releaseRefresh = resolve;
    });
    server.use(
      getGetFinanceOverviewMockHandler(async () => {
        requestCount += 1;
        if (requestCount > 1) await pendingRefresh;
        return overview;
      }),
    );
    const { queryClient, router } = renderRoute(
      `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-16`,
    );
    const calendar = await screen.findByRole("grid", {
      name: "2026年8月记账日历",
    });
    within(calendar)
      .getByRole("button", { name: /2026-08-16.*已选/ })
      .focus();
    await user.keyboard("{ArrowRight}");
    const focusedDay = within(calendar).getByRole("button", {
      name: /2026-08-17/,
    });
    expect(focusedDay).toHaveFocus();

    const refresh = queryClient.invalidateQueries({
      queryKey: getGetFinanceOverviewQueryKey(ledger.id, { month: "2026-08" }),
    });
    await waitFor(() => expect(requestCount).toBe(2));
    expect(screen.getByText("正在刷新 Overview…")).toBeVisible();
    expect(calendar).toBeInTheDocument();
    expect(focusedDay).toHaveFocus();
    expect(focusedDay).toHaveAccessibleName(/正在更新活动/);
    expect(focusedDay).not.toHaveAccessibleName(/1 笔 Transaction/);
    expect(screen.getByRole("region", { name: "当日明细" })).toHaveTextContent(
      "正在更新当日 Transaction 计数…",
    );
    expect(router.state.location.search).toContain("date=2026-08-16");

    releaseRefresh();
    await refresh;
    expect(focusedDay).toHaveFocus();
    await waitFor(() =>
      expect(focusedDay).toHaveAccessibleName(/无 Transaction/),
    );
    await user.keyboard("{Enter}");
    await waitFor(() =>
      expect(router.state.location.search).toContain("date=2026-08-17"),
    );
  });

  it("suppresses cached counts and amounts while the exact Overview refresh is paused", async () => {
    const activity = overview.days[0]!;
    server.use(
      getGetFinanceOverviewMockHandler({
        ...overview,
        days: [
          {
            ...activity,
            activityByCurrency: [
              {
                currency: "CNY",
                expense: { amount: "35.80", currency: "CNY" },
                income: { amount: "0.00", currency: "CNY" },
                net: { amount: "-35.80", currency: "CNY" },
                transactionCount: 1,
              },
            ],
            transactionCount: 1,
            transactionCountByKind: {
              balanceAdjustment: 0,
              expense: 1,
              income: 0,
              internalTransfer: 0,
            },
          },
        ],
      }),
    );
    const { queryClient } = renderRoute(
      `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-16`,
    );
    const day = await screen.findByRole("button", {
      name: /2026-08-16.*1 笔 Transaction.*支出.*净额 -35\.80 CNY/,
    });
    expect(day).toHaveTextContent("-35.80 CNY");
    day.focus();
    try {
      onlineManager.setOnline(false);
      const refresh = queryClient.invalidateQueries({
        queryKey: getGetFinanceOverviewQueryKey(ledger.id, {
          month: "2026-08",
        }),
      });
      await waitFor(() => expect(day).toHaveAccessibleName(/正在更新活动/));
      expect(day).toHaveFocus();
      expect(day).not.toHaveTextContent("-35.80 CNY");
      expect(day).not.toHaveAccessibleName(/净额/);
      expect(
        screen.getByRole("region", { name: "当日明细" }),
      ).toHaveTextContent("正在更新当日 Transaction 计数…");
      onlineManager.setOnline(true);
      await refresh;
      await waitFor(() => expect(day).toHaveAccessibleName(/1 笔 Transaction/));
      expect(day).toHaveTextContent("-35.80 CNY");
    } finally {
      onlineManager.setOnline(true);
    }
  });

  it("keeps cached Overview, a Quick Entry draft, and selected-day actions through deferred and failed refresh", async () => {
    const user = userEvent.setup();
    let requests = 0;
    let releaseRefresh!: () => void;
    const deferred = new Promise<void>((resolve) => {
      releaseRefresh = resolve;
    });
    const account = { ...overview.accounts[0]!, status: "active" as const };
    server.use(
      getListFinanceAccountsMockHandler([account]),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([{ code: "CNY", minorUnit: 2 }]),
      getListFinanceTransactionsMockHandler({
        items: [dayTransactions[0]],
        nextCursor: null,
      }),
      http.get("*/api/finance/ledgers/:ledgerId/overview", async () => {
        requests += 1;
        if (requests === 1)
          return HttpResponse.json({
            ...overview,
            accounts: [account],
          });
        await deferred;
        return HttpResponse.json(
          { type: "about:blank", title: "Unavailable", status: 503 },
          { status: 503 },
        );
      }),
    );
    const { queryClient } = renderRoute(
      `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-16`,
    );
    const form = await screen.findByRole("form", { name: "快速记账" });
    const amount = within(form).getByRole("textbox", { name: "金额" });
    await user.type(amount, "12.34");
    amount.focus();
    const day = await screen.findByRole("region", {
      name: "当日明细",
    });
    const edit = await within(day).findByRole("button", {
      name: /编辑：收入.*aaaaaaa1/,
    });
    const refresh = queryClient.invalidateQueries({
      queryKey: getGetFinanceOverviewQueryKey(ledger.id, { month: "2026-08" }),
    });
    await waitFor(() => expect(requests).toBe(2));
    expect(form).toBeInTheDocument();
    expect(amount).toHaveValue("12.34");
    expect(amount).toHaveFocus();
    expect(day).toBeInTheDocument();
    expect(edit).toBeInTheDocument();
    expect(
      screen.getByRole("region", { name: "当前资产与负债" }),
    ).toBeVisible();
    edit.focus();
    releaseRefresh();
    await refresh;
    await screen.findByRole("alert", { name: "Finance Overview 错误" });
    expect(edit).toHaveFocus();
    expect(day).toBeInTheDocument();
    expect(form).toBeInTheDocument();
    expect(amount).toHaveValue("12.34");
    expect(
      screen.getByRole("region", { name: "当前资产与负债" }),
    ).toBeVisible();
    await user.click(
      within(day).getByRole("button", { name: /删除：收入.*aaaaaaa1/ }),
    );
    const dialog = screen.getByRole("alertdialog", {
      name: "删除 Transaction？",
    });
    expect(dialog).toBeVisible();
    await queryClient.invalidateQueries({
      queryKey: getGetFinanceOverviewQueryKey(ledger.id, { month: "2026-08" }),
    });
    expect(dialog).toBeVisible();
  });

  it("keeps cached Overview and a Quick Entry draft when a missing Adjustment is reconciled", async () => {
    const user = userEvent.setup();
    let missing = false;
    let overviewRequests = 0;
    let releaseRefresh!: () => void;
    const deferred = new Promise<void>((resolve) => {
      releaseRefresh = resolve;
    });
    const account = { ...overview.accounts[0]!, status: "active" as const };
    const adjustment = {
      ...dayTransactions[3],
      account: {
        id: account.id,
        name: account.name,
        status: "active" as const,
      },
    } satisfies TransactionHistoryPageResponse["items"][number];
    server.use(
      getListFinanceAccountsMockHandler([account]),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([{ code: "CNY", minorUnit: 2 }]),
      getListFinanceTransactionsMockHandler(() => ({
        items: missing ? [] : [adjustment],
        nextCursor: null,
      })),
      http.get("*/api/finance/ledgers/:ledgerId/overview", async () => {
        overviewRequests += 1;
        if (overviewRequests === 2) {
          await deferred;
          return HttpResponse.json(
            { type: "about:blank", title: "Unavailable", status: 503 },
            { status: 503 },
          );
        }
        return HttpResponse.json({
          ...overview,
          accounts: [account],
          days: missing
            ? []
            : [
                {
                  ...overview.days[0]!,
                  transactionCountByKind: {
                    balanceAdjustment: 1,
                    expense: 0,
                    income: 0,
                    internalTransfer: 0,
                  },
                },
              ],
        });
      }),
      http.get(
        "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
        () => {
          missing = true;
          return HttpResponse.json(
            {
              type: "about:blank",
              title: "Not Found",
              status: 404,
              code: "finance_transaction_not_found",
            },
            { status: 404 },
          );
        },
      ),
    );
    renderRoute(
      `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-16`,
    );
    const form = await screen.findByRole("form", { name: "快速记账" });
    const amount = within(form).getByRole("textbox", { name: "金额" });
    await user.type(amount, "9.99");
    await user.click(
      await screen.findByRole("button", {
        name: /编辑：Balance Adjustment.*aaaaaaa4/,
      }),
    );
    const unavailable = await screen.findByText(/不可用，可能已被移除/);
    const liveRegion = unavailable.closest<HTMLElement>("[aria-live='polite']");
    expect(liveRegion).toHaveTextContent(
      "此 Transaction 不可用，可能已被移除。",
    );
    expect(within(liveRegion!).getByText("Transaction")).toHaveAttribute(
      "lang",
      "en",
    );
    await waitFor(() => expect(overviewRequests).toBe(2));
    expect(
      screen.getByRole("grid", { name: "2026年8月记账日历" }),
    ).toBeInTheDocument();
    expect(form).toBeInTheDocument();
    expect(amount).toHaveValue("9.99");
    expect(
      screen.getByRole("button", { name: /2026-08-16.*正在更新活动/ }),
    ).toBeVisible();
    releaseRefresh();
    await screen.findByRole("alert", { name: "Finance Overview 错误" });
    expect(
      screen.getByRole("button", {
        name: /2026-08-16.*活动计数不可用/,
      }),
    ).toBeVisible();
    expect(amount).toHaveValue("9.99");
    await user.click(screen.getByRole("button", { name: "重试 Overview" }));
    expect(
      await screen.findByRole("button", {
        name: /2026-08-16.*无 Transaction/,
      }),
    ).toBeVisible();
  });

  it.each(["updated", "removed"] as const)(
    "suppresses Calendar counts through a %s Balance Adjustment replacement",
    async (outcome) => {
      const user = userEvent.setup();
      const account = { ...overview.accounts[0]!, status: "active" as const };
      const original = {
        ...dayTransactions[3],
        account: {
          id: account.id,
          name: account.name,
          status: "active" as const,
        },
      } satisfies TransactionHistoryPageResponse["items"][number];
      const updated = {
        ...original,
        correctionDelta: { amount: "2.00", currency: "CNY" as const },
      };
      let replaced = false;
      let requests = 0;
      let releaseRefresh!: () => void;
      const deferred = new Promise<void>((resolve) => {
        releaseRefresh = resolve;
      });
      server.use(
        getListFinanceAccountsMockHandler([account]),
        getListFinanceCategoriesMockHandler([]),
        getListFinanceCurrenciesMockHandler([{ code: "CNY", minorUnit: 2 }]),
        getListFinanceTransactionsMockHandler(() => ({
          items: replaced
            ? outcome === "updated"
              ? [updated]
              : []
            : [original],
          nextCursor: null,
        })),
        getGetFinanceTransactionMockHandler(() =>
          replaced && outcome === "updated" ? updated : original,
        ),
        http.get("*/api/finance/ledgers/:ledgerId/overview", async () => {
          requests += 1;
          if (requests > 1) await deferred;
          return HttpResponse.json({
            ...overview,
            accounts: [account],
            days:
              replaced && outcome === "removed"
                ? []
                : [
                    {
                      ...overview.days[0]!,
                      transactionCountByKind: {
                        balanceAdjustment: 1,
                        expense: 0,
                        income: 0,
                        internalTransfer: 0,
                      },
                    },
                  ],
          });
        }),
        http.get(
          "*/api/finance/ledgers/:ledgerId/accounts/:accountId/balance-adjustment-context",
          ({ request }) =>
            HttpResponse.json({
              account: { id: account.id, name: account.name, status: "active" },
              accountNature: "asset",
              derivedComparisonBalance: { amount: "25.00", currency: "CNY" },
              transactionDate:
                new URL(request.url).searchParams.get("transactionDate") ?? "",
            } satisfies BalanceAdjustmentContextResponse),
        ),
        http.put(
          "*/api/finance/ledgers/:ledgerId/balance-adjustments/:transactionId",
          () => {
            replaced = true;
            return HttpResponse.json(
              outcome === "updated"
                ? { outcome, transaction: updated }
                : { outcome, transaction: null },
            );
          },
        ),
      );
      renderRoute(
        `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-16`,
      );
      await user.click(
        await screen.findByRole("button", {
          name: /编辑：Balance Adjustment.*aaaaaaa4/,
        }),
      );
      const dialog = await screen.findByRole("dialog", {
        name: "编辑 Balance Adjustment",
      });
      const target = within(dialog).getByRole("textbox", {
        name: "目标余额",
      });
      await waitFor(() => expect(target).toBeEnabled());
      await user.type(target, outcome === "updated" ? "27.00" : "25.00");
      await user.click(
        within(dialog).getByRole("button", { name: "保存调整" }),
      );
      await waitFor(() => expect(requests).toBe(2));
      expect(screen.getByText("正在更新日历活动。")).toBeInTheDocument();
      expect(
        screen.getByRole("region", {
          name: "当日明细",
          hidden: true,
        }),
      ).toHaveTextContent("正在更新当日 Transaction 计数…");
      releaseRefresh();
      const announcement = await screen.findByRole("status", {
        name: "Finance Overview 状态通知",
      });
      await waitFor(() =>
        expect(announcement).toHaveTextContent(
          outcome === "updated"
            ? "已更新 Balance Adjustment。"
            : "已移除 Balance Adjustment。",
        ),
      );
      expect(
        within(announcement).getByText("Balance Adjustment"),
      ).toHaveAttribute("lang", "en");
      const expected =
        outcome === "updated"
          ? /2026-08-16.*1 笔 Transaction.*Balance Adjustment/
          : /2026-08-16.*无 Transaction/;
      expect(
        await screen.findByRole("button", { name: expected }),
      ).toBeVisible();
    },
  );

  it("keeps date-changing Edit feedback and suppresses old counts through failed Overview refresh", async () => {
    const user = userEvent.setup();
    let holdRefresh = false;
    let saved = false;
    let overviewRequests = 0;
    let releaseRefresh!: () => void;
    const deferred = new Promise<void>((resolve) => {
      releaseRefresh = resolve;
    });
    const account = { ...overview.accounts[0]!, status: "active" as const };
    const original = {
      ...dayTransactions[0],
      account: {
        id: account.id,
        name: account.name,
        status: "active" as const,
      },
      categoryAllocations: [
        { amount: dayTransactions[0].economicAmount, category: null },
      ],
    };
    const updated = {
      ...original,
      note: "Changed",
      transactionDate: "2026-08-17",
    };
    server.use(
      getListFinanceAccountsMockHandler(async () => {
        if (holdRefresh) await deferred;
        return [account];
      }),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([{ code: "CNY", minorUnit: 2 }]),
      getListFinanceTransactionsMockHandler(({ request }) => ({
        items: saved
          ? request.url.includes("fromDate=2026-08-17")
            ? [updated]
            : []
          : [original],
        nextCursor: null,
      })),
      getGetFinanceTransactionMockHandler(() => (saved ? updated : original)),
      http.get("*/api/finance/ledgers/:ledgerId/overview", async () => {
        overviewRequests += 1;
        if (holdRefresh) {
          await deferred;
          if (overviewRequests === 2)
            return HttpResponse.json(
              { type: "about:blank", title: "Unavailable", status: 503 },
              { status: 503 },
            );
        }
        return HttpResponse.json({
          ...overview,
          accounts: [account],
          days: saved
            ? [{ ...overview.days[0]!, date: "2026-08-17" }]
            : overview.days,
        });
      }),
      http.put(
        "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
        () => {
          saved = true;
          holdRefresh = true;
          return HttpResponse.json(updated);
        },
      ),
    );
    renderRoute(
      `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-16`,
    );
    const form = await screen.findByRole("form", { name: "快速记账" });
    const amount = within(form).getByRole("textbox", { name: "金额" });
    await user.type(amount, "5.00");
    await user.click(
      await screen.findByRole("button", { name: /编辑：收入.*aaaaaaa1/ }),
    );
    const dialog = await screen.findByRole("dialog", { name: "编辑收入" });
    await waitFor(() =>
      expect(
        within(dialog).getByRole("button", { name: "保存更改" }),
      ).toBeEnabled(),
    );
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    const date = within(dialog).getByLabelText("Transaction 日期");
    await user.clear(date);
    await user.type(date, "2026-08-17");
    await user.clear(note);
    await user.type(note, "Changed");
    await user.click(within(dialog).getByRole("button", { name: "保存更改" }));
    await waitFor(() => expect(saved).toBe(true));
    expect(dialog).toBeInTheDocument();
    expect(form).toBeInTheDocument();
    expect(amount).toHaveValue("5.00");
    expect(screen.getByText("正在更新日历活动。")).toBeInTheDocument();
    releaseRefresh();
    const updateAnnouncement = await screen.findByText(/已更新/);
    const liveRegion = updateAnnouncement.closest<HTMLElement>(
      "[aria-live='polite']",
    );
    expect(liveRegion).toHaveTextContent("已更新 Transaction。");
    expect(within(liveRegion!).getByText("Transaction")).toHaveAttribute(
      "lang",
      "en",
    );
    expect(
      await screen.findByRole("alert", { name: "Finance Overview 错误" }),
    ).toBeVisible();
    expect(form).toBeInTheDocument();
    expect(amount).toHaveValue("5.00");
    const calendar = screen.getByRole("region", { name: "记账日历" });
    expect(
      within(calendar).getByText(/日历活动计数不可用。请重试 /),
    ).toBeInTheDocument();
    expect(within(calendar).getByText("Overview")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "当日明细" })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "重试 Overview" }));
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: /2026-08-17.*1 笔 Transaction/ }),
      ).toBeVisible(),
    );
    expect(
      screen.getByRole("button", { name: /2026-08-16.*无 Transaction/ }),
    ).toBeVisible();
  });

  it("keeps empty Ledger activity distinct from zero-valued represented currencies", async () => {
    server.use(
      getGetFinanceOverviewMockHandler({
        ...overview,
        accounts: [],
        days: [],
        financialPositionByCurrency: [],
        monthSummaryByCurrency: [],
      }),
    );
    renderRoute(
      `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-01`,
    );
    const position = await screen.findByRole("region", {
      name: "当前资产与负债",
    });
    expect(within(position).getByText("尚无 Account 余额")).toBeVisible();
    expect(
      within(position).getByRole("link", { name: "前往 Accounts" }),
    ).toHaveAttribute("href", `/finance/accounts?ledger=${ledger.id}`);
    expect(
      within(screen.getByRole("region", { name: "月度收支" })).getByText(
        "此 Ledger 尚无 Account 币种。",
      ),
    ).toBeVisible();
    const calendar = screen.getByRole("grid", {
      name: "2026年8月记账日历",
    });
    expect(within(calendar).getAllByRole("button")).toHaveLength(31);
    expect(
      within(calendar).getByRole("button", {
        name: /2026-08-01.*无 Transaction/,
      }),
    ).toBeVisible();
    expect(
      screen.getByRole("region", { name: "Account 余额" }),
    ).toHaveTextContent("此 Ledger 尚无 Account");
  });

  it("shows all involved currencies and every kind on a multi-currency active date", async () => {
    const activity = overview.days[0]!;
    server.use(
      getGetFinanceOverviewMockHandler({
        ...overview,
        days: [
          {
            ...activity,
            activityByCurrency: [
              ...activity.activityByCurrency,
              {
                currency: "JPY",
                expense: { amount: "0", currency: "JPY" },
                income: { amount: "0", currency: "JPY" },
                net: { amount: "0", currency: "JPY" },
                transactionCount: 1,
              },
              {
                currency: "USD",
                expense: { amount: "0.00", currency: "USD" },
                income: { amount: "0.00", currency: "USD" },
                net: { amount: "0.00", currency: "USD" },
                transactionCount: 1,
              },
            ],
            transactionCount: 3,
            transactionCountByKind: {
              balanceAdjustment: 1,
              expense: 0,
              income: 0,
              internalTransfer: 2,
            },
          },
        ],
      }),
    );
    renderRoute(
      `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-16`,
    );
    const calendar = await screen.findByRole("grid", {
      name: "2026年8月记账日历",
    });
    const day = await within(calendar).findByRole("button", {
      name: /2026-08-16.*3 笔 Transaction.*Internal Transfer.*Balance Adjustment.*CNY、JPY、USD/,
    });
    expect(day).toHaveTextContent("3 种币种");
    expect(day).not.toHaveTextContent(/0\.00|0 CNY/);
  });

  it("lists all four Transaction kinds on one active Calendar date", async () => {
    const activity = overview.days[0]!;
    server.use(
      getGetFinanceOverviewMockHandler({
        ...overview,
        days: [
          {
            ...activity,
            transactionCount: 4,
            transactionCountByKind: {
              balanceAdjustment: 1,
              expense: 1,
              income: 1,
              internalTransfer: 1,
            },
          },
        ],
      }),
    );
    renderRoute(
      `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-16`,
    );
    const calendar = await screen.findByRole("grid", {
      name: "2026年8月记账日历",
    });
    const day = await within(calendar).findByRole("button", {
      name: /2026-08-16.*4 笔 Transaction.*收入.*支出.*Internal Transfer.*Balance Adjustment.*CNY/,
    });
    expect(day).toHaveTextContent(
      "收入 · 支出 · Internal Transfer · Balance Adjustment",
    );
    expect(day).toHaveTextContent("CNY");
  });

  it("shows a long single-currency daily net without truncation", async () => {
    const activity = overview.days[0]!;
    server.use(
      getGetFinanceOverviewMockHandler({
        ...overview,
        days: [
          {
            ...activity,
            activityByCurrency: [
              {
                currency: "CNY",
                expense: { amount: "0.00", currency: "CNY" },
                income: {
                  amount: "123456789012345.67",
                  currency: "CNY",
                },
                net: { amount: "123456789012345.67", currency: "CNY" },
                transactionCount: 1,
              },
            ],
            transactionCount: 1,
            transactionCountByKind: {
              balanceAdjustment: 0,
              expense: 0,
              income: 1,
              internalTransfer: 0,
            },
          },
        ],
      }),
    );
    renderRoute(
      `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-16`,
    );
    const calendar = await screen.findByRole("grid", {
      name: "2026年8月记账日历",
    });
    const day = await within(calendar).findByRole("button", {
      name: /2026-08-16.*1 笔 Transaction.*收入.*净额 \+123,456,789,012,345\.67 CNY/,
    });
    expect(day).toHaveTextContent("+123,456,789,012,345.67 CNY");
    expect(day).toHaveAccessibleName(/净额 \+123,456,789,012,345\.67 CNY/);
  });

  it("preserves Ledger, month, and cached position on failed background refresh", async () => {
    const user = userEvent.setup();
    server.use(getGetFinanceOverviewMockHandler(overview));
    const { queryClient, router } = renderRoute(
      `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-16`,
    );
    expect(
      await screen.findByRole("region", { name: "当前资产与负债" }),
    ).toBeVisible();
    const focusedDay = screen.getByRole("button", {
      name: /2026-08-16.*已选/,
    });
    focusedDay.focus();
    server.use(
      getGetFinanceOverviewMockHandler503({
        code: "database_unavailable",
        detail: "db.internal.example refused the connection",
        status: 503,
        title: "Service Unavailable",
        type: "about:blank",
      }),
    );
    await queryClient.invalidateQueries({
      queryKey: getGetFinanceOverviewQueryKey(ledger.id, { month: "2026-08" }),
    });
    const alert = await screen.findByRole("alert", {
      name: "Finance Overview 错误",
    });
    expect(alert).toHaveTextContent(
      /无法加载 .* 的 Overview。仍显示上次加载的数据。请重试。/,
    );
    expect(screen.getByLabelText("所选月份 2026-08")).toBeVisible();
    expect(alert).not.toHaveTextContent("db.internal.example");
    expect(focusedDay).toHaveFocus();
    expect(focusedDay).toHaveAccessibleName(/活动计数不可用/);
    expect(
      screen.getByRole("region", { name: "当前资产与负债" }),
    ).toHaveTextContent("123,456,789,012,345.67");
    expect(
      within(screen.getByRole("region", { name: "月度收支" })).getByRole(
        "cell",
        { name: "100.00 CNY" },
      ),
    ).toBeVisible();
    expect(router.state.location.search).toBe(
      `?ledger=${ledger.id}&month=2026-08&date=2026-08-16`,
    );
    server.use(getGetFinanceOverviewMockHandler(overview));
    await user.click(screen.getByRole("button", { name: "重试 Overview" }));
    expect(
      await screen.findByRole("region", { name: "当前资产与负债" }),
    ).toBeVisible();
  });

  it("does not display an Overview response for a different Ledger or month", async () => {
    server.use(
      getGetFinanceOverviewMockHandler({
        ...overview,
        ledger: {
          id: "b9aa59ad-aa6b-49f5-9f4c-8ed071ea3f74",
          name: "Another Ledger",
        },
      }),
    );
    renderRoute(
      `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-16`,
    );
    expect(
      await screen.findByRole("alert", { name: "Finance Overview 错误" }),
    ).toHaveTextContent("无法加载");
    expect(
      screen.queryByRole("cell", {
        name: "123,456,789,012,345.67 CNY",
      }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", {
        name: /2026-08-16.*活动计数不可用/,
      }),
    ).toBeVisible();
  });

  it("keeps cached Calendar controls but suppresses counts after a context-invalid Overview refresh", async () => {
    const user = userEvent.setup();
    let requests = 0;
    server.use(
      getGetFinanceOverviewMockHandler(() => {
        requests += 1;
        return {
          ...overview,
          ledger:
            requests === 2
              ? {
                  id: "b9aa59ad-aa6b-49f5-9f4c-8ed071ea3f74",
                  name: "Another Ledger",
                }
              : overview.ledger,
        };
      }),
    );
    const { queryClient } = renderRoute(
      `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-16`,
    );
    const calendar = await screen.findByRole("grid", {
      name: "2026年8月记账日历",
    });
    const day = within(calendar).getByRole("button", {
      name: /2026-08-16.*1 笔 Transaction/,
    });
    day.focus();
    await queryClient.invalidateQueries({
      queryKey: getGetFinanceOverviewQueryKey(ledger.id, { month: "2026-08" }),
    });
    expect(requests).toBe(2);
    expect(calendar).toBeInTheDocument();
    expect(day).toHaveFocus();
    await waitFor(() => expect(day).toHaveAccessibleName(/活动计数不可用/));
    await user.click(screen.getByRole("button", { name: "重试 Overview" }));
    await waitFor(() => expect(requests).toBe(3));
    await waitFor(() => expect(day).toHaveAccessibleName(/1 笔 Transaction/));
  });

  it("localizes selected-day deletion facts and restores focus when cancelled with Escape", async () => {
    const user = userEvent.setup();
    const transaction = dayTransactions[0]!;
    let deletes = 0;
    server.use(
      getGetFinanceOverviewMockHandler(overview),
      getListFinanceAccountsMockHandler([...overview.accounts]),
      getListFinanceTransactionsMockHandler({
        items: [transaction],
        nextCursor: null,
      }),
      http.delete(
        "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
        () => {
          deletes += 1;
          return new HttpResponse(null, { status: 204 });
        },
      ),
    );
    renderRoute(
      `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-16`,
    );
    const remove = await screen.findByRole(
      "button",
      { name: /删除：收入.*aaaaaaa1/ },
      { timeout: 5_000 },
    );
    await user.click(remove);
    const dialog = await screen.findByRole("alertdialog", {
      name: "删除 Transaction？",
    });
    expect(dialog).toHaveAttribute("lang", "zh-CN");
    expect(dialog).toHaveTextContent("2026-08-16");
    expect(dialog).toHaveTextContent("收入");
    expect(dialog).toHaveTextContent("+9,007,199,254,740,993.25 CNY");
    expect(dialog).toHaveTextContent("计入");
    expect(dialog).toHaveTextContent("Savings（已归档）");
    expect(dialog).toHaveTextContent(`Account ID ${overview.accounts[0]!.id}`);
    expect(dialog).toHaveTextContent(`Transaction ID ${transaction.id}`);
    expect(dialog).toHaveTextContent(
      "删除会立即改变相关 Account 余额与统计，且无法撤销或恢复。",
    );
    await waitFor(() =>
      expect(
        within(dialog).getByRole("button", { name: "取消" }),
      ).toHaveFocus(),
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await user.keyboard("{Escape}");
    await waitFor(() =>
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument(),
    );
    await waitFor(() => expect(remove).toHaveFocus());
    expect(deletes).toBe(0);
  });

  it("keeps a selected-day Transaction after a protected deletion rejection", async () => {
    const user = userEvent.setup();
    const transaction = dayTransactions[0]!;
    let deletes = 0;
    server.use(
      getGetFinanceOverviewMockHandler(overview),
      getListFinanceAccountsMockHandler([...overview.accounts]),
      getListFinanceTransactionsMockHandler({
        items: [transaction],
        nextCursor: null,
      }),
      http.delete(
        "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
        () => {
          deletes += 1;
          return HttpResponse.json(
            {
              code: "finance_linked_record_protected",
              detail: "Protected by a confirmed Advance or Settlement.",
              status: 409,
              title: "Conflict",
              type: "about:blank",
            },
            { status: 409 },
          );
        },
      ),
    );
    renderRoute(
      `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-16`,
    );
    const remove = await screen.findByRole(
      "button",
      { name: /删除：收入.*aaaaaaa1/ },
      { timeout: 5_000 },
    );
    await user.click(remove);
    const dialog = await screen.findByRole("alertdialog", {
      name: "删除 Transaction？",
    });
    await user.click(
      within(dialog).getByRole("button", { name: "删除 Transaction" }),
    );
    const alert = await within(dialog).findByRole("alert");
    expect(alert).toHaveTextContent(
      "此 Transaction 受已确认的关联记录保护，无法删除。取消即可保持原记录不变。",
    );
    expect(deletes).toBe(1);
    expect(remove).toBeVisible();
    expect(dialog).toBeVisible();
    await user.keyboard("{Escape}");
    await waitFor(() =>
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument(),
    );
    await waitFor(() => expect(remove).toHaveFocus());
    expect(deletes).toBe(1);
  });

  it("removes an unavailable selected-day Transaction after 404 without recreation", async () => {
    const user = userEvent.setup();
    const transaction = dayTransactions[0]!;
    let missing = false;
    let deletes = 0;
    let overviewReads = 0;
    let posts = 0;
    server.use(
      http.get("*/api/finance/ledgers/:ledgerId/overview", () => {
        overviewReads += 1;
        return HttpResponse.json({
          ...overview,
          days: missing ? [] : overview.days,
        });
      }),
      getListFinanceAccountsMockHandler([...overview.accounts]),
      getListFinanceTransactionsMockHandler(() => ({
        items: missing ? [] : [transaction],
        nextCursor: null,
      })),
      http.delete(
        "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
        () => {
          deletes += 1;
          missing = true;
          return HttpResponse.json(
            {
              code: "finance_transaction_not_found",
              detail: "Missing",
              status: 404,
              title: "Not found",
              type: "about:blank",
            },
            { status: 404 },
          );
        },
      ),
      http.post("*/api/finance/ledgers/:ledgerId/transactions", () => {
        posts += 1;
        return HttpResponse.json({}, { status: 500 });
      }),
    );
    renderRoute(
      `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-16`,
    );
    const remove = await screen.findByRole(
      "button",
      { name: /删除：收入.*aaaaaaa1/ },
      { timeout: 5_000 },
    );
    await user.click(remove);
    const dialog = await screen.findByRole("alertdialog", {
      name: "删除 Transaction？",
    });
    await user.click(
      within(dialog).getByRole("button", { name: "删除 Transaction" }),
    );
    await waitFor(() => expect(deletes).toBe(1));
    const announcement = await screen.findByText(/不可用，可能已被移除/);
    expect(announcement.closest("[aria-live='polite']")).toHaveTextContent(
      "此 Transaction 不可用，可能已被移除。",
    );
    expect(await screen.findByText(/此日期没有/)).toBeVisible();
    await waitFor(() => expect(overviewReads).toBeGreaterThanOrEqual(2));
    expect(
      screen.queryByRole("button", { name: /删除：收入.*aaaaaaa1/ }),
    ).not.toBeInTheDocument();
    const heading = screen.getByRole("heading", { level: 1, name: "Overview" });
    await waitFor(() => expect(heading).toHaveFocus());
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(deletes).toBe(1);
    expect(posts).toBe(0);
  });
});
