import type { InfiniteData } from "@tanstack/react-query";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw/http";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  getGetBalanceAdjustmentContextQueryKey,
  getGetFinanceTransactionQueryKey,
  getListFinanceAccountsQueryKey,
  getListFinanceCategoriesQueryKey,
  getListFinanceCurrenciesQueryKey,
  getListFinanceTransactionsQueryKey,
} from "@/api/generated/core-console";
import {
  getGetFinanceTransactionMockHandler,
  getListFinanceCurrenciesMockHandler,
  getListFinanceTransactionsMockHandler,
} from "@/api/generated/core-console.msw";
import type {
  FinanceTransactionResponse,
  TransactionHistoryPageResponseOutput,
} from "@/api/generated/schemas";
import { clearTransactionHistoryReturn } from "@/components/finance/transaction-history-return";
import { server } from "@/mocks/server";
import { renderRoute } from "@/test/render";
import { getHistoryRow } from "@/test/transaction-history";
import {
  account,
  chooseHistoryAction,
  duplicateTransactionId,
  findStatusText,
  fullAccount,
  getAllStatusText,
  ledgerId,
  mockEditReferences,
  mockLedger,
  money,
  otherAccount,
  otherLedgerId,
  queryStatusText,
  transactionId,
  transactions,
} from "@/test/transaction-detail";

function editActionName(
  kind: "Income" | "Expense" | "Internal Transfer" | "Balance Adjustment",
) {
  const label = kind === "Income" ? "收入" : kind === "Expense" ? "支出" : kind;
  return new RegExp(`^编辑：${label}`);
}

function editDialogName(kind: string) {
  return kind === "Balance Adjustment"
    ? "编辑 Balance Adjustment"
    : kind === "Income"
      ? "编辑收入"
      : kind === "Expense"
        ? "编辑支出"
        : "编辑 Internal Transfer";
}

function editAmountLabel(kind: string) {
  return kind === "Balance Adjustment" ? "目标余额" : "金额";
}

function editNoteLabel(_kind: string) {
  return "备注";
}

function editSaveLabel(kind: string) {
  return kind === "Balance Adjustment" ? "保存调整" : "保存更改";
}

describe("Finance Transaction detail", () => {
  afterEach(() => {
    clearTransactionHistoryReturn();
    vi.restoreAllMocks();
  });

  it.each([
    [0, "Income", "categories", "Category"],
    [1, "Expense", "currencies", "币种"],
    [2, "Internal Transfer", "accounts", "Account"],
    [3, "Balance Adjustment", "currencies", "币种"],
    [3, "Balance Adjustment", "accounts", "Account"],
  ] as const)(
    "recovers %s %s editing after %s fails without resetting the draft",
    async (index, kind, dependency, label) => {
      const user = userEvent.setup();
      const requests: string[] = [];
      let failed = false;
      let hold = false;
      let release!: () => void;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      const transaction = transactions[index]!;
      mockLedger();
      mockEditReferences();
      server.use(
        getGetFinanceTransactionMockHandler(transaction),
        http.get(
          "*/api/finance/ledgers/:ledgerId/accounts/:accountId/balance-adjustment-context",
          ({ request }) => {
            requests.push("context");
            return HttpResponse.json({
              account,
              accountNature: "asset",
              derivedComparisonBalance: money,
              transactionDate: new URL(request.url).searchParams.get(
                "transactionDate",
              ),
            });
          },
        ),
        http.get(
          dependency === "currencies"
            ? "*/api/finance/currencies"
            : `*/api/finance/ledgers/:ledgerId/${dependency}`,
          async () => {
            requests.push(dependency);
            if (failed) return HttpResponse.json({}, { status: 503 });
            if (hold) await gate;
            return HttpResponse.json(
              dependency === "currencies"
                ? [{ code: "USD", minorUnit: 2 }]
                : dependency === "accounts"
                  ? [fullAccount(account), fullAccount(otherAccount)]
                  : [
                      {
                        id: "44444444-4444-4444-8444-444444444444",
                        name: "Food",
                        status: "archived",
                      },
                    ],
            );
          },
        ),
      );
      const { queryClient } = renderRoute(
        `/finance/transactions/${transactionId}?ledger=${ledgerId}`,
      );
      await user.click(
        await screen.findByRole(
          "button",
          { name: editActionName(kind) },
          { timeout: 5_000 },
        ),
      );
      const dialog = await screen.findByRole("dialog", {
        name: editDialogName(kind),
      });
      const amount = await within(dialog).findByLabelText(
        editAmountLabel(kind),
      );
      await waitFor(() => expect(amount).toBeEnabled());
      await user.clear(amount);
      await user.type(amount, "42.25");
      const note = within(dialog).getByLabelText(editNoteLabel(kind));
      await user.clear(note);
      await user.type(note, "Preserve edited draft");
      const key =
        dependency === "currencies"
          ? getListFinanceCurrenciesQueryKey()
          : dependency === "accounts"
            ? getListFinanceAccountsQueryKey(ledgerId)
            : getListFinanceCategoriesQueryKey(ledgerId);
      failed = true;
      await act(async () => {
        await queryClient.refetchQueries({ queryKey: key, exact: true });
      });
      expect(note).toHaveFocus();
      const retry = await within(dialog).findByRole("button", {
        name: `重试加载${label}`,
      });
      const before = [...requests];
      failed = false;
      hold = true;
      await user.click(retry);
      await within(dialog).findByText(
        (_, element) => element?.textContent === `正在重试加载${label}…`,
      );
      release();
      await within(dialog).findByText(
        (_, element) => element?.textContent === `${label}数据已恢复。`,
      );
      expect(retry).toHaveFocus();
      expect(amount).toHaveValue("42.25");
      expect(note).toHaveValue("Preserve edited draft");
      expect(requests).toEqual([...before, dependency]);
      expect(
        within(dialog).getByRole("button", {
          name: editSaveLabel(kind),
        }),
      ).toBeEnabled();
    },
  );

  it.each(
    (["id", "ledger", "kind"] as const).flatMap((mismatch) =>
      (["detail", "history"] as const).flatMap((entry) =>
        (["updated", "removed", "failed"] as const).map((outcome) => ({
          mismatch,
          entry,
          outcome,
        })),
      ),
    ),
  )(
    "owns a pending nonmatching $mismatch response from $entry through $outcome settlement",
    async ({ mismatch, entry, outcome }) => {
      const user = userEvent.setup();
      const adjustment = transactions[3]!;
      const updated = { ...adjustment, note: "Confirmed replacement" };
      const nonmatching =
        mismatch === "id"
          ? { ...adjustment, id: duplicateTransactionId }
          : mismatch === "ledger"
            ? { ...adjustment, ledgerId: otherLedgerId }
            : transactions[0]!;
      let detailResponse: FinanceTransactionResponse = adjustment;
      let puts = 0;
      let releasePut!: () => void;
      let releaseAccounts!: () => void;
      let holdAccounts = false;
      let heldAccountReads = 0;
      const putGate = new Promise<void>((resolve) => {
        releasePut = resolve;
      });
      const accountGate = new Promise<void>((resolve) => {
        releaseAccounts = resolve;
      });
      mockLedger();
      mockEditReferences();
      server.use(
        http.get("*/api/finance/ledgers/:ledgerId/accounts", async () => {
          if (holdAccounts) {
            heldAccountReads++;
            await accountGate;
          }
          return HttpResponse.json([
            fullAccount(account),
            fullAccount(otherAccount),
          ]);
        }),
        getListFinanceTransactionsMockHandler({
          items: [adjustment],
          nextCursor: null,
        }),
        http.get(
          "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
          () => HttpResponse.json(detailResponse),
        ),
        http.get(
          "*/api/finance/ledgers/:ledgerId/accounts/:accountId/balance-adjustment-context",
          () =>
            HttpResponse.json({
              account,
              accountNature: "asset",
              derivedComparisonBalance: { amount: "25.00", currency: "USD" },
              transactionDate: adjustment.transactionDate,
            }),
        ),
        http.put(
          "*/api/finance/ledgers/:ledgerId/balance-adjustments/:transactionId",
          async ({ params }) => {
            expect(params.ledgerId).toBe(ledgerId);
            expect(params.transactionId).toBe(transactionId);
            puts++;
            await putGate;
            if (outcome === "failed" && puts === 1)
              return HttpResponse.json(
                {
                  code: "database_unavailable",
                  detail: "Unavailable",
                  status: 503,
                  title: "Unavailable",
                  type: "about:blank",
                },
                { status: 503 },
              );
            return HttpResponse.json(
              outcome === "removed"
                ? { outcome, transaction: null }
                : { outcome: "updated", transaction: updated },
            );
          },
        ),
      );
      const { queryClient } = renderRoute(
        `/finance/transactions?ledger=${ledgerId}`,
      );
      const historyMore = await screen.findByRole(
        "button",
        { name: new RegExp(`更多操作：Balance Adjustment.*${transactionId}`) },
        { timeout: 5_000 },
      );
      if (entry === "detail") {
        await user.click(
          screen.getByRole("link", {
            name: new RegExp(`查看明细：Balance Adjustment.*${transactionId}`),
          }),
        );
        await user.click(
          await screen.findByRole("button", {
            name: /^编辑：Balance Adjustment/,
          }),
        );
      } else {
        await user.click(historyMore);
        await user.click(
          await screen.findByRole("menuitem", {
            name: new RegExp(`编辑：Balance Adjustment.*${transactionId}`),
          }),
        );
      }
      const dialog = await screen.findByRole("dialog", {
        name: "编辑 Balance Adjustment",
      });
      const labelledBy = dialog.getAttribute("aria-labelledby");
      const describedBy = dialog.getAttribute("aria-describedby");
      const expectAccessibleDialog = () => {
        expect(dialog).toHaveAccessibleName("编辑 Balance Adjustment");
        expect(dialog).toHaveAccessibleDescription(
          "查看不含此 Balance Adjustment 的余额与 Account 性质，再填写该日结束时已知的实际目标余额。",
        );
        expect(dialog).toHaveAttribute("aria-labelledby", labelledBy);
        expect(dialog).toHaveAttribute("aria-describedby", describedBy);
        for (const ids of [labelledBy, describedBy]) {
          expect(ids).toBeTruthy();
          for (const id of ids!.split(/\s+/))
            expect(document.getElementById(id)).toBeVisible();
        }
      };
      const target = within(dialog).getByRole("textbox", {
        name: "目标余额",
      });
      await waitFor(() => expect(target).toBeEnabled());
      expectAccessibleDialog();
      await user.type(target, "30.00");
      const note = within(dialog).getByRole("textbox", { name: "备注" });
      await user.clear(note);
      await user.type(note, "Keep the pinned draft");
      holdAccounts = true;
      await user.click(
        within(dialog).getByRole("button", { name: "保存调整" }),
      );
      await waitFor(() => expect(puts).toBe(1));
      const detailKey = getGetFinanceTransactionQueryKey(
        ledgerId,
        transactionId,
      );
      try {
        detailResponse = nonmatching;
        await act(async () => {
          await queryClient.refetchQueries({
            queryKey: detailKey,
            exact: true,
          });
        });
        expect(
          queryClient.getQueryData<{ data: FinanceTransactionResponse }>(
            detailKey,
          )?.data,
        ).toEqual(nonmatching);
        expect(target).toBeInTheDocument();
        expect(target).toHaveValue("30.00");
        expect(note).toHaveValue("Keep the pinned draft");
        expect(dialog).toHaveAttribute("aria-busy", "true");
        expect(
          within(dialog).getByRole("button", { name: "取消" }),
        ).toBeDisabled();
        expect(
          within(dialog).getByRole("button", { name: "正在保存调整…" }),
        ).toBeDisabled();
        await user.keyboard("{Escape}");
        expect(dialog).toBeInTheDocument();
        expect(target).toBeVisible();
        expect(target).toHaveValue("30.00");
        expect(puts).toBe(1);
        releasePut();
        if (outcome === "failed") {
          // The mismatching read may drive recovery only after authority is released.
          await waitFor(() =>
            expect(dialog).toHaveAttribute("aria-busy", "false"),
          );
          expect(
            within(dialog).getByRole("button", { name: "取消" }),
          ).toBeEnabled();
          expect(
            queryStatusText("已更新Balance Adjustment。"),
          ).not.toBeInTheDocument();
          expect(
            queryStatusText("已移除Balance Adjustment。"),
          ).not.toBeInTheDocument();
          expectAccessibleDialog();
          detailResponse = adjustment;
          await user.click(
            within(dialog).getByRole("button", { name: "重试" }),
          );
          const recoveredTarget = await within(dialog).findByRole("textbox", {
            name: "目标余额",
          });
          await waitFor(() => expect(recoveredTarget).toBeEnabled());
          expectAccessibleDialog();
          expect(recoveredTarget).toHaveValue("30.00");
          expect(
            within(dialog).getByRole("textbox", { name: "备注" }),
          ).toHaveValue("Keep the pinned draft");
          await user.click(
            within(dialog).getByRole("button", { name: "保存调整" }),
          );
        }
        // Mutation settlement is not the end of authority: reconciliation still
        // has a held Account refresh, and another detail response must not exit.
        await waitFor(() => expect(heldAccountReads).toBeGreaterThan(0));
        detailResponse = nonmatching;
        await act(async () => {
          await queryClient.refetchQueries({
            queryKey: detailKey,
            exact: true,
          });
        });
        await user.keyboard("{Escape}");
        expect(target).toBeVisible();
        expect(dialog).toHaveAttribute("aria-busy", "true");
        expect(
          within(dialog).getByRole("button", { name: "取消" }),
        ).toBeDisabled();
        detailResponse = updated;
        releaseAccounts();
        const message =
          entry === "history"
            ? outcome === "removed"
              ? "已移除Balance Adjustment。"
              : "已更新Balance Adjustment。"
            : outcome === "removed"
              ? "已移除Balance Adjustment。"
              : "已更新Balance Adjustment。";
        await waitFor(() => {
          expect(
            screen.queryByRole("dialog", { name: "编辑 Balance Adjustment" }),
          ).not.toBeInTheDocument();
          expect(screen.getByRole("status")).toHaveTextContent(message);
        });
        expect(getAllStatusText(message)).toHaveLength(1);
        expect(puts).toBe(outcome === "failed" ? 2 : 1);
        const history = queryClient
          .getQueriesData<{ pages: { items: FinanceTransactionResponse[] }[] }>(
            {
              queryKey: getListFinanceTransactionsQueryKey(ledgerId),
            },
          )
          .flatMap(
            ([, data]) => data?.pages.flatMap((page) => page.items) ?? [],
          );
        if (outcome === "removed") {
          expect(history).not.toContainEqual(
            expect.objectContaining({ id: transactionId }),
          );
        } else {
          expect(
            queryClient.getQueryData<{ data: FinanceTransactionResponse }>(
              detailKey,
            )?.data,
          ).toEqual(updated);
          expect(history).toContainEqual(updated);
          await user.click(
            entry === "detail"
              ? screen.getByRole("button", {
                  name: /^编辑：Balance Adjustment/,
                })
              : within(
                  getHistoryRow(
                    "balanceAdjustment",
                    "2026-08-16",
                    transactionId,
                  ),
                ).getByRole("button", { name: /^更多操作：/ }),
          );
          if (entry === "history")
            await user.click(
              await screen.findByRole("menuitem", {
                name: new RegExp(`^编辑：Balance Adjustment.*${transactionId}`),
              }),
            );
          const nextDialog = await screen.findByRole("dialog", {
            name: "编辑 Balance Adjustment",
          });
          await waitFor(() =>
            expect(
              within(nextDialog).getByRole("textbox", {
                name: "目标余额",
              }),
            ).toBeEnabled(),
          );
          await user.click(
            within(nextDialog).getByRole("button", { name: "取消" }),
          );
          await waitFor(() => expect(nextDialog).not.toBeInTheDocument());
        }
      } finally {
        releasePut();
        releaseAccounts();
      }
    },
  );

  it("settles missing-Transaction cleanup before releasing a failed session during conflict recovery", async () => {
    const user = userEvent.setup();
    const adjustment = transactions[3]!;
    let puts = 0;
    let recoveryReads = 0;
    let releaseRecovery!: () => void;
    const recoveryGate = new Promise<void>((resolve) => {
      releaseRecovery = resolve;
    });
    mockLedger();
    mockEditReferences();
    server.use(
      getGetFinanceTransactionMockHandler(adjustment),
      http.get(
        "*/api/finance/ledgers/:ledgerId/accounts/:accountId/balance-adjustment-context",
        async () => {
          if (puts) {
            recoveryReads++;
            await recoveryGate;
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
          }
          return HttpResponse.json({
            account,
            accountNature: "asset",
            derivedComparisonBalance: { amount: "25.00", currency: "USD" },
            transactionDate: adjustment.transactionDate,
          });
        },
      ),
      http.put(
        "*/api/finance/ledgers/:ledgerId/balance-adjustments/:transactionId",
        () => {
          puts++;
          return HttpResponse.json(
            {
              code: "account_balance_changed",
              detail: "Balance changed",
              status: 409,
              title: "Conflict",
              type: "about:blank",
            },
            { status: 409 },
          );
        },
      ),
    );
    const { queryClient } = renderRoute(
      `/finance/transactions/${transactionId}?ledger=${ledgerId}`,
    );
    const historyKey = getListFinanceTransactionsQueryKey(ledgerId);
    queryClient.setQueryData<
      InfiniteData<TransactionHistoryPageResponseOutput, string | undefined>
    >(historyKey, {
      pages: [{ items: [adjustment], nextCursor: null }],
      pageParams: [undefined],
    });
    await user.click(
      await screen.findByRole("button", { name: /^编辑：Balance Adjustment/ }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "编辑 Balance Adjustment",
    });
    const target = within(dialog).getByRole("textbox", {
      name: "目标余额",
    });
    await waitFor(() => expect(target).toBeEnabled());
    await user.type(target, "30.00");
    await user.click(within(dialog).getByRole("button", { name: "保存调整" }));
    try {
      await waitFor(() => expect(recoveryReads).toBe(1));
      server.use(
        getGetFinanceTransactionMockHandler({
          ...adjustment,
          id: duplicateTransactionId,
        }),
      );
      await act(async () => {
        await queryClient.refetchQueries({
          queryKey: getGetFinanceTransactionQueryKey(ledgerId, transactionId),
          exact: true,
        });
      });
      await user.keyboard("{Escape}");
      expect(target).toBeVisible();
      expect(target).toHaveValue("30.00");
      expect(dialog).toHaveAttribute("aria-busy", "true");
      expect(
        within(dialog).getByRole("button", { name: "取消" }),
      ).toBeDisabled();
      // Record the cache at the observable authority-release boundary, rather
      // than allowing a later child effect or history refetch to repair it.
      const historyAtRelease: unknown[] = [];
      const observer = new MutationObserver(() => {
        if (!dialog.isConnected || dialog.getAttribute("aria-busy") === "false")
          historyAtRelease.push(queryClient.getQueryData(historyKey));
      });
      observer.observe(document.body, {
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: ["aria-busy"],
      });
      try {
        releaseRecovery();
        await waitFor(() => {
          expect(
            screen.queryByRole("dialog", { name: "编辑 Balance Adjustment" }),
          ).not.toBeInTheDocument();
          expect(screen.getByRole("status")).toHaveTextContent(
            "此 Transaction 不可用，可能已被移除。",
          );
        });
        expect(historyAtRelease.length).toBeGreaterThan(0);
        for (const history of historyAtRelease)
          expect(history).toMatchObject({ pages: [{ items: [] }] });
        expect(puts).toBe(1);
      } finally {
        observer.disconnect();
      }
    } finally {
      releaseRecovery();
    }
  });

  it("replaces an archived Account Adjustment from authoritative context with exact Money", async () => {
    const user = userEvent.setup();
    const adjustment = transactions[3]!;
    const requests: unknown[] = [];
    mockLedger();
    mockEditReferences();
    server.use(
      getGetFinanceTransactionMockHandler(adjustment),
      http.get(
        "*/api/finance/ledgers/:ledgerId/accounts/:accountId/balance-adjustment-context",
        ({ request, params }) => {
          const url = new URL(request.url);
          expect(params.accountId).toBe(account.id);
          expect(url.searchParams.get("replacingTransactionId")).toBe(
            transactionId,
          );
          return HttpResponse.json({
            account,
            accountNature: "asset",
            derivedComparisonBalance: money,
            transactionDate: "2026-08-16",
          });
        },
      ),
      http.put(
        "*/api/finance/ledgers/:ledgerId/balance-adjustments/:transactionId",
        async ({ request }) => {
          requests.push(await request.json());
          return HttpResponse.json({
            outcome: "updated",
            transaction: {
              ...adjustment,
              correctionDelta: { amount: "1.00", currency: "USD" },
            },
          });
        },
      ),
    );
    renderRoute(`/finance/transactions/${transactionId}?ledger=${ledgerId}`);

    await user.click(
      await screen.findByRole(
        "button",
        { name: /^编辑：Balance Adjustment/ },
        { timeout: 5_000 },
      ),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "编辑 Balance Adjustment",
    });
    expect(
      within(dialog).getByRole("combobox", { name: "Account" }),
    ).toHaveValue(account.id);
    expect(
      within(dialog).getByRole("option", { name: /Cash.*（已归档）/ }),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(
        within(dialog).getByRole("textbox", { name: "目标余额" }),
      ).toBeEnabled(),
    );
    await user.type(
      within(dialog).getByRole("textbox", { name: "目标余额" }),
      "9007199254740994.25",
    );
    await user.click(within(dialog).getByRole("button", { name: "保存调整" }));
    await waitFor(() => expect(requests).toHaveLength(1));
    expect(requests[0]).toEqual({
      accountId: account.id,
      expectedAccountNature: "asset",
      expectedDerivedBalance: money,
      note: "Exact note",
      targetBalance: { amount: "9007199254740994.25", currency: "USD" },
      transactionDate: "2026-08-16",
    });
    await waitFor(
      () => {
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
        expect(screen.getByRole("status")).toHaveTextContent(
          "已更新Balance Adjustment。",
        );
      },
      { timeout: 10_000 },
    );
  }, 15_000);

  it.each([
    {
      code: "account_balance_changed",
      title: /余额已变化/,
      amount: "9007199254740995.25",
      nature: "asset",
    },
    {
      code: "finance_account_semantics_changed",
      title: /性质已变化/,
      amount: money.amount,
      nature: "liability",
    },
  ] as const)(
    "requires review and a new submit after $code",
    async ({ code, title, amount, nature }) => {
      const user = userEvent.setup();
      const adjustment = transactions[3]!;
      const bodies: unknown[] = [];
      let contextReads = 0;
      mockLedger();
      mockEditReferences();
      server.use(
        getGetFinanceTransactionMockHandler(adjustment),
        http.get(
          "*/api/finance/ledgers/:ledgerId/accounts/:accountId/balance-adjustment-context",
          ({ request }) => {
            contextReads++;
            const url = new URL(request.url);
            return HttpResponse.json({
              account,
              accountNature: contextReads === 1 ? "asset" : nature,
              derivedComparisonBalance: {
                amount: contextReads === 1 ? money.amount : amount,
                currency: "USD",
              },
              transactionDate: url.searchParams.get("transactionDate"),
            });
          },
        ),
        http.put(
          "*/api/finance/ledgers/:ledgerId/balance-adjustments/:transactionId",
          async ({ request }) => {
            bodies.push(await request.json());
            if (bodies.length === 1)
              return HttpResponse.json(
                {
                  code,
                  detail: "Changed",
                  status: 409,
                  title: "Conflict",
                  type: "about:blank",
                },
                { status: 409 },
              );
            return HttpResponse.json({
              outcome: "updated",
              transaction: adjustment,
            });
          },
        ),
      );
      renderRoute(`/finance/transactions/${transactionId}?ledger=${ledgerId}`);
      await user.click(
        await screen.findByRole(
          "button",
          { name: /^编辑：Balance Adjustment/ },
          { timeout: 5_000 },
        ),
      );
      const dialog = await screen.findByRole("dialog", {
        name: "编辑 Balance Adjustment",
      });
      const target = within(dialog).getByRole("textbox", {
        name: "目标余额",
      });
      await waitFor(() => expect(target).toBeEnabled());
      await user.type(target, "9007199254740994.25");
      await user.click(
        within(dialog).getByRole("button", { name: "保存调整" }),
      );
      expect(await within(dialog).findByText(title)).toBeVisible();
      expect(target).toHaveValue("9007199254740994.25");
      expect(within(dialog).getByRole("textbox", { name: "备注" })).toHaveValue(
        "Exact note",
      );
      expect(bodies).toHaveLength(1);
      expect(
        within(dialog).getByText(/仅当目标仍然正确时再明确提交/),
      ).toBeVisible();
      await user.click(
        within(dialog).getByRole("button", { name: "保存调整" }),
      );
      await waitFor(() => expect(bodies).toHaveLength(2));
      expect(bodies[1]).toMatchObject({
        accountId: account.id,
        expectedAccountNature: nature,
        expectedDerivedBalance: { amount, currency: "USD" },
        targetBalance: { amount: "9007199254740994.25", currency: "USD" },
      });
    },
  );

  it("removes a zero-delta replacement and shows distinct accessible feedback", async () => {
    const user = userEvent.setup();
    const adjustment = transactions[3]!;
    mockLedger();
    mockEditReferences();
    server.use(
      getGetFinanceTransactionMockHandler(adjustment),
      http.get(
        "*/api/finance/ledgers/:ledgerId/accounts/:accountId/balance-adjustment-context",
        () =>
          HttpResponse.json({
            account,
            accountNature: "asset",
            derivedComparisonBalance: { amount: "25.00", currency: "USD" },
            transactionDate: adjustment.transactionDate,
          }),
      ),
      http.put(
        "*/api/finance/ledgers/:ledgerId/balance-adjustments/:transactionId",
        () => HttpResponse.json({ outcome: "removed", transaction: null }),
      ),
    );
    renderRoute(`/finance/transactions/${transactionId}?ledger=${ledgerId}`);
    await user.click(
      await screen.findByRole(
        "button",
        { name: /^编辑：Balance Adjustment/ },
        { timeout: 5_000 },
      ),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "编辑 Balance Adjustment",
    });
    const target = within(dialog).getByRole("textbox", {
      name: "目标余额",
    });
    await waitFor(() => expect(target).toBeEnabled());
    await user.type(target, "25.00");
    await user.click(within(dialog).getByRole("button", { name: "保存调整" }));
    expect(
      await screen.findByRole("heading", { name: "Transaction 不可用" }),
    ).toBeVisible();
    expect(screen.getByRole("status")).toHaveTextContent(
      "已移除Balance Adjustment。",
    );
    expect(screen.queryByText("Exact note")).not.toBeInTheDocument();
  });

  it("keeps a pending zero-delta replacement authoritative after a concurrent detail 404", async () => {
    const user = userEvent.setup();
    const adjustment = transactions[3]!;
    let detailMissing = false;
    let detail404s = 0;
    let puts = 0;
    let releasePut!: () => void;
    const putGate = new Promise<void>((resolve) => {
      releasePut = resolve;
    });
    mockLedger();
    mockEditReferences();
    server.use(
      http.get(
        "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
        () => {
          if (!detailMissing) return HttpResponse.json(adjustment);
          detail404s++;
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
      http.get(
        "*/api/finance/ledgers/:ledgerId/accounts/:accountId/balance-adjustment-context",
        () =>
          HttpResponse.json({
            account,
            accountNature: "asset",
            derivedComparisonBalance: { amount: "25.00", currency: "USD" },
            transactionDate: adjustment.transactionDate,
          }),
      ),
      http.put(
        "*/api/finance/ledgers/:ledgerId/balance-adjustments/:transactionId",
        async () => {
          puts++;
          await putGate;
          return HttpResponse.json({ outcome: "removed", transaction: null });
        },
      ),
    );
    const { queryClient } = renderRoute(
      `/finance/transactions/${transactionId}?ledger=${ledgerId}`,
    );
    await user.click(
      await screen.findByRole(
        "button",
        { name: /^编辑：Balance Adjustment/ },
        { timeout: 5_000 },
      ),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "编辑 Balance Adjustment",
    });
    const target = within(dialog).getByRole("textbox", {
      name: "目标余额",
    });
    await waitFor(() => expect(target).toBeEnabled());
    await user.type(target, "25.00");
    await user.click(within(dialog).getByRole("button", { name: "保存调整" }));
    await waitFor(() => expect(puts).toBe(1));

    detailMissing = true;
    await act(async () => {
      await queryClient.refetchQueries({
        queryKey: getGetFinanceTransactionQueryKey(ledgerId, transactionId),
        exact: true,
      });
    });
    expect(detail404s).toBe(1);
    expect(
      queryClient.getQueryState(
        getGetFinanceTransactionQueryKey(ledgerId, transactionId),
      )?.error,
    ).toMatchObject({ status: 404 });
    await act(async () => {
      await Promise.resolve();
    });
    expect(
      screen.getByRole("dialog", { name: "编辑 Balance Adjustment" }),
    ).toBeVisible();
    expect(
      within(dialog).getByRole("textbox", { name: "目标余额" }),
    ).toHaveValue("25.00");
    expect(
      screen.queryByText("此 Transaction 不可用，可能已被移除。"),
    ).not.toBeInTheDocument();
    expect(puts).toBe(1);

    releasePut();
    await waitFor(() => {
      expect(
        screen.queryByRole("dialog", { name: "编辑 Balance Adjustment" }),
      ).not.toBeInTheDocument();
      expect(
        screen.getByRole("heading", { name: "Transaction 不可用" }),
      ).toBeVisible();
      expect(screen.getByRole("status")).toHaveTextContent(
        "已移除Balance Adjustment。",
      );
    });
    expect(getAllStatusText("已移除Balance Adjustment。")).toHaveLength(1);
    expect(
      screen.queryByText("此 Transaction 不可用，可能已被移除。"),
    ).not.toBeInTheDocument();
    expect(puts).toBe(1);
  });

  it.each(["removed", "failed"] as const)(
    "keeps a pending replacement authoritative after a concurrent context 404: %s",
    async (outcome) => {
      const user = userEvent.setup();
      const adjustment = transactions[3]!;
      let contextMissing = false;
      let context404s = 0;
      let puts = 0;
      let releasePut!: () => void;
      const putGate = new Promise<void>((resolve) => {
        releasePut = resolve;
      });
      mockLedger();
      mockEditReferences();
      server.use(
        getGetFinanceTransactionMockHandler(adjustment),
        http.get(
          "*/api/finance/ledgers/:ledgerId/accounts/:accountId/balance-adjustment-context",
          () => {
            if (!contextMissing)
              return HttpResponse.json({
                account,
                accountNature: "asset",
                derivedComparisonBalance: { amount: "25.00", currency: "USD" },
                transactionDate: adjustment.transactionDate,
              });
            context404s++;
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
        http.put(
          "*/api/finance/ledgers/:ledgerId/balance-adjustments/:transactionId",
          async () => {
            puts++;
            await putGate;
            return outcome === "removed"
              ? HttpResponse.json({ outcome: "removed", transaction: null })
              : HttpResponse.json(
                  {
                    code: "database_unavailable",
                    detail: "Unavailable",
                    status: 503,
                    title: "Unavailable",
                    type: "about:blank",
                  },
                  { status: 503 },
                );
          },
        ),
      );
      const { queryClient } = renderRoute(
        `/finance/transactions/${transactionId}?ledger=${ledgerId}`,
      );
      await user.click(
        await screen.findByRole(
          "button",
          { name: /^编辑：Balance Adjustment/ },
          { timeout: 5_000 },
        ),
      );
      const dialog = await screen.findByRole("dialog", {
        name: "编辑 Balance Adjustment",
      });
      const target = within(dialog).getByRole("textbox", {
        name: "目标余额",
      });
      await waitFor(() => expect(target).toBeEnabled());
      await user.type(target, "25.00");
      await user.click(
        within(dialog).getByRole("button", { name: "保存调整" }),
      );
      await waitFor(() => expect(puts).toBe(1));

      const contextKey = getGetBalanceAdjustmentContextQueryKey(
        ledgerId,
        account.id,
        {
          transactionDate: adjustment.transactionDate,
          replacingTransactionId: transactionId,
        },
      );
      contextMissing = true;
      await act(async () => {
        await queryClient.refetchQueries({ queryKey: contextKey, exact: true });
      });
      expect(context404s).toBe(1);
      expect(queryClient.getQueryState(contextKey)?.error).toMatchObject({
        status: 404,
      });
      await act(async () => {
        await Promise.resolve();
      });
      expect(
        screen.getByRole("dialog", { name: "编辑 Balance Adjustment" }),
      ).toBeVisible();
      expect(
        within(dialog).getByRole("textbox", { name: "目标余额" }),
      ).toHaveValue("25.00");
      expect(
        screen.queryByText("此 Transaction 不可用，可能已被移除。"),
      ).not.toBeInTheDocument();
      expect(puts).toBe(1);

      releasePut();
      await waitFor(() => {
        expect(
          screen.queryByRole("dialog", { name: "编辑 Balance Adjustment" }),
        ).not.toBeInTheDocument();
        expect(
          screen.getByRole("heading", { name: "Transaction 不可用" }),
        ).toBeVisible();
        expect(screen.getByRole("status")).toHaveTextContent(
          outcome === "removed"
            ? "已移除Balance Adjustment。"
            : "此 Transaction 不可用，可能已被移除。",
        );
      });
      if (outcome === "removed") {
        expect(getAllStatusText("已移除Balance Adjustment。")).toHaveLength(1);
        expect(
          screen.queryByText("此 Transaction 不可用，可能已被移除。"),
        ).not.toBeInTheDocument();
      } else {
        expect(
          queryStatusText("已移除Balance Adjustment。"),
        ).not.toBeInTheDocument();
      }
      expect(puts).toBe(1);
    },
  );

  it.each([
    { source: "detail", history: "held", order: "before" },
    { source: "context", history: "failed", order: "before" },
    { source: "detail", history: "failed", order: "after" },
    { source: "context", history: "held", order: "after" },
  ] as const)(
    "cleans stale history when $source 404 arrives $order a failed PUT with $history history refresh",
    async ({ source, history, order }) => {
      const user = userEvent.setup();
      const adjustment = transactions[3]!;
      let detailMissing = false;
      let contextMissing = false;
      let historyReads = 0;
      let puts = 0;
      let releasePut!: () => void;
      let releaseHistory!: () => void;
      const putGate = new Promise<void>((resolve) => {
        releasePut = resolve;
      });
      const historyGate = new Promise<void>((resolve) => {
        releaseHistory = resolve;
      });
      const missing = {
        code: "finance_transaction_not_found",
        detail: "Missing",
        status: 404,
        title: "Not found",
        type: "about:blank",
      };
      mockLedger();
      mockEditReferences();
      server.use(
        getListFinanceTransactionsMockHandler({
          items: [adjustment],
          nextCursor: null,
        }),
        http.get(
          "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
          () =>
            detailMissing
              ? HttpResponse.json(missing, { status: 404 })
              : HttpResponse.json(adjustment),
        ),
        http.get(
          "*/api/finance/ledgers/:ledgerId/accounts/:accountId/balance-adjustment-context",
          () =>
            contextMissing
              ? HttpResponse.json(missing, { status: 404 })
              : HttpResponse.json({
                  account,
                  accountNature: "asset",
                  derivedComparisonBalance: {
                    amount: "25.00",
                    currency: "USD",
                  },
                  transactionDate: adjustment.transactionDate,
                }),
        ),
        http.put(
          "*/api/finance/ledgers/:ledgerId/balance-adjustments/:transactionId",
          async () => {
            puts++;
            await putGate;
            return HttpResponse.json(
              {
                code: "database_unavailable",
                detail: "Unavailable",
                status: 503,
                title: "Unavailable",
                type: "about:blank",
              },
              { status: 503 },
            );
          },
        ),
      );
      const { queryClient } = renderRoute(
        `/finance/transactions?ledger=${ledgerId}`,
      );
      await screen.findByRole(
        "button",
        { name: new RegExp(`更多操作：Balance Adjustment.*${transactionId}`) },
        { timeout: 5_000 },
      );
      server.use(
        http.get("*/api/finance/ledgers/:ledgerId/transactions", async () => {
          historyReads++;
          if (history === "held") await historyGate;
          return history === "held"
            ? HttpResponse.json({ items: [], nextCursor: null })
            : HttpResponse.json(
                {
                  code: "database_unavailable",
                  detail: "Unavailable",
                  status: 503,
                  title: "Unavailable",
                  type: "about:blank",
                },
                { status: 503 },
              );
        }),
      );
      await user.click(
        screen.getByRole("link", {
          name: new RegExp(`查看明细：Balance Adjustment.*${transactionId}`),
        }),
      );
      await user.click(
        await screen.findByRole("button", {
          name: /^编辑：Balance Adjustment/,
        }),
      );
      const dialog = await screen.findByRole("dialog", {
        name: "编辑 Balance Adjustment",
      });
      const target = within(dialog).getByRole("textbox", {
        name: "目标余额",
      });
      await waitFor(() => expect(target).toBeEnabled());
      await user.type(target, "25.00");
      await user.click(
        within(dialog).getByRole("button", { name: "保存调整" }),
      );
      await waitFor(() => expect(puts).toBe(1));
      if (order === "after") {
        releasePut();
        expect(await within(dialog).findByText(/无法替换此/)).toBeVisible();
      }
      if (source === "detail") detailMissing = true;
      else contextMissing = true;
      await act(async () => {
        await queryClient.refetchQueries({
          queryKey:
            source === "detail"
              ? getGetFinanceTransactionQueryKey(ledgerId, transactionId)
              : getGetBalanceAdjustmentContextQueryKey(ledgerId, account.id, {
                  transactionDate: adjustment.transactionDate,
                  replacingTransactionId: transactionId,
                }),
          exact: true,
        });
        await Promise.resolve();
      });
      if (order === "before") {
        expect(
          screen.getByRole("dialog", { name: "编辑 Balance Adjustment" }),
        ).toBeVisible();
        releasePut();
      }
      await waitFor(() =>
        expect(screen.getByRole("status")).toHaveTextContent(
          "此 Transaction 不可用，可能已被移除。",
        ),
      );
      const cachedHistory = queryClient.getQueriesData<{
        pages: { items: { id: string }[] }[];
      }>({
        queryKey: getListFinanceTransactionsQueryKey(ledgerId),
      });
      expect(cachedHistory.length).toBeGreaterThan(0);
      expect(
        cachedHistory.flatMap(
          ([, data]) => data?.pages.flatMap((page) => page.items) ?? [],
        ),
      ).not.toContainEqual(expect.objectContaining({ id: transactionId }));
      const unavailable = screen.getByRole("heading", {
        name: "Transaction 不可用",
      }).parentElement;
      await user.click(
        within(unavailable!).getByRole("link", { name: "前往 Transactions" }),
      );
      await waitFor(() => expect(historyReads).toBeGreaterThan(0));
      expect(
        screen.queryByRole("row", { name: /^Balance Adjustment，/ }),
      ).not.toBeInTheDocument();
      releaseHistory();
      expect(puts).toBe(1);
    },
  );

  it.each([
    { source: "detail", outcome: "updated" },
    { source: "context", outcome: "removed" },
  ] as const)(
    "lets a confirmed $outcome supersede a $source 404 after the PUT response",
    async ({ source, outcome }) => {
      const user = userEvent.setup();
      const adjustment = transactions[3]!;
      const updated = {
        ...adjustment,
        correctionDelta: { amount: "5.00", currency: "USD" },
      };
      let holdAccounts = false;
      let heldAccountReads = 0;
      let releaseAccounts!: () => void;
      const accountGate = new Promise<void>((resolve) => {
        releaseAccounts = resolve;
      });
      let detailMissing = false;
      let contextMissing = false;
      let missingReads = 0;
      let puts = 0;
      mockLedger();
      server.use(
        http.get("*/api/finance/ledgers/:ledgerId/accounts", async () => {
          if (holdAccounts) {
            heldAccountReads++;
            await accountGate;
          }
          return HttpResponse.json([
            fullAccount(account),
            fullAccount(otherAccount),
          ]);
        }),
        getListFinanceCurrenciesMockHandler([{ code: "USD", minorUnit: 2 }]),
        http.get(
          "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
          () => {
            if (detailMissing) {
              missingReads++;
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
            }
            return HttpResponse.json(adjustment);
          },
        ),
        http.get(
          "*/api/finance/ledgers/:ledgerId/accounts/:accountId/balance-adjustment-context",
          () => {
            if (contextMissing) {
              missingReads++;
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
            }
            return HttpResponse.json({
              account,
              accountNature: "asset",
              derivedComparisonBalance: { amount: "25.00", currency: "USD" },
              transactionDate: adjustment.transactionDate,
            });
          },
        ),
        http.put(
          "*/api/finance/ledgers/:ledgerId/balance-adjustments/:transactionId",
          () => {
            puts++;
            return HttpResponse.json(
              outcome === "updated"
                ? { outcome, transaction: updated }
                : { outcome, transaction: null },
            );
          },
        ),
      );
      const { queryClient } = renderRoute(
        `/finance/transactions/${transactionId}?ledger=${ledgerId}`,
      );
      await user.click(
        await screen.findByRole(
          "button",
          { name: /^编辑：Balance Adjustment/ },
          { timeout: 5_000 },
        ),
      );
      const dialog = await screen.findByRole("dialog", {
        name: "编辑 Balance Adjustment",
      });
      const target = within(dialog).getByRole("textbox", {
        name: "目标余额",
      });
      await waitFor(() => expect(target).toBeEnabled());
      await user.type(target, outcome === "updated" ? "30.00" : "25.00");
      holdAccounts = true;
      await user.click(
        within(dialog).getByRole("button", { name: "保存调整" }),
      );
      await waitFor(() => expect(heldAccountReads).toBeGreaterThan(0));
      expect(puts).toBe(1);

      if (source === "detail") detailMissing = true;
      else contextMissing = true;
      const queryKey =
        source === "detail"
          ? getGetFinanceTransactionQueryKey(ledgerId, transactionId)
          : getGetBalanceAdjustmentContextQueryKey(ledgerId, account.id, {
              transactionDate: adjustment.transactionDate,
              replacingTransactionId: transactionId,
            });
      await act(async () => {
        await queryClient.refetchQueries({ queryKey, exact: true });
        await Promise.resolve();
      });
      expect(missingReads).toBeGreaterThan(0);
      expect(
        screen.getByRole("dialog", { name: "编辑 Balance Adjustment" }),
      ).toBeVisible();
      releaseAccounts();
      if (outcome === "updated") {
        await waitFor(() => {
          expect(screen.getByRole("status")).toHaveTextContent(
            "已更新Balance Adjustment。",
          );
          expect(
            screen.queryByRole("dialog", { name: "编辑 Balance Adjustment" }),
          ).not.toBeInTheDocument();
        });
        expect(
          queryClient.getQueryState(
            getGetFinanceTransactionQueryKey(ledgerId, transactionId),
          )?.status,
        ).toBe("success");
        expect(
          queryClient.getQueryData<{
            data: { correctionDelta: { amount: string } };
          }>(getGetFinanceTransactionQueryKey(ledgerId, transactionId))?.data
            .correctionDelta.amount,
        ).toBe("5.00");
        expect(
          screen.queryByRole("heading", { name: "Transaction 不可用" }),
        ).not.toBeInTheDocument();
      } else {
        await waitFor(() => {
          expect(screen.getByRole("status")).toHaveTextContent(
            "已移除Balance Adjustment。",
          );
          expect(
            screen.getByRole("heading", { name: "Transaction 不可用" }),
          ).toBeVisible();
        });
        expect(getAllStatusText("已移除Balance Adjustment。")).toHaveLength(1);
      }
      expect(puts).toBe(1);
    },
  );

  it("keeps the replacement session mounted while detail reloads during a pending PUT", async () => {
    const user = userEvent.setup();
    const adjustment = transactions[3]!;
    let puts = 0;
    let releasePut!: () => void;
    let releaseRead!: () => void;
    const putGate = new Promise<void>((resolve) => {
      releasePut = resolve;
    });
    const readGate = new Promise<void>((resolve) => {
      releaseRead = resolve;
    });
    mockLedger();
    mockEditReferences();
    server.use(
      getGetFinanceTransactionMockHandler(adjustment),
      http.get(
        "*/api/finance/ledgers/:ledgerId/accounts/:accountId/balance-adjustment-context",
        () =>
          HttpResponse.json({
            account,
            accountNature: "asset",
            derivedComparisonBalance: { amount: "25.00", currency: "USD" },
            transactionDate: adjustment.transactionDate,
          }),
      ),
      http.put(
        "*/api/finance/ledgers/:ledgerId/balance-adjustments/:transactionId",
        async () => {
          puts++;
          await putGate;
          return HttpResponse.json({ outcome: "removed", transaction: null });
        },
      ),
    );
    const { queryClient } = renderRoute(
      `/finance/transactions/${transactionId}?ledger=${ledgerId}`,
    );
    await user.click(
      await screen.findByRole(
        "button",
        { name: /^编辑：Balance Adjustment/ },
        { timeout: 5_000 },
      ),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "编辑 Balance Adjustment",
    });
    const target = within(dialog).getByRole("textbox", {
      name: "目标余额",
    });
    await waitFor(() => expect(target).toBeEnabled());
    await user.type(target, "25.00");
    await user.click(within(dialog).getByRole("button", { name: "保存调整" }));
    await waitFor(() => expect(puts).toBe(1));

    let readStarted = false;
    server.use(
      http.get(
        "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
        async () => {
          readStarted = true;
          await readGate;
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
    act(() => {
      void queryClient.resetQueries({
        queryKey: getGetFinanceTransactionQueryKey(ledgerId, transactionId),
        exact: true,
      });
    });
    await waitFor(() => expect(readStarted).toBe(true));
    expect(
      screen.getByRole("status", { name: "正在加载 Transaction 明细" }),
    ).toBeVisible();
    expect(
      screen.getByRole("dialog", { name: "编辑 Balance Adjustment" }),
    ).toBeVisible();
    expect(
      within(dialog).getByRole("textbox", { name: "目标余额" }),
    ).toHaveValue("25.00");
    releasePut();
    await waitFor(() => {
      expect(
        screen.queryByRole("dialog", { name: "编辑 Balance Adjustment" }),
      ).not.toBeInTheDocument();
      expect(screen.getByRole("status")).toHaveTextContent(
        "已移除Balance Adjustment。",
      );
    });
    releaseRead();
    expect(getAllStatusText("已移除Balance Adjustment。")).toHaveLength(1);
    expect(puts).toBe(1);
  });

  it("fails closed after a conflict refresh error despite cached context", async () => {
    const user = userEvent.setup();
    const adjustment = transactions[3]!;
    let contextReads = 0;
    let puts = 0;
    mockLedger();
    mockEditReferences();
    server.use(
      getGetFinanceTransactionMockHandler(adjustment),
      http.get(
        "*/api/finance/ledgers/:ledgerId/accounts/:accountId/balance-adjustment-context",
        () => {
          contextReads++;
          if (contextReads === 2)
            return HttpResponse.json(
              {
                code: "database_unavailable",
                detail: "Unavailable",
                status: 503,
                title: "Unavailable",
                type: "about:blank",
              },
              { status: 503 },
            );
          return HttpResponse.json({
            account,
            accountNature: "asset",
            derivedComparisonBalance: {
              amount: contextReads === 1 ? "20.00" : "30.00",
              currency: "USD",
            },
            transactionDate: adjustment.transactionDate,
          });
        },
      ),
      http.put(
        "*/api/finance/ledgers/:ledgerId/balance-adjustments/:transactionId",
        () => {
          puts++;
          return HttpResponse.json(
            {
              code: "account_balance_changed",
              detail: "Changed",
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
    await user.click(
      await screen.findByRole(
        "button",
        { name: /^编辑：Balance Adjustment/ },
        { timeout: 5_000 },
      ),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "编辑 Balance Adjustment",
    });
    const target = within(dialog).getByRole("textbox", {
      name: "目标余额",
    });
    await waitFor(() => expect(target).toBeEnabled());
    await user.type(target, "25.00");
    await user.click(within(dialog).getByRole("button", { name: "保存调整" }));
    expect(await within(dialog).findByText("调整上下文刷新失败")).toBeVisible();
    expect(target).toHaveValue("25.00");
    expect(
      within(dialog).getByRole("button", { name: "保存调整" }),
    ).toBeDisabled();
    expect(puts).toBe(1);
    await user.click(
      within(dialog).getByRole("button", { name: "重试上下文刷新" }),
    );
    await waitFor(() =>
      expect(
        within(dialog).getByRole("button", { name: "保存调整" }),
      ).toBeEnabled(),
    );
    expect(puts).toBe(1);
  });

  it("opens replacement from history and refreshes context after Account and date changes", async () => {
    const user = userEvent.setup();
    const adjustment = transactions[3]!;
    const requests: unknown[] = [];
    const contexts: string[] = [];
    let updated = false;
    const replacement = {
      ...adjustment,
      account: otherAccount,
      transactionDate: "2026-08-17",
    };
    mockLedger();
    mockEditReferences();
    server.use(
      getListFinanceTransactionsMockHandler(() => ({
        items: [updated ? replacement : adjustment],
        nextCursor: null,
      })),
      getGetFinanceTransactionMockHandler(adjustment),
      http.get(
        "*/api/finance/ledgers/:ledgerId/accounts/:accountId/balance-adjustment-context",
        ({ request, params }) => {
          const url = new URL(request.url);
          contexts.push(
            `${params.accountId}:${url.searchParams.get("transactionDate")}`,
          );
          return HttpResponse.json({
            account:
              params.accountId === otherAccount.id ? otherAccount : account,
            accountNature: "asset",
            derivedComparisonBalance: {
              amount: params.accountId === otherAccount.id ? "50.00" : "20.00",
              currency: "USD",
            },
            transactionDate: url.searchParams.get("transactionDate"),
          });
        },
      ),
      http.put(
        "*/api/finance/ledgers/:ledgerId/balance-adjustments/:transactionId",
        async ({ request }) => {
          requests.push(await request.json());
          updated = true;
          return HttpResponse.json({
            outcome: "updated",
            transaction: replacement,
          });
        },
      ),
    );
    renderRoute(`/finance/transactions?ledger=${ledgerId}`);
    await chooseHistoryAction(
      user,
      "balanceAdjustment",
      "2026-08-16",
      transactionId,
      "编辑",
    );
    const dialog = await screen.findByRole("dialog", {
      name: "编辑 Balance Adjustment",
    });
    const target = within(dialog).getByRole("textbox", {
      name: "目标余额",
    });
    await waitFor(() => expect(target).toBeEnabled());
    await user.type(target, "60.00");
    await user.selectOptions(
      within(dialog).getByRole("combobox", { name: "Account" }),
      otherAccount.id,
    );
    await user.clear(within(dialog).getByLabelText("Transaction 日期"));
    await user.type(
      within(dialog).getByLabelText("Transaction 日期"),
      "2026-08-17",
    );
    await waitFor(() =>
      expect(
        within(dialog).getByRole("button", { name: "保存调整" }),
      ).toBeEnabled(),
    );
    expect(target).toHaveValue("60.00");
    await user.click(within(dialog).getByRole("button", { name: "保存调整" }));
    await waitFor(() => expect(requests).toHaveLength(1));
    expect(contexts).toContain(`${otherAccount.id}:2026-08-17`);
    expect(requests[0]).toMatchObject({
      accountId: otherAccount.id,
      expectedDerivedBalance: { amount: "50.00", currency: "USD" },
      transactionDate: "2026-08-17",
      targetBalance: { amount: "60.00", currency: "USD" },
    });
    expect(await findStatusText("已更新Balance Adjustment。")).toBeVisible();
  });

  it("keeps a pending replacement locked across navigation and remount", async () => {
    const user = userEvent.setup();
    const adjustment = transactions[3]!;
    let releasePut!: () => void;
    const gate = new Promise<void>((resolve) => {
      releasePut = resolve;
    });
    let puts = 0;
    let updated = false;
    mockLedger();
    mockEditReferences();
    server.use(
      getGetFinanceTransactionMockHandler(() =>
        updated
          ? {
              ...adjustment,
              correctionDelta: { amount: "5.00", currency: "USD" },
            }
          : adjustment,
      ),
      getListFinanceTransactionsMockHandler(() => ({
        items: [adjustment],
        nextCursor: null,
      })),
      http.get(
        "*/api/finance/ledgers/:ledgerId/accounts/:accountId/balance-adjustment-context",
        () =>
          HttpResponse.json({
            account,
            accountNature: "asset",
            derivedComparisonBalance: { amount: "20.00", currency: "USD" },
            transactionDate: adjustment.transactionDate,
          }),
      ),
      http.put(
        "*/api/finance/ledgers/:ledgerId/balance-adjustments/:transactionId",
        async () => {
          puts++;
          await gate;
          updated = true;
          return HttpResponse.json({
            outcome: "updated",
            transaction: {
              ...adjustment,
              correctionDelta: { amount: "5.00", currency: "USD" },
            },
          });
        },
      ),
    );
    const { router } = renderRoute(
      `/finance/transactions/${transactionId}?ledger=${ledgerId}`,
    );
    await user.click(
      await screen.findByRole(
        "button",
        { name: /^编辑：Balance Adjustment/ },
        { timeout: 5_000 },
      ),
    );
    let dialog = await screen.findByRole("dialog", {
      name: "编辑 Balance Adjustment",
    });
    const target = within(dialog).getByRole("textbox", {
      name: "目标余额",
    });
    await waitFor(() => expect(target).toBeEnabled());
    await user.type(target, "25.00");
    await user.click(within(dialog).getByRole("button", { name: "保存调整" }));
    await waitFor(() => expect(puts).toBe(1));
    await act(async () => {
      await router.navigate(`/finance/transactions?ledger=${ledgerId}`);
    });
    await act(async () => {
      await router.navigate(
        `/finance/transactions/${transactionId}?ledger=${ledgerId}`,
      );
    });
    await user.click(
      await screen.findByRole("button", { name: /^编辑：Balance Adjustment/ }),
    );
    dialog = await screen.findByRole("dialog", {
      name: "编辑 Balance Adjustment",
    });
    expect(within(dialog).getByText(/正在替换此/)).toBeVisible();
    expect(
      within(dialog).queryByRole("button", { name: "保存调整" }),
    ).not.toBeInTheDocument();
    expect(puts).toBe(1);
    releasePut();
    await waitFor(() =>
      expect(
        within(dialog).getByRole("textbox", { name: "目标余额" }),
      ).toBeEnabled(),
    );
    expect(puts).toBe(1);
  });
});
