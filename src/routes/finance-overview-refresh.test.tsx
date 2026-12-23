import { screen, waitFor, within } from "@testing-library/react";
import { onlineManager } from "@tanstack/react-query";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw/http";
import { describe, expect, it } from "vitest";

import { getGetFinanceOverviewQueryKey } from "@/api/generated/core-console";
import {
  getGetFinanceOverviewMockHandler,
  getGetFinanceOverviewMockHandler503,
  getGetFinanceTransactionMockHandler,
  getListFinanceAccountsMockHandler,
  getListFinanceCategoriesMockHandler,
  getListFinanceCurrenciesMockHandler,
  getListFinanceTransactionsMockHandler,
} from "@/api/generated/core-console.msw";
import type {
  BalanceAdjustmentContextResponse,
  TransactionHistoryPageResponse,
} from "@/api/generated/schemas";
import { server } from "@/mocks/server";
import {
  dayTransactions,
  ledger,
  overview,
  setupFinanceOverviewTest,
} from "@/test/finance-overview";
import { renderRoute } from "@/test/render";

describe("Finance Overview", () => {
  setupFinanceOverviewTest();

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

  it("preserves Ledger, month, and cached position on failed background refresh", async () => {
    const user = userEvent.setup();
    server.use(getGetFinanceOverviewMockHandler(overview));
    const { queryClient, router } = renderRoute(
      `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-16`,
    );
    const position = await screen.findByRole("region", {
      name: "当前资产与负债",
    });
    expect(position).toBeVisible();
    await waitFor(() =>
      expect(position).toHaveTextContent("123,456,789,012,345.67"),
    );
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
});
