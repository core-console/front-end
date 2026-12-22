import { fireEvent, screen, waitFor, within } from "@testing-library/react";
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
  accounts,
  categories,
  currencies,
  history,
} from "@/test/transactions";

beforeEach(() => server.use(getGetCurrentUserMockHandler(submissionTestUser)));

describe("Finance Transactions destination", () => {
  it("records a Balance Adjustment from reviewed authoritative context", async () => {
    const user = userEvent.setup();
    let created = false;
    let submittedBody: unknown;
    const context = {
      account: { id: accountId, name: "Cash", status: "active" },
      accountNature: "asset",
      derivedComparisonBalance: {
        amount: "9007199254740993.25",
        currency: "USD",
      },
      transactionDate: "2027-04-10",
    } satisfies BalanceAdjustmentContextResponse;
    const adjustment = {
      account: context.account,
      correctionDelta: { amount: "5.25", currency: "USD" },
      id: "99999999-9999-4999-8999-999999999991",
      kind: "balanceAdjustment",
      ledgerId: ledger.id,
      note: "Counted cash",
      transactionDate: context.transactionDate,
    } satisfies TransactionHistoryPageResponse["items"][number];
    const result = {
      outcome: "created",
      transaction: adjustment,
    } satisfies AdjustmentFixtureResult;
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
        ({ request }) => {
          const transactionDate = new URL(request.url).searchParams.get(
            "transactionDate",
          );
          return HttpResponse.json({ ...context, transactionDate });
        },
      ),
      adjustmentCreateHandler(async ({ request }) => {
        submittedBody = await request.json();
        created = true;
        return HttpResponse.json(result);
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
    const date = within(dialog).getByLabelText("Transaction 日期");
    await user.clear(date);
    await user.type(date, context.transactionDate);
    expect(
      await within(dialog).findByText(
        "9,007,199,254,740,993.25 USD",
        undefined,
        {
          timeout: 5_000,
        },
      ),
    ).toBeVisible();
    expect(within(dialog).getByText("资产")).toBeVisible();
    await user.type(
      within(dialog).getByRole("textbox", { name: "目标余额" }),
      "9007199254740998.50",
    );
    expect(within(dialog).getByText("+5.25 USD")).toBeVisible();
    await user.type(
      within(dialog).getByRole("textbox", { name: "备注" }),
      "  Counted cash  ",
    );
    await user.click(
      within(dialog).getByRole("button", { name: "记录 Balance Adjustment" }),
    );

    await waitFor(() =>
      expect(submittedBody).toEqual({
        accountId,
        expectedAccountNature: "asset",
        expectedDerivedBalance: {
          amount: "9007199254740993.25",
          currency: "USD",
        },
        note: "Counted cash",
        targetBalance: {
          amount: "9007199254740998.50",
          currency: "USD",
        },
        transactionDate: "2027-04-10",
      }),
    );
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", {
          name: "记录 Balance Adjustment",
        }),
      ).not.toBeInTheDocument(),
    );
    expect(screen.getByRole("status", { name: "" })).toHaveTextContent(
      "已记录 Balance Adjustment。",
    );
    expect(
      await findHistoryRow("balanceAdjustment", "2027-04-10"),
    ).toHaveTextContent("+5.25 USD");
  });

  it("completes a zero-delta noChange adjustment without creating history", async () => {
    const user = userEvent.setup();
    const today = new Date();
    const transactionDate = [
      today.getFullYear(),
      String(today.getMonth() + 1).padStart(2, "0"),
      String(today.getDate()).padStart(2, "0"),
    ].join("-");
    let submittedBody: unknown;
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([...accounts]),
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
              amount: "-12.30",
              currency: "USD",
            },
            transactionDate:
              new URL(request.url).searchParams.get("transactionDate") ?? "",
          } satisfies BalanceAdjustmentContextResponse),
      ),
      adjustmentCreateHandler(async ({ request }) => {
        submittedBody = await request.json();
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
    expect(await within(dialog).findByText("-12.30 USD")).toBeVisible();
    await user.type(
      within(dialog).getByRole("textbox", { name: "目标余额" }),
      "-12.30",
    );
    expect(within(dialog).getByText("0.00 USD")).toBeVisible();
    await user.click(
      within(dialog).getByRole("button", { name: "记录 Balance Adjustment" }),
    );

    await waitFor(() =>
      expect(submittedBody).toEqual({
        accountId,
        expectedAccountNature: "asset",
        expectedDerivedBalance: { amount: "-12.30", currency: "USD" },
        note: null,
        targetBalance: { amount: "-12.30", currency: "USD" },
        transactionDate,
      }),
    );
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", {
          name: "记录 Balance Adjustment",
        }),
      ).not.toBeInTheDocument(),
    );
    expect(screen.getByRole("status", { name: "" })).toHaveTextContent(
      "余额已与目标一致，未创建 Balance Adjustment。",
    );
  });

  it("validates the Adjustment date, target precision, and note", async () => {
    const user = userEvent.setup();
    const today = new Date();
    const transactionDate = [
      today.getFullYear(),
      String(today.getMonth() + 1).padStart(2, "0"),
      String(today.getDate()).padStart(2, "0"),
    ].join("-");
    let adjustmentRequests = 0;
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([...accounts]),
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
        adjustmentRequests += 1;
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
    const date = within(dialog).getByLabelText("Transaction 日期");
    const target = within(dialog).getByRole("textbox", {
      name: "目标余额",
    });
    await user.clear(date);
    await user.type(date, "2025-12-31");
    expect(
      within(dialog).getByText(
        (_, element) =>
          element?.getAttribute("data-slot") === "field-error" &&
          element.textContent ===
            "请选择不早于 Account 跟踪起始日期的 Transaction 日期。",
      ),
    ).toBeVisible();
    expect(target).toBeDisabled();

    await user.clear(date);
    await user.type(date, transactionDate);
    await waitFor(() => expect(target).toBeEnabled());
    await user.type(target, "12.345");
    fireEvent.change(within(dialog).getByRole("textbox", { name: "备注" }), {
      target: { value: "x".repeat(501) },
    });
    await user.click(
      within(dialog).getByRole("button", { name: "记录 Balance Adjustment" }),
    );

    expect(
      within(dialog).getByText("USD 余额最多支持 2 位小数。"),
    ).toBeVisible();
    expect(within(dialog).getByText("备注不能超过 500 个字符。")).toBeVisible();
    expect(target).toHaveFocus();
    expect(adjustmentRequests).toBe(0);
  });
});
