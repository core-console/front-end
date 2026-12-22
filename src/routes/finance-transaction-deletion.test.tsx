import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw/http";
import { afterEach, describe, expect, it, vi } from "vitest";

import { getGetFinanceTransactionQueryKey } from "@/api/generated/core-console";
import {
  getGetFinanceTransactionMockHandler,
  getGetFinanceTransactionMockHandler404,
  getListFinanceLedgersMockHandler,
  getListFinanceTransactionsMockHandler,
} from "@/api/generated/core-console.msw";
import { clearTransactionHistoryReturn } from "@/components/finance/transaction-history-return";
import { server } from "@/mocks/server";
import { renderRoute } from "@/test/render";
import { findHistoryRow } from "@/test/transaction-history";
import {
  account,
  chooseHistoryAction,
  duplicateTransactionId,
  ledgerId,
  mockEditReferences,
  mockLedger,
  otherAccount,
  otherLedgerId,
  transactionId,
  transactions,
} from "@/test/transaction-detail";

describe("Finance Transaction detail", () => {
  afterEach(() => {
    clearTransactionHistoryReturn();
    vi.restoreAllMocks();
  });

  it("announces detail deletion and focuses the destination after confirmation", async () => {
    const user = userEvent.setup();
    let detailReads = 0;
    mockLedger();
    server.use(
      http.get(
        "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
        () => {
          detailReads += 1;
          return HttpResponse.json(transactions[0]!);
        },
      ),
      http.delete(
        "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
        () => new HttpResponse(null, { status: 204 }),
      ),
    );
    const { router, queryClient } = renderRoute(
      `/finance/transactions/${transactionId}?ledger=${ledgerId}`,
    );

    await screen.findByRole("button", { name: /^删除：/ }, { timeout: 5_000 });
    expect(
      queryClient.getQueryData(
        getGetFinanceTransactionQueryKey(ledgerId, transactionId),
      ),
    ).toBeDefined();

    await user.click(screen.getByRole("button", { name: /^删除：/ }));
    const dialog = screen.getByRole("alertdialog", {
      name: "删除 Transaction？",
    });
    await waitFor(() =>
      expect(
        within(dialog).getByRole("button", { name: "取消" }),
      ).toHaveFocus(),
    );
    await expect(dialog).toHaveTextContent(
      "删除会立即改变相关 Account 余额与统计，且无法撤销或恢复。",
    );
    await user.click(
      within(dialog).getByRole("button", { name: "删除 Transaction" }),
    );
    await waitFor(() =>
      expect(router.state.location.pathname).toBe("/finance/transactions"),
    );
    expect(
      queryClient.getQueryData(
        getGetFinanceTransactionQueryKey(ledgerId, transactionId),
      ),
    ).toBeUndefined();
    await waitFor(() =>
      expect(
        screen.getByRole("status", { name: "删除结果" }),
      ).toHaveTextContent("已删除 Transaction。"),
    );
    await waitFor(() =>
      expect(
        screen.getByRole("heading", { level: 1, name: "Transactions" }),
      ).toHaveFocus(),
    );
    expect(
      screen.getByRole("heading", { level: 1, name: "Transactions" }),
    ).toHaveAccessibleDescription("已删除 Transaction。");
    expect(detailReads).toBe(1);
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(router.state.location.search).toBe(`?ledger=${ledgerId}`);
  });

  it("reconciles deletion after Back while pending before Forward can show detail", async () => {
    const user = userEvent.setup();
    let deleted = false;
    let deleteRequests = 0;
    let detailReads = 0;
    let historyReads = 0;
    let historyAborted = false;
    let releaseDelete!: () => void;
    let releaseHistory!: () => void;
    const deleteResponse = new Promise<void>((resolve) => {
      releaseDelete = resolve;
    });
    const historyResponse = new Promise<void>((resolve) => {
      releaseHistory = resolve;
    });
    mockLedger();
    mockEditReferences();
    server.use(
      http.get(
        "*/api/finance/ledgers/:ledgerId/transactions",
        async ({ request }) => {
          historyReads += 1;
          const items = deleted ? [] : [transactions[0]!];
          if (historyReads === 2) {
            request.signal.addEventListener("abort", () => {
              historyAborted = true;
            });
            await historyResponse;
          }
          return HttpResponse.json({ items, nextCursor: null });
        },
      ),
      http.get(
        "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
        async () => {
          detailReads += 1;
          if (!deleted) return HttpResponse.json(transactions[0]!);
          return HttpResponse.json({ detail: "Not found" }, { status: 404 });
        },
      ),
      http.delete(
        "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
        async () => {
          deleteRequests += 1;
          await deleteResponse;
          deleted = true;
          return new HttpResponse(null, { status: 204 });
        },
      ),
    );
    const { router, queryClient } = renderRoute(
      `/finance/transactions?ledger=${ledgerId}`,
    );
    await user.click(
      await screen.findByRole(
        "link",
        { name: /查看明细：收入/ },
        { timeout: 5_000 },
      ),
    );
    await user.click(await screen.findByRole("button", { name: /^删除：/ }));
    await user.click(
      within(screen.getByRole("alertdialog")).getByRole("button", {
        name: "删除 Transaction",
      }),
    );
    await waitFor(() => expect(deleteRequests).toBe(1));
    await act(() => router.navigate(-1));
    await findHistoryRow("income", "2026-08-16");
    await waitFor(() => expect(historyReads).toBe(2));
    releaseDelete();
    await screen.findByRole("heading", { name: "尚无 Transaction" });
    expect(historyAborted).toBe(true);
    await act(async () => {
      releaseHistory();
      await historyResponse;
    });
    await waitFor(() => expect(historyReads).toBe(3));
    expect(
      screen.queryByRole("row", { name: /^收入，/ }),
    ).not.toBeInTheDocument();
    expect(
      queryClient.getQueryData(
        getGetFinanceTransactionQueryKey(ledgerId, transactionId),
      ),
    ).toBeUndefined();
    expect(detailReads).toBe(1);
    expect(deleteRequests).toBe(1);

    await act(() => router.navigate(1));
    const unavailable = await screen.findByRole("heading", {
      name: "Transaction 不可用",
    });
    expect(
      screen.queryByRole("button", { name: /^删除：/ }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /^编辑：收入/ }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText("Exact note")).not.toBeInTheDocument();
    expect(unavailable).toHaveFocus();
    expect(screen.getByRole("status")).toHaveTextContent(
      "已删除 Transaction。",
    );
    expect(router.state.location.pathname).toBe(
      `/finance/transactions/${transactionId}`,
    );
    expect(router.state.location.search).toBe(`?ledger=${ledgerId}`);
    expect(detailReads).toBe(1);
  });

  it.each(["mouse", "keyboard"] as const)(
    "deletes directly from history with %s activation and restores stable destination focus",
    async (activation) => {
      const user = userEvent.setup();
      let deleted = false;
      let deletes = 0;
      let releaseDelete!: () => void;
      const deleteResponse = new Promise<void>((resolve) => {
        releaseDelete = resolve;
      });
      mockLedger();
      server.use(
        getListFinanceTransactionsMockHandler(() => ({
          items: deleted ? [] : [transactions[0]!],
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
        `/finance/transactions?ledger=${ledgerId}`,
      );

      const action = await screen.findByRole(
        "button",
        { name: /^更多操作：收入/ },
        { timeout: 5_000 },
      );
      const heading = screen.getByRole("heading", {
        level: 1,
        name: "Transactions",
      });
      if (activation === "keyboard") {
        action.focus();
        await user.keyboard("{Enter}");
      } else await user.click(action);
      const remove = await screen.findByRole("menuitem", {
        name: /^删除：收入/,
      });
      remove.focus();
      if (activation === "keyboard") await user.keyboard("{Enter}");
      else await user.click(remove);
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
      await waitFor(() =>
        expect(screen.getByRole("status")).toHaveTextContent("已删除收入。"),
      );
      await waitFor(() =>
        expect(
          screen.queryByRole("row", { name: /^收入，/ }),
        ).not.toBeInTheDocument(),
      );
      expect(action).not.toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: /^更多操作：收入/ }),
      ).not.toBeInTheDocument();
      expect(screen.getByRole("status")).toHaveTextContent("已删除收入。");
      await waitFor(() => expect(heading).toHaveFocus());
      expect(heading.isConnected).toBe(true);
      expect(heading).not.toHaveAttribute("aria-disabled", "true");
      expect(document.body).not.toHaveFocus();
      expect(router.state.location.pathname).toBe("/finance/transactions");
      expect(router.state.location.search).toBe(`?ledger=${ledgerId}`);
    },
  );

  it.each([
    { response: "success", dialog: "none" },
    { response: "pending", dialog: "none" },
    { response: "success", dialog: "edit" },
    { response: "success", dialog: "delete" },
  ] as const)(
    "makes deletion terminal after Forward with a $response GET and $dialog dialog",
    async ({ response, dialog }) => {
      const user = userEvent.setup();
      let deleted = false;
      let deletes = 0;
      let reads = 0;
      let aborted = false;
      let releaseDelete!: () => void;
      let releaseRead!: () => void;
      let readReturned!: () => void;
      const deleteResponse = new Promise<void>((resolve) => {
        releaseDelete = resolve;
      });
      const readResponse = new Promise<void>((resolve) => {
        releaseRead = resolve;
      });
      const lateRead = new Promise<void>((resolve) => {
        readReturned = resolve;
      });
      mockLedger();
      mockEditReferences();
      server.use(
        getListFinanceTransactionsMockHandler(() => ({
          items: deleted ? [] : [transactions[0]!],
          nextCursor: null,
        })),
        http.get(
          "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
          async ({ request }) => {
            reads += 1;
            if (reads === 2 && response === "pending") {
              request.signal.addEventListener("abort", () => {
                aborted = true;
              });
              await readResponse;
              readReturned();
            }
            return HttpResponse.json({
              ...transactions[0]!,
              note:
                reads === 1 ? "Original projection" : "Remounted projection",
            });
          },
        ),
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
      const detailHref = `/finance/transactions/${transactionId}?ledger=${ledgerId}`;
      const { router, queryClient } = renderRoute(
        `/finance/transactions?ledger=${ledgerId}`,
      );
      await user.click(
        await screen.findByRole(
          "link",
          { name: /查看明细：收入/ },
          { timeout: 5_000 },
        ),
      );
      await user.click(await screen.findByRole("button", { name: /^删除：/ }));
      await user.click(
        within(screen.getByRole("alertdialog")).getByRole("button", {
          name: "删除 Transaction",
        }),
      );
      await waitFor(() => expect(deletes).toBe(1));
      await act(() => router.navigate(-1));
      await findHistoryRow("income", "2026-08-16");
      await act(() => router.navigate(1));
      await waitFor(() => expect(reads).toBe(2));
      if (response === "success")
        await screen.findByText("Remounted projection");
      else expect(screen.getByText("Original projection")).toBeVisible();
      if (dialog === "edit") {
        await user.click(screen.getByRole("button", { name: /^编辑：收入/ }));
        const editDialog = await screen.findByRole("dialog", {
          name: "编辑收入",
        });
        await waitFor(() =>
          expect(
            within(editDialog).getByRole("button", { name: "保存更改" }),
          ).toBeEnabled(),
        );
        expect(reads).toBe(3);
      } else if (dialog === "delete") {
        await user.click(screen.getByRole("button", { name: /^删除：/ }));
        await screen.findByRole("alertdialog", { name: "删除 Transaction？" });
      }
      releaseDelete();
      const unavailable = await screen.findByRole("heading", {
        name: "Transaction 不可用",
      });
      await waitFor(() => expect(unavailable).toHaveFocus());
      expect(unavailable).toHaveAccessibleDescription("已删除 Transaction。");
      expect(screen.getByRole("status")).toHaveTextContent(
        "已删除 Transaction。",
      );
      expect(
        screen.queryByRole("button", { name: /^编辑：收入/ }),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: /^删除：/ }),
      ).not.toBeInTheDocument();
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
      if (response === "pending") {
        expect(aborted).toBe(true);
        await act(async () => {
          releaseRead();
          await lateRead;
        });
      }
      await waitFor(() =>
        expect(
          queryClient.getQueryData(
            getGetFinanceTransactionQueryKey(ledgerId, transactionId),
          ),
        ).toBeUndefined(),
      );
      expect(
        `${router.state.location.pathname}${router.state.location.search}`,
      ).toBe(detailHref);
      for (let visit = 0; visit < 2; visit += 1) {
        await act(() => router.navigate(-1));
        await screen.findByRole("heading", { name: "尚无 Transaction" });
        await act(() => router.navigate(1));
        expect(
          await screen.findByRole("heading", {
            name: "Transaction 不可用",
          }),
        ).toHaveFocus();
        expect(
          screen.queryByRole("button", { name: /^删除：/ }),
        ).not.toBeInTheDocument();
      }
      expect(reads).toBe(dialog === "edit" ? 3 : 2);
      expect(deletes).toBe(1);
    },
  );

  it("preserves recoverable detail after a non-404 deletion failure and allows retry", async () => {
    const user = userEvent.setup();
    let deletes = 0;
    let reads = 0;
    mockLedger();
    server.use(
      http.get(
        "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
        () => {
          reads += 1;
          return HttpResponse.json(transactions[0]!);
        },
      ),
      http.delete(
        "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
        () => {
          deletes += 1;
          return new HttpResponse(null, { status: deletes === 1 ? 503 : 204 });
        },
      ),
    );
    const detailHref = `/finance/transactions/${transactionId}?ledger=${ledgerId}`;
    const { router, queryClient } = renderRoute(detailHref);
    await user.click(
      await screen.findByRole(
        "button",
        { name: /^删除：/ },
        { timeout: 5_000 },
      ),
    );
    await user.click(
      within(screen.getByRole("alertdialog")).getByRole("button", {
        name: "删除 Transaction",
      }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "无法删除此 Transaction，请重试。",
    );
    expect(
      queryClient.getQueryData(
        getGetFinanceTransactionQueryKey(ledgerId, transactionId),
      ),
    ).toBeDefined();
    await user.click(
      within(screen.getByRole("alertdialog")).getByRole("button", {
        name: "取消",
      }),
    );
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /^删除：/ })).toHaveFocus(),
    );
    await act(() =>
      router.navigate(`/finance/transactions?ledger=${ledgerId}`),
    );
    await act(() => router.navigate(-1));
    expect(
      await screen.findByRole("button", { name: /^编辑：收入/ }),
    ).toBeVisible();
    await waitFor(() => expect(reads).toBe(2));
    expect(screen.getByText("Exact note")).toBeVisible();
    expect(
      `${router.state.location.pathname}${router.state.location.search}`,
    ).toBe(detailHref);
    await user.click(screen.getByRole("button", { name: /^删除：/ }));
    await user.click(
      within(screen.getByRole("alertdialog")).getByRole("button", {
        name: "删除 Transaction",
      }),
    );
    await waitFor(() =>
      expect(
        screen.getByRole("status", { name: "删除结果" }),
      ).toHaveTextContent("已删除 Transaction。"),
    );
    expect(deletes).toBe(2);
    expect(reads).toBe(2);
  });

  it("shows an unavailable detail for an absent Transaction without exposing another Ledger", async () => {
    mockLedger();
    server.use(getGetFinanceTransactionMockHandler404());
    renderRoute(`/finance/transactions/${transactionId}?ledger=${ledgerId}`);

    expect(
      await screen.findByRole(
        "heading",
        { name: "Transaction 不可用" },
        { timeout: 5_000 },
      ),
    ).toBeVisible();
    expect(
      screen.getByRole("link", { name: "前往 Transactions", current: false }),
    ).toHaveAttribute("href", `/finance/transactions?ledger=${ledgerId}`);
    expect(screen.queryByText("Exact note")).not.toBeInTheDocument();
  });

  it("stops stale deletion and removes the obsolete detail presentation", async () => {
    const user = userEvent.setup();
    let missing = false;
    let reads = 0;
    let deletes = 0;
    mockLedger();
    server.use(
      getListFinanceTransactionsMockHandler(() => ({
        items: missing ? [] : [transactions[0]!],
        nextCursor: null,
      })),
      http.get(
        "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
        () => {
          reads += 1;
          return HttpResponse.json(transactions[0]!);
        },
      ),
      http.delete(
        "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
        () => {
          missing = true;
          deletes += 1;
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
    );
    const { router } = renderRoute(`/finance/transactions?ledger=${ledgerId}`);
    await user.click(
      await screen.findByRole(
        "link",
        { name: /查看明细：收入/ },
        { timeout: 5_000 },
      ),
    );

    await user.click(
      await screen.findByRole(
        "button",
        { name: /^删除：/ },
        { timeout: 5_000 },
      ),
    );
    await user.click(
      within(screen.getByRole("alertdialog")).getByRole("button", {
        name: "删除 Transaction",
      }),
    );
    expect(
      await screen.findByRole(
        "heading",
        { name: "Transaction 不可用" },
        { timeout: 5_000 },
      ),
    ).toBeVisible();
    expect(screen.getByRole("status")).toHaveTextContent(
      "此 Transaction 不可用，可能已被移除。",
    );
    expect(screen.queryByText("Exact note")).not.toBeInTheDocument();
    for (let visit = 0; visit < 2; visit += 1) {
      await act(() => router.navigate(-1));
      await screen.findByRole("heading", { name: "尚无 Transaction" });
      await act(() => router.navigate(1));
      expect(
        await screen.findByRole("heading", { name: "Transaction 不可用" }),
      ).toHaveFocus();
      expect(screen.getByRole("status")).toHaveTextContent(
        "此 Transaction 不可用，可能已被移除。",
      );
      expect(
        screen.queryByRole("button", { name: /^删除：/ }),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: /^编辑：收入/ }),
      ).not.toBeInTheDocument();
      expect(router.state.location.pathname).toBe(
        `/finance/transactions/${transactionId}`,
      );
      expect(router.state.location.search).toBe(`?ledger=${ledgerId}`);
    }
    expect(reads).toBe(1);
    expect(deletes).toBe(1);
  });

  it("isolates terminal deletion by both Ledger and Transaction identity", async () => {
    const user = userEvent.setup();
    const reads: string[] = [];
    mockEditReferences();
    server.use(
      getListFinanceLedgersMockHandler([
        { id: ledgerId, name: "Personal" },
        { id: otherLedgerId, name: "Team" },
      ]),
      http.get(
        "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
        ({ params }) => {
          reads.push(`${params.ledgerId}:${params.transactionId}`);
          return HttpResponse.json({
            ...transactions[0]!,
            ledgerId: params.ledgerId,
            id: params.transactionId,
            note: `Identity ${params.ledgerId}:${params.transactionId}`,
          });
        },
      ),
      http.delete(
        "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
        () => new HttpResponse(null, { status: 204 }),
      ),
      getListFinanceTransactionsMockHandler({ items: [], nextCursor: null }),
    );
    const originalHref = `/finance/transactions/${transactionId}?ledger=${ledgerId}`;
    const { router, queryClient } = renderRoute(originalHref);
    await user.click(
      await screen.findByRole(
        "button",
        { name: /^删除：/ },
        { timeout: 5_000 },
      ),
    );
    await user.click(
      within(screen.getByRole("alertdialog")).getByRole("button", {
        name: "删除 Transaction",
      }),
    );
    await waitFor(() =>
      expect(
        screen.getByRole("status", { name: "删除结果" }),
      ).toHaveTextContent("已删除 Transaction。"),
    );
    for (const [ledger, transaction] of [
      [otherLedgerId, transactionId],
      [ledgerId, duplicateTransactionId],
    ] as const) {
      await act(() =>
        router.navigate(
          `/finance/transactions/${transaction}?ledger=${ledger}`,
        ),
      );
      expect(
        await screen.findByText(`Identity ${ledger}:${transaction}`),
      ).toBeVisible();
      expect(screen.getByRole("button", { name: /^编辑：收入/ })).toBeVisible();
      expect(screen.getByRole("button", { name: /^删除：/ })).toBeVisible();
    }
    // Even a subsequently written cached projection cannot override the terminal identity.
    queryClient.setQueryData(
      getGetFinanceTransactionQueryKey(ledgerId, transactionId),
      { data: transactions[0]!, status: 200, headers: new Headers() },
    );
    await act(() => router.navigate(originalHref));
    expect(
      await screen.findByRole("heading", { name: "Transaction 不可用" }),
    ).toHaveFocus();
    expect(screen.getByRole("status")).toHaveTextContent(
      "已删除 Transaction。",
    );
    expect(
      screen.queryByRole("button", { name: /^删除：/ }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText("Exact note")).not.toBeInTheDocument();
    expect(reads).toEqual([
      `${ledgerId}:${transactionId}`,
      `${otherLedgerId}:${transactionId}`,
      `${ledgerId}:${duplicateTransactionId}`,
    ]);
  });

  it.each(["income", "balanceAdjustment"] as const)(
    "closes an obsolete %s Edit opened from history during pending deletion",
    async (kind) => {
      const user = userEvent.setup();
      const transaction =
        kind === "income" ? transactions[0]! : transactions[3]!;
      let deleted = false;
      let deletes = 0;
      let reads = 0;
      let releaseDelete!: () => void;
      const deleteResponse = new Promise<void>((resolve) => {
        releaseDelete = resolve;
      });
      mockLedger();
      mockEditReferences();
      server.use(
        getListFinanceTransactionsMockHandler(() => ({
          items: deleted ? [] : [transaction],
          nextCursor: null,
        })),
        http.get(
          "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
          () => {
            reads += 1;
            return HttpResponse.json(transaction);
          },
        ),
        http.get(
          "*/api/finance/ledgers/:ledgerId/accounts/:accountId/balance-adjustment-context",
          () =>
            HttpResponse.json({
              account,
              accountNature: "asset",
              derivedComparisonBalance: { amount: "0.00", currency: "USD" },
              transactionDate: transaction.transactionDate,
            }),
        ),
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
        `/finance/transactions?ledger=${ledgerId}`,
      );
      await user.click(
        await screen.findByRole(
          "link",
          { name: /^查看明细：/ },
          { timeout: 5_000 },
        ),
      );
      await user.click(await screen.findByRole("button", { name: /^删除：/ }));
      await user.click(
        within(screen.getByRole("alertdialog")).getByRole("button", {
          name: "删除 Transaction",
        }),
      );
      await waitFor(() => expect(deletes).toBe(1));
      await act(() => router.navigate(-1));
      await chooseHistoryAction(
        user,
        kind,
        "2026-08-16",
        transactionId,
        "编辑",
      );
      const dialog = await screen.findByRole("dialog");
      if (kind === "balanceAdjustment") {
        const target = await within(dialog).findByRole("textbox", {
          name: "目标余额",
        });
        await waitFor(() => expect(target).toBeEnabled());
        await user.type(target, "1.00");
      }
      await waitFor(() =>
        expect(
          within(dialog).getByRole("button", {
            name: kind === "income" ? "保存更改" : "保存调整",
          }),
        ).toBeEnabled(),
      );
      expect(reads).toBe(2);
      releaseDelete();
      await waitFor(() =>
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
      );
      await screen.findByRole("heading", { name: "尚无 Transaction" });
      expect(screen.getByRole("status")).toHaveTextContent(
        "此 Transaction 不可用，可能已被移除。",
      );
      expect(
        screen.getByRole("heading", { level: 1, name: "Transactions" }),
      ).toHaveFocus();
      expect(
        screen.queryByRole("button", { name: /^Edit .* on/ }),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: /^Delete .* on/ }),
      ).not.toBeInTheDocument();
      expect(reads).toBe(2);
      expect(deletes).toBe(1);
      expect(router.state.location.pathname).toBe("/finance/transactions");
    },
  );

  it("clears Transaction identity when switching Ledgers", async () => {
    const user = userEvent.setup();
    server.use(
      getListFinanceLedgersMockHandler([
        { id: ledgerId, name: "Personal" },
        { id: "55555555-5555-4555-8555-555555555555", name: "Team fund" },
      ]),
      getGetFinanceTransactionMockHandler(transactions[0]!),
      getListFinanceTransactionsMockHandler({ items: [], nextCursor: null }),
    );
    const { router } = renderRoute(
      `/finance/transactions/${transactionId}?ledger=${ledgerId}&kind=income`,
    );

    await user.click(
      await screen.findByRole(
        "button",
        { name: "Personal" },
        { timeout: 5_000 },
      ),
    );
    await user.click(
      await screen.findByRole("menuitem", { name: "Team fund" }),
    );
    await waitFor(() =>
      expect(router.state.location.pathname).toBe("/finance/transactions"),
    );
    expect(router.state.location.search).toBe(
      "?ledger=55555555-5555-4555-8555-555555555555&kind=income",
    );
    await waitFor(() =>
      expect(
        screen.queryByRole("heading", { name: "Transaction 明细" }),
      ).not.toBeInTheDocument(),
    );
  });

  it.each([
    {
      accountIds: [account.id],
      accountTexts: ["Cash（已归档）"],
      amountOccurrences: 1,
      amounts: ["+9,007,199,254,740,993.25 USD"],
      index: 0,
      kindLabel: "收入",
      kindLang: "zh-CN",
      roles: ["计入"],
    },
    {
      accountIds: [account.id],
      accountTexts: ["Cash（已归档）"],
      amountOccurrences: 1,
      amounts: ["−9,007,199,254,740,993.25 USD"],
      index: 1,
      kindLabel: "支出",
      kindLang: "zh-CN",
      roles: ["自"],
    },
    {
      accountIds: [account.id, otherAccount.id],
      accountTexts: ["Cash（已归档）", "Cash"],
      amountOccurrences: 2,
      amounts: ["9,007,199,254,740,993.25 USD"],
      index: 2,
      kindLabel: "Internal Transfer",
      kindLang: "en",
      roles: ["转出 Account", "转入 Account"],
    },
    {
      accountIds: [account.id],
      accountTexts: ["Cash（已归档）"],
      amountOccurrences: 1,
      amounts: ["-27.00 USD"],
      index: 3,
      kindLabel: "Balance Adjustment",
      kindLang: "en",
      roles: [],
    },
  ] as const)(
    "localizes the $kindLabel deletion confirmation with exact facts and Escape cancellation",
    async ({
      accountIds,
      accountTexts,
      amountOccurrences,
      amounts,
      index,
      kindLabel,
      kindLang,
      roles,
    }) => {
      const user = userEvent.setup();
      const transaction = transactions[index]!;
      let deletes = 0;
      mockLedger();
      server.use(
        getGetFinanceTransactionMockHandler(transaction),
        http.delete(
          "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
          () => {
            deletes += 1;
            return new HttpResponse(null, { status: 204 });
          },
        ),
      );
      renderRoute(`/finance/transactions/${transactionId}?ledger=${ledgerId}`);
      const deleteButton = await screen.findByRole(
        "button",
        {
          name: `删除：${kindLabel}，Transaction ID ${transactionId}`,
        },
        { timeout: 5_000 },
      );
      await user.click(deleteButton);
      const dialog = await screen.findByRole("alertdialog", {
        name: "删除 Transaction？",
      });
      expect(dialog).toHaveAttribute("lang", "zh-CN");
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(dialog).toHaveTextContent("2026-08-16");
      expect(
        within(dialog).getByText(kindLabel, { exact: true }),
      ).toHaveAttribute("lang", kindLang);
      for (const amount of amounts) {
        expect(dialog.textContent?.split(amount).length ?? 1).toBe(
          amountOccurrences + 1,
        );
      }
      for (const role of roles) expect(dialog).toHaveTextContent(role);
      for (const text of accountTexts) expect(dialog).toHaveTextContent(text);
      for (const accountId of accountIds)
        expect(dialog).toHaveTextContent(`Account ID ${accountId}`);
      expect(dialog).toHaveTextContent(`Transaction ID ${transactionId}`);
      expect(dialog).toHaveTextContent(
        "删除会立即改变相关 Account 余额与统计，且无法撤销或恢复。",
      );
      const englishTerms = Array.from(
        dialog.querySelectorAll('span[lang="en"]'),
      ).map((element) => element.textContent);
      expect(englishTerms).toEqual(
        expect.arrayContaining(["Transaction", "Account", "USD"]),
      );
      const cancel = within(dialog).getByRole("button", { name: "取消" });
      const confirm = within(dialog).getByRole("button", {
        name: "删除 Transaction",
      });
      await waitFor(() => expect(cancel).toHaveFocus());
      expect(confirm).toBeEnabled();
      await user.keyboard("{Escape}");
      await waitFor(() =>
        expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument(),
      );
      await waitFor(() => expect(deleteButton).toHaveFocus());
      expect(deletes).toBe(0);
    },
  );

  it("keeps edit and delete as independent dialogs without a nested chain", async () => {
    const user = userEvent.setup();
    mockLedger();
    mockEditReferences();
    server.use(getGetFinanceTransactionMockHandler(transactions[0]!));
    renderRoute(`/finance/transactions/${transactionId}?ledger=${ledgerId}`);
    await user.click(
      await screen.findByRole(
        "button",
        { name: /^编辑：/ },
        { timeout: 5_000 },
      ),
    );
    const editDialog = await screen.findByRole("dialog", {
      name: "编辑收入",
    });
    expect(
      within(editDialog).queryByRole("button", { name: /删除/ }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    await user.keyboard("{Escape}");
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    await user.click(screen.getByRole("button", { name: /^删除：/ }));
    const confirmation = await screen.findByRole("alertdialog", {
      name: "删除 Transaction？",
    });
    expect(confirmation).toBeVisible();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("rejects a protected deletion without hiding or recreating the Transaction", async () => {
    const user = userEvent.setup();
    let deletes = 0;
    mockLedger();
    server.use(
      getGetFinanceTransactionMockHandler(transactions[0]!),
      http.delete(
        "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
        () => {
          deletes += 1;
          return HttpResponse.json(
            {
              code: "finance_linked_record_protected",
              detail:
                "This record belongs to a confirmed Advance or Settlement and requires a coordinated Correction.",
              extensionMember: "kept for forward compatibility",
              status: 409,
              title: "Conflict",
              type: "about:blank",
            },
            { status: 409 },
          );
        },
      ),
    );
    renderRoute(`/finance/transactions/${transactionId}?ledger=${ledgerId}`);
    const deleteButton = await screen.findByRole(
      "button",
      { name: /^删除：/ },
      { timeout: 5_000 },
    );
    await user.click(deleteButton);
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
    expect(within(alert).getByText("Transaction")).toHaveAttribute(
      "lang",
      "en",
    );
    expect(deletes).toBe(1);
    expect(screen.getByText("Exact note")).toBeVisible();
    expect(
      screen.queryByRole("heading", { name: "Transaction 不可用" }),
    ).not.toBeInTheDocument();
    expect(dialog).toBeVisible();
    await user.keyboard("{Escape}");
    await waitFor(() =>
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument(),
    );
    await waitFor(() => expect(deleteButton).toHaveFocus());
    expect(screen.getByText("Exact note")).toBeVisible();
    expect(deletes).toBe(1);
  });

  it("excludes repeated confirmation, Cancel and Escape while deletion is pending", async () => {
    const user = userEvent.setup();
    let deletes = 0;
    let release!: () => void;
    const response = new Promise<void>((resolve) => {
      release = resolve;
    });
    mockLedger();
    server.use(
      getGetFinanceTransactionMockHandler(transactions[0]!),
      getListFinanceTransactionsMockHandler({ items: [], nextCursor: null }),
      http.delete(
        "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
        async () => {
          deletes += 1;
          await response;
          return new HttpResponse(null, { status: 204 });
        },
      ),
    );
    const { router } = renderRoute(
      `/finance/transactions/${transactionId}?ledger=${ledgerId}`,
    );
    await user.click(
      await screen.findByRole(
        "button",
        { name: /^删除：/ },
        { timeout: 5_000 },
      ),
    );
    const dialog = await screen.findByRole("alertdialog", {
      name: "删除 Transaction？",
    });
    await user.click(
      within(dialog).getByRole("button", { name: "删除 Transaction" }),
    );
    await waitFor(() => expect(deletes).toBe(1));
    expect(dialog).toHaveAttribute("aria-busy", "true");
    const cancel = within(dialog).getByRole("button", { name: "取消" });
    const pendingConfirm = within(dialog).getByRole("button", {
      name: "正在删除…",
    });
    expect(cancel).toBeDisabled();
    expect(pendingConfirm).toBeDisabled();
    fireEvent.click(pendingConfirm);
    fireEvent.click(pendingConfirm);
    await user.keyboard("{Escape}");
    expect(
      screen.getByRole("alertdialog", { name: "删除 Transaction？" }),
    ).toBeInTheDocument();
    expect(deletes).toBe(1);
    release();
    await waitFor(() =>
      expect(router.state.location.pathname).toBe("/finance/transactions"),
    );
    await waitFor(() =>
      expect(
        screen.getByRole("heading", { level: 1, name: "Transactions" }),
      ).toHaveFocus(),
    );
    expect(deletes).toBe(1);
  });

  it("cancels history deletion with Escape and restores the row menu trigger", async () => {
    const user = userEvent.setup();
    let deletes = 0;
    mockLedger();
    server.use(
      getListFinanceTransactionsMockHandler({
        items: [transactions[0]!],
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
    renderRoute(`/finance/transactions?ledger=${ledgerId}`);
    const { trigger } = await chooseHistoryAction(
      user,
      "income",
      "2026-08-16",
      transactionId,
      "删除",
    );
    const dialog = await screen.findByRole("alertdialog", {
      name: "删除 Transaction？",
    });
    expect(dialog).toHaveTextContent("Cash（已归档）");
    expect(dialog).toHaveTextContent("+9,007,199,254,740,993.25 USD");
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
    await waitFor(() => expect(trigger).toHaveFocus());
    expect(deletes).toBe(0);
  });

  it("keeps the English glossary boundary in a history deletion announcement", async () => {
    const user = userEvent.setup();
    let missing = false;
    mockLedger();
    server.use(
      getListFinanceTransactionsMockHandler(() => ({
        items: missing ? [] : [transactions[2]!],
        nextCursor: null,
      })),
      http.delete(
        "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
        () => {
          missing = true;
          return new HttpResponse(null, { status: 204 });
        },
      ),
    );
    renderRoute(`/finance/transactions?ledger=${ledgerId}`);
    await chooseHistoryAction(
      user,
      "internalTransfer",
      "2026-08-16",
      transactionId,
      "删除",
    );
    const dialog = await screen.findByRole("alertdialog", {
      name: "删除 Transaction？",
    });
    expect(dialog).toHaveTextContent("转出金额：");
    expect(dialog).toHaveTextContent("转入金额：");
    await user.click(
      within(dialog).getByRole("button", { name: "删除 Transaction" }),
    );
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent(
        "已删除 Internal Transfer。",
      ),
    );
    expect(
      within(screen.getByRole("status")).getByText("Internal Transfer"),
    ).toHaveAttribute("lang", "en");
  });

  it("announces unavailable history deletion and falls back to the stable heading without reinsertion", async () => {
    const user = userEvent.setup();
    let missing = false;
    let deletes = 0;
    let historyReads = 0;
    let posts = 0;
    mockLedger();
    server.use(
      http.get("*/api/finance/ledgers/:ledgerId/transactions", () => {
        historyReads += 1;
        return HttpResponse.json({
          items: missing ? [] : [transactions[0]!],
          nextCursor: null,
        });
      }),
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
    renderRoute(`/finance/transactions?ledger=${ledgerId}`);
    await chooseHistoryAction(
      user,
      "income",
      "2026-08-16",
      transactionId,
      "删除",
    );
    const dialog = await screen.findByRole("alertdialog", {
      name: "删除 Transaction？",
    });
    await user.click(
      within(dialog).getByRole("button", { name: "删除 Transaction" }),
    );
    await waitFor(() => expect(deletes).toBe(1));
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent(
        "此 Transaction 不可用，可能已被移除。",
      ),
    );
    await waitFor(() =>
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument(),
    );
    await waitFor(() => expect(historyReads).toBeGreaterThanOrEqual(2));
    expect(
      screen.queryByRole("row", { name: /^收入，2026-08-16/ }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("heading", { level: 1, name: "Transactions" }),
    ).toHaveFocus();
    expect(deletes).toBe(1);
    expect(posts).toBe(0);
  });
});
