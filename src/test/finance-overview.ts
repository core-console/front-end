import { beforeEach } from "vitest";

import {
  getGetCurrentUserMockHandler,
  getListFinanceLedgersMockHandler,
} from "@/api/generated/core-console.msw";
import type {
  FinanceOverviewResponse,
  TransactionHistoryPageResponse,
} from "@/api/generated/schemas";
import { server } from "@/mocks/server";
import { submissionTestUser } from "@/test/submission-fixtures";

export const ledger = {
  id: "a40a626a-99f1-4e81-940b-66f9e0d45c90",
  name: "Personal",
};

export const overview: FinanceOverviewResponse = {
  accounts: [
    {
      currency: "CNY",
      currentBalance: { amount: "123456789012345.67", currency: "CNY" },
      id: "11111111-1111-4111-8111-111111111111",
      name: "Savings",
      nature: "asset",
      openingBalance: { amount: "0.00", currency: "CNY" },
      status: "archived",
      trackingStartDate: "2025-01-01",
    },
  ],
  days: [
    {
      activityByCurrency: [
        {
          currency: "CNY",
          expense: { amount: "0.00", currency: "CNY" },
          income: { amount: "0.00", currency: "CNY" },
          net: { amount: "0.00", currency: "CNY" },
          transactionCount: 1,
        },
      ],
      date: "2026-08-16",
      transactionCount: 1,
      transactionCountByKind: {
        balanceAdjustment: 0,
        expense: 0,
        income: 0,
        internalTransfer: 1,
      },
    },
  ],
  financialPositionByCurrency: [
    {
      assetTotal: { amount: "123456789012345.67", currency: "CNY" },
      currency: "CNY",
      liabilityTotal: { amount: "245.00", currency: "CNY" },
      netPosition: { amount: "123456789012100.67", currency: "CNY" },
    },
    {
      assetTotal: { amount: "1.00", currency: "USD" },
      currency: "USD",
      liabilityTotal: { amount: "0.00", currency: "USD" },
      netPosition: { amount: "1.00", currency: "USD" },
    },
  ],
  ledger,
  month: "2026-08",
  monthSummaryByCurrency: [
    {
      currency: "CNY",
      expense: { amount: "40.00", currency: "CNY" },
      income: { amount: "100.00", currency: "CNY" },
      net: { amount: "60.00", currency: "CNY" },
    },
    {
      currency: "USD",
      expense: { amount: "0.00", currency: "USD" },
      income: { amount: "0.00", currency: "USD" },
      net: { amount: "0.00", currency: "USD" },
    },
  ],
};

export const dayTransactions = [
  {
    account: {
      id: overview.accounts[0]!.id,
      name: "Savings",
      status: "archived",
    },
    categoryAllocations: [
      {
        amount: { amount: "9007199254740993.25", currency: "CNY" },
        category: {
          id: "77777777-7777-4777-8777-777777777777",
          name: "Food",
          status: "archived",
        },
      },
    ],
    economicAmount: { amount: "9007199254740993.25", currency: "CNY" },
    id: "aaaaaaa1-aaaa-4aaa-8aaa-aaaaaaaaaaa1",
    kind: "income",
    ledgerId: ledger.id,
    note: "Award",
    transactionDate: "2026-08-16",
  },
  {
    account: {
      id: overview.accounts[0]!.id,
      name: "Savings",
      status: "archived",
    },
    categoryAllocations: [
      { amount: { amount: "35.00", currency: "CNY" }, category: null },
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
      name: "Cash",
      status: "active",
    },
    destinationAmount: { amount: "1000.00", currency: "CNY" },
    id: "aaaaaaa3-aaaa-4aaa-8aaa-aaaaaaaaaaa3",
    kind: "internalTransfer",
    ledgerId: ledger.id,
    note: "Reserve",
    sourceAccount: {
      id: overview.accounts[0]!.id,
      name: "Savings",
      status: "archived",
    },
    sourceAmount: { amount: "1000.00", currency: "CNY" },
    transactionDate: "2026-08-16",
  },
  {
    account: {
      id: overview.accounts[0]!.id,
      name: "Savings",
      status: "archived",
    },
    correctionDelta: { amount: "-27.00", currency: "CNY" },
    id: "aaaaaaa4-aaaa-4aaa-8aaa-aaaaaaaaaaa4",
    kind: "balanceAdjustment",
    ledgerId: ledger.id,
    note: "Correction",
    transactionDate: "2026-08-16",
  },
] as const satisfies TransactionHistoryPageResponse["items"];

export function setupFinanceOverviewTest() {
  beforeEach(() =>
    server.use(getGetCurrentUserMockHandler(submissionTestUser)),
  );
  beforeEach(() => {
    localStorage.clear();
    server.use(getListFinanceLedgersMockHandler([ledger]));
  });
}
