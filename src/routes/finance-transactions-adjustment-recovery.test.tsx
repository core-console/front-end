import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw/http";
import { beforeEach, describe, expect, it } from "vitest";

import {
  getGetBalanceAdjustmentContextQueryKey,
  getListFinanceAccountsQueryKey,
} from "@/api/generated/core-console";
import {
  getGetCurrentUserMockHandler,
  getListFinanceAccountsMockHandler,
  getListFinanceCategoriesMockHandler,
  getListFinanceCurrenciesMockHandler,
  getListFinanceLedgersMockHandler,
  getListFinanceTransactionsMockHandler,
} from "@/api/generated/core-console.msw";
import {
  TransactionHistoryPageResponse,
  type BalanceAdjustmentContextResponse,
} from "@/api/generated/schemas";
import { server } from "@/mocks/server";
import {
  adjustmentCreateHandler,
  type AdjustmentFixtureResult,
} from "@/test/adjustment-handlers";
import { renderRoute } from "@/test/render";
import { submissionTestUser } from "@/test/submission-fixtures";
import { findHistoryRow } from "@/test/transaction-history";
import {
  ledger,
  accountId,
  duplicateAccountId,
  accounts,
  categories,
  currencies,
  history,
} from "@/test/transactions";

beforeEach(() => server.use(getGetCurrentUserMockHandler(submissionTestUser)));

describe("Finance Transactions destination", () => {
  it.each([
    {
      code: "account_balance_changed",
      expectedChange: /推导比较余额已从 20.00 USD 变为 27.50 USD/,
      expectedPreview: "-2.50 USD",
      expectedTitle: /余额已变化/,
      refreshedBalance: "27.50",
      refreshedNature: "asset" as const,
    },
    {
      code: "finance_account_semantics_changed",
      expectedChange: /性质已从资产变为负债/,
      expectedPreview: "+5.00 USD",
      expectedTitle: /性质已变化/,
      refreshedBalance: "20.00",
      refreshedNature: "liability" as const,
    },
  ])(
    "refreshes and requires explicit resubmission after $code",
    async ({
      code,
      expectedChange,
      expectedPreview,
      expectedTitle,
      refreshedBalance,
      refreshedNature,
    }) => {
      const user = userEvent.setup();
      const today = new Date();
      const transactionDate = [
        today.getFullYear(),
        String(today.getMonth() + 1).padStart(2, "0"),
        String(today.getDate()).padStart(2, "0"),
      ].join("-");
      let contextRequests = 0;
      let releaseRefresh!: () => void;
      const refreshGate = new Promise<void>((resolve) => {
        releaseRefresh = resolve;
      });
      const submittedBodies: unknown[] = [];
      server.use(
        getListFinanceLedgersMockHandler([ledger]),
        getListFinanceAccountsMockHandler([...accounts]),
        getListFinanceCategoriesMockHandler([...categories]),
        getListFinanceCurrenciesMockHandler([...currencies]),
        getListFinanceTransactionsMockHandler(history),
        http.get(
          "*/api/finance/ledgers/:ledgerId/accounts/:accountId/balance-adjustment-context",
          async ({ request }) => {
            contextRequests += 1;
            if (contextRequests > 1) await refreshGate;
            return HttpResponse.json({
              account: { id: accountId, name: "Cash", status: "active" },
              accountNature: contextRequests === 1 ? "asset" : refreshedNature,
              derivedComparisonBalance: {
                amount: contextRequests === 1 ? "20.00" : refreshedBalance,
                currency: "USD",
              },
              transactionDate: new URL(request.url).searchParams.get(
                "transactionDate",
              ),
            });
          },
        ),
        adjustmentCreateHandler(async ({ request }) => {
          submittedBodies.push(await request.json());
          if (submittedBodies.length === 1) {
            return HttpResponse.json(
              {
                code,
                detail: "Authoritative adjustment context changed.",
                status: 409,
                title: "Conflict",
                type: "about:blank",
              },
              { status: 409 },
            );
          }
          return HttpResponse.json({
            outcome: "noChange",
            transaction: null,
          } satisfies AdjustmentFixtureResult);
        }),
      );
      renderRoute(`/finance/transactions?ledger=${ledger.id}`);

      const trigger = await screen.findByRole(
        "button",
        { name: "记录 Transaction" },
        { timeout: 5_000 },
      );
      await waitFor(() => expect(trigger).toBeEnabled());
      await user.click(trigger);
      await user.click(
        await screen.findByRole("menuitem", { name: "Balance Adjustment" }),
      );
      const dialog = screen.getByRole("dialog", {
        name: "记录 Balance Adjustment",
      });
      const account = within(dialog).getByRole("combobox", { name: "Account" });
      const target = await within(dialog).findByRole(
        "textbox",
        { name: "目标余额" },
        { timeout: 5_000 },
      );
      const note = within(dialog).getByRole("textbox", { name: "备注" });
      await user.type(target, "25.00");
      expect(within(dialog).getByText("+5.00 USD")).toBeVisible();
      await user.type(note, "Preserve this reconciliation note");
      await user.click(
        within(dialog).getByRole("button", { name: "记录 Balance Adjustment" }),
      );

      expect(
        await within(dialog).findByRole("status", {
          name: "正在刷新 Balance Adjustment 上下文",
        }),
      ).toBeVisible();
      expect(within(dialog).queryByText("+5.00 USD")).not.toBeInTheDocument();
      expect(account).toHaveValue(accountId);
      expect(target).toHaveValue("25.00");
      expect(note).toHaveValue("Preserve this reconciliation note");
      expect(submittedBodies).toHaveLength(1);
      releaseRefresh();

      const conflict = await within(dialog).findByRole("alert");
      expect(within(conflict).getByText(expectedTitle)).toBeVisible();
      expect(within(conflict).getByText(expectedChange)).toBeVisible();
      expect(within(dialog).getByText(expectedPreview)).toBeVisible();
      expect(contextRequests).toBe(2);
      expect(submittedBodies).toHaveLength(1);
      expect(account).toHaveValue(accountId);
      expect(target).toHaveValue("25.00");
      expect(note).toHaveValue("Preserve this reconciliation note");

      await user.click(
        within(dialog).getByRole("button", { name: "记录 Balance Adjustment" }),
      );
      await waitFor(() => expect(submittedBodies).toHaveLength(2));
      expect(submittedBodies).toEqual([
        {
          accountId,
          expectedAccountNature: "asset",
          expectedDerivedBalance: { amount: "20.00", currency: "USD" },
          note: "Preserve this reconciliation note",
          targetBalance: { amount: "25.00", currency: "USD" },
          transactionDate,
        },
        {
          accountId,
          expectedAccountNature: refreshedNature,
          expectedDerivedBalance: {
            amount: refreshedBalance,
            currency: "USD",
          },
          note: "Preserve this reconciliation note",
          targetBalance: { amount: "25.00", currency: "USD" },
          transactionDate,
        },
      ]);
      await waitFor(() =>
        expect(screen.getByRole("status", { name: "" })).toHaveTextContent(
          "余额已与目标一致，未创建 Balance Adjustment。",
        ),
      );
    },
  );

  it("blocks stale resubmission until a failed conflict refresh is retried", async () => {
    const user = userEvent.setup();
    let contextRequests = 0;
    let refreshAvailable = false;
    let adjustmentRequests = 0;
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([...accounts]),
      getListFinanceCategoriesMockHandler([...categories]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
      http.get(
        "*/api/finance/ledgers/:ledgerId/accounts/:accountId/balance-adjustment-context",
        ({ request }) => {
          contextRequests += 1;
          if (contextRequests > 1 && !refreshAvailable) {
            return HttpResponse.json(
              {
                code: "database_unavailable",
                detail: "private database detail",
                status: 503,
                title: "Service Unavailable",
                type: "about:blank",
              },
              { status: 503 },
            );
          }
          return HttpResponse.json({
            account: { id: accountId, name: "Cash", status: "active" },
            accountNature: "asset",
            derivedComparisonBalance: {
              amount: contextRequests === 1 ? "20.00" : "22.00",
              currency: "USD",
            },
            transactionDate: new URL(request.url).searchParams.get(
              "transactionDate",
            ),
          });
        },
      ),
      adjustmentCreateHandler(() => {
        adjustmentRequests += 1;
        if (adjustmentRequests === 1) {
          return HttpResponse.json(
            {
              code: "account_balance_changed",
              detail: "The balance changed.",
              status: 409,
              title: "Conflict",
              type: "about:blank",
            },
            { status: 409 },
          );
        }
        return HttpResponse.json({
          outcome: "noChange",
          transaction: null,
        } satisfies AdjustmentFixtureResult);
      }),
    );
    renderRoute(`/finance/transactions?ledger=${ledger.id}`);

    const trigger = await screen.findByRole("button", {
      name: "记录 Transaction",
    });
    await waitFor(() => expect(trigger).toBeEnabled());
    await user.click(trigger);
    await user.click(
      await screen.findByRole("menuitem", { name: "Balance Adjustment" }),
    );
    const dialog = screen.getByRole("dialog", {
      name: "记录 Balance Adjustment",
    });
    const target = await within(dialog).findByRole("textbox", {
      name: "目标余额",
    });
    await user.type(target, "25.00");
    expect(within(dialog).getByText("+5.00 USD")).toBeVisible();
    await user.type(
      within(dialog).getByRole("textbox", { name: "备注" }),
      "Keep this draft",
    );
    await user.click(
      within(dialog).getByRole("button", { name: "记录 Balance Adjustment" }),
    );

    expect(await within(dialog).findByText("后端上下文刷新失败")).toBeVisible();
    expect(within(dialog).queryByText("+5.00 USD")).not.toBeInTheDocument();
    expect(within(dialog).getByText(/无法加载刷新后的/)).toBeVisible();
    expect(
      within(dialog).getByRole("button", { name: "记录 Balance Adjustment" }),
    ).toBeDisabled();
    await user.type(target, "{enter}");
    expect(adjustmentRequests).toBe(1);
    expect(target).toHaveValue("25.00");
    expect(within(dialog).getByRole("textbox", { name: "备注" })).toHaveValue(
      "Keep this draft",
    );

    refreshAvailable = true;
    await user.click(
      within(dialog).getByRole("button", { name: "重试上下文刷新" }),
    );
    expect(
      await within(dialog).findByText(
        "推导比较余额已从 20.00 USD 变为 22.00 USD。",
      ),
    ).toBeVisible();
    expect(within(dialog).getByText("+3.00 USD")).toBeVisible();
    expect(contextRequests).toBe(3);
    expect(adjustmentRequests).toBe(1);
    const record = within(dialog).getByRole("button", {
      name: "记录 Balance Adjustment",
    });
    expect(record).toBeEnabled();
    await user.click(record);
    await waitFor(() => expect(adjustmentRequests).toBe(2));
  });

  it("keeps cached context invalid after failed conflict refresh and a date change", async () => {
    const user = userEvent.setup();
    const submittedDate = "2027-04-09";
    const cachedDate = "2027-04-10";
    const cachedContext = {
      account: { id: accountId, name: "Cash", status: "active" },
      accountNature: "asset",
      derivedComparisonBalance: { amount: "22.00", currency: "USD" },
      transactionDate: cachedDate,
    } satisfies BalanceAdjustmentContextResponse;
    let releaseFreshDate!: () => void;
    const freshDateGate = new Promise<void>((resolve) => {
      releaseFreshDate = resolve;
    });
    let submittedDateRequests = 0;
    const submittedBodies: unknown[] = [];
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([...accounts]),
      getListFinanceCategoriesMockHandler([...categories]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
      http.get(
        "*/api/finance/ledgers/:ledgerId/accounts/:accountId/balance-adjustment-context",
        async ({ request }) => {
          const transactionDate = new URL(request.url).searchParams.get(
            "transactionDate",
          );
          if (transactionDate === cachedDate) {
            await freshDateGate;
            return HttpResponse.json({
              ...cachedContext,
              derivedComparisonBalance: { amount: "24.00", currency: "USD" },
            } satisfies BalanceAdjustmentContextResponse);
          }
          if (transactionDate === submittedDate) {
            submittedDateRequests += 1;
            if (submittedDateRequests > 1) {
              return HttpResponse.json(
                {
                  code: "database_unavailable",
                  detail: "Context refresh failed.",
                  status: 503,
                  title: "Service Unavailable",
                  type: "about:blank",
                },
                { status: 503 },
              );
            }
          }
          return HttpResponse.json({
            ...cachedContext,
            derivedComparisonBalance: { amount: "20.00", currency: "USD" },
            transactionDate: transactionDate ?? "",
          } satisfies BalanceAdjustmentContextResponse);
        },
      ),
      adjustmentCreateHandler(async ({ request }) => {
        submittedBodies.push(await request.json());
        if (submittedBodies.length === 1) {
          return HttpResponse.json(
            {
              code: "account_balance_changed",
              detail: "The balance changed.",
              status: 409,
              title: "Conflict",
              type: "about:blank",
            },
            { status: 409 },
          );
        }
        return HttpResponse.json({
          outcome: "noChange",
          transaction: null,
        } satisfies AdjustmentFixtureResult);
      }),
    );
    const { queryClient } = renderRoute(
      `/finance/transactions?ledger=${ledger.id}`,
    );
    queryClient.setQueryData(
      getGetBalanceAdjustmentContextQueryKey(ledger.id, accountId, {
        transactionDate: cachedDate,
      }),
      { data: cachedContext, headers: new Headers(), status: 200 },
    );

    const trigger = await screen.findByRole(
      "button",
      { name: "记录 Transaction" },
      { timeout: 5_000 },
    );
    await waitFor(() => expect(trigger).toBeEnabled());
    await user.click(trigger);
    await user.click(
      await screen.findByRole("menuitem", { name: "Balance Adjustment" }),
    );
    const dialog = screen.getByRole("dialog", {
      name: "记录 Balance Adjustment",
    });
    const date = within(dialog).getByLabelText("Transaction 日期");
    fireEvent.change(date, { target: { value: submittedDate } });
    expect(await within(dialog).findByText("20.00 USD")).toBeVisible();
    const account = within(dialog).getByRole("combobox", { name: "Account" });
    const target = within(dialog).getByRole("textbox", {
      name: "目标余额",
    });
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    await user.type(target, "25.00");
    await user.type(note, "Preserve this note");
    await user.click(
      within(dialog).getByRole("button", { name: "记录 Balance Adjustment" }),
    );
    expect(await within(dialog).findByText("后端上下文刷新失败")).toBeVisible();

    fireEvent.change(date, { target: { value: cachedDate } });
    expect(date).toHaveValue(cachedDate);
    expect(within(dialog).queryByText("+3.00 USD")).not.toBeInTheDocument();
    expect(
      within(dialog).getByRole("button", { name: "记录 Balance Adjustment" }),
    ).toBeDisabled();
    expect(account).toHaveValue(accountId);
    expect(target).toHaveValue("25.00");
    expect(note).toHaveValue("Preserve this note");
    expect(submittedBodies).toHaveLength(1);

    releaseFreshDate();
    expect(await within(dialog).findByText("+1.00 USD")).toBeVisible();
    const record = within(dialog).getByRole("button", {
      name: "记录 Balance Adjustment",
    });
    expect(record).toBeEnabled();
    await user.click(record);
    await waitFor(() => expect(submittedBodies).toHaveLength(2));
    expect(submittedBodies[1]).toMatchObject({
      accountId,
      expectedAccountNature: "asset",
      expectedDerivedBalance: { amount: "24.00", currency: "USD" },
      targetBalance: { amount: "25.00", currency: "USD" },
      transactionDate: cachedDate,
    });
  });

  it("does not let an old pending conflict refresh authorize a cached date", async () => {
    const user = userEvent.setup();
    const submittedDate = "2027-04-09";
    const cachedDate = "2027-04-10";
    const account = { id: accountId, name: "Cash", status: "active" } as const;
    let releaseOldRefresh!: () => void;
    const oldRefreshGate = new Promise<void>((resolve) => {
      releaseOldRefresh = resolve;
    });
    let releaseFreshDate!: () => void;
    const freshDateGate = new Promise<void>((resolve) => {
      releaseFreshDate = resolve;
    });
    let oldDateRequests = 0;
    let oldRefreshResponded = false;
    let adjustmentRequests = 0;
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([...accounts]),
      getListFinanceCategoriesMockHandler([...categories]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
      http.get(
        "*/api/finance/ledgers/:ledgerId/accounts/:accountId/balance-adjustment-context",
        async ({ request }) => {
          const transactionDate = new URL(request.url).searchParams.get(
            "transactionDate",
          );
          if (transactionDate === cachedDate) {
            await freshDateGate;
            return HttpResponse.json({
              account,
              accountNature: "asset",
              derivedComparisonBalance: { amount: "24.00", currency: "USD" },
              transactionDate: cachedDate,
            } satisfies BalanceAdjustmentContextResponse);
          }
          if (transactionDate === submittedDate) {
            oldDateRequests += 1;
            if (oldDateRequests > 1) {
              await oldRefreshGate;
              oldRefreshResponded = true;
            }
          }
          return HttpResponse.json({
            account,
            accountNature: "asset",
            derivedComparisonBalance: {
              amount: oldDateRequests > 1 ? "27.00" : "20.00",
              currency: "USD",
            },
            transactionDate: transactionDate ?? "",
          } satisfies BalanceAdjustmentContextResponse);
        },
      ),
      adjustmentCreateHandler(() => {
        adjustmentRequests += 1;
        return HttpResponse.json(
          {
            code: "account_balance_changed",
            detail: "The balance changed.",
            status: 409,
            title: "Conflict",
            type: "about:blank",
          },
          { status: 409 },
        );
      }),
    );
    const { queryClient } = renderRoute(
      `/finance/transactions?ledger=${ledger.id}`,
    );
    queryClient.setQueryData(
      getGetBalanceAdjustmentContextQueryKey(ledger.id, accountId, {
        transactionDate: cachedDate,
      }),
      {
        data: {
          account,
          accountNature: "asset",
          derivedComparisonBalance: { amount: "22.00", currency: "USD" },
          transactionDate: cachedDate,
        } satisfies BalanceAdjustmentContextResponse,
        headers: new Headers(),
        status: 200,
      },
    );

    const trigger = await screen.findByRole(
      "button",
      { name: "记录 Transaction" },
      { timeout: 5_000 },
    );
    await waitFor(() => expect(trigger).toBeEnabled());
    await user.click(trigger);
    await user.click(
      await screen.findByRole("menuitem", { name: "Balance Adjustment" }),
    );
    const dialog = screen.getByRole("dialog", {
      name: "记录 Balance Adjustment",
    });
    const date = within(dialog).getByLabelText("Transaction 日期");
    fireEvent.change(date, { target: { value: submittedDate } });
    expect(await within(dialog).findByText("20.00 USD")).toBeVisible();
    const target = within(dialog).getByRole("textbox", {
      name: "目标余额",
    });
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    await user.type(target, "25.00");
    await user.type(note, "Preserve pending draft");
    await user.click(
      within(dialog).getByRole("button", { name: "记录 Balance Adjustment" }),
    );
    expect(
      await within(dialog).findByRole("status", {
        name: "正在刷新 Balance Adjustment 上下文",
      }),
    ).toBeVisible();
    expect(adjustmentRequests).toBe(1);
    await waitFor(() => expect(oldDateRequests).toBeGreaterThan(1));

    fireEvent.change(date, { target: { value: cachedDate } });
    expect(date).toHaveValue(cachedDate);
    expect(within(dialog).queryByText("+3.00 USD")).not.toBeInTheDocument();
    expect(
      within(dialog).getByRole("button", { name: /Balance Adjustment/ }),
    ).toBeDisabled();
    expect(target).toHaveValue("25.00");
    expect(note).toHaveValue("Preserve pending draft");

    releaseOldRefresh();
    await waitFor(() => expect(oldRefreshResponded).toBe(true));
    expect(within(dialog).queryByText("+3.00 USD")).not.toBeInTheDocument();
    expect(
      within(dialog).getByRole("button", { name: /Balance Adjustment/ }),
    ).toBeDisabled();

    releaseFreshDate();
    expect(await within(dialog).findByText("+1.00 USD")).toBeVisible();
    expect(
      within(dialog).getByRole("button", { name: "记录 Balance Adjustment" }),
    ).toBeEnabled();
    expect(adjustmentRequests).toBe(1);
  });

  it("preserves duplicate Account identity when the selected reference becomes stale", async () => {
    const user = userEvent.setup();
    let selectedAccountArchived = false;
    const duplicateAccounts = [
      accounts[0],
      {
        ...accounts[0],
        id: duplicateAccountId,
      },
    ] as const;
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler(() =>
        selectedAccountArchived
          ? [
              duplicateAccounts[0],
              { ...duplicateAccounts[1], status: "archived" as const },
            ]
          : [...duplicateAccounts],
      ),
      getListFinanceCategoriesMockHandler([...categories]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
      http.get(
        "*/api/finance/ledgers/:ledgerId/accounts/:accountId/balance-adjustment-context",
        ({ params, request }) =>
          HttpResponse.json({
            account: {
              id: String(params.accountId),
              name: "Cash",
              status: "active",
            },
            accountNature: "asset",
            derivedComparisonBalance: { amount: "20.00", currency: "USD" },
            transactionDate: new URL(request.url).searchParams.get(
              "transactionDate",
            ),
          }),
      ),
      adjustmentCreateHandler(() => {
        selectedAccountArchived = true;
        return HttpResponse.json(
          {
            code: "finance_account_archived",
            detail: "The selected Account is archived.",
            status: 409,
            title: "Conflict",
            type: "about:blank",
          },
          { status: 409 },
        );
      }),
    );
    renderRoute(`/finance/transactions?ledger=${ledger.id}`);

    const trigger = await screen.findByRole("button", {
      name: "记录 Transaction",
    });
    await waitFor(() => expect(trigger).toBeEnabled());
    await user.click(trigger);
    await user.click(
      await screen.findByRole("menuitem", { name: "Balance Adjustment" }),
    );
    const dialog = screen.getByRole("dialog", {
      name: "记录 Balance Adjustment",
    });
    const account = within(dialog).getByRole("combobox", { name: "Account" });
    await user.selectOptions(account, duplicateAccountId);
    const target = await within(dialog).findByRole("textbox", {
      name: "目标余额",
    });
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    await user.type(target, "25.00");
    await user.type(note, "Keep duplicate identity");
    await user.click(
      within(dialog).getByRole("button", { name: "记录 Balance Adjustment" }),
    );

    expect(
      await within(dialog).findByText(
        (_, element) =>
          element?.getAttribute("data-slot") === "field-error" &&
          element.textContent ===
            `所选 Account Cash（Account ID ${duplicateAccountId}） 已归档。请选择其他启用的 Account；目标余额和备注已保留。`,
      ),
    ).toBeVisible();
    expect(account).toHaveValue(duplicateAccountId);
    expect(
      within(account).getByRole("option", {
        name: `Cash（已归档）（Account ID ${duplicateAccountId}）（不可用）`,
      }),
    ).toBeDisabled();
    expect(target).toHaveValue("25.00");
    expect(note).toHaveValue("Keep duplicate identity");
    expect(
      within(dialog).getByRole("button", { name: "记录 Balance Adjustment" }),
    ).toBeDisabled();
    expect(account).toHaveFocus();
  });

  it("keeps target entry blocked until an initial context failure is retried", async () => {
    const user = userEvent.setup();
    let contextAvailable = false;
    let contextRequests = 0;
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([...accounts]),
      getListFinanceCategoriesMockHandler([...categories]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
      http.get(
        "*/api/finance/ledgers/:ledgerId/accounts/:accountId/balance-adjustment-context",
        ({ request }) => {
          contextRequests += 1;
          if (!contextAvailable) {
            return HttpResponse.json(
              {
                code: "database_unavailable",
                detail: "private database detail",
                status: 503,
                title: "Service Unavailable",
                type: "about:blank",
              },
              { status: 503 },
            );
          }
          return HttpResponse.json({
            account: { id: accountId, name: "Cash", status: "active" },
            accountNature: "asset",
            derivedComparisonBalance: { amount: "20.00", currency: "USD" },
            transactionDate: new URL(request.url).searchParams.get(
              "transactionDate",
            ),
          });
        },
      ),
    );
    renderRoute(`/finance/transactions?ledger=${ledger.id}`);

    const trigger = await screen.findByRole("button", {
      name: "记录 Transaction",
    });
    await waitFor(() => expect(trigger).toBeEnabled());
    await user.click(trigger);
    await user.click(
      await screen.findByRole("menuitem", { name: "Balance Adjustment" }),
    );
    const dialog = screen.getByRole("dialog", {
      name: "记录 Balance Adjustment",
    });
    expect(await within(dialog).findByText("无法加载调整上下文")).toBeVisible();
    expect(
      within(dialog).queryByText(/private database/i),
    ).not.toBeInTheDocument();
    expect(
      within(dialog).getByRole("textbox", { name: "目标余额" }),
    ).toBeDisabled();
    expect(
      within(dialog).getByRole("button", { name: "记录 Balance Adjustment" }),
    ).toBeDisabled();

    contextAvailable = true;
    await user.click(
      within(dialog).getByRole("button", { name: "重试上下文" }),
    );
    expect(await within(dialog).findByText("20.00 USD")).toBeVisible();
    expect(contextRequests).toBe(2);
    expect(
      within(dialog).getByRole("textbox", { name: "目标余额" }),
    ).toBeEnabled();
  });

  it("keeps cached Adjustment context and its preview invalid until a fresh refresh succeeds", async () => {
    const user = userEvent.setup();
    const today = new Date();
    const transactionDate = [
      today.getFullYear(),
      String(today.getMonth() + 1).padStart(2, "0"),
      String(today.getDate()).padStart(2, "0"),
    ].join("-");
    let releaseContext!: () => void;
    const contextGate = new Promise<void>((resolve) => {
      releaseContext = resolve;
    });
    let contextRequests = 0;
    let posts = 0;
    const cached = {
      account: { id: accountId, name: "Cash", status: "active" },
      accountNature: "asset",
      derivedComparisonBalance: { amount: "20.00", currency: "USD" },
      transactionDate,
    } satisfies BalanceAdjustmentContextResponse;
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([...accounts]),
      getListFinanceCategoriesMockHandler([...categories]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
      http.get(
        "*/api/finance/ledgers/:ledgerId/accounts/:accountId/balance-adjustment-context",
        async ({ request }) => {
          contextRequests += 1;
          await contextGate;
          return HttpResponse.json({
            ...cached,
            derivedComparisonBalance: { amount: "24.00", currency: "USD" },
            transactionDate:
              new URL(request.url).searchParams.get("transactionDate") ?? "",
          } satisfies BalanceAdjustmentContextResponse);
        },
      ),
      adjustmentCreateHandler(() => {
        posts += 1;
        return HttpResponse.json({
          outcome: "noChange",
          transaction: null,
        } satisfies AdjustmentFixtureResult);
      }),
    );
    const { queryClient } = renderRoute(
      `/finance/transactions?ledger=${ledger.id}`,
    );
    queryClient.setQueryData(
      getGetBalanceAdjustmentContextQueryKey(ledger.id, accountId, {
        transactionDate,
      }),
      { data: cached, headers: new Headers(), status: 200 },
    );
    const trigger = await screen.findByRole(
      "button",
      { name: "记录 Transaction" },
      { timeout: 5_000 },
    );
    await waitFor(() => expect(trigger).toBeEnabled());
    await user.click(trigger);
    await user.click(
      await screen.findByRole("menuitem", { name: "Balance Adjustment" }),
    );
    const dialog = screen.getByRole("dialog", {
      name: "记录 Balance Adjustment",
    });
    expect(
      await within(dialog).findByRole("status", {
        name: "正在加载 Balance Adjustment 上下文",
      }),
    ).toBeVisible();
    expect(within(dialog).queryByText("20.00 USD")).not.toBeInTheDocument();
    const target = within(dialog).getByRole("textbox", {
      name: "目标余额",
    });
    const record = within(dialog).getByRole("button", {
      name: "记录 Balance Adjustment",
    });
    expect(target).toBeDisabled();
    expect(record).toBeDisabled();
    expect(contextRequests).toBe(1);
    releaseContext();
    expect(await within(dialog).findByText("24.00 USD")).toBeVisible();
    await waitFor(() => expect(target).toBeEnabled());
    await user.type(target, "25.00");
    expect(within(dialog).getByText("+1.00 USD")).toBeVisible();
    expect(posts).toBe(0);
    expect(record).toBeEnabled();
  });

  it("hides cached Adjustment context after a failed refresh and recovers through retry", async () => {
    const user = userEvent.setup();
    const today = new Date();
    const transactionDate = [
      today.getFullYear(),
      String(today.getMonth() + 1).padStart(2, "0"),
      String(today.getDate()).padStart(2, "0"),
    ].join("-");
    let refreshAvailable = false;
    let contextRequests = 0;
    const cached = {
      account: { id: accountId, name: "Cash", status: "active" },
      accountNature: "asset",
      derivedComparisonBalance: { amount: "20.00", currency: "USD" },
      transactionDate,
    } satisfies BalanceAdjustmentContextResponse;
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([...accounts]),
      getListFinanceCategoriesMockHandler([...categories]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
      http.get(
        "*/api/finance/ledgers/:ledgerId/accounts/:accountId/balance-adjustment-context",
        ({ request }) => {
          contextRequests += 1;
          if (!refreshAvailable)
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
            ...cached,
            derivedComparisonBalance: { amount: "24.00", currency: "USD" },
            transactionDate:
              new URL(request.url).searchParams.get("transactionDate") ?? "",
          } satisfies BalanceAdjustmentContextResponse);
        },
      ),
    );
    const { queryClient } = renderRoute(
      `/finance/transactions?ledger=${ledger.id}`,
    );
    queryClient.setQueryData(
      getGetBalanceAdjustmentContextQueryKey(ledger.id, accountId, {
        transactionDate,
      }),
      { data: cached, headers: new Headers(), status: 200 },
    );
    const trigger = await screen.findByRole(
      "button",
      { name: "记录 Transaction" },
      { timeout: 5_000 },
    );
    await waitFor(() => expect(trigger).toBeEnabled());
    await user.click(trigger);
    await user.click(
      await screen.findByRole("menuitem", { name: "Balance Adjustment" }),
    );
    const dialog = screen.getByRole("dialog", {
      name: "记录 Balance Adjustment",
    });
    expect(await within(dialog).findByText("无法加载调整上下文")).toBeVisible();
    expect(within(dialog).queryByText("20.00 USD")).not.toBeInTheDocument();
    const target = within(dialog).getByRole("textbox", {
      name: "目标余额",
    });
    expect(target).toBeDisabled();
    expect(
      within(dialog).getByRole("button", { name: "记录 Balance Adjustment" }),
    ).toBeDisabled();
    refreshAvailable = true;
    await user.click(
      within(dialog).getByRole("button", { name: "重试上下文" }),
    );
    expect(await within(dialog).findByText("24.00 USD")).toBeVisible();
    expect(contextRequests).toBe(2);
    await waitFor(() => expect(target).toBeEnabled());
  });

  it("keeps archived Accounts out of creation and validates signed targets, currency precision and note", async () => {
    const user = userEvent.setup();
    const jpyAccountId = "22222222-2222-4222-8222-222222222226";
    const jpyAccount = {
      currency: "JPY",
      currentBalance: { amount: "0", currency: "JPY" },
      id: jpyAccountId,
      name: "Yen cash",
      nature: "asset",
      openingBalance: { amount: "0", currency: "JPY" },
      status: "active",
      trackingStartDate: "2026-01-01",
    } as const;
    const today = new Date();
    const transactionDate = [
      today.getFullYear(),
      String(today.getMonth() + 1).padStart(2, "0"),
      String(today.getDate()).padStart(2, "0"),
    ].join("-");
    const posted: unknown[] = [];
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([...accounts, jpyAccount]),
      getListFinanceCategoriesMockHandler([...categories]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
      http.get(
        "*/api/finance/ledgers/:ledgerId/accounts/:accountId/balance-adjustment-context",
        ({ params, request }) => {
          const jpy = params.accountId === jpyAccountId;
          return HttpResponse.json({
            account: {
              id: String(params.accountId),
              name: jpy ? "Yen cash" : "Cash",
              status: "active",
            },
            accountNature: "asset",
            derivedComparisonBalance: jpy
              ? { amount: "1000", currency: "JPY" }
              : { amount: "20.00", currency: "USD" },
            transactionDate:
              new URL(request.url).searchParams.get("transactionDate") ??
              transactionDate,
          } satisfies BalanceAdjustmentContextResponse);
        },
      ),
      adjustmentCreateHandler(async ({ request }) => {
        posted.push(await request.json());
        return HttpResponse.json({
          outcome: "noChange",
          transaction: null,
        } satisfies AdjustmentFixtureResult);
      }),
    );
    renderRoute(`/finance/transactions?ledger=${ledger.id}`);
    const trigger = await screen.findByRole(
      "button",
      { name: "记录 Transaction" },
      { timeout: 5_000 },
    );
    await waitFor(() => expect(trigger).toBeEnabled());
    await user.click(trigger);
    await user.click(
      await screen.findByRole("menuitem", { name: "Balance Adjustment" }),
    );
    const dialog = screen.getByRole("dialog", {
      name: "记录 Balance Adjustment",
    });
    const account = within(dialog).getByRole("combobox", { name: "Account" });
    expect(
      within(account).queryByRole("option", { name: /Old wallet/ }),
    ).not.toBeInTheDocument();
    expect(
      within(account).getByRole("option", { name: "Yen cash · JPY" }),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByText(/目标余额指该日期结束时已知的实际/),
    ).toBeVisible();
    const target = await within(dialog).findByRole("textbox", {
      name: "目标余额",
    });
    await waitFor(() => expect(target).toBeEnabled());
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    const record = within(dialog).getByRole("button", {
      name: "记录 Balance Adjustment",
    });
    await user.type(target, "12.345");
    await user.click(record);
    expect(
      within(dialog).getByText("USD 余额最多支持 2 位小数。"),
    ).toBeVisible();
    expect(target).toHaveFocus();
    expect(posted).toEqual([]);

    await user.clear(target);
    await user.selectOptions(account, jpyAccountId);
    expect(await within(dialog).findByText("1,000 JPY")).toBeVisible();
    await user.type(target, "-12.5");
    await user.click(record);
    expect(within(dialog).getByText("JPY 余额不能包含小数位。")).toBeVisible();
    expect(target).toHaveFocus();
    expect(posted).toEqual([]);

    await user.clear(target);
    await user.type(target, "-12");
    fireEvent.change(note, { target: { value: "x".repeat(501) } });
    await user.click(record);
    expect(within(dialog).getByText("备注不能超过 500 个字符。")).toBeVisible();
    expect(note).toHaveFocus();
    expect(posted).toEqual([]);

    fireEvent.change(note, { target: { value: "  Signed target  " } });
    await user.click(record);
    await waitFor(() =>
      expect(posted).toEqual([
        {
          accountId: jpyAccountId,
          expectedAccountNature: "asset",
          expectedDerivedBalance: { amount: "1000", currency: "JPY" },
          note: "Signed target",
          targetBalance: { amount: "-12", currency: "JPY" },
          transactionDate,
        },
      ]),
    );
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "记录 Balance Adjustment" }),
      ).not.toBeInTheDocument(),
    );
  });

  it("blocks Balance Adjustment submission when an Account dependency fails and preserves the draft through retry", async () => {
    const user = userEvent.setup();
    let failAccounts = false;
    let posts = 0;
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      http.get("*/api/finance/ledgers/:ledgerId/accounts", () => {
        if (failAccounts)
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
        return HttpResponse.json(accounts);
      }),
      getListFinanceCategoriesMockHandler([...categories]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
      http.get(
        "*/api/finance/ledgers/:ledgerId/accounts/:accountId/balance-adjustment-context",
        ({ request }) =>
          HttpResponse.json({
            account: { id: accountId, name: "Cash", status: "active" },
            accountNature: "asset",
            derivedComparisonBalance: { amount: "20.00", currency: "USD" },
            transactionDate:
              new URL(request.url).searchParams.get("transactionDate") ?? "",
          } satisfies BalanceAdjustmentContextResponse),
      ),
      adjustmentCreateHandler(() => {
        posts += 1;
        return HttpResponse.json({
          outcome: "noChange",
          transaction: null,
        } satisfies AdjustmentFixtureResult);
      }),
    );
    const { queryClient } = renderRoute(
      `/finance/transactions?ledger=${ledger.id}`,
    );
    const trigger = await screen.findByRole(
      "button",
      { name: "记录 Transaction" },
      { timeout: 5_000 },
    );
    await waitFor(() => expect(trigger).toBeEnabled());
    await user.click(trigger);
    await user.click(
      await screen.findByRole("menuitem", { name: "Balance Adjustment" }),
    );
    const dialog = screen.getByRole("dialog", {
      name: "记录 Balance Adjustment",
    });
    const target = await within(dialog).findByRole("textbox", {
      name: "目标余额",
    });
    await waitFor(() => expect(target).toBeEnabled());
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    const record = within(dialog).getByRole("button", {
      name: "记录 Balance Adjustment",
    });
    await user.type(target, "25.00");
    await user.type(note, "Keep dependency draft");
    expect(within(dialog).getByText("+5.00 USD")).toBeVisible();

    failAccounts = true;
    await act(async () => {
      await queryClient.refetchQueries({
        queryKey: getListFinanceAccountsQueryKey(ledger.id),
        exact: true,
      });
    });
    const retry = await within(dialog).findByRole("button", {
      name: "重试加载Account",
    });
    expect(record).toBeDisabled();
    expect(target).toHaveValue("25.00");
    expect(note).toHaveValue("Keep dependency draft");

    failAccounts = false;
    await user.click(retry);
    await within(dialog).findByText(
      (_, element) => element?.textContent === "Account数据已恢复。",
    );
    await waitFor(() => expect(record).toBeEnabled());
    expect(target).toHaveValue("25.00");
    expect(note).toHaveValue("Keep dependency draft");
    expect(posts).toBe(0);
    await user.click(record);
    await waitFor(() => expect(posts).toBe(1));
  });

  it("keeps the target and note after a failed Account recovery refresh and retries the rejection", async () => {
    const user = userEvent.setup();
    let failAccountRefresh = true;
    let accountReads = 0;
    const submitted: unknown[] = [];
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      http.get("*/api/finance/ledgers/:ledgerId/accounts", () => {
        accountReads += 1;
        if (accountReads > 1 && failAccountRefresh)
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
        return HttpResponse.json(accounts);
      }),
      getListFinanceCategoriesMockHandler([...categories]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
      http.get(
        "*/api/finance/ledgers/:ledgerId/accounts/:accountId/balance-adjustment-context",
        ({ request }) =>
          HttpResponse.json({
            account: { id: accountId, name: "Cash", status: "active" },
            accountNature: "asset",
            derivedComparisonBalance: { amount: "20.00", currency: "USD" },
            transactionDate:
              new URL(request.url).searchParams.get("transactionDate") ?? "",
          } satisfies BalanceAdjustmentContextResponse),
      ),
      adjustmentCreateHandler(async ({ request }) => {
        submitted.push(await request.json());
        if (submitted.length === 1)
          return HttpResponse.json(
            {
              code: "finance_account_archived",
              detail: "Account archived.",
              status: 409,
              title: "Conflict",
              type: "about:blank",
            },
            { status: 409 },
          );
        return HttpResponse.json({
          outcome: "noChange",
          transaction: null,
        } satisfies AdjustmentFixtureResult);
      }),
    );
    renderRoute(`/finance/transactions?ledger=${ledger.id}`);
    const trigger = await screen.findByRole(
      "button",
      { name: "记录 Transaction" },
      { timeout: 5_000 },
    );
    await waitFor(() => expect(trigger).toBeEnabled());
    await user.click(trigger);
    await user.click(
      await screen.findByRole("menuitem", { name: "Balance Adjustment" }),
    );
    const dialog = screen.getByRole("dialog", {
      name: "记录 Balance Adjustment",
    });
    const target = await within(dialog).findByRole("textbox", {
      name: "目标余额",
    });
    await waitFor(() => expect(target).toBeEnabled());
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    await user.type(target, "25.00");
    await user.type(note, "Keep rejected draft");
    await user.click(
      within(dialog).getByRole("button", { name: "记录 Balance Adjustment" }),
    );
    expect(
      await within(dialog).findByText(
        (_, element) =>
          element?.textContent ===
          "请先重试 Account 刷新，再提交此目标余额。所选 Account、目标余额和备注已保留。",
      ),
    ).toBeVisible();
    expect(submitted).toHaveLength(1);
    expect(target).toHaveValue("25.00");
    expect(note).toHaveValue("Keep rejected draft");
    expect(
      within(dialog).getByRole("button", { name: "记录 Balance Adjustment" }),
    ).toBeDisabled();
    failAccountRefresh = false;
    await user.click(
      within(dialog).getByRole("button", { name: "重试 Account 刷新" }),
    );
    await waitFor(() =>
      expect(
        within(dialog).getByRole("button", {
          name: "记录 Balance Adjustment",
        }),
      ).toBeEnabled(),
    );
    expect(target).toHaveValue("25.00");
    expect(note).toHaveValue("Keep rejected draft");
    await user.click(
      within(dialog).getByRole("button", { name: "记录 Balance Adjustment" }),
    );
    await waitFor(() => expect(submitted).toHaveLength(2));
    expect(submitted[1]).toEqual(submitted[0]);
  });

  it("uses the latest context after conflict recovery and blocks stale preview during a later refresh", async () => {
    const user = userEvent.setup();
    const today = new Date();
    const transactionDate = [
      today.getFullYear(),
      String(today.getMonth() + 1).padStart(2, "0"),
      String(today.getDate()).padStart(2, "0"),
    ].join("-");
    let contextReads = 0;
    let backgroundStarted = false;
    let releaseBackground!: () => void;
    const backgroundGate = new Promise<void>((resolve) => {
      releaseBackground = resolve;
    });
    const posted: unknown[] = [];
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([...accounts]),
      getListFinanceCategoriesMockHandler([...categories]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
      http.get(
        "*/api/finance/ledgers/:ledgerId/accounts/:accountId/balance-adjustment-context",
        async ({ request }) => {
          contextReads += 1;
          const amount =
            contextReads === 1
              ? "20.00"
              : contextReads === 2
                ? "24.00"
                : "26.00";
          if (contextReads >= 3) {
            backgroundStarted = true;
            await backgroundGate;
          }
          return HttpResponse.json({
            account: { id: accountId, name: "Cash", status: "active" },
            accountNature: contextReads >= 3 ? "liability" : "asset",
            derivedComparisonBalance: { amount, currency: "USD" },
            transactionDate:
              new URL(request.url).searchParams.get("transactionDate") ?? "",
          } satisfies BalanceAdjustmentContextResponse);
        },
      ),
      adjustmentCreateHandler(async ({ request }) => {
        posted.push(await request.json());
        if (posted.length === 1)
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
          outcome: "noChange",
          transaction: null,
        } satisfies AdjustmentFixtureResult);
      }),
    );
    const { queryClient } = renderRoute(
      `/finance/transactions?ledger=${ledger.id}`,
    );
    const trigger = await screen.findByRole(
      "button",
      { name: "记录 Transaction" },
      { timeout: 5_000 },
    );
    await waitFor(() => expect(trigger).toBeEnabled());
    await user.click(trigger);
    await user.click(
      await screen.findByRole("menuitem", { name: "Balance Adjustment" }),
    );
    const dialog = screen.getByRole("dialog", {
      name: "记录 Balance Adjustment",
    });
    const target = await within(dialog).findByRole("textbox", {
      name: "目标余额",
    });
    await waitFor(() => expect(target).toBeEnabled());
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    const submit = within(dialog).getByRole("button", {
      name: "记录 Balance Adjustment",
    });
    await user.type(target, "25.00");
    await user.type(note, "Keep reconciliation note");
    await user.click(submit);
    await waitFor(() => expect(posted).toHaveLength(1));
    expect(await within(dialog).findByText("24.00 USD")).toBeVisible();
    expect(within(dialog).getByText("+1.00 USD")).toBeVisible();
    expect(target).toHaveValue("25.00");
    expect(note).toHaveValue("Keep reconciliation note");
    await waitFor(() => expect(target).toHaveFocus());
    expect(contextReads).toBe(2);

    note.focus();
    expect(note).toHaveFocus();
    act(() => {
      void queryClient.refetchQueries({
        queryKey: getGetBalanceAdjustmentContextQueryKey(ledger.id, accountId, {
          transactionDate,
        }),
        exact: true,
      });
    });
    await waitFor(() => expect(backgroundStarted).toBe(true));
    expect(within(dialog).queryByText("+1.00 USD")).not.toBeInTheDocument();
    expect(target).toBeDisabled();
    expect(submit).toBeDisabled();
    expect(target).toHaveValue("25.00");
    expect(note).toHaveValue("Keep reconciliation note");
    expect(note).toHaveFocus();
    expect(
      within(dialog).getByRole("status", {
        name: "正在加载 Balance Adjustment 上下文",
      }),
    ).toBeVisible();
    await act(async () => {
      releaseBackground();
      await Promise.resolve();
    });
    expect(await within(dialog).findByText("26.00 USD")).toBeVisible();
    expect(within(dialog).getByText("负债")).toBeVisible();
    expect(
      within(dialog).getByText("推导比较余额已从 20.00 USD 变为 26.00 USD。"),
    ).toBeVisible();
    expect(within(dialog).getByText(/性质已从资产变为负债/)).toBeVisible();
    expect(within(dialog).getByText("-1.00 USD")).toBeVisible();
    await waitFor(() => expect(target).toBeEnabled());
    expect(submit).toBeEnabled();
    expect(note).toHaveFocus();
    await user.click(submit);
    await waitFor(() => expect(posted).toHaveLength(2));
    expect(posted[0]).toMatchObject({
      expectedAccountNature: "asset",
      expectedDerivedBalance: { amount: "20.00", currency: "USD" },
      note: "Keep reconciliation note",
      targetBalance: { amount: "25.00", currency: "USD" },
    });
    expect(posted[1]).toMatchObject({
      expectedAccountNature: "liability",
      expectedDerivedBalance: { amount: "26.00", currency: "USD" },
      note: "Keep reconciliation note",
      targetBalance: { amount: "25.00", currency: "USD" },
    });
  });

  it("blocks stale preview after a later conflict context refresh fails and recovers through retry", async () => {
    const user = userEvent.setup();
    const today = new Date();
    const transactionDate = [
      today.getFullYear(),
      String(today.getMonth() + 1).padStart(2, "0"),
      String(today.getDate()).padStart(2, "0"),
    ].join("-");
    let contextReads = 0;
    const posted: unknown[] = [];
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([...accounts]),
      getListFinanceCategoriesMockHandler([...categories]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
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
          const amount =
            contextReads === 1
              ? "20.00"
              : contextReads === 2
                ? "24.00"
                : "26.00";
          return HttpResponse.json({
            account: { id: accountId, name: "Cash", status: "active" },
            accountNature: "asset",
            derivedComparisonBalance: { amount, currency: "USD" },
            transactionDate:
              new URL(request.url).searchParams.get("transactionDate") ?? "",
          } satisfies BalanceAdjustmentContextResponse);
        },
      ),
      adjustmentCreateHandler(async ({ request }) => {
        posted.push(await request.json());
        if (posted.length === 1)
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
          outcome: "noChange",
          transaction: null,
        } satisfies AdjustmentFixtureResult);
      }),
    );
    const { queryClient } = renderRoute(
      `/finance/transactions?ledger=${ledger.id}`,
    );
    const trigger = await screen.findByRole(
      "button",
      { name: "记录 Transaction" },
      { timeout: 5_000 },
    );
    await waitFor(() => expect(trigger).toBeEnabled());
    await user.click(trigger);
    await user.click(
      await screen.findByRole("menuitem", { name: "Balance Adjustment" }),
    );
    const dialog = screen.getByRole("dialog", {
      name: "记录 Balance Adjustment",
    });
    const target = await within(dialog).findByRole("textbox", {
      name: "目标余额",
    });
    await waitFor(() => expect(target).toBeEnabled());
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    const submit = within(dialog).getByRole("button", {
      name: "记录 Balance Adjustment",
    });
    await user.type(target, "25.00");
    await user.type(note, "Keep failed refresh draft");
    await user.click(submit);
    await waitFor(() => expect(posted).toHaveLength(1));
    expect(await within(dialog).findByText("24.00 USD")).toBeVisible();
    expect(within(dialog).getByText("+1.00 USD")).toBeVisible();
    expect(contextReads).toBe(2);

    await act(async () => {
      await queryClient.refetchQueries({
        queryKey: getGetBalanceAdjustmentContextQueryKey(ledger.id, accountId, {
          transactionDate,
        }),
        exact: true,
      });
    });
    expect(await within(dialog).findByText("无法加载调整上下文")).toBeVisible();
    expect(within(dialog).queryByText("+1.00 USD")).not.toBeInTheDocument();
    expect(target).toBeDisabled();
    expect(submit).toBeDisabled();
    expect(target).toHaveValue("25.00");
    expect(note).toHaveValue("Keep failed refresh draft");
    expect(contextReads).toBe(3);
    expect(posted).toHaveLength(1);

    await user.click(
      within(dialog).getByRole("button", { name: "重试上下文" }),
    );
    expect(await within(dialog).findByText("26.00 USD")).toBeVisible();
    expect(within(dialog).getByText("-1.00 USD")).toBeVisible();
    expect(
      within(dialog).getByText("推导比较余额已从 20.00 USD 变为 26.00 USD。"),
    ).toBeVisible();
    await waitFor(() => expect(target).toBeEnabled());
    expect(submit).toBeEnabled();
    expect(contextReads).toBe(4);
    expect(posted).toHaveLength(1);
    await user.click(submit);
    await waitFor(() => expect(posted).toHaveLength(2));
    expect(posted[1]).toMatchObject({
      expectedDerivedBalance: { amount: "26.00", currency: "USD" },
      targetBalance: { amount: "25.00", currency: "USD" },
      note: "Keep failed refresh draft",
    });
  });

  it("moves focus to conflict retry on refresh failures and to the target after retry success", async () => {
    const user = userEvent.setup();
    let releaseRetry!: () => void;
    const retryGate = new Promise<void>((resolve) => {
      releaseRetry = resolve;
    });
    let contextReads = 0;
    const posted: unknown[] = [];
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([...accounts]),
      getListFinanceCategoriesMockHandler([...categories]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
      http.get(
        "*/api/finance/ledgers/:ledgerId/accounts/:accountId/balance-adjustment-context",
        async ({ request }) => {
          contextReads += 1;
          if (contextReads === 2 || contextReads === 3)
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
          if (contextReads === 4) await retryGate;
          const amount = contextReads === 1 ? "20.00" : "24.00";
          return HttpResponse.json({
            account: { id: accountId, name: "Cash", status: "active" },
            accountNature: "asset",
            derivedComparisonBalance: { amount, currency: "USD" },
            transactionDate:
              new URL(request.url).searchParams.get("transactionDate") ?? "",
          } satisfies BalanceAdjustmentContextResponse);
        },
      ),
      adjustmentCreateHandler(async ({ request }) => {
        posted.push(await request.json());
        if (posted.length === 1)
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
          outcome: "noChange",
          transaction: null,
        } satisfies AdjustmentFixtureResult);
      }),
    );
    renderRoute(`/finance/transactions?ledger=${ledger.id}`);
    const trigger = await screen.findByRole(
      "button",
      { name: "记录 Transaction" },
      { timeout: 5_000 },
    );
    await waitFor(() => expect(trigger).toBeEnabled());
    await user.click(trigger);
    await user.click(
      await screen.findByRole("menuitem", { name: "Balance Adjustment" }),
    );
    const dialog = screen.getByRole("dialog", {
      name: "记录 Balance Adjustment",
    });
    const target = await within(dialog).findByRole("textbox", {
      name: "目标余额",
    });
    await waitFor(() => expect(target).toBeEnabled());
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    const submit = within(dialog).getByRole("button", {
      name: "记录 Balance Adjustment",
    });
    await user.type(target, "25.00");
    await user.type(note, "Keep focus draft");
    await user.click(submit);
    expect(await within(dialog).findByText("后端上下文刷新失败")).toBeVisible();
    const firstRetry = within(dialog).getByRole("button", {
      name: "重试上下文刷新",
    });
    await waitFor(() => expect(firstRetry).toHaveFocus());
    expect(target).toBeDisabled();
    expect(target).toHaveValue("25.00");
    expect(note).toHaveValue("Keep focus draft");
    expect(contextReads).toBe(2);

    await user.click(firstRetry);
    await waitFor(() => expect(contextReads).toBe(3));
    const secondRetry = await within(dialog).findByRole("button", {
      name: "重试上下文刷新",
    });
    await waitFor(() => expect(secondRetry).toHaveFocus());
    expect(target).toBeDisabled();
    expect(target).toHaveValue("25.00");
    expect(note).toHaveValue("Keep focus draft");

    await user.click(secondRetry);
    expect(
      await within(dialog).findByRole("status", {
        name: "正在刷新 Balance Adjustment 上下文",
      }),
    ).toBeVisible();
    expect(target).toBeDisabled();
    expect(target).not.toHaveFocus();
    expect(contextReads).toBe(4);
    await act(async () => {
      releaseRetry();
      await Promise.resolve();
    });
    expect(await within(dialog).findByText("24.00 USD")).toBeVisible();
    await waitFor(() => expect(target).toBeEnabled());
    await waitFor(() => expect(target).toHaveFocus());
    expect(target).toHaveValue("25.00");
    expect(note).toHaveValue("Keep focus draft");
    expect(within(dialog).getByText("+1.00 USD")).toBeVisible();
    await user.click(submit);
    await waitFor(() => expect(posted).toHaveLength(2));
    expect(posted[1]).toMatchObject({
      expectedDerivedBalance: { amount: "24.00", currency: "USD" },
      targetBalance: { amount: "25.00", currency: "USD" },
      note: "Keep focus draft",
    });
  });

  it("clears the target and requires confirmation when a passive refresh changes the selected Account currency", async () => {
    const user = userEvent.setup();
    let accountCurrency: "CNY" | "USD" = "USD";
    const posted: unknown[] = [];
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      http.get("*/api/finance/ledgers/:ledgerId/accounts", () =>
        HttpResponse.json([
          { ...accounts[0], currency: accountCurrency },
          accounts[1],
        ]),
      ),
      getListFinanceCategoriesMockHandler([...categories]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
      http.get(
        "*/api/finance/ledgers/:ledgerId/accounts/:accountId/balance-adjustment-context",
        ({ request }) =>
          HttpResponse.json({
            account: { id: accountId, name: "Cash", status: "active" },
            accountNature: "asset",
            derivedComparisonBalance: {
              amount: accountCurrency === "CNY" ? "100.00" : "20.00",
              currency: accountCurrency,
            },
            transactionDate:
              new URL(request.url).searchParams.get("transactionDate") ?? "",
          } satisfies BalanceAdjustmentContextResponse),
      ),
      adjustmentCreateHandler(async ({ request }) => {
        posted.push(await request.json());
        return HttpResponse.json({
          outcome: "noChange",
          transaction: null,
        } satisfies AdjustmentFixtureResult);
      }),
    );
    const { queryClient } = renderRoute(
      `/finance/transactions?ledger=${ledger.id}`,
    );
    const trigger = await screen.findByRole(
      "button",
      { name: "记录 Transaction" },
      { timeout: 5_000 },
    );
    await waitFor(() => expect(trigger).toBeEnabled());
    await user.click(trigger);
    await user.click(
      await screen.findByRole("menuitem", { name: "Balance Adjustment" }),
    );
    const dialog = screen.getByRole("dialog", {
      name: "记录 Balance Adjustment",
    });
    const target = await within(dialog).findByRole("textbox", {
      name: "目标余额",
    });
    await waitFor(() => expect(target).toBeEnabled());
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    const submit = within(dialog).getByRole("button", {
      name: "记录 Balance Adjustment",
    });
    await user.type(target, "30.00");
    await user.type(note, "Keep currency drift");
    expect(within(dialog).getByText("+10.00 USD")).toBeVisible();

    accountCurrency = "CNY";
    await act(async () => {
      await queryClient.refetchQueries({
        queryKey: getListFinanceAccountsQueryKey(ledger.id),
        exact: true,
      });
    });
    expect(await within(dialog).findByText(/币种已变化/)).toBeVisible();
    expect(within(dialog).getByText(/旧目标金额已清空/)).toBeVisible();
    expect(target).toHaveValue("");
    expect(target).toBeDisabled();
    expect(within(dialog).queryByText("+10.00 USD")).not.toBeInTheDocument();
    expect(note).toHaveValue("Keep currency drift");
    expect(submit).toBeDisabled();
    expect(posted).toEqual([]);

    await user.click(
      within(dialog).getByRole("button", {
        name: "确认刷新后的 Account 币种",
      }),
    );
    expect(await within(dialog).findByText("100.00 CNY")).toBeVisible();
    await waitFor(() => expect(target).toBeEnabled());
    expect(target).toHaveValue("");
    expect(note).toHaveValue("Keep currency drift");
    expect(within(dialog).queryByText("+10.00 USD")).not.toBeInTheDocument();
    await user.type(target, "150.00");
    expect(within(dialog).getByText("+50.00 CNY")).toBeVisible();
    await user.click(submit);
    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toMatchObject({
      accountId,
      expectedAccountNature: "asset",
      expectedDerivedBalance: { amount: "100.00", currency: "CNY" },
      note: "Keep currency drift",
      targetBalance: { amount: "150.00", currency: "CNY" },
    });
  });

  it.each(["archived", "missing"] as const)(
    "blocks creation and shows the Account error when the selected reference becomes passively %s",
    async (mode) => {
      const user = userEvent.setup();
      let inactive = false;
      server.use(
        getListFinanceLedgersMockHandler([ledger]),
        http.get("*/api/finance/ledgers/:ledgerId/accounts", () =>
          HttpResponse.json(
            inactive
              ? mode === "archived"
                ? [{ ...accounts[0], status: "archived" }, accounts[1]]
                : [accounts[1]]
              : [...accounts],
          ),
        ),
        getListFinanceCategoriesMockHandler([...categories]),
        getListFinanceCurrenciesMockHandler([...currencies]),
        getListFinanceTransactionsMockHandler(history),
        http.get(
          "*/api/finance/ledgers/:ledgerId/accounts/:accountId/balance-adjustment-context",
          ({ request }) =>
            HttpResponse.json({
              account: { id: accountId, name: "Cash", status: "active" },
              accountNature: "asset",
              derivedComparisonBalance: { amount: "20.00", currency: "USD" },
              transactionDate:
                new URL(request.url).searchParams.get("transactionDate") ?? "",
            } satisfies BalanceAdjustmentContextResponse),
        ),
      );
      const { queryClient } = renderRoute(
        `/finance/transactions?ledger=${ledger.id}`,
      );
      const trigger = await screen.findByRole(
        "button",
        { name: "记录 Transaction" },
        { timeout: 5_000 },
      );
      await waitFor(() => expect(trigger).toBeEnabled());
      await user.click(trigger);
      await user.click(
        await screen.findByRole("menuitem", { name: "Balance Adjustment" }),
      );
      const dialog = screen.getByRole("dialog", {
        name: "记录 Balance Adjustment",
      });
      const target = await within(dialog).findByRole("textbox", {
        name: "目标余额",
      });
      await waitFor(() => expect(target).toBeEnabled());
      const note = within(dialog).getByRole("textbox", { name: "备注" });
      const submit = within(dialog).getByRole("button", {
        name: "记录 Balance Adjustment",
      });
      await user.type(target, "25.00");
      await user.type(note, "Keep account drift");
      expect(within(dialog).getByText("+5.00 USD")).toBeVisible();

      inactive = true;
      await act(async () => {
        await queryClient.refetchQueries({
          queryKey: getListFinanceAccountsQueryKey(ledger.id),
          exact: true,
        });
      });
      const expectedError =
        mode === "archived"
          ? "所选 Account Cash 已归档。请选择其他启用的 Account；目标余额和备注已保留。"
          : "所选 Account Cash 已不可用。请选择其他启用的 Account；目标余额和备注已保留。";
      expect(
        await within(dialog).findByText(
          (_, element) =>
            element?.getAttribute("data-slot") === "field-error" &&
            element.textContent === expectedError,
        ),
      ).toBeVisible();
      expect(target).toBeDisabled();
      expect(target).toHaveValue("25.00");
      expect(note).toHaveValue("Keep account drift");
      expect(within(dialog).queryByText("20.00 USD")).not.toBeInTheDocument();
      expect(within(dialog).queryByText("+5.00 USD")).not.toBeInTheDocument();
      expect(submit).toBeDisabled();
      expect(
        within(dialog).getByRole("option", { name: /（不可用）/ }),
      ).toBeDisabled();
    },
  );

  it("keeps the Account error when confirming simultaneous archived currency drift during creation", async () => {
    const user = userEvent.setup();
    let archivedAndChanged = false;
    const posted: unknown[] = [];
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      http.get("*/api/finance/ledgers/:ledgerId/accounts", () =>
        HttpResponse.json(
          archivedAndChanged
            ? [
                { ...accounts[0], currency: "CNY", status: "archived" },
                accounts[1],
              ]
            : [...accounts],
        ),
      ),
      getListFinanceCategoriesMockHandler([...categories]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
      http.get(
        "*/api/finance/ledgers/:ledgerId/accounts/:accountId/balance-adjustment-context",
        ({ request }) =>
          HttpResponse.json({
            account: { id: accountId, name: "Cash", status: "active" },
            accountNature: "asset",
            derivedComparisonBalance: { amount: "20.00", currency: "USD" },
            transactionDate:
              new URL(request.url).searchParams.get("transactionDate") ?? "",
          } satisfies BalanceAdjustmentContextResponse),
      ),
      adjustmentCreateHandler(async ({ request }) => {
        posted.push(await request.json());
        return HttpResponse.json({
          outcome: "noChange",
          transaction: null,
        } satisfies AdjustmentFixtureResult);
      }),
    );
    const { queryClient } = renderRoute(
      `/finance/transactions?ledger=${ledger.id}`,
    );
    const trigger = await screen.findByRole(
      "button",
      { name: "记录 Transaction" },
      { timeout: 5_000 },
    );
    await waitFor(() => expect(trigger).toBeEnabled());
    await user.click(trigger);
    await user.click(
      await screen.findByRole("menuitem", { name: "Balance Adjustment" }),
    );
    const dialog = screen.getByRole("dialog", {
      name: "记录 Balance Adjustment",
    });
    const target = await within(dialog).findByRole("textbox", {
      name: "目标余额",
    });
    await waitFor(() => expect(target).toBeEnabled());
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    const submit = within(dialog).getByRole("button", {
      name: "记录 Balance Adjustment",
    });
    await user.type(target, "30.00");
    await user.type(note, "Keep combined drift");
    expect(within(dialog).getByText("+10.00 USD")).toBeVisible();

    archivedAndChanged = true;
    await act(async () => {
      await queryClient.refetchQueries({
        queryKey: getListFinanceAccountsQueryKey(ledger.id),
        exact: true,
      });
    });
    const expectedError =
      "所选 Account Cash 已归档。请选择其他启用的 Account；目标余额和备注已保留。";
    const accountError = () =>
      within(dialog).getByText(
        (_, element) =>
          element?.getAttribute("data-slot") === "field-error" &&
          element.textContent === expectedError,
      );
    expect(await within(dialog).findByText(/币种已变化/)).toBeVisible();
    expect(accountError()).toBeVisible();
    const accountSelect = within(dialog).getByRole("combobox", {
      name: "Account",
    });
    expect(accountSelect).toHaveAttribute("aria-invalid", "true");
    expect(target).toHaveValue("");
    expect(target).toBeDisabled();
    expect(within(dialog).queryByText("+10.00 USD")).not.toBeInTheDocument();
    expect(note).toHaveValue("Keep combined drift");
    expect(submit).toBeDisabled();

    await user.click(
      within(dialog).getByRole("button", {
        name: "确认刷新后的 Account 币种",
      }),
    );
    expect(within(dialog).queryByText(/币种已变化/)).not.toBeInTheDocument();
    expect(accountError()).toBeVisible();
    expect(accountSelect).toHaveAttribute("aria-invalid", "true");
    expect(target).toHaveValue("");
    expect(target).toBeDisabled();
    expect(note).toHaveValue("Keep combined drift");
    expect(submit).toBeDisabled();
    expect(posted).toEqual([]);
  });

  it("cancels an in-flight pre-conflict context refresh and uses the post-conflict response", async () => {
    const user = userEvent.setup();
    const today = new Date();
    const transactionDate = [
      today.getFullYear(),
      String(today.getMonth() + 1).padStart(2, "0"),
      String(today.getDate()).padStart(2, "0"),
    ].join("-");
    let contextReads = 0;
    let releaseStale!: () => void;
    const staleGate = new Promise<void>((resolve) => {
      releaseStale = resolve;
    });
    let releasePost!: () => void;
    const postGate = new Promise<void>((resolve) => {
      releasePost = resolve;
    });
    const posted: unknown[] = [];
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([...accounts]),
      getListFinanceCategoriesMockHandler([...categories]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
      http.get(
        "*/api/finance/ledgers/:ledgerId/accounts/:accountId/balance-adjustment-context",
        async ({ request }) => {
          contextReads += 1;
          const read = contextReads;
          if (read === 2) await staleGate;
          const amount = read <= 2 ? "20.00" : "24.00";
          return HttpResponse.json({
            account: { id: accountId, name: "Cash", status: "active" },
            accountNature: "asset",
            derivedComparisonBalance: { amount, currency: "USD" },
            transactionDate:
              new URL(request.url).searchParams.get("transactionDate") ?? "",
          } satisfies BalanceAdjustmentContextResponse);
        },
      ),
      adjustmentCreateHandler(async ({ request }) => {
        posted.push(await request.json());
        if (posted.length === 1) {
          await postGate;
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
        }
        return HttpResponse.json({
          outcome: "noChange",
          transaction: null,
        } satisfies AdjustmentFixtureResult);
      }),
    );
    const { queryClient } = renderRoute(
      `/finance/transactions?ledger=${ledger.id}`,
    );
    const trigger = await screen.findByRole(
      "button",
      { name: "记录 Transaction" },
      { timeout: 5_000 },
    );
    await waitFor(() => expect(trigger).toBeEnabled());
    await user.click(trigger);
    await user.click(
      await screen.findByRole("menuitem", { name: "Balance Adjustment" }),
    );
    const dialog = screen.getByRole("dialog", {
      name: "记录 Balance Adjustment",
    });
    const target = await within(dialog).findByRole("textbox", {
      name: "目标余额",
    });
    await waitFor(() => expect(target).toBeEnabled());
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    const submit = within(dialog).getByRole("button", {
      name: "记录 Balance Adjustment",
    });
    await user.type(target, "25.00");
    await user.type(note, "Resolve stale fetch");
    await user.click(submit);
    await waitFor(() => expect(posted).toHaveLength(1));

    act(() => {
      void queryClient
        .refetchQueries({
          queryKey: getGetBalanceAdjustmentContextQueryKey(
            ledger.id,
            accountId,
            { transactionDate },
          ),
          exact: true,
        })
        .catch(() => undefined);
    });
    await waitFor(() => expect(contextReads).toBe(2));
    expect(target).toBeDisabled();
    expect(within(dialog).queryByText("+5.00 USD")).not.toBeInTheDocument();

    await act(async () => {
      releasePost();
      await Promise.resolve();
    });
    expect(await within(dialog).findByText("24.00 USD")).toBeVisible();
    expect(
      within(dialog).getByText("推导比较余额已从 20.00 USD 变为 24.00 USD。"),
    ).toBeVisible();
    expect(within(dialog).getByText("+1.00 USD")).toBeVisible();
    await waitFor(() => expect(target).toBeEnabled());
    expect(target).toHaveValue("25.00");
    expect(note).toHaveValue("Resolve stale fetch");
    expect(contextReads).toBeGreaterThanOrEqual(3);

    await act(async () => {
      releaseStale();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(within(dialog).getByText("24.00 USD")).toBeVisible();
    expect(within(dialog).queryByText("20.00 USD")).not.toBeInTheDocument();
    expect(within(dialog).getByText("+1.00 USD")).toBeVisible();
    await user.click(submit);
    await waitFor(() => expect(posted).toHaveLength(2));
    expect(posted[1]).toMatchObject({
      expectedDerivedBalance: { amount: "24.00", currency: "USD" },
      targetBalance: { amount: "25.00", currency: "USD" },
      note: "Resolve stale fetch",
    });
  });

  it("clears the target and blocks resubmission when conflict recovery returns another currency", async () => {
    const user = userEvent.setup();
    let contextReads = 0;
    const posted: unknown[] = [];
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([...accounts]),
      getListFinanceCategoriesMockHandler([...categories]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
      http.get(
        "*/api/finance/ledgers/:ledgerId/accounts/:accountId/balance-adjustment-context",
        ({ request }) => {
          contextReads += 1;
          const mismatch = contextReads === 2;
          return HttpResponse.json({
            account: { id: accountId, name: "Cash", status: "active" },
            accountNature: "asset",
            derivedComparisonBalance: mismatch
              ? { amount: "100.00", currency: "CNY" }
              : {
                  amount: contextReads === 1 ? "20.00" : "24.00",
                  currency: "USD",
                },
            transactionDate:
              new URL(request.url).searchParams.get("transactionDate") ?? "",
          } satisfies BalanceAdjustmentContextResponse);
        },
      ),
      adjustmentCreateHandler(async ({ request }) => {
        posted.push(await request.json());
        if (posted.length === 1)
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
          outcome: "noChange",
          transaction: null,
        } satisfies AdjustmentFixtureResult);
      }),
    );
    renderRoute(`/finance/transactions?ledger=${ledger.id}`);
    const trigger = await screen.findByRole(
      "button",
      { name: "记录 Transaction" },
      { timeout: 5_000 },
    );
    await waitFor(() => expect(trigger).toBeEnabled());
    await user.click(trigger);
    await user.click(
      await screen.findByRole("menuitem", { name: "Balance Adjustment" }),
    );
    const dialog = screen.getByRole("dialog", {
      name: "记录 Balance Adjustment",
    });
    const target = await within(dialog).findByRole("textbox", {
      name: "目标余额",
    });
    await waitFor(() => expect(target).toBeEnabled());
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    const submit = within(dialog).getByRole("button", {
      name: "记录 Balance Adjustment",
    });
    await user.type(target, "30.00");
    await user.type(note, "Keep mismatch");
    await user.click(submit);
    expect(await within(dialog).findByText("推导余额币种不一致")).toBeVisible();
    expect(within(dialog).getByText(/旧目标金额已清空/)).toBeVisible();
    expect(target).toHaveValue("");
    expect(target).toBeDisabled();
    expect(within(dialog).queryByText("+10.00 USD")).not.toBeInTheDocument();
    expect(note).toHaveValue("Keep mismatch");
    expect(submit).toBeDisabled();
    expect(posted).toHaveLength(1);
    expect(contextReads).toBe(2);

    await user.click(
      within(dialog).getByRole("button", { name: "重试上下文" }),
    );
    expect(await within(dialog).findByText("24.00 USD")).toBeVisible();
    await waitFor(() => expect(target).toBeEnabled());
    expect(target).toHaveValue("");
    expect(note).toHaveValue("Keep mismatch");
    await user.type(target, "25.00");
    expect(within(dialog).getByText("+1.00 USD")).toBeVisible();
    await user.click(submit);
    await waitFor(() => expect(posted).toHaveLength(2));
    expect(posted[1]).toMatchObject({
      expectedDerivedBalance: { amount: "24.00", currency: "USD" },
      targetBalance: { amount: "25.00", currency: "USD" },
      note: "Keep mismatch",
    });
  });

  it("keeps a Balance Adjustment pending across route remount", async () => {
    const user = userEvent.setup();
    const today = new Date();
    const transactionDate = [
      today.getFullYear(),
      String(today.getMonth() + 1).padStart(2, "0"),
      String(today.getDate()).padStart(2, "0"),
    ].join("-");
    let releaseRequest!: () => void;
    const requestGate = new Promise<void>((resolve) => {
      releaseRequest = resolve;
    });
    let requests = 0;
    let created = false;
    const adjustment = {
      account: { id: accountId, name: "Cash", status: "active" },
      correctionDelta: { amount: "1.00", currency: "USD" },
      id: "99999999-9999-4999-8999-999999999990",
      kind: "balanceAdjustment",
      ledgerId: ledger.id,
      note: null,
      transactionDate,
    } satisfies TransactionHistoryPageResponse["items"][number];
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([...accounts]),
      getListFinanceCategoriesMockHandler([...categories]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(() => ({
        items: created ? [adjustment, ...history.items] : history.items,
        nextCursor: null,
      })),
      http.get(
        "*/api/finance/ledgers/:ledgerId/accounts/:accountId/balance-adjustment-context",
        ({ request }) =>
          HttpResponse.json({
            account: adjustment.account,
            accountNature: "asset",
            derivedComparisonBalance: { amount: "20.00", currency: "USD" },
            transactionDate: new URL(request.url).searchParams.get(
              "transactionDate",
            ),
          }),
      ),
      adjustmentCreateHandler(async () => {
        requests += 1;
        await requestGate;
        created = true;
        return HttpResponse.json({
          outcome: "created",
          transaction: adjustment,
        } satisfies AdjustmentFixtureResult);
      }),
    );
    const { router } = renderRoute(`/finance/transactions?ledger=${ledger.id}`);

    const trigger = await screen.findByRole("button", {
      name: "记录 Transaction",
    });
    await waitFor(() => expect(trigger).toBeEnabled());
    await user.click(trigger);
    await user.click(
      await screen.findByRole("menuitem", { name: "Balance Adjustment" }),
    );
    const dialog = screen.getByRole("dialog", {
      name: "记录 Balance Adjustment",
    });
    const target = await within(dialog).findByRole("textbox", {
      name: "目标余额",
    });
    await user.type(target, "21.00");
    await user.click(
      within(dialog).getByRole("button", { name: "记录 Balance Adjustment" }),
    );

    expect(
      await within(dialog).findByRole("button", {
        name: "正在记录 Balance Adjustment…",
      }),
    ).toBeDisabled();
    expect(within(dialog).getByRole("button", { name: "取消" })).toBeDisabled();
    await user.keyboard("{Escape}");
    expect(dialog).toBeVisible();
    await waitFor(() => expect(requests).toBe(1));

    await act(async () => {
      await router.navigate(`/finance/accounts?ledger=${ledger.id}`);
    });
    await screen.findByRole("heading", { level: 1, name: "Accounts" });
    await act(async () => {
      await router.navigate(`/finance/transactions?ledger=${ledger.id}`);
    });
    await screen.findByRole("heading", { level: 1, name: "Transactions" });
    const remountedTrigger = await screen.findByRole("button", {
      name: "记录 Transaction",
    });
    expect(remountedTrigger).toBeDisabled();
    await waitFor(() => expect(requests).toBe(1));

    releaseRequest();
    await waitFor(() => expect(remountedTrigger).toBeEnabled());
    await waitFor(() => expect(requests).toBe(1));
    expect(
      await findHistoryRow("balanceAdjustment", transactionDate),
    ).toHaveTextContent("+1.00 USD");
  });
});
