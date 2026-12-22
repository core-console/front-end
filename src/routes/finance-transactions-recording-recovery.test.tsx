import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw/http";
import { beforeEach, describe, expect, it } from "vitest";

import {
  getGetCurrentUserMockHandler,
  getListFinanceAccountsMockHandler,
  getListFinanceCategoriesMockHandler,
  getListFinanceCurrenciesMockHandler,
  getListFinanceLedgersMockHandler,
  getListFinanceTransactionsMockHandler,
} from "@/api/generated/core-console.msw";
import { TransactionHistoryPageResponse } from "@/api/generated/schemas";
import { server } from "@/mocks/server";
import { renderRoute } from "@/test/render";
import { submissionTestUser } from "@/test/submission-fixtures";
import { transactionCreateHandler } from "@/test/transaction-handlers";
import {
  ledger,
  accountId,
  duplicateAccountId,
  activeCategoryId,
  duplicateCategoryId,
  accounts,
  categories,
  currencies,
  history,
} from "@/test/transactions";

beforeEach(() => server.use(getGetCurrentUserMockHandler(submissionTestUser)));

describe("Finance Transactions destination", () => {
  it("preserves the draft and requires explicit correction after a Category is archived", async () => {
    const user = userEvent.setup();
    let categoryArchived = false;
    let requests = 0;
    const recoveredExpense = {
      account: { id: accountId, name: "Cash", status: "active" },
      categoryAllocations: [
        {
          amount: { amount: "42.00", currency: "USD" },
          category: null,
        },
      ],
      economicAmount: { amount: "42.00", currency: "USD" },
      id: "99999999-9999-4999-8999-999999999997",
      kind: "expense",
      ledgerId: ledger.id,
      note: "Preserve this draft",
      transactionDate: "2027-03-04",
    } satisfies TransactionHistoryPageResponse["items"][number];
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([...accounts]),
      getListFinanceCategoriesMockHandler(() =>
        categoryArchived
          ? [
              { id: activeCategoryId, name: "Groceries", status: "archived" },
              {
                id: duplicateCategoryId,
                name: "Groceries",
                status: "active",
              },
              categories[1],
            ]
          : [
              categories[0],
              {
                id: duplicateCategoryId,
                name: "Groceries",
                status: "active",
              },
              categories[1],
            ],
      ),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
      transactionCreateHandler(async () => {
        requests += 1;
        if (requests === 1) {
          categoryArchived = true;
          return HttpResponse.json(
            {
              code: "finance_category_archived",
              detail: "Category is archived.",
              status: 409,
              title: "Conflict",
              type: "about:blank",
            },
            { status: 409 },
          );
        }
        return HttpResponse.json(recoveredExpense, { status: 201 });
      }),
    );
    renderRoute(`/finance/transactions?ledger=${ledger.id}`);

    const trigger = await screen.findByRole("button", {
      name: "记录 Transaction",
    });
    await waitFor(() => expect(trigger).toBeEnabled());
    await user.click(trigger);
    await user.click(await screen.findByRole("menuitem", { name: "支出" }));
    const dialog = screen.getByRole("dialog", { name: "记录支出" });
    await user.type(
      within(dialog).getByRole("textbox", { name: "金额" }),
      "42.00",
    );
    const category = within(dialog).getByRole("combobox", {
      name: "Category",
    });
    await user.selectOptions(category, activeCategoryId);
    const date = within(dialog).getByLabelText("Transaction 日期");
    await user.clear(date);
    await user.type(date, "2027-03-04");
    await user.type(
      within(dialog).getByRole("textbox", { name: "备注" }),
      "Preserve this draft",
    );
    await user.click(within(dialog).getByRole("button", { name: "记录支出" }));

    const message = `所选 Category Groceries（Category ID ${activeCategoryId}） 已归档。请选择其他启用的 Category 或未分类；其他输入已保留。`;
    expect(
      (await within(dialog).findAllByRole("alert")).some(
        (alert) => alert.textContent === message,
      ),
    ).toBe(true);
    await waitFor(() => expect(category).toHaveFocus());
    expect(category).toHaveAccessibleErrorMessage(message);
    expect(category).toHaveValue(activeCategoryId);
    expect(
      within(category).getByRole("option", {
        name: `Groceries（已归档）（Category ID ${activeCategoryId}）（不可用）`,
      }),
    ).toBeDisabled();
    expect(within(dialog).getByRole("textbox", { name: "金额" })).toHaveValue(
      "42.00",
    );
    expect(date).toHaveValue("2027-03-04");
    expect(within(dialog).getByRole("textbox", { name: "备注" })).toHaveValue(
      "Preserve this draft",
    );

    await user.selectOptions(category, "");
    await user.click(within(dialog).getByRole("button", { name: "记录支出" }));
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "记录支出" }),
      ).not.toBeInTheDocument(),
    );
    expect(requests).toBe(2);
  });

  it("keeps duplicate Account identity in stale-reference recovery", async () => {
    const user = userEvent.setup();
    let accountArchived = false;
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler(() => [
        {
          ...accounts[0],
          status: accountArchived ? "archived" : "active",
        },
        {
          ...accounts[0],
          id: duplicateAccountId,
        },
      ]),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
      transactionCreateHandler(() => {
        accountArchived = true;
        return HttpResponse.json(
          {
            code: "finance_account_archived",
            detail: "Account is archived.",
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
    await user.click(await screen.findByRole("menuitem", { name: "收入" }));
    const dialog = screen.getByRole("dialog", { name: "记录收入" });
    const account = within(dialog).getByRole("combobox", { name: "Account" });
    await user.type(
      within(dialog).getByRole("textbox", { name: "金额" }),
      "19.00",
    );
    await user.click(within(dialog).getByRole("button", { name: "记录收入" }));

    const message = `所选 Account Cash（Account ID ${accountId}） 已归档。请选择其他启用的 Account；其他输入已保留。`;
    expect(
      (await within(dialog).findAllByRole("alert")).some(
        (alert) => alert.textContent === message,
      ),
    ).toBe(true);
    await waitFor(() => expect(account).toHaveFocus());
    expect(account).toHaveAccessibleErrorMessage(message);
    expect(account).toHaveValue(accountId);
    expect(
      within(account).getByRole("option", {
        name: `Cash（已归档）（Account ID ${accountId}）（不可用）`,
      }),
    ).toBeDisabled();
    expect(within(dialog).getByRole("textbox", { name: "金额" })).toHaveValue(
      "19.00",
    );
  });

  it("keeps the selected duplicate Account identity when a background refresh removes it", async () => {
    const user = userEvent.setup();
    let referencesPresent = true;
    let accountRequests = 0;
    let releaseResponse!: () => void;
    const responseGate = new Promise<void>((resolve) => {
      releaseResponse = resolve;
    });
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler(() => {
        accountRequests += 1;
        return referencesPresent
          ? [
              accounts[0],
              {
                ...accounts[0],
                id: duplicateAccountId,
              },
            ]
          : [accounts[0]];
      }),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
      transactionCreateHandler(async () => {
        await responseGate;
        return HttpResponse.json(
          {
            code: "finance_account_not_found",
            detail: "Account was not found.",
            status: 404,
            title: "Not found",
            type: "about:blank",
          },
          { status: 404 },
        );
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
    await user.click(await screen.findByRole("menuitem", { name: "收入" }));
    const dialog = screen.getByRole("dialog", { name: "记录收入" });
    const account = within(dialog).getByRole("combobox", { name: "Account" });
    await user.selectOptions(account, duplicateAccountId);
    await user.type(
      within(dialog).getByRole("textbox", { name: "金额" }),
      "21.00",
    );
    await user.click(within(dialog).getByRole("button", { name: "记录收入" }));

    referencesPresent = false;
    act(() => window.dispatchEvent(new Event("visibilitychange")));
    await waitFor(() => expect(accountRequests).toBeGreaterThan(1));
    expect(account).toHaveValue(duplicateAccountId);
    expect(
      within(account).getByRole("option", {
        name: `Cash（Account ID ${duplicateAccountId}）（不可用）`,
      }),
    ).toBeDisabled();

    releaseResponse();
    const message = `所选 Account Cash（Account ID ${duplicateAccountId}） 已不可用。请选择其他启用的 Account；其他输入已保留。`;
    expect(
      (await within(dialog).findAllByRole("alert")).some(
        (alert) => alert.textContent === message,
      ),
    ).toBe(true);
    await waitFor(() => expect(account).toHaveFocus());
    expect(account).toHaveAccessibleErrorMessage(message);
  });

  it("keeps the selected duplicate Category identity when a background refresh removes it", async () => {
    const user = userEvent.setup();
    let referencesPresent = true;
    let categoryRequests = 0;
    let releaseResponse!: () => void;
    const responseGate = new Promise<void>((resolve) => {
      releaseResponse = resolve;
    });
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([...accounts]),
      getListFinanceCategoriesMockHandler(() => {
        categoryRequests += 1;
        return referencesPresent
          ? [
              categories[0],
              {
                ...categories[0],
                id: duplicateCategoryId,
              },
            ]
          : [categories[0]];
      }),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
      transactionCreateHandler(async () => {
        await responseGate;
        return HttpResponse.json(
          {
            code: "finance_category_not_found",
            detail: "Category was not found.",
            status: 404,
            title: "Not found",
            type: "about:blank",
          },
          { status: 404 },
        );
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
    await user.click(await screen.findByRole("menuitem", { name: "支出" }));
    const dialog = screen.getByRole("dialog", { name: "记录支出" });
    const category = within(dialog).getByRole("combobox", {
      name: "Category",
    });
    await user.selectOptions(category, duplicateCategoryId);
    await user.type(
      within(dialog).getByRole("textbox", { name: "金额" }),
      "22.00",
    );
    await user.click(within(dialog).getByRole("button", { name: "记录支出" }));

    referencesPresent = false;
    act(() => window.dispatchEvent(new Event("visibilitychange")));
    await waitFor(() => expect(categoryRequests).toBeGreaterThan(1));
    expect(category).toHaveValue(duplicateCategoryId);
    expect(
      within(category).getByRole("option", {
        name: `Groceries（Category ID ${duplicateCategoryId}）（不可用）`,
      }),
    ).toBeDisabled();

    releaseResponse();
    const message = `所选 Category Groceries（Category ID ${duplicateCategoryId}） 已不可用。请选择其他启用的 Category 或未分类；其他输入已保留。`;
    expect(
      (await within(dialog).findAllByRole("alert")).some(
        (alert) => alert.textContent === message,
      ),
    ).toBe(true);
    await waitFor(() => expect(category).toHaveFocus());
    expect(category).toHaveAccessibleErrorMessage(message);
  });

  it("excludes duplicate submission and cancellation while recording is pending", async () => {
    const user = userEvent.setup();
    let releaseRequest!: () => void;
    const requestGate = new Promise<void>((resolve) => {
      releaseRequest = resolve;
    });
    let requests = 0;
    const createdExpense = {
      account: { id: accountId, name: "Cash", status: "active" },
      categoryAllocations: [
        {
          amount: { amount: "8.00", currency: "USD" },
          category: null,
        },
      ],
      economicAmount: { amount: "8.00", currency: "USD" },
      id: "99999999-9999-4999-8999-999999999996",
      kind: "expense",
      ledgerId: ledger.id,
      note: null,
      transactionDate: "2027-03-05",
    } satisfies TransactionHistoryPageResponse["items"][number];
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([...accounts]),
      getListFinanceCategoriesMockHandler([...categories]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
      transactionCreateHandler(async () => {
        requests += 1;
        await requestGate;
        return HttpResponse.json(createdExpense, { status: 201 });
      }),
    );
    renderRoute(`/finance/transactions?ledger=${ledger.id}`);

    const trigger = await screen.findByRole("button", {
      name: "记录 Transaction",
    });
    await waitFor(() => expect(trigger).toBeEnabled());
    await user.click(trigger);
    await user.click(await screen.findByRole("menuitem", { name: "支出" }));
    const dialog = screen.getByRole("dialog", { name: "记录支出" });
    await user.type(
      within(dialog).getByRole("textbox", { name: "金额" }),
      "8.00",
    );
    const date = within(dialog).getByLabelText("Transaction 日期");
    await user.clear(date);
    await user.type(date, "2027-03-05");
    await user.click(within(dialog).getByRole("button", { name: "记录支出" }));

    const pendingButton = await within(dialog).findByRole("button", {
      name: "正在记录支出…",
    });
    expect(pendingButton).toBeDisabled();
    expect(within(dialog).getByRole("button", { name: "取消" })).toBeDisabled();
    expect(
      within(dialog).getByRole("textbox", { name: "金额" }),
    ).toBeDisabled();
    expect(
      within(dialog).queryByRole("button", { name: "关闭" }),
    ).not.toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(screen.getByRole("dialog", { name: "记录支出" })).toBeVisible();
    await waitFor(() => expect(requests).toBe(1));

    releaseRequest();
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "记录支出" }),
      ).not.toBeInTheDocument(),
    );
    await waitFor(() => expect(requests).toBe(1));
  });

  it("restores successful empty-state focus only after recording is usable again", async () => {
    const user = userEvent.setup();
    let created = false;
    let accountRequests = 0;
    let releaseRefresh!: () => void;
    const refreshGate = new Promise<void>((resolve) => {
      releaseRefresh = resolve;
    });
    const createdExpense = {
      account: { id: accountId, name: "Cash", status: "active" },
      categoryAllocations: [
        {
          amount: { amount: "6.00", currency: "USD" },
          category: null,
        },
      ],
      economicAmount: { amount: "6.00", currency: "USD" },
      id: "99999999-9999-4999-8999-999999999995",
      kind: "expense",
      ledgerId: ledger.id,
      note: null,
      transactionDate: "2027-03-06",
    } satisfies TransactionHistoryPageResponse["items"][number];
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      http.get("*/api/finance/ledgers/:ledgerId/accounts", async () => {
        accountRequests += 1;
        if (accountRequests > 1) await refreshGate;
        return HttpResponse.json(accounts);
      }),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(() => ({
        items: created ? [createdExpense] : [],
        nextCursor: null,
      })),
      transactionCreateHandler(() => {
        created = true;
        return HttpResponse.json(createdExpense, { status: 201 });
      }),
    );
    renderRoute(`/finance/transactions?ledger=${ledger.id}`);

    await waitFor(() =>
      expect(
        screen.getAllByRole("button", { name: "记录 Transaction" }),
      ).toHaveLength(2),
    );
    const triggers = screen.getAllByRole("button", {
      name: "记录 Transaction",
    });
    expect(triggers[1]).toBeEnabled();
    const emptyStateTrigger = triggers[1]!;
    await user.click(emptyStateTrigger);
    await user.click(await screen.findByRole("menuitem", { name: "支出" }));
    const dialog = screen.getByRole("dialog", { name: "记录支出" });
    await user.type(
      within(dialog).getByRole("textbox", { name: "金额" }),
      "6.00",
    );
    const date = within(dialog).getByLabelText("Transaction 日期");
    await user.clear(date);
    await user.type(date, "2027-03-06");
    await user.click(within(dialog).getByRole("button", { name: "记录支出" }));

    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "记录支出" }),
      ).not.toBeInTheDocument(),
    );
    expect(emptyStateTrigger.isConnected).toBe(false);
    const fallback = screen.getByRole("button", { name: "记录 Transaction" });
    expect(fallback).toBeDisabled();
    expect(fallback).not.toHaveFocus();

    releaseRefresh();
    await waitFor(() => expect(fallback).toBeEnabled());
    expect(fallback).toHaveFocus();
  });

  it("falls back to the Finance heading when the connected invoker stays disabled", async () => {
    const user = userEvent.setup();
    let accountsEligible = true;
    let accountRequests = 0;
    let releaseRefresh!: () => void;
    const refreshGate = new Promise<void>((resolve) => {
      releaseRefresh = resolve;
    });
    const createdExpense = {
      account: { id: accountId, name: "Cash", status: "active" },
      categoryAllocations: [
        {
          amount: { amount: "7.00", currency: "USD" },
          category: null,
        },
      ],
      economicAmount: { amount: "7.00", currency: "USD" },
      id: "99999999-9999-4999-8999-999999999994",
      kind: "expense",
      ledgerId: ledger.id,
      note: null,
      transactionDate: "2027-03-07",
    } satisfies TransactionHistoryPageResponse["items"][number];
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      http.get("*/api/finance/ledgers/:ledgerId/accounts", async () => {
        accountRequests += 1;
        if (accountRequests > 1) await refreshGate;
        return HttpResponse.json(accountsEligible ? accounts : []);
      }),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
      transactionCreateHandler(() => {
        accountsEligible = false;
        return HttpResponse.json(createdExpense, { status: 201 });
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
    await user.click(await screen.findByRole("menuitem", { name: "支出" }));
    const dialog = screen.getByRole("dialog", { name: "记录支出" });
    await user.type(
      within(dialog).getByRole("textbox", { name: "金额" }),
      "7.00",
    );
    const date = within(dialog).getByLabelText("Transaction 日期");
    await user.clear(date);
    await user.type(date, "2027-03-07");
    await user.click(within(dialog).getByRole("button", { name: "记录支出" }));

    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "记录支出" }),
      ).not.toBeInTheDocument(),
    );
    expect(trigger.isConnected).toBe(true);
    expect(trigger).toBeDisabled();
    expect(trigger).not.toHaveFocus();

    releaseRefresh();
    await screen.findByText(
      (_, element) =>
        element?.textContent ===
        "此 Ledger 尚无 Account。请先新建 Account，再记录 Transaction。",
    );
    expect(trigger).toBeDisabled();
    await waitFor(() =>
      expect(
        screen.getByRole("heading", { level: 1, name: "Transactions" }),
      ).toHaveFocus(),
    );
  });
});
