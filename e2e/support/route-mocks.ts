import type { Page } from "@playwright/test";

import {
  financeAccounts,
  financeCategories,
  financeCurrencies,
  financeLedgers,
} from "./finance-fixtures.ts";

export const mockJsonRoute = (page: Page, url: string, json: unknown) =>
  page.route(url, async (route) => {
    await route.fulfill({ json });
  });

export const mockFinanceLedgers = (page: Page) =>
  mockJsonRoute(page, "**/api/finance/ledgers", financeLedgers);

export const mockFinanceCurrencies = (page: Page) =>
  mockJsonRoute(page, "**/api/finance/currencies", financeCurrencies);

export const mockFinanceAccounts = (page: Page) =>
  mockJsonRoute(page, "**/api/finance/ledgers/*/accounts", financeAccounts);

export const mockFinanceCategories = (page: Page) =>
  mockJsonRoute(page, "**/api/finance/ledgers/*/categories", financeCategories);
