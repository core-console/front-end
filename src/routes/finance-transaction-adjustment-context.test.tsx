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
} from "@/api/generated/core-console";
import {
  getGetFinanceTransactionMockHandler,
  getListFinanceAccountsMockHandler,
  getListFinanceCategoriesMockHandler,
  getListFinanceCurrenciesMockHandler,
  getListFinanceTransactionsMockHandler,
} from "@/api/generated/core-console.msw";
import type { FinanceTransactionResponse } from "@/api/generated/schemas";
import { clearTransactionHistoryReturn } from "@/components/finance/transaction-history-return";
import { server } from "@/mocks/server";
import { renderRoute } from "@/test/render";
import {
  account,
  chooseHistoryAction,
  findStatusText,
  fullAccount,
  fullAccountRecord,
  ledgerId,
  mockEditReferences,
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
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent(
        "此 Transaction 不可用，可能已被移除。",
      ),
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
});
