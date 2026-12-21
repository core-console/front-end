import type { InfiniteData } from "@tanstack/react-query";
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
  getGetFinanceTransactionMockHandler404,
  getListFinanceAccountsMockHandler,
  getListFinanceCategoriesMockHandler,
  getListFinanceCurrenciesMockHandler,
  getListFinanceLedgersMockHandler,
  getListFinanceTransactionsMockHandler,
} from "@/api/generated/core-console.msw";
import type {
  FinanceTransactionResponse,
  TransactionHistoryPageResponseOutput,
} from "@/api/generated/schemas";
import { clearTransactionHistoryReturn } from "@/components/finance/transaction-history-return";
import { server } from "@/mocks/server";
import { renderRoute } from "@/test/render";

const ledgerId = "11111111-1111-4111-8111-111111111111";
const otherLedgerId = "55555555-5555-4555-8555-555555555555";
const transactionId = "aaaaaaa1-aaaa-4aaa-8aaa-aaaaaaaaaaa1";
const duplicateTransactionId = "aaaaaaa2-aaaa-4aaa-8aaa-aaaaaaaaaaa2";
const account = {
  id: "22222222-2222-4222-8222-222222222222",
  name: "Cash",
  status: "archived",
} as const;
const otherAccount = {
  id: "33333333-3333-4333-8333-333333333333",
  name: "Cash",
  status: "active",
} as const;
const base = {
  id: transactionId,
  ledgerId,
  note: "Exact note",
  transactionDate: "2026-08-16",
} as const;
const money = { amount: "9007199254740993.25", currency: "USD" } as const;
const transactions = [
  {
    ...base,
    account,
    categoryAllocations: [{ amount: money, category: null }],
    economicAmount: money,
    kind: "income",
  },
  {
    ...base,
    account,
    categoryAllocations: [
      {
        amount: money,
        category: {
          id: "44444444-4444-4444-8444-444444444444",
          name: "Food",
          status: "archived",
        },
      },
    ],
    economicAmount: money,
    kind: "expense",
  },
  {
    ...base,
    destinationAccount: otherAccount,
    destinationAmount: money,
    kind: "internalTransfer",
    sourceAccount: account,
    sourceAmount: money,
  },
  {
    ...base,
    account,
    correctionDelta: { amount: "-27.00", currency: "USD" },
    kind: "balanceAdjustment",
  },
] satisfies FinanceTransactionResponse[];

function mockLedger() {
  server.use(
    getListFinanceLedgersMockHandler([{ id: ledgerId, name: "Personal" }]),
  );
}

function fullAccount(reference: typeof account | typeof otherAccount) {
  return {
    ...reference,
    currency: "USD" as const,
    currentBalance: { amount: "0.00", currency: "USD" as const },
    openingBalance: { amount: "0.00", currency: "USD" as const },
    nature: "asset" as const,
    trackingStartDate: "2026-01-01",
  };
}

function fullAccountRecord(reference: {
  currency?: "USD" | "CNY";
  id: string;
  name: string;
  status: "active" | "archived";
}) {
  const currency = reference.currency ?? "USD";
  return {
    ...reference,
    currency,
    currentBalance: { amount: "0.00", currency },
    openingBalance: { amount: "0.00", currency },
    nature: "asset" as const,
    trackingStartDate: "2026-01-01",
  };
}

function transferOriginal(
  source: { id: string; name: string; status: "active" | "archived" },
  destination: { id: string; name: string; status: "active" | "archived" },
) {
  return {
    id: transactionId,
    ledgerId,
    note: "Exact note",
    transactionDate: "2026-08-16",
    kind: "internalTransfer" as const,
    sourceAccount: source,
    destinationAccount: destination,
    sourceAmount: money,
    destinationAmount: money,
  } satisfies FinanceTransactionResponse;
}

function transferResponseFromBody(
  body: {
    amount: { amount: string; currency: "USD" | "CNY" };
    destinationAccountId: string;
    sourceAccountId: string;
    note: string | null;
    transactionDate: string;
  },
  accounts: Array<{
    id: string;
    name: string;
    status: "active" | "archived";
  }>,
) {
  const source = accounts.find((item) => item.id === body.sourceAccountId);
  const destination = accounts.find(
    (item) => item.id === body.destinationAccountId,
  );
  return {
    id: transactionId,
    ledgerId,
    note: body.note,
    transactionDate: body.transactionDate,
    kind: "internalTransfer" as const,
    sourceAccount: {
      id: body.sourceAccountId,
      name: source?.name ?? "Source",
      status: source?.status ?? "active",
    },
    destinationAccount: {
      id: body.destinationAccountId,
      name: destination?.name ?? "Destination",
      status: destination?.status ?? "active",
    },
    sourceAmount: body.amount,
    destinationAmount: body.amount,
  } satisfies FinanceTransactionResponse;
}

function mockEditReferences() {
  server.use(
    getListFinanceAccountsMockHandler([
      fullAccount(account),
      fullAccount(otherAccount),
    ]),
    getListFinanceCategoriesMockHandler([
      {
        id: "44444444-4444-4444-8444-444444444444",
        name: "Food",
        status: "archived",
      },
    ]),
    getListFinanceCurrenciesMockHandler([{ code: "USD", minorUnit: 2 }]),
  );
}

const kindLabel = {
  balanceAdjustment: "Balance Adjustment",
  expense: "支出",
  income: "收入",
  internalTransfer: "Internal Transfer",
} as const;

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

function statusTextMatcher(text: string) {
  return (_: string, element: Element | null) =>
    element instanceof HTMLElement &&
    element.getAttribute("role") === "status" &&
    element.textContent === text;
}

function queryStatusText(text: string) {
  return screen.queryByText(statusTextMatcher(text));
}

function getAllStatusText(text: string) {
  return screen.getAllByText(statusTextMatcher(text));
}

function findStatusText(text: string) {
  return screen.findByText(statusTextMatcher(text));
}

function getHistoryRow(kind: keyof typeof kindLabel, date: string, id: string) {
  return screen.getByRole("row", {
    name: `${kindLabel[kind]}，${date}，Transaction ID ${id}`,
  });
}

function transactionKindCell(row: HTMLElement) {
  return within(row).getAllByRole("cell")[1]!;
}

async function findHistoryRow(
  kind: keyof typeof kindLabel,
  date: string,
  id?: string,
) {
  const name = id
    ? `${kindLabel[kind]}，${date}，Transaction ID ${id}`
    : new RegExp(`^${kindLabel[kind]}，${date}，Transaction ID `);
  return screen.findByRole("row", { name }, { timeout: 5_000 });
}

async function openHistoryMenu(
  user: ReturnType<typeof userEvent.setup>,
  kind: keyof typeof kindLabel,
  date: string,
  id: string,
) {
  const row = await findHistoryRow(kind, date, id);
  const trigger = within(row).getByRole("button", {
    name: new RegExp(`^更多操作：.*Transaction ID ${id}$`),
  });
  await user.click(trigger);
  await screen.findByRole("menu");
  return { row, trigger };
}

async function chooseHistoryAction(
  user: ReturnType<typeof userEvent.setup>,
  kind: keyof typeof kindLabel,
  date: string,
  id: string,
  action: "编辑" | "删除",
) {
  const { row, trigger } = await openHistoryMenu(user, kind, date, id);
  await user.click(
    await screen.findByRole("menuitem", {
      name: new RegExp(`^${action}：.*Transaction ID ${id}$`),
    }),
  );
  return { row, trigger };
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

  it("exits an obsolete edit when the context reports a missing Transaction", async () => {
    const user = userEvent.setup();
    mockLedger();
    mockEditReferences();
    server.use(
      getGetFinanceTransactionMockHandler(transactions[3]!),
      http.get(
        "*/api/finance/ledgers/:ledgerId/accounts/:accountId/balance-adjustment-context",
        () =>
          HttpResponse.json(
            {
              code: "finance_transaction_not_found",
              detail: "Missing",
              status: 404,
              title: "Not found",
              type: "about:blank",
            },
            { status: 404 },
          ),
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
    expect(
      await screen.findByRole("heading", { name: "Transaction 不可用" }),
    ).toBeVisible();
    expect(
      screen.queryByRole("dialog", { name: "编辑 Balance Adjustment" }),
    ).not.toBeInTheDocument();
    expect(
      screen
        .getAllByRole("link", { name: "前往 Transactions" })
        .some(
          (link) =>
            link.getAttribute("href") ===
            `/finance/transactions?ledger=${ledgerId}`,
        ),
    ).toBe(true);
  });

  it("keeps the selected Account identity when its context is not found", async () => {
    const user = userEvent.setup();
    let puts = 0;
    mockLedger();
    mockEditReferences();
    server.use(
      getGetFinanceTransactionMockHandler(transactions[3]!),
      http.get(
        "*/api/finance/ledgers/:ledgerId/accounts/:accountId/balance-adjustment-context",
        ({ params }) =>
          params.accountId === account.id
            ? HttpResponse.json(
                {
                  code: "finance_account_not_found",
                  detail: "Missing",
                  status: 404,
                  title: "Not found",
                  type: "about:blank",
                },
                { status: 404 },
              )
            : HttpResponse.json({
                account: otherAccount,
                accountNature: "asset",
                derivedComparisonBalance: { amount: "15.00", currency: "USD" },
                transactionDate: "2026-08-16",
              }),
      ),
      http.put(
        "*/api/finance/ledgers/:ledgerId/balance-adjustments/:transactionId",
        () => {
          puts++;
          return HttpResponse.json({
            outcome: "updated",
            transaction: transactions[3]!,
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
      await within(dialog).findByText(
        (_, element) =>
          element?.getAttribute("data-slot") === "field-error" &&
          element.textContent === "所选 Account 不可用。请选择启用的 Account。",
      ),
    ).toBeVisible();
    expect(
      within(dialog).getByRole("combobox", { name: "Account" }),
    ).toHaveValue(account.id);
    expect(
      within(dialog).getByRole("button", { name: "保存调整" }),
    ).toBeDisabled();
    expect(puts).toBe(0);
    await user.selectOptions(
      within(dialog).getByRole("combobox", { name: "Account" }),
      otherAccount.id,
    );
    await waitFor(() =>
      expect(
        within(dialog).getByRole("textbox", { name: "目标余额" }),
      ).toBeEnabled(),
    );
    expect(
      within(dialog).getByRole("combobox", { name: "Account" }),
    ).toHaveValue(otherAccount.id);
    expect(puts).toBe(0);
  });

  it("keeps a missing original Account blocked after Accounts refresh returns stale identity", async () => {
    const user = userEvent.setup();
    const adjustment = transactions[3]!;
    let accountReads = 0;
    let puts = 0;
    mockLedger();
    server.use(
      getGetFinanceTransactionMockHandler(adjustment),
      getListFinanceAccountsMockHandler(() => {
        accountReads++;
        return [fullAccount(account), fullAccount(otherAccount)];
      }),
      getListFinanceCurrenciesMockHandler([{ code: "USD", minorUnit: 2 }]),
      http.get(
        "*/api/finance/ledgers/:ledgerId/accounts/:accountId/balance-adjustment-context",
        ({ params }) =>
          HttpResponse.json({
            account:
              params.accountId === otherAccount.id ? otherAccount : account,
            accountNature: "asset",
            derivedComparisonBalance: { amount: "20.00", currency: "USD" },
            transactionDate: adjustment.transactionDate,
          }),
      ),
      http.put(
        "*/api/finance/ledgers/:ledgerId/balance-adjustments/:transactionId",
        () => {
          puts++;
          return HttpResponse.json(
            {
              code: "finance_account_not_found",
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
    await user.clear(within(dialog).getByRole("textbox", { name: "备注" }));
    await user.type(
      within(dialog).getByRole("textbox", { name: "备注" }),
      "Keep this draft",
    );
    expect(within(dialog).getByText("+5.00 USD")).toBeVisible();
    await user.click(within(dialog).getByRole("button", { name: "保存调整" }));
    await waitFor(() => expect(accountReads).toBeGreaterThan(1));
    expect(puts).toBe(1);
    expect(
      within(dialog).getByRole("combobox", { name: "Account" }),
    ).toHaveValue(account.id);
    expect(target).toHaveValue("25.00");
    expect(within(dialog).getByRole("textbox", { name: "备注" })).toHaveValue(
      "Keep this draft",
    );
    expect(within(dialog).queryByText("+5.00 USD")).not.toBeInTheDocument();
    expect(
      within(dialog).getByRole("button", { name: "保存调整" }),
    ).toBeDisabled();
    expect(
      within(dialog).getByRole("option", { name: /不可用/ }),
    ).toBeDisabled();
    await user.selectOptions(
      within(dialog).getByRole("combobox", { name: "Account" }),
      otherAccount.id,
    );
    await waitFor(() =>
      expect(
        within(dialog).getByRole("button", { name: "保存调整" }),
      ).toBeEnabled(),
    );
    expect(puts).toBe(1);
  });

  it("offers only active alternatives and retains an archived original Balance Adjustment Account", async () => {
    const user = userEvent.setup();
    const originalAccount = {
      id: account.id,
      name: "Old cash",
      status: "archived" as const,
    };
    const archivedAlternative = {
      id: "33333333-3333-4333-8333-333333333334",
      name: "Old savings",
      status: "archived" as const,
    };
    const activeAlternative = {
      id: otherAccount.id,
      name: "Operating cash",
      status: "active" as const,
    };
    const baseAdjustment = transactions[3] as Extract<
      FinanceTransactionResponse,
      { kind: "balanceAdjustment" }
    >;
    const adjustment = {
      ...baseAdjustment,
      account: originalAccount,
    } satisfies FinanceTransactionResponse;
    const accountsFixture = [
      fullAccountRecord(originalAccount),
      fullAccountRecord(archivedAlternative),
      fullAccountRecord(activeAlternative),
    ];
    const puts: unknown[] = [];
    mockLedger();
    server.use(
      getGetFinanceTransactionMockHandler(adjustment),
      getListFinanceAccountsMockHandler(accountsFixture),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([{ code: "USD", minorUnit: 2 }]),
      getListFinanceTransactionsMockHandler({
        items: [adjustment],
        nextCursor: null,
      }),
      http.get(
        "*/api/finance/ledgers/:ledgerId/accounts/:accountId/balance-adjustment-context",
        ({ params, request }) => {
          const selectedAccount = accountsFixture.find(
            (item) => item.id === params.accountId,
          )!;
          return HttpResponse.json({
            account: {
              id: selectedAccount.id,
              name: selectedAccount.name,
              status: selectedAccount.status,
            },
            accountNature: "asset",
            derivedComparisonBalance: { amount: "25.00", currency: "USD" },
            transactionDate: new URL(request.url).searchParams.get(
              "transactionDate",
            ),
          });
        },
      ),
      http.put(
        "*/api/finance/ledgers/:ledgerId/balance-adjustments/:transactionId",
        async ({ request }) => {
          puts.push(await request.json());
          return HttpResponse.json({
            outcome: "updated",
            transaction: { ...adjustment, account: activeAlternative },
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
    const accountSelect = within(dialog).getByRole("combobox", {
      name: "Account",
    });
    expect(accountSelect).toHaveValue(originalAccount.id);
    await waitFor(() =>
      expect(
        within(accountSelect).getByRole("option", {
          name: /Old cash.*已归档/,
        }),
      ).toBeInTheDocument(),
    );
    await waitFor(() =>
      expect(
        within(accountSelect).getByRole("option", {
          name: /Operating cash/,
        }),
      ).toBeInTheDocument(),
    );
    expect(
      within(accountSelect).queryByRole("option", { name: /Old savings/ }),
    ).not.toBeInTheDocument();
    const target = within(dialog).getByRole("textbox", {
      name: "目标余额",
    });
    await waitFor(() => expect(target).toBeEnabled());
    await user.selectOptions(accountSelect, activeAlternative.id);
    await waitFor(() => expect(target).toBeEnabled());
    await user.type(target, "30.00");
    await user.click(within(dialog).getByRole("button", { name: "保存调整" }));
    await waitFor(() => expect(puts).toHaveLength(1));
    expect(puts[0]).toMatchObject({
      accountId: activeAlternative.id,
      expectedDerivedBalance: { amount: "25.00", currency: "USD" },
      targetBalance: { amount: "30.00", currency: "USD" },
    });
    expect(await findStatusText("已更新Balance Adjustment。")).toBeVisible();
  });

  it("validates signed targets, currency precision and note in replacement without sending PUT", async () => {
    const user = userEvent.setup();
    const adjustment = transactions[3]!;
    const puts: unknown[] = [];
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
        async ({ request }) => {
          puts.push(await request.json());
          return HttpResponse.json({
            outcome: "updated",
            transaction: { ...adjustment, note: "Replacement note" },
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
    const form = target.closest("form")!;
    const note = within(dialog).getByRole("textbox", { name: "备注" });

    await user.type(target, "12.345");
    fireEvent.submit(form);
    expect(
      within(dialog).getByText("USD 余额最多支持 2 位小数。"),
    ).toBeVisible();
    expect(target).toHaveFocus();
    expect(puts).toEqual([]);

    await user.clear(target);
    await user.type(target, "12.");
    fireEvent.submit(form);
    expect(
      within(dialog).getByText("请输入带符号或不带符号的普通十进制目标余额。"),
    ).toBeVisible();
    expect(target).toHaveFocus();
    expect(puts).toEqual([]);

    await user.clear(target);
    await user.type(target, "-12.50");
    fireEvent.change(note, { target: { value: "x".repeat(501) } });
    fireEvent.submit(form);
    expect(within(dialog).getByText("备注不能超过 500 个字符。")).toBeVisible();
    expect(note).toHaveFocus();
    expect(puts).toEqual([]);
    expect(
      within(dialog).getByRole("button", { name: "保存调整" }),
    ).toBeEnabled();

    fireEvent.change(note, { target: { value: "  Replacement note  " } });
    await user.click(within(dialog).getByRole("button", { name: "保存调整" }));
    await waitFor(() => expect(puts).toHaveLength(1));
    expect(puts[0]).toEqual({
      accountId: account.id,
      expectedAccountNature: "asset",
      expectedDerivedBalance: { amount: "25.00", currency: "USD" },
      note: "Replacement note",
      targetBalance: { amount: "-12.50", currency: "USD" },
      transactionDate: "2026-08-16",
    });
    expect(await findStatusText("已更新Balance Adjustment。")).toBeVisible();
  });

  it("blocks a passively archived replacement Account until explicit reselection", async () => {
    const user = userEvent.setup();
    const activeOriginal = {
      id: account.id,
      name: "Operating cash",
      status: "active" as const,
    };
    const activeAlternative = {
      id: otherAccount.id,
      name: "Reserve cash",
      status: "active" as const,
    };
    const baseAdjustment = transactions[3] as Extract<
      FinanceTransactionResponse,
      { kind: "balanceAdjustment" }
    >;
    const adjustment = {
      ...baseAdjustment,
      account: activeOriginal,
    } satisfies FinanceTransactionResponse;
    let archived = false;
    const accountsFixture = () => [
      fullAccountRecord(
        archived ? { ...activeOriginal, status: "archived" } : activeOriginal,
      ),
      fullAccountRecord(activeAlternative),
    ];
    const puts: unknown[] = [];
    mockLedger();
    server.use(
      getGetFinanceTransactionMockHandler(adjustment),
      http.get("*/api/finance/ledgers/:ledgerId/accounts", () =>
        HttpResponse.json(accountsFixture()),
      ),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([{ code: "USD", minorUnit: 2 }]),
      http.get(
        "*/api/finance/ledgers/:ledgerId/accounts/:accountId/balance-adjustment-context",
        ({ params, request }) => {
          const selectedAccount = accountsFixture().find(
            (item) => item.id === params.accountId,
          )!;
          return HttpResponse.json({
            account: {
              id: selectedAccount.id,
              name: selectedAccount.name,
              status: selectedAccount.status,
            },
            accountNature: "asset",
            derivedComparisonBalance: { amount: "25.00", currency: "USD" },
            transactionDate: new URL(request.url).searchParams.get(
              "transactionDate",
            ),
          });
        },
      ),
      http.put(
        "*/api/finance/ledgers/:ledgerId/balance-adjustments/:transactionId",
        async ({ request }) => {
          puts.push(await request.json());
          return HttpResponse.json({
            outcome: "updated",
            transaction: {
              ...adjustment,
              account: activeAlternative,
              correctionDelta: { amount: "5.00", currency: "USD" },
            },
          });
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
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    await user.type(target, "30.00");
    await user.clear(note);
    await user.type(note, "Keep passive draft");
    expect(within(dialog).getByText("+5.00 USD")).toBeVisible();

    archived = true;
    await act(async () => {
      await queryClient.refetchQueries({
        queryKey: getListFinanceAccountsQueryKey(ledgerId),
        exact: true,
      });
    });
    expect(
      await within(dialog).findByText(
        (_, element) =>
          element?.getAttribute("data-slot") === "field-error" &&
          element.textContent ===
            "所选 Account Operating cash 已归档。请选择其他启用的 Account；目标余额和备注已保留。",
      ),
    ).toBeVisible();
    expect(within(dialog).queryByText("+5.00 USD")).not.toBeInTheDocument();
    expect(target).toBeDisabled();
    expect(target).toHaveValue("30.00");
    expect(note).toHaveValue("Keep passive draft");
    expect(
      within(dialog).getByRole("button", { name: "保存调整" }),
    ).toBeDisabled();
    expect(puts).toEqual([]);

    const accountSelect = within(dialog).getByRole("combobox", {
      name: "Account",
    });
    await user.selectOptions(accountSelect, activeAlternative.id);
    await waitFor(() => expect(target).toBeEnabled());
    expect(target).toHaveValue("30.00");
    expect(note).toHaveValue("Keep passive draft");
    expect(within(dialog).getByText("+5.00 USD")).toBeVisible();
    await user.click(within(dialog).getByRole("button", { name: "保存调整" }));
    await waitFor(() => expect(puts).toHaveLength(1));
    expect(puts[0]).toMatchObject({
      accountId: activeAlternative.id,
      expectedDerivedBalance: { amount: "25.00", currency: "USD" },
      targetBalance: { amount: "30.00", currency: "USD" },
    });
  });

  it("uses the latest context after replacement conflict and blocks stale preview during a later refresh", async () => {
    const user = userEvent.setup();
    const adjustment = transactions[3]!;
    let contextReads = 0;
    let backgroundStarted = false;
    let releaseBackground!: () => void;
    const backgroundGate = new Promise<void>((resolve) => {
      releaseBackground = resolve;
    });
    const puts: unknown[] = [];
    mockLedger();
    mockEditReferences();
    server.use(
      getGetFinanceTransactionMockHandler(adjustment),
      http.get(
        "*/api/finance/ledgers/:ledgerId/accounts/:accountId/balance-adjustment-context",
        async ({ request }) => {
          contextReads += 1;
          if (contextReads >= 3) {
            backgroundStarted = true;
            await backgroundGate;
          }
          return HttpResponse.json({
            account,
            accountNature: contextReads >= 3 ? "liability" : "asset",
            derivedComparisonBalance: {
              amount:
                contextReads === 1
                  ? "20.00"
                  : contextReads === 2
                    ? "24.00"
                    : "26.50",
              currency: "USD",
            },
            transactionDate: new URL(request.url).searchParams.get(
              "transactionDate",
            ),
          });
        },
      ),
      http.put(
        "*/api/finance/ledgers/:ledgerId/balance-adjustments/:transactionId",
        async ({ request }) => {
          puts.push(await request.json());
          if (puts.length === 1)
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
            outcome: "updated",
            transaction: {
              ...adjustment,
              note: "Keep latest context",
              correctionDelta: { amount: "-1.50", currency: "USD" },
            },
          });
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
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    const save = within(dialog).getByRole("button", { name: "保存调整" });
    await user.type(target, "25.00");
    await user.clear(note);
    await user.type(note, "Keep latest context");
    expect(within(dialog).getByText("+5.00 USD")).toBeVisible();
    await user.click(save);
    await waitFor(() => expect(puts).toHaveLength(1));
    expect(await within(dialog).findByText("24.00 USD")).toBeVisible();
    expect(within(dialog).getByText("+1.00 USD")).toBeVisible();
    expect(await within(dialog).findByText(/余额已变化/)).toBeVisible();
    expect(
      within(dialog).getByText("推导比较余额已从 20.00 USD 变为 24.00 USD。"),
    ).toBeVisible();
    await waitFor(() => expect(target).toHaveFocus());
    expect(target).toHaveValue("25.00");
    expect(note).toHaveValue("Keep latest context");
    expect(contextReads).toBe(2);

    note.focus();
    expect(note).toHaveFocus();
    act(() => {
      void queryClient.refetchQueries({
        queryKey: getGetBalanceAdjustmentContextQueryKey(ledgerId, account.id, {
          transactionDate: adjustment.transactionDate,
          replacingTransactionId: transactionId,
        }),
        exact: true,
      });
    });
    await waitFor(() => expect(backgroundStarted).toBe(true));
    expect(within(dialog).queryByText("+1.00 USD")).not.toBeInTheDocument();
    expect(target).toBeDisabled();
    expect(save).toBeDisabled();
    expect(target).toHaveValue("25.00");
    expect(note).toHaveValue("Keep latest context");
    expect(note).toHaveFocus();
    expect(
      within(dialog).getByText(
        (_, element) =>
          element?.textContent === "正在刷新 Balance Adjustment 上下文…",
      ),
    ).toBeVisible();
    await act(async () => {
      releaseBackground();
      await Promise.resolve();
    });
    expect(await within(dialog).findByText("26.50 USD")).toBeVisible();
    expect(within(dialog).getByText("负债")).toBeVisible();
    expect(
      within(dialog).getByText("推导比较余额已从 20.00 USD 变为 26.50 USD。"),
    ).toBeVisible();
    expect(within(dialog).getByText(/性质已从资产变为负债/)).toBeVisible();
    expect(within(dialog).getByText("-1.50 USD")).toBeVisible();
    await waitFor(() => expect(target).toBeEnabled());
    expect(save).toBeEnabled();
    expect(note).toHaveFocus();
    await user.click(save);
    await waitFor(() => expect(puts).toHaveLength(2));
    expect(puts[0]).toMatchObject({
      expectedAccountNature: "asset",
      expectedDerivedBalance: { amount: "20.00", currency: "USD" },
      note: "Keep latest context",
      targetBalance: { amount: "25.00", currency: "USD" },
    });
    expect(puts[1]).toMatchObject({
      expectedAccountNature: "liability",
      expectedDerivedBalance: { amount: "26.50", currency: "USD" },
      note: "Keep latest context",
      targetBalance: { amount: "25.00", currency: "USD" },
    });
    expect(await findStatusText("已更新Balance Adjustment。")).toBeVisible();
  });

  it("hides replacement preview when a later context refresh fails and recovers through retry", async () => {
    const user = userEvent.setup();
    const adjustment = transactions[3]!;
    let contextReads = 0;
    const puts: unknown[] = [];
    mockLedger();
    mockEditReferences();
    server.use(
      getGetFinanceTransactionMockHandler(adjustment),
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
          return HttpResponse.json({
            account,
            accountNature: "asset",
            derivedComparisonBalance: {
              amount:
                contextReads === 1
                  ? "20.00"
                  : contextReads === 2
                    ? "24.00"
                    : "26.00",
              currency: "USD",
            },
            transactionDate: new URL(request.url).searchParams.get(
              "transactionDate",
            ),
          });
        },
      ),
      http.put(
        "*/api/finance/ledgers/:ledgerId/balance-adjustments/:transactionId",
        async ({ request }) => {
          puts.push(await request.json());
          if (puts.length === 1)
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
            outcome: "updated",
            transaction: {
              ...adjustment,
              note: "Keep failed refresh",
              correctionDelta: { amount: "-1.00", currency: "USD" },
            },
          });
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
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    const save = within(dialog).getByRole("button", { name: "保存调整" });
    await user.type(target, "25.00");
    await user.clear(note);
    await user.type(note, "Keep failed refresh");
    await user.click(save);
    await waitFor(() => expect(puts).toHaveLength(1));
    expect(await within(dialog).findByText("24.00 USD")).toBeVisible();
    expect(within(dialog).getByText("+1.00 USD")).toBeVisible();
    expect(contextReads).toBe(2);

    await act(async () => {
      await queryClient.refetchQueries({
        queryKey: getGetBalanceAdjustmentContextQueryKey(ledgerId, account.id, {
          transactionDate: adjustment.transactionDate,
          replacingTransactionId: transactionId,
        }),
        exact: true,
      });
    });
    expect(await within(dialog).findByText("无法加载调整上下文")).toBeVisible();
    expect(within(dialog).queryByText("+1.00 USD")).not.toBeInTheDocument();
    expect(target).toBeDisabled();
    expect(save).toBeDisabled();
    expect(target).toHaveValue("25.00");
    expect(note).toHaveValue("Keep failed refresh");
    expect(contextReads).toBe(3);
    expect(puts).toHaveLength(1);

    await user.click(
      within(dialog).getByRole("button", { name: "重试上下文" }),
    );
    expect(await within(dialog).findByText("26.00 USD")).toBeVisible();
    expect(within(dialog).getByText("-1.00 USD")).toBeVisible();
    expect(
      within(dialog).getByText("推导比较余额已从 20.00 USD 变为 26.00 USD。"),
    ).toBeVisible();
    await waitFor(() => expect(target).toBeEnabled());
    expect(save).toBeEnabled();
    expect(contextReads).toBe(4);
    expect(puts).toHaveLength(1);
    await user.click(save);
    await waitFor(() => expect(puts).toHaveLength(2));
    expect(puts[1]).toMatchObject({
      expectedDerivedBalance: { amount: "26.00", currency: "USD" },
      targetBalance: { amount: "25.00", currency: "USD" },
      note: "Keep failed refresh",
    });
  });

  it("moves focus through replacement conflict refresh success, failure, repeated failure and retry success", async () => {
    const user = userEvent.setup();
    const adjustment = transactions[3]!;
    let contextReads = 0;
    let releaseFinal!: () => void;
    const finalGate = new Promise<void>((resolve) => {
      releaseFinal = resolve;
    });
    const puts: unknown[] = [];
    mockLedger();
    mockEditReferences();
    server.use(
      getGetFinanceTransactionMockHandler(adjustment),
      http.get(
        "*/api/finance/ledgers/:ledgerId/accounts/:accountId/balance-adjustment-context",
        async ({ request }) => {
          contextReads += 1;
          if (contextReads === 3 || contextReads === 4)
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
          if (contextReads === 5) await finalGate;
          return HttpResponse.json({
            account,
            accountNature: "asset",
            derivedComparisonBalance: {
              amount:
                contextReads === 1
                  ? "20.00"
                  : contextReads === 2
                    ? "24.00"
                    : "26.00",
              currency: "USD",
            },
            transactionDate: new URL(request.url).searchParams.get(
              "transactionDate",
            ),
          });
        },
      ),
      http.put(
        "*/api/finance/ledgers/:ledgerId/balance-adjustments/:transactionId",
        async ({ request }) => {
          puts.push(await request.json());
          if (puts.length < 3)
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
            outcome: "updated",
            transaction: {
              ...adjustment,
              note: "Focus draft",
              correctionDelta: { amount: "-1.00", currency: "USD" },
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
    const target = within(dialog).getByRole("textbox", {
      name: "目标余额",
    });
    await waitFor(() => expect(target).toBeEnabled());
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    const save = within(dialog).getByRole("button", { name: "保存调整" });
    await user.type(target, "25.00");
    await user.clear(note);
    await user.type(note, "Focus draft");
    await user.click(save);
    expect(await within(dialog).findByText("24.00 USD")).toBeVisible();
    await waitFor(() => expect(target).toBeEnabled());
    await waitFor(() => expect(target).toHaveFocus());
    expect(contextReads).toBe(2);
    expect(target).toHaveValue("25.00");
    expect(note).toHaveValue("Focus draft");

    await user.click(save);
    expect(await within(dialog).findByText("调整上下文刷新失败")).toBeVisible();
    const firstRetry = within(dialog).getByRole("button", {
      name: "重试上下文刷新",
    });
    await waitFor(() => expect(firstRetry).toHaveFocus());
    expect(target).toBeDisabled();
    expect(target).toHaveValue("25.00");
    expect(note).toHaveValue("Focus draft");
    expect(puts).toHaveLength(2);
    expect(contextReads).toBe(3);

    await user.click(firstRetry);
    await waitFor(() => expect(contextReads).toBe(4));
    const secondRetry = await within(dialog).findByRole("button", {
      name: "重试上下文刷新",
    });
    await waitFor(() => expect(secondRetry).toHaveFocus());
    expect(target).toBeDisabled();
    expect(target).toHaveValue("25.00");
    expect(note).toHaveValue("Focus draft");

    await user.click(secondRetry);
    expect(
      await within(dialog).findByText(
        (_, element) =>
          element?.textContent === "正在刷新 Balance Adjustment 上下文…",
      ),
    ).toBeVisible();
    expect(target).toBeDisabled();
    expect(target).not.toHaveFocus();
    expect(contextReads).toBe(5);
    await act(async () => {
      releaseFinal();
      await Promise.resolve();
    });
    expect(await within(dialog).findByText("26.00 USD")).toBeVisible();
    await waitFor(() => expect(target).toBeEnabled());
    await waitFor(() => expect(target).toHaveFocus());
    expect(target).toHaveValue("25.00");
    expect(note).toHaveValue("Focus draft");
    expect(within(dialog).getByText("-1.00 USD")).toBeVisible();
    await user.click(save);
    await waitFor(() => expect(puts).toHaveLength(3));
    expect(puts[2]).toMatchObject({
      expectedDerivedBalance: { amount: "26.00", currency: "USD" },
      targetBalance: { amount: "25.00", currency: "USD" },
      note: "Focus draft",
    });
  });

  it("does not steal focus from another field when a delayed retry refresh succeeds", async () => {
    const user = userEvent.setup();
    const adjustment = transactions[3]!;
    let contextReads = 0;
    let releaseRetry!: () => void;
    const retryGate = new Promise<void>((resolve) => {
      releaseRetry = resolve;
    });
    mockLedger();
    mockEditReferences();
    server.use(
      getGetFinanceTransactionMockHandler(adjustment),
      http.get(
        "*/api/finance/ledgers/:ledgerId/accounts/:accountId/balance-adjustment-context",
        async ({ request }) => {
          contextReads += 1;
          if (contextReads === 2)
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
          if (contextReads === 3) await retryGate;
          return HttpResponse.json({
            account,
            accountNature: "asset",
            derivedComparisonBalance: {
              amount: contextReads === 1 ? "20.00" : "24.00",
              currency: "USD",
            },
            transactionDate: new URL(request.url).searchParams.get(
              "transactionDate",
            ),
          });
        },
      ),
      http.put(
        "*/api/finance/ledgers/:ledgerId/balance-adjustments/:transactionId",
        () =>
          HttpResponse.json(
            {
              code: "account_balance_changed",
              detail: "Balance changed.",
              status: 409,
              title: "Conflict",
              type: "about:blank",
            },
            { status: 409 },
          ),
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
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    await user.type(target, "25.00");
    await user.click(within(dialog).getByRole("button", { name: "保存调整" }));
    const retry = await within(dialog).findByRole("button", {
      name: "重试上下文刷新",
    });
    await waitFor(() => expect(retry).toHaveFocus());
    await user.click(retry);
    expect(contextReads).toBe(3);
    note.focus();
    expect(note).toHaveFocus();
    await act(async () => {
      releaseRetry();
      await Promise.resolve();
    });
    expect(await within(dialog).findByText("24.00 USD")).toBeVisible();
    await waitFor(() => expect(target).toBeEnabled());
    expect(note).toHaveFocus();
    expect(target).not.toHaveFocus();
  });

  it("ignores a late conflict refresh after the draft identity changes and keeps date focus", async () => {
    const user = userEvent.setup();
    const adjustment = transactions[3]!;
    let contextReads = 0;
    let releaseRetry!: () => void;
    const retryGate = new Promise<void>((resolve) => {
      releaseRetry = resolve;
    });
    mockLedger();
    mockEditReferences();
    server.use(
      getGetFinanceTransactionMockHandler(adjustment),
      http.get(
        "*/api/finance/ledgers/:ledgerId/accounts/:accountId/balance-adjustment-context",
        async ({ request }) => {
          contextReads += 1;
          const transactionDate = new URL(request.url).searchParams.get(
            "transactionDate",
          );
          if (contextReads === 2)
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
          if (contextReads === 3) await retryGate;
          return HttpResponse.json({
            account,
            accountNature: "asset",
            derivedComparisonBalance: {
              amount: contextReads >= 4 ? "30.00" : "24.00",
              currency: "USD",
            },
            transactionDate,
          });
        },
      ),
      http.put(
        "*/api/finance/ledgers/:ledgerId/balance-adjustments/:transactionId",
        () =>
          HttpResponse.json(
            {
              code: "account_balance_changed",
              detail: "Balance changed.",
              status: 409,
              title: "Conflict",
              type: "about:blank",
            },
            { status: 409 },
          ),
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
    const retry = await within(dialog).findByRole("button", {
      name: "重试上下文刷新",
    });
    await waitFor(() => expect(retry).toHaveFocus());
    await user.click(retry);
    expect(contextReads).toBe(3);
    const dateInput = within(dialog).getByLabelText("Transaction 日期");
    dateInput.focus();
    fireEvent.change(dateInput, { target: { value: "2026-08-17" } });
    await waitFor(() => expect(contextReads).toBeGreaterThanOrEqual(4));
    expect(await within(dialog).findByText("30.00 USD")).toBeVisible();
    expect(within(dialog).queryByText("24.00 USD")).not.toBeInTheDocument();
    expect(within(dialog).getByText("-5.00 USD")).toBeVisible();
    await act(async () => {
      releaseRetry();
      await Promise.resolve();
    });
    expect(within(dialog).queryByText("24.00 USD")).not.toBeInTheDocument();
    expect(within(dialog).getByText("30.00 USD")).toBeVisible();
    expect(within(dialog).getByText("-5.00 USD")).toBeVisible();
    expect(dateInput).toHaveFocus();
  });

  it("clears the target when switching to another currency Account and submits exact new currency", async () => {
    const user = userEvent.setup();
    const cnyAccountId = "22222222-2222-4222-8222-222222222227";
    const usdAccount = {
      id: account.id,
      name: "Dollar cash",
      status: "active" as const,
    };
    const cnyAccount = {
      id: cnyAccountId,
      name: "Yuan cash",
      status: "active" as const,
    };
    const baseAdjustment = transactions[3] as Extract<
      FinanceTransactionResponse,
      { kind: "balanceAdjustment" }
    >;
    const adjustment = {
      ...baseAdjustment,
      account: usdAccount,
    } satisfies FinanceTransactionResponse;
    const accountsFixture = [
      fullAccountRecord(usdAccount),
      fullAccountRecord({ ...cnyAccount, currency: "CNY" }),
    ];
    const puts: unknown[] = [];
    mockLedger();
    server.use(
      getGetFinanceTransactionMockHandler(adjustment),
      getListFinanceAccountsMockHandler(accountsFixture),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([
        { code: "CNY", minorUnit: 2 },
        { code: "USD", minorUnit: 2 },
      ]),
      http.get(
        "*/api/finance/ledgers/:ledgerId/accounts/:accountId/balance-adjustment-context",
        ({ params, request }) => {
          const selectedAccount = accountsFixture.find(
            (item) => item.id === params.accountId,
          )!;
          return HttpResponse.json({
            account: {
              id: selectedAccount.id,
              name: selectedAccount.name,
              status: selectedAccount.status,
            },
            accountNature: "asset",
            derivedComparisonBalance: {
              amount: selectedAccount.currency === "CNY" ? "100.00" : "20.00",
              currency: selectedAccount.currency,
            },
            transactionDate: new URL(request.url).searchParams.get(
              "transactionDate",
            ),
          });
        },
      ),
      http.put(
        "*/api/finance/ledgers/:ledgerId/balance-adjustments/:transactionId",
        async ({ request }) => {
          puts.push(await request.json());
          return HttpResponse.json({
            outcome: "updated",
            transaction: {
              ...adjustment,
              account: cnyAccount,
              correctionDelta: { amount: "50.00", currency: "CNY" },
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
    const accountSelect = within(dialog).getByRole("combobox", {
      name: "Account",
    });
    await waitFor(() => expect(accountSelect).toHaveValue(usdAccount.id));
    const target = within(dialog).getByRole("textbox", {
      name: "目标余额",
    });
    await waitFor(() => expect(target).toBeEnabled());
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    await user.type(target, "30.00");
    await user.clear(note);
    await user.type(note, "Keep target note");
    expect(within(dialog).getByText("+10.00 USD")).toBeVisible();

    await user.selectOptions(accountSelect, cnyAccountId);
    expect(target).toHaveValue("");
    expect(
      within(dialog).getByRole("button", { name: "保存调整" }),
    ).toBeDisabled();
    expect(within(dialog).queryByText("+50.00 CNY")).not.toBeInTheDocument();
    expect(await within(dialog).findByText("100.00 CNY")).toBeVisible();
    await waitFor(() => expect(target).toBeEnabled());
    expect(note).toHaveValue("Keep target note");
    await user.type(target, "150.00");
    expect(within(dialog).getByText("+50.00 CNY")).toBeVisible();
    await user.click(within(dialog).getByRole("button", { name: "保存调整" }));
    await waitFor(() => expect(puts).toHaveLength(1));
    expect(puts[0]).toEqual({
      accountId: cnyAccountId,
      expectedAccountNature: "asset",
      expectedDerivedBalance: { amount: "100.00", currency: "CNY" },
      note: "Keep target note",
      targetBalance: { amount: "150.00", currency: "CNY" },
      transactionDate: adjustment.transactionDate,
    });
  });

  it("blocks replacement when the context currency differs from the selected Account currency", async () => {
    const user = userEvent.setup();
    const adjustment = transactions[3]!;
    let mismatch = true;
    const puts: unknown[] = [];
    mockLedger();
    mockEditReferences();
    server.use(
      getGetFinanceTransactionMockHandler(adjustment),
      http.get(
        "*/api/finance/ledgers/:ledgerId/accounts/:accountId/balance-adjustment-context",
        ({ request }) =>
          HttpResponse.json({
            account,
            accountNature: "asset",
            derivedComparisonBalance: mismatch
              ? { amount: "20.00", currency: "CNY" }
              : { amount: "25.00", currency: "USD" },
            transactionDate: new URL(request.url).searchParams.get(
              "transactionDate",
            ),
          }),
      ),
      http.put(
        "*/api/finance/ledgers/:ledgerId/balance-adjustments/:transactionId",
        async ({ request }) => {
          puts.push(await request.json());
          return HttpResponse.json({
            outcome: "updated",
            transaction: {
              ...adjustment,
              note: "Exact note",
              correctionDelta: { amount: "5.00", currency: "USD" },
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
    expect(await within(dialog).findByText("推导余额币种不一致")).toBeVisible();
    expect(
      within(dialog).getByText(
        (_, element) =>
          element?.textContent ===
          "刷新后的推导余额币种与所选 Account 币种不一致。旧目标金额已清空；请重新选择 Account 或重试上下文刷新。",
      ),
    ).toBeVisible();
    const target = within(dialog).getByRole("textbox", {
      name: "目标余额",
    });
    expect(target).toBeDisabled();
    expect(within(dialog).queryByText("20.00 CNY")).not.toBeInTheDocument();
    expect(
      within(dialog).getByRole("button", { name: "保存调整" }),
    ).toBeDisabled();
    expect(puts).toEqual([]);

    mismatch = false;
    await user.click(
      within(dialog).getByRole("button", { name: "重试上下文" }),
    );
    expect(await within(dialog).findByText("25.00 USD")).toBeVisible();
    await waitFor(() => expect(target).toBeEnabled());
    await user.type(target, "30.00");
    expect(within(dialog).getByText("+5.00 USD")).toBeVisible();
    await user.click(within(dialog).getByRole("button", { name: "保存调整" }));
    await waitFor(() => expect(puts).toHaveLength(1));
    expect(puts[0]).toMatchObject({
      expectedDerivedBalance: { amount: "25.00", currency: "USD" },
      targetBalance: { amount: "30.00", currency: "USD" },
    });
  });

  it("clears the target and requires confirmation when a passive refresh changes the Account currency", async () => {
    const user = userEvent.setup();
    const activeOriginal = {
      id: account.id,
      name: "Operating cash",
      status: "active" as const,
    };
    const baseAdjustment = transactions[3] as Extract<
      FinanceTransactionResponse,
      { kind: "balanceAdjustment" }
    >;
    const adjustment = {
      ...baseAdjustment,
      account: activeOriginal,
    } satisfies FinanceTransactionResponse;
    let accountCurrency: "CNY" | "USD" = "USD";
    const accountsFixture = () => [
      fullAccountRecord({
        ...activeOriginal,
        currency: accountCurrency,
      }),
      fullAccountRecord({
        id: otherAccount.id,
        name: "Reserve cash",
        status: "active",
      }),
    ];
    const puts: unknown[] = [];
    mockLedger();
    server.use(
      getGetFinanceTransactionMockHandler(adjustment),
      http.get("*/api/finance/ledgers/:ledgerId/accounts", () =>
        HttpResponse.json(accountsFixture()),
      ),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([
        { code: "CNY", minorUnit: 2 },
        { code: "USD", minorUnit: 2 },
      ]),
      http.get(
        "*/api/finance/ledgers/:ledgerId/accounts/:accountId/balance-adjustment-context",
        ({ params, request }) => {
          const selectedAccount = accountsFixture().find(
            (item) => item.id === params.accountId,
          )!;
          return HttpResponse.json({
            account: {
              id: selectedAccount.id,
              name: selectedAccount.name,
              status: selectedAccount.status,
            },
            accountNature: "asset",
            derivedComparisonBalance: {
              amount: selectedAccount.currency === "CNY" ? "100.00" : "20.00",
              currency: selectedAccount.currency,
            },
            transactionDate: new URL(request.url).searchParams.get(
              "transactionDate",
            ),
          });
        },
      ),
      http.put(
        "*/api/finance/ledgers/:ledgerId/balance-adjustments/:transactionId",
        async ({ request }) => {
          puts.push(await request.json());
          return HttpResponse.json({
            outcome: "updated",
            transaction: {
              ...adjustment,
              correctionDelta: { amount: "50.00", currency: "CNY" },
            },
          });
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
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    await user.type(target, "30.00");
    await user.clear(note);
    await user.type(note, "Keep drift note");
    expect(within(dialog).getByText("+10.00 USD")).toBeVisible();

    accountCurrency = "CNY";
    await act(async () => {
      await queryClient.refetchQueries({
        queryKey: getListFinanceAccountsQueryKey(ledgerId),
        exact: true,
      });
    });
    expect(await within(dialog).findByText(/币种已变化/)).toBeVisible();
    expect(within(dialog).getByText(/旧目标金额已清空/)).toBeVisible();
    expect(target).toHaveValue("");
    expect(target).toBeDisabled();
    expect(within(dialog).queryByText("+10.00 USD")).not.toBeInTheDocument();
    expect(note).toHaveValue("Keep drift note");
    expect(
      within(dialog).getByRole("button", { name: "保存调整" }),
    ).toBeDisabled();
    expect(puts).toEqual([]);

    await user.click(
      within(dialog).getByRole("button", {
        name: "确认刷新后的 Account 币种",
      }),
    );
    expect(await within(dialog).findByText("100.00 CNY")).toBeVisible();
    await waitFor(() => expect(target).toBeEnabled());
    expect(target).toHaveValue("");
    expect(note).toHaveValue("Keep drift note");
    expect(
      within(dialog).getByRole("button", { name: "保存调整" }),
    ).toBeDisabled();
    await user.type(target, "150.00");
    expect(within(dialog).getByText("+50.00 CNY")).toBeVisible();
    await user.click(within(dialog).getByRole("button", { name: "保存调整" }));
    await waitFor(() => expect(puts).toHaveLength(1));
    expect(puts[0]).toEqual({
      accountId: account.id,
      expectedAccountNature: "asset",
      expectedDerivedBalance: { amount: "100.00", currency: "CNY" },
      note: "Keep drift note",
      targetBalance: { amount: "150.00", currency: "CNY" },
      transactionDate: adjustment.transactionDate,
    });
  });

  it("keeps the Account role error when confirming a simultaneous archived currency drift", async () => {
    const user = userEvent.setup();
    const activeOriginal = {
      id: account.id,
      name: "Operating cash",
      status: "active" as const,
    };
    const reserve = {
      id: otherAccount.id,
      name: "Reserve cash",
      status: "active" as const,
    };
    const baseAdjustment = transactions[3] as Extract<
      FinanceTransactionResponse,
      { kind: "balanceAdjustment" }
    >;
    const adjustment = {
      ...baseAdjustment,
      account: activeOriginal,
    } satisfies FinanceTransactionResponse;
    let archivedAndChanged = false;
    const accountsFixture = () => [
      fullAccountRecord(
        archivedAndChanged
          ? { ...activeOriginal, currency: "CNY", status: "archived" }
          : activeOriginal,
      ),
      fullAccountRecord(reserve),
    ];
    const puts: unknown[] = [];
    mockLedger();
    server.use(
      getGetFinanceTransactionMockHandler(adjustment),
      getListFinanceAccountsMockHandler(() => accountsFixture()),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([
        { code: "CNY", minorUnit: 2 },
        { code: "USD", minorUnit: 2 },
      ]),
      http.get(
        "*/api/finance/ledgers/:ledgerId/accounts/:accountId/balance-adjustment-context",
        ({ params, request }) => {
          const selectedAccount = accountsFixture().find(
            (item) => item.id === params.accountId,
          )!;
          return HttpResponse.json({
            account: {
              id: selectedAccount.id,
              name: selectedAccount.name,
              status: selectedAccount.status,
            },
            accountNature: "asset",
            derivedComparisonBalance: {
              amount: selectedAccount.currency === "CNY" ? "100.00" : "20.00",
              currency: selectedAccount.currency,
            },
            transactionDate: new URL(request.url).searchParams.get(
              "transactionDate",
            ),
          });
        },
      ),
      http.put(
        "*/api/finance/ledgers/:ledgerId/balance-adjustments/:transactionId",
        async ({ request }) => {
          puts.push(await request.json());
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
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    await user.type(target, "30.00");
    await user.clear(note);
    await user.type(note, "Keep role error");
    expect(within(dialog).getByText("+10.00 USD")).toBeVisible();

    archivedAndChanged = true;
    await act(async () => {
      await queryClient.refetchQueries({
        queryKey: getListFinanceAccountsQueryKey(ledgerId),
        exact: true,
      });
    });
    const expectedError =
      "所选 Account Operating cash 已归档。请选择其他启用的 Account；目标余额和备注已保留。";
    expect(
      await within(dialog).findByText(
        (_, element) =>
          element?.getAttribute("data-slot") === "field-error" &&
          element.textContent === expectedError,
      ),
    ).toBeVisible();
    expect(await within(dialog).findByText(/币种已变化/)).toBeVisible();
    expect(target).toHaveValue("");
    expect(target).toBeDisabled();
    await user.click(
      within(dialog).getByRole("button", {
        name: "确认刷新后的 Account 币种",
      }),
    );
    expect(
      within(dialog).getByText(
        (_, element) =>
          element?.getAttribute("data-slot") === "field-error" &&
          element.textContent === expectedError,
      ),
    ).toBeVisible();
    expect(
      within(dialog).getByRole("combobox", { name: "Account" }),
    ).toHaveAttribute("aria-invalid", "true");
    expect(within(dialog).queryByText(/币种已变化/)).not.toBeInTheDocument();
    expect(
      within(dialog).queryByText("推导余额币种不一致"),
    ).not.toBeInTheDocument();
    expect(note).toHaveValue("Keep role error");
    expect(target).toBeDisabled();
    expect(
      within(dialog).getByRole("button", { name: "保存调整" }),
    ).toBeDisabled();
    expect(puts).toEqual([]);
  });

  it("removes a stale history Adjustment when initial edit detail is not found", async () => {
    const user = userEvent.setup();
    const adjustment = transactions[3]!;
    let missing = false;
    mockLedger();
    mockEditReferences();
    server.use(
      getListFinanceTransactionsMockHandler(() => ({
        items: missing ? [] : [adjustment],
        nextCursor: null,
      })),
      http.get(
        "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
        () => {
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
    );
    renderRoute(`/finance/transactions?ledger=${ledgerId}`);
    await chooseHistoryAction(
      user,
      "balanceAdjustment",
      "2026-08-16",
      transactionId,
      "编辑",
    );
    expect(await screen.findByRole("status")).toHaveTextContent(
      "此 Transaction 不可用，可能已被移除。",
    );
    await waitFor(() =>
      expect(
        screen.queryByRole("row", { name: /^Balance Adjustment，/ }),
      ).not.toBeInTheDocument(),
    );
    expect(
      screen.queryByRole("button", {
        name: new RegExp(`更多操作：.*${transactionId}`),
      }),
    ).not.toBeInTheDocument();
  });

  it.each(["success", "error"] as const)(
    "preserves an initialized Adjustment draft through a background detail refetch: %s",
    async (outcome) => {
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
              derivedComparisonBalance: { amount: "20.00", currency: "USD" },
              transactionDate: adjustment.transactionDate,
            }),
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
      const note = within(dialog).getByRole("textbox", { name: "备注" });
      await user.clear(note);
      await user.type(note, "Keep this draft");

      let releaseFetch!: () => void;
      const gate = new Promise<void>((resolve) => {
        releaseFetch = resolve;
      });
      let started = false;
      server.use(
        http.get(
          "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
          async () => {
            started = true;
            await gate;
            return outcome === "success"
              ? HttpResponse.json(adjustment)
              : HttpResponse.json(
                  {
                    type: "about:blank",
                    title: "Unavailable",
                    status: 503,
                    detail: "Try again",
                  },
                  { status: 503 },
                );
          },
        ),
      );
      act(() => {
        void queryClient.refetchQueries({
          queryKey: getGetFinanceTransactionQueryKey(ledgerId, transactionId),
          exact: true,
        });
      });
      await waitFor(() => expect(started).toBe(true));
      expect(
        within(dialog).getByRole("textbox", { name: "目标余额" }),
      ).toHaveValue("25.00");
      expect(within(dialog).getByRole("textbox", { name: "备注" })).toHaveValue(
        "Keep this draft",
      );
      releaseFetch();
      await waitFor(
        () =>
          expect(
            queryClient.isFetching({
              queryKey: getGetFinanceTransactionQueryKey(
                ledgerId,
                transactionId,
              ),
            }),
          ).toBe(0),
        { timeout: 10_000 },
      );
      expect(
        within(dialog).getByRole("textbox", { name: "目标余额" }),
      ).toHaveValue("25.00");
      expect(within(dialog).getByRole("textbox", { name: "备注" })).toHaveValue(
        "Keep this draft",
      );
    },
    15_000,
  );

  it("completes a pending Adjustment replacement during background detail refetch", async () => {
    const user = userEvent.setup();
    const adjustment = transactions[3]!;
    let updated = false;
    let puts = 0;
    let releasePut!: () => void;
    const putGate = new Promise<void>((resolve) => {
      releasePut = resolve;
    });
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
          await putGate;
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

    let releaseFetch!: () => void;
    const fetchGate = new Promise<void>((resolve) => {
      releaseFetch = resolve;
    });
    let started = false;
    server.use(
      http.get(
        "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
        async () => {
          started = true;
          await fetchGate;
          return HttpResponse.json(adjustment);
        },
      ),
    );
    act(() => {
      void queryClient.refetchQueries({
        queryKey: getGetFinanceTransactionQueryKey(ledgerId, transactionId),
        exact: true,
      });
    });
    await waitFor(() => expect(started).toBe(true));
    expect(
      within(dialog).getByRole("textbox", { name: "目标余额" }),
    ).toHaveValue("25.00");
    releaseFetch();
    await waitFor(() =>
      expect(
        queryClient.isFetching({
          queryKey: getGetFinanceTransactionQueryKey(ledgerId, transactionId),
        }),
      ).toBe(0),
    );
    releasePut();
    await waitFor(
      () => {
        expect(
          screen.queryByRole("dialog", { name: "编辑 Balance Adjustment" }),
        ).not.toBeInTheDocument();
        expect(screen.getByRole("status")).toHaveTextContent(
          "已更新Balance Adjustment。",
        );
      },
      { timeout: 10_000 },
    );
    expect(puts).toBe(1);
  }, 15_000);
  it("opens a fixed-kind edit dialog from an ordinary detail", async () => {
    const user = userEvent.setup();
    mockLedger();
    mockEditReferences();
    server.use(getGetFinanceTransactionMockHandler(transactions[1]!));
    renderRoute(`/finance/transactions/${transactionId}?ledger=${ledgerId}`);

    await user.click(
      await screen.findByRole("button", { name: /^编辑：支出/ }),
    );
    expect(
      await screen.findByRole("dialog", { name: "编辑支出" }),
    ).toBeVisible();
    expect(screen.getByRole("textbox", { name: "金额" })).toHaveValue(
      money.amount,
    );
    expect(screen.getByRole("dialog")).toHaveTextContent(
      "此 Transaction 的类型固定，不能更改。请完整填写替换内容；原有已归档的引用只能保留在原角色中。",
    );
  });

  it("replaces an Expense exactly while retaining its archived Account and choosing Uncategorized", async () => {
    const user = userEvent.setup();
    const original = transactions[1]!;
    if (original.kind !== "expense")
      throw new Error("Expected Expense fixture");
    let submitted: unknown;
    mockLedger();
    mockEditReferences();
    server.use(
      getGetFinanceTransactionMockHandler(original),
      http.put(
        "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
        async ({ request }) => {
          submitted = await request.json();
          return HttpResponse.json({
            ...original,
            categoryAllocations: [{ amount: money, category: null }],
            note: "changed",
          });
        },
      ),
    );
    renderRoute(`/finance/transactions/${transactionId}?ledger=${ledgerId}`);
    await user.click(
      await screen.findByRole("button", { name: /^编辑：支出/ }),
    );
    const dialog = await screen.findByRole("dialog", { name: "编辑支出" });
    const accountChoice = within(dialog).getByRole("combobox", {
      name: "Account",
    });
    expect(accountChoice).toHaveValue(account.id);
    await waitFor(() => expect(accountChoice).toBeEnabled());
    expect(
      within(dialog).getByRole("option", {
        name: `Cash（已归档）（Account ID ${account.id}） · USD`,
      }),
    ).toBeVisible();
    await waitFor(() =>
      expect(
        within(dialog).getByRole("combobox", { name: "Category" }),
      ).toBeEnabled(),
    );
    await user.selectOptions(
      within(dialog).getByRole("combobox", { name: "Category" }),
      "",
    );
    expect(
      within(dialog).getByRole("combobox", { name: "Category" }),
    ).toHaveValue("");
    await user.clear(within(dialog).getByRole("textbox", { name: "备注" }));
    await user.type(
      within(dialog).getByRole("textbox", { name: "备注" }),
      "changed",
    );
    await user.click(within(dialog).getByRole("button", { name: "保存更改" }));
    await waitFor(() =>
      expect(submitted).toEqual({
        accountId: account.id,
        categoryAllocations: [{ amount: money, categoryId: null }],
        economicAmount: money,
        kind: "expense",
        note: "changed",
        transactionDate: "2026-08-16",
      }),
    );
    expect(await screen.findByRole("status")).toHaveTextContent("已更新支出。");
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /^编辑：支出/ })).toHaveFocus(),
    );
    expect(screen.getByText("changed")).toBeVisible();
  });

  it.each(["income", "internalTransfer"] as const)(
    "keeps the $kind archived reference in its original role",
    async (kind) => {
      const user = userEvent.setup();
      const original =
        kind === "income"
          ? {
              ...transactions[0]!,
              categoryAllocations:
                transactions[1]!.kind === "expense"
                  ? transactions[1]!.categoryAllocations
                  : [],
            }
          : transactions[2]!;
      let submitted: unknown;
      mockLedger();
      mockEditReferences();
      server.use(
        getGetFinanceTransactionMockHandler(original),
        http.put(
          "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
          async ({ request }) => {
            submitted = await request.json();
            return HttpResponse.json(original);
          },
        ),
      );
      renderRoute(`/finance/transactions/${transactionId}?ledger=${ledgerId}`);
      await user.click(
        await screen.findByRole("button", {
          name: kind === "income" ? /^编辑：收入/ : /^编辑：Internal Transfer/,
        }),
      );
      const dialog = await screen.findByRole("dialog", {
        name: kind === "income" ? "编辑收入" : "编辑 Internal Transfer",
      });
      await waitFor(() =>
        expect(
          within(dialog).getByRole("button", { name: "保存更改" }),
        ).toBeEnabled(),
      );
      if (kind === "income") {
        expect(
          within(dialog).getByRole("combobox", { name: "Category" }),
        ).toHaveValue("44444444-4444-4444-8444-444444444444");
      } else {
        expect(
          within(dialog).getByRole("combobox", { name: "转出 Account" }),
        ).toHaveValue(account.id);
        expect(
          within(dialog).getByRole("combobox", { name: "转入 Account" }),
        ).toHaveValue(otherAccount.id);
      }
      await user.click(
        within(dialog).getByRole("button", { name: "保存更改" }),
      );
      await waitFor(() =>
        expect(submitted).toEqual(
          kind === "income"
            ? {
                accountId: account.id,
                categoryAllocations: [
                  {
                    amount: money,
                    categoryId: "44444444-4444-4444-8444-444444444444",
                  },
                ],
                economicAmount: money,
                kind: "income",
                note: "Exact note",
                transactionDate: "2026-08-16",
              }
            : {
                amount: money,
                destinationAccountId: otherAccount.id,
                kind: "internalTransfer",
                note: "Exact note",
                sourceAccountId: account.id,
                transactionDate: "2026-08-16",
              },
        ),
      );
    },
  );

  it("preserves archived Internal Transfer roles in place and offers only active replacement choices", async () => {
    const user = userEvent.setup();
    const archivedSource = {
      id: "66666666-6666-4666-8666-666666666661",
      name: "Old source",
      status: "archived" as const,
    };
    const archivedDestination = {
      id: "66666666-6666-4666-8666-666666666662",
      name: "Old destination",
      status: "archived" as const,
    };
    const activeSource = {
      id: "66666666-6666-4666-8666-666666666663",
      name: "New source",
      status: "active" as const,
    };
    const activeDestination = {
      id: "66666666-6666-4666-8666-666666666664",
      name: "New destination",
      status: "active" as const,
    };
    const full = (reference: {
      id: string;
      name: string;
      status: "active" | "archived";
    }) => ({
      ...reference,
      currency: "USD" as const,
      currentBalance: { amount: "0.00", currency: "USD" as const },
      nature: "asset" as const,
      openingBalance: { amount: "0.00", currency: "USD" as const },
      trackingStartDate: "2026-01-01",
    });
    const original = {
      ...base,
      destinationAccount: archivedDestination,
      destinationAmount: money,
      kind: "internalTransfer",
      note: "Original transfer note",
      sourceAccount: archivedSource,
      sourceAmount: money,
    } satisfies FinanceTransactionResponse;
    let submitted: unknown;
    mockLedger();
    server.use(
      getGetFinanceTransactionMockHandler(original),
      getListFinanceAccountsMockHandler([
        full(archivedSource),
        full(archivedDestination),
        full(activeSource),
        full(activeDestination),
      ]),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([{ code: "USD", minorUnit: 2 }]),
      http.put(
        "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
        async ({ request }) => {
          submitted = await request.json();
          return HttpResponse.json({
            ...original,
            note: "Revised transfer note",
          });
        },
      ),
    );
    renderRoute(`/finance/transactions/${transactionId}?ledger=${ledgerId}`);
    await user.click(
      await screen.findByRole("button", { name: /^编辑：Internal Transfer/ }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "编辑 Internal Transfer",
    });
    await waitFor(() =>
      expect(
        within(dialog).getByRole("button", { name: "保存更改" }),
      ).toBeEnabled(),
    );
    const source = within(dialog).getByRole("combobox", {
      name: "转出 Account",
    });
    const destination = within(dialog).getByRole("combobox", {
      name: "转入 Account",
    });
    expect(source).toHaveValue(archivedSource.id);
    expect(destination).toHaveValue(archivedDestination.id);
    expect(
      within(source).getByRole("option", {
        name: "Old source（已归档） · USD",
      }),
    ).toBeInTheDocument();
    expect(
      within(source).queryByRole("option", { name: /Old destination/ }),
    ).not.toBeInTheDocument();
    expect(
      within(source).getByRole("option", { name: "New source · USD" }),
    ).toBeInTheDocument();
    expect(
      within(source).getByRole("option", { name: "New destination · USD" }),
    ).toBeInTheDocument();
    expect(
      within(destination).getByRole("option", {
        name: "Old destination（已归档） · USD",
      }),
    ).toBeInTheDocument();
    expect(
      within(destination).queryByRole("option", { name: /Old source/ }),
    ).not.toBeInTheDocument();
    expect(
      within(destination).getByRole("option", { name: "New source · USD" }),
    ).toBeInTheDocument();
    expect(
      within(destination).getByRole("option", {
        name: "New destination · USD",
      }),
    ).toBeInTheDocument();
    expect(
      within(dialog).queryByRole("combobox", { name: /Category/ }),
    ).not.toBeInTheDocument();
    expect(
      within(dialog).getByRole("textbox", { name: "金额" }),
    ).toHaveAccessibleDescription("金额币种：USD。");
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    await user.clear(note);
    await user.type(note, "Revised transfer note");
    await user.click(within(dialog).getByRole("button", { name: "保存更改" }));
    await waitFor(() =>
      expect(submitted).toEqual({
        amount: money,
        destinationAccountId: archivedDestination.id,
        kind: "internalTransfer",
        note: "Revised transfer note",
        sourceAccountId: archivedSource.id,
        transactionDate: "2026-08-16",
      }),
    );
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "编辑 Internal Transfer" }),
      ).not.toBeInTheDocument(),
    );
    expect(screen.getByText("Revised transfer note")).toBeVisible();
  });

  it("blocks stale replacement roles and currency changes before replacing an Internal Transfer", async () => {
    const user = userEvent.setup();
    const source = {
      id: "66666666-6666-4666-8666-666666666671",
      name: "Source wallet",
      status: "active" as const,
    };
    const destination = {
      id: "66666666-6666-4666-8666-666666666672",
      name: "Destination wallet",
      status: "active" as const,
    };
    const alternateSource = {
      id: "66666666-6666-4666-8666-666666666673",
      name: "Alternate source",
      status: "active" as const,
    };
    const alternateDestination = {
      id: "66666666-6666-4666-8666-666666666674",
      name: "Alternate destination",
      status: "active" as const,
    };
    const full = (reference: {
      id: string;
      name: string;
      status: "active" | "archived";
    }) => ({
      ...reference,
      currency: "USD" as const,
      currentBalance: { amount: "0.00", currency: "USD" as const },
      nature: "asset" as const,
      openingBalance: { amount: "0.00", currency: "USD" as const },
      trackingStartDate: "2026-01-01",
    });
    const original = {
      ...base,
      destinationAccount: destination,
      destinationAmount: money,
      kind: "internalTransfer",
      note: "Exact note",
      sourceAccount: source,
      sourceAmount: money,
    } satisfies FinanceTransactionResponse;
    let accountReads = 0;
    let puts = 0;
    mockLedger();
    server.use(
      getGetFinanceTransactionMockHandler(original),
      http.get("*/api/finance/ledgers/:ledgerId/accounts", () => {
        accountReads += 1;
        return HttpResponse.json(
          accountReads === 1
            ? [
                full(source),
                full(destination),
                full(alternateSource),
                full(alternateDestination),
              ]
            : [
                full(source),
                full(destination),
                { ...full(alternateSource), status: "archived" },
                {
                  ...full(alternateDestination),
                  currency: "CNY",
                  currentBalance: { amount: "0.00", currency: "CNY" },
                  openingBalance: { amount: "0.00", currency: "CNY" },
                },
              ],
        );
      }),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([
        { code: "USD", minorUnit: 2 },
        { code: "CNY", minorUnit: 2 },
      ]),
      http.put(
        "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
        () => {
          puts += 1;
          return HttpResponse.json(original);
        },
      ),
    );
    renderRoute(`/finance/transactions/${transactionId}?ledger=${ledgerId}`);
    await user.click(
      await screen.findByRole("button", { name: /^编辑：Internal Transfer/ }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "编辑 Internal Transfer",
    });
    await waitFor(() =>
      expect(
        within(dialog).getByRole("button", { name: "保存更改" }),
      ).toBeEnabled(),
    );
    const sourceChoice = within(dialog).getByRole("combobox", {
      name: "转出 Account",
    });
    const destinationChoice = within(dialog).getByRole("combobox", {
      name: "转入 Account",
    });
    await user.selectOptions(sourceChoice, alternateSource.id);
    await user.selectOptions(destinationChoice, alternateDestination.id);
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    await user.clear(note);
    await user.type(note, "Keep stale transfer draft");
    await user.click(within(dialog).getByRole("button", { name: "保存更改" }));
    await waitFor(() =>
      expect(sourceChoice).toHaveAccessibleErrorMessage(
        "请选择原有转出 Account 或已启用的 Account。",
      ),
    );
    expect(destinationChoice).toHaveAccessibleErrorMessage(
      "转入 Account 的币种已改变。请重新选择后再保存。",
    );
    expect(within(dialog).getByText("请检查所选引用后重试。")).toBeVisible();
    await waitFor(() => expect(sourceChoice).toHaveFocus());
    expect(sourceChoice).toHaveValue(alternateSource.id);
    expect(destinationChoice).toHaveValue(alternateDestination.id);
    expect(note).toHaveValue("Keep stale transfer draft");
    expect(accountReads).toBe(2);
    expect(puts).toBe(0);
  });

  it("refreshes stale transfer references after a server currency conflict and focuses the destination", async () => {
    const user = userEvent.setup();
    const transfer = transactions[2]!;
    let accountReads = 0;
    mockLedger();
    mockEditReferences();
    server.use(
      getGetFinanceTransactionMockHandler(transfer),
      http.get("*/api/finance/ledgers/:ledgerId/accounts", () => {
        accountReads += 1;
        return HttpResponse.json([
          fullAccount(account),
          fullAccount(otherAccount),
        ]);
      }),
      http.put(
        "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
        () =>
          HttpResponse.json(
            {
              type: "about:blank",
              title: "Unprocessable Entity",
              status: 422,
              code: "validation_error",
              detail:
                "Transfer Accounts and amount must use the same currency.",
            },
            { status: 422 },
          ),
      ),
    );
    renderRoute(`/finance/transactions/${transactionId}?ledger=${ledgerId}`);
    await user.click(
      await screen.findByRole("button", { name: /^编辑：Internal Transfer/ }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "编辑 Internal Transfer",
    });
    await waitFor(() =>
      expect(
        within(dialog).getByRole("button", { name: "保存更改" }),
      ).toBeEnabled(),
    );
    const destination = within(dialog).getByRole("combobox", {
      name: "转入 Account",
    });
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    await user.clear(note);
    await user.type(note, "keep conflict draft");
    await user.click(within(dialog).getByRole("button", { name: "保存更改" }));
    await waitFor(() =>
      expect(destination).toHaveAccessibleErrorMessage(
        "请选择与转出 Account 币种相同的转入 Account。",
      ),
    );
    await waitFor(() => expect(destination).toHaveFocus());
    expect(
      within(dialog).getByText(
        (_, element) =>
          element?.textContent === "请检查 Transaction 字段后重试。",
      ),
    ).toBeVisible();
    expect(note).toHaveValue("keep conflict draft");
    expect(accountReads).toBeGreaterThan(1);
  });

  it("keeps protected Internal Transfer replacement drafts distinct and exits when missing", async () => {
    const user = userEvent.setup();
    const transfer = transactions[2]!;
    mockLedger();
    mockEditReferences();
    server.use(
      getGetFinanceTransactionMockHandler(transfer),
      http.put(
        "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
        () =>
          HttpResponse.json(
            {
              type: "about:blank",
              title: "Conflict",
              status: 409,
              code: "finance_linked_record_protected",
              detail: "Account is linked to a confirmed Advance.",
            },
            { status: 409 },
          ),
      ),
    );
    const { unmount } = renderRoute(
      `/finance/transactions/${transactionId}?ledger=${ledgerId}`,
    );
    await user.click(
      await screen.findByRole("button", { name: /^编辑：Internal Transfer/ }),
    );
    let dialog = await screen.findByRole("dialog", {
      name: "编辑 Internal Transfer",
    });
    await waitFor(() =>
      expect(
        within(dialog).getByRole("button", { name: "保存更改" }),
      ).toBeEnabled(),
    );
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    await user.clear(note);
    await user.type(note, "keep protected transfer");
    await user.click(within(dialog).getByRole("button", { name: "保存更改" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "此 Internal Transfer 或其转出/转入 Account 受已确认的关联记录保护，无法替换。取消即可保持原记录不变。",
    );
    expect(
      within(dialog).getByRole("combobox", { name: "转出 Account" }),
    ).toHaveValue(account.id);
    expect(
      within(dialog).getByRole("combobox", { name: "转入 Account" }),
    ).toHaveValue(otherAccount.id);
    expect(note).toHaveValue("keep protected transfer");
    const sourceChoice = within(dialog).getByRole("combobox", {
      name: "转出 Account",
    });
    const destinationChoice = within(dialog).getByRole("combobox", {
      name: "转入 Account",
    });
    const save = within(dialog).getByRole("button", { name: "保存更改" });
    await waitFor(() => expect(save).toHaveFocus());
    expect(sourceChoice).not.toHaveAttribute("aria-invalid", "true");
    expect(destinationChoice).not.toHaveAttribute("aria-invalid", "true");
    expect(sourceChoice).toHaveValue(account.id);
    expect(destinationChoice).toHaveValue(otherAccount.id);
    expect(save).toBeEnabled();
    expect(within(dialog).getByRole("button", { name: "取消" })).toBeEnabled();
    expect(
      screen.getByRole("dialog", { name: "编辑 Internal Transfer" }),
    ).toBeVisible();
    unmount();

    let putCount = 0;
    mockLedger();
    mockEditReferences();
    server.use(
      getGetFinanceTransactionMockHandler(transfer),
      http.put(
        "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
        () => {
          putCount += 1;
          return HttpResponse.json(
            {
              type: "about:blank",
              title: "Not Found",
              status: 404,
              code: "finance_transaction_not_found",
              detail: "Transaction not found.",
            },
            { status: 404 },
          );
        },
      ),
    );
    renderRoute(`/finance/transactions/${transactionId}?ledger=${ledgerId}`);
    await user.click(
      await screen.findByRole("button", { name: /^编辑：Internal Transfer/ }),
    );
    dialog = await screen.findByRole("dialog", {
      name: "编辑 Internal Transfer",
    });
    await waitFor(() =>
      expect(
        within(dialog).getByRole("button", { name: "保存更改" }),
      ).toBeEnabled(),
    );
    await user.click(within(dialog).getByRole("button", { name: "保存更改" }));
    expect(
      await screen.findByRole(
        "heading",
        { name: "Transaction 不可用" },
        { timeout: 5_000 },
      ),
    ).toBeVisible();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(putCount).toBe(1);
    expect(
      screen.getAllByRole("link", { name: "前往 Transactions" }).at(-1),
    ).toHaveAttribute("href", `/finance/transactions?ledger=${ledgerId}`);
  });

  it("keeps the edit draft for a missing Account response and blocks a duplicate pending replacement", async () => {
    const user = userEvent.setup();
    const original = transactions[1]!;
    let requests = 0;
    let finish: (() => void) | undefined;
    mockLedger();
    mockEditReferences();
    server.use(
      getGetFinanceTransactionMockHandler(original),
      http.put(
        "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
        async () => {
          requests++;
          if (requests === 1)
            return HttpResponse.json(
              {
                type: "about:blank",
                title: "Not Found",
                status: 404,
                code: "finance_account_not_found",
                detail: "Account not found.",
              },
              { status: 404 },
            );
          await new Promise<void>((resolve) => {
            finish = resolve;
          });
          return HttpResponse.json(original);
        },
      ),
    );
    renderRoute(`/finance/transactions/${transactionId}?ledger=${ledgerId}`);
    await user.click(
      await screen.findByRole("button", { name: /^编辑：支出/ }),
    );
    let dialog = await screen.findByRole("dialog", { name: "编辑支出" });
    await waitFor(() =>
      expect(
        within(dialog).getByRole("button", { name: "保存更改" }),
      ).toBeEnabled(),
    );
    await user.click(within(dialog).getByRole("button", { name: "保存更改" }));
    await waitFor(() =>
      expect(
        within(dialog).getByRole("combobox", { name: "Account" }),
      ).toHaveAccessibleErrorMessage(
        "所选 Account 已不可用。请选择其他 Account。",
      ),
    );
    expect(within(dialog).getByRole("alert")).toHaveTextContent(
      "所选 Account 已不可用。请选择其他 Account。",
    );
    expect(within(dialog).getByRole("textbox", { name: "金额" })).toHaveValue(
      money.amount,
    );
    await user.click(within(dialog).getByRole("button", { name: "保存更改" }));
    dialog = screen.getByRole("dialog", { name: "编辑支出" });
    await waitFor(() => expect(requests).toBe(2));
    expect(within(dialog).getByRole("button", { name: "取消" })).toBeDisabled();
    await user.keyboard("{Escape}");
    expect(screen.getByRole("dialog", { name: "编辑支出" })).toBeVisible();
    finish?.();
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "编辑支出" }),
      ).not.toBeInTheDocument(),
    );
    expect(requests).toBe(2);
  });

  it("keeps a pending PUT locked after route Back/Forward and permits another Transaction", async () => {
    const user = userEvent.setup();
    const original = transactions[0]!;
    const requests: string[] = [];
    let releaseFirst: (() => void) | undefined;
    const held = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    mockLedger();
    mockEditReferences();
    server.use(
      getGetFinanceTransactionMockHandler(({ params }) => ({
        ...original,
        id: String(params.transactionId),
      })),
      http.put(
        "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
        async ({ params }) => {
          const id = String(params.transactionId);
          requests.push(id);
          if (id === transactionId) await held;
          return HttpResponse.json({ ...original, id });
        },
      ),
    );
    const { router } = renderRoute(
      `/finance/transactions/${transactionId}?ledger=${ledgerId}`,
    );
    try {
      await user.click(
        await screen.findByRole("button", { name: /^编辑：收入/ }),
      );
      let dialog = await screen.findByRole("dialog", { name: "编辑收入" });
      await waitFor(() =>
        expect(
          within(dialog).getByRole("button", { name: "保存更改" }),
        ).toBeEnabled(),
      );
      await user.click(
        within(dialog).getByRole("button", { name: "保存更改" }),
      );
      await waitFor(() => expect(requests).toEqual([transactionId]));

      await act(async () => {
        await router.navigate(
          `/finance/transactions/${duplicateTransactionId}?ledger=${ledgerId}`,
        );
      });
      await user.click(
        await screen.findByRole("button", { name: /^编辑：收入/ }),
      );
      dialog = await screen.findByRole("dialog", { name: "编辑收入" });
      await waitFor(() =>
        expect(
          within(dialog).getByRole("button", { name: "保存更改" }),
        ).toBeEnabled(),
      );
      await user.click(
        within(dialog).getByRole("button", { name: "保存更改" }),
      );
      await waitFor(() =>
        expect(requests).toEqual([transactionId, duplicateTransactionId]),
      );

      await act(async () => {
        await router.navigate(-1);
      });
      await user.click(
        await screen.findByRole("button", { name: /^编辑：收入/ }),
      );
      dialog = await screen.findByRole("dialog");
      expect(dialog).toHaveTextContent(/正在替换此 Transaction/);
      expect(
        within(dialog).queryByRole("button", { name: "保存更改" }),
      ).not.toBeInTheDocument();
      await act(async () => {
        await router.navigate(1);
      });
      await act(async () => {
        await router.navigate(-1);
      });
      await user.click(
        await screen.findByRole("button", { name: /^编辑：收入/ }),
      );
      expect(await screen.findByRole("dialog")).toHaveTextContent(
        /正在替换此 Transaction/,
      );
      expect(requests).toEqual([transactionId, duplicateTransactionId]);

      releaseFirst?.();
      await waitFor(() =>
        expect(
          within(screen.getByRole("dialog", { name: "编辑收入" })).getByRole(
            "button",
            { name: "保存更改" },
          ),
        ).toBeEnabled(),
      );
      expect(requests).toEqual([transactionId, duplicateTransactionId]);
    } finally {
      releaseFirst?.();
    }
  });

  it("scopes a pending replacement to its Ledger when Transaction IDs match", async () => {
    const user = userEvent.setup();
    const original = transactions[0]!;
    const requests: string[] = [];
    let releaseFirst: (() => void) | undefined;
    const held = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    server.use(
      getListFinanceLedgersMockHandler([
        { id: ledgerId, name: "Personal" },
        { id: otherLedgerId, name: "Shared" },
      ]),
    );
    mockEditReferences();
    server.use(
      getGetFinanceTransactionMockHandler(({ params }) => ({
        ...original,
        ledgerId: String(params.ledgerId),
      })),
      http.put(
        "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
        async ({ params }) => {
          const id = String(params.ledgerId);
          requests.push(id);
          if (id === ledgerId) await held;
          return HttpResponse.json({ ...original, ledgerId: id });
        },
      ),
    );
    const { router } = renderRoute(
      `/finance/transactions/${transactionId}?ledger=${ledgerId}`,
    );
    try {
      await user.click(
        await screen.findByRole("button", { name: /^编辑：收入/ }),
      );
      let dialog = await screen.findByRole("dialog", { name: "编辑收入" });
      await waitFor(() =>
        expect(
          within(dialog).getByRole("button", { name: "保存更改" }),
        ).toBeEnabled(),
      );
      await user.click(
        within(dialog).getByRole("button", { name: "保存更改" }),
      );
      await waitFor(() => expect(requests).toEqual([ledgerId]));

      await act(async () => {
        await router.navigate(
          `/finance/transactions/${transactionId}?ledger=${otherLedgerId}`,
        );
      });
      await user.click(
        await screen.findByRole("button", { name: /^编辑：收入/ }),
      );
      dialog = await screen.findByRole("dialog", { name: "编辑收入" });
      await waitFor(() =>
        expect(
          within(dialog).getByRole("button", { name: "保存更改" }),
        ).toBeEnabled(),
      );
      await user.click(
        within(dialog).getByRole("button", { name: "保存更改" }),
      );
      await waitFor(() => expect(requests).toEqual([ledgerId, otherLedgerId]));
    } finally {
      releaseFirst?.();
    }
  });

  it.each([
    ["finance_account_archived", 409, "Account"],
    ["finance_account_not_found", 404, "Account"],
    ["finance_category_archived", 409, "Category"],
    ["finance_category_not_found", 404, "Category"],
  ] as const)(
    "marks %s on the %s field and preserves the draft",
    async (code, responseStatus, fieldName) => {
      const user = userEvent.setup();
      mockLedger();
      mockEditReferences();
      server.use(
        getGetFinanceTransactionMockHandler(transactions[1]!),
        http.put(
          "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
          () =>
            HttpResponse.json(
              {
                type: "about:blank",
                title: responseStatus === 404 ? "Not Found" : "Conflict",
                status: responseStatus,
                code,
                detail: "Reference changed.",
              },
              { status: responseStatus },
            ),
        ),
      );
      renderRoute(`/finance/transactions/${transactionId}?ledger=${ledgerId}`);
      await user.click(
        await screen.findByRole("button", { name: /^编辑：支出/ }),
      );
      const dialog = await screen.findByRole("dialog", {
        name: "编辑支出",
      });
      await waitFor(() =>
        expect(
          within(dialog).getByRole("button", { name: "保存更改" }),
        ).toBeEnabled(),
      );
      await user.clear(within(dialog).getByRole("textbox", { name: "备注" }));
      await user.type(
        within(dialog).getByRole("textbox", { name: "备注" }),
        "keep draft",
      );
      await user.click(
        within(dialog).getByRole("button", { name: "保存更改" }),
      );
      const field = within(dialog).getByRole("combobox", { name: fieldName });
      await waitFor(() =>
        expect(field).toHaveAttribute("aria-invalid", "true"),
      );
      expect(field).toHaveAttribute(
        "aria-errormessage",
        fieldName === "Account"
          ? "edit-accountId-error"
          : "edit-category-error",
      );
      expect(field).toHaveFocus();
      expect(within(dialog).getByRole("textbox", { name: "备注" })).toHaveValue(
        "keep draft",
      );
      expect(screen.getByRole("dialog", { name: "编辑支出" })).toBeVisible();
    },
  );

  it.each(["source", "destination"] as const)(
    "localizes only the conflicting transfer %s role after replacement and requires explicit correction",
    async (role) => {
      const user = userEvent.setup();
      const originalSource = {
        id: "66666666-6666-4666-8666-666666666681",
        name: "Source wallet",
        status: "active" as const,
      };
      const originalDestination = {
        id: "66666666-6666-4666-8666-666666666682",
        name: "Destination wallet",
        status: "active" as const,
      };
      const alternateSource = {
        id: "66666666-6666-4666-8666-666666666683",
        name: "Alternate source",
        status: "active" as const,
      };
      const alternateDestination = {
        id: "66666666-6666-4666-8666-666666666684",
        name: "Alternate destination",
        status: "active" as const,
      };
      const original = transferOriginal(originalSource, originalDestination);
      const initialAccounts = [
        fullAccountRecord(originalSource),
        fullAccountRecord(originalDestination),
        fullAccountRecord(alternateSource),
        fullAccountRecord(alternateDestination),
      ];
      const conflictingId =
        role === "source" ? alternateSource.id : alternateDestination.id;
      const conflictAccounts = initialAccounts.map((item) =>
        item.id === conflictingId
          ? { ...item, status: "archived" as const }
          : item,
      );
      let conflicted = false;
      let puts = 0;
      let submitted: unknown;
      mockLedger();
      server.use(
        getGetFinanceTransactionMockHandler(original),
        http.get("*/api/finance/ledgers/:ledgerId/accounts", () =>
          HttpResponse.json(conflicted ? conflictAccounts : initialAccounts),
        ),
        getListFinanceCategoriesMockHandler([]),
        getListFinanceCurrenciesMockHandler([{ code: "USD", minorUnit: 2 }]),
        http.put(
          "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
          async ({ request }) => {
            if (puts++ === 0) {
              conflicted = true;
              return HttpResponse.json(
                {
                  type: "about:blank",
                  title: "Conflict",
                  status: 409,
                  code: "finance_account_archived",
                  detail: "A selected Account is archived.",
                },
                { status: 409 },
              );
            }
            const body = (await request.json()) as Parameters<
              typeof transferResponseFromBody
            >[0];
            submitted = body;
            return HttpResponse.json(
              transferResponseFromBody(body, conflictAccounts),
            );
          },
        ),
      );
      renderRoute(`/finance/transactions/${transactionId}?ledger=${ledgerId}`);
      await user.click(
        await screen.findByRole("button", { name: /^编辑：Internal Transfer/ }),
      );
      const dialog = await screen.findByRole("dialog", {
        name: "编辑 Internal Transfer",
      });
      const save = within(dialog).getByRole("button", { name: "保存更改" });
      await waitFor(() => expect(save).toBeEnabled());
      const sourceChoice = within(dialog).getByRole("combobox", {
        name: "转出 Account",
      });
      const destinationChoice = within(dialog).getByRole("combobox", {
        name: "转入 Account",
      });
      const targetChoice = role === "source" ? sourceChoice : destinationChoice;
      const otherChoice = role === "source" ? destinationChoice : sourceChoice;
      await user.selectOptions(
        targetChoice,
        role === "source" ? alternateSource.id : alternateDestination.id,
      );
      const note = within(dialog).getByRole("textbox", { name: "备注" });
      await user.clear(note);
      await user.type(note, "Keep role draft");
      await user.click(save);
      const message =
        role === "source"
          ? "所选转出 Account 已归档，无法保存此替换。请重新选择原有转出 Account 或已启用的 Account 后重试；当前草稿已保留。"
          : "所选转入 Account 已归档，无法保存此替换。请重新选择不同的原有或启用转入 Account 后重试；当前草稿已保留。";
      await waitFor(() =>
        expect(targetChoice).toHaveAccessibleErrorMessage(message),
      );
      expect(targetChoice).toHaveAttribute("aria-invalid", "true");
      expect(otherChoice).not.toHaveAttribute("aria-invalid", "true");
      await waitFor(() => expect(targetChoice).toHaveFocus());
      expect(note).toHaveValue("Keep role draft");
      expect(sourceChoice).toHaveValue(
        role === "source" ? alternateSource.id : originalSource.id,
      );
      expect(destinationChoice).toHaveValue(
        role === "destination"
          ? alternateDestination.id
          : originalDestination.id,
      );
      expect(puts).toBe(1);
      expect(submitted).toBeUndefined();
      await user.click(save);
      expect(puts).toBe(1);
      expect(targetChoice).toHaveFocus();
      await user.selectOptions(
        targetChoice,
        role === "source" ? originalSource.id : originalDestination.id,
      );
      await waitFor(() =>
        expect(targetChoice).not.toHaveAttribute("aria-invalid", "true"),
      );
      await user.click(save);
      await waitFor(() =>
        expect(submitted).toEqual({
          amount: money,
          destinationAccountId: originalDestination.id,
          kind: "internalTransfer",
          note: "Keep role draft",
          sourceAccountId: originalSource.id,
          transactionDate: "2026-08-16",
        }),
      );
      await waitFor(() =>
        expect(
          screen.queryByRole("dialog", { name: "编辑 Internal Transfer" }),
        ).not.toBeInTheDocument(),
      );
    },
  );

  it("localizes both archived transfer roles and requires both explicit reselections", async () => {
    const user = userEvent.setup();
    const originalSource = {
      id: "66666666-6666-4666-8666-666666666691",
      name: "Source wallet",
      status: "active" as const,
    };
    const originalDestination = {
      id: "66666666-6666-4666-8666-666666666692",
      name: "Destination wallet",
      status: "active" as const,
    };
    const alternateSource = {
      id: "66666666-6666-4666-8666-666666666693",
      name: "Alternate source",
      status: "active" as const,
    };
    const alternateDestination = {
      id: "66666666-6666-4666-8666-666666666694",
      name: "Alternate destination",
      status: "active" as const,
    };
    const original = transferOriginal(originalSource, originalDestination);
    const initialAccounts = [
      fullAccountRecord(originalSource),
      fullAccountRecord(originalDestination),
      fullAccountRecord(alternateSource),
      fullAccountRecord(alternateDestination),
    ];
    const conflictAccounts = initialAccounts.map((item) =>
      item.id === alternateSource.id || item.id === alternateDestination.id
        ? { ...item, status: "archived" as const }
        : item,
    );
    let conflicted = false;
    let puts = 0;
    let submitted: unknown;
    mockLedger();
    server.use(
      getGetFinanceTransactionMockHandler(original),
      http.get("*/api/finance/ledgers/:ledgerId/accounts", () =>
        HttpResponse.json(conflicted ? conflictAccounts : initialAccounts),
      ),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([{ code: "USD", minorUnit: 2 }]),
      http.put(
        "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
        async ({ request }) => {
          if (puts++ === 0) {
            conflicted = true;
            return HttpResponse.json(
              {
                type: "about:blank",
                title: "Conflict",
                status: 409,
                code: "finance_account_archived",
                detail: "A selected Account is archived.",
              },
              { status: 409 },
            );
          }
          const body = (await request.json()) as Parameters<
            typeof transferResponseFromBody
          >[0];
          submitted = body;
          return HttpResponse.json(
            transferResponseFromBody(body, conflictAccounts),
          );
        },
      ),
    );
    renderRoute(`/finance/transactions/${transactionId}?ledger=${ledgerId}`);
    await user.click(
      await screen.findByRole("button", { name: /^编辑：Internal Transfer/ }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "编辑 Internal Transfer",
    });
    const save = within(dialog).getByRole("button", { name: "保存更改" });
    await waitFor(() => expect(save).toBeEnabled());
    const sourceChoice = within(dialog).getByRole("combobox", {
      name: "转出 Account",
    });
    const destinationChoice = within(dialog).getByRole("combobox", {
      name: "转入 Account",
    });
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    await user.selectOptions(sourceChoice, alternateSource.id);
    await user.selectOptions(destinationChoice, alternateDestination.id);
    await user.clear(note);
    await user.type(note, "Keep both role draft");
    await user.click(save);
    const sourceMessage =
      "所选转出 Account 已归档，无法保存此替换。请重新选择原有转出 Account 或已启用的 Account 后重试；当前草稿已保留。";
    const destinationMessage =
      "所选转入 Account 已归档，无法保存此替换。请重新选择不同的原有或启用转入 Account 后重试；当前草稿已保留。";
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
    await waitFor(() => expect(sourceChoice).toHaveFocus());
    expect(note).toHaveValue("Keep both role draft");
    expect(puts).toBe(1);
    await user.click(save);
    expect(puts).toBe(1);
    expect(sourceChoice).toHaveFocus();
    await user.selectOptions(sourceChoice, originalSource.id);
    await waitFor(() =>
      expect(sourceChoice).not.toHaveAttribute("aria-invalid", "true"),
    );
    expect(destinationChoice).toHaveAttribute("aria-invalid", "true");
    await user.click(save);
    expect(puts).toBe(1);
    expect(destinationChoice).toHaveFocus();
    await user.selectOptions(destinationChoice, originalDestination.id);
    await waitFor(() =>
      expect(destinationChoice).not.toHaveAttribute("aria-invalid", "true"),
    );
    await user.click(save);
    await waitFor(() =>
      expect(submitted).toEqual({
        amount: money,
        destinationAccountId: originalDestination.id,
        kind: "internalTransfer",
        note: "Keep both role draft",
        sourceAccountId: originalSource.id,
        transactionDate: "2026-08-16",
      }),
    );
    expect(puts).toBe(2);
  });

  it("attributes a missing selected transfer destination without treating the Transaction as missing", async () => {
    const user = userEvent.setup();
    const originalSource = {
      id: "66666666-6666-4666-8666-6666666666e1",
      name: "Source wallet",
      status: "active" as const,
    };
    const originalDestination = {
      id: "66666666-6666-4666-8666-6666666666e2",
      name: "Destination wallet",
      status: "active" as const,
    };
    const alternateDestination = {
      id: "66666666-6666-4666-8666-6666666666e3",
      name: "Alternate destination",
      status: "active" as const,
    };
    const original = transferOriginal(originalSource, originalDestination);
    const initialAccounts = [
      fullAccountRecord(originalSource),
      fullAccountRecord(originalDestination),
      fullAccountRecord(alternateDestination),
    ];
    const conflictAccounts = initialAccounts.filter(
      (item) => item.id !== alternateDestination.id,
    );
    let conflicted = false;
    let puts = 0;
    let submitted: unknown;
    mockLedger();
    server.use(
      getGetFinanceTransactionMockHandler(original),
      http.get("*/api/finance/ledgers/:ledgerId/accounts", () =>
        HttpResponse.json(conflicted ? conflictAccounts : initialAccounts),
      ),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([{ code: "USD", minorUnit: 2 }]),
      http.put(
        "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
        async ({ request }) => {
          if (puts++ === 0) {
            conflicted = true;
            return HttpResponse.json(
              {
                type: "about:blank",
                title: "Not Found",
                status: 404,
                code: "finance_account_not_found",
                detail: "Account not found.",
              },
              { status: 404 },
            );
          }
          const body = (await request.json()) as Parameters<
            typeof transferResponseFromBody
          >[0];
          submitted = body;
          return HttpResponse.json(
            transferResponseFromBody(body, conflictAccounts),
          );
        },
      ),
    );
    renderRoute(`/finance/transactions/${transactionId}?ledger=${ledgerId}`);
    await user.click(
      await screen.findByRole("button", { name: /^编辑：Internal Transfer/ }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "编辑 Internal Transfer",
    });
    const save = within(dialog).getByRole("button", { name: "保存更改" });
    await waitFor(() => expect(save).toBeEnabled());
    const sourceChoice = within(dialog).getByRole("combobox", {
      name: "转出 Account",
    });
    const destinationChoice = within(dialog).getByRole("combobox", {
      name: "转入 Account",
    });
    await user.selectOptions(destinationChoice, alternateDestination.id);
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    await user.clear(note);
    await user.type(note, "Keep missing account draft");
    await user.click(save);
    const message =
      "所选转入 Account 已不可用，无法保存此替换。请重新选择不同的原有或启用转入 Account 后重试；当前草稿已保留。";
    await waitFor(() =>
      expect(destinationChoice).toHaveAccessibleErrorMessage(message),
    );
    expect(destinationChoice).toHaveAttribute("aria-invalid", "true");
    expect(sourceChoice).not.toHaveAttribute("aria-invalid", "true");
    await waitFor(() => expect(destinationChoice).toHaveFocus());
    expect(destinationChoice).toHaveValue(alternateDestination.id);
    expect(note).toHaveValue("Keep missing account draft");
    expect(
      screen.getByRole("dialog", { name: "编辑 Internal Transfer" }),
    ).toBeVisible();
    expect(
      screen.queryByRole("heading", { name: "Transaction 不可用" }),
    ).not.toBeInTheDocument();
    expect(puts).toBe(1);
    await user.selectOptions(destinationChoice, originalDestination.id);
    await waitFor(() =>
      expect(destinationChoice).not.toHaveAttribute("aria-invalid", "true"),
    );
    await user.click(save);
    await waitFor(() =>
      expect(submitted).toEqual({
        amount: money,
        destinationAccountId: originalDestination.id,
        kind: "internalTransfer",
        note: "Keep missing account draft",
        sourceAccountId: originalSource.id,
        transactionDate: "2026-08-16",
      }),
    );
    expect(puts).toBe(2);
  });

  it.each([
    {
      code: "finance_account_archived",
      sourceKind: "archived",
      destinationKind: "missing",
      sourceMessage:
        "所选转出 Account 已归档，无法保存此替换。请重新选择原有转出 Account 或已启用的 Account 后重试；当前草稿已保留。",
      destinationMessage:
        "所选转入 Account 已不可用，无法保存此替换。请重新选择不同的原有或启用转入 Account 后重试；当前草稿已保留。",
    },
    {
      code: "finance_account_not_found",
      sourceKind: "missing",
      destinationKind: "archived",
      sourceMessage:
        "所选转出 Account 已不可用，无法保存此替换。请重新选择原有转出 Account 或已启用的 Account 后重试；当前草稿已保留。",
      destinationMessage:
        "所选转入 Account 已归档，无法保存此替换。请重新选择不同的原有或启用转入 Account 后重试；当前草稿已保留。",
    },
  ] as const)(
    "classifies mixed transfer Account conflicts independently for $code",
    async ({
      code,
      sourceKind,
      destinationKind,
      sourceMessage,
      destinationMessage,
    }) => {
      const user = userEvent.setup();
      const originalSource = {
        id: "66666666-6666-4666-8666-6666666666f1",
        name: "Source wallet",
        status: "active" as const,
      };
      const originalDestination = {
        id: "66666666-6666-4666-8666-6666666666f2",
        name: "Destination wallet",
        status: "active" as const,
      };
      const alternateSource = {
        id: "66666666-6666-4666-8666-6666666666f3",
        name: "Alternate source",
        status: "active" as const,
      };
      const alternateDestination = {
        id: "66666666-6666-4666-8666-6666666666f4",
        name: "Alternate destination",
        status: "active" as const,
      };
      const original = transferOriginal(originalSource, originalDestination);
      const initialAccounts = [
        fullAccountRecord(originalSource),
        fullAccountRecord(originalDestination),
        fullAccountRecord(alternateSource),
        fullAccountRecord(alternateDestination),
      ];
      const applyConflict = (
        account: ReturnType<typeof fullAccountRecord>,
        kind: "archived" | "missing",
      ) =>
        kind === "missing" ? [] : [{ ...account, status: "archived" as const }];
      const conflictAccounts = [
        ...applyConflict(fullAccountRecord(alternateSource), sourceKind),
        ...applyConflict(
          fullAccountRecord(alternateDestination),
          destinationKind,
        ),
        fullAccountRecord(originalSource),
        fullAccountRecord(originalDestination),
      ];
      let conflicted = false;
      let puts = 0;
      let submitted: unknown;
      mockLedger();
      server.use(
        getGetFinanceTransactionMockHandler(original),
        http.get("*/api/finance/ledgers/:ledgerId/accounts", () =>
          HttpResponse.json(conflicted ? conflictAccounts : initialAccounts),
        ),
        getListFinanceCategoriesMockHandler([]),
        getListFinanceCurrenciesMockHandler([{ code: "USD", minorUnit: 2 }]),
        http.put(
          "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
          async ({ request }) => {
            if (puts++ === 0) {
              conflicted = true;
              return HttpResponse.json(
                {
                  type: "about:blank",
                  title:
                    code === "finance_account_archived"
                      ? "Conflict"
                      : "Not Found",
                  status: code === "finance_account_archived" ? 409 : 404,
                  code,
                  detail:
                    code === "finance_account_archived"
                      ? "A selected Account is archived."
                      : "A selected Account was not found.",
                },
                { status: code === "finance_account_archived" ? 409 : 404 },
              );
            }
            const body = (await request.json()) as Parameters<
              typeof transferResponseFromBody
            >[0];
            submitted = body;
            return HttpResponse.json(
              transferResponseFromBody(body, conflictAccounts),
            );
          },
        ),
      );
      renderRoute(`/finance/transactions/${transactionId}?ledger=${ledgerId}`);
      await user.click(
        await screen.findByRole("button", { name: /^编辑：Internal Transfer/ }),
      );
      const dialog = await screen.findByRole("dialog", {
        name: "编辑 Internal Transfer",
      });
      const save = within(dialog).getByRole("button", { name: "保存更改" });
      await waitFor(() => expect(save).toBeEnabled());
      const sourceChoice = within(dialog).getByRole("combobox", {
        name: "转出 Account",
      });
      const destinationChoice = within(dialog).getByRole("combobox", {
        name: "转入 Account",
      });
      const note = within(dialog).getByRole("textbox", { name: "备注" });
      await user.selectOptions(sourceChoice, alternateSource.id);
      await user.selectOptions(destinationChoice, alternateDestination.id);
      await user.clear(note);
      await user.type(note, "Mixed conflict draft");
      await user.click(save);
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
      await waitFor(() => expect(sourceChoice).toHaveFocus());
      expect(sourceChoice).toHaveValue(alternateSource.id);
      expect(destinationChoice).toHaveValue(alternateDestination.id);
      expect(note).toHaveValue("Mixed conflict draft");
      expect(puts).toBe(1);
      expect(submitted).toBeUndefined();
      await user.click(save);
      expect(puts).toBe(1);
      await user.selectOptions(sourceChoice, originalSource.id);
      await waitFor(() =>
        expect(sourceChoice).not.toHaveAttribute("aria-invalid", "true"),
      );
      expect(destinationChoice).toHaveAttribute("aria-invalid", "true");
      expect(destinationChoice).toHaveAccessibleErrorMessage(
        destinationMessage,
      );
      await user.click(save);
      expect(puts).toBe(1);
      expect(destinationChoice).toHaveFocus();
      await user.selectOptions(destinationChoice, originalDestination.id);
      await waitFor(() =>
        expect(destinationChoice).not.toHaveAttribute("aria-invalid", "true"),
      );
      await user.click(save);
      await waitFor(() =>
        expect(submitted).toEqual({
          amount: money,
          destinationAccountId: originalDestination.id,
          kind: "internalTransfer",
          note: "Mixed conflict draft",
          sourceAccountId: originalSource.id,
          transactionDate: "2026-08-16",
        }),
      );
      expect(puts).toBe(2);
    },
  );

  it("keeps a legal original archived role unmarked beside another invalid transfer role", async () => {
    const user = userEvent.setup();
    const archivedSource = {
      id: "66666666-6666-4666-8666-6666666666e8",
      name: "Old source",
      status: "archived" as const,
    };
    const originalDestination = {
      id: "66666666-6666-4666-8666-6666666666e9",
      name: "Destination wallet",
      status: "active" as const,
    };
    const alternateDestination = {
      id: "66666666-6666-4666-8666-6666666666ea",
      name: "Alternate destination",
      status: "active" as const,
    };
    const original = transferOriginal(archivedSource, originalDestination);
    const initialAccounts = [
      fullAccountRecord(archivedSource),
      fullAccountRecord(originalDestination),
      fullAccountRecord(alternateDestination),
    ];
    const conflictAccounts = initialAccounts.map((item) =>
      item.id === alternateDestination.id
        ? { ...item, status: "archived" as const }
        : item,
    );
    let conflicted = false;
    let puts = 0;
    let submitted: unknown;
    mockLedger();
    server.use(
      getGetFinanceTransactionMockHandler(original),
      http.get("*/api/finance/ledgers/:ledgerId/accounts", () =>
        HttpResponse.json(conflicted ? conflictAccounts : initialAccounts),
      ),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([{ code: "USD", minorUnit: 2 }]),
      http.put(
        "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
        async ({ request }) => {
          if (puts++ === 0) {
            conflicted = true;
            return HttpResponse.json(
              {
                type: "about:blank",
                title: "Conflict",
                status: 409,
                code: "finance_account_archived",
                detail: "A selected Account is archived.",
              },
              { status: 409 },
            );
          }
          const body = (await request.json()) as Parameters<
            typeof transferResponseFromBody
          >[0];
          submitted = body;
          return HttpResponse.json(
            transferResponseFromBody(body, conflictAccounts),
          );
        },
      ),
    );
    renderRoute(`/finance/transactions/${transactionId}?ledger=${ledgerId}`);
    await user.click(
      await screen.findByRole("button", { name: /^编辑：Internal Transfer/ }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "编辑 Internal Transfer",
    });
    const save = within(dialog).getByRole("button", { name: "保存更改" });
    await waitFor(() => expect(save).toBeEnabled());
    const sourceChoice = within(dialog).getByRole("combobox", {
      name: "转出 Account",
    });
    const destinationChoice = within(dialog).getByRole("combobox", {
      name: "转入 Account",
    });
    expect(sourceChoice).toHaveValue(archivedSource.id);
    await user.selectOptions(destinationChoice, alternateDestination.id);
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    await user.clear(note);
    await user.type(note, "Keep archived source draft");
    await user.click(save);
    const destinationMessage =
      "所选转入 Account 已归档，无法保存此替换。请重新选择不同的原有或启用转入 Account 后重试；当前草稿已保留。";
    await waitFor(() =>
      expect(destinationChoice).toHaveAccessibleErrorMessage(
        destinationMessage,
      ),
    );
    await waitFor(() => expect(destinationChoice).toHaveFocus());
    expect(sourceChoice).not.toHaveAttribute("aria-invalid", "true");
    expect(sourceChoice).not.toHaveAttribute("aria-errormessage");
    expect(destinationChoice).toHaveAttribute("aria-invalid", "true");
    expect(sourceChoice).toHaveValue(archivedSource.id);
    expect(destinationChoice).toHaveValue(alternateDestination.id);
    expect(puts).toBe(1);
    await user.selectOptions(destinationChoice, originalDestination.id);
    await waitFor(() =>
      expect(destinationChoice).not.toHaveAttribute("aria-invalid", "true"),
    );
    await user.click(save);
    await waitFor(() =>
      expect(submitted).toEqual({
        amount: money,
        destinationAccountId: originalDestination.id,
        kind: "internalTransfer",
        note: "Keep archived source draft",
        sourceAccountId: archivedSource.id,
        transactionDate: "2026-08-16",
      }),
    );
    expect(puts).toBe(2);
  });

  it("keeps a missing original transfer destination unavailable and blocks PUT before replacement", async () => {
    const user = userEvent.setup();
    const originalSource = {
      id: "66666666-6666-4666-8666-666666666701",
      name: "Source wallet",
      status: "active" as const,
    };
    const missingDestination = {
      id: "66666666-6666-4666-8666-666666666702",
      name: "Destination wallet",
      status: "active" as const,
    };
    const alternateDestination = {
      id: "66666666-6666-4666-8666-666666666703",
      name: "Alternate destination",
      status: "active" as const,
    };
    const original = transferOriginal(originalSource, missingDestination);
    const currentAccounts = [
      fullAccountRecord(originalSource),
      fullAccountRecord(alternateDestination),
    ];
    let puts = 0;
    let submitted: unknown;
    mockLedger();
    server.use(
      getGetFinanceTransactionMockHandler(original),
      getListFinanceAccountsMockHandler(currentAccounts),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([{ code: "USD", minorUnit: 2 }]),
      http.put(
        "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
        async ({ request }) => {
          puts += 1;
          const body = (await request.json()) as Parameters<
            typeof transferResponseFromBody
          >[0];
          submitted = body;
          return HttpResponse.json(
            transferResponseFromBody(body, currentAccounts),
          );
        },
      ),
    );
    renderRoute(`/finance/transactions/${transactionId}?ledger=${ledgerId}`);
    await user.click(
      await screen.findByRole("button", { name: /^编辑：Internal Transfer/ }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "编辑 Internal Transfer",
    });
    const save = within(dialog).getByRole("button", { name: "保存更改" });
    await waitFor(() => expect(save).toBeEnabled());
    const sourceChoice = within(dialog).getByRole("combobox", {
      name: "转出 Account",
    });
    const destinationChoice = within(dialog).getByRole("combobox", {
      name: "转入 Account",
    });
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    expect(sourceChoice).toHaveValue(originalSource.id);
    expect(destinationChoice).toHaveValue(missingDestination.id);
    expect(
      within(destinationChoice).getByRole("option", {
        name: `Destination wallet（Account ID ${missingDestination.id}）（不可用）`,
      }),
    ).toBeDisabled();
    await user.clear(note);
    await user.type(note, "Keep missing destination draft");
    await user.click(save);
    await waitFor(() =>
      expect(destinationChoice).toHaveAccessibleErrorMessage(
        "请选择不同的原有或启用转入 Account。",
      ),
    );
    expect(destinationChoice).toHaveAttribute("aria-invalid", "true");
    await waitFor(() => expect(destinationChoice).toHaveFocus());
    expect(
      within(destinationChoice).getByRole("option", {
        name: `Destination wallet（Account ID ${missingDestination.id}）（不可用）`,
      }),
    ).toBeDisabled();
    expect(destinationChoice).toHaveValue(missingDestination.id);
    expect(note).toHaveValue("Keep missing destination draft");
    expect(puts).toBe(0);
    expect(submitted).toBeUndefined();
    await user.selectOptions(destinationChoice, alternateDestination.id);
    await waitFor(() =>
      expect(destinationChoice).not.toHaveAttribute("aria-invalid", "true"),
    );
    await user.click(save);
    await waitFor(() =>
      expect(submitted).toEqual({
        amount: money,
        destinationAccountId: alternateDestination.id,
        kind: "internalTransfer",
        note: "Keep missing destination draft",
        sourceAccountId: originalSource.id,
        transactionDate: "2026-08-16",
      }),
    );
    expect(puts).toBe(1);
  });

  it("keeps a missing original transfer source unavailable without changing the legal destination", async () => {
    const user = userEvent.setup();
    const missingSource = {
      id: "66666666-6666-4666-8666-666666666711",
      name: "Missing source",
      status: "active" as const,
    };
    const originalDestination = {
      id: "66666666-6666-4666-8666-666666666712",
      name: "Destination wallet",
      status: "active" as const,
    };
    const alternateSource = {
      id: "66666666-6666-4666-8666-666666666713",
      name: "Alternate source",
      status: "active" as const,
    };
    const original = transferOriginal(missingSource, originalDestination);
    const currentAccounts = [
      fullAccountRecord(originalDestination),
      fullAccountRecord(alternateSource),
    ];
    let puts = 0;
    let submitted: unknown;
    mockLedger();
    server.use(
      getGetFinanceTransactionMockHandler(original),
      getListFinanceAccountsMockHandler(currentAccounts),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([{ code: "USD", minorUnit: 2 }]),
      http.put(
        "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
        async ({ request }) => {
          puts += 1;
          const body = (await request.json()) as Parameters<
            typeof transferResponseFromBody
          >[0];
          submitted = body;
          return HttpResponse.json(
            transferResponseFromBody(body, currentAccounts),
          );
        },
      ),
    );
    renderRoute(`/finance/transactions/${transactionId}?ledger=${ledgerId}`);
    await user.click(
      await screen.findByRole("button", { name: /^编辑：Internal Transfer/ }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "编辑 Internal Transfer",
    });
    const save = within(dialog).getByRole("button", { name: "保存更改" });
    await waitFor(() => expect(save).toBeEnabled());
    const sourceChoice = within(dialog).getByRole("combobox", {
      name: "转出 Account",
    });
    const destinationChoice = within(dialog).getByRole("combobox", {
      name: "转入 Account",
    });
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    expect(sourceChoice).toHaveValue(missingSource.id);
    expect(destinationChoice).toHaveValue(originalDestination.id);
    expect(
      within(sourceChoice).getByRole("option", {
        name: `Missing source（Account ID ${missingSource.id}）（不可用）`,
      }),
    ).toBeDisabled();
    expect(
      within(destinationChoice).getByRole("option", {
        name: "Destination wallet · USD",
      }),
    ).toBeEnabled();
    await user.clear(note);
    await user.type(note, "Keep missing source draft");
    await user.click(save);
    await waitFor(() =>
      expect(sourceChoice).toHaveAccessibleErrorMessage(
        "请选择原有转出 Account 或已启用的 Account。",
      ),
    );
    expect(sourceChoice).toHaveAttribute("aria-invalid", "true");
    expect(destinationChoice).not.toHaveAttribute("aria-invalid", "true");
    await waitFor(() => expect(sourceChoice).toHaveFocus());
    expect(sourceChoice).toHaveValue(missingSource.id);
    expect(destinationChoice).toHaveValue(originalDestination.id);
    expect(note).toHaveValue("Keep missing source draft");
    expect(puts).toBe(0);
    await user.selectOptions(sourceChoice, alternateSource.id);
    await waitFor(() =>
      expect(sourceChoice).not.toHaveAttribute("aria-invalid", "true"),
    );
    await user.click(save);
    await waitFor(() =>
      expect(submitted).toEqual({
        amount: money,
        destinationAccountId: originalDestination.id,
        kind: "internalTransfer",
        note: "Keep missing source draft",
        sourceAccountId: alternateSource.id,
        transactionDate: "2026-08-16",
      }),
    );
    expect(puts).toBe(1);
  });

  it("does not allow selecting back a missing original Account after a conflict refresh", async () => {
    const user = userEvent.setup();
    const originalSource = {
      id: "66666666-6666-4666-8666-666666666721",
      name: "Source wallet",
      status: "active" as const,
    };
    const originalDestination = {
      id: "66666666-6666-4666-8666-666666666722",
      name: "Destination wallet",
      status: "active" as const,
    };
    const alternateDestination = {
      id: "66666666-6666-4666-8666-666666666723",
      name: "Alternate destination",
      status: "active" as const,
    };
    const original = transferOriginal(originalSource, originalDestination);
    const initialAccounts = [
      fullAccountRecord(originalSource),
      fullAccountRecord(originalDestination),
      fullAccountRecord(alternateDestination),
    ];
    const conflictAccounts = initialAccounts.filter(
      (item) => item.id !== originalDestination.id,
    );
    let conflicted = false;
    let puts = 0;
    let submitted: unknown;
    mockLedger();
    server.use(
      getGetFinanceTransactionMockHandler(original),
      http.get("*/api/finance/ledgers/:ledgerId/accounts", () =>
        HttpResponse.json(conflicted ? conflictAccounts : initialAccounts),
      ),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([{ code: "USD", minorUnit: 2 }]),
      http.put(
        "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
        async ({ request }) => {
          puts += 1;
          if (puts === 1) {
            conflicted = true;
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
          const body = (await request.json()) as Parameters<
            typeof transferResponseFromBody
          >[0];
          submitted = body;
          return HttpResponse.json(
            transferResponseFromBody(body, conflictAccounts),
          );
        },
      ),
    );
    renderRoute(`/finance/transactions/${transactionId}?ledger=${ledgerId}`);
    await user.click(
      await screen.findByRole("button", { name: /^编辑：Internal Transfer/ }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "编辑 Internal Transfer",
    });
    const save = within(dialog).getByRole("button", { name: "保存更改" });
    await waitFor(() => expect(save).toBeEnabled());
    const destinationChoice = within(dialog).getByRole("combobox", {
      name: "转入 Account",
    });
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    expect(destinationChoice).toHaveValue(originalDestination.id);
    expect(
      within(destinationChoice).getByRole("option", {
        name: "Destination wallet · USD",
      }),
    ).toBeEnabled();
    await user.clear(note);
    await user.type(note, "Keep conflict missing draft");
    await user.click(save);
    const missingMessage =
      "所选转入 Account 已不可用，无法保存此替换。请重新选择不同的原有或启用转入 Account 后重试；当前草稿已保留。";
    await waitFor(() =>
      expect(destinationChoice).toHaveAccessibleErrorMessage(missingMessage),
    );
    await waitFor(() => expect(destinationChoice).toHaveFocus());
    expect(puts).toBe(1);
    const missingOption = within(destinationChoice).getByRole("option", {
      name: `Destination wallet（Account ID ${originalDestination.id}）（不可用）`,
    });
    expect(missingOption).toBeDisabled();
    await user.selectOptions(destinationChoice, alternateDestination.id);
    await waitFor(() =>
      expect(destinationChoice).not.toHaveAttribute("aria-invalid", "true"),
    );
    expect(missingOption).toBeDisabled();
    expect(destinationChoice).toHaveValue(alternateDestination.id);
    fireEvent.change(destinationChoice, {
      target: { value: originalDestination.id },
    });
    expect(destinationChoice).toHaveValue(originalDestination.id);
    expect(missingOption).toBeDisabled();
    await user.click(save);
    await waitFor(() =>
      expect(destinationChoice).toHaveAccessibleErrorMessage(
        "请选择不同的原有或启用转入 Account。",
      ),
    );
    expect(destinationChoice).toHaveAttribute("aria-invalid", "true");
    await waitFor(() => expect(destinationChoice).toHaveFocus());
    expect(puts).toBe(1);
    expect(note).toHaveValue("Keep conflict missing draft");
    await user.selectOptions(destinationChoice, alternateDestination.id);
    await waitFor(() =>
      expect(destinationChoice).not.toHaveAttribute("aria-invalid", "true"),
    );
    await user.click(save);
    await waitFor(() =>
      expect(submitted).toEqual({
        amount: money,
        destinationAccountId: alternateDestination.id,
        kind: "internalTransfer",
        note: "Keep conflict missing draft",
        sourceAccountId: originalSource.id,
        transactionDate: "2026-08-16",
      }),
    );
    expect(puts).toBe(2);
  });

  it("does not mark an original transfer Account missing when initial Account loading fails until retry succeeds", async () => {
    const user = userEvent.setup();
    const originalSource = {
      id: "66666666-6666-4666-8666-666666666731",
      name: "Source wallet",
      status: "active" as const,
    };
    const originalDestination = {
      id: "66666666-6666-4666-8666-666666666732",
      name: "Destination wallet",
      status: "active" as const,
    };
    const alternateDestination = {
      id: "66666666-6666-4666-8666-666666666733",
      name: "Alternate destination",
      status: "active" as const,
    };
    const original = transferOriginal(originalSource, originalDestination);
    const refreshedAccounts = [
      fullAccountRecord(originalSource),
      fullAccountRecord(alternateDestination),
    ];
    let accountsAvailable = false;
    let puts = 0;
    let submitted: unknown;
    mockLedger();
    server.use(
      getGetFinanceTransactionMockHandler(original),
      http.get("*/api/finance/ledgers/:ledgerId/accounts", () =>
        accountsAvailable
          ? HttpResponse.json(refreshedAccounts)
          : HttpResponse.json({ detail: "Unavailable" }, { status: 503 }),
      ),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([{ code: "USD", minorUnit: 2 }]),
      http.put(
        "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
        async ({ request }) => {
          puts += 1;
          const body = (await request.json()) as Parameters<
            typeof transferResponseFromBody
          >[0];
          submitted = body;
          return HttpResponse.json(
            transferResponseFromBody(body, refreshedAccounts),
          );
        },
      ),
    );
    renderRoute(`/finance/transactions/${transactionId}?ledger=${ledgerId}`);
    await user.click(
      await screen.findByRole("button", { name: /^编辑：Internal Transfer/ }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "编辑 Internal Transfer",
    });
    const retry = await within(dialog).findByRole("button", {
      name: "重试加载Account",
    });
    const destinationChoice = within(dialog).getByRole("combobox", {
      name: "转入 Account",
    });
    const save = within(dialog).getByRole("button", { name: "保存更改" });
    expect(destinationChoice).toBeDisabled();
    expect(save).toBeDisabled();
    expect(destinationChoice).toHaveValue(originalDestination.id);
    expect(
      within(destinationChoice).getByRole("option", {
        name: "Destination wallet · USD",
      }),
    ).not.toHaveAttribute("disabled");
    expect(
      within(destinationChoice).queryByRole("option", { name: /不可用/ }),
    ).not.toBeInTheDocument();
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    await user.clear(note);
    await user.type(note, "Keep recovery draft");
    accountsAvailable = true;
    await user.click(retry);
    await waitFor(() => expect(destinationChoice).toBeEnabled());
    const missingOption = await within(destinationChoice).findByRole("option", {
      name: `Destination wallet（Account ID ${originalDestination.id}）（不可用）`,
    });
    expect(missingOption).toBeDisabled();
    expect(destinationChoice).toHaveValue(originalDestination.id);
    expect(note).toHaveValue("Keep recovery draft");
    expect(save).toBeEnabled();
    await user.click(save);
    await waitFor(() =>
      expect(destinationChoice).toHaveAccessibleErrorMessage(
        "请选择不同的原有或启用转入 Account。",
      ),
    );
    expect(puts).toBe(0);
    await user.selectOptions(destinationChoice, alternateDestination.id);
    await waitFor(() =>
      expect(destinationChoice).not.toHaveAttribute("aria-invalid", "true"),
    );
    await user.click(save);
    await waitFor(() =>
      expect(submitted).toEqual({
        amount: money,
        destinationAccountId: alternateDestination.id,
        kind: "internalTransfer",
        note: "Keep recovery draft",
        sourceAccountId: originalSource.id,
        transactionDate: "2026-08-16",
      }),
    );
    expect(puts).toBe(1);
  });

  it("blocks cached transfer Account data from authorizing PUT after a refresh failure and re-evaluates after recovery", async () => {
    const user = userEvent.setup();
    const originalSource = {
      id: "66666666-6666-4666-8666-666666666741",
      name: "Source wallet",
      status: "active" as const,
    };
    const originalDestination = {
      id: "66666666-6666-4666-8666-666666666742",
      name: "Destination wallet",
      status: "active" as const,
    };
    const alternateDestination = {
      id: "66666666-6666-4666-8666-666666666743",
      name: "Alternate destination",
      status: "active" as const,
    };
    const original = transferOriginal(originalSource, originalDestination);
    const initialAccounts = [
      fullAccountRecord(originalSource),
      fullAccountRecord(originalDestination),
      fullAccountRecord(alternateDestination),
    ];
    const refreshedAccounts = [
      fullAccountRecord(originalSource),
      fullAccountRecord(alternateDestination),
    ];
    let accountsMode: "initial" | "fail" | "missing" = "initial";
    let puts = 0;
    let submitted: unknown;
    mockLedger();
    server.use(
      getGetFinanceTransactionMockHandler(original),
      http.get("*/api/finance/ledgers/:ledgerId/accounts", () => {
        if (accountsMode === "fail")
          return HttpResponse.json({ detail: "Unavailable" }, { status: 503 });
        return HttpResponse.json(
          accountsMode === "missing" ? refreshedAccounts : initialAccounts,
        );
      }),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([{ code: "USD", minorUnit: 2 }]),
      http.put(
        "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
        async ({ request }) => {
          puts += 1;
          const body = (await request.json()) as Parameters<
            typeof transferResponseFromBody
          >[0];
          submitted = body;
          return HttpResponse.json(
            transferResponseFromBody(body, refreshedAccounts),
          );
        },
      ),
    );
    const { queryClient } = renderRoute(
      `/finance/transactions/${transactionId}?ledger=${ledgerId}`,
    );
    await user.click(
      await screen.findByRole("button", { name: /^编辑：Internal Transfer/ }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "编辑 Internal Transfer",
    });
    const save = within(dialog).getByRole("button", { name: "保存更改" });
    await waitFor(() => expect(save).toBeEnabled());
    const destinationChoice = within(dialog).getByRole("combobox", {
      name: "转入 Account",
    });
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    const form = within(dialog).getByRole("form", {
      name: "编辑 Internal Transfer",
    });
    await user.clear(note);
    await user.type(note, "Keep cached protection draft");
    accountsMode = "fail";
    await act(async () => {
      await queryClient.refetchQueries({
        queryKey: getListFinanceAccountsQueryKey(ledgerId),
        exact: true,
      });
    });
    const retry = await within(dialog).findByRole("button", {
      name: "重试加载Account",
    });
    expect(destinationChoice).toBeDisabled();
    expect(save).toBeDisabled();
    fireEvent.submit(form);
    await waitFor(() =>
      expect(
        within(dialog).getByText("无法刷新引用数据。请先重试再保存。"),
      ).toBeVisible(),
    );
    expect(puts).toBe(0);
    expect(note).toHaveValue("Keep cached protection draft");
    accountsMode = "missing";
    await user.click(retry);
    await waitFor(() =>
      expect(
        within(destinationChoice).getByRole("option", {
          name: `Destination wallet（Account ID ${originalDestination.id}）（不可用）`,
        }),
      ).toBeDisabled(),
    );
    expect(destinationChoice).toBeEnabled();
    expect(note).toHaveValue("Keep cached protection draft");
    expect(save).toBeEnabled();
    await user.click(save);
    await waitFor(() =>
      expect(destinationChoice).toHaveAccessibleErrorMessage(
        "请选择不同的原有或启用转入 Account。",
      ),
    );
    expect(puts).toBe(0);
    await user.selectOptions(destinationChoice, alternateDestination.id);
    await waitFor(() =>
      expect(destinationChoice).not.toHaveAttribute("aria-invalid", "true"),
    );
    await user.click(save);
    await waitFor(() =>
      expect(submitted).toEqual({
        amount: money,
        destinationAccountId: alternateDestination.id,
        kind: "internalTransfer",
        note: "Keep cached protection draft",
        sourceAccountId: originalSource.id,
        transactionDate: "2026-08-16",
      }),
    );
    expect(puts).toBe(1);
  });

  it("keeps a missing original ordinary Account unavailable and blocks PUT before replacement", async () => {
    const user = userEvent.setup();
    const original = transactions[1]!;
    if (original.kind !== "expense")
      throw new Error("Expected Expense fixture");
    let puts = 0;
    let submitted: unknown;
    mockLedger();
    server.use(
      getGetFinanceTransactionMockHandler(original),
      getListFinanceAccountsMockHandler([fullAccount(otherAccount)]),
      getListFinanceCategoriesMockHandler([
        {
          id: "44444444-4444-4444-8444-444444444444",
          name: "Food",
          status: "archived",
        },
      ]),
      getListFinanceCurrenciesMockHandler([{ code: "USD", minorUnit: 2 }]),
      http.put(
        "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
        async ({ request }) => {
          puts += 1;
          const body = (await request.json()) as {
            accountId: string;
            note: string | null;
          };
          submitted = body;
          return HttpResponse.json({
            ...original,
            account: {
              id: otherAccount.id,
              name: otherAccount.name,
              status: "active",
            },
            note: body.note,
          });
        },
      ),
    );
    renderRoute(`/finance/transactions/${transactionId}?ledger=${ledgerId}`);
    await user.click(
      await screen.findByRole("button", { name: /^编辑：支出/ }),
    );
    const dialog = await screen.findByRole("dialog", { name: "编辑支出" });
    const save = within(dialog).getByRole("button", { name: "保存更改" });
    await waitFor(() => expect(save).toBeEnabled());
    const accountChoice = within(dialog).getByRole("combobox", {
      name: "Account",
    });
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    expect(accountChoice).toHaveValue(account.id);
    expect(
      within(accountChoice).getByRole("option", {
        name: `Cash（已归档）（Account ID ${account.id}）（不可用）`,
      }),
    ).toBeDisabled();
    await user.clear(note);
    await user.type(note, "Keep missing ordinary draft");
    await user.click(save);
    await waitFor(() =>
      expect(accountChoice).toHaveAccessibleErrorMessage(
        "请选择原有 Account 或已启用的 Account。",
      ),
    );
    expect(accountChoice).toHaveAttribute("aria-invalid", "true");
    await waitFor(() => expect(accountChoice).toHaveFocus());
    expect(puts).toBe(0);
    expect(note).toHaveValue("Keep missing ordinary draft");
    await user.selectOptions(accountChoice, otherAccount.id);
    await waitFor(() =>
      expect(accountChoice).not.toHaveAttribute("aria-invalid", "true"),
    );
    await user.click(save);
    await waitFor(() =>
      expect(submitted).toMatchObject({
        accountId: otherAccount.id,
        economicAmount: money,
        kind: "expense",
        note: "Keep missing ordinary draft",
        transactionDate: "2026-08-16",
      }),
    );
    expect(puts).toBe(1);
  });

  it("keeps a confirmed-missing original transfer destination unavailable through pending and failed refreshes until a fresh success restores it", async () => {
    const user = userEvent.setup();
    const originalSource = {
      id: "66666666-6666-4666-8666-666666666751",
      name: "Source wallet",
      status: "active" as const,
    };
    const missingDestination = {
      id: "66666666-6666-4666-8666-666666666752",
      name: "Destination wallet",
      status: "active" as const,
    };
    const alternateDestination = {
      id: "66666666-6666-4666-8666-666666666753",
      name: "Alternate destination",
      status: "active" as const,
    };
    const original = transferOriginal(originalSource, missingDestination);
    const presentAccounts = [
      fullAccountRecord(originalSource),
      fullAccountRecord(missingDestination),
      fullAccountRecord(alternateDestination),
    ];
    const missingAccounts = [
      fullAccountRecord(originalSource),
      fullAccountRecord(alternateDestination),
    ];
    type AccountsMode = "missing" | "present" | "fail";
    let accountsMode: AccountsMode = "missing";
    let accountGate: Promise<void> | null = null;
    let blockedRefreshStarted = false;
    let releaseAccountGate: (() => void) | undefined;
    let puts = 0;
    let submitted: unknown;
    mockLedger();
    server.use(
      getGetFinanceTransactionMockHandler(original),
      http.get("*/api/finance/ledgers/:ledgerId/accounts", async () => {
        if (accountGate) {
          blockedRefreshStarted = true;
          await accountGate;
        }
        if (accountsMode === "fail")
          return HttpResponse.json({ detail: "Unavailable" }, { status: 503 });
        return HttpResponse.json(
          accountsMode === "present" ? presentAccounts : missingAccounts,
        );
      }),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([{ code: "USD", minorUnit: 2 }]),
      http.put(
        "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
        async ({ request }) => {
          puts += 1;
          const body = (await request.json()) as Parameters<
            typeof transferResponseFromBody
          >[0];
          submitted = body;
          return HttpResponse.json(
            transferResponseFromBody(body, presentAccounts),
          );
        },
      ),
    );
    const { queryClient } = renderRoute(
      `/finance/transactions/${transactionId}?ledger=${ledgerId}`,
    );
    await user.click(
      await screen.findByRole("button", { name: /^编辑：Internal Transfer/ }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "编辑 Internal Transfer",
    });
    const save = within(dialog).getByRole("button", { name: "保存更改" });
    await waitFor(() => expect(save).toBeEnabled());
    const destinationChoice = within(dialog).getByRole("combobox", {
      name: "转入 Account",
    });
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    const missingOption = () =>
      within(destinationChoice).getByRole("option", {
        name: `Destination wallet（Account ID ${missingDestination.id}）（不可用）`,
      });
    expect(destinationChoice).toHaveValue(missingDestination.id);
    expect(missingOption()).toBeDisabled();

    await user.selectOptions(destinationChoice, alternateDestination.id);
    await user.clear(note);
    await user.type(note, "Keep missing account through refresh");
    expect(destinationChoice).toHaveValue(alternateDestination.id);

    accountsMode = "fail";
    accountGate = new Promise<void>((resolve) => {
      releaseAccountGate = resolve;
    });
    blockedRefreshStarted = false;
    const pendingRefresh = queryClient.refetchQueries({
      queryKey: getListFinanceAccountsQueryKey(ledgerId),
      exact: true,
    });
    await waitFor(() => expect(blockedRefreshStarted).toBe(true));
    note.focus();
    expect(missingOption()).toBeDisabled();
    expect(destinationChoice).toBeEnabled();
    expect(destinationChoice).toHaveValue(alternateDestination.id);
    expect(note).toHaveValue("Keep missing account through refresh");
    expect(note).toHaveFocus();
    releaseAccountGate?.();
    await act(async () => {
      await pendingRefresh;
    });
    await waitFor(() => expect(destinationChoice).toBeDisabled());
    await waitFor(() => expect(save).toBeDisabled());
    expect(missingOption()).toBeDisabled();
    expect(note).toHaveValue("Keep missing account through refresh");
    expect(note).toHaveFocus();
    expect(puts).toBe(0);

    accountGate = null;
    accountsMode = "missing";
    await user.click(
      await within(dialog).findByRole("button", {
        name: /重试加载\s*Account/,
      }),
    );
    await waitFor(() => expect(save).toBeEnabled());
    expect(missingOption()).toBeDisabled();
    expect(destinationChoice).toHaveValue(alternateDestination.id);
    expect(note).toHaveValue("Keep missing account through refresh");

    fireEvent.change(destinationChoice, {
      target: { value: missingDestination.id },
    });
    expect(destinationChoice).toHaveValue(missingDestination.id);
    expect(missingOption()).toBeDisabled();
    await user.click(save);
    await waitFor(() =>
      expect(destinationChoice).toHaveAccessibleErrorMessage(
        "请选择不同的原有或启用转入 Account。",
      ),
    );
    await waitFor(() => expect(destinationChoice).toHaveFocus());
    expect(puts).toBe(0);
    expect(note).toHaveValue("Keep missing account through refresh");

    accountsMode = "present";
    await act(async () => {
      await queryClient.refetchQueries({
        queryKey: getListFinanceAccountsQueryKey(ledgerId),
        exact: true,
      });
    });
    await waitFor(() =>
      expect(
        within(destinationChoice).getByRole("option", {
          name: "Destination wallet · USD",
        }),
      ).toBeEnabled(),
    );
    const restoredOption = within(destinationChoice).getByRole("option", {
      name: "Destination wallet · USD",
    });
    expect(restoredOption).toBeEnabled();
    await user.selectOptions(destinationChoice, alternateDestination.id);
    await user.selectOptions(destinationChoice, missingDestination.id);
    await waitFor(() =>
      expect(destinationChoice).not.toHaveAttribute("aria-invalid", "true"),
    );
    await user.click(save);
    await waitFor(() =>
      expect(submitted).toEqual({
        amount: money,
        destinationAccountId: missingDestination.id,
        kind: "internalTransfer",
        note: "Keep missing account through refresh",
        sourceAccountId: originalSource.id,
        transactionDate: "2026-08-16",
      }),
    );
    expect(puts).toBe(1);
  });

  it("keeps an undetermined archived transfer conflict overall and requires explicit correction", async () => {
    const user = userEvent.setup();
    const originalSource = {
      id: "66666666-6666-4666-8666-6666666666a1",
      name: "Source wallet",
      status: "active" as const,
    };
    const originalDestination = {
      id: "66666666-6666-4666-8666-6666666666a2",
      name: "Destination wallet",
      status: "active" as const,
    };
    const alternateSource = {
      id: "66666666-6666-4666-8666-6666666666a3",
      name: "Alternate source",
      status: "active" as const,
    };
    const alternateDestination = {
      id: "66666666-6666-4666-8666-6666666666a4",
      name: "Alternate destination",
      status: "active" as const,
    };
    const original = transferOriginal(originalSource, originalDestination);
    const initialAccounts = [
      fullAccountRecord(originalSource),
      fullAccountRecord(originalDestination),
      fullAccountRecord(alternateSource),
      fullAccountRecord(alternateDestination),
    ];
    let puts = 0;
    let submitted: unknown;
    mockLedger();
    server.use(
      getGetFinanceTransactionMockHandler(original),
      getListFinanceAccountsMockHandler(initialAccounts),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([{ code: "USD", minorUnit: 2 }]),
      http.put(
        "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
        async ({ request }) => {
          if (puts++ === 0)
            return HttpResponse.json(
              {
                type: "about:blank",
                title: "Conflict",
                status: 409,
                code: "finance_account_archived",
                detail: "A selected Account is archived.",
              },
              { status: 409 },
            );
          const body = (await request.json()) as Parameters<
            typeof transferResponseFromBody
          >[0];
          submitted = body;
          return HttpResponse.json(
            transferResponseFromBody(body, initialAccounts),
          );
        },
      ),
    );
    renderRoute(`/finance/transactions/${transactionId}?ledger=${ledgerId}`);
    await user.click(
      await screen.findByRole("button", { name: /^编辑：Internal Transfer/ }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "编辑 Internal Transfer",
    });
    const save = within(dialog).getByRole("button", { name: "保存更改" });
    await waitFor(() => expect(save).toBeEnabled());
    const sourceChoice = within(dialog).getByRole("combobox", {
      name: "转出 Account",
    });
    const destinationChoice = within(dialog).getByRole("combobox", {
      name: "转入 Account",
    });
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    await user.selectOptions(sourceChoice, alternateSource.id);
    await user.selectOptions(destinationChoice, alternateDestination.id);
    await user.clear(note);
    await user.type(note, "Undetermined transfer draft");
    await user.click(save);
    const overallMessage =
      "转出或转入 Account 已归档，无法保存此替换。请重新选择各 Account 后重试；当前草稿已保留。";
    await waitFor(() =>
      expect(within(dialog).getByRole("alert")).toHaveTextContent(
        overallMessage,
      ),
    );
    expect(within(dialog).getByRole("alert")).toBeVisible();
    expect(sourceChoice).not.toHaveAttribute("aria-invalid", "true");
    expect(destinationChoice).not.toHaveAttribute("aria-invalid", "true");
    expect(sourceChoice).toHaveValue(alternateSource.id);
    expect(destinationChoice).toHaveValue(alternateDestination.id);
    expect(note).toHaveValue("Undetermined transfer draft");
    await waitFor(() => expect(save).toHaveFocus());
    expect(puts).toBe(1);
    await user.click(save);
    expect(puts).toBe(1);
    expect(within(dialog).getByRole("alert")).toHaveTextContent(overallMessage);
    expect(sourceChoice).not.toHaveFocus();
    expect(destinationChoice).not.toHaveFocus();
    expect(save).toHaveFocus();
    await user.selectOptions(sourceChoice, originalSource.id);
    await waitFor(() => expect(within(dialog).queryByRole("alert")).toBeNull());
    await user.click(save);
    await waitFor(() =>
      expect(submitted).toEqual({
        amount: money,
        destinationAccountId: alternateDestination.id,
        kind: "internalTransfer",
        note: "Undetermined transfer draft",
        sourceAccountId: originalSource.id,
        transactionDate: "2026-08-16",
      }),
    );
    expect(puts).toBe(2);
  });

  it("blocks on a failed conflict refresh and recovers classification through one Account retry", async () => {
    const user = userEvent.setup();
    const originalSource = {
      id: "66666666-6666-4666-8666-6666666666b1",
      name: "Source wallet",
      status: "active" as const,
    };
    const originalDestination = {
      id: "66666666-6666-4666-8666-6666666666b2",
      name: "Destination wallet",
      status: "active" as const,
    };
    const alternateSource = {
      id: "66666666-6666-4666-8666-6666666666b3",
      name: "Alternate source",
      status: "active" as const,
    };
    const alternateDestination = {
      id: "66666666-6666-4666-8666-6666666666b4",
      name: "Alternate destination",
      status: "active" as const,
    };
    const original = transferOriginal(originalSource, originalDestination);
    const initialAccounts = [
      fullAccountRecord(originalSource),
      fullAccountRecord(originalDestination),
      fullAccountRecord(alternateSource),
      fullAccountRecord(alternateDestination),
    ];
    const conflictAccounts = initialAccounts.map((item) =>
      item.id === alternateSource.id
        ? { ...item, status: "archived" as const }
        : item,
    );
    let conflicted = false;
    let failRefresh = false;
    let puts = 0;
    let submitted: unknown;
    mockLedger();
    server.use(
      getGetFinanceTransactionMockHandler(original),
      http.get("*/api/finance/ledgers/:ledgerId/accounts", () => {
        if (failRefresh)
          return HttpResponse.json({ detail: "Unavailable" }, { status: 503 });
        return HttpResponse.json(
          conflicted ? conflictAccounts : initialAccounts,
        );
      }),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([{ code: "USD", minorUnit: 2 }]),
      http.put(
        "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
        async ({ request }) => {
          if (puts++ === 0) {
            conflicted = true;
            failRefresh = true;
            return HttpResponse.json(
              {
                type: "about:blank",
                title: "Conflict",
                status: 409,
                code: "finance_account_archived",
                detail: "A selected Account is archived.",
              },
              { status: 409 },
            );
          }
          const body = (await request.json()) as Parameters<
            typeof transferResponseFromBody
          >[0];
          submitted = body;
          return HttpResponse.json(
            transferResponseFromBody(body, conflictAccounts),
          );
        },
      ),
    );
    renderRoute(`/finance/transactions/${transactionId}?ledger=${ledgerId}`);
    await user.click(
      await screen.findByRole("button", { name: /^编辑：Internal Transfer/ }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "编辑 Internal Transfer",
    });
    const save = within(dialog).getByRole("button", { name: "保存更改" });
    await waitFor(() => expect(save).toBeEnabled());
    const sourceChoice = within(dialog).getByRole("combobox", {
      name: "转出 Account",
    });
    const destinationChoice = within(dialog).getByRole("combobox", {
      name: "转入 Account",
    });
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    await user.selectOptions(sourceChoice, alternateSource.id);
    await user.clear(note);
    await user.type(note, "Keep refresh failure draft");
    await user.click(save);
    const retry = await within(dialog).findByRole("button", {
      name: "重试加载Account",
    });
    expect(within(dialog).getAllByRole("button", { name: /重试/ })).toEqual([
      retry,
    ]);
    await waitFor(() =>
      expect(
        within(dialog).getByText("无法刷新引用数据。请先重试再保存。"),
      ).toBeVisible(),
    );
    expect(save).toBeDisabled();
    expect(sourceChoice).not.toHaveAttribute("aria-invalid", "true");
    expect(destinationChoice).not.toHaveAttribute("aria-invalid", "true");
    expect(sourceChoice).toHaveValue(alternateSource.id);
    expect(destinationChoice).toHaveValue(originalDestination.id);
    expect(note).toHaveValue("Keep refresh failure draft");
    expect(puts).toBe(1);
    failRefresh = false;
    await user.click(retry);
    const sourceMessage =
      "所选转出 Account 已归档，无法保存此替换。请重新选择原有转出 Account 或已启用的 Account 后重试；当前草稿已保留。";
    await waitFor(() =>
      expect(sourceChoice).toHaveAccessibleErrorMessage(sourceMessage),
    );
    await waitFor(() => expect(sourceChoice).toHaveFocus());
    expect(sourceChoice).toHaveAttribute("aria-invalid", "true");
    expect(destinationChoice).not.toHaveAttribute("aria-invalid", "true");
    expect(note).toHaveValue("Keep refresh failure draft");
    expect(save).toBeEnabled();
    await user.selectOptions(sourceChoice, originalSource.id);
    await user.click(save);
    await waitFor(() =>
      expect(submitted).toEqual({
        amount: money,
        destinationAccountId: originalDestination.id,
        kind: "internalTransfer",
        note: "Keep refresh failure draft",
        sourceAccountId: originalSource.id,
        transactionDate: "2026-08-16",
      }),
    );
    expect(puts).toBe(2);
  });

  it("ignores a stale conflict refresh after the transfer draft changes", async () => {
    const user = userEvent.setup();
    const originalSource = {
      id: "66666666-6666-4666-8666-6666666666c1",
      name: "Source wallet",
      status: "active" as const,
    };
    const originalDestination = {
      id: "66666666-6666-4666-8666-6666666666c2",
      name: "Destination wallet",
      status: "active" as const,
    };
    const alternateSource = {
      id: "66666666-6666-4666-8666-6666666666c3",
      name: "Alternate source",
      status: "active" as const,
    };
    const original = transferOriginal(originalSource, originalDestination);
    const initialAccounts = [
      fullAccountRecord(originalSource),
      fullAccountRecord(originalDestination),
      fullAccountRecord(alternateSource),
    ];
    const conflictAccounts = initialAccounts.map((item) =>
      item.id === alternateSource.id
        ? { ...item, status: "archived" as const }
        : item,
    );
    let conflicted = false;
    let holdAccounts = false;
    let releaseAccounts!: () => void;
    let puts = 0;
    let submitted: unknown;
    const accountGate = new Promise<void>((resolve) => {
      releaseAccounts = resolve;
    });
    mockLedger();
    server.use(
      getGetFinanceTransactionMockHandler(original),
      http.get("*/api/finance/ledgers/:ledgerId/accounts", async () => {
        if (holdAccounts) await accountGate;
        return HttpResponse.json(
          conflicted ? conflictAccounts : initialAccounts,
        );
      }),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([{ code: "USD", minorUnit: 2 }]),
      http.put(
        "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
        async ({ request }) => {
          if (puts++ === 0) {
            conflicted = true;
            holdAccounts = true;
            return HttpResponse.json(
              {
                type: "about:blank",
                title: "Conflict",
                status: 409,
                code: "finance_account_archived",
                detail: "A selected Account is archived.",
              },
              { status: 409 },
            );
          }
          const body = (await request.json()) as Parameters<
            typeof transferResponseFromBody
          >[0];
          submitted = body;
          return HttpResponse.json(
            transferResponseFromBody(body, conflictAccounts),
          );
        },
      ),
    );
    renderRoute(`/finance/transactions/${transactionId}?ledger=${ledgerId}`);
    await user.click(
      await screen.findByRole("button", { name: /^编辑：Internal Transfer/ }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "编辑 Internal Transfer",
    });
    const save = within(dialog).getByRole("button", { name: "保存更改" });
    await waitFor(() => expect(save).toBeEnabled());
    const sourceChoice = within(dialog).getByRole("combobox", {
      name: "转出 Account",
    });
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    await user.selectOptions(sourceChoice, alternateSource.id);
    await user.clear(note);
    await user.type(note, "Draft before stale refresh");
    await user.click(save);
    await waitFor(() => expect(sourceChoice).toHaveValue(alternateSource.id));
    expect(save).toBeDisabled();
    await user.selectOptions(sourceChoice, originalSource.id);
    expect(save).toBeEnabled();
    releaseAccounts();
    await waitFor(() =>
      expect(
        within(dialog).getByRole("combobox", { name: "转出 Account" }),
      ).toHaveValue(originalSource.id),
    );
    expect(sourceChoice).not.toHaveAttribute("aria-invalid", "true");
    expect(within(dialog).queryByRole("alert")).not.toBeInTheDocument();
    expect(note).toHaveValue("Draft before stale refresh");
    await user.click(save);
    await waitFor(() =>
      expect(submitted).toEqual({
        amount: money,
        destinationAccountId: originalDestination.id,
        kind: "internalTransfer",
        note: "Draft before stale refresh",
        sourceAccountId: originalSource.id,
        transactionDate: "2026-08-16",
      }),
    );
    expect(puts).toBe(2);
  });

  it("marks an archived original destination incompatible across currency changes and restores its legal role", async () => {
    const user = userEvent.setup();
    const originalSource = {
      id: "66666666-6666-4666-8666-6666666666d1",
      name: "Source wallet",
      status: "active" as const,
    };
    const archivedDestination = {
      id: "66666666-6666-4666-8666-6666666666d2",
      name: "Old destination",
      status: "archived" as const,
    };
    const cnySource = {
      id: "66666666-6666-4666-8666-6666666666d3",
      name: "CNY source",
      status: "active" as const,
    };
    const cnyDestination = {
      id: "66666666-6666-4666-8666-6666666666d4",
      name: "CNY destination",
      status: "active" as const,
    };
    const original = transferOriginal(originalSource, archivedDestination);
    const accounts = [
      fullAccountRecord(originalSource),
      fullAccountRecord(archivedDestination),
      fullAccountRecord({ ...cnySource, currency: "CNY" }),
      fullAccountRecord({ ...cnyDestination, currency: "CNY" }),
    ];
    let puts = 0;
    let submitted: unknown;
    mockLedger();
    server.use(
      getGetFinanceTransactionMockHandler(original),
      getListFinanceAccountsMockHandler(accounts),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([
        { code: "USD", minorUnit: 2 },
        { code: "CNY", minorUnit: 2 },
      ]),
      http.put(
        "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
        async ({ request }) => {
          puts += 1;
          const body = (await request.json()) as Parameters<
            typeof transferResponseFromBody
          >[0];
          submitted = body;
          return HttpResponse.json({
            ...original,
            note: body.note,
          });
        },
      ),
    );
    renderRoute(`/finance/transactions/${transactionId}?ledger=${ledgerId}`);
    await user.click(
      await screen.findByRole("button", { name: /^编辑：Internal Transfer/ }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "编辑 Internal Transfer",
    });
    const save = within(dialog).getByRole("button", { name: "保存更改" });
    await waitFor(() => expect(save).toBeEnabled());
    const sourceChoice = within(dialog).getByRole("combobox", {
      name: "转出 Account",
    });
    const destinationChoice = within(dialog).getByRole("combobox", {
      name: "转入 Account",
    });
    const originalDestinationOption = within(destinationChoice).getByRole(
      "option",
      {
        name: "Old destination（已归档） · USD",
      },
    );
    expect(originalDestinationOption).not.toBeDisabled();
    expect(destinationChoice).toHaveValue(archivedDestination.id);
    await user.selectOptions(sourceChoice, cnySource.id);
    expect(destinationChoice).toHaveValue(archivedDestination.id);
    expect(
      within(destinationChoice).getByRole("option", {
        name: `Old destination（已归档）（Account ID ${archivedDestination.id}）（不可用）`,
      }),
    ).toBeDisabled();
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    await user.clear(note);
    await user.type(note, "Keep compatibility draft");
    await user.click(save);
    await waitFor(() =>
      expect(destinationChoice).toHaveAccessibleErrorMessage(
        "请选择与转出 Account 币种相同的转入 Account。",
      ),
    );
    await waitFor(() => expect(destinationChoice).toHaveFocus());
    expect(puts).toBe(0);
    expect(destinationChoice).toHaveValue(archivedDestination.id);
    expect(note).toHaveValue("Keep compatibility draft");
    await user.selectOptions(sourceChoice, originalSource.id);
    await waitFor(() =>
      expect(
        within(destinationChoice).getByRole("option", {
          name: "Old destination（已归档） · USD",
        }),
      ).not.toBeDisabled(),
    );
    await waitFor(() =>
      expect(destinationChoice).not.toHaveAttribute("aria-invalid", "true"),
    );
    expect(destinationChoice).toHaveValue(archivedDestination.id);
    await user.click(save);
    await waitFor(() =>
      expect(submitted).toEqual({
        amount: money,
        destinationAccountId: archivedDestination.id,
        kind: "internalTransfer",
        note: "Keep compatibility draft",
        sourceAccountId: originalSource.id,
        transactionDate: "2026-08-16",
      }),
    );
    expect(puts).toBe(1);
  });

  it("keeps an ambiguous Internal Transfer Account conflict on the form", async () => {
    const user = userEvent.setup();
    mockLedger();
    mockEditReferences();
    server.use(
      getGetFinanceTransactionMockHandler(transactions[2]!),
      http.put(
        "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
        () =>
          HttpResponse.json(
            {
              type: "about:blank",
              title: "Conflict",
              status: 409,
              code: "finance_account_archived",
              detail: "A selected Account is archived.",
            },
            { status: 409 },
          ),
      ),
    );
    renderRoute(`/finance/transactions/${transactionId}?ledger=${ledgerId}`);
    await user.click(
      await screen.findByRole("button", { name: /^编辑：Internal Transfer/ }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "编辑 Internal Transfer",
    });
    await waitFor(() =>
      expect(
        within(dialog).getByRole("button", { name: "保存更改" }),
      ).toBeEnabled(),
    );
    await user.clear(within(dialog).getByRole("textbox", { name: "备注" }));
    await user.type(
      within(dialog).getByRole("textbox", { name: "备注" }),
      "keep transfer draft",
    );
    await user.click(within(dialog).getByRole("button", { name: "保存更改" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      /转出或转入 Account 已归档/,
    );
    expect(
      within(dialog).getByRole("combobox", { name: "转出 Account" }),
    ).not.toHaveAttribute("aria-invalid", "true");
    expect(
      within(dialog).getByRole("combobox", { name: "转入 Account" }),
    ).not.toHaveAttribute("aria-invalid", "true");
    expect(within(dialog).getByRole("textbox", { name: "备注" })).toHaveValue(
      "keep transfer draft",
    );
  });

  it("exits obsolete edit state on replacement 404 without recreating the Transaction", async () => {
    const user = userEvent.setup();
    mockLedger();
    mockEditReferences();
    server.use(
      getGetFinanceTransactionMockHandler(transactions[0]!),
      http.put(
        "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
        () =>
          HttpResponse.json(
            {
              type: "about:blank",
              title: "Not Found",
              status: 404,
              code: "finance_transaction_not_found",
              detail: "Transaction not found.",
            },
            { status: 404 },
          ),
      ),
    );
    renderRoute(`/finance/transactions/${transactionId}?ledger=${ledgerId}`);
    await user.click(
      await screen.findByRole("button", { name: /^编辑：收入/ }),
    );
    const dialog = await screen.findByRole("dialog", { name: "编辑收入" });
    await waitFor(() =>
      expect(
        within(dialog).getByRole("button", { name: "保存更改" }),
      ).toBeEnabled(),
    );
    await user.click(within(dialog).getByRole("button", { name: "保存更改" }));
    expect(
      await screen.findByRole("heading", { name: "Transaction 不可用" }),
    ).toBeVisible();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(
      screen.getAllByRole("link", { name: "前往 Transactions" }).at(-1),
    ).toHaveAttribute("href", `/finance/transactions?ledger=${ledgerId}`);
  });

  it("preserves entered values after a kind-immutable conflict", async () => {
    const user = userEvent.setup();
    mockLedger();
    mockEditReferences();
    server.use(
      getGetFinanceTransactionMockHandler(transactions[0]!),
      http.put(
        "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
        () =>
          HttpResponse.json(
            {
              type: "about:blank",
              title: "Conflict",
              status: 409,
              code: "finance_transaction_kind_immutable",
              detail: "Kind is immutable.",
            },
            { status: 409 },
          ),
      ),
    );
    renderRoute(`/finance/transactions/${transactionId}?ledger=${ledgerId}`);
    await user.click(
      await screen.findByRole("button", { name: /^编辑：收入/ }),
    );
    const dialog = await screen.findByRole("dialog", { name: "编辑收入" });
    await waitFor(() =>
      expect(
        within(dialog).getByRole("button", { name: "保存更改" }),
      ).toBeEnabled(),
    );
    await user.clear(within(dialog).getByRole("textbox", { name: "备注" }));
    await user.type(
      within(dialog).getByRole("textbox", { name: "备注" }),
      "keep this draft",
    );
    await user.click(within(dialog).getByRole("button", { name: "保存更改" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      /类型已改变/,
    );
    expect(within(dialog).getByRole("textbox", { name: "备注" })).toHaveValue(
      "keep this draft",
    );
    expect(screen.getByRole("dialog", { name: "编辑收入" })).toBeVisible();
  });

  it("opens Edit directly from filtered history and removes an item that no longer matches", async () => {
    const user = userEvent.setup();
    const original = transactions[1]!;
    if (original.kind !== "expense")
      throw new Error("Expected Expense fixture");
    let replaced = false;
    mockLedger();
    mockEditReferences();
    server.use(
      getListFinanceTransactionsMockHandler(() => ({
        items: replaced ? [] : [original],
        nextCursor: null,
      })),
      getGetFinanceTransactionMockHandler(original),
      http.put(
        "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
        () => {
          replaced = true;
          return HttpResponse.json({
            ...original,
            categoryAllocations: [{ amount: money, category: null }],
          });
        },
      ),
    );
    renderRoute(
      `/finance/transactions?ledger=${ledgerId}&category_id=${original.categoryAllocations[0]!.category!.id}`,
    );
    await chooseHistoryAction(
      user,
      "expense",
      "2026-08-16",
      transactionId,
      "编辑",
    );
    const dialog = await screen.findByRole("dialog", { name: "编辑支出" });
    await waitFor(() =>
      expect(
        within(dialog).getByRole("combobox", { name: "Category" }),
      ).toBeEnabled(),
    );
    await user.selectOptions(
      within(dialog).getByRole("combobox", { name: "Category" }),
      "",
    );
    await user.click(within(dialog).getByRole("button", { name: "保存更改" }));
    expect(
      await screen.findByRole("heading", { name: "没有匹配的 Transaction" }),
    ).toBeVisible();
    expect(
      screen.queryByRole("row", { name: /^支出，/ }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("已更新支出。");
  });

  it("rejects an Account that archives during preflight without changing the draft or sending PUT", async () => {
    const user = userEvent.setup();
    let reads = 0;
    let puts = 0;
    mockLedger();
    mockEditReferences();
    server.use(
      getGetFinanceTransactionMockHandler(transactions[0]!),
      getListFinanceAccountsMockHandler(() => {
        reads++;
        return [
          fullAccount(account),
          {
            ...fullAccount(otherAccount),
            status: reads > 1 ? "archived" : "active",
          },
        ];
      }),
      http.put(
        "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
        () => {
          puts++;
          return HttpResponse.json(transactions[0]!);
        },
      ),
    );
    renderRoute(`/finance/transactions/${transactionId}?ledger=${ledgerId}`);
    await user.click(
      await screen.findByRole("button", { name: /^编辑：收入/ }),
    );
    const dialog = await screen.findByRole("dialog", { name: "编辑收入" });
    const accountChoice = within(dialog).getByRole("combobox", {
      name: "Account",
    });
    await waitFor(() => expect(accountChoice).toBeEnabled());
    await user.selectOptions(accountChoice, otherAccount.id);
    await user.click(within(dialog).getByRole("button", { name: "保存更改" }));
    await waitFor(() =>
      expect(accountChoice).toHaveAccessibleErrorMessage(
        "请选择原有 Account 或已启用的 Account。",
      ),
    );
    expect(accountChoice).toHaveValue(otherAccount.id);
    expect(within(dialog).getByRole("textbox", { name: "金额" })).toHaveValue(
      money.amount,
    );
    expect(puts).toBe(0);
  });

  it("blocks a corrected Account currency instead of retargeting exact Money", async () => {
    const user = userEvent.setup();
    let reads = 0;
    let puts = 0;
    mockLedger();
    mockEditReferences();
    server.use(
      getGetFinanceTransactionMockHandler(transactions[0]!),
      getListFinanceAccountsMockHandler(() => {
        reads++;
        return [
          fullAccount(account),
          reads > 1
            ? {
                ...fullAccount(otherAccount),
                currency: "CNY" as const,
                currentBalance: { amount: "0.00", currency: "CNY" as const },
                openingBalance: { amount: "0.00", currency: "CNY" as const },
              }
            : fullAccount(otherAccount),
        ];
      }),
      getListFinanceCurrenciesMockHandler([
        { code: "USD", minorUnit: 2 },
        { code: "CNY", minorUnit: 2 },
      ]),
      http.put(
        "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
        () => {
          puts++;
          return HttpResponse.json(transactions[0]!);
        },
      ),
    );
    renderRoute(`/finance/transactions/${transactionId}?ledger=${ledgerId}`);
    await user.click(
      await screen.findByRole("button", { name: /^编辑：收入/ }),
    );
    const dialog = await screen.findByRole("dialog", { name: "编辑收入" });
    const accountChoice = within(dialog).getByRole("combobox", {
      name: "Account",
    });
    await waitFor(() => expect(accountChoice).toBeEnabled());
    await user.selectOptions(accountChoice, otherAccount.id);
    expect(within(dialog).getByText("金额币种：USD。")).toBeVisible();
    await user.click(within(dialog).getByRole("button", { name: "保存更改" }));
    await waitFor(() =>
      expect(accountChoice).toHaveAccessibleErrorMessage(
        "所选 Account 的币种已改变。请重新选择后再保存。",
      ),
    );
    expect(accountChoice).toHaveValue(otherAccount.id);
    expect(within(dialog).getByRole("textbox", { name: "金额" })).toHaveValue(
      money.amount,
    );
    expect(puts).toBe(0);
  });

  it("preserves entered values after a protected Transaction rejection", async () => {
    const user = userEvent.setup();
    mockLedger();
    mockEditReferences();
    server.use(
      getGetFinanceTransactionMockHandler(transactions[0]!),
      http.put(
        "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
        () =>
          HttpResponse.json(
            {
              type: "about:blank",
              title: "Conflict",
              status: 409,
              code: "finance_linked_record_protected",
              detail: "Transaction belongs to a confirmed Advance.",
            },
            { status: 409 },
          ),
      ),
    );
    renderRoute(`/finance/transactions/${transactionId}?ledger=${ledgerId}`);
    const editButton = await screen.findByRole("button", {
      name: /^编辑：收入/,
    });
    await user.click(editButton);
    const dialog = await screen.findByRole("dialog", { name: "编辑收入" });
    await waitFor(() =>
      expect(
        within(dialog).getByRole("button", { name: "保存更改" }),
      ).toBeEnabled(),
    );
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    await user.clear(note);
    await user.type(note, "keep protected draft");
    await user.click(within(dialog).getByRole("button", { name: "保存更改" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "此 Transaction 受已确认的关联记录保护，无法编辑。取消即可保持原记录不变。",
    );
    expect(note).toHaveValue("keep protected draft");
    expect(dialog).toBeVisible();
    expect(
      screen.queryByRole("heading", { name: "Transaction 不可用" }),
    ).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "取消" }));
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    expect(editButton).toHaveFocus();
  });

  it("distinguishes an archived Category named 未分类 from explicit Uncategorized in edit", async () => {
    const user = userEvent.setup();
    const categoryId = "44444444-4444-4444-8444-444444444444";
    const original = {
      ...transactions[1]!,
      categoryAllocations: [
        {
          amount: money,
          category: {
            id: categoryId,
            name: "未分类",
            status: "archived" as const,
          },
        },
      ],
    };
    mockLedger();
    mockEditReferences();
    server.use(
      getGetFinanceTransactionMockHandler(original),
      getListFinanceCategoriesMockHandler([
        { id: categoryId, name: "未分类", status: "archived" },
        {
          id: "77777777-7777-4777-8777-777777777777",
          name: "餐饮",
          status: "active",
        },
      ]),
    );
    renderRoute(`/finance/transactions/${transactionId}?ledger=${ledgerId}`);
    await user.click(
      await screen.findByRole("button", { name: /^编辑：支出/ }),
    );
    const dialog = await screen.findByRole("dialog", { name: "编辑支出" });
    const category = within(dialog).getByRole("combobox", { name: "Category" });
    await waitFor(() => expect(category).toBeEnabled());
    expect(
      within(category).getByRole("option", { name: "未分类" }),
    ).toHaveValue("");
    const archivedOption = within(category).getByRole("option", {
      name: `未分类（已归档）（Category ID ${categoryId}）`,
    });
    expect(archivedOption).toHaveValue(categoryId);
    expect(archivedOption).toBeEnabled();
    expect(category).toHaveValue(categoryId);
    expect(
      within(category).getByRole("option", { name: "餐饮" }),
    ).toBeInTheDocument();
    expect(category).toHaveAccessibleDescription(
      "原有已归档的 Category 可保留；其他选择必须是已启用的 Category 或未分类。 所选 Category 已归档。",
    );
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
