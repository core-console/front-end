import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect } from "vitest";

import { TransactionHistoryPageResponse } from "@/api/generated/schemas";
import { renderRoute } from "@/test/render";

export const ledger = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "Personal",
} as const;

export const teamLedger = {
  id: "55555555-5555-4555-8555-555555555555",
  name: "Team fund",
} as const;

export const accountId = "22222222-2222-4222-8222-222222222222";
export const duplicateAccountId = "22222222-2222-4222-8222-222222222223";
export const destinationAccountId = "22222222-2222-4222-8222-222222222224";
export const cnyAccountId = "22222222-2222-4222-8222-222222222225";
export const categoryId = "77777777-7777-4777-8777-777777777777";
export const activeCategoryId = "88888888-8888-4888-8888-888888888888";
export const duplicateCategoryId = "88888888-8888-4888-8888-888888888889";

export const accounts = [
  {
    currency: "USD",
    currentBalance: { amount: "20.00", currency: "USD" },
    id: accountId,
    name: "Cash",
    nature: "asset",
    openingBalance: { amount: "0.00", currency: "USD" },
    status: "active",
    trackingStartDate: "2026-01-01",
  },
  {
    currency: "CNY",
    currentBalance: { amount: "0.00", currency: "CNY" },
    id: "33333333-3333-4333-8333-333333333333",
    name: "Old wallet",
    nature: "asset",
    openingBalance: { amount: "0.00", currency: "CNY" },
    status: "archived",
    trackingStartDate: "2026-01-01",
  },
] as const;

export const categories = [
  { id: activeCategoryId, name: "Groceries", status: "active" },
  { id: categoryId, name: "Salary", status: "archived" },
] as const;

export const currencies = [
  { code: "CNY", minorUnit: 2 },
  { code: "JPY", minorUnit: 0 },
  { code: "USD", minorUnit: 2 },
] as const;

export const history = {
  items: [
    {
      account: {
        id: "22222222-2222-4222-8222-222222222222",
        name: "Cash",
        status: "active",
      },
      categoryAllocations: [
        {
          amount: { amount: "9007199254740993.25", currency: "USD" },
          category: {
            id: "77777777-7777-4777-8777-777777777777",
            name: "Salary",
            status: "archived",
          },
        },
      ],
      economicAmount: {
        amount: "9007199254740993.25",
        currency: "USD",
      },
      id: "aaaaaaa1-aaaa-4aaa-8aaa-aaaaaaaaaaa1",
      kind: "income",
      ledgerId: ledger.id,
      note: "Annual award",
      transactionDate: "2026-08-16",
    },
    {
      account: {
        id: "33333333-3333-4333-8333-333333333333",
        name: "Old wallet",
        status: "archived",
      },
      categoryAllocations: [
        {
          amount: { amount: "35.00", currency: "CNY" },
          category: null,
        },
      ],
      economicAmount: { amount: "35.00", currency: "CNY" },
      id: "aaaaaaa2-aaaa-4aaa-8aaa-aaaaaaaaaaa2",
      kind: "expense",
      ledgerId: ledger.id,
      note: null,
      transactionDate: "2026-08-16",
    },
    {
      destinationAccount: {
        id: "44444444-4444-4444-8444-444444444444",
        name: "Savings",
        status: "active",
      },
      destinationAmount: { amount: "1000.00", currency: "CNY" },
      id: "aaaaaaa3-aaaa-4aaa-8aaa-aaaaaaaaaaa3",
      kind: "internalTransfer",
      ledgerId: ledger.id,
      note: "Move reserve",
      sourceAccount: {
        id: "33333333-3333-4333-8333-333333333333",
        name: "Old wallet",
        status: "archived",
      },
      sourceAmount: { amount: "1000.00", currency: "CNY" },
      transactionDate: "2026-08-15",
    },
    {
      account: {
        id: "22222222-2222-4222-8222-222222222222",
        name: "Cash",
        status: "active",
      },
      correctionDelta: { amount: "-27.00", currency: "CNY" },
      id: "aaaaaaa4-aaaa-4aaa-8aaa-aaaaaaaaaaa4",
      kind: "balanceAdjustment",
      ledgerId: ledger.id,
      note: "Balance correction",
      transactionDate: "2026-08-14",
    },
  ],
  nextCursor: null,
} satisfies TransactionHistoryPageResponse;

export async function openTransactionsTransfer(
  user: ReturnType<typeof userEvent.setup>,
) {
  const rendered = renderRoute(`/finance/transactions?ledger=${ledger.id}`);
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
  return {
    ...rendered,
    dialog,
    source: within(dialog).getByRole("combobox", { name: "转出 Account" }),
    destination: within(dialog).getByRole("combobox", {
      name: "转入 Account",
    }),
    amount: within(dialog).getByRole("textbox", { name: "金额" }),
    date: within(dialog).getByLabelText("Transaction 日期"),
    note: within(dialog).getByRole("textbox", { name: "备注" }),
    submit: within(dialog).getByRole("button", {
      name: "记录 Internal Transfer",
    }),
  };
}
