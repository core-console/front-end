import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw/http";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  getGetFinanceTransactionMockHandler,
  getListFinanceAccountsMockHandler,
  getListFinanceCategoriesMockHandler,
  getListFinanceCurrenciesMockHandler,
  getListFinanceLedgersMockHandler,
} from "@/api/generated/core-console.msw";
import type { FinanceTransactionResponse } from "@/api/generated/schemas";
import { clearTransactionHistoryReturn } from "@/components/finance/transaction-history-return";
import { server } from "@/mocks/server";
import { renderRoute } from "@/test/render";
import {
  account,
  base,
  duplicateTransactionId,
  fullAccount,
  ledgerId,
  mockEditReferences,
  mockLedger,
  money,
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
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent("已更新支出。"),
    );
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
});
