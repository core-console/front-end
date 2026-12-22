import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw/http";
import { beforeEach, describe, expect, it } from "vitest";

import { getListFinanceAccountsQueryKey } from "@/api/generated/core-console";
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
import { findHistoryRow } from "@/test/transaction-history";
import {
  ledger,
  accountId,
  duplicateAccountId,
  destinationAccountId,
  cnyAccountId,
  accounts,
  currencies,
  history,
  openTransactionsTransfer,
} from "@/test/transactions";

beforeEach(() => server.use(getGetCurrentUserMockHandler(submissionTestUser)));

describe("Finance Transactions destination", () => {
  it("preserves duplicate transfer identities when refresh removes the destination", async () => {
    const user = userEvent.setup();
    let referencesPresent = true;
    let accountRequests = 0;
    let releaseResponse!: () => void;
    const responseGate = new Promise<void>((resolve) => {
      releaseResponse = resolve;
    });
    const duplicateAccounts = [
      accounts[0],
      { ...accounts[0], id: duplicateAccountId },
      {
        ...accounts[0],
        id: destinationAccountId,
        name: "Savings",
      },
    ] as const;
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      http.get("*/api/finance/ledgers/:ledgerId/accounts", () => {
        accountRequests += 1;
        return HttpResponse.json(
          referencesPresent
            ? duplicateAccounts
            : [duplicateAccounts[0], duplicateAccounts[2]],
        );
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
    await user.click(
      await screen.findByRole("menuitem", { name: "Internal Transfer" }),
    );
    const dialog = screen.getByRole("dialog", {
      name: "记录 Internal Transfer",
    });
    const source = within(dialog).getByRole("combobox", {
      name: "转出 Account",
    });
    const destination = within(dialog).getByRole("combobox", {
      name: "转入 Account",
    });
    const amount = within(dialog).getByRole("textbox", { name: "金额" });
    const date = within(dialog).getByLabelText("Transaction 日期");
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    await user.selectOptions(destination, duplicateAccountId);
    await user.type(amount, "27.50");
    await user.clear(date);
    await user.type(date, "2027-04-08");
    await user.type(note, "Keep transfer draft");
    await user.click(
      within(dialog).getByRole("button", { name: "记录 Internal Transfer" }),
    );

    referencesPresent = false;
    act(() => window.dispatchEvent(new Event("visibilitychange")));
    await waitFor(() => expect(accountRequests).toBeGreaterThan(1));
    expect(source).toHaveValue(accountId);
    expect(
      within(source).getByRole("option", {
        name: `Cash（Account ID ${accountId}） · USD`,
      }),
    ).not.toHaveAttribute("disabled");
    expect(destination).toHaveValue(duplicateAccountId);
    expect(
      within(destination).getByRole("option", {
        name: `Cash（Account ID ${duplicateAccountId}）（不可用）`,
      }),
    ).toBeDisabled();
    expect(amount).toHaveValue("27.50");
    expect(date).toHaveValue("2027-04-08");
    expect(note).toHaveValue("Keep transfer draft");

    releaseResponse();
    const message = `所选转入 Account Cash（Account ID ${duplicateAccountId}） 已不可用。请选择其他兼容的启用转入 Account；其他输入已保留。`;
    await waitFor(() =>
      expect(destination).toHaveAccessibleErrorMessage(message),
    );
    expect(
      within(dialog).getByText(
        (_, element) => element?.textContent === message,
      ),
    ).toBeVisible();
    await waitFor(() => expect(destination).toHaveFocus());
    expect(amount).toHaveValue("27.50");
    expect(date).toHaveValue("2027-04-08");
    expect(note).toHaveValue("Keep transfer draft");
  });

  it("refreshes Accounts and requires explicit source reselection when the source disappears", async () => {
    const user = userEvent.setup();
    const alternateSourceId = "22222222-2222-4222-8222-222222222226";
    let created = false;
    let accountRequests = 0;
    let postRequests = 0;
    let submittedBody: unknown;
    const transferAccounts = [
      accounts[0],
      {
        ...accounts[0],
        id: alternateSourceId,
        name: "Other source",
      },
      {
        ...accounts[0],
        id: destinationAccountId,
        name: "Savings",
      },
    ] as const;
    const createdTransfer = {
      destinationAccount: {
        id: destinationAccountId,
        name: "Savings",
        status: "active",
      },
      destinationAmount: { amount: "17.25", currency: "USD" },
      id: "99999999-9999-4999-8999-999999999996",
      kind: "internalTransfer",
      ledgerId: ledger.id,
      note: "Keep source missing draft",
      sourceAccount: {
        id: alternateSourceId,
        name: "Other source",
        status: "active",
      },
      sourceAmount: { amount: "17.25", currency: "USD" },
      transactionDate: "2027-04-04",
    } satisfies TransactionHistoryPageResponse["items"][number];
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      http.get("*/api/finance/ledgers/:ledgerId/accounts", () => {
        accountRequests += 1;
        return HttpResponse.json(
          accountRequests === 1
            ? transferAccounts
            : [transferAccounts[1], transferAccounts[2]],
        );
      }),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(() => ({
        items: created ? [createdTransfer, ...history.items] : history.items,
        nextCursor: null,
      })),
      transactionCreateHandler(async ({ request }) => {
        postRequests += 1;
        if (postRequests === 1)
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
        submittedBody = await request.json();
        created = true;
        return HttpResponse.json(createdTransfer, { status: 201 });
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
      await screen.findByRole("menuitem", { name: "Internal Transfer" }),
    );
    const dialog = screen.getByRole("dialog", {
      name: "记录 Internal Transfer",
    });
    const source = within(dialog).getByRole("combobox", {
      name: "转出 Account",
    });
    const destination = within(dialog).getByRole("combobox", {
      name: "转入 Account",
    });
    const amount = within(dialog).getByRole("textbox", { name: "金额" });
    const date = within(dialog).getByLabelText("Transaction 日期");
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    await user.selectOptions(destination, destinationAccountId);
    await user.type(amount, "17.25");
    await user.clear(date);
    await user.type(date, "2027-04-04");
    await user.type(note, "Keep source missing draft");
    await user.click(
      within(dialog).getByRole("button", { name: "记录 Internal Transfer" }),
    );
    const message =
      "所选转出 Account Cash 已不可用。请选择其他启用的转出 Account；其他输入已保留。";
    await waitFor(() => expect(source).toHaveAccessibleErrorMessage(message));
    await waitFor(() => expect(source).toHaveFocus());
    expect(source).toHaveValue(accountId);
    expect(
      within(source).getByRole("option", {
        name: `Cash（Account ID ${accountId}）（不可用）`,
      }),
    ).toBeDisabled();
    expect(destination).toHaveValue(destinationAccountId);
    expect(amount).toHaveValue("17.25");
    expect(date).toHaveValue("2027-04-04");
    expect(note).toHaveValue("Keep source missing draft");
    expect(postRequests).toBe(1);
    await user.selectOptions(source, alternateSourceId);
    expect(source).not.toHaveAttribute("aria-invalid", "true");
    expect(source).toHaveValue(alternateSourceId);
    expect(destination).toHaveValue(destinationAccountId);
    await user.click(
      within(dialog).getByRole("button", { name: "记录 Internal Transfer" }),
    );
    await waitFor(() =>
      expect(submittedBody).toEqual({
        amount: { amount: "17.25", currency: "USD" },
        destinationAccountId,
        kind: "internalTransfer",
        note: "Keep source missing draft",
        sourceAccountId: alternateSourceId,
        transactionDate: "2027-04-04",
      }),
    );
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "记录 Internal Transfer" }),
      ).not.toBeInTheDocument(),
    );
  });

  it("refreshes Accounts and requires source re-selection after its currency changes", async () => {
    const user = userEvent.setup();
    let sourceCurrencyChanged = false;
    let accountRequests = 0;
    let transactionRequests = 0;
    const duplicateAccounts = [
      accounts[0],
      { ...accounts[0], id: duplicateAccountId },
      {
        ...accounts[0],
        currency: "CNY",
        currentBalance: { amount: "18.00", currency: "CNY" },
        id: cnyAccountId,
        name: "Yuan reserve",
        openingBalance: { amount: "0.00", currency: "CNY" },
      },
    ] as const;
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      http.get("*/api/finance/ledgers/:ledgerId/accounts", () => {
        accountRequests += 1;
        return HttpResponse.json(
          sourceCurrencyChanged
            ? [
                {
                  ...duplicateAccounts[0],
                  currency: "CNY",
                  currentBalance: { amount: "20.00", currency: "CNY" },
                  openingBalance: { amount: "0.00", currency: "CNY" },
                },
                duplicateAccounts[1],
                duplicateAccounts[2],
              ]
            : duplicateAccounts,
        );
      }),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
      transactionCreateHandler(() => {
        transactionRequests += 1;
        sourceCurrencyChanged = true;
        return HttpResponse.json(
          {
            code: "validation_error",
            detail: "Transfer Accounts and amount must use the same currency.",
            status: 422,
            title: "Validation error",
            type: "about:blank",
          },
          { status: 422 },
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
    await user.click(
      await screen.findByRole("menuitem", { name: "Internal Transfer" }),
    );
    const dialog = screen.getByRole("dialog", {
      name: "记录 Internal Transfer",
    });
    const source = within(dialog).getByRole("combobox", {
      name: "转出 Account",
    });
    const destination = within(dialog).getByRole("combobox", {
      name: "转入 Account",
    });
    const amount = within(dialog).getByRole("textbox", { name: "金额" });
    const date = within(dialog).getByLabelText("Transaction 日期");
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    await user.selectOptions(destination, duplicateAccountId);
    await user.type(amount, "27.50");
    await user.clear(date);
    await user.type(date, "2027-04-10");
    await user.type(note, "Keep source currency draft");
    await user.click(
      within(dialog).getByRole("button", { name: "记录 Internal Transfer" }),
    );

    const message = `所选转出 Account Cash（Account ID ${accountId}） 的币种已改变。请重新选择有效的转出 Account；其他输入已保留。`;
    await waitFor(() => expect(source).toHaveAccessibleErrorMessage(message));
    expect(
      within(dialog).getByText(
        (_, element) => element?.textContent === message,
      ),
    ).toBeVisible();
    await waitFor(() => expect(accountRequests).toBeGreaterThan(1));
    await waitFor(() => expect(source).toHaveFocus());
    expect(source).toHaveValue(accountId);
    expect(
      within(source).getByRole("option", {
        name: `Cash（Account ID ${accountId}） · CNY`,
      }),
    ).not.toBeDisabled();
    expect(destination).toHaveValue(duplicateAccountId);
    expect(
      within(destination).getByRole("option", {
        name: `Cash（Account ID ${duplicateAccountId}）（不可用）`,
      }),
    ).toBeDisabled();
    expect(amount).toHaveValue("27.50");
    expect(date).toHaveValue("2027-04-10");
    expect(note).toHaveValue("Keep source currency draft");
    expect(
      within(dialog).getByRole("textbox", { name: "金额" }),
    ).toHaveAccessibleDescription("金额币种：CNY，由转出 Account 决定。");

    await user.click(
      within(dialog).getByRole("button", { name: "记录 Internal Transfer" }),
    );
    expect(transactionRequests).toBe(1);
    expect(source).toHaveValue(accountId);
    expect(destination).toHaveValue(duplicateAccountId);
    await user.selectOptions(source, cnyAccountId);
    expect(source).toHaveValue(cnyAccountId);
    expect(destination).toHaveValue("");
    expect(
      within(dialog).queryByText(
        (_, element) => element?.textContent === message,
      ),
    ).not.toBeInTheDocument();
    expect(amount).toHaveValue("27.50");
    expect(date).toHaveValue("2027-04-10");
    expect(note).toHaveValue("Keep source currency draft");
  });

  it("refreshes Accounts and requires destination re-selection after its currency changes", async () => {
    const user = userEvent.setup();
    let destinationCurrencyChanged = false;
    let accountRequests = 0;
    let transactionRequests = 0;
    const duplicateAccounts = [
      accounts[0],
      { ...accounts[0], id: duplicateAccountId },
      {
        ...accounts[0],
        id: destinationAccountId,
        name: "Savings",
      },
    ] as const;
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      http.get("*/api/finance/ledgers/:ledgerId/accounts", () => {
        accountRequests += 1;
        return HttpResponse.json(
          destinationCurrencyChanged
            ? [
                duplicateAccounts[0],
                {
                  ...duplicateAccounts[1],
                  currency: "CNY",
                  currentBalance: { amount: "20.00", currency: "CNY" },
                  openingBalance: { amount: "0.00", currency: "CNY" },
                },
                duplicateAccounts[2],
              ]
            : duplicateAccounts,
        );
      }),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
      transactionCreateHandler(() => {
        transactionRequests += 1;
        destinationCurrencyChanged = true;
        return HttpResponse.json(
          {
            code: "validation_error",
            detail: "Transfer Accounts and amount must use the same currency.",
            status: 422,
            title: "Validation error",
            type: "about:blank",
          },
          { status: 422 },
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
    await user.click(
      await screen.findByRole("menuitem", { name: "Internal Transfer" }),
    );
    const dialog = screen.getByRole("dialog", {
      name: "记录 Internal Transfer",
    });
    const source = within(dialog).getByRole("combobox", {
      name: "转出 Account",
    });
    const destination = within(dialog).getByRole("combobox", {
      name: "转入 Account",
    });
    const amount = within(dialog).getByRole("textbox", { name: "金额" });
    const date = within(dialog).getByLabelText("Transaction 日期");
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    await user.selectOptions(destination, duplicateAccountId);
    await user.type(amount, "63.25");
    await user.clear(date);
    await user.type(date, "2027-04-11");
    await user.type(note, "Keep destination currency draft");
    await user.click(
      within(dialog).getByRole("button", { name: "记录 Internal Transfer" }),
    );

    const message = `所选转入 Account Cash（Account ID ${duplicateAccountId}） 的币种已改变。请重新选择兼容的转入 Account；其他输入已保留。`;
    await waitFor(() =>
      expect(destination).toHaveAccessibleErrorMessage(message),
    );
    expect(
      within(dialog).getByText(
        (_, element) => element?.textContent === message,
      ),
    ).toBeVisible();
    await waitFor(() => expect(accountRequests).toBeGreaterThan(1));
    await waitFor(() => expect(destination).toHaveFocus());
    expect(source).toHaveValue(accountId);
    expect(destination).toHaveValue(duplicateAccountId);
    expect(
      within(destination).getByRole("option", {
        name: `Cash（Account ID ${duplicateAccountId}）（不可用）`,
      }),
    ).toBeDisabled();
    expect(amount).toHaveValue("63.25");
    expect(date).toHaveValue("2027-04-11");
    expect(note).toHaveValue("Keep destination currency draft");
    expect(
      within(dialog).getByRole("textbox", { name: "金额" }),
    ).toHaveAccessibleDescription("金额币种：USD，由转出 Account 决定。");

    await user.click(
      within(dialog).getByRole("button", { name: "记录 Internal Transfer" }),
    );
    expect(transactionRequests).toBe(1);
    await user.selectOptions(destination, destinationAccountId);
    expect(destination).toHaveValue(destinationAccountId);
    expect(
      within(dialog).queryByText(
        (_, element) => element?.textContent === message,
      ),
    ).not.toBeInTheDocument();
    expect(amount).toHaveValue("63.25");
    expect(date).toHaveValue("2027-04-11");
    expect(note).toHaveValue("Keep destination currency draft");
  });

  it("fails closed when currency recovery cannot refresh Accounts", async () => {
    const user = userEvent.setup();
    let accountRequests = 0;
    let transactionRequests = 0;
    const duplicateAccounts = [
      accounts[0],
      { ...accounts[0], id: duplicateAccountId },
    ] as const;
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      http.get("*/api/finance/ledgers/:ledgerId/accounts", () => {
        accountRequests += 1;
        if (accountRequests > 1) {
          return HttpResponse.json(
            {
              code: "database_unavailable",
              detail: "Database unavailable.",
              status: 503,
              title: "Service unavailable",
              type: "about:blank",
            },
            { status: 503 },
          );
        }
        return HttpResponse.json(duplicateAccounts);
      }),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
      transactionCreateHandler(() => {
        transactionRequests += 1;
        return HttpResponse.json(
          {
            code: "validation_error",
            detail: "Transfer Accounts and amount must use the same currency.",
            status: 422,
            title: "Validation error",
            type: "about:blank",
          },
          { status: 422 },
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
    await user.click(
      await screen.findByRole("menuitem", { name: "Internal Transfer" }),
    );
    const dialog = screen.getByRole("dialog", {
      name: "记录 Internal Transfer",
    });
    const source = within(dialog).getByRole("combobox", {
      name: "转出 Account",
    });
    const destination = within(dialog).getByRole("combobox", {
      name: "转入 Account",
    });
    const amount = within(dialog).getByRole("textbox", { name: "金额" });
    const date = within(dialog).getByLabelText("Transaction 日期");
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    await user.selectOptions(destination, duplicateAccountId);
    await user.type(amount, "71.25");
    await user.clear(date);
    await user.type(date, "2027-04-12");
    await user.type(note, "Keep failed refresh draft");
    await user.click(
      within(dialog).getByRole("button", { name: "记录 Internal Transfer" }),
    );

    const retry = await within(dialog).findByRole("button", {
      name: "重试加载Account",
    });
    expect(within(dialog).getAllByRole("button", { name: /重试/ })).toEqual([
      retry,
    ]);
    const recoveryAlert = await within(dialog).findByText(
      (_, element) =>
        element?.tagName === "P" &&
        element.textContent ===
          "无法刷新 Account。请先重试 Account 刷新后再提交此 Internal Transfer。",
    );
    expect(recoveryAlert).toBeVisible();
    expect(retry).toBeEnabled();
    expect(
      within(dialog).getByRole("button", { name: "记录 Internal Transfer" }),
    ).toBeDisabled();
    expect(accountRequests).toBe(2);
    expect(transactionRequests).toBe(1);
    expect(source).toHaveValue(accountId);
    expect(destination).toHaveValue(duplicateAccountId);
    expect(
      within(source).getByRole("option", {
        name: `Cash（Account ID ${accountId}） · USD`,
      }),
    ).not.toBeDisabled();
    expect(
      within(destination).getByRole("option", {
        name: `Cash（Account ID ${duplicateAccountId}） · USD`,
      }),
    ).not.toBeDisabled();
    expect(amount).toHaveValue("71.25");
    expect(date).toHaveValue("2027-04-12");
    expect(note).toHaveValue("Keep failed refresh draft");
    await user.type(note, " revised");
    expect(note).toHaveValue("Keep failed refresh draft revised");
    expect(recoveryAlert).toBeVisible();
    expect(retry).toBeEnabled();
    expect(
      within(dialog).getByRole("button", { name: "记录 Internal Transfer" }),
    ).toBeDisabled();
    expect(source).toHaveValue(accountId);
    expect(destination).toHaveValue(duplicateAccountId);
  });

  it("re-evaluates the preserved draft after Account recovery retry succeeds", async () => {
    const user = userEvent.setup();
    let accountRequests = 0;
    let transactionRequests = 0;
    const duplicateAccounts = [
      accounts[0],
      { ...accounts[0], id: duplicateAccountId },
      {
        ...accounts[0],
        id: destinationAccountId,
        name: "Savings",
      },
    ] as const;
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      http.get("*/api/finance/ledgers/:ledgerId/accounts", () => {
        accountRequests += 1;
        if (accountRequests === 2) {
          return HttpResponse.json(
            {
              code: "database_unavailable",
              detail: "Database unavailable.",
              status: 503,
              title: "Service unavailable",
              type: "about:blank",
            },
            { status: 503 },
          );
        }
        if (accountRequests > 2) {
          return HttpResponse.json([
            duplicateAccounts[0],
            {
              ...duplicateAccounts[1],
              currency: "CNY",
              currentBalance: { amount: "20.00", currency: "CNY" },
              openingBalance: { amount: "0.00", currency: "CNY" },
            },
            duplicateAccounts[2],
          ]);
        }
        return HttpResponse.json(duplicateAccounts);
      }),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
      transactionCreateHandler(() => {
        transactionRequests += 1;
        return HttpResponse.json(
          {
            code: "validation_error",
            detail: "Transfer Accounts and amount must use the same currency.",
            status: 422,
            title: "Validation error",
            type: "about:blank",
          },
          { status: 422 },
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
    await user.click(
      await screen.findByRole("menuitem", { name: "Internal Transfer" }),
    );
    const dialog = screen.getByRole("dialog", {
      name: "记录 Internal Transfer",
    });
    const source = within(dialog).getByRole("combobox", {
      name: "转出 Account",
    });
    const destination = within(dialog).getByRole("combobox", {
      name: "转入 Account",
    });
    const amount = within(dialog).getByRole("textbox", { name: "金额" });
    const date = within(dialog).getByLabelText("Transaction 日期");
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    await user.selectOptions(destination, duplicateAccountId);
    await user.type(amount, "82.75");
    await user.clear(date);
    await user.type(date, "2027-04-13");
    await user.type(note, "Keep retry recovery draft");
    await user.click(
      within(dialog).getByRole("button", { name: "记录 Internal Transfer" }),
    );

    const retry = await within(dialog).findByRole("button", {
      name: "重试加载Account",
    });
    expect(within(dialog).getAllByRole("button", { name: /重试/ })).toEqual([
      retry,
    ]);
    expect(
      within(dialog).getByRole("button", { name: "记录 Internal Transfer" }),
    ).toBeDisabled();
    await user.click(retry);

    const message = `所选转入 Account Cash（Account ID ${duplicateAccountId}） 的币种已改变。请重新选择兼容的转入 Account；其他输入已保留。`;
    await waitFor(() =>
      expect(destination).toHaveAccessibleErrorMessage(message),
    );
    expect(
      within(dialog).getByText(
        (_, element) => element?.textContent === message,
      ),
    ).toBeVisible();
    await waitFor(() => expect(destination).toHaveFocus());
    expect(accountRequests).toBe(3);
    expect(transactionRequests).toBe(1);
    expect(
      await within(dialog).findByText(
        (_, element) => element?.textContent === "Account数据已恢复。",
      ),
    ).toBeVisible();
    expect(
      within(dialog).getByRole("button", { name: "重试加载Account" }),
    ).toHaveAttribute("aria-disabled", "true");
    const recordTransfer = within(dialog).getByRole("button", {
      name: "记录 Internal Transfer",
    });
    expect(recordTransfer).toBeEnabled();
    expect(source).toHaveValue(accountId);
    expect(destination).toHaveValue(duplicateAccountId);
    expect(
      within(destination).getByRole("option", {
        name: `Cash（Account ID ${duplicateAccountId}）（不可用）`,
      }),
    ).toBeDisabled();
    expect(amount).toHaveValue("82.75");
    expect(date).toHaveValue("2027-04-13");
    expect(note).toHaveValue("Keep retry recovery draft");

    await user.click(recordTransfer);
    expect(transactionRequests).toBe(1);
    expect(destination).toHaveAccessibleErrorMessage(message);
    await user.selectOptions(destination, destinationAccountId);
    expect(destination).toHaveValue(destinationAccountId);
    expect(
      within(dialog).queryByText(
        (_, element) => element?.textContent === message,
      ),
    ).not.toBeInTheDocument();
    expect(amount).toHaveValue("82.75");
    expect(date).toHaveValue("2027-04-13");
    expect(note).toHaveValue("Keep retry recovery draft");
  });

  it("blocks passive currency changes for both roles and requires explicit reselection before exact submission", async () => {
    const user = userEvent.setup();
    let currenciesChanged = false;
    let accountRequests = 0;
    let postRequests = 0;
    let submittedBody: unknown;
    const source = { ...accounts[0], name: "现金{account}" };
    const destination = {
      ...accounts[0],
      id: destinationAccountId,
      name: "储蓄{category}",
    };
    const changedAccounts = [
      {
        ...source,
        currency: "CNY",
        currentBalance: { amount: "20.00", currency: "CNY" },
        openingBalance: { amount: "0.00", currency: "CNY" },
      },
      {
        ...destination,
        currency: "CNY",
        currentBalance: { amount: "30.00", currency: "CNY" },
        openingBalance: { amount: "0.00", currency: "CNY" },
      },
    ] as const;
    const transfer = {
      destinationAccount: {
        id: destinationAccountId,
        name: destination.name,
        status: "active",
      },
      destinationAmount: { amount: "27.50", currency: "CNY" },
      id: "99999999-9999-4999-8999-999999999997",
      kind: "internalTransfer",
      ledgerId: ledger.id,
      note: "Keep passive currency draft",
      sourceAccount: {
        id: accountId,
        name: source.name,
        status: "active",
      },
      sourceAmount: { amount: "27.50", currency: "CNY" },
      transactionDate: "2027-04-14",
    } satisfies TransactionHistoryPageResponse["items"][number];
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      http.get("*/api/finance/ledgers/:ledgerId/accounts", () => {
        accountRequests += 1;
        return HttpResponse.json(
          currenciesChanged ? changedAccounts : [source, destination],
        );
      }),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
      transactionCreateHandler(async ({ request }) => {
        postRequests += 1;
        submittedBody = await request.json();
        return HttpResponse.json(transfer, { status: 201 });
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
      await screen.findByRole("menuitem", { name: "Internal Transfer" }),
    );
    const dialog = screen.getByRole("dialog", {
      name: "记录 Internal Transfer",
    });
    const sourceChoice = within(dialog).getByRole("combobox", {
      name: "转出 Account",
    });
    const destinationChoice = within(dialog).getByRole("combobox", {
      name: "转入 Account",
    });
    const amount = within(dialog).getByRole("textbox", { name: "金额" });
    const date = within(dialog).getByLabelText("Transaction 日期");
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    await user.selectOptions(destinationChoice, destinationAccountId);
    await user.type(amount, "27.50");
    await user.clear(date);
    await user.type(date, "2027-04-14");
    await user.type(note, "Keep passive currency draft");
    expect(
      within(sourceChoice).getByRole("option", {
        name: "现金{account} · USD",
      }),
    ).toHaveValue(accountId);

    currenciesChanged = true;
    act(() => window.dispatchEvent(new Event("visibilitychange")));
    await waitFor(() => expect(accountRequests).toBeGreaterThan(1));
    const sourceMessage =
      "所选转出 Account 现金{account} 的币种已改变。请重新选择有效的转出 Account；其他输入已保留。";
    const destinationMessage =
      "所选转入 Account 储蓄{category} 的币种已改变。请重新选择兼容的转入 Account；其他输入已保留。";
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
    expect(
      within(dialog).getByText(
        (_, element) => element?.textContent === sourceMessage,
      ),
    ).toBeVisible();
    expect(
      within(dialog).getByText(
        (_, element) => element?.textContent === destinationMessage,
      ),
    ).toBeVisible();
    expect(
      within(dialog).queryByText(/现金Account|储蓄Category/),
    ).not.toBeInTheDocument();
    await waitFor(() => expect(sourceChoice).toHaveFocus());
    expect(sourceChoice).toHaveValue(accountId);
    expect(destinationChoice).toHaveValue(destinationAccountId);
    expect(amount).toHaveValue("27.50");
    expect(date).toHaveValue("2027-04-14");
    expect(note).toHaveValue("Keep passive currency draft");
    expect(amount).toHaveAccessibleDescription(
      "金额币种：CNY，由转出 Account 决定。",
    );
    expect(
      within(sourceChoice).getByRole("option", {
        name: "现金{account} · CNY",
      }),
    ).toHaveValue(accountId);
    expect(
      within(destinationChoice).getByRole("option", {
        name: "储蓄{category} · CNY",
      }),
    ).toHaveValue(destinationAccountId);
    await user.click(
      within(dialog).getByRole("button", { name: "记录 Internal Transfer" }),
    );
    expect(postRequests).toBe(0);
    expect(sourceChoice).toHaveFocus();

    await user.selectOptions(sourceChoice, "");
    await user.selectOptions(sourceChoice, accountId);
    await user.selectOptions(destinationChoice, "");
    await user.selectOptions(destinationChoice, destinationAccountId);
    await waitFor(() =>
      expect(sourceChoice).not.toHaveAttribute("aria-invalid", "true"),
    );
    expect(destinationChoice).not.toHaveAttribute("aria-invalid", "true");
    await user.click(
      within(dialog).getByRole("button", { name: "记录 Internal Transfer" }),
    );
    await waitFor(() =>
      expect(submittedBody).toEqual({
        amount: { amount: "27.50", currency: "CNY" },
        destinationAccountId,
        kind: "internalTransfer",
        note: "Keep passive currency draft",
        sourceAccountId: accountId,
        transactionDate: "2027-04-14",
      }),
    );
    expect(postRequests).toBe(1);
  });

  it("revalidates a single passively changed role through the single Account retry", async () => {
    const user = userEvent.setup();
    const alternateDestinationId = "22222222-2222-4222-8222-222222222226";
    let accountMode: "initial" | "fail" | "changed" = "initial";
    let postRequests = 0;
    let submittedBody: unknown;
    const source = { ...accounts[0], name: "Cash" };
    const destination = {
      ...accounts[0],
      id: destinationAccountId,
      name: "Savings",
    };
    const alternateDestination = {
      ...accounts[0],
      id: alternateDestinationId,
      name: "Other savings",
    };
    const changedDestination = {
      ...destination,
      currency: "CNY",
      currentBalance: { amount: "30.00", currency: "CNY" },
      openingBalance: { amount: "0.00", currency: "CNY" },
    };
    const transfer = {
      destinationAccount: {
        id: alternateDestinationId,
        name: alternateDestination.name,
        status: "active",
      },
      destinationAmount: { amount: "31.25", currency: "USD" },
      id: "99999999-9999-4999-8999-999999999995",
      kind: "internalTransfer",
      ledgerId: ledger.id,
      note: "Keep dependency retry draft",
      sourceAccount: { id: accountId, name: source.name, status: "active" },
      sourceAmount: { amount: "31.25", currency: "USD" },
      transactionDate: "2027-04-15",
    } satisfies TransactionHistoryPageResponse["items"][number];
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      http.get("*/api/finance/ledgers/:ledgerId/accounts", () => {
        if (accountMode === "fail")
          return HttpResponse.json({ detail: "Unavailable" }, { status: 503 });
        return HttpResponse.json(
          accountMode === "changed"
            ? [source, changedDestination, alternateDestination]
            : [source, destination, alternateDestination],
        );
      }),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
      transactionCreateHandler(async ({ request }) => {
        postRequests += 1;
        submittedBody = await request.json();
        return HttpResponse.json(transfer, { status: 201 });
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
      await screen.findByRole("menuitem", { name: "Internal Transfer" }),
    );
    const dialog = screen.getByRole("dialog", {
      name: "记录 Internal Transfer",
    });
    const sourceChoice = within(dialog).getByRole("combobox", {
      name: "转出 Account",
    });
    const destinationChoice = within(dialog).getByRole("combobox", {
      name: "转入 Account",
    });
    const amount = within(dialog).getByRole("textbox", { name: "金额" });
    const date = within(dialog).getByLabelText("Transaction 日期");
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    await user.selectOptions(destinationChoice, destinationAccountId);
    await user.type(amount, "31.25");
    await user.clear(date);
    await user.type(date, "2027-04-15");
    await user.type(note, "Keep dependency retry draft");

    accountMode = "fail";
    await act(async () => {
      await queryClient.refetchQueries({
        queryKey: getListFinanceAccountsQueryKey(ledger.id),
        exact: true,
      });
    });
    const retry = await within(dialog).findByRole("button", {
      name: "重试加载Account",
    });
    expect(within(dialog).getAllByRole("button", { name: /重试/ })).toEqual([
      retry,
    ]);
    expect(
      within(dialog).getByRole("button", { name: "记录 Internal Transfer" }),
    ).toBeDisabled();

    accountMode = "changed";
    await user.click(retry);
    const message =
      "所选转入 Account Savings 的币种已改变。请重新选择兼容的转入 Account；其他输入已保留。";
    await waitFor(() =>
      expect(destinationChoice).toHaveAccessibleErrorMessage(message),
    );
    await waitFor(() => expect(destinationChoice).toHaveFocus());
    expect(sourceChoice).not.toHaveAttribute("aria-invalid", "true");
    expect(sourceChoice).toHaveValue(accountId);
    expect(destinationChoice).toHaveValue(destinationAccountId);
    expect(amount).toHaveValue("31.25");
    expect(date).toHaveValue("2027-04-15");
    expect(note).toHaveValue("Keep dependency retry draft");
    expect(amount).toHaveAccessibleDescription(
      "金额币种：USD，由转出 Account 决定。",
    );
    expect(
      await within(dialog).findByText(
        (_, element) => element?.textContent === "Account数据已恢复。",
      ),
    ).toBeVisible();
    expect(
      within(destinationChoice).getByRole("option", {
        name: `Savings（Account ID ${destinationAccountId}）（不可用）`,
      }),
    ).toBeDisabled();
    await user.click(
      within(dialog).getByRole("button", { name: "记录 Internal Transfer" }),
    );
    expect(postRequests).toBe(0);
    expect(destinationChoice).toHaveFocus();
    await user.selectOptions(destinationChoice, alternateDestinationId);
    await waitFor(() =>
      expect(destinationChoice).not.toHaveAttribute("aria-invalid", "true"),
    );
    await user.click(
      within(dialog).getByRole("button", { name: "记录 Internal Transfer" }),
    );
    await waitFor(() =>
      expect(submittedBody).toEqual({
        amount: { amount: "31.25", currency: "USD" },
        destinationAccountId: alternateDestinationId,
        kind: "internalTransfer",
        note: "Keep dependency retry draft",
        sourceAccountId: accountId,
        transactionDate: "2027-04-15",
      }),
    );
    expect(postRequests).toBe(1);
  });

  it("recomputes transfer identities from refreshed resources by ID without substituting references", async () => {
    const user = userEvent.setup();
    const extraAccountId = "22222222-2222-4222-8222-222222222227";
    const archivedAccountId = "22222222-2222-4222-8222-222222222228";
    let stage = 0;
    let postRequests = 0;
    let submittedBody: unknown;
    const source = { ...accounts[0], name: "Cash" };
    const destination = {
      ...accounts[0],
      id: destinationAccountId,
      name: "Savings",
    };
    const extra = { ...accounts[0], id: extraAccountId, name: "Reserve" };
    const archived = {
      ...accounts[0],
      id: archivedAccountId,
      name: "Cash（已归档）",
      status: "archived" as const,
    };
    const accountsForStage = () => {
      if (stage === 1)
        return [
          { ...source, name: "Savings" },
          { ...destination, name: "Cash" },
          extra,
        ];
      if (stage === 2)
        return [
          { ...source, name: "Cash" },
          { ...destination, name: "Cash" },
          { ...extra, name: "   " },
        ];
      if (stage === 3)
        return [
          { ...source, name: "Cash（已归档）" },
          { ...destination, name: "Cash（已归档）" },
          extra,
          archived,
        ];
      if (stage === 4)
        return [{ ...source, name: "Cash（已归档）" }, extra, archived];
      return [source, destination, extra];
    };
    const transfer = {
      destinationAccount: {
        id: extraAccountId,
        name: extra.name,
        status: "active",
      },
      destinationAmount: { amount: "18.00", currency: "USD" },
      id: "99999999-9999-4999-8999-999999999994",
      kind: "internalTransfer",
      ledgerId: ledger.id,
      note: "Identity draft",
      sourceAccount: { id: accountId, name: source.name, status: "active" },
      sourceAmount: { amount: "18.00", currency: "USD" },
      transactionDate: "2027-04-16",
    } satisfies TransactionHistoryPageResponse["items"][number];
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      http.get("*/api/finance/ledgers/:ledgerId/accounts", () =>
        HttpResponse.json(accountsForStage()),
      ),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
      transactionCreateHandler(async ({ request }) => {
        postRequests += 1;
        submittedBody = await request.json();
        return HttpResponse.json(transfer, { status: 201 });
      }),
    );
    const { queryClient } = renderRoute(
      `/finance/transactions?ledger=${ledger.id}`,
    );
    const refreshAccounts = async () => {
      await act(async () => {
        await queryClient.refetchQueries({
          queryKey: getListFinanceAccountsQueryKey(ledger.id),
          exact: true,
        });
      });
    };
    const trigger = await screen.findByRole(
      "button",
      { name: "记录 Transaction" },
      { timeout: 5_000 },
    );
    await waitFor(() => expect(trigger).toBeEnabled());
    await user.click(trigger);
    await user.click(
      await screen.findByRole("menuitem", { name: "Internal Transfer" }),
    );
    const dialog = screen.getByRole("dialog", {
      name: "记录 Internal Transfer",
    });
    const sourceChoice = within(dialog).getByRole("combobox", {
      name: "转出 Account",
    });
    const destinationChoice = within(dialog).getByRole("combobox", {
      name: "转入 Account",
    });
    const amount = within(dialog).getByRole("textbox", { name: "金额" });
    const date = within(dialog).getByLabelText("Transaction 日期");
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    await user.selectOptions(destinationChoice, destinationAccountId);
    await user.type(amount, "18.00");
    await user.clear(date);
    await user.type(date, "2027-04-16");
    await user.type(note, "Identity draft");

    stage = 1;
    await refreshAccounts();
    await waitFor(() =>
      expect(
        within(sourceChoice).getByRole("option", { name: "Savings · USD" }),
      ).toHaveValue(accountId),
    );
    expect(
      within(sourceChoice).getByRole("option", { name: "Cash · USD" }),
    ).toHaveValue(destinationAccountId);
    expect(
      within(destinationChoice).getByRole("option", { name: "Cash · USD" }),
    ).toHaveValue(destinationAccountId);
    expect(sourceChoice).toHaveValue(accountId);
    expect(destinationChoice).toHaveValue(destinationAccountId);

    stage = 2;
    await refreshAccounts();
    await waitFor(() =>
      expect(
        within(sourceChoice).getByRole("option", {
          name: `Cash（Account ID ${accountId}） · USD`,
        }),
      ).toHaveValue(accountId),
    );
    expect(
      within(sourceChoice).getByRole("option", {
        name: `Cash（Account ID ${destinationAccountId}） · USD`,
      }),
    ).toHaveValue(destinationAccountId);
    expect(
      within(sourceChoice).getByRole("option", {
        name: `Account（Account ID ${extraAccountId}） · USD`,
      }),
    ).toHaveValue(extraAccountId);
    expect(
      within(destinationChoice).getByRole("option", {
        name: `Cash（Account ID ${destinationAccountId}） · USD`,
      }),
    ).toHaveValue(destinationAccountId);

    stage = 3;
    await refreshAccounts();
    await waitFor(() =>
      expect(
        within(sourceChoice).getByRole("option", {
          name: `Cash（已归档）（启用）（Account ID ${accountId}） · USD`,
        }),
      ).toHaveValue(accountId),
    );
    expect(
      within(destinationChoice).getByRole("option", {
        name: `Cash（已归档）（启用）（Account ID ${destinationAccountId}） · USD`,
      }),
    ).toHaveValue(destinationAccountId);
    expect(
      within(sourceChoice).queryByRole("option", {
        name: new RegExp(archivedAccountId),
      }),
    ).not.toBeInTheDocument();

    stage = 4;
    await refreshAccounts();
    const unavailableName = `Cash（已归档）（启用）（Account ID ${destinationAccountId}）（不可用）`;
    await waitFor(() =>
      expect(
        within(destinationChoice).getByRole("option", {
          name: unavailableName,
        }),
      ).toBeDisabled(),
    );
    expect(destinationChoice).toHaveValue(destinationAccountId);
    expect(sourceChoice).toHaveValue(accountId);
    expect(amount).toHaveValue("18.00");
    expect(date).toHaveValue("2027-04-16");
    expect(note).toHaveValue("Identity draft");
    await user.click(
      within(dialog).getByRole("button", { name: "记录 Internal Transfer" }),
    );
    expect(postRequests).toBe(0);
    expect(destinationChoice).toHaveFocus();
    await user.selectOptions(destinationChoice, extraAccountId);
    await waitFor(() =>
      expect(
        within(destinationChoice).getByRole("option", {
          name: "Reserve · USD",
        }),
      ).toHaveValue(extraAccountId),
    );
    await user.click(
      within(dialog).getByRole("button", { name: "记录 Internal Transfer" }),
    );
    await waitFor(() =>
      expect(submittedBody).toEqual({
        amount: { amount: "18.00", currency: "USD" },
        destinationAccountId: extraAccountId,
        kind: "internalTransfer",
        note: "Identity draft",
        sourceAccountId: accountId,
        transactionDate: "2027-04-16",
      }),
    );
    expect(postRequests).toBe(1);
  });

  it("auto-recovers on window focus after a failed conflict refresh and allows explicit correction and submission", async () => {
    const user = userEvent.setup();
    const alternateDestinationId = "22222222-2222-4222-8222-222222222229";
    let mode: "initial" | "failRefresh" | "archivedDestination" = "initial";
    let accountReads = 0;
    let postRequests = 0;
    let submittedBody: unknown;
    const source = { ...accounts[0], name: "Cash" };
    const destination = {
      ...accounts[0],
      id: destinationAccountId,
      name: "Savings",
    };
    const alternate = {
      ...accounts[0],
      id: alternateDestinationId,
      name: "Reserve",
    };
    const archivedDestination = {
      ...destination,
      status: "archived" as const,
    };
    const transfer = {
      destinationAccount: {
        id: alternateDestinationId,
        name: alternate.name,
        status: "active",
      },
      destinationAmount: { amount: "27.50", currency: "USD" },
      id: "99999999-9999-4999-8999-999999999990",
      kind: "internalTransfer",
      ledgerId: ledger.id,
      note: "Auto recovery draft",
      sourceAccount: { id: accountId, name: source.name, status: "active" },
      sourceAmount: { amount: "27.50", currency: "USD" },
      transactionDate: "2027-04-20",
    } satisfies TransactionHistoryPageResponse["items"][number];
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      http.get("*/api/finance/ledgers/:ledgerId/accounts", () => {
        accountReads += 1;
        if (mode === "failRefresh")
          return HttpResponse.json({ detail: "Unavailable" }, { status: 503 });
        return HttpResponse.json(
          mode === "archivedDestination"
            ? [source, archivedDestination, alternate]
            : [source, destination, alternate],
        );
      }),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
      transactionCreateHandler(async ({ request }) => {
        postRequests += 1;
        if (postRequests === 1) {
          mode = "failRefresh";
          return HttpResponse.json(
            {
              type: "about:blank",
              title: "Conflict",
              status: 409,
              code: "finance_account_archived",
              detail: "Account is archived.",
            },
            { status: 409 },
          );
        }
        submittedBody = await request.json();
        return HttpResponse.json(transfer, { status: 201 });
      }),
    );
    const {
      dialog,
      destination: destinationChoice,
      amount,
      date,
      note,
      submit,
    } = await openTransactionsTransfer(user);
    await user.selectOptions(destinationChoice, destinationAccountId);
    await user.type(amount, "27.50");
    await user.clear(date);
    await user.type(date, "2027-04-20");
    await user.type(note, "Auto recovery draft");
    await user.click(submit);
    await within(dialog).findByRole("button", { name: "重试加载Account" });
    await waitFor(() => expect(accountReads).toBeGreaterThan(1));

    mode = "archivedDestination";
    const readsBeforeAutoRefresh = accountReads;
    act(() => window.dispatchEvent(new Event("visibilitychange")));
    await waitFor(() =>
      expect(accountReads).toBeGreaterThan(readsBeforeAutoRefresh),
    );
    const message =
      "所选转入 Account Savings（已归档） 已不可用。请选择其他兼容的启用转入 Account；其他输入已保留。";
    await waitFor(() =>
      expect(destinationChoice).toHaveAccessibleErrorMessage(message),
    );
    await waitFor(() => expect(destinationChoice).toHaveFocus());
    expect(destinationChoice).toHaveValue(destinationAccountId);
    expect(
      within(destinationChoice).getByRole("option", {
        name: `Savings（已归档）（Account ID ${destinationAccountId}）（不可用）`,
      }),
    ).toBeDisabled();
    expect(amount).toHaveValue("27.50");
    expect(date).toHaveValue("2027-04-20");
    expect(note).toHaveValue("Auto recovery draft");
    expect(submit).toBeEnabled();
    await user.click(submit);
    expect(postRequests).toBe(1);
    expect(destinationChoice).toHaveFocus();
    await user.selectOptions(destinationChoice, alternateDestinationId);
    await waitFor(() =>
      expect(destinationChoice).not.toHaveAttribute("aria-invalid", "true"),
    );
    await user.click(submit);
    await waitFor(() =>
      expect(submittedBody).toEqual({
        amount: { amount: "27.50", currency: "USD" },
        destinationAccountId: alternateDestinationId,
        kind: "internalTransfer",
        note: "Auto recovery draft",
        sourceAccountId: accountId,
        transactionDate: "2027-04-20",
      }),
    );
    expect(postRequests).toBe(2);
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "记录 Internal Transfer" }),
      ).not.toBeInTheDocument(),
    );
  });

  it("auto-recovers both changed currencies without allowing resubmission before explicit reselection", async () => {
    const user = userEvent.setup();
    let changed = false;
    let accountMode: "initial" | "failRefresh" | "changed" = "initial";
    let postRequests = 0;
    let submittedBody: unknown;
    const source = { ...accounts[0], name: "Cash" };
    const destination = {
      ...accounts[0],
      id: destinationAccountId,
      name: "Savings",
    };
    const changedAccounts = [
      {
        ...source,
        currency: "CNY",
        currentBalance: { amount: "20.00", currency: "CNY" },
        openingBalance: { amount: "0.00", currency: "CNY" },
      },
      {
        ...destination,
        currency: "CNY",
        currentBalance: { amount: "30.00", currency: "CNY" },
        openingBalance: { amount: "0.00", currency: "CNY" },
      },
    ] as const;
    const transfer = {
      destinationAccount: {
        id: destinationAccountId,
        name: destination.name,
        status: "active",
      },
      destinationAmount: { amount: "27.50", currency: "CNY" },
      id: "99999999-9999-4999-8999-999999999989",
      kind: "internalTransfer",
      ledgerId: ledger.id,
      note: "Auto recovered currency draft",
      sourceAccount: { id: accountId, name: source.name, status: "active" },
      sourceAmount: { amount: "27.50", currency: "CNY" },
      transactionDate: "2027-04-21",
    } satisfies TransactionHistoryPageResponse["items"][number];
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      http.get("*/api/finance/ledgers/:ledgerId/accounts", () => {
        if (accountMode === "failRefresh")
          return HttpResponse.json({ detail: "Unavailable" }, { status: 503 });
        return HttpResponse.json(
          accountMode === "changed" ? changedAccounts : [source, destination],
        );
      }),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
      transactionCreateHandler(async ({ request }) => {
        postRequests += 1;
        if (postRequests === 1) {
          accountMode = "failRefresh";
          return HttpResponse.json(
            {
              type: "about:blank",
              title: "Unprocessable Entity",
              status: 422,
              code: "validation_error",
              detail:
                "Transfer Accounts and amount must use the same currency.",
            },
            { status: 422 },
          );
        }
        submittedBody = await request.json();
        return HttpResponse.json(transfer, { status: 201 });
      }),
    );
    const {
      dialog,
      source: sourceChoice,
      destination: destinationChoice,
      amount,
      date,
      note,
      submit,
    } = await openTransactionsTransfer(user);
    await user.selectOptions(destinationChoice, destinationAccountId);
    await user.type(amount, "27.50");
    await user.clear(date);
    await user.type(date, "2027-04-21");
    await user.type(note, "Auto recovered currency draft");
    expect(changed).toBe(false);
    await user.click(submit);
    await within(dialog).findByRole("button", { name: "重试加载Account" });

    changed = true;
    accountMode = "changed";
    act(() => window.dispatchEvent(new Event("visibilitychange")));
    const sourceMessage =
      "所选转出 Account Cash 的币种已改变。请重新选择有效的转出 Account；其他输入已保留。";
    const destinationMessage =
      "所选转入 Account Savings 的币种已改变。请重新选择兼容的转入 Account；其他输入已保留。";
    await waitFor(() =>
      expect(sourceChoice).toHaveAccessibleErrorMessage(sourceMessage),
    );
    await waitFor(() =>
      expect(destinationChoice).toHaveAccessibleErrorMessage(
        destinationMessage,
      ),
    );
    await waitFor(() => expect(sourceChoice).toHaveFocus());
    expect(sourceChoice).toHaveAttribute("aria-invalid", "true");
    expect(destinationChoice).toHaveAttribute("aria-invalid", "true");
    expect(sourceChoice).toHaveValue(accountId);
    expect(destinationChoice).toHaveValue(destinationAccountId);
    expect(amount).toHaveAccessibleDescription(
      "金额币种：CNY，由转出 Account 决定。",
    );
    expect(submit).toBeEnabled();
    await user.click(submit);
    expect(postRequests).toBe(1);
    expect(sourceChoice).toHaveFocus();
    await user.selectOptions(sourceChoice, "");
    await user.selectOptions(sourceChoice, accountId);
    await user.selectOptions(destinationChoice, "");
    await user.selectOptions(destinationChoice, destinationAccountId);
    await waitFor(() =>
      expect(sourceChoice).not.toHaveAttribute("aria-invalid", "true"),
    );
    await user.click(submit);
    await waitFor(() =>
      expect(submittedBody).toEqual({
        amount: { amount: "27.50", currency: "CNY" },
        destinationAccountId,
        kind: "internalTransfer",
        note: "Auto recovered currency draft",
        sourceAccountId: accountId,
        transactionDate: "2027-04-21",
      }),
    );
    expect(postRequests).toBe(2);
    expect(changed).toBe(true);
  });

  it("auto-recovers a disappeared destination while preserving its identity and requiring explicit replacement", async () => {
    const user = userEvent.setup();
    const alternateDestinationId = "22222222-2222-4222-8222-222222222230";
    let accountMode: "initial" | "failRefresh" | "missing" = "initial";
    let postRequests = 0;
    let submittedBody: unknown;
    const source = { ...accounts[0], name: "Cash" };
    const destination = {
      ...accounts[0],
      id: destinationAccountId,
      name: "Savings",
    };
    const alternate = {
      ...accounts[0],
      id: alternateDestinationId,
      name: "Reserve",
    };
    const transfer = {
      destinationAccount: {
        id: alternateDestinationId,
        name: alternate.name,
        status: "active",
      },
      destinationAmount: { amount: "19.25", currency: "USD" },
      id: "99999999-9999-4999-8999-999999999988",
      kind: "internalTransfer",
      ledgerId: ledger.id,
      note: "Auto recovered missing destination",
      sourceAccount: { id: accountId, name: source.name, status: "active" },
      sourceAmount: { amount: "19.25", currency: "USD" },
      transactionDate: "2027-04-22",
    } satisfies TransactionHistoryPageResponse["items"][number];
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      http.get("*/api/finance/ledgers/:ledgerId/accounts", () => {
        if (accountMode === "failRefresh")
          return HttpResponse.json({ detail: "Unavailable" }, { status: 503 });
        return HttpResponse.json(
          accountMode === "missing"
            ? [source, alternate]
            : [source, destination, alternate],
        );
      }),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
      transactionCreateHandler(async ({ request }) => {
        postRequests += 1;
        if (postRequests === 1) {
          accountMode = "failRefresh";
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
        submittedBody = await request.json();
        return HttpResponse.json(transfer, { status: 201 });
      }),
    );
    const {
      dialog,
      destination: destinationChoice,
      amount,
      date,
      note,
      submit,
    } = await openTransactionsTransfer(user);
    await user.selectOptions(destinationChoice, destinationAccountId);
    await user.type(amount, "19.25");
    await user.clear(date);
    await user.type(date, "2027-04-22");
    await user.type(note, "Auto recovered missing destination");
    await user.click(submit);
    await within(dialog).findByRole("button", { name: "重试加载Account" });

    accountMode = "missing";
    act(() => window.dispatchEvent(new Event("visibilitychange")));
    const message =
      "所选转入 Account Savings 已不可用。请选择其他兼容的启用转入 Account；其他输入已保留。";
    await waitFor(() =>
      expect(destinationChoice).toHaveAccessibleErrorMessage(message),
    );
    await waitFor(() => expect(destinationChoice).toHaveFocus());
    expect(destinationChoice).toHaveValue(destinationAccountId);
    expect(
      within(destinationChoice).getByRole("option", {
        name: `Savings（Account ID ${destinationAccountId}）（不可用）`,
      }),
    ).toBeDisabled();
    expect(amount).toHaveValue("19.25");
    expect(date).toHaveValue("2027-04-22");
    expect(note).toHaveValue("Auto recovered missing destination");
    await user.click(submit);
    expect(postRequests).toBe(1);
    await user.selectOptions(destinationChoice, alternateDestinationId);
    await waitFor(() =>
      expect(destinationChoice).not.toHaveAttribute("aria-invalid", "true"),
    );
    await user.click(submit);
    await waitFor(() =>
      expect(submittedBody).toEqual({
        amount: { amount: "19.25", currency: "USD" },
        destinationAccountId: alternateDestinationId,
        kind: "internalTransfer",
        note: "Auto recovered missing destination",
        sourceAccountId: accountId,
        transactionDate: "2027-04-22",
      }),
    );
    expect(postRequests).toBe(2);
  });

  it("keeps the draft, submit block and retry entry when automatic recovery fails again", async () => {
    const user = userEvent.setup();
    let accountReads = 0;
    let accountMode: "initial" | "failRefresh" | "failAgain" = "initial";
    let postRequests = 0;
    const source = { ...accounts[0], name: "Cash" };
    const destination = {
      ...accounts[0],
      id: destinationAccountId,
      name: "Savings",
    };
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      http.get("*/api/finance/ledgers/:ledgerId/accounts", () => {
        accountReads += 1;
        if (accountMode !== "initial")
          return HttpResponse.json({ detail: "Unavailable" }, { status: 503 });
        return HttpResponse.json([source, destination]);
      }),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
      transactionCreateHandler(async () => {
        postRequests += 1;
        accountMode = "failRefresh";
        return HttpResponse.json(
          {
            type: "about:blank",
            title: "Unprocessable Entity",
            status: 422,
            code: "validation_error",
            detail: "Transfer Accounts and amount must use the same currency.",
          },
          { status: 422 },
        );
      }),
    );
    const {
      dialog,
      destination: destinationChoice,
      amount,
      date,
      note,
      submit,
    } = await openTransactionsTransfer(user);
    await user.selectOptions(destinationChoice, destinationAccountId);
    await user.type(amount, "22.00");
    await user.clear(date);
    await user.type(date, "2027-04-23");
    await user.type(note, "Keep through auto retry failure");
    await user.click(submit);
    const retry = await within(dialog).findByRole("button", {
      name: "重试加载Account",
    });
    await waitFor(() => expect(accountReads).toBeGreaterThan(1));
    await waitFor(() =>
      expect(retry).toHaveAttribute("aria-disabled", "false"),
    );
    await user.click(note);
    expect(note).toHaveFocus();
    const readsBeforeAutoFailure = accountReads;
    accountMode = "failAgain";
    act(() => window.dispatchEvent(new Event("visibilitychange")));
    await waitFor(() =>
      expect(accountReads).toBeGreaterThan(readsBeforeAutoFailure),
    );
    await waitFor(() =>
      expect(
        within(dialog).getByRole("button", { name: "重试加载Account" }),
      ).toHaveAttribute("aria-disabled", "false"),
    );
    expect(note).toHaveFocus();
    expect(note).toHaveValue("Keep through auto retry failure");
    expect(amount).toHaveValue("22.00");
    expect(date).toHaveValue("2027-04-23");
    expect(destinationChoice).toHaveValue(destinationAccountId);
    expect(submit).toBeDisabled();
    const retryButton = within(dialog).getByRole("button", {
      name: "重试加载Account",
    });
    expect(retryButton).toBeVisible();
    expect(postRequests).toBe(1);
    accountMode = "initial";
    retryButton.focus();
    await user.keyboard("{Enter}");
    await waitFor(() =>
      expect(
        within(dialog).getByText(
          (_, element) => element?.textContent === "Account数据已恢复。",
        ),
      ).toBeVisible(),
    );
    expect(retryButton).toHaveFocus();
    expect(submit).toBeEnabled();
    expect(note).toHaveValue("Keep through auto retry failure");
  });

  it("does not duplicate or prematurely unlock recovery when manual retry overlaps background focus", async () => {
    const user = userEvent.setup();
    let phase: "initial" | "failRefresh" | "retry" = "initial";
    let retryRequests = 0;
    let postRequests = 0;
    let submittedBody: unknown;
    let releaseRetry!: () => void;
    const retryGate = new Promise<void>((resolve) => {
      releaseRetry = resolve;
    });
    const source = { ...accounts[0], name: "Cash" };
    const destination = {
      ...accounts[0],
      id: destinationAccountId,
      name: "Savings",
    };
    const changedAccounts = [
      {
        ...source,
        currency: "CNY",
        currentBalance: { amount: "20.00", currency: "CNY" },
        openingBalance: { amount: "0.00", currency: "CNY" },
      },
      {
        ...destination,
        currency: "CNY",
        currentBalance: { amount: "30.00", currency: "CNY" },
        openingBalance: { amount: "0.00", currency: "CNY" },
      },
    ] as const;
    const transfer = {
      destinationAccount: {
        id: destinationAccountId,
        name: destination.name,
        status: "active",
      },
      destinationAmount: { amount: "23.25", currency: "CNY" },
      id: "99999999-9999-4999-8999-999999999986",
      kind: "internalTransfer",
      ledgerId: ledger.id,
      note: "Interleaved recovery draft",
      sourceAccount: { id: accountId, name: source.name, status: "active" },
      sourceAmount: { amount: "23.25", currency: "CNY" },
      transactionDate: "2027-04-24",
    } satisfies TransactionHistoryPageResponse["items"][number];
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      http.get("*/api/finance/ledgers/:ledgerId/accounts", async () => {
        if (phase === "failRefresh")
          return HttpResponse.json({ detail: "Unavailable" }, { status: 503 });
        if (phase === "retry") {
          retryRequests += 1;
          await retryGate;
          return HttpResponse.json(changedAccounts);
        }
        return HttpResponse.json([source, destination]);
      }),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
      transactionCreateHandler(async ({ request }) => {
        postRequests += 1;
        if (postRequests === 1) {
          phase = "failRefresh";
          return HttpResponse.json(
            {
              type: "about:blank",
              title: "Unprocessable Entity",
              status: 422,
              code: "validation_error",
              detail:
                "Transfer Accounts and amount must use the same currency.",
            },
            { status: 422 },
          );
        }
        submittedBody = await request.json();
        return HttpResponse.json(transfer, { status: 201 });
      }),
    );
    const {
      dialog,
      source: sourceChoice,
      destination: destinationChoice,
      amount,
      date,
      note,
      submit,
    } = await openTransactionsTransfer(user);
    await user.selectOptions(destinationChoice, destinationAccountId);
    await user.type(amount, "23.25");
    await user.clear(date);
    await user.type(date, "2027-04-24");
    await user.type(note, "Interleaved recovery draft");
    await user.click(submit);
    const retry = await within(dialog).findByRole("button", {
      name: "重试加载Account",
    });
    await waitFor(() =>
      expect(retry).toHaveAttribute("aria-disabled", "false"),
    );
    phase = "retry";
    await user.click(retry);
    await waitFor(() => expect(retryRequests).toBe(1));
    expect(submit).toBeDisabled();
    await act(async () => {
      window.dispatchEvent(new Event("visibilitychange"));
      await Promise.resolve();
    });
    expect(retryRequests).toBe(1);
    expect(submit).toBeDisabled();
    expect(sourceChoice).toHaveValue(accountId);
    expect(destinationChoice).toHaveValue(destinationAccountId);
    expect(amount).toHaveValue("23.25");
    expect(date).toHaveValue("2027-04-24");
    expect(note).toHaveValue("Interleaved recovery draft");
    // Stop counting manual retry attempts before the pending retry resolves;
    // the successful creation legitimately refreshes Accounts afterwards.
    phase = "initial";
    releaseRetry();
    const sourceMessage =
      "所选转出 Account Cash 的币种已改变。请重新选择有效的转出 Account；其他输入已保留。";
    const destinationMessage =
      "所选转入 Account Savings 的币种已改变。请重新选择兼容的转入 Account；其他输入已保留。";
    await waitFor(() =>
      expect(sourceChoice).toHaveAccessibleErrorMessage(sourceMessage),
    );
    await waitFor(() =>
      expect(destinationChoice).toHaveAccessibleErrorMessage(
        destinationMessage,
      ),
    );
    await waitFor(() => expect(sourceChoice).toHaveFocus());
    expect(postRequests).toBe(1);
    expect(submit).toBeEnabled();
    await user.click(submit);
    expect(postRequests).toBe(1);
    expect(sourceChoice).toHaveFocus();
    await user.selectOptions(sourceChoice, "");
    await user.selectOptions(sourceChoice, accountId);
    await user.selectOptions(destinationChoice, "");
    await user.selectOptions(destinationChoice, destinationAccountId);
    await waitFor(() =>
      expect(sourceChoice).not.toHaveAttribute("aria-invalid", "true"),
    );
    await user.click(submit);
    await waitFor(() =>
      expect(submittedBody).toEqual({
        amount: { amount: "23.25", currency: "CNY" },
        destinationAccountId,
        kind: "internalTransfer",
        note: "Interleaved recovery draft",
        sourceAccountId: accountId,
        transactionDate: "2027-04-24",
      }),
    );
    expect(postRequests).toBe(2);
    expect(retryRequests).toBe(1);
  });

  it("keeps a transfer pending across route remount without allowing another submit", async () => {
    const user = userEvent.setup();
    let releaseRequest!: () => void;
    const requestGate = new Promise<void>((resolve) => {
      releaseRequest = resolve;
    });
    let requests = 0;
    let created = false;
    const transferAccounts = [
      accounts[0],
      {
        ...accounts[0],
        id: destinationAccountId,
        name: "Savings",
      },
    ] as const;
    const createdTransfer = {
      destinationAccount: {
        id: destinationAccountId,
        name: "Savings",
        status: "active",
      },
      destinationAmount: { amount: "31.00", currency: "USD" },
      id: "99999999-9999-4999-8999-999999999992",
      kind: "internalTransfer",
      ledgerId: ledger.id,
      note: null,
      sourceAccount: { id: accountId, name: "Cash", status: "active" },
      sourceAmount: { amount: "31.00", currency: "USD" },
      transactionDate: "2027-04-09",
    } satisfies TransactionHistoryPageResponse["items"][number];
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([...transferAccounts]),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(() => ({
        items: created ? [createdTransfer, ...history.items] : history.items,
        nextCursor: null,
      })),
      transactionCreateHandler(async () => {
        requests += 1;
        await requestGate;
        created = true;
        return HttpResponse.json(createdTransfer, { status: 201 });
      }),
    );
    const { router } = renderRoute(`/finance/transactions?ledger=${ledger.id}`);

    const trigger = await screen.findByRole(
      "button",
      { name: "记录 Transaction" },
      { timeout: 5_000 },
    );
    await waitFor(() => expect(trigger).toBeEnabled());
    await user.click(trigger);
    await user.click(
      await screen.findByRole("menuitem", { name: "Internal Transfer" }),
    );
    const dialog = screen.getByRole("dialog", {
      name: "记录 Internal Transfer",
    });
    await user.selectOptions(
      within(dialog).getByRole("combobox", { name: "转入 Account" }),
      destinationAccountId,
    );
    await user.type(
      within(dialog).getByRole("textbox", { name: "金额" }),
      "31.00",
    );
    const date = within(dialog).getByLabelText("Transaction 日期");
    await user.clear(date);
    await user.type(date, "2027-04-09");
    await user.click(
      within(dialog).getByRole("button", { name: "记录 Internal Transfer" }),
    );

    expect(
      await within(dialog).findByRole("button", {
        name: "正在记录 Internal Transfer…",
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
      await findHistoryRow("internalTransfer", "2027-04-09"),
    ).toBeVisible();
  });
});
