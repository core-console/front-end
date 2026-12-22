import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw/http";
import { afterEach, describe, expect, it, vi } from "vitest";

import { getListFinanceTransactionsQueryKey } from "@/api/generated/core-console";
import {
  getGetFinanceTransactionMockHandler,
  getListFinanceTransactionsMockHandler,
} from "@/api/generated/core-console.msw";
import { clearTransactionHistoryReturn } from "@/components/finance/transaction-history-return";
import { server } from "@/mocks/server";
import { renderRoute } from "@/test/render";
import { transactionKindCell } from "@/test/transaction-history";
import {
  account,
  duplicateTransactionId,
  ledgerId,
  mockLedger,
  otherAccount,
  transactionId,
  transactions,
} from "@/test/transaction-detail";

describe("Finance Transaction detail", () => {
  afterEach(() => {
    clearTransactionHistoryReturn();
    vi.restoreAllMocks();
  });

  it.each(transactions)(
    "renders the complete $kind projection at a direct URL",
    async (transaction) => {
      mockLedger();
      server.use(getGetFinanceTransactionMockHandler(transaction));
      renderRoute(`/finance/transactions/${transactionId}?ledger=${ledgerId}`);

      expect(
        await screen.findByRole(
          "heading",
          { name: "Transaction 明细" },
          { timeout: 5_000 },
        ),
      ).toBeVisible();
      expect(screen.getByText("2026-08-16")).toBeVisible();
      expect(screen.getByText("Exact note")).toBeVisible();
      expect(
        screen.getByRole("link", { name: "返回 Transactions" }),
      ).toHaveAttribute("href", `/finance/transactions?ledger=${ledgerId}`);
      const kindName =
        transaction.kind === "income"
          ? "收入"
          : transaction.kind === "expense"
            ? "支出"
            : transaction.kind === "internalTransfer"
              ? "Internal Transfer"
              : "Balance Adjustment";
      expect(
        screen.getByRole("button", {
          name: `编辑：${kindName}，Transaction ID ${transaction.id}`,
        }),
      ).toBeVisible();
      expect(
        screen.getByRole("button", {
          name: `删除：${kindName}，Transaction ID ${transaction.id}`,
        }),
      ).toBeVisible();
      if (transaction.kind === "internalTransfer") {
        expect(screen.getByText("转出", { exact: true })).toBeVisible();
        expect(screen.getByText("转入", { exact: true })).toBeVisible();
        expect(screen.getByText(new RegExp(account.id))).toBeVisible();
        expect(screen.getByText(new RegExp(otherAccount.id))).toBeVisible();
      } else if (transaction.kind === "balanceAdjustment") {
        expect(screen.getByText(/调整金额/)).toBeVisible();
        expect(screen.getByText("-27.00 USD")).toBeVisible();
      } else {
        expect(
          screen.getByRole("article", { name: "Transaction 明细" }),
        ).toHaveTextContent("9,007,199,254,740,993.25 USD");
        expect(
          screen.getByText(
            transaction.kind === "income" ? "未分类" : "Food（已归档）",
          ),
        ).toBeVisible();
      }
    },
  );

  it("localizes detail failure and retries without losing the stable exit", async () => {
    const user = userEvent.setup();
    let failing = true;
    mockLedger();
    server.use(
      http.get(
        "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
        () =>
          failing
            ? HttpResponse.json(
                {
                  code: "database_unavailable",
                  detail: "Unavailable",
                  status: 503,
                  title: "Service Unavailable",
                  type: "about:blank",
                },
                { status: 503 },
              )
            : HttpResponse.json(transactions[0]!),
      ),
    );
    renderRoute(`/finance/transactions/${transactionId}?ledger=${ledgerId}`);
    const region = await screen.findByRole("region", { name: "Transactions" });
    const error = await within(region).findByRole(
      "alert",
      {},
      { timeout: 15_000 },
    );
    expect(error).toHaveTextContent("无法加载 Transaction 明细，请重试。");
    expect(
      within(region).getByRole("link", { name: "前往 Transactions" }),
    ).toHaveAttribute("href", `/finance/transactions?ledger=${ledgerId}`);

    failing = false;
    await user.click(within(region).getByRole("button", { name: "重试" }));
    expect(
      await screen.findByRole(
        "heading",
        { name: "Transaction 明细" },
        { timeout: 5_000 },
      ),
    ).toBeVisible();
    expect(screen.getByText("Exact note")).toBeVisible();
  }, 20_000);

  it("shows a positive Adjustment as a signed correction", async () => {
    mockLedger();
    const adjustment = transactions[3]!;
    if (adjustment.kind !== "balanceAdjustment")
      throw new Error("Expected Adjustment fixture");
    server.use(
      getGetFinanceTransactionMockHandler({
        ...adjustment,
        correctionDelta: { amount: "27.00", currency: "USD" },
      }),
    );
    renderRoute(`/finance/transactions/${transactionId}?ledger=${ledgerId}`);

    expect(
      await screen.findByText("+27.00 USD", {}, { timeout: 5_000 }),
    ).toBeVisible();
    expect(screen.getByText(/不保存目标余额/)).toBeVisible();
  });

  it("resolves a direct URL to the remembered Ledger without losing the Transaction id", async () => {
    localStorage.setItem("core-console.finance.last-ledger-id", ledgerId);
    mockLedger();
    server.use(getGetFinanceTransactionMockHandler(transactions[0]!));
    const { router } = renderRoute(
      `/finance/transactions/${transactionId}?kind=income`,
    );

    expect(
      await screen.findByRole(
        "heading",
        { name: "Transaction 明细" },
        { timeout: 5_000 },
      ),
    ).toBeVisible();
    expect(router.state.location.pathname).toBe(
      `/finance/transactions/${transactionId}`,
    );
    expect(router.state.location.search).toBe(
      `?ledger=${ledgerId}&kind=income`,
    );
  });

  it("retains a validated Overview month and date as the return path", async () => {
    mockLedger();
    server.use(getGetFinanceTransactionMockHandler(transactions[0]!));
    renderRoute(
      `/finance/transactions/${transactionId}?ledger=${ledgerId}&month=2026-08&date=2026-08-16&return=overview`,
    );

    expect(
      await screen.findByRole(
        "link",
        { name: "返回 Overview" },
        { timeout: 5_000 },
      ),
    ).toHaveAttribute(
      "href",
      `/finance/overview?ledger=${ledgerId}&month=2026-08&date=2026-08-16`,
    );
  });

  it("opens from filtered history and returns to those filters", async () => {
    const user = userEvent.setup();
    mockLedger();
    server.use(
      getListFinanceTransactionsMockHandler({
        items: [transactions[0]!],
        nextCursor: null,
      }),
      getGetFinanceTransactionMockHandler(transactions[0]!),
    );
    const { router } = renderRoute(
      `/finance/transactions?ledger=${ledgerId}&kind=income`,
    );

    await user.click(
      await screen.findByRole(
        "link",
        { name: /查看明细：收入/ },
        { timeout: 5_000 },
      ),
    );
    expect(
      await screen.findByRole("heading", { name: "Transaction 明细" }),
    ).toBeVisible();
    expect(router.state.location.pathname).toBe(
      `/finance/transactions/${transactionId}`,
    );
    await user.click(screen.getByRole("link", { name: "返回 Transactions" }));
    await waitFor(() =>
      expect(router.state.location.search).toBe(
        `?ledger=${ledgerId}&kind=income`,
      ),
    );
  });

  it("returns from an appended page with filters, loaded rows, scroll and exact focus", async () => {
    const user = userEvent.setup();
    const later = {
      ...transactions[0]!,
      id: duplicateTransactionId,
      note: "Later page",
    };
    mockLedger();
    server.use(
      http.get("*/api/finance/ledgers/:ledgerId/transactions", ({ request }) =>
        HttpResponse.json(
          new URL(request.url).searchParams.get("cursor") === "later"
            ? { items: [later], nextCursor: null }
            : { items: [transactions[0]!], nextCursor: "later" },
        ),
      ),
      getGetFinanceTransactionMockHandler(later),
    );
    const scrollTo = vi
      .spyOn(window, "scrollTo")
      .mockImplementation(() => undefined);
    vi.spyOn(window, "scrollY", "get").mockReturnValue(640);
    const { router } = renderRoute(
      `/finance/transactions?ledger=${ledgerId}&kind=income`,
    );

    await user.click(
      await screen.findByRole(
        "button",
        { name: "加载更多" },
        { timeout: 5_000 },
      ),
    );
    const laterLink = await screen.findByRole(
      "link",
      { name: new RegExp(`Transaction ID ${duplicateTransactionId}$`) },
      { timeout: 5_000 },
    );
    expect(screen.getAllByRole("row", { name: /Transaction ID/ })).toHaveLength(
      2,
    );
    await user.click(laterLink);
    await screen.findByRole(
      "heading",
      { name: "Transaction 明细" },
      { timeout: 5_000 },
    );
    expect(router.state.location.pathname).toBe(
      `/finance/transactions/${duplicateTransactionId}`,
    );

    await act(() => router.navigate(-1));
    const returned = await screen.findByRole("link", {
      name: new RegExp(`Transaction ID ${duplicateTransactionId}$`),
    });
    await waitFor(() => expect(returned).toHaveFocus());
    expect(router.state.location.search).toBe(
      `?ledger=${ledgerId}&kind=income`,
    );
    expect(router.state.location.search).not.toMatch(/cursor|page|scroll/);
    expect(screen.getAllByRole("row", { name: /Transaction ID/ })).toHaveLength(
      2,
    );
    expect(scrollTo).toHaveBeenCalledWith(0, 640);

    await act(() => router.navigate(1));
    await screen.findByRole("heading", { name: "Transaction 明细" });
    await act(() => router.navigate(-1));
    await waitFor(() =>
      expect(
        screen.getByRole("link", {
          name: new RegExp(`Transaction ID ${duplicateTransactionId}$`),
        }),
      ).toHaveFocus(),
    );
  });

  it("does not steal focus when returning before history results are loaded", async () => {
    const user = userEvent.setup();
    let hold = false;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    mockLedger();
    server.use(
      http.get("*/api/finance/ledgers/:ledgerId/transactions", async () => {
        if (hold) await gate;
        return HttpResponse.json({
          items: [transactions[0]!],
          nextCursor: null,
        });
      }),
      getGetFinanceTransactionMockHandler(transactions[0]!),
    );
    const { router, queryClient } = renderRoute(
      `/finance/transactions?ledger=${ledgerId}`,
    );
    const link = await screen.findByRole(
      "link",
      { name: new RegExp(`Transaction ID ${transactionId}$`) },
      { timeout: 5_000 },
    );
    await user.click(link);
    await screen.findByRole(
      "heading",
      { name: "Transaction 明细" },
      { timeout: 5_000 },
    );
    hold = true;
    queryClient.clear();
    await act(() => router.navigate(-1));
    const region = await screen.findByRole("region", { name: "Transactions" });
    await waitFor(() =>
      expect(within(region).getAllByText(/正在加载/).length).toBeGreaterThan(0),
    );
    release();
    const returned = await screen.findByRole(
      "link",
      { name: new RegExp(`Transaction ID ${transactionId}$`) },
      { timeout: 5_000 },
    );
    expect(returned).not.toHaveFocus();
    expect(document.activeElement).toBe(document.body);
  });

  it("does not restore focus on an unrelated history entry", async () => {
    const user = userEvent.setup();
    mockLedger();
    server.use(
      getListFinanceTransactionsMockHandler({
        items: [transactions[0]!],
        nextCursor: null,
      }),
      getGetFinanceTransactionMockHandler(transactions[0]!),
    );
    const { router } = renderRoute(
      `/finance/transactions?ledger=${ledgerId}&kind=income`,
    );
    const link = await screen.findByRole(
      "link",
      { name: new RegExp(`Transaction ID ${transactionId}$`) },
      { timeout: 5_000 },
    );
    await user.click(link);
    await screen.findByRole(
      "heading",
      { name: "Transaction 明细" },
      { timeout: 5_000 },
    );

    await act(() =>
      router.navigate(`/finance/transactions?ledger=${ledgerId}&kind=income`),
    );
    const pushed = await screen.findByRole(
      "link",
      { name: new RegExp(`Transaction ID ${transactionId}$`) },
      { timeout: 5_000 },
    );
    expect(pushed).not.toHaveFocus();
    expect(document.activeElement).toBe(document.body);

    await act(() => router.navigate(-1));
    await screen.findByRole("heading", { name: "Transaction 明细" });
    await act(() => router.navigate(-1));
    await waitFor(() =>
      expect(
        screen.getByRole("link", {
          name: new RegExp(`Transaction ID ${transactionId}$`),
        }),
      ).toHaveFocus(),
    );
  });

  it("falls back to the stable heading when the returning row is gone", async () => {
    const user = userEvent.setup();
    let present = true;
    mockLedger();
    server.use(
      http.get("*/api/finance/ledgers/:ledgerId/transactions", () =>
        HttpResponse.json({
          items: present ? [transactions[0]!] : [],
          nextCursor: null,
        }),
      ),
      getGetFinanceTransactionMockHandler(transactions[0]!),
    );
    const { router, queryClient } = renderRoute(
      `/finance/transactions?ledger=${ledgerId}`,
    );
    const link = await screen.findByRole(
      "link",
      { name: new RegExp(`Transaction ID ${transactionId}$`) },
      { timeout: 5_000 },
    );
    await user.click(link);
    await screen.findByRole(
      "heading",
      { name: "Transaction 明细" },
      { timeout: 5_000 },
    );
    present = false;
    queryClient.setQueriesData(
      { queryKey: getListFinanceTransactionsQueryKey(ledgerId) },
      (current: { pages: { items: unknown[] }[] } | undefined) =>
        current
          ? {
              ...current,
              pages: current.pages.map((page) => ({ ...page, items: [] })),
            }
          : current,
    );
    await act(() => router.navigate(-1));
    await screen.findByRole("heading", { name: "尚无 Transaction" });
    await waitFor(() =>
      expect(
        screen.getByRole("heading", { level: 1, name: "Transactions" }),
      ).toHaveFocus(),
    );
  });

  it("distinguishes identical history rows and confirms the selected Transaction ID", async () => {
    const user = userEvent.setup();
    const duplicate = { ...transactions[0]!, id: duplicateTransactionId };
    let deletedId = "";
    mockLedger();
    server.use(
      getListFinanceTransactionsMockHandler({
        items: [transactions[0]!, duplicate],
        nextCursor: null,
      }),
      http.delete(
        "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
        ({ params }) => {
          deletedId = String(params.transactionId);
          return new HttpResponse(null, { status: 204 });
        },
      ),
    );
    renderRoute(`/finance/transactions?ledger=${ledgerId}`);

    const rows = await screen.findAllByRole(
      "row",
      {
        name: /^收入，2026-08-16，Transaction ID /,
      },
      { timeout: 5_000 },
    );
    expect(rows).toHaveLength(2);
    for (const [row, id] of [
      [rows[0]!, transactionId],
      [rows[1]!, duplicateTransactionId],
    ] as const) {
      expect(transactionKindCell(row)).toHaveTextContent(
        `Transaction ID ${id}`,
      );
      expect(
        within(row).getByRole("link", {
          name: `查看明细：收入，2026-08-16，Transaction ID ${id}`,
        }),
      ).toHaveAttribute(
        "href",
        `/finance/transactions/${id}?ledger=${ledgerId}`,
      );
      expect(
        within(row).getByRole("button", {
          name: `更多操作：收入，2026-08-16，Transaction ID ${id}`,
        }),
      ).toBeVisible();
    }

    await user.click(
      within(rows[1]!).getByRole("button", {
        name: `更多操作：收入，2026-08-16，Transaction ID ${duplicateTransactionId}`,
      }),
    );
    await user.click(
      await screen.findByRole("menuitem", {
        name: `删除：收入，2026-08-16，Transaction ID ${duplicateTransactionId}`,
      }),
    );
    const dialog = screen.getByRole("alertdialog", {
      name: "删除 Transaction？",
    });
    expect(dialog).toHaveTextContent(
      `Transaction ID ${duplicateTransactionId}`,
    );
    expect(dialog).not.toHaveTextContent(transactionId);
    await user.click(
      within(dialog).getByRole("button", { name: "删除 Transaction" }),
    );
    await waitFor(() => expect(deletedId).toBe(duplicateTransactionId));
  });
});
