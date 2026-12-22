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
import { findHistoryRow } from "@/test/transaction-history";
import {
  ledger,
  accountId,
  destinationAccountId,
  cnyAccountId,
  accounts,
  categories,
  currencies,
  history,
} from "@/test/transactions";

beforeEach(() => server.use(getGetCurrentUserMockHandler(submissionTestUser)));

describe("Finance Transactions destination", () => {
  it("records one exact same-currency Internal Transfer and reconciles history", async () => {
    const user = userEvent.setup();
    let created = false;
    let submittedBody: unknown;
    const transferAccounts = [
      accounts[0],
      {
        ...accounts[0],
        currentBalance: { amount: "125.00", currency: "USD" },
        id: destinationAccountId,
        name: "Savings",
      },
      {
        ...accounts[0],
        currency: "CNY",
        currentBalance: { amount: "80.00", currency: "CNY" },
        id: cnyAccountId,
        name: "CNY wallet",
        openingBalance: { amount: "0.00", currency: "CNY" },
      },
      accounts[1],
    ] as const;
    const createdTransfer = {
      destinationAccount: {
        id: destinationAccountId,
        name: "Savings",
        status: "active",
      },
      destinationAmount: {
        amount: "9007199254740993.25",
        currency: "USD",
      },
      id: "99999999-9999-4999-8999-999999999993",
      kind: "internalTransfer",
      ledgerId: ledger.id,
      note: "Move exact reserve",
      sourceAccount: { id: accountId, name: "Cash", status: "active" },
      sourceAmount: {
        amount: "9007199254740993.25",
        currency: "USD",
      },
      transactionDate: "2027-04-07",
    } satisfies TransactionHistoryPageResponse["items"][number];
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([...transferAccounts]),
      getListFinanceCategoriesMockHandler([...categories]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(() => ({
        items: created ? [createdTransfer, ...history.items] : history.items,
        nextCursor: null,
      })),
      transactionCreateHandler(async ({ request }) => {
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
    expect(source).toHaveValue(accountId);
    expect(
      within(destination).queryByRole("option", { name: /Cash/ }),
    ).not.toBeInTheDocument();
    expect(
      within(destination).queryByRole("option", { name: /CNY wallet/ }),
    ).not.toBeInTheDocument();
    expect(
      within(destination).getByRole("option", { name: "Savings · USD" }),
    ).toBeInTheDocument();
    await user.selectOptions(destination, destinationAccountId);
    await user.type(
      within(dialog).getByRole("textbox", { name: "金额" }),
      "9007199254740993.25",
    );
    expect(
      within(dialog).getByRole("textbox", { name: "金额" }),
    ).toHaveAccessibleDescription("金额币种：USD，由转出 Account 决定。");
    await user.clear(within(dialog).getByLabelText("Transaction 日期"));
    await user.type(
      within(dialog).getByLabelText("Transaction 日期"),
      "2027-04-07",
    );
    await user.type(
      within(dialog).getByRole("textbox", { name: "备注" }),
      "  Move exact reserve  ",
    );
    await user.click(
      within(dialog).getByRole("button", { name: "记录 Internal Transfer" }),
    );

    await waitFor(() =>
      expect(submittedBody).toEqual({
        amount: { amount: "9007199254740993.25", currency: "USD" },
        destinationAccountId,
        kind: "internalTransfer",
        note: "Move exact reserve",
        sourceAccountId: accountId,
        transactionDate: "2027-04-07",
      }),
    );
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "记录 Internal Transfer" }),
      ).not.toBeInTheDocument(),
    );
    expect(screen.getByRole("status", { name: "" })).toHaveTextContent(
      "已记录 Internal Transfer。",
    );
    expect(
      await findHistoryRow("internalTransfer", "2027-04-07"),
    ).toHaveTextContent("9,007,199,254,740,993.25 USD");
  });

  it("validates compatible transfer roles, exact Money, date and note with localized errors", async () => {
    const user = userEvent.setup();
    let created = false;
    let submittedBody: unknown;
    const cnyReserveId = "22222222-2222-4222-8222-222222222226";
    const transferAccounts = [
      accounts[0],
      {
        ...accounts[0],
        id: destinationAccountId,
        name: "Savings",
        trackingStartDate: "2027-05-01",
      },
      {
        ...accounts[0],
        currency: "CNY",
        currentBalance: { amount: "50.00", currency: "CNY" },
        id: cnyAccountId,
        name: "CNY wallet",
        openingBalance: { amount: "0.00", currency: "CNY" },
      },
      {
        ...accounts[0],
        currency: "CNY",
        currentBalance: { amount: "60.00", currency: "CNY" },
        id: cnyReserveId,
        name: "CNY reserve",
        openingBalance: { amount: "0.00", currency: "CNY" },
      },
      accounts[1],
    ] as const;
    const createdTransfer = {
      destinationAccount: {
        id: destinationAccountId,
        name: "Savings",
        status: "active",
      },
      destinationAmount: { amount: "12.50", currency: "USD" },
      id: "99999999-9999-4999-8999-999999999994",
      kind: "internalTransfer",
      ledgerId: ledger.id,
      note: "Valid note",
      sourceAccount: { id: accountId, name: "Cash", status: "active" },
      sourceAmount: { amount: "12.50", currency: "USD" },
      transactionDate: "2027-05-02",
    } satisfies TransactionHistoryPageResponse["items"][number];
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([...transferAccounts]),
      getListFinanceCategoriesMockHandler([...categories]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(() => ({
        items: created ? [createdTransfer, ...history.items] : history.items,
        nextCursor: null,
      })),
      transactionCreateHandler(async ({ request }) => {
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
    expect(dialog).toHaveAttribute("lang", "zh-CN");
    const heading = within(dialog).getByRole("heading", {
      name: "记录 Internal Transfer",
    });
    expect(
      within(heading).getByText("Internal Transfer", { exact: true }),
    ).toHaveAttribute("lang", "en");
    expect(
      within(dialog).queryByRole("combobox", { name: /Category/ }),
    ).not.toBeInTheDocument();
    expect(dialog).not.toHaveTextContent(/余额不足|资金不足/);
    const source = within(dialog).getByRole("combobox", {
      name: "转出 Account",
    });
    const destination = within(dialog).getByRole("combobox", {
      name: "转入 Account",
    });
    const amount = within(dialog).getByRole("textbox", { name: "金额" });
    const date = within(dialog).getByLabelText("Transaction 日期");
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    expect(
      within(source).getByRole("option", { name: "Cash · USD" }),
    ).toBeInTheDocument();
    expect(
      within(source).getByRole("option", { name: "CNY wallet · CNY" }),
    ).toBeInTheDocument();
    expect(
      within(source).queryByRole("option", { name: /Old wallet/ }),
    ).not.toBeInTheDocument();
    expect(
      within(destination).queryByRole("option", { name: /CNY wallet/ }),
    ).not.toBeInTheDocument();
    expect(
      within(destination).getByRole("option", { name: "Savings · USD" }),
    ).toBeInTheDocument();

    await user.selectOptions(source, cnyAccountId);
    expect(amount).toHaveAccessibleDescription(
      "金额币种：CNY，由转出 Account 决定。",
    );
    expect(
      within(destination).getByRole("option", { name: "CNY reserve · CNY" }),
    ).toBeInTheDocument();
    await user.selectOptions(source, accountId);
    expect(amount).toHaveAccessibleDescription(
      "金额币种：USD，由转出 Account 决定。",
    );

    const submit = within(dialog).getByRole("button", {
      name: "记录 Internal Transfer",
    });
    await user.click(submit);
    await waitFor(() => expect(destination).toHaveFocus());
    expect(destination).toHaveAccessibleErrorMessage(
      "请选择不同的、同币种的启用转入 Account。",
    );
    await user.selectOptions(destination, destinationAccountId);
    await user.click(submit);
    await waitFor(() => expect(amount).toHaveFocus());
    expect(amount).toHaveAccessibleErrorMessage(
      "请输入大于零的普通十进制金额。",
    );
    await user.type(amount, "0");
    await user.click(submit);
    expect(amount).toHaveAccessibleErrorMessage(
      "请输入大于零的普通十进制金额。",
    );
    await user.clear(amount);
    await user.type(amount, "1.234");
    await user.click(submit);
    expect(amount).toHaveAccessibleErrorMessage("USD 金额最多支持 2 位小数。");
    await user.clear(amount);
    await user.type(amount, "12.50");
    await user.clear(date);
    await user.type(date, "2027-04-01");
    await user.click(submit);
    await waitFor(() => expect(date).toHaveFocus());
    expect(date).toHaveAccessibleErrorMessage(
      "请选择不早于转入 Account 跟踪起始日期的 Transaction 日期。",
    );
    await user.clear(date);
    await user.type(date, "2027-05-02");
    await user.type(note, "x".repeat(501));
    await user.click(submit);
    await waitFor(() => expect(note).toHaveFocus());
    expect(note).toHaveAccessibleErrorMessage("备注不能超过 500 个字符。");
    expect(amount).toHaveValue("12.50");
    expect(date).toHaveValue("2027-05-02");
    expect(submittedBody).toBeUndefined();

    await user.clear(note);
    await user.type(note, "  Valid note  ");
    await user.click(submit);
    await waitFor(() =>
      expect(submittedBody).toEqual({
        amount: { amount: "12.50", currency: "USD" },
        destinationAccountId,
        kind: "internalTransfer",
        note: "Valid note",
        sourceAccountId: accountId,
        transactionDate: "2027-05-02",
      }),
    );
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "记录 Internal Transfer" }),
      ).not.toBeInTheDocument(),
    );
  });

  it("requires explicit account reselection after a protected Internal Transfer rejection", async () => {
    const user = userEvent.setup();
    let posts = 0;
    let submittedBody: unknown;
    const alternativeDestinationId = "22222222-2222-4222-8222-222222222226";
    const transferAccounts = [
      accounts[0],
      { ...accounts[0], id: destinationAccountId, name: "Savings" },
      {
        ...accounts[0],
        id: alternativeDestinationId,
        name: "Other savings",
      },
    ] as const;
    const createdTransfer = {
      destinationAccount: {
        id: alternativeDestinationId,
        name: "Other savings",
        status: "active",
      },
      destinationAmount: { amount: "42.00", currency: "USD" },
      id: "99999999-9999-4999-8999-999999999995",
      kind: "internalTransfer",
      ledgerId: ledger.id,
      note: "Protected draft",
      sourceAccount: { id: accountId, name: "Cash", status: "active" },
      sourceAmount: { amount: "42.00", currency: "USD" },
      transactionDate: "2027-06-01",
    } satisfies TransactionHistoryPageResponse["items"][number];
    const problem = {
      type: "about:blank",
      title: "Conflict",
      status: 409,
      code: "finance_linked_record_protected",
      detail: "Account is linked to a confirmed Advance.",
    };
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([...transferAccounts]),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(() => ({
        items: posts > 1 ? [createdTransfer, ...history.items] : history.items,
        nextCursor: null,
      })),
      transactionCreateHandler(async ({ request }) => {
        posts += 1;
        if (posts === 1) return HttpResponse.json(problem, { status: 409 });
        submittedBody = await request.json();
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
    await user.type(amount, "42.00");
    await user.clear(date);
    await user.type(date, "2027-06-01");
    await user.type(note, "Protected draft");
    const submit = within(dialog).getByRole("button", {
      name: "记录 Internal Transfer",
    });
    await user.click(submit);

    const message =
      "所选转出或转入 Account 受已确认的关联记录保护，无法用于 Internal Transfer。请选择其他启用的 Account；其他输入已保留。";
    await waitFor(() => expect(source).toHaveFocus());
    expect(within(dialog).getByRole("alert")).toHaveTextContent(message);
    expect(source).not.toHaveAttribute("aria-invalid", "true");
    expect(destination).not.toHaveAttribute("aria-invalid", "true");
    expect(source).toHaveValue(accountId);
    expect(destination).toHaveValue(destinationAccountId);
    expect(amount).toHaveValue("42.00");
    expect(date).toHaveValue("2027-06-01");
    expect(note).toHaveValue("Protected draft");
    expect(posts).toBe(1);

    await user.clear(note);
    await user.type(note, "Protected draft revised");
    expect(within(dialog).getByRole("alert")).toHaveTextContent(message);
    await user.click(submit);
    expect(posts).toBe(1);
    expect(destination).toHaveValue(destinationAccountId);
    expect(within(dialog).getByRole("alert")).toHaveTextContent(message);

    await user.selectOptions(destination, alternativeDestinationId);
    expect(within(dialog).queryByRole("alert")).not.toBeInTheDocument();
    expect(source).not.toHaveAttribute("aria-invalid", "true");
    expect(destination).not.toHaveAttribute("aria-invalid", "true");
    expect(source).toHaveValue(accountId);
    expect(destination).toHaveValue(alternativeDestinationId);
    expect(amount).toHaveValue("42.00");
    expect(date).toHaveValue("2027-06-01");
    expect(note).toHaveValue("Protected draft revised");
    await user.click(submit);
    await waitFor(() =>
      expect(submittedBody).toEqual({
        amount: { amount: "42.00", currency: "USD" },
        destinationAccountId: alternativeDestinationId,
        kind: "internalTransfer",
        note: "Protected draft revised",
        sourceAccountId: accountId,
        transactionDate: "2027-06-01",
      }),
    );
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "记录 Internal Transfer" }),
      ).not.toBeInTheDocument(),
    );
  });

  it("explains inside the transfer dialog when refresh leaves no compatible Account pair", async () => {
    const user = userEvent.setup();
    let paired = true;
    const transferAccounts = [
      accounts[0],
      { ...accounts[0], id: destinationAccountId, name: "Savings" },
    ] as const;
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      http.get("*/api/finance/ledgers/:ledgerId/accounts", () =>
        HttpResponse.json(paired ? transferAccounts : [transferAccounts[0]]),
      ),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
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
    const destination = within(dialog).getByRole("combobox", {
      name: "转入 Account",
    });
    const amount = within(dialog).getByRole("textbox", { name: "金额" });
    const date = within(dialog).getByLabelText("Transaction 日期");
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    await user.selectOptions(destination, destinationAccountId);
    await user.type(amount, "10.00");
    await user.clear(date);
    await user.type(date, "2027-04-07");
    await user.type(note, "Keep no-pair draft");

    paired = false;
    act(() => window.dispatchEvent(new Event("visibilitychange")));
    expect(
      await screen.findByText(
        (_, element) => element?.textContent === "无法完成 Internal Transfer",
      ),
    ).toBeVisible();
    expect(
      screen.getByText(
        (_, element) =>
          element?.textContent ===
          "Internal Transfer 需要两个不同的启用 Account，且币种相同。请前往 Accounts 新建或取消归档 Account。",
      ),
    ).toBeVisible();
    expect(
      within(dialog).getByRole("button", { name: "管理 Accounts" }),
    ).toHaveAttribute("href", `/finance/accounts?ledger=${ledger.id}`);
    expect(
      within(dialog).getByRole("combobox", { name: "转出 Account" }),
    ).toBeDisabled();
    expect(destination).toBeDisabled();
    expect(
      within(dialog).getByRole("button", { name: "记录 Internal Transfer" }),
    ).toBeDisabled();
    expect(amount).toHaveValue("10.00");
    expect(date).toHaveValue("2027-04-07");
    expect(note).toHaveValue("Keep no-pair draft");
  });

  it("explains when no compatible transfer pair is available", async () => {
    const user = userEvent.setup();
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([...accounts]),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
    );
    renderRoute(`/finance/transactions?ledger=${ledger.id}`);

    const trigger = await screen.findByRole(
      "button",
      { name: "记录 Transaction" },
      { timeout: 5_000 },
    );
    await waitFor(() => expect(trigger).toBeEnabled());
    expect(
      screen.getByText(
        (_, element) =>
          element?.textContent ===
          "Internal Transfer 需要两个不同的启用 Account，且币种相同。",
      ),
    ).toBeVisible();
    expect(
      screen.getByRole("button", { name: "管理 Accounts" }),
    ).toHaveAttribute("href", `/finance/accounts?ledger=${ledger.id}`);
    await user.click(trigger);
    expect(
      await screen.findByRole("menuitem", { name: "Internal Transfer" }),
    ).toHaveAttribute("data-disabled");
  });
});
