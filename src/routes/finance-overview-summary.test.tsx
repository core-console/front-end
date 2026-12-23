import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { getGetFinanceOverviewMockHandler } from "@/api/generated/core-console.msw";
import type { FinanceOverviewResponse } from "@/api/generated/schemas";
import { server } from "@/mocks/server";
import {
  ledger,
  overview,
  setupFinanceOverviewTest,
} from "@/test/finance-overview";
import { renderRoute } from "@/test/render";

describe("Finance Overview", () => {
  setupFinanceOverviewTest();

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
    const positionTable = await within(position).findByRole("table", {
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
    const positionTable = await within(position).findByRole("table", {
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
      await within(position).findByRole("cell", {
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
    await waitFor(() =>
      expect(
        within(historicPosition).getByRole("cell", {
          name: "123,456,789,012,100.67 CNY",
        }),
      ).toBeVisible(),
    );
    expect(
      within(historicPosition).getByRole("cell", {
        name: "123,456,789,012,345.67 CNY",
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
    expect(
      await within(position).findByText("尚无 Account 余额"),
    ).toBeVisible();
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
});
