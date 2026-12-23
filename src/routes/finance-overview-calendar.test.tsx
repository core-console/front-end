import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw/http";
import { describe, expect, it, vi } from "vitest";

import { getGetFinanceOverviewQueryKey } from "@/api/generated/core-console";
import {
  getGetFinanceOverviewMockHandler,
  getListFinanceAccountsMockHandler,
  getListFinanceCategoriesMockHandler,
  getListFinanceCurrenciesMockHandler,
  getListFinanceLedgersMockHandler,
  getListFinanceTransactionsMockHandler,
} from "@/api/generated/core-console.msw";
import { server } from "@/mocks/server";
import {
  ledger,
  overview,
  setupFinanceOverviewTest,
} from "@/test/finance-overview";
import { renderRoute } from "@/test/render";

describe("Finance Overview", () => {
  setupFinanceOverviewTest();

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
    const position = await screen.findByRole("region", {
      name: "当前资产与负债",
    });
    await waitFor(() =>
      expect(position).toHaveTextContent("123,456,789,012,345.67"),
    );
    await user.click(screen.getByRole("button", { name: "Personal" }));
    await user.click(
      await screen.findByRole("menuitem", { name: "Team fund" }),
    );
    expect(router.state.location.search).toBe(
      `?ledger=${otherLedger.id}&month=2026-08&date=2026-08-16`,
    );
    const switchedPosition = await screen.findByRole("region", {
      name: "当前资产与负债",
    });
    await waitFor(() =>
      expect(switchedPosition).toHaveTextContent("尚无 Account 余额"),
    );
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
});
