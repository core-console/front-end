import type { Locator, Page } from "@playwright/test";

import {
  AccountResponse,
  CategoryResponse,
  CurrencyResponse,
  FinanceOverviewResponse,
  LedgerResponse,
  TransactionHistoryPageResponse,
} from "../../src/api/generated/schemas/index.ts";

export const financeLedgers = LedgerResponse.array().parse([
  {
    id: "a40a626a-99f1-4e81-940b-66f9e0d45c90",
    name: "Personal",
  },
]);

export const financeCurrencies = CurrencyResponse.array().parse([
  { code: "CNY", minorUnit: 2 },
  { code: "JPY", minorUnit: 0 },
  { code: "USD", minorUnit: 2 },
]);

export const financeAccounts = AccountResponse.array().parse([
  {
    currency: "CNY",
    currentBalance: { amount: "18420.35", currency: "CNY" },
    id: "11111111-1111-4111-8111-111111111111",
    name: "Operating cash",
    nature: "asset",
    openingBalance: { amount: "10000.00", currency: "CNY" },
    status: "active",
    trackingStartDate: "2026-01-01",
  },
  {
    currency: "USD",
    currentBalance: { amount: "-842.10", currency: "USD" },
    id: "22222222-2222-4222-8222-222222222222",
    name: "Travel card",
    nature: "liability",
    openingBalance: { amount: "0.00", currency: "USD" },
    status: "archived",
    trackingStartDate: "2025-11-15",
  },
  {
    currency: "CNY",
    currentBalance: { amount: "3200.00", currency: "CNY" },
    id: "55555555-5555-4555-8555-555555555555",
    name: "Reserve cash",
    nature: "asset",
    openingBalance: { amount: "0.00", currency: "CNY" },
    status: "active",
    trackingStartDate: "2026-01-01",
  },
]);

export const financeOverviewForMonth = (month: string) =>
  FinanceOverviewResponse.parse({
    accounts: financeAccounts,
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
          {
            currency: "USD",
            expense: { amount: "0.00", currency: "USD" },
            income: { amount: "0.00", currency: "USD" },
            net: { amount: "0.00", currency: "USD" },
            transactionCount: 1,
          },
        ],
        date: `${month}-16`,
        transactionCount: 2,
        transactionCountByKind: {
          balanceAdjustment: 1,
          expense: 0,
          income: 0,
          internalTransfer: 1,
        },
      },
    ],
    financialPositionByCurrency: [
      {
        assetTotal: { amount: "21620.35", currency: "CNY" },
        currency: "CNY",
        liabilityTotal: { amount: "0.00", currency: "CNY" },
        netPosition: { amount: "21620.35", currency: "CNY" },
      },
      {
        assetTotal: { amount: "0.00", currency: "USD" },
        currency: "USD",
        liabilityTotal: { amount: "842.10", currency: "USD" },
        netPosition: { amount: "-842.10", currency: "USD" },
      },
    ],
    ledger: financeLedgers[0],
    month,
    monthSummaryByCurrency: [
      {
        currency: "CNY",
        expense: { amount: "0.00", currency: "CNY" },
        income: { amount: "0.00", currency: "CNY" },
        net: { amount: "0.00", currency: "CNY" },
      },
      {
        currency: "USD",
        expense: { amount: "0.00", currency: "USD" },
        income: { amount: "0.00", currency: "USD" },
        net: { amount: "0.00", currency: "USD" },
      },
    ],
  });

export const singleCurrencyEconomicDay = (
  baseDay: ReturnType<typeof financeOverviewForMonth>["days"][number],
  date: string,
  amount: string,
) => ({
  ...baseDay,
  activityByCurrency: [
    {
      currency: "CNY",
      expense: { amount: "0.00", currency: "CNY" },
      income: { amount, currency: "CNY" },
      net: { amount, currency: "CNY" },
      transactionCount: 1,
    },
  ],
  date,
  transactionCount: 1,
  transactionCountByKind: {
    balanceAdjustment: 0,
    expense: 0,
    income: 1,
    internalTransfer: 0,
  },
});

export const visibleText = (day: Locator, text: string) =>
  day.getByText(text, { exact: true }).filter({ visible: true });

export const financeCategories = CategoryResponse.array().parse([
  {
    id: "33333333-3333-4333-8333-333333333333",
    name: "Food",
    status: "active",
  },
  {
    id: "44444444-4444-4444-8444-444444444444",
    name: "Subscriptions",
    status: "archived",
  },
]);

export const financeTransactionPages = [
  TransactionHistoryPageResponse.parse({
    items: [
      {
        account: {
          id: financeAccounts[0]!.id,
          name: financeAccounts[0]!.name,
          status: financeAccounts[0]!.status,
        },
        categoryAllocations: [
          {
            amount: { amount: "8500.00", currency: "CNY" },
            category: null,
          },
        ],
        economicAmount: { amount: "8500.00", currency: "CNY" },
        id: "55555555-5555-4555-8555-555555555555",
        kind: "income",
        ledgerId: financeLedgers[0]!.id,
        note: "August salary",
        transactionDate: "2026-08-16",
      },
      {
        account: {
          id: financeAccounts[1]!.id,
          name: financeAccounts[1]!.name,
          status: financeAccounts[1]!.status,
        },
        categoryAllocations: [
          {
            amount: { amount: "12.99", currency: "USD" },
            category: {
              id: financeCategories[1]!.id,
              name: financeCategories[1]!.name,
              status: financeCategories[1]!.status,
            },
          },
        ],
        economicAmount: { amount: "12.99", currency: "USD" },
        id: "66666666-6666-4666-8666-666666666666",
        kind: "expense",
        ledgerId: financeLedgers[0]!.id,
        note: "Developer tool",
        transactionDate: "2026-08-15",
      },
    ],
    nextCursor: "opaque-browser-cursor",
  }),
  TransactionHistoryPageResponse.parse({
    items: [
      {
        destinationAccount: {
          id: financeAccounts[0]!.id,
          name: financeAccounts[0]!.name,
          status: financeAccounts[0]!.status,
        },
        destinationAmount: { amount: "500.00", currency: "CNY" },
        id: "77777777-7777-4777-8777-777777777777",
        kind: "internalTransfer",
        ledgerId: financeLedgers[0]!.id,
        note: null,
        sourceAccount: {
          id: "99999999-9999-4999-8999-999999999999",
          name: "Old wallet",
          status: "archived",
        },
        sourceAmount: { amount: "500.00", currency: "CNY" },
        transactionDate: "2026-08-14",
      },
      {
        account: {
          id: financeAccounts[0]!.id,
          name: financeAccounts[0]!.name,
          status: financeAccounts[0]!.status,
        },
        correctionDelta: { amount: "-27.00", currency: "CNY" },
        id: "88888888-8888-4888-8888-888888888888",
        kind: "balanceAdjustment",
        ledgerId: financeLedgers[0]!.id,
        note: "Balance correction",
        transactionDate: "2026-08-13",
      },
    ],
    nextCursor: null,
  }),
] as const;

export const mockOverviewDetails = async (page: Page) => {
  await page.route("**/api/finance/currencies", async (route) => {
    await route.fulfill({ json: financeCurrencies });
  });
  await page.route("**/api/finance/ledgers/*/accounts", async (route) => {
    await route.fulfill({ json: financeAccounts });
  });
  await page.route("**/api/finance/ledgers/*/categories", async (route) => {
    await route.fulfill({ json: financeCategories });
  });
  await page.route("**/api/finance/ledgers/*/transactions?*", async (route) => {
    const url = new URL(route.request().url());
    const date = url.searchParams.get("fromDate");
    const items = date?.endsWith("-16")
      ? financeTransactionPages[1]!.items.map((item) => ({
          ...item,
          transactionDate: date,
        }))
      : [];
    await route.fulfill({ json: { items, nextCursor: null } });
  });
};

export const longTransactionAccountName = "A".repeat(100);
export const longTransactionCategoryName = "C".repeat(100);
export const longTransactionAccount = AccountResponse.parse({
  ...financeAccounts[0]!,
  name: longTransactionAccountName,
});
export const longTransactionCategory = CategoryResponse.parse({
  ...financeCategories[0]!,
  name: longTransactionCategoryName,
});
export const longReferenceTransactionPage =
  TransactionHistoryPageResponse.parse({
    items: [
      {
        account: {
          id: longTransactionAccount.id,
          name: longTransactionAccount.name,
          status: longTransactionAccount.status,
        },
        categoryAllocations: [
          {
            amount: { amount: "8500.00", currency: "CNY" },
            category: {
              id: longTransactionCategory.id,
              name: longTransactionCategory.name,
              status: longTransactionCategory.status,
            },
          },
        ],
        economicAmount: { amount: "8500.00", currency: "CNY" },
        id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        kind: "income",
        ledgerId: financeLedgers[0]!.id,
        note: "Long reference regression",
        transactionDate: "2026-08-16",
      },
    ],
    nextCursor: null,
  });
