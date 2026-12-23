import { expect, test, type Locator, type Page } from "@playwright/test";

import {
  AccountResponse,
  TransactionHistoryPageResponse,
} from "../src/api/generated/schemas/index.ts";

import { waitForAnimations } from "./support/axe.ts";
import {
  collectBrowserErrors,
  expectNoAccessibilityViolations,
  expectNoBrowserErrors,
} from "./support/browser-assertions.ts";
import { mockCurrentUser } from "./support/console-fixtures.ts";
import { financeLedgers } from "./support/finance-fixtures.ts";
import {
  mockFinanceCategories,
  mockFinanceCurrencies,
  mockFinanceLedgers,
} from "./support/route-mocks.ts";

const ledger = financeLedgers[0]!;

const LONG_PREFIX =
  "Treasury operating reserve for regional settlement, payroll clearing and liquidity buffer — Desk 0";
const longName = (digit: number) => `${LONG_PREFIX}${digit}`;

const account = (
  id: string,
  name: string,
  nature: "asset" | "liability",
  currency: "CNY" | "USD" | "JPY",
  status: "active" | "archived",
  opening: string,
  current: string,
  trackingStartDate: string,
) =>
  AccountResponse.parse({
    currency,
    currentBalance: { amount: current, currency },
    id,
    name,
    nature,
    openingBalance: { amount: opening, currency },
    status,
    trackingStartDate,
  });

const DESK_01 = account(
  "10000000-0000-4000-8000-000000000001",
  longName(1),
  "asset",
  "CNY",
  "active",
  "10000.00",
  "1234567890123456.78",
  "2026-01-01",
);
const DESK_02 = account(
  "10000000-0000-4000-8000-000000000002",
  longName(2),
  "asset",
  "USD",
  "active",
  "250000.00",
  "9876543210987.65",
  "2024-03-15",
);
const DESK_03 = account(
  "10000000-0000-4000-8000-000000000003",
  longName(3),
  "asset",
  "JPY",
  "active",
  "500000",
  "9007199254740993",
  "2025-07-01",
);
const DESK_00_ARCHIVED = account(
  "10000000-0000-4000-8000-000000000004",
  longName(0),
  "asset",
  "CNY",
  "archived",
  "100000.00",
  "12345678901234567890.12",
  "2020-01-01",
);
const OPERATING = account(
  "10000000-0000-4000-8000-000000000005",
  "Operating cash",
  "asset",
  "CNY",
  "active",
  "1000.00",
  "18420.35",
  "2026-01-01",
);
const TRAVEL = account(
  "10000000-0000-4000-8000-000000000006",
  "Travel card",
  "liability",
  "USD",
  "active",
  "0.00",
  "-842.10",
  "2025-11-15",
);
const CORPORATE = account(
  "10000000-0000-4000-8000-000000000007",
  "Corporate card settlement",
  "liability",
  "CNY",
  "active",
  "0.00",
  "-9876543210.98",
  "2025-02-01",
);
const LEGACY_ARCHIVED = account(
  "10000000-0000-4000-8000-000000000008",
  "Legacy travel card",
  "liability",
  "USD",
  "archived",
  "0.00",
  "-120000.00",
  "2021-06-01",
);

const mixedAccounts = [
  DESK_01,
  DESK_02,
  DESK_03,
  DESK_00_ARCHIVED,
  OPERATING,
  TRAVEL,
  CORPORATE,
  LEGACY_ARCHIVED,
];

const viewportStates = [
  { collapsed: false, height: 900, name: "1024x900-expanded", width: 1024 },
  { collapsed: false, height: 800, name: "1280x800-expanded", width: 1280 },
  { collapsed: false, height: 900, name: "1440x900-expanded", width: 1440 },
  { collapsed: false, height: 1080, name: "1920x1080-expanded", width: 1920 },
  { collapsed: true, height: 900, name: "1024x900-collapsed", width: 1024 },
  { collapsed: true, height: 900, name: "1440x900-collapsed", width: 1440 },
] as const;

test.beforeEach(async ({ page }) => {
  await mockCurrentUser(page);
});

const mockAccounts = async (page: Page, accounts: unknown) => {
  await page.route("**/api/finance/ledgers/*/accounts", async (route) => {
    await route.fulfill({ json: accounts });
  });
};

const openAccounts = async (page: Page, accounts: unknown) => {
  await mockFinanceLedgers(page);
  await mockFinanceCurrencies(page);
  await mockAccounts(page, accounts);
  await page.goto(`/finance/accounts?ledger=${ledger.id}`);
};

const tabTo = async (page: Page, targetId: string) => {
  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  });
  for (let index = 0; index < 40; index += 1) {
    await page.keyboard.press("Tab");
    const activeId = await page.evaluate(
      () => document.activeElement?.id ?? "",
    );
    if (activeId === targetId) return index + 1;
  }
  throw new Error(`Tab did not reach #${targetId}`);
};

const moneyMetrics = (accounts: Locator, text: string) =>
  accounts
    .getByText(text, { exact: true })
    .first()
    .evaluate((element) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      const rects = [...range.getClientRects()].filter(
        (rect) => rect.width > 0 && rect.height > 0,
      );
      const lineTops = [...new Set(rects.map((rect) => Math.round(rect.top)))];
      let currencyTop: number | null = null;
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const value = node.textContent ?? "";
        const currencyIndex = value.lastIndexOf(" ");
        if (currencyIndex < 0) continue;
        const currencyRange = document.createRange();
        currencyRange.setStart(node, currencyIndex + 1);
        currencyRange.setEnd(node, value.length);
        const currencyRect = currencyRange.getBoundingClientRect();
        if (currencyRect.width > 0) {
          currencyTop = Math.round(currencyRect.top);
          break;
        }
      }
      const box = element.getBoundingClientRect();
      return {
        boxHeight: box.height,
        boxWidth: box.width,
        currencyTop,
        firstLineTop: rects[0] ? Math.round(rects[0].top) : null,
        lineCount: lineTops.length,
        text: element.textContent,
        whiteSpace: getComputedStyle(element).whiteSpace,
      };
    });

test("keeps tail-different Account names, single-unit Money, localization, and access usable across viewports", async ({
  page,
}, testInfo) => {
  test.setTimeout(150_000);
  const errors = collectBrowserErrors(page);
  const accounts = page.getByRole("region", { exact: true, name: "Accounts" });
  const longNames = [
    DESK_01.name,
    DESK_02.name,
    DESK_03.name,
    DESK_00_ARCHIVED.name,
  ];
  const moneyValues = [
    "1,234,567,890,123,456.78 CNY",
    "9,876,543,210,987.65 USD",
    "9,007,199,254,740,993 JPY",
    "18,420.35 CNY",
    "-842.10 USD",
    "-9,876,543,210.98 CNY",
    "12,345,678,901,234,567,890.12 CNY",
    "-120,000.00 USD",
  ];

  for (const state of viewportStates) {
    await test.step(state.name, async () => {
      await page.setViewportSize({ height: state.height, width: state.width });
      await openAccounts(page, mixedAccounts);

      await expect(
        accounts.getByRole("heading", { name: "启用的 Account" }),
      ).toBeVisible();
      await expect(
        accounts.getByRole("heading", { name: "已归档的 Account" }),
      ).toBeVisible();
      if (state.collapsed) {
        await page.getByRole("button", { name: "收起侧边栏" }).click();
        await expect(
          page.getByRole("button", { name: "展开侧边栏" }),
        ).toBeVisible();
        await waitForAnimations(page);
      }

      // Full tail-different names are visually complete, wrapped, and never clipped.
      const nameMetrics = await accounts.locator("h4").evaluateAll((nodes) =>
        nodes.map((node) => {
          const range = document.createRange();
          range.selectNodeContents(node);
          const rects = [...range.getClientRects()].filter(
            (rect) => rect.width > 0 && rect.height > 0,
          );
          const box = node.getBoundingClientRect();
          const style = getComputedStyle(node);
          return {
            clientWidth: node.clientWidth,
            lines: new Set(rects.map((rect) => Math.round(rect.top))).size,
            overflowX: style.overflowX,
            overflowWrap: style.overflowWrap,
            rangeLeft: Math.min(...rects.map((rect) => rect.left)),
            rangeRight: Math.max(...rects.map((rect) => rect.right)),
            right: box.right,
            left: box.left,
            scrollWidth: node.scrollWidth,
            text: node.textContent,
            textOverflow: style.textOverflow,
          };
        }),
      );
      for (const fullName of longNames) {
        const metric = nameMetrics.find((item) => item.text === fullName);
        expect(metric, `rendered name for ${fullName}`).toBeDefined();
        expect(metric!.lines).toBeGreaterThanOrEqual(1);
        expect(metric!.scrollWidth).toBeLessThanOrEqual(
          metric!.clientWidth + 1,
        );
        expect(metric!.textOverflow).not.toBe("ellipsis");
        expect(metric!.overflowX).not.toBe("hidden");
        expect(metric!.overflowWrap).toBe("anywhere");
        expect(metric!.rangeLeft).toBeGreaterThanOrEqual(metric!.left - 1);
        expect(metric!.rangeRight).toBeLessThanOrEqual(metric!.right + 1);
      }

      // Amount and currency stay on one line as a single readable unit.
      for (const money of moneyValues) {
        const metric = await moneyMetrics(accounts, money);
        expect(metric.text).toBe(money);
        expect(metric.whiteSpace).toBe("nowrap");
        expect(metric.lineCount, `${money} line count`).toBe(1);
        expect(metric.currencyTop, `${money} currency line`).toBe(
          metric.firstLineTop,
        );
      }

      // No page, region, card, or grid overflow; cards stay inside the region.
      const overflow = await accounts.evaluate((region) => {
        const regionBox = region.getBoundingClientRect();
        const doc = document.documentElement;
        const outside: Array<{ cls: string; tag: string; text: string }> = [];
        const scrollers: Array<{
          cls: string;
          clientWidth: number;
          overflowX: string;
          scrollWidth: number;
          tag: string;
          text: string;
        }> = [];
        const wrapperOverflow: Array<{
          clientWidth: number;
          scrollWidth: number;
        }> = [];
        for (const element of region.querySelectorAll<HTMLElement>("*")) {
          const style = getComputedStyle(element);
          const box = element.getBoundingClientRect();
          if (
            box.width > 0 &&
            (box.right > regionBox.right + 2 || box.left < regionBox.left - 2)
          ) {
            outside.push({
              cls: element.className,
              tag: element.tagName,
              text: (element.textContent ?? "").slice(0, 80),
            });
          }
          if (
            (style.overflowX === "auto" || style.overflowX === "scroll") &&
            element.scrollWidth > element.clientWidth + 1
          ) {
            scrollers.push({
              cls: element.className,
              clientWidth: element.clientWidth,
              overflowX: style.overflowX,
              scrollWidth: element.scrollWidth,
              tag: element.tagName,
              text: (element.textContent ?? "").slice(0, 80),
            });
          }
        }
        for (const article of region.querySelectorAll("article")) {
          const wrapper = article.parentElement;
          if (wrapper && wrapper.scrollWidth > wrapper.clientWidth + 1) {
            wrapperOverflow.push({
              clientWidth: wrapper.clientWidth,
              scrollWidth: wrapper.scrollWidth,
            });
          }
        }
        return {
          documentClientWidth: doc.clientWidth,
          documentScrollWidth: doc.scrollWidth,
          pageOverflowX: doc.scrollWidth > doc.clientWidth,
          regionClientWidth: region.clientWidth,
          regionScrollWidth: region.scrollWidth,
          scrollers,
          outside,
          wrapperOverflow,
        };
      });
      expect(overflow.pageOverflowX, "page horizontal overflow").toBe(false);
      expect(overflow.documentScrollWidth).toBeLessThanOrEqual(
        overflow.documentClientWidth,
      );
      expect(overflow.regionScrollWidth).toBeLessThanOrEqual(
        overflow.regionClientWidth + 1,
      );
      expect(overflow.scrollers, "horizontal scrollers").toEqual([]);
      expect(overflow.outside, "elements outside region").toEqual([]);
      expect(overflow.wrapperOverflow, "card overflow").toEqual([]);

      // Localized surface with correct language boundaries and dates.
      expect(
        await accounts.evaluate(
          (region) =>
            region.querySelector('[lang="zh-CN"]')?.getAttribute("lang") ??
            null,
        ),
      ).toBe("zh-CN");
      expect(
        await page
          .locator("#finance-title")
          .evaluate((heading) =>
            heading.closest("[lang]")?.getAttribute("lang"),
          ),
      ).toBe("en");
      await expect(
        accounts
          .getByRole("heading", { name: "启用的 Account" })
          .locator('span[lang="en"]'),
      ).toHaveText("Account");
      for (const label of ["当前余额", "期初余额", "跟踪起始日期"]) {
        await expect(
          accounts.getByText(label).filter({ visible: true }).first(),
        ).toBeVisible();
      }
      for (const date of ["2026年1月1日", "2024年3月15日", "2025年7月1日"]) {
        await expect(
          accounts.getByText(date).filter({ visible: true }).first(),
        ).toBeVisible();
      }
      await expect(
        accounts.getByText("已归档").filter({ visible: true }).first(),
      ).toBeVisible();
      const regionText = await accounts.evaluate(
        (region) => region.textContent ?? "",
      );
      expect(regionText).not.toContain("Active Accounts");
      expect(regionText).not.toContain("Archived Accounts");
      expect(regionText).not.toContain("2 of 2");

      // Keyboard reachability, menu identity header, and Escape focus return.
      const triggerId = `account-actions-${DESK_01.id}`;
      const tabs = await tabTo(page, triggerId);
      expect(tabs).toBeLessThanOrEqual(40);
      await expect(page.locator(`#${triggerId}`)).toBeFocused();
      await page.keyboard.press("Enter");
      const menu = page.getByRole("menu");
      await expect(menu).toBeVisible();
      await expect(menu).toContainText(DESK_01.name);
      await expect(menu).toContainText(`Account ID ${DESK_01.id}`);
      await page.keyboard.press("Escape");
      await expect(menu).not.toBeVisible();
      await expect(page.locator(`#${triggerId}`)).toBeFocused();

      await expectNoAccessibilityViolations(page, accounts, testInfo);
    });
  }

  expectNoBrowserErrors(errors);
});

test("identifies duplicate Account names with stable Account ID and keeps long or large rows overflow-free", async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000);
  const errors = collectBrowserErrors(page);
  const duplicates = [
    account(
      "20000000-0000-4000-8000-000000000001",
      "Shared reserve",
      "asset",
      "CNY",
      "active",
      "1000.00",
      "1000.00",
      "2026-01-01",
    ),
    account(
      "20000000-0000-4000-8000-000000000002",
      "Shared reserve",
      "asset",
      "CNY",
      "active",
      "2000.00",
      "2500.00",
      "2026-01-01",
    ),
    account(
      "20000000-0000-4000-8000-000000000003",
      "Shared reserve",
      "asset",
      "CNY",
      "archived",
      "0.00",
      "0.00",
      "2024-05-01",
    ),
  ];
  const unbrokenName =
    "MERIDIANTREASURYOPERATINGRESERVE2026REGIONAPACSETTLEMENTPAYROLLCLEARINGDESK0002ACCOUNTIDENTIFIER";
  const unbroken = account(
    "30000000-0000-4000-8000-000000000001",
    unbrokenName,
    "asset",
    "USD",
    "active",
    "250000.00",
    "12345678901234567891.12",
    "2024-03-15",
  );
  const largeBalance = account(
    "40000000-0000-4000-8000-000000000001",
    "Large balance reserve",
    "asset",
    "CNY",
    "active",
    "98765432109876543210.98",
    "12345678901234567890.12",
    "2023-02-02",
  );
  const dataset = [...duplicates, unbroken, largeBalance];
  const accounts = page.getByRole("region", { exact: true, name: "Accounts" });
  const firstLabel = `Shared reserve（Account ID ${duplicates[0]!.id}）`;
  const secondLabel = `Shared reserve（Account ID ${duplicates[1]!.id}）`;
  const thirdLabel = `Shared reserve（Account ID ${duplicates[2]!.id}）`;

  await page.setViewportSize({ height: 900, width: 1440 });
  await openAccounts(page, dataset);
  await expect(
    accounts.getByRole("heading", { name: "启用的 Account" }),
  ).toBeVisible();

  await test.step("stable visible short ID, accessible identity, and menu header", async () => {
    await expect(
      accounts.getByRole("article", { name: firstLabel }),
    ).toContainText("Account ID 00000001");
    await expect(
      accounts.getByRole("article", { name: secondLabel }),
    ).toContainText("Account ID 00000002");
    await expect(
      accounts.getByRole("article", { name: thirdLabel }),
    ).toContainText("Account ID 00000003");
    const firstRow = accounts.getByRole("article", { name: firstLabel });
    await expect(firstRow.locator("h4")).toHaveAttribute(
      "title",
      `Account ID ${duplicates[0]!.id}`,
    );
    await expect(
      accounts.getByRole("button", { name: `编辑 ${firstLabel}` }),
    ).toBeVisible();
    const actions = accounts.getByRole("button", {
      name: `Account 操作：${secondLabel}`,
    });
    await expect(actions).toBeVisible();

    const regionText = await accounts.evaluate(
      (region) => region.textContent ?? "",
    );
    expect(regionText).not.toMatch(/of 2|第 \d+ 个/);
    await expect(
      accounts.getByRole("heading", { name: "已归档的 Account" }),
    ).toContainText("Account");
    const description = accounts.getByText("Personal Ledger 中的 Accounts", {
      exact: true,
    });
    await expect(description).toBeVisible();
    await expect(
      accounts.getByRole("button", { name: "新建 Account" }),
    ).toBeEnabled();
    await expect(accounts.getByText("已归档").first()).toBeVisible();

    await actions.click();
    const menu = page.getByRole("menu");
    await expect(menu).toBeVisible();
    await expect(menu).toHaveAttribute("lang", "zh-CN");
    await expect(menu).toContainText("Shared reserve");
    await expect(menu).toContainText(`Account ID ${duplicates[1]!.id}`);
    await expect(
      page.getByRole("menuitem", {
        name: `更正 Account 性质或币种：${secondLabel}`,
      }),
    ).toBeVisible();
    await expect(
      page.getByRole("menuitem", {
        name: `查看 Transactions：${secondLabel}`,
      }),
    ).toBeVisible();
    await expect(
      page.getByRole("menuitem", {
        name: `归档 Account：${secondLabel}`,
      }),
    ).toBeVisible();
    await expectNoAccessibilityViolations(page, menu, testInfo);
    await page.keyboard.press("Escape");
    await expect(menu).not.toBeVisible();
    await expect(actions).toBeFocused();
  });

  await test.step("row order changes do not change Account identity", async () => {
    await mockAccounts(page, [...dataset].reverse());
    await page.reload();
    await expect(
      accounts.getByRole("article", { name: firstLabel }),
    ).toContainText("Account ID 00000001");
    await expect(
      accounts.getByRole("button", { name: `Account 操作：${firstLabel}` }),
    ).toBeVisible();
    await expect(
      accounts.getByRole("article", { name: secondLabel }),
    ).toContainText("Account ID 00000002");
    await expect(
      accounts.getByRole("article", { name: thirdLabel }),
    ).toContainText("Account ID 00000003");
  });

  await test.step("unbroken and 20-digit rows stay overflow-free with complete names", async () => {
    for (const viewport of [
      { height: 900, width: 1024 },
      { height: 900, width: 1440 },
    ]) {
      await page.setViewportSize(viewport);
      await page.reload();
      const unbrokenRow = accounts.getByRole("article", { name: unbrokenName });
      await expect(unbrokenRow).toBeVisible();
      await expect(unbrokenRow.locator("h4")).toContainText(unbrokenName);
      const metrics = await unbrokenRow.locator("h4").evaluate((element) => {
        const range = document.createRange();
        range.selectNodeContents(element);
        const rects = [...range.getClientRects()].filter(
          (rect) => rect.width > 0 && rect.height > 0,
        );
        const box = element.getBoundingClientRect();
        return {
          clientWidth: element.clientWidth,
          rangeLeft: Math.min(...rects.map((rect) => rect.left)),
          rangeRight: Math.max(...rects.map((rect) => rect.right)),
          scrollWidth: element.scrollWidth,
          left: box.left,
          right: box.right,
        };
      });
      expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.clientWidth + 1);
      expect(metrics.rangeLeft).toBeGreaterThanOrEqual(metrics.left - 1);
      expect(metrics.rangeRight).toBeLessThanOrEqual(metrics.right + 1);
      for (const money of [
        "98,765,432,109,876,543,210.98 CNY",
        "12,345,678,901,234,567,890.12 CNY",
        "12,345,678,901,234,567,891.12 USD",
      ]) {
        const metric = await moneyMetrics(accounts, money);
        expect(metric.lineCount, `${viewport.width} ${money}`).toBe(1);
        expect(metric.currencyTop).toBe(metric.firstLineTop);
      }
      const docOverflow = await page.evaluate(
        () =>
          document.documentElement.scrollWidth >
          document.documentElement.clientWidth,
      );
      expect(docOverflow).toBe(false);
      const regionOverflow = await accounts.evaluate((region) => ({
        regionOverflow: region.scrollWidth > region.clientWidth + 1,
        wrappers: [...region.querySelectorAll("article")].map((article) => ({
          clientWidth: article.parentElement?.clientWidth ?? 0,
          scrollWidth: article.parentElement?.scrollWidth ?? 0,
        })),
      }));
      expect(regionOverflow.regionOverflow).toBe(false);
      expect(
        regionOverflow.wrappers.filter(
          (wrapper) => wrapper.scrollWidth > wrapper.clientWidth + 1,
        ),
      ).toEqual([]);
      await expectNoAccessibilityViolations(page, accounts, testInfo);
    }
  });

  expectNoBrowserErrors(errors);
});

test("opens Account history with the exact account_id filter, focus target, and reload persistence", async ({
  page,
}, testInfo) => {
  test.setTimeout(90_000);
  const errors = collectBrowserErrors(page);
  const targetTransactionId = "aaaa1111-1111-4111-8111-111111111111";
  const otherTransactionId = "bbbb2222-2222-4222-8222-222222222222";
  const transactions = TransactionHistoryPageResponse.parse({
    items: [
      {
        account: {
          id: DESK_02.id,
          name: DESK_02.name,
          status: DESK_02.status,
        },
        categoryAllocations: [
          { amount: { amount: "1250.50", currency: "USD" }, category: null },
        ],
        economicAmount: { amount: "1250.50", currency: "USD" },
        id: targetTransactionId,
        kind: "expense",
        ledgerId: ledger.id,
        note: "Desk 02 supplier settlement",
        transactionDate: "2026-08-15",
      },
      {
        account: {
          id: OPERATING.id,
          name: OPERATING.name,
          status: OPERATING.status,
        },
        categoryAllocations: [
          { amount: { amount: "40.00", currency: "CNY" }, category: null },
        ],
        economicAmount: { amount: "40.00", currency: "CNY" },
        id: otherTransactionId,
        kind: "expense",
        ledgerId: ledger.id,
        note: "Operating cash purchase",
        transactionDate: "2026-08-14",
      },
    ],
    nextCursor: null,
  });
  const listRequests: string[] = [];

  await page.setViewportSize({ height: 900, width: 1440 });
  await mockFinanceLedgers(page);
  await mockFinanceCurrencies(page);
  await mockFinanceCategories(page);
  await mockAccounts(page, mixedAccounts);
  await page.route("**/api/finance/ledgers/*/transactions?*", async (route) => {
    const url = new URL(route.request().url());
    listRequests.push(url.search);
    const accountId = url.searchParams.get("accountId");
    const items = transactions.items.filter((item) => {
      if (accountId === DESK_02.id) return item.id === targetTransactionId;
      if (accountId === OPERATING.id) return item.id === otherTransactionId;
      return true;
    });
    await route.fulfill({ json: { items, nextCursor: null } });
  });
  await page.route("**/api/finance/ledgers/*/transactions/*", async (route) => {
    const id = new URL(route.request().url()).pathname.split("/").at(-1);
    const item = transactions.items.find((entry) => entry.id === id);
    await route.fulfill({ json: item, status: item ? 200 : 404 });
  });

  await page.goto(`/finance/accounts?ledger=${ledger.id}`);
  const accounts = page.getByRole("region", { exact: true, name: "Accounts" });
  await expect(
    accounts.getByRole("heading", { name: "启用的 Account" }),
  ).toBeVisible();
  await accounts
    .getByRole("button", { name: `Account 操作：${DESK_02.name}` })
    .click();
  const menu = page.getByRole("menu");
  await expect(menu).toContainText(DESK_02.name);
  await expect(menu).toContainText(`Account ID ${DESK_02.id}`);
  await page
    .getByRole("menuitem", { name: `查看 Transactions：${DESK_02.name}` })
    .click();

  await expect(page).toHaveURL(
    new RegExp(
      `/finance/transactions\\?ledger=${ledger.id}&account_id=${DESK_02.id}$`,
    ),
  );
  const transactionsRegion = page.getByRole("region", {
    exact: true,
    name: "Transactions",
  });
  await expect(transactionsRegion).toBeVisible();
  await expect(page.locator("#finance-title")).toBeFocused();
  await expect
    .poll(() =>
      listRequests.some(
        (search) =>
          search.includes(`accountId=${DESK_02.id}`) &&
          search.includes("pageSize=50"),
      ),
    )
    .toBe(true);
  expect(
    listRequests.every(
      (search) =>
        !search.includes("accountId=") ||
        search.includes(`accountId=${DESK_02.id}`),
    ),
  ).toBe(true);
  const appliedFilters = page.getByRole("group", { name: "已应用筛选" });
  await expect(appliedFilters).toContainText(`Account ${DESK_02.name}`);
  const accountSelect = page.getByRole("combobox", { name: "Account" });
  await expect(accountSelect).toHaveValue(DESK_02.id);
  expect(
    await accountSelect.evaluate(
      (select) => (select as HTMLSelectElement).selectedOptions[0]?.textContent,
    ),
  ).toContain(DESK_02.name);
  await expect(
    transactionsRegion.getByText("Operating cash purchase"),
  ).toHaveCount(0);
  await expect(
    transactionsRegion
      .getByText("Desk 02 supplier settlement")
      .filter({ visible: true })
      .first(),
  ).toBeVisible();

  const viewLink = page.locator(
    `#transaction-history-view-${targetTransactionId}`,
  );
  await expect(viewLink).toBeVisible();
  await viewLink.click();

  await expect(page).toHaveURL(
    new RegExp(
      `/finance/transactions/${targetTransactionId}\\?ledger=${ledger.id}&account_id=${DESK_02.id}$`,
    ),
  );
  const backLink = page.getByRole("link", { name: "返回 Transactions" });
  await expect(backLink).toHaveAttribute(
    "href",
    `/finance/transactions?ledger=${ledger.id}&account_id=${DESK_02.id}`,
  );
  await expect(
    page.getByRole("article", { name: "Transaction 明细" }),
  ).toContainText(DESK_02.name);
  await backLink.click();
  await expect(page).toHaveURL(
    new RegExp(
      `/finance/transactions\\?ledger=${ledger.id}&account_id=${DESK_02.id}$`,
    ),
  );
  await expect(
    page.locator(`#transaction-history-view-${targetTransactionId}`),
  ).toBeFocused();

  await page.reload();
  await expect(page).toHaveURL(
    new RegExp(
      `/finance/transactions\\?ledger=${ledger.id}&account_id=${DESK_02.id}$`,
    ),
  );
  await expect(
    transactionsRegion
      .getByText("Desk 02 supplier settlement")
      .filter({ visible: true })
      .first(),
  ).toBeVisible();
  await expect(
    transactionsRegion.getByText("Operating cash purchase"),
  ).toHaveCount(0);
  await expect(page.getByRole("group", { name: "已应用筛选" })).toContainText(
    `Account ${DESK_02.name}`,
  );
  await expect(page.getByRole("combobox", { name: "Account" })).toHaveValue(
    DESK_02.id,
  );
  expect(
    listRequests.some((search) => search.includes(`accountId=${DESK_02.id}`)),
  ).toBe(true);
  await expectNoAccessibilityViolations(page, transactionsRegion, testInfo);
  expectNoBrowserErrors(errors);
});
