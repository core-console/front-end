import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw/http";
import { describe, expect, it } from "vitest";

import {
  getGetFinanceOverviewQueryKey,
  getListFinanceTransactionsQueryKey,
} from "@/api/generated/core-console";
import {
  getGetFinanceOverviewMockHandler,
  getGetFinanceTransactionMockHandler,
  getListFinanceAccountsMockHandler,
  getListFinanceCategoriesMockHandler,
  getListFinanceCurrenciesMockHandler,
  getListFinanceTransactionsMockHandler,
  getListFinanceTransactionsMockHandler503,
} from "@/api/generated/core-console.msw";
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
    await waitFor(() => expect(day).toHaveTextContent("0 笔 Transaction"));
    await user.click(
      await within(day).findByRole("button", { name: "为此日期记账" }),
    );
    const amount = await screen.findByRole("textbox", { name: "金额" });
    expect(amount).toHaveFocus();
    expect(amount).toHaveAccessibleDescription(/2026年8月17日/);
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
});
