import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import {
  getListFinanceAccountsMockHandler,
  getListFinanceCategoriesMockHandler,
  getListFinanceCurrenciesMockHandler,
  getListFinanceLedgersMockHandler,
} from "@/api/generated/core-console.msw";
import type { FinanceTransactionResponse } from "@/api/generated/schemas";
import { server } from "@/mocks/server";
import {
  findHistoryRow,
  type TransactionKind,
} from "@/test/transaction-history";

export const ledgerId = "11111111-1111-4111-8111-111111111111";
export const otherLedgerId = "55555555-5555-4555-8555-555555555555";
export const transactionId = "aaaaaaa1-aaaa-4aaa-8aaa-aaaaaaaaaaa1";
export const duplicateTransactionId = "aaaaaaa2-aaaa-4aaa-8aaa-aaaaaaaaaaa2";
export const account = {
  id: "22222222-2222-4222-8222-222222222222",
  name: "Cash",
  status: "archived",
} as const;
export const otherAccount = {
  id: "33333333-3333-4333-8333-333333333333",
  name: "Cash",
  status: "active",
} as const;
export const base = {
  id: transactionId,
  ledgerId,
  note: "Exact note",
  transactionDate: "2026-08-16",
} as const;
export const money = {
  amount: "9007199254740993.25",
  currency: "USD",
} as const;
export const transactions = [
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

export function mockLedger() {
  server.use(
    getListFinanceLedgersMockHandler([{ id: ledgerId, name: "Personal" }]),
  );
}

export function fullAccount(reference: typeof account | typeof otherAccount) {
  return {
    ...reference,
    currency: "USD" as const,
    currentBalance: { amount: "0.00", currency: "USD" as const },
    openingBalance: { amount: "0.00", currency: "USD" as const },
    nature: "asset" as const,
    trackingStartDate: "2026-01-01",
  };
}

export function fullAccountRecord(reference: {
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

export function mockEditReferences() {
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

export function statusTextMatcher(text: string) {
  return (_: string, element: Element | null) =>
    element instanceof HTMLElement &&
    element.getAttribute("role") === "status" &&
    element.textContent === text;
}

export function queryStatusText(text: string) {
  return screen.queryByText(statusTextMatcher(text));
}

export function getAllStatusText(text: string) {
  return screen.getAllByText(statusTextMatcher(text));
}

export function findStatusText(text: string) {
  return screen.findByText(statusTextMatcher(text));
}

async function openHistoryMenu(
  user: ReturnType<typeof userEvent.setup>,
  kind: TransactionKind,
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

export async function chooseHistoryAction(
  user: ReturnType<typeof userEvent.setup>,
  kind: TransactionKind,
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
