import { AxeBuilder } from "@axe-core/playwright";
import {
  expect,
  test,
  type Locator,
  type Page,
  type TestInfo,
} from "@playwright/test";

import {
  AccountResponse,
  AdjustmentSubmissionReceipt,
  BalanceAdjustmentContextResponse,
  CategoryResponse,
  CurrencyResponse,
  FinanceTransactionResponse,
  FinanceOverviewResponse,
  LedgerResponse,
  MeResponse,
  TransactionHistoryPageResponse,
  UserResponse,
} from "../src/api/generated/schemas/index.ts";
import { partitionFailedResourceLoads } from "../src/test/browser-errors.ts";
import {
  createdAccountReceipt,
  createdCategoryReceipt,
  createdLedgerReceipt,
  createdTransactionReceipt,
  rejectedNestedProblem,
} from "../src/test/submission-fixtures.ts";

const accessibilityTags = [
  "wcag2a",
  "wcag2aa",
  "wcag21a",
  "wcag21aa",
  "wcag22aa",
] as const;

type AxeResults = Awaited<ReturnType<AxeBuilder["analyze"]>>;

const currentUser = MeResponse.parse({
  displayName: "Core Console Operator",
  email: "operator@example.com",
  id: "edb4ee80-17c6-46b5-863e-2afa18e84043",
  username: "operator",
});

const managedUsers = UserResponse.array().parse([
  {
    displayName: "Core Console Operator",
    email: "operator@example.com",
    id: currentUser.id,
    identityIssuer: "local-development",
    identitySubject: "operator",
    status: "active",
    username: "operator",
  },
  {
    displayName: "Alice Smith",
    email: "alice@example.com",
    id: "a40a626a-99f1-4e81-940b-66f9e0d45c90",
    identityIssuer: "local-development",
    identitySubject: "alice",
    status: "active",
    username: "asmith",
  },
  {
    displayName: "Bob Jones",
    email: "bob@example.com",
    id: "b9aa59ad-aa6b-49f5-9f4c-8ed071ea3f74",
    identityIssuer: "local-development",
    identitySubject: "bob",
    status: "inactive",
    username: "bjones",
  },
]);

const financeLedgers = LedgerResponse.array().parse([
  {
    id: "a40a626a-99f1-4e81-940b-66f9e0d45c90",
    name: "Personal",
  },
]);

const financeCurrencies = CurrencyResponse.array().parse([
  { code: "CNY", minorUnit: 2 },
  { code: "JPY", minorUnit: 0 },
  { code: "USD", minorUnit: 2 },
]);

const financeAccounts = AccountResponse.array().parse([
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

const financeOverviewForMonth = (month: string) =>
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

const singleCurrencyEconomicDay = (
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

const visibleText = (day: Locator, text: string) =>
  day.getByText(text, { exact: true }).filter({ visible: true });

const financeCategories = CategoryResponse.array().parse([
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

const financeTransactionPages = [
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

const mockOverviewDetails = async (page: Page) => {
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

const longTransactionAccountName = "A".repeat(100);
const longTransactionCategoryName = "C".repeat(100);
const longTransactionAccount = AccountResponse.parse({
  ...financeAccounts[0]!,
  name: longTransactionAccountName,
});
const longTransactionCategory = CategoryResponse.parse({
  ...financeCategories[0]!,
  name: longTransactionCategoryName,
});
const longReferenceTransactionPage = TransactionHistoryPageResponse.parse({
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

test.beforeEach(async ({ page }) => {
  await page.route("**/api/me", async (route) => {
    await route.fulfill({ json: currentUser });
  });
});

const collectBrowserErrors = (page: Page) => {
  const pageErrors: string[] = [];
  const consoleErrors: string[] = [];
  const consoleErrorLocations: string[] = [];

  page.on("pageerror", (error) => {
    pageErrors.push(error.stack ?? error.message);
  });
  page.on("console", (message) => {
    if (message.type() === "error") {
      consoleErrors.push(message.text());
      consoleErrorLocations.push(message.location().url);
    }
  });

  return { consoleErrorLocations, consoleErrors, pageErrors };
};

const expectNoBrowserErrors = (
  errors: ReturnType<typeof collectBrowserErrors>,
) => {
  expect(errors.pageErrors, "unexpected page errors").toEqual([]);
  expect(errors.consoleErrors, "unexpected console errors").toEqual([]);
};

const expectLanguage = async (surface: Locator, language: "en" | "zh-CN") => {
  await expect(surface).toBeVisible();
  await expect
    .poll(() =>
      surface.evaluate((element) =>
        element.closest("[lang]")?.getAttribute("lang"),
      ),
    )
    .toBe(language);
};

const expectEntirelyVisibleAndUnobscured = async (
  target: Locator,
  viewport: { width: number; height: number },
) => {
  const box = await target.boundingBox();
  expect(box, "target has measurable bounds").not.toBeNull();
  expect(
    box!.x,
    "target starts inside the viewport horizontally",
  ).toBeGreaterThanOrEqual(0);
  expect(
    box!.y,
    "target starts inside the viewport vertically",
  ).toBeGreaterThanOrEqual(0);
  expect(
    box!.x + box!.width,
    "target ends inside the viewport horizontally",
  ).toBeLessThanOrEqual(viewport.width);
  expect(
    box!.y + box!.height,
    "target ends inside the viewport vertically",
  ).toBeLessThanOrEqual(viewport.height);

  const inset = Math.min(8, box!.width / 4, box!.height / 4);
  const points = [
    { x: box!.x + inset, y: box!.y + inset },
    { x: box!.x + box!.width - inset, y: box!.y + inset },
    { x: box!.x + inset, y: box!.y + box!.height - inset },
    { x: box!.x + box!.width - inset, y: box!.y + box!.height - inset },
    { x: box!.x + box!.width / 2, y: box!.y + box!.height / 2 },
  ];
  for (const point of points) {
    expect(
      await target.evaluate((element, { x, y }) => {
        const hit = document.elementFromPoint(x, y);
        return hit === element || element.contains(hit);
      }, point),
      `target is unobscured at ${Math.round(point.x)},${Math.round(point.y)}`,
    ).toBe(true);
  }
};

const formatAxeViolations = (violations: AxeResults["violations"]) =>
  violations
    .map(({ help, id, impact, nodes }) => {
      const targets = nodes
        .map(({ target }) => `  target: ${target.join(" > ")}`)
        .join("\n");

      return `- ${id} [${impact ?? "unknown"}]: ${help}\n${targets}`;
    })
    .join("\n");

const expectNoAccessibilityViolations = async (
  page: Page,
  surface: Locator,
  testInfo: TestInfo,
) => {
  await surface.waitFor({ state: "visible" });
  await page.locator("body").evaluate(async (element) => {
    await Promise.all(
      element
        .getAnimations({ subtree: true })
        .map((animation: { finished: Promise<unknown> }) =>
          animation.finished.catch(() => undefined),
        ),
    );
  });

  const results = await new AxeBuilder({ page })
    .withTags([...accessibilityTags])
    .analyze();

  if (results.violations.length === 0) {
    return;
  }

  await testInfo.attach("axe-results", {
    body: JSON.stringify(results, null, 2),
    contentType: "application/json",
  });
  expect(
    results.violations.length,
    `axe accessibility violations:\n${formatAxeViolations(results.violations)}`,
  ).toBe(0);
};

test("opens the home page", async ({ page }, testInfo) => {
  const errors = collectBrowserErrors(page);
  const sidebar = page.getByRole("complementary", {
    name: "Core Console 侧边栏",
  });

  await page.goto("/");

  await expect(
    page.getByRole("heading", { level: 1, name: "Home" }),
  ).toBeVisible();
  await expect(page.getByText("欢迎使用 Core Console。")).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expectLanguage(page.getByText("欢迎使用 Core Console。"), "zh-CN");
  await expectLanguage(sidebar, "zh-CN");
  await expectLanguage(page.getByRole("heading", { name: "Home" }), "en");
  await expect(sidebar).toBeVisible();
  await expect(page.getByRole("button", { name: "收起侧边栏" })).toBeVisible();
  await expect(page.getByRole("button", { name: "收起侧边栏" })).toHaveCSS(
    "background-color",
    "rgba(0, 0, 0, 0)",
  );
  await expectNoAccessibilityViolations(page, sidebar, testInfo);
  await page.getByRole("button", { name: "收起侧边栏" }).click();
  await expect(page.getByRole("button", { name: "展开侧边栏" })).toBeVisible();
  await expectNoAccessibilityViolations(page, sidebar, testInfo);
  expectNoBrowserErrors(errors);
});

for (const width of [1024, 1280, 1600]) {
  test(`preserves sidebar hover, keyboard, and layout at ${width}px`, async ({
    page,
  }, testInfo) => {
    const errors = collectBrowserErrors(page);
    await page.setViewportSize({ width, height: 1024 });
    await page.goto("/");

    const home = page.getByRole("heading", { level: 1, name: "Home" });
    const sidebar = page.getByRole("complementary", {
      name: "Core Console 侧边栏",
    });
    const navigation = page.getByRole("navigation", { name: "主导航" });
    const toggle = page.getByRole("button", { name: "收起侧边栏" });

    await expect(home).toBeVisible();
    await expect(sidebar).toHaveCSS("width", "240px");
    await expect(toggle).toHaveAttribute("aria-controls", "app-sidebar");
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expect(toggle).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    await expect(navigation.getByRole("link")).toHaveCount(3);
    await expect(
      navigation.getByRole("link", { name: "Home" }),
    ).toHaveAttribute("aria-current", "page");
    await expect(navigation.getByText("Settings")).toBeVisible();
    await expect(
      navigation.getByRole("link", { name: "Settings" }),
    ).toHaveCount(0);

    await toggle.hover();
    await expect(toggle).toHaveCSS("background-color", "rgb(243, 243, 254)");
    await expect(page.getByText("收起侧边栏", { exact: true })).toBeVisible();
    await expectLanguage(
      page.getByText("收起侧边栏", { exact: true }),
      "zh-CN",
    );
    await home.hover();
    await expect(toggle).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");

    await navigation.getByRole("link", { name: "Home" }).focus();
    await page.keyboard.press("Tab");
    await expect(navigation.getByRole("link", { name: "Users" })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(
      navigation.getByRole("link", { name: "Finance" }),
    ).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(toggle).toBeFocused();
    await expect(toggle).toHaveCSS("border-color", "rgb(0, 74, 198)");
    await expect(toggle).not.toHaveCSS("box-shadow", "none");
    await expect(toggle).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");

    await page.keyboard.press("Space");
    const expand = page.getByRole("button", { name: "展开侧边栏" });
    await expect(expand).toBeFocused();
    await expect(expand).toHaveAttribute("aria-expanded", "false");
    await expect(sidebar).toHaveCSS("width", "56px");
    await expect(expand).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    await expand.hover();
    await expect(expand).toHaveCSS("background-color", "rgb(243, 243, 254)");
    await home.hover();
    await expect(expand).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    await expectNoAccessibilityViolations(page, sidebar, testInfo);

    await page.keyboard.press("Enter");
    await expect(toggle).toBeFocused();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expect(sidebar).toHaveCSS("width", "240px");
    await expect(page).toHaveURL("/");
    await expect(page.getByRole("main")).toHaveCSS("min-width", "0px");
    expect(
      await page.locator("body").evaluate((body) => body.scrollWidth),
    ).toBe(width);
    await expectNoAccessibilityViolations(page, sidebar, testInfo);
    expectNoBrowserErrors(errors);
  });
}

for (const width of [1024, 1280, 1600]) {
  test(`keeps Users headings, identity, and actions readable at ${width}px`, async ({
    page,
  }, testInfo) => {
    const errors = collectBrowserErrors(page);
    await page.setViewportSize({ width, height: 1024 });
    await page.route("**/api/users", async (route) => {
      await route.fulfill({
        json: [
          ...managedUsers,
          {
            ...managedUsers[1],
            id: "11111111-1111-4111-8111-111111111111",
            displayName: "Alexandra with a very long display name",
            username: "alexandra.with.a.long.username",
            email: "alexandra.with.a.long.email@example.com",
          },
        ],
      });
    });
    await page.goto("/users");

    const table = page.getByRole("table");
    const alice = table.getByRole("row").filter({ hasText: "Alice Smith" });
    const action = alice.getByRole("button", {
      name: "Actions for Alice Smith",
    });
    await expect(action).toBeVisible();

    for (const expanded of [true, false]) {
      if (!expanded) {
        await page.getByRole("button", { name: "收起侧边栏" }).click();
      }
      await expect(
        page.getByRole("complementary", { name: "Core Console 侧边栏" }),
      ).toHaveCSS("width", expanded ? "240px" : "56px");

      for (const heading of await table.getByRole("columnheader").all()) {
        const fits = await heading.evaluate((element) => {
          const range = document.createRange();
          range.selectNodeContents(element);
          const text = range.getBoundingClientRect();
          const cell = element.getBoundingClientRect();
          const style = getComputedStyle(element);
          return (
            text.left >= cell.left + parseFloat(style.paddingLeft) - 1 &&
            text.right <= cell.right - parseFloat(style.paddingRight) + 1
          );
        });
        expect(fits).toBe(true);
      }
      for (const cell of await alice.getByRole("cell").all()) {
        expect(
          await cell.evaluate(
            (element) => element.scrollWidth <= element.clientWidth,
          ),
        ).toBe(true);
      }
      for (const button of await table.getByRole("button").all()) {
        expect(
          await button.evaluate((element) => {
            const cell = element.closest("td")!;
            const bounds = cell.getBoundingClientRect();
            const control = element.getBoundingClientRect();
            const style = getComputedStyle(cell);
            return (
              control.left >= bounds.left + parseFloat(style.paddingLeft) - 1 &&
              control.right <= bounds.right - parseFloat(style.paddingRight) + 1
            );
          }),
        ).toBe(true);
      }
      expect(
        await table.evaluate((element) => {
          const container = element.parentElement!;
          return container.scrollWidth <= container.clientWidth;
        }),
      ).toBe(true);
      expect(
        await page.locator("body").evaluate((element) => element.scrollWidth),
      ).toBe(width);

      await page.getByRole("button", { name: "Add user" }).focus();
      await page.keyboard.press("Tab");
      await expect(
        table.getByRole("button", {
          name: "Actions for Core Console Operator",
        }),
      ).toBeFocused();
      await page.keyboard.press("Tab");
      await expect(action).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(page.getByRole("menuitem", { name: "Edit" })).toBeFocused();
      await page.keyboard.press("ArrowDown");
      await expect(
        page.getByRole("menuitem", { name: "Deactivate" }),
      ).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(action).toBeFocused();
      await expectNoAccessibilityViolations(
        page,
        page.getByRole("main"),
        testInfo,
      );
      await page.screenshot({
        path: testInfo.outputPath(
          `users-${expanded ? "expanded" : "collapsed"}.png`,
        ),
      });
    }
    expectNoBrowserErrors(errors);
  });
}

for (const state of ["empty", "database failure", "generic failure"] as const) {
  test(`distinguishes Users loading from ${state}`, async ({
    page,
  }, testInfo) => {
    const errors = collectBrowserErrors(page);
    await page.setViewportSize({ width: 1024, height: 1024 });
    let releaseUsers!: () => void;
    const usersReady = new Promise<void>((resolve) => {
      releaseUsers = resolve;
    });
    let requests = 0;
    await page.route("**/api/users", async (route) => {
      requests += 1;
      await usersReady;
      await route.fulfill(
        state === "empty"
          ? { json: [] }
          : {
              status: 503,
              json: {
                code:
                  state === "database failure"
                    ? "database_unavailable"
                    : "unknown_error",
                detail:
                  "Database host db.internal.example refused the connection.",
                status: 503,
                title: "Service Unavailable",
                type: "about:blank",
              },
            },
      );
    });
    await page.goto("/users");

    const main = page.getByRole("main");
    const table = main.getByRole("table");
    const loading = table.getByRole("status");
    const addUser = main.getByRole("button", { name: "Add user" });
    await expect(loading).toHaveText("Loading users…");
    await expect(loading).toBeVisible();
    await expect(table.getByRole("alert")).toHaveCount(0);
    await expect(table.getByText("No users.", { exact: true })).toHaveCount(0);
    await addUser.focus();
    await expectNoAccessibilityViolations(page, main, testInfo);
    await page.screenshot({ path: testInfo.outputPath("users-loading.png") });

    const loadingColor = await loading.evaluate(
      (element) => getComputedStyle(element).color,
    );
    releaseUsers();

    if (state === "empty") {
      await expect(table.getByText("No users.", { exact: true })).toBeVisible();
      const description = table.getByText(
        "Users will appear here after they are added.",
      );
      await expect(description).toBeVisible();
      await expect(description).toHaveCSS("color", loadingColor);
      await expect(table.getByRole("alert")).toHaveCount(0);
    } else {
      const alert = table.getByRole("alert");
      await expect(alert).toBeVisible({ timeout: 15_000 });
      await expect(alert.getByText("Unable to load users")).toBeVisible();
      await expect(
        alert.getByText(
          state === "database failure"
            ? "Core Console cannot reach the user database. Try again later."
            : "Users could not be loaded.",
          { exact: true },
        ),
      ).toBeVisible();
      await expect(alert).not.toHaveCSS("color", loadingColor);
      await expect(alert.locator('svg[aria-hidden="true"]')).toBeVisible();
      await expect(table.getByText("No users.", { exact: true })).toHaveCount(
        0,
      );
      await expect(main.getByText(/db\.internal/)).toHaveCount(0);
    }
    await expect(loading).toHaveCount(0);
    await expect(table.getByRole("columnheader")).toHaveCount(5);
    await expect(addUser).toBeFocused();
    expect(
      await table.evaluate((element) => {
        const container = element.parentElement!;
        return container.scrollWidth <= container.clientWidth;
      }),
    ).toBe(true);
    await expectNoAccessibilityViolations(page, main, testInfo);
    await page.screenshot({ path: testInfo.outputPath(`users-${state}.png`) });

    await page.keyboard.press("Enter");
    const dialog = page.getByRole("dialog", { name: "Add user" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByLabel("Display name")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(dialog).not.toBeVisible();
    await expect(addUser).toBeFocused();

    expect(errors.pageErrors).toEqual([]);
    expect(errors.consoleErrors).toEqual(
      state === "empty"
        ? []
        : Array.from({ length: requests }, () =>
            expect.stringMatching(/Failed to load resource:.*503/),
          ),
    );
  });
}

test("opens Users management in the production shell", async ({
  page,
}, testInfo) => {
  const errors = collectBrowserErrors(page);
  await page.route("**/api/users", async (route) => {
    await route.fulfill({ json: managedUsers });
  });
  const sidebar = page.getByRole("complementary", {
    name: "Core Console 侧边栏",
  });

  await page.goto("/users");

  await expect(
    page.getByRole("heading", { level: 1, name: "Users" }),
  ).toBeVisible();
  await expect(
    page.getByRole("cell", { exact: true, name: "Alice Smith" }),
  ).toBeVisible();
  await expect(page.getByRole("cell", { name: "Inactive" })).toBeVisible();
  await expectLanguage(page.getByRole("cell", { name: "Inactive" }), "en");
  await expect(page.getByRole("link", { name: "Users" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expectNoAccessibilityViolations(page, sidebar, testInfo);

  await page.getByRole("button", { name: "Add user" }).click();
  const dialog = page.getByRole("dialog", { name: "Add user" });
  await expect(dialog).toBeVisible();
  await expectLanguage(dialog, "en");
  await expect(dialog.getByLabel("Identity issuer *")).toBeEditable();
  await expectNoAccessibilityViolations(page, dialog, testInfo);
  await dialog.press("Escape");
  await expect(dialog).not.toBeVisible();

  expectNoBrowserErrors(errors);
});

test("focuses the first Ledger name after client validation and allows keyboard correction", async ({
  page,
}, testInfo) => {
  const errors = collectBrowserErrors(page);
  const submitted: unknown[] = [];
  let ledgers: typeof financeLedgers = [];
  await mockOverviewDetails(page);
  await page.route("**/api/finance/ledgers", async (route) => {
    if (route.request().method() === "POST") {
      submitted.push(route.request().postDataJSON());
      ledgers = [financeLedgers[0]!];
      await route.fulfill({
        json: createdLedgerReceipt(
          route.request().headers()["idempotency-key"]!,
          financeLedgers[0]!.id,
        ),
        status: 201,
      });
    } else await route.fulfill({ json: ledgers });
  });
  await page.route(
    "**/api/finance/ledgers/*/overview?month=*",
    async (route) => {
      const month = new URL(route.request().url()).searchParams.get("month")!;
      await route.fulfill({ json: financeOverviewForMonth(month) });
    },
  );
  await page.goto("/finance/overview");
  const name = page.getByRole("textbox", { name: "Ledger name" });
  const submit = page.getByRole("button", { name: "Create Ledger" });
  await name.fill("   ");
  await submit.click();

  await expect(name).toBeFocused();
  await expect(name).toHaveValue("   ");
  await expect(
    page.getByText("Enter a Ledger name.", { exact: true }),
  ).toBeVisible();
  await expect(name).toHaveAttribute("aria-invalid", "true");
  await expect(name).toHaveAttribute(
    "aria-errormessage",
    "first-ledger-name-error",
  );
  await expect(name).toHaveAccessibleDescription(
    "Use a distinct name you will recognize. Enter a Ledger name.",
  );
  expect(submitted).toEqual([]);
  await expectNoAccessibilityViolations(page, name, testInfo);

  await page.keyboard.press("Tab");
  await expect(submit).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(name).toBeFocused();
  await expect(name).toHaveValue("   ");
  expect(submitted).toEqual([]);

  await page.keyboard.type("Personal");
  await expect(name).toHaveValue("   Personal");
  await page.keyboard.press("Tab");
  await expect(submit).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(new RegExp(`ledger=${financeLedgers[0]!.id}`));
  expect(submitted).toEqual([{ name: "Personal" }]);
  expectNoBrowserErrors(errors);
});

test("opens Finance with shared Ledger context", async ({ page }, testInfo) => {
  const errors = collectBrowserErrors(page);
  await mockOverviewDetails(page);
  await page.route("**/api/finance/ledgers", async (route) => {
    await route.fulfill({ json: financeLedgers });
  });
  await page.route(
    "**/api/finance/ledgers/*/overview?month=*",
    async (route) => {
      const month = new URL(route.request().url()).searchParams.get("month")!;
      await route.fulfill({ json: financeOverviewForMonth(month) });
    },
  );
  const finance = page.getByRole("region", { name: "Overview" });

  await page.goto("/finance/overview");

  await expect(page).toHaveURL(
    new RegExp(
      `/finance/overview\\?ledger=${financeLedgers[0]!.id}&month=\\d{4}-\\d{2}&date=\\d{4}-\\d{2}-\\d{2}$`,
    ),
  );
  await expect(page.getByRole("button", { name: "Personal" })).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Finance", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  await expect(
    finance.getByRole("navigation", { name: "Finance navigation" }),
  ).toBeVisible();
  await expectLanguage(finance, "en");
  await expectNoAccessibilityViolations(page, finance, testInfo);
  expectNoBrowserErrors(errors);
});

test("enables Other transaction actions at full contrast and preserves keyboard dismissal", async ({
  page,
}, testInfo) => {
  const errors = collectBrowserErrors(page);
  await mockOverviewDetails(page);
  let releaseAccounts!: () => void;
  const accountsReady = new Promise<void>((resolve) => {
    releaseAccounts = resolve;
  });
  await page.route("**/api/finance/ledgers", async (route) => {
    await route.fulfill({ json: financeLedgers });
  });
  await page.route("**/api/finance/ledgers/*/accounts", async (route) => {
    await accountsReady;
    await route.fulfill({ json: financeAccounts });
  });
  await page.route(
    "**/api/finance/ledgers/*/overview?month=*",
    async (route) => {
      const month = new URL(route.request().url()).searchParams.get("month")!;
      await route.fulfill({ json: financeOverviewForMonth(month) });
    },
  );
  await page.goto("/finance/overview");
  const trigger = page.getByRole("button", {
    name: "其他 Transaction 操作",
    exact: true,
  });
  await expect(trigger).toBeDisabled();
  await expect(trigger).toHaveCSS("opacity", "0.5");
  // Observe the actual enabled frame; eventual opacity assertions miss the fade.
  const triggerId = await trigger.getAttribute("id");
  await page.evaluate(`(() => {
    const element = document.getElementById(${JSON.stringify(triggerId)});
    window.firstEnabledOpacity = new Promise((resolve) => {
      const observer = new MutationObserver(() => {
        if (!element.disabled) {
          observer.disconnect();
          resolve(getComputedStyle(element).opacity);
        }
      });
      observer.observe(element, {
        attributes: true,
        attributeFilter: ["disabled"],
      });
    });
  })()`);
  releaseAccounts();
  const firstEnabledOpacity = await page.evaluate<string>(
    "window.firstEnabledOpacity",
  );
  expect(firstEnabledOpacity).toBe("1");
  await expect(trigger).toBeEnabled();
  await expect(trigger).toHaveAttribute("aria-haspopup", "menu");
  await expectNoAccessibilityViolations(page, trigger, testInfo);
  await trigger.press("Enter");
  const menu = page.getByRole("menu");
  await expect(menu).toBeVisible();
  await expect(
    menu.getByRole("menuitem", { name: "Balance Adjustment", exact: true }),
  ).toBeEnabled();
  await menu.press("Escape");
  await expect(menu).not.toBeVisible();
  await expect(trigger).toBeFocused();
  expectNoBrowserErrors(errors);
});

test("keeps the Finance Calendar and Quick Entry shortcut usable in the expanded 1024px shell", async ({
  page,
}, testInfo) => {
  const errors = collectBrowserErrors(page);
  let createRequests = 0;
  await mockOverviewDetails(page);
  await page.setViewportSize({ height: 900, width: 1024 });
  await page.route("**/api/finance/ledgers", async (route) => {
    await route.fulfill({ json: financeLedgers });
  });
  await page.route(
    "**/api/finance/ledgers/*/overview?month=*",
    async (route) => {
      const month = new URL(route.request().url()).searchParams.get("month")!;
      await route.fulfill({ json: financeOverviewForMonth(month) });
    },
  );
  await page.route("**/api/finance/ledgers/*/transactions", async (route) => {
    if (route.request().method() === "POST") {
      createRequests += 1;
      await route.fulfill({ json: {}, status: 500 });
      return;
    }
    await route.fallback();
  });
  const overview = page.getByRole("region", { exact: true, name: "Overview" });
  await page.goto(
    `/finance/overview?ledger=${financeLedgers[0]!.id}&month=2026-08&date=2026-08-16`,
  );
  const initialUrl = page.url();
  const calendar = overview.getByRole("grid", {
    name: "2026年8月记账日历",
  });
  const quickEntry = overview.getByRole("form", { name: "快速记账" });
  const amount = quickEntry.getByRole("textbox", { name: "金额" });
  const note = quickEntry.getByRole("textbox", { name: "备注" });
  await expect(page.getByRole("button", { name: "收起侧边栏" })).toBeVisible();
  await expect(calendar).toBeVisible();
  const calendarBox = await calendar.boundingBox();
  const overviewBox = await overview.boundingBox();
  expect(calendarBox!.width).toBeGreaterThanOrEqual(overviewBox!.width - 2);
  await expect(quickEntry).toBeVisible();
  await expect(
    overview.getByRole("region", { name: "当日明细" }).getByRole("listitem"),
  ).toHaveCount(2);
  await expect(calendar.getByRole("button")).toHaveCount(31);
  await expect(
    calendar.getByRole("button", {
      name: /2026-08-16.*已选.*2 笔 Transaction.*Internal Transfer.*Balance Adjustment.*CNY、USD/,
    }),
  ).toBeVisible();
  await expect(
    overview
      .getByRole("region", { name: "当前资产与负债" })
      .getByRole("cell", { name: "21,620.35 CNY" })
      .first(),
  ).toBeVisible();
  await expect(
    overview
      .getByRole("region", { name: "当前资产与负债" })
      .getByRole("cell", { name: "-842.10 USD" }),
  ).toBeVisible();
  await amount.fill("99.25");
  await note.fill("Draft stays");
  await quickEntry.getByRole("button", { name: "收入", exact: true }).click();
  const drilldown = page.getByRole("link", { name: "查看本月流水" });
  await drilldown.focus();
  await page.keyboard.press("Tab");
  const shortcut = page.getByRole("button", { name: "记一笔", exact: true });
  await expect(shortcut).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(amount).toBeFocused();
  await expect(amount).toBeInViewport();
  await expect(amount).toHaveValue("99.25");
  await expect(note).toHaveValue("Draft stays");
  await expect(
    quickEntry.getByRole("button", { name: "收入", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(page).toHaveURL(initialUrl);
  await expect(
    calendar.getByRole("button", { name: /2026-08-16.*已选/ }),
  ).toHaveAttribute("aria-pressed", "true");
  expect(createRequests).toBe(0);
  for (const width of [1024, 1280, 1440]) {
    await page.setViewportSize({ height: 900, width });
    await expect(calendar).toBeVisible();
    expect(
      await page.evaluate<boolean>(
        "document.documentElement.scrollWidth <= document.documentElement.clientWidth",
      ),
    ).toBe(true);
  }
  await page.setViewportSize({ height: 900, width: 1024 });
  await expect(amount).toHaveValue("99.25");
  await expect(amount).toBeFocused();
  expect(createRequests).toBe(0);
  await expectNoAccessibilityViolations(page, overview, testInfo);
  expectNoBrowserErrors(errors);
});

test("falls back to the day currency when a single-currency net cannot fit and restores it with more room", async ({
  page,
}, testInfo) => {
  const errors = collectBrowserErrors(page);
  const viewport = { height: 800, width: 1280 };
  await mockOverviewDetails(page);
  const base = financeOverviewForMonth("2026-08");
  const baseDay = base.days[0]!;
  const overview = FinanceOverviewResponse.parse({
    ...base,
    days: [
      singleCurrencyEconomicDay(baseDay, "2026-08-14", "85.00"),
      singleCurrencyEconomicDay(baseDay, "2026-08-15", "123456789012345.67"),
      singleCurrencyEconomicDay(baseDay, "2026-08-16", "1234567.89"),
    ],
  });
  const exampleTransaction = FinanceTransactionResponse.parse({
    account: {
      id: financeAccounts[0]!.id,
      name: financeAccounts[0]!.name,
      status: "active",
    },
    categoryAllocations: [
      { amount: { amount: "1234567.89", currency: "CNY" }, category: null },
    ],
    economicAmount: { amount: "1234567.89", currency: "CNY" },
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3",
    kind: "income",
    ledgerId: financeLedgers[0]!.id,
    note: null,
    transactionDate: "2026-08-16",
  });

  await page.setViewportSize(viewport);
  await page.route("**/api/finance/ledgers", (route) =>
    route.fulfill({ json: financeLedgers }),
  );
  await page.route("**/api/finance/ledgers/*/overview?month=*", (route) =>
    route.fulfill({ json: overview }),
  );
  await page.route("**/api/finance/ledgers/*/transactions?*", (route) => {
    const date = new URL(route.request().url()).searchParams.get("fromDate");
    return route.fulfill({
      json: {
        items: date === "2026-08-16" ? [exampleTransaction] : [],
        nextCursor: null,
      },
    });
  });
  await page.goto(
    `/finance/overview?ledger=${financeLedgers[0]!.id}&month=2026-08&date=2026-08-16`,
  );
  const calendar = page.getByRole("grid", { name: "2026年8月记账日历" });
  const shortDay = calendar.getByRole("button", { name: /2026-08-14/ });
  const longDay = calendar.getByRole("button", { name: /2026-08-15/ });
  const exampleDay = calendar.getByRole("button", { name: /2026-08-16/ });
  await expect(calendar).toBeVisible();
  await page.evaluate(() => document.fonts.ready);

  const shortNet = visibleText(shortDay, "+85.00 CNY");
  await expect(shortNet).toBeVisible();
  await expect(shortDay).toHaveAccessibleName(/净额 \+85\.00 CNY/);
  const shortNetBox = await shortNet.boundingBox();
  const shortDayBox = await shortDay.boundingBox();
  expect(shortNetBox).not.toBeNull();
  expect(shortDayBox).not.toBeNull();
  expect(shortNetBox!.height).toBeLessThanOrEqual(20);
  expect(shortNetBox!.x).toBeGreaterThanOrEqual(shortDayBox!.x);
  expect(shortNetBox!.x + shortNetBox!.width).toBeLessThanOrEqual(
    shortDayBox!.x + shortDayBox!.width,
  );

  const fallbackNet = visibleText(exampleDay, "CNY");
  await expect(fallbackNet).toHaveCount(1);
  await expect(visibleText(exampleDay, "+1,234,567.89 CNY")).toHaveCount(0);
  await expect(exampleDay).toHaveAttribute("aria-pressed", "true");
  await expect(exampleDay).toHaveAccessibleName(
    /1 笔 Transaction.*收入.*净额 \+1,234,567\.89 CNY/,
  );
  const fallbackNetBox = await fallbackNet.boundingBox();
  const exampleDayBox = await exampleDay.boundingBox();
  expect(fallbackNetBox).not.toBeNull();
  expect(exampleDayBox).not.toBeNull();
  expect(fallbackNetBox!.x + fallbackNetBox!.width).toBeLessThanOrEqual(
    exampleDayBox!.x + exampleDayBox!.width,
  );

  await expect(
    page
      .getByRole("region", { name: "当日明细" })
      .getByText(/1,234,567\.89 CNY 计入 Operating cash/),
  ).toBeVisible();

  await expect(visibleText(longDay, "CNY")).toHaveCount(1);
  await expect(visibleText(longDay, "+123,456,789,012,345.67 CNY")).toHaveCount(
    0,
  );
  await expect(longDay).toHaveAccessibleName(
    /净额 \+123,456,789,012,345\.67 CNY/,
  );

  const cellWidths = await calendar
    .getByRole("gridcell")
    .evaluateAll((cells) =>
      cells.map((cell) => cell.getBoundingClientRect().width),
    );
  expect(Math.max(...cellWidths) - Math.min(...cellWidths)).toBeLessThanOrEqual(
    1,
  );
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth <=
        document.documentElement.clientWidth,
    ),
  ).toBe(true);
  await expectNoAccessibilityViolations(page, calendar, testInfo);
  await expect(
    page.getByRole("complementary", { name: "Core Console 侧边栏" }),
  ).toHaveCSS("width", "240px");
  await page.screenshot({
    path: testInfo.outputPath("issue-65", "overview-1280x800-expanded.png"),
    fullPage: false,
  });
  await calendar.screenshot({
    path: testInfo.outputPath("issue-65", "calendar-1280x800-expanded.png"),
  });
  await exampleDay.screenshot({
    path: testInfo.outputPath("issue-65", "day-1280x800-expanded.png"),
  });

  await exampleDay.focus();
  await page.setViewportSize({ height: 800, width: 1920 });
  await expect(visibleText(exampleDay, "+1,234,567.89 CNY")).toBeVisible();
  await expect(visibleText(exampleDay, "CNY")).toHaveCount(0);
  await expect(exampleDay).toBeFocused();
  await expect(exampleDay).toHaveAttribute("aria-pressed", "true");
  await expect(exampleDay).toHaveAccessibleName(
    /1 笔 Transaction.*收入.*净额 \+1,234,567\.89 CNY/,
  );
  await expect(visibleText(longDay, "CNY")).toHaveCount(1);
  await page.screenshot({
    path: testInfo.outputPath("issue-65", "overview-1920x800-expanded.png"),
    fullPage: false,
  });
  await calendar.screenshot({
    path: testInfo.outputPath("issue-65", "calendar-1920x800-expanded.png"),
  });
  await exampleDay.screenshot({
    path: testInfo.outputPath("issue-65", "day-1920x800-expanded.png"),
  });

  await page.setViewportSize(viewport);
  await expect(visibleText(exampleDay, "CNY")).toHaveCount(1);
  await expect(visibleText(exampleDay, "+1,234,567.89 CNY")).toHaveCount(0);
  await expect(exampleDay).toBeFocused();
  expectNoBrowserErrors(errors);
});

test("keeps long single-currency nets in the rightmost Calendar column from widening the page", async ({
  page,
}, testInfo) => {
  const errors = collectBrowserErrors(page);
  await mockOverviewDetails(page);
  const base = financeOverviewForMonth("2026-08");
  const baseDay = base.days[0]!;
  const scenarios = [
    {
      amount: "2147483647.99",
      date: "2026-08-01",
      expectedAt1920: "net-or-fallback",
      netText: "+2,147,483,647.99 CNY",
    },
    {
      amount: "123456789012345.67",
      date: "2026-08-08",
      expectedAt1920: "net-or-fallback",
      netText: "+123,456,789,012,345.67 CNY",
    },
    {
      amount: "9223372036854775807.00",
      date: "2026-08-15",
      expectedAt1920: "net-or-fallback",
      netText: "+9,223,372,036,854,775,807.00 CNY",
    },
    {
      amount: "1234567.89",
      date: "2026-08-22",
      expectedAt1920: "net",
      netText: "+1,234,567.89 CNY",
    },
  ] as const;
  const overview = FinanceOverviewResponse.parse({
    ...base,
    days: scenarios.map(({ amount, date }) =>
      singleCurrencyEconomicDay(baseDay, date, amount),
    ),
  });
  const escapeRegExp = (value: string) =>
    value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const calendar = page.getByRole("grid", { name: "2026年8月记账日历" });
  const sidebar = page.getByRole("complementary", {
    name: "Core Console 侧边栏",
  });
  const dayLocator = (date: string) =>
    calendar.getByRole("button", { name: new RegExp(date) });
  const expectRightmostColumn = async (day: Locator) => {
    expect(
      await day.evaluate((button) => {
        const cell = button.closest("[role='gridcell']");
        return cell !== null && cell === cell.parentElement?.lastElementChild;
      }),
    ).toBe(true);
  };
  const expectNoPageOverflow = () =>
    expect
      .poll(() =>
        page.evaluate(
          () =>
            document.documentElement.scrollWidth <=
            document.documentElement.clientWidth,
        ),
      )
      .toBe(true);
  const expectCurrencyFallback = async (day: Locator, netText: string) => {
    await expect(visibleText(day, "CNY")).toHaveCount(1);
    await expect(visibleText(day, netText)).toHaveCount(0);
  };
  const expectVisibleNetContained = async (day: Locator, netText: string) => {
    const visibleNet = visibleText(day, netText);
    await expect(visibleNet).toHaveCount(1);
    const [netBox, dayBox] = await Promise.all([
      visibleNet.boundingBox(),
      day.boundingBox(),
    ]);
    expect(netBox).not.toBeNull();
    expect(dayBox).not.toBeNull();
    expect(netBox!.x).toBeGreaterThanOrEqual(dayBox!.x);
    expect(netBox!.x + netBox!.width).toBeLessThanOrEqual(
      dayBox!.x + dayBox!.width,
    );
  };
  const expectNetOrFallback = async (day: Locator, netText: string) => {
    await expect
      .poll(async () => {
        const exactNet = await visibleText(day, netText).count();
        const currency = await visibleText(day, "CNY").count();
        return exactNet + currency;
      })
      .toBe(1);
    if ((await visibleText(day, netText).count()) > 0) {
      await expectVisibleNetContained(day, netText);
      return;
    }
    await expectCurrencyFallback(day, netText);
  };

  await page.route("**/api/finance/ledgers", (route) =>
    route.fulfill({ json: financeLedgers }),
  );
  await page.route("**/api/finance/ledgers/*/overview?month=*", (route) =>
    route.fulfill({ json: overview }),
  );
  await page.setViewportSize({ height: 900, width: 1024 });
  await page.goto(
    `/finance/overview?ledger=${financeLedgers[0]!.id}&month=2026-08&date=2026-08-01`,
  );
  await expect(calendar).toBeVisible();
  await page.evaluate(() => document.fonts.ready);

  for (const { date, netText } of scenarios) {
    const day = dayLocator(date);
    await expect(day).toBeVisible();
    await expectRightmostColumn(day);
    await expect(day).toHaveAccessibleName(
      new RegExp(`净额 ${escapeRegExp(netText)}`),
    );
  }

  for (const width of [1024, 1280]) {
    await page.setViewportSize({ height: 900, width });
    await expect(sidebar).toHaveCSS("width", "240px");
    await expectNoPageOverflow();
    for (const scenario of scenarios) {
      const day = dayLocator(scenario.date);
      await expect(day).toHaveAccessibleName(
        new RegExp(`净额 ${escapeRegExp(scenario.netText)}`),
      );
      await expectCurrencyFallback(day, scenario.netText);
    }
  }

  await page.setViewportSize({ height: 900, width: 1920 });
  await expect(sidebar).toHaveCSS("width", "240px");
  await expectNoPageOverflow();
  for (const scenario of scenarios) {
    const day = dayLocator(scenario.date);
    await expect(day).toHaveAccessibleName(
      new RegExp(`净额 ${escapeRegExp(scenario.netText)}`),
    );
    if (scenario.expectedAt1920 === "net") {
      await expectVisibleNetContained(day, scenario.netText);
      await expect(visibleText(day, "CNY")).toHaveCount(0);
    } else {
      await expectNetOrFallback(day, scenario.netText);
    }
  }

  await page.setViewportSize({ height: 900, width: 1024 });
  await expectNoPageOverflow();
  await page.getByRole("button", { name: "收起侧边栏" }).click();
  await expect(sidebar).toHaveCSS("width", "56px");
  await expectNoPageOverflow();
  await page.getByRole("button", { name: "展开侧边栏" }).click();
  await expect(sidebar).toHaveCSS("width", "240px");
  await expectNoPageOverflow();
  for (const scenario of scenarios) {
    await expectNetOrFallback(dayLocator(scenario.date), scenario.netText);
  }

  await expectNoAccessibilityViolations(page, calendar, testInfo);
  expectNoBrowserErrors(errors);
});

for (const currencyCount of [1, 2, 3] as const) {
  test(`keeps both summaries, the Calendar start, and the complete Quick Entry in the first 1280x800 viewport with ${currencyCount} ${currencyCount === 1 ? "currency" : "currencies"}`, async ({
    page,
  }, testInfo) => {
    const errors = collectBrowserErrors(page);
    const viewport = { height: 800, width: 1280 };
    await page.setViewportSize(viewport);
    await mockOverviewDetails(page);

    const base = financeOverviewForMonth("2026-08");
    const jpyPosition = {
      assetTotal: { amount: "12000", currency: "JPY" },
      currency: "JPY",
      liabilityTotal: { amount: "0", currency: "JPY" },
      netPosition: { amount: "12000", currency: "JPY" },
    };
    const jpyMonth = {
      currency: "JPY",
      expense: { amount: "0", currency: "JPY" },
      income: { amount: "900", currency: "JPY" },
      net: { amount: "900", currency: "JPY" },
    };
    const jpyAccount = AccountResponse.parse({
      currency: "JPY",
      currentBalance: { amount: "12000", currency: "JPY" },
      id: "66666666-6666-4666-8666-666666666666",
      name: "Tokyo wallet",
      nature: "asset",
      openingBalance: { amount: "0", currency: "JPY" },
      status: "active",
      trackingStartDate: "2026-01-01",
    });
    const representedCurrencies = new Set(
      ["CNY", "USD", "JPY"].slice(0, currencyCount),
    );
    const accountsForScenario =
      currencyCount === 1
        ? financeAccounts.filter((account) => account.currency === "CNY")
        : currencyCount === 3
          ? [...financeAccounts, jpyAccount]
          : financeAccounts;
    const overview = FinanceOverviewResponse.parse({
      ...base,
      accounts: accountsForScenario,
      days: base.days.map((day) => ({
        ...day,
        activityByCurrency: day.activityByCurrency.filter((group) =>
          representedCurrencies.has(group.currency),
        ),
      })),
      financialPositionByCurrency: [
        ...base.financialPositionByCurrency,
        jpyPosition,
      ].slice(0, currencyCount),
      monthSummaryByCurrency: [...base.monthSummaryByCurrency, jpyMonth].slice(
        0,
        currencyCount,
      ),
    });

    await page.route("**/api/finance/ledgers", (route) =>
      route.fulfill({ json: financeLedgers }),
    );
    await page.route("**/api/finance/ledgers/*/accounts", (route) =>
      route.fulfill({ json: accountsForScenario }),
    );
    await page.route("**/api/finance/ledgers/*/overview?month=*", (route) => {
      const month = new URL(route.request().url()).searchParams.get("month")!;
      route.fulfill({ json: { ...overview, month } });
    });

    await page.goto(
      `/finance/overview?ledger=${financeLedgers[0]!.id}&month=2026-08&date=2026-08-16`,
    );
    const overviewRegion = page.getByRole("region", {
      exact: true,
      name: "Overview",
    });
    const position = overviewRegion.getByRole("region", {
      name: "当前资产与负债",
    });
    const month = overviewRegion.getByRole("region", { name: "月度收支" });
    const calendarHeading = overviewRegion.getByRole("heading", {
      level: 2,
      name: "记账日历",
    });
    const calendarFirstWeek = overviewRegion
      .getByRole("grid", { name: "2026年8月记账日历" })
      .getByRole("row")
      .nth(1);
    const quickEntry = overviewRegion.getByRole("form", { name: "快速记账" });
    const effectiveDate = page.locator("#quick-entry-effective-date");
    const kindExpense = quickEntry.getByRole("button", {
      name: "支出",
      exact: true,
    });
    const kindIncome = quickEntry.getByRole("button", {
      name: "收入",
      exact: true,
    });
    const amount = quickEntry.getByRole("textbox", { name: "金额" });
    const account = quickEntry.getByRole("combobox", { name: "Account" });
    const category = quickEntry.getByRole("combobox", { name: "Category" });
    const note = quickEntry.getByRole("textbox", { name: "备注" });
    const submit = quickEntry.getByRole("button", { name: "记录支出" });

    await expect(quickEntry).toBeVisible();
    await expect(
      position.getByRole("table", { name: "当前资产与负债，按币种" }),
    ).toBeVisible();
    await expect(
      month.getByRole("table", { name: /月度收支，2026-08，按币种/ }),
    ).toBeVisible();
    await expect(
      overviewRegion
        .getByRole("grid", { name: "2026年8月记账日历" })
        .getByRole("row"),
    ).toHaveCount(7);
    await expect(overviewRegion.getByRole("alert")).toHaveCount(0);
    await expect(
      page.getByRole("complementary", { name: "Core Console 侧边栏" }),
    ).toHaveCSS("width", "240px");
    await expect(account).toBeEnabled();
    await expect(category).toBeEnabled();
    await expect(submit).toBeEnabled();
    await page.evaluate(() => document.fonts.ready);

    for (const target of [
      position,
      month,
      calendarHeading,
      calendarFirstWeek,
      effectiveDate,
      kindExpense,
      kindIncome,
      amount,
      account,
      category,
      note,
      submit,
    ]) {
      await expectEntirelyVisibleAndUnobscured(target, viewport);
    }
    expect(await page.evaluate(() => scrollY)).toBe(0);
    await expect(effectiveDate).toContainText("2026年8月16日");
    await expect(amount).toHaveAccessibleDescription(/金额币种：CNY/);

    await page.screenshot({
      path: testInfo.outputPath(
        "issue-64",
        `first-screen-1280x800-${currencyCount}-currency.png`,
      ),
    });
    await page.screenshot({
      path: testInfo.outputPath(
        "issue-64",
        `first-screen-1280x800-${currencyCount}-currency-full.png`,
      ),
      fullPage: true,
    });

    const otherActions = overviewRegion.getByRole("button", {
      name: "其他 Transaction 操作",
    });
    await otherActions.click();
    const menu = page.getByRole("menu");
    await expect(
      menu.getByRole("menuitem", { name: "Internal Transfer", exact: true }),
    ).toBeEnabled();
    await menu.press("Escape");
    await expect(menu).not.toBeVisible();
    await expect(otherActions).toBeFocused();

    await expectNoAccessibilityViolations(page, overviewRegion, testInfo);
    expectNoBrowserErrors(errors);
  });
}

test("keeps the Overview workspace order, ratio, and draft across desktop widths and sidebar changes", async ({
  page,
}, testInfo) => {
  const errors = collectBrowserErrors(page);
  const base = financeOverviewForMonth("2026-08");
  await mockOverviewDetails(page);
  await page.route("**/api/finance/ledgers", (route) =>
    route.fulfill({ json: financeLedgers }),
  );
  await page.route("**/api/finance/ledgers/*/overview?month=*", (route) => {
    const month = new URL(route.request().url()).searchParams.get("month")!;
    route.fulfill({ json: { ...base, month } });
  });
  await page.setViewportSize({ width: 1024, height: 900 });
  await page.goto(
    `/finance/overview?ledger=${financeLedgers[0]!.id}&month=2026-08&date=2026-08-16`,
  );

  const overview = page.getByRole("region", { exact: true, name: "Overview" });
  const position = overview.getByRole("region", { name: "当前资产与负债" });
  const month = overview.getByRole("region", { name: "月度收支" });
  const calendar = overview.getByRole("region", { name: "记账日历" });
  const calendarGrid = calendar.getByRole("grid", {
    name: "2026年8月记账日历",
  });
  const quickEntry = overview.getByRole("region", { name: "快速记账" });
  const form = overview.getByRole("form", { name: "快速记账" });
  const selectedDay = overview.getByRole("region", { name: "当日明细" });
  const accountSummary = overview.getByRole("region", { name: "Account 余额" });
  const amount = form.getByRole("textbox", { name: "金额" });
  const category = form.getByRole("combobox", { name: "Category" });
  const note = form.getByRole("textbox", { name: "备注" });
  const submit = form.getByRole("button", { name: "记录收入" });

  const verticalOrder = async () => {
    const boxes = await Promise.all([
      position.boundingBox(),
      month.boundingBox(),
      calendar.boundingBox(),
      quickEntry.boundingBox(),
      selectedDay.boundingBox(),
      accountSummary.boundingBox(),
    ]);
    for (const box of boxes) expect(box).not.toBeNull();
    for (let index = 1; index < boxes.length; index += 1) {
      expect(
        boxes[index]!.y,
        `region ${index} follows region ${index - 1}`,
      ).toBeGreaterThanOrEqual(
        boxes[index - 1]!.y + boxes[index - 1]!.height - 1,
      );
    }
    return boxes as { height: number; width: number; x: number; y: number }[];
  };

  await expect(form).toBeVisible();
  await expect(calendarGrid.getByRole("columnheader")).toHaveCount(7);
  const [overviewBox, calendarBox] = await Promise.all([
    overview.boundingBox(),
    calendar.boundingBox(),
  ]);
  expect(overviewBox).not.toBeNull();
  expect(calendarBox).not.toBeNull();
  expect(calendarBox!.width).toBeGreaterThanOrEqual(overviewBox!.width - 2);
  await verticalOrder();

  await amount.fill("12.34");
  await note.fill("Resize draft");
  await category.selectOption(financeCategories[0]!.id);
  await form.getByRole("button", { name: "收入", exact: true }).click();
  const drilldown = calendar.getByRole("link", { name: "查看本月流水" });
  await drilldown.focus();
  await page.keyboard.press("Tab");
  const shortcut = calendar.getByRole("button", {
    name: "记一笔",
    exact: true,
  });
  await expect(shortcut).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(amount).toBeFocused();
  await expect(page).toHaveURL(/date=2026-08-16/);

  const assertSideBySide = async (width: number) => {
    const [overviewNow, calendarNow, quickEntryNow, formNow] =
      await Promise.all([
        overview.boundingBox(),
        calendar.boundingBox(),
        quickEntry.boundingBox(),
        form.boundingBox(),
      ]);
    for (const box of [overviewNow, calendarNow, quickEntryNow, formNow]) {
      expect(box).not.toBeNull();
    }
    expect(Math.abs(calendarNow!.y - quickEntryNow!.y)).toBeLessThanOrEqual(1);
    expect(calendarNow!.x + calendarNow!.width).toBeLessThanOrEqual(
      quickEntryNow!.x,
    );
    const ratio = quickEntryNow!.width / overviewNow!.width;
    expect(ratio, `Quick Entry share at ${width}px`).toBeGreaterThan(0.3);
    expect(ratio, `Quick Entry share at ${width}px`).toBeLessThan(0.38);
    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth <=
          document.documentElement.clientWidth,
      ),
    ).toBe(true);
    await expect(amount).toHaveValue("12.34");
    await expect(note).toHaveValue("Resize draft");
    await expect(category).toHaveValue(financeCategories[0]!.id);
    await expect(
      form.getByRole("button", { name: "收入", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await expect(submit).toBeVisible();
    await expect(
      calendarGrid.getByRole("button", { name: /2026-08-16.*已选/ }),
    ).toHaveAttribute("aria-pressed", "true");
  };

  for (const [width, height] of [
    [1280, 800],
    [1440, 900],
    [1920, 1080],
  ] as const) {
    await page.setViewportSize({ width, height });
    await assertSideBySide(width);
    await expect(amount).toBeFocused();
  }

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.getByRole("button", { name: "收起侧边栏" }).click();
  await expect(page.getByRole("complementary")).toHaveCSS("width", "56px");
  await assertSideBySide(1280);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({
    path: testInfo.outputPath("issue-64", "workspace-1280x800-collapsed.png"),
  });
  await page.getByRole("button", { name: "展开侧边栏" }).click();
  await expect(page.getByRole("complementary")).toHaveCSS("width", "240px");

  await page.setViewportSize({ width: 1024, height: 900 });
  await verticalOrder();
  const [overviewAt1024, calendarAt1024] = await Promise.all([
    overview.boundingBox(),
    calendar.boundingBox(),
  ]);
  expect(calendarAt1024!.width).toBeGreaterThanOrEqual(
    overviewAt1024!.width - 2,
  );
  await expect(amount).toHaveValue("12.34");
  await expect(note).toHaveValue("Resize draft");
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({
    path: testInfo.outputPath("issue-64", "workspace-1024x900-expanded.png"),
  });
  await expectNoAccessibilityViolations(page, overview, testInfo);
  expectNoBrowserErrors(errors);
});

test("keeps selected-day detail and every Account balance full width after the Calendar workspace", async ({
  page,
}, testInfo) => {
  const errors = collectBrowserErrors(page);
  await mockOverviewDetails(page);
  await page.route("**/api/finance/ledgers", (route) =>
    route.fulfill({ json: financeLedgers }),
  );
  await page.route("**/api/finance/ledgers/*/overview?month=*", (route) => {
    const month = new URL(route.request().url()).searchParams.get("month")!;
    route.fulfill({ json: financeOverviewForMonth(month) });
  });

  const url = `/finance/overview?ledger=${financeLedgers[0]!.id}&month=2026-08&date=2026-08-16`;
  await page.setViewportSize({ height: 900, width: 1024 });
  await page.goto(url);
  const overview = page.getByRole("region", { exact: true, name: "Overview" });
  const calendar = overview.getByRole("region", { name: "记账日历" });
  const quickEntry = overview.getByRole("form", { name: "快速记账" });
  const selectedDay = overview.getByRole("region", { name: "当日明细" });
  const accountSummary = overview.getByRole("region", { name: "Account 余额" });
  await expect(selectedDay).toBeVisible();
  await expect(accountSummary).toBeVisible();
  await expect(selectedDay.getByRole("listitem")).toHaveCount(2);
  await expect(selectedDay.getByText(/2026年8月16日星期日/)).toBeVisible();
  await expect(selectedDay).toContainText("2 笔 Transaction");
  await expect(accountSummary).toContainText("Travel card");
  await expect(accountSummary).toContainText("已归档");
  await expect(accountSummary).toContainText("-842.10 USD");
  await expect(
    accountSummary.getByRole("link", { name: "管理 Accounts" }),
  ).toBeVisible();
  await expectLanguage(selectedDay, "zh-CN");
  await expectLanguage(
    selectedDay.getByText("Internal Transfer", { exact: true }).first(),
    "en",
  );
  await expectLanguage(accountSummary, "zh-CN");

  const expectKeyboardOrder = async () => {
    const record = quickEntry.getByRole("button", { name: "记录支出" });
    await expect(record).toBeEnabled();
    await record.focus();
    await page.keyboard.press("Tab");
    await expect(
      selectedDay.getByRole("button", { name: /查看明细/ }).first(),
    ).toBeFocused();
  };
  await expectKeyboardOrder();

  const assertFullWidthAndOrder = async () => {
    const [overviewBox, selectedBox, accountBox, calendarBox, quickEntryBox] =
      await Promise.all([
        overview.boundingBox(),
        selectedDay.boundingBox(),
        accountSummary.boundingBox(),
        calendar.boundingBox(),
        quickEntry.boundingBox(),
      ]);
    expect(overviewBox).not.toBeNull();
    expect(selectedBox).not.toBeNull();
    expect(accountBox).not.toBeNull();
    expect(calendarBox).not.toBeNull();
    expect(quickEntryBox).not.toBeNull();
    expect(selectedBox!.x).toBeCloseTo(overviewBox!.x, 0);
    expect(selectedBox!.width).toBeCloseTo(overviewBox!.width, 0);
    expect(accountBox!.x).toBeCloseTo(overviewBox!.x, 0);
    expect(accountBox!.width).toBeCloseTo(overviewBox!.width, 0);
    const workspaceBottom = Math.max(
      calendarBox!.y + calendarBox!.height,
      quickEntryBox!.y + quickEntryBox!.height,
    );
    expect(selectedBox!.y).toBeGreaterThanOrEqual(workspaceBottom - 1);
    expect(accountBox!.y).toBeGreaterThanOrEqual(
      selectedBox!.y + selectedBox!.height - 1,
    );
    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth <=
          document.documentElement.clientWidth,
      ),
    ).toBe(true);
  };

  await assertFullWidthAndOrder();
  await page.screenshot({
    path: testInfo.outputPath("issue-63", "overview-selected-day-1024.png"),
    fullPage: true,
  });

  for (const [width, height] of [
    [1280, 800],
    [1440, 900],
    [1920, 1080],
  ] as const) {
    await page.setViewportSize({ height, width });
    await assertFullWidthAndOrder();
    await expect(selectedDay).toBeVisible();
    await expect(accountSummary).toBeVisible();
    await page.screenshot({
      path: testInfo.outputPath(
        "issue-63",
        `overview-selected-day-${width}.png`,
      ),
      fullPage: true,
    });
  }

  await page.setViewportSize({ height: 900, width: 1440 });
  await expectKeyboardOrder();

  await page.setViewportSize({ height: 800, width: 1280 });
  await page.getByRole("button", { name: "收起侧边栏" }).click();
  await expect(page.getByRole("complementary")).toHaveCSS("width", "56px");
  await expect
    .poll(async () => (await overview.boundingBox())?.width ?? 0)
    .toBeGreaterThan(1100);
  await assertFullWidthAndOrder();
  await page.screenshot({
    path: testInfo.outputPath(
      "issue-63",
      "overview-selected-day-1280-collapsed.png",
    ),
    fullPage: true,
  });
  await page.getByRole("button", { name: "展开侧边栏" }).click();

  await page.setViewportSize({ height: 900, width: 1024 });
  await page
    .getByRole("grid", { name: "2026年8月记账日历" })
    .getByRole("button", { name: /2026-08-17/ })
    .click();
  await expect(page).toHaveURL(/date=2026-08-17/);
  await expect(selectedDay).toContainText("2026年8月17日星期一");
  await expect(selectedDay).toContainText("此日期没有 Transaction");
  await selectedDay.getByRole("button", { name: "为此日期记账" }).click();
  await expect(page.getByRole("textbox", { name: "金额" })).toBeFocused();
  await expect(page).toHaveURL(/date=2026-08-17/);
  await expect(selectedDay).toBeVisible();
  await expect(accountSummary).toBeVisible();

  await expectNoAccessibilityViolations(page, overview, testInfo);
  expectNoBrowserErrors(errors);
});

test("keeps Quick Entry above a long selected-day list", async ({
  page,
}, testInfo) => {
  const errors = collectBrowserErrors(page);
  const longItems = Array.from({ length: 25 }, (_, index) =>
    FinanceTransactionResponse.parse({
      ...financeTransactionPages[0]!.items[0]!,
      id: `99999999-9999-4999-8999-${String(index + 1).padStart(12, "0")}`,
      note: `Long selected day ${index + 1}`,
      transactionDate: "2026-08-16",
    }),
  );
  const shortOverview = financeOverviewForMonth("2026-08");
  const longOverview = FinanceOverviewResponse.parse({
    ...shortOverview,
    days: [{ ...shortOverview.days[0]!, transactionCount: longItems.length }],
  });
  await page.setViewportSize({ height: 900, width: 1024 });
  await page.route("**/api/finance/currencies", (route) =>
    route.fulfill({ json: financeCurrencies }),
  );
  await page.route("**/api/finance/ledgers", (route) =>
    route.fulfill({ json: financeLedgers }),
  );
  await page.route("**/api/finance/ledgers/*/accounts", (route) =>
    route.fulfill({ json: financeAccounts }),
  );
  await page.route("**/api/finance/ledgers/*/categories", (route) =>
    route.fulfill({ json: financeCategories }),
  );
  await page.route("**/api/finance/ledgers/*/overview?month=*", (route) =>
    route.fulfill({ json: longOverview }),
  );
  await page.route("**/api/finance/ledgers/*/transactions?*", (route) =>
    route.fulfill({ json: { items: longItems, nextCursor: null } }),
  );

  await page.goto(
    `/finance/overview?ledger=${financeLedgers[0]!.id}&month=2026-08&date=2026-08-16`,
  );
  const overview = page.getByRole("region", { exact: true, name: "Overview" });
  const quickEntry = page.getByRole("form", { name: "快速记账" });
  const selectedDay = page.getByRole("region", { name: "当日明细" });
  await expect(quickEntry).toBeVisible();
  await expect(selectedDay.getByRole("listitem")).toHaveCount(longItems.length);
  const [quickEntryBox, selectedDayBox] = await Promise.all([
    quickEntry.boundingBox(),
    selectedDay.boundingBox(),
  ]);
  expect(quickEntryBox).not.toBeNull();
  expect(selectedDayBox).not.toBeNull();
  expect(quickEntryBox!.y + quickEntryBox!.height).toBeLessThanOrEqual(
    selectedDayBox!.y,
  );
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth <=
        document.documentElement.clientWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: testInfo.outputPath(
      "issue-63",
      "overview-long-selected-day-1024.png",
    ),
    fullPage: true,
  });
  await expectNoAccessibilityViolations(page, overview, testInfo);
  expectNoBrowserErrors(errors);
});

test("isolates selected-day retry and restores edit and delete focus", async ({
  page,
}, testInfo) => {
  const errors = collectBrowserErrors(page);
  const transaction = FinanceTransactionResponse.parse(
    financeTransactionPages[0]!.items[0]!,
  );
  let selectedDayFails = true;
  let selectedDayFailures = 0;
  const selectedDayRequestUrls: string[] = [];
  let overviewReads = 0;
  await page.setViewportSize({ height: 900, width: 1024 });
  await page.route("**/api/finance/currencies", (route) =>
    route.fulfill({ json: financeCurrencies }),
  );
  await page.route("**/api/finance/ledgers", (route) =>
    route.fulfill({ json: financeLedgers }),
  );
  await page.route("**/api/finance/ledgers/*/accounts", (route) =>
    route.fulfill({ json: financeAccounts }),
  );
  await page.route("**/api/finance/ledgers/*/categories", (route) =>
    route.fulfill({ json: financeCategories }),
  );
  await page.route("**/api/finance/ledgers/*/overview?month=*", (route) => {
    overviewReads += 1;
    const month = new URL(route.request().url()).searchParams.get("month")!;
    route.fulfill({ json: financeOverviewForMonth(month) });
  });
  await page.route("**/api/finance/ledgers/*/transactions?*", (route) => {
    if (selectedDayFails) {
      selectedDayFailures += 1;
      selectedDayRequestUrls.push(route.request().url());
      route.fulfill({
        json: { title: "Unavailable", status: 503, type: "about:blank" },
        status: 503,
      });
      return;
    }
    route.fulfill({ json: { items: [transaction], nextCursor: null } });
  });
  await page.route(
    `**/api/finance/ledgers/*/transactions/${transaction.id}`,
    (route) => route.fulfill({ json: transaction }),
  );

  const url = `/finance/overview?ledger=${financeLedgers[0]!.id}&month=2026-08&date=2026-08-16`;
  await page.goto(url);
  const calendar = page.getByRole("region", { name: "记账日历" });
  const form = page.getByRole("form", { name: "快速记账" });
  const amount = form.getByRole("textbox", { name: "金额" });
  await amount.fill("12.34");
  await expect(calendar).toBeVisible();
  const selectedDay = page.getByRole("region", { name: "当日明细" });
  const alert = selectedDay.getByRole("alert", { name: "当日明细错误" });
  await expect(alert).toBeVisible({ timeout: 15_000 });
  await expect(
    alert.getByRole("button", { name: "重试当日明细" }),
  ).toBeEnabled();
  await expect(amount).toHaveValue("12.34");
  await expect(calendar).toBeVisible();
  expect(overviewReads).toBe(1);

  selectedDayFails = false;
  await alert.getByRole("button", { name: "重试当日明细" }).click();
  await expect(
    selectedDay.getByText(/8,500.00 CNY 计入 Operating cash/),
  ).toBeVisible();
  await expect(amount).toHaveValue("12.34");
  expect(overviewReads).toBe(1);

  const edit = selectedDay.getByRole("button", {
    name: new RegExp(`编辑：收入，Transaction ID ${transaction.id}`),
  });
  await edit.focus();
  await page.keyboard.press("Enter");
  const editDialog = page.getByRole("dialog", { name: "Edit Income" });
  await expect(editDialog).toBeVisible();
  await editDialog.press("Escape");
  await expect(editDialog).not.toBeVisible();
  await expect(edit).toBeFocused();

  const remove = selectedDay.getByRole("button", {
    name: new RegExp(`删除：收入，Transaction ID ${transaction.id}`),
  });
  await remove.focus();
  await page.keyboard.press("Enter");
  const confirmation = page.getByRole("alertdialog", {
    name: "Delete transaction?",
  });
  await expect(
    confirmation.getByRole("button", { name: "Cancel" }),
  ).toBeFocused();
  await confirmation.press("Escape");
  await expect(confirmation).not.toBeVisible();
  await expect(remove).toBeFocused();

  const view = selectedDay.getByRole("button", {
    name: new RegExp(`查看明细：收入，Transaction ID ${transaction.id}`),
  });
  await view.focus();
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("article", { name: "Transaction detail" }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Back to Overview" }).click();
  await expect(page).toHaveURL(url);
  await expect(selectedDay).toBeVisible();
  await expectNoAccessibilityViolations(page, selectedDay, testInfo);
  expect(errors.pageErrors).toEqual([]);
  const consoleErrors = errors.consoleErrors.map((message, index) => ({
    location: errors.consoleErrorLocations[index] ?? "",
    message,
  }));
  const failedResourceLoads = partitionFailedResourceLoads(consoleErrors, {
    status: 503,
    statusText: "Service Unavailable",
    urls: selectedDayRequestUrls,
  });
  expect(failedResourceLoads.unexpected, "unexpected console errors").toEqual(
    [],
  );
  // One initial attempt plus TanStack Query's default three retries.
  expect(selectedDayFailures).toBe(4);
  expect(failedResourceLoads.matched).toHaveLength(selectedDayFailures);
});

test("keeps current position and monthly activity distinct, ordered, and responsive", async ({
  page,
}, testInfo) => {
  const errors = collectBrowserErrors(page);
  const longLedger = LedgerResponse.parse({
    id: financeLedgers[0]!.id,
    name: "Personal household and travel Ledger with a long descriptive name",
  });
  const threeCurrencyOverview = FinanceOverviewResponse.parse({
    ...financeOverviewForMonth("2026-08"),
    financialPositionByCurrency: [
      {
        assetTotal: { amount: "0.00", currency: "USD" },
        currency: "USD",
        liabilityTotal: { amount: "842.10", currency: "USD" },
        netPosition: { amount: "-842.10", currency: "USD" },
      },
      {
        assetTotal: { amount: "12000", currency: "JPY" },
        currency: "JPY",
        liabilityTotal: { amount: "0", currency: "JPY" },
        netPosition: { amount: "12000", currency: "JPY" },
      },
      {
        assetTotal: { amount: "123456789012345.67", currency: "CNY" },
        currency: "CNY",
        liabilityTotal: { amount: "0.00", currency: "CNY" },
        netPosition: { amount: "123456789012345.67", currency: "CNY" },
      },
    ],
    ledger: longLedger,
    monthSummaryByCurrency: [
      {
        currency: "USD",
        expense: { amount: "12.99", currency: "USD" },
        income: { amount: "0.00", currency: "USD" },
        net: { amount: "-12.99", currency: "USD" },
      },
      {
        currency: "JPY",
        expense: { amount: "900", currency: "JPY" },
        income: { amount: "0", currency: "JPY" },
        net: { amount: "-900", currency: "JPY" },
      },
      {
        currency: "CNY",
        expense: { amount: "1250.00", currency: "CNY" },
        income: { amount: "8500.00", currency: "CNY" },
        net: { amount: "7250.00", currency: "CNY" },
      },
    ],
  });
  await mockOverviewDetails(page);
  await page.route("**/api/finance/ledgers", (route) =>
    route.fulfill({ json: [longLedger] }),
  );
  await page.route("**/api/finance/ledgers/*/overview?month=*", (route) => {
    const month = new URL(route.request().url()).searchParams.get("month")!;
    route.fulfill({ json: { ...threeCurrencyOverview, month } });
  });
  await page.setViewportSize({ height: 800, width: 1280 });
  await page.goto(
    `/finance/overview?ledger=${longLedger.id}&month=2026-08&date=2026-08-16`,
  );

  const position = page.getByRole("region", { name: "当前资产与负债" });
  const month = page.getByRole("region", { name: "月度收支" });
  await expect(position).toBeVisible();
  await expect(month).toBeVisible();
  const positionTable = position.getByRole("table", {
    name: "当前资产与负债，按币种",
  });
  const monthTable = month.getByRole("table", {
    name: "月度收支，2026-08，按币种",
  });
  await expect(positionTable.getByRole("rowheader")).toHaveText([
    "CNY",
    "JPY",
    "USD",
  ]);
  await expect(monthTable.getByRole("rowheader")).toHaveText([
    "CNY",
    "JPY",
    "USD",
  ]);
  await expect(
    positionTable.getByRole("cell", { name: "12,000 JPY" }).first(),
  ).toBeVisible();
  await expect(monthTable.getByRole("cell", { name: "0.00 USD" })).toHaveCount(
    1,
  );
  await expect(
    month.getByRole("group", { name: "Overview 月份导航" }),
  ).toBeVisible();
  const largeValueCell = positionTable
    .getByRole("cell", { name: "123,456,789,012,345.67 CNY" })
    .first();
  await expect(largeValueCell).toBeVisible();
  await expect(largeValueCell).toHaveText("123,456,789,012,345.67 CNY");

  const sideBySideBounds = await Promise.all([
    position.boundingBox(),
    month.boundingBox(),
  ]);
  expect(sideBySideBounds[0]).not.toBeNull();
  expect(sideBySideBounds[1]).not.toBeNull();
  expect(
    Math.abs(sideBySideBounds[0]!.y - sideBySideBounds[1]!.y),
  ).toBeLessThanOrEqual(1);
  expect(
    sideBySideBounds[0]!.x + sideBySideBounds[0]!.width,
  ).toBeLessThanOrEqual(sideBySideBounds[1]!.x);
  expect(
    await page.evaluate<boolean>(
      "document.documentElement.scrollWidth <= document.documentElement.clientWidth",
    ),
  ).toBe(true);
  await page.screenshot({
    path: testInfo.outputPath("finance-overview-summaries-1280.png"),
  });

  await page.setViewportSize({ height: 900, width: 1024 });
  const stackedPosition = await position.boundingBox();
  const stackedMonth = await month.boundingBox();
  expect(stackedPosition).not.toBeNull();
  expect(stackedMonth).not.toBeNull();
  expect(stackedMonth!.y).toBeGreaterThanOrEqual(
    stackedPosition!.y + stackedPosition!.height,
  );
  expect(
    await page.evaluate<boolean>(
      "document.documentElement.scrollWidth <= document.documentElement.clientWidth",
    ),
  ).toBe(true);
  await expect(
    positionTable
      .getByRole("cell", {
        name: "123,456,789,012,345.67 CNY",
      })
      .first(),
  ).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath("finance-overview-summaries-1024.png"),
  });

  const drilldown = page
    .getByRole("region", { name: "记账日历" })
    .getByRole("link", { name: "查看本月流水" });
  await expect(drilldown).toBeVisible();
  await page
    .getByRole("button", { name: longLedger.name, exact: true })
    .focus();
  await page.keyboard.press("Tab");
  await expect(month.getByRole("button", { name: "上个月" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(month.getByRole("button", { name: "下个月" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(drilldown).toBeFocused();
  for (const [width, height] of [
    [1440, 900],
    [1920, 1080],
  ] as const) {
    await page.setViewportSize({ height, width });
    await expect(position).toBeVisible();
    await expect(drilldown).toBeVisible();
    expect(
      await page.evaluate<boolean>(
        "document.documentElement.scrollWidth <= document.documentElement.clientWidth",
      ),
    ).toBe(true);
    await page.screenshot({
      path: testInfo.outputPath(`finance-overview-summaries-${width}.png`),
    });
  }
  await page.setViewportSize({ height: 900, width: 1024 });
  await month.getByRole("button", { name: "上个月" }).focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/month=2026-07/);
  await expect(page.getByLabel("所选月份 2026-07")).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/month=2026-08/);
  await expectNoAccessibilityViolations(page, page.getByRole("main"), testInfo);
  expectNoBrowserErrors(errors);
});

test("records Quick Entry with keyboard order and refreshes the selected day", async ({
  page,
}, testInfo) => {
  const errors = collectBrowserErrors(page);
  await page.setViewportSize({ height: 900, width: 1024 });
  await mockOverviewDetails(page);
  let created = false;
  let submissions = 0;
  let submittedBody: unknown;
  const transaction = FinanceTransactionResponse.parse({
    account: {
      id: financeAccounts[0]!.id,
      name: financeAccounts[0]!.name,
      status: "active",
    },
    categoryAllocations: [
      {
        amount: { amount: "12.34", currency: "CNY" },
        category: {
          id: financeCategories[0]!.id,
          name: financeCategories[0]!.name,
          status: "active",
        },
      },
    ],
    economicAmount: { amount: "12.34", currency: "CNY" },
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    kind: "expense",
    ledgerId: financeLedgers[0]!.id,
    note: "Cafe",
    transactionDate: "2026-08-17",
  });
  await page.route("**/api/finance/ledgers", async (route) => {
    await route.fulfill({ json: financeLedgers });
  });
  await page.route(
    "**/api/finance/ledgers/*/overview?month=*",
    async (route) => {
      const summary = financeOverviewForMonth("2026-08");
      await route.fulfill({
        json: created
          ? {
              ...summary,
              days: [
                ...summary.days,
                {
                  ...summary.days[0],
                  date: "2026-08-17",
                  transactionCount: 1,
                  transactionCountByKind: {
                    balanceAdjustment: 0,
                    expense: 1,
                    income: 0,
                    internalTransfer: 0,
                  },
                },
              ],
            }
          : summary,
      });
    },
  );
  await page.route("**/api/finance/ledgers/*/transactions?*", async (route) => {
    const date = new URL(route.request().url()).searchParams.get("fromDate");
    if (date !== "2026-08-17") return route.fallback();
    await route.fulfill({
      json: { items: created ? [transaction] : [], nextCursor: null },
    });
  });
  await page.route("**/api/finance/ledgers/*/transactions", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    submissions += 1;
    submittedBody = route.request().postDataJSON();
    created = true;
    await page.route(
      `**/api/finance/ledgers/${transaction.ledgerId}/transactions/${transaction.id}`,
      (detail) => detail.fulfill({ json: transaction }),
    );
    await route.fulfill({
      json: createdTransactionReceipt(
        route.request().headers()["idempotency-key"]!,
        transaction.ledgerId,
        transaction.id,
      ),
      status: 201,
    });
  });
  await page.goto(
    `/finance/overview?ledger=${financeLedgers[0]!.id}&month=2026-08&date=2026-08-17`,
  );
  const form = page.getByRole("form", { name: "快速记账" });
  const amount = form.getByRole("textbox", { name: "金额" });
  const account = form.getByRole("combobox", { name: "Account" });
  const category = form.getByRole("combobox", { name: "Category" });
  const note = form.getByRole("textbox", { name: "备注" });
  await expect(form).toBeVisible();
  await expectLanguage(form, "zh-CN");
  await expectLanguage(form.getByText("Account", { exact: true }), "en");
  await expectLanguage(form.getByText("Category", { exact: true }), "en");
  await expect(amount).toHaveAccessibleDescription(/金额币种：CNY/);
  await expect(amount).toHaveAccessibleDescription(
    /本次 Transaction 日期：\s*2026年8月17日/,
  );
  await expect(amount).not.toBeFocused();
  await amount.fill("0");
  await form.getByRole("button", { name: "记录支出" }).click();
  await expect(amount).toBeFocused();
  await expect(amount).toHaveAccessibleErrorMessage(
    "请输入大于零的普通十进制金额。",
  );
  await expect(form.getByRole("alert")).toHaveText(
    "请输入大于零的普通十进制金额。",
  );
  await expectNoAccessibilityViolations(page, form, testInfo);
  await amount.clear();
  await amount.focus();
  await page.keyboard.type("12.34");
  await page.keyboard.press("Tab");
  await expect(account).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(category).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(category).toHaveValue(financeCategories[0]!.id);
  await page.keyboard.press("Tab");
  await expect(note).toBeFocused();
  await page.keyboard.type("Cafe");
  await page.keyboard.press("Enter");
  await expect.poll(() => submissions).toBe(1);
  expect(submittedBody).toEqual({
    accountId: financeAccounts[0]!.id,
    categoryAllocations: [
      {
        amount: { amount: "12.34", currency: "CNY" },
        categoryId: financeCategories[0]!.id,
      },
    ],
    economicAmount: { amount: "12.34", currency: "CNY" },
    kind: "expense",
    note: "Cafe",
    transactionDate: "2026-08-17",
  });
  await expect(amount).toHaveValue("");
  await expect(amount).toBeFocused();
  await expect(note).toHaveValue("");
  await expect(page.getByText("已记录支出。", { exact: true })).toBeAttached();
  await expectNoAccessibilityViolations(page, form, testInfo);
  await expect(category).toHaveValue(financeCategories[0]!.id);
  await expect(
    page.getByRole("button", { name: /2026-08-17.*1 笔 Transaction.*支出/ }),
  ).toBeVisible();
  await expect(
    page
      .getByRole("region", { name: "当日明细" })
      .getByText(/12.34 CNY 自 Operating cash/),
  ).toBeVisible();
  expectNoBrowserErrors(errors);
});

test("updates the localized success status for consecutive confirmed Expenses", async ({
  page,
}, testInfo) => {
  const errors = collectBrowserErrors(page);
  await page.setViewportSize({ height: 900, width: 1024 });
  await mockOverviewDetails(page);
  const ledgerId = financeLedgers[0]!.id;
  const created: ReturnType<typeof FinanceTransactionResponse.parse>[] = [];
  let submissions = 0;

  await page.route("**/api/finance/ledgers", (route) =>
    route.fulfill({ json: financeLedgers }),
  );
  await page.route("**/api/finance/ledgers/*/overview?month=*", (route) => {
    const base = financeOverviewForMonth("2026-08");
    const expense = created
      .reduce(
        (total, item) =>
          total +
          (item.kind === "expense" ? Number(item.economicAmount.amount) : 0),
        0,
      )
      .toFixed(2);
    route.fulfill({
      json: {
        ...base,
        days:
          created.length === 0
            ? base.days
            : [
                ...base.days,
                {
                  ...base.days[0]!,
                  activityByCurrency: [
                    {
                      currency: "CNY",
                      expense: { amount: expense, currency: "CNY" },
                      income: { amount: "0.00", currency: "CNY" },
                      net: { amount: `-${expense}`, currency: "CNY" },
                      transactionCount: created.length,
                    },
                  ],
                  date: "2026-08-17",
                  transactionCount: created.length,
                  transactionCountByKind: {
                    balanceAdjustment: 0,
                    expense: created.length,
                    income: 0,
                    internalTransfer: 0,
                  },
                },
              ],
      },
    });
  });
  await page.route("**/api/finance/ledgers/*/transactions?*", (route) => {
    const date = new URL(route.request().url()).searchParams.get("fromDate");
    if (date !== "2026-08-17") return route.fallback();
    return route.fulfill({ json: { items: created, nextCursor: null } });
  });
  await page.route("**/api/finance/ledgers/*/transactions", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    submissions += 1;
    const body = route.request().postDataJSON() as {
      economicAmount: { amount: string; currency: "CNY" };
    };
    const id =
      submissions === 1
        ? "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1"
        : "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2";
    const transaction = FinanceTransactionResponse.parse({
      account: {
        id: financeAccounts[0]!.id,
        name: financeAccounts[0]!.name,
        status: "active",
      },
      categoryAllocations: [{ amount: body.economicAmount, category: null }],
      economicAmount: body.economicAmount,
      id,
      kind: "expense",
      ledgerId,
      note: null,
      transactionDate: "2026-08-17",
    });
    created.push(transaction);
    await page.route(
      `**/api/finance/ledgers/${ledgerId}/transactions/${id}`,
      (detail) => detail.fulfill({ json: transaction }),
    );
    return route.fulfill({
      json: createdTransactionReceipt(
        route.request().headers()["idempotency-key"]!,
        ledgerId,
        id,
      ),
      status: 201,
    });
  });

  await page.goto(
    `/finance/overview?ledger=${ledgerId}&month=2026-08&date=2026-08-17`,
  );
  const form = page.getByRole("form", { name: "快速记账" });
  const amount = form.getByRole("textbox", { name: "金额" });
  await expect(form).toBeVisible();
  // DOM-level evidence only: each confirmation must mutate the polite status
  // region. Actual screen-reader announcement still needs manual verification.
  await page.evaluate(() => {
    type AnnouncementWindow = Window & {
      overviewAnnouncementUpdates?: string[];
    };
    const region = document.querySelector(
      '[role="status"][aria-label="Finance Overview 状态通知"]',
    );
    const updates: string[] = [];
    new MutationObserver(() => {
      updates.push(region?.textContent ?? "");
    }).observe(region!, {
      characterData: true,
      childList: true,
      subtree: true,
    });
    (window as AnnouncementWindow).overviewAnnouncementUpdates = updates;
  });
  const announcementUpdates = () =>
    page.evaluate(
      () =>
        (window as Window & { overviewAnnouncementUpdates?: string[] })
          .overviewAnnouncementUpdates ?? [],
    );

  await amount.fill("10.00");
  await page.keyboard.press("Enter");
  await expect.poll(() => submissions).toBe(1);
  await expect(amount).toHaveValue("");
  await expect(amount).toBeFocused();
  await expect.poll(announcementUpdates).toEqual(["已记录支出。"]);
  await expect(page.getByText("已记录支出。", { exact: true })).toBeAttached();

  await amount.fill("20.00");
  await page.keyboard.press("Enter");
  await expect.poll(() => submissions).toBe(2);
  await expect(amount).toHaveValue("");
  await expect(amount).toBeFocused();
  await expect
    .poll(announcementUpdates)
    .toEqual(["已记录支出。", "已记录支出。"]);
  await expectNoAccessibilityViolations(page, form, testInfo);
  expectNoBrowserErrors(errors);
});

test.describe("Finance Overview civil dates in Pacific/Apia", () => {
  test.use({ timezoneId: "Pacific/Apia" });

  test("speaks the skipped 2011-12-30 date and weekday without shifting it", async ({
    page,
  }) => {
    const errors = collectBrowserErrors(page);
    await mockOverviewDetails(page);
    await page.route("**/api/finance/ledgers", async (route) => {
      await route.fulfill({ json: financeLedgers });
    });
    await page.route(
      "**/api/finance/ledgers/*/overview?month=*",
      async (route) => {
        await route.fulfill({ json: financeOverviewForMonth("2011-12") });
      },
    );

    await page.goto(
      `/finance/overview?ledger=${financeLedgers[0]!.id}&month=2011-12&date=2011-12-30`,
    );
    const calendar = page.getByRole("grid", {
      name: "2011年12月记账日历",
    });
    await expect(
      calendar.getByRole("button", {
        name: /2011-12-30.*已选/,
      }),
    ).toBeVisible();
    await expect(
      page
        .getByRole("region", { name: "记账日历" })
        .getByText("2011年12月 · 已选 2011年12月30日星期五"),
    ).toBeVisible();
    expectNoBrowserErrors(errors);
  });
});

test("renders accessible responsive Finance Accounts", async ({
  page,
}, testInfo) => {
  const errors = collectBrowserErrors(page);
  await page.setViewportSize({ height: 900, width: 1024 });
  await page.route("**/api/finance/ledgers", async (route) => {
    await route.fulfill({ json: financeLedgers });
  });
  await page.route("**/api/finance/currencies", async (route) => {
    await route.fulfill({ json: financeCurrencies });
  });
  await page.route("**/api/finance/ledgers/*/accounts", async (route) => {
    await route.fulfill({ json: financeAccounts });
  });
  const accounts = page.getByRole("region", { exact: true, name: "Accounts" });

  await page.goto(`/finance/accounts?ledger=${financeLedgers[0]!.id}`);

  await expect(
    accounts.getByRole("heading", { name: "Active Accounts" }),
  ).toBeVisible();
  await expect(
    accounts.getByRole("heading", { name: "Archived Accounts" }),
  ).toBeVisible();
  await expect(accounts.getByText("18,420.35 CNY")).toBeVisible();
  expect(
    await page.evaluate<boolean>(
      "document.documentElement.scrollWidth <= document.documentElement.clientWidth",
    ),
  ).toBe(true);
  await expectNoAccessibilityViolations(page, accounts, testInfo);

  const accountActions = accounts.getByRole("button", {
    name: "Actions for Operating cash",
  });
  await accountActions.click();
  await page
    .getByRole("menuitem", {
      name: "Correct nature or currency for Operating cash",
    })
    .click();
  const correction = page.getByRole("dialog", {
    name: "Correct nature or currency",
  });
  await expect(correction.getByLabel("New nature")).toBeVisible();
  await expect(correction.getByLabel("New currency")).toBeVisible();
  await expectNoAccessibilityViolations(page, correction, testInfo);
  await correction.press("Escape");
  await expect(correction).not.toBeVisible();
  await expect(accountActions).toBeFocused();

  await accountActions.click();
  await page.getByRole("menuitem", { name: "Archive Operating cash" }).click();
  const archiveConfirmation = page.getByRole("alertdialog", {
    name: "Archive Operating cash?",
  });
  await expect(
    archiveConfirmation.getByRole("button", { name: "Cancel" }),
  ).toBeFocused();
  await expectNoAccessibilityViolations(page, archiveConfirmation, testInfo);
  await archiveConfirmation.getByRole("button", { name: "Cancel" }).click();
  await expect(archiveConfirmation).not.toBeVisible();
  await expect(accountActions).toBeFocused();

  await accounts.getByRole("button", { name: "Create account" }).click();
  const dialog = page.getByRole("dialog", { name: "Create account" });
  await expect(dialog.getByLabel("Account name")).toBeEditable();
  await expectNoAccessibilityViolations(page, dialog, testInfo);
  await dialog.press("Escape");
  await expect(dialog).not.toBeVisible();
  await expect(
    accounts.getByRole("button", { name: "Create account" }),
  ).toBeFocused();
  expectNoBrowserErrors(errors);
});

test("renders accessible responsive Finance Categories", async ({
  page,
}, testInfo) => {
  test.setTimeout(60_000);
  const errors = collectBrowserErrors(page);
  let currentCategories = [...financeCategories];
  await page.setViewportSize({ height: 900, width: 1024 });
  await page.route("**/api/finance/ledgers", async (route) => {
    await route.fulfill({ json: financeLedgers });
  });
  await page.route("**/api/finance/ledgers/*/categories", async (route) => {
    await route.fulfill({ json: currentCategories });
  });
  await page.route("**/api/finance/ledgers/*/categories/*", async (route) => {
    const { name } = route.request().postDataJSON() as { name: string };
    const updated = { ...currentCategories[0]!, name };
    currentCategories[0] = updated;
    await route.fulfill({ json: updated });
  });
  for (const action of ["archive", "unarchive"] as const) {
    await page.route(
      `**/api/finance/ledgers/*/categories/*/${action}`,
      async (route) => {
        const updated = CategoryResponse.parse({
          ...currentCategories[0],
          status: action === "archive" ? "archived" : "active",
        });
        currentCategories[0] = updated;
        await route.fulfill({ json: updated });
      },
    );
  }
  const categories = page.getByRole("region", {
    exact: true,
    name: "Categories",
  });

  await page.goto(`/finance/categories?ledger=${financeLedgers[0]!.id}`);

  await expect(
    categories.getByRole("heading", { name: "Active Categories" }),
  ).toBeVisible();
  await expect(
    categories.getByRole("heading", { name: "Archived Categories" }),
  ).toBeVisible();
  expect(
    await page.evaluate<boolean>(
      "document.documentElement.scrollWidth <= document.documentElement.clientWidth",
    ),
  ).toBe(true);
  await expectNoAccessibilityViolations(page, categories, testInfo);

  const foodActions = categories.getByRole("button", {
    name: "Actions for Food",
  });
  await foodActions.click();
  await page.getByRole("menuitem", { name: "Rename Food" }).click();
  const rename = page.getByRole("dialog", { name: "Rename Food" });
  await expect(rename.getByLabel("Category name")).toHaveValue("Food");
  await expectNoAccessibilityViolations(page, rename, testInfo);
  await rename.press("Escape");
  await expect(rename).not.toBeVisible();
  await expect(foodActions).toBeFocused();

  await foodActions.click();
  await page.getByRole("menuitem", { name: "Archive Food" }).click();
  const archiveConfirmation = page.getByRole("alertdialog", {
    name: "Archive Food?",
  });
  await expect(
    archiveConfirmation.getByRole("button", { name: "Cancel" }),
  ).toBeFocused();
  await expectNoAccessibilityViolations(page, archiveConfirmation, testInfo);
  await archiveConfirmation.getByRole("button", { name: "Cancel" }).click();
  await expect(archiveConfirmation).not.toBeVisible();
  await expect(foodActions).toBeFocused();

  await categories.getByRole("button", { name: "Create category" }).click();
  const create = page.getByRole("dialog", { name: "Create category" });
  await expect(create.getByLabel("Category name")).toBeEditable();
  await expectNoAccessibilityViolations(page, create, testInfo);
  await create.press("Escape");
  await expect(create).not.toBeVisible();
  await expect(
    categories.getByRole("button", { name: "Create category" }),
  ).toBeFocused();

  const success = categories.getByRole("status");
  const expectVisibleSuccess = async (message: string) => {
    await expect(success).toHaveText(message);
    await expect(success).toBeVisible();
    const bounds = await success.boundingBox();
    expect(bounds?.height).toBeGreaterThan(20);
    expect(bounds?.width).toBeGreaterThan(200);
    await expectNoAccessibilityViolations(page, categories, testInfo);
  };

  await foodActions.click();
  await page.getByRole("menuitem", { name: "Rename Food" }).click();
  const renameFood = page.getByRole("dialog", { name: "Rename Food" });
  await renameFood.getByLabel("Category name").fill("Dining");
  await renameFood.getByRole("button", { name: "Rename category" }).click();
  await expect(renameFood).not.toBeVisible();
  await expectVisibleSuccess("Dining renamed.");
  const diningActions = categories.getByRole("button", {
    name: "Actions for Dining",
  });
  await expect(diningActions).toBeFocused();

  await diningActions.click();
  await page.getByRole("menuitem", { name: "Archive Dining" }).click();
  const archiveDining = page.getByRole("alertdialog", {
    name: "Archive Dining?",
  });
  await expect(
    archiveDining.getByRole("button", { name: "Cancel" }),
  ).toBeFocused();
  await archiveDining.getByRole("button", { name: "Archive Category" }).click();
  await expect(archiveDining).not.toBeVisible();
  await expectVisibleSuccess("Dining archived.");
  await expect(diningActions).toBeFocused();

  await diningActions.click();
  await page.getByRole("menuitem", { name: "Unarchive Dining" }).click();
  await expectVisibleSuccess("Dining unarchived.");
  await expect(diningActions).toBeFocused();
  expectNoBrowserErrors(errors);
});

test("drills into the selected Overview month and restores context with Back", async ({
  page,
}, testInfo) => {
  const errors = collectBrowserErrors(page);
  await page.setViewportSize({ height: 900, width: 1024 });
  const ledger = {
    id: "b9aa59ad-aa6b-49f5-9f4c-8ed071ea3f74",
    name: "Travel",
  };
  const pages = financeTransactionPages.map((historyPage, pageIndex) => ({
    ...historyPage,
    items: historyPage.items.map((item, index) => ({
      ...item,
      ledgerId: ledger.id,
      transactionDate:
        pageIndex === 0
          ? index === 0
            ? "2026-08-31"
            : "2026-08-01"
          : item.transactionDate,
    })),
  }));
  const requests: URL[] = [];
  await mockOverviewDetails(page);
  await page.route("**/api/finance/ledgers", async (route) => {
    await route.fulfill({ json: [...financeLedgers, ledger] });
  });
  await page.route(
    "**/api/finance/ledgers/*/overview?month=*",
    async (route) => {
      const month = new URL(route.request().url()).searchParams.get("month")!;
      await route.fulfill({
        json: { ...financeOverviewForMonth(month), ledger },
      });
    },
  );
  await page.route("**/api/finance/ledgers/*/transactions?*", async (route) => {
    const url = new URL(route.request().url());
    requests.push(url);
    const isMonthly =
      url.searchParams.get("fromDate") === "2026-08-01" &&
      url.searchParams.get("toDate") === "2026-08-31";
    const historyPage = pages[url.searchParams.has("cursor") ? 1 : 0]!;
    const kind = url.searchParams.get("kind");
    await route.fulfill({
      json: isMonthly
        ? {
            ...historyPage,
            items: historyPage.items.filter(
              (item) => !kind || item.kind === kind,
            ),
          }
        : { items: [], nextCursor: null },
    });
  });
  await page.route("**/api/finance/ledgers/*/transactions/*", async (route) => {
    const id = route.request().url().split("/").at(-1);
    await route.fulfill({
      json: pages
        .flatMap((historyPage) => historyPage.items)
        .find((item) => item.id === id),
    });
  });

  const julyUrl = `/finance/overview?ledger=${ledger.id}&month=2026-07&date=2026-07-31`;
  const augustUrl = `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-31`;
  const historyUrl = `/finance/transactions?ledger=${ledger.id}&from=2026-08-01&to=2026-08-31`;
  await page.goto(julyUrl);
  await page.getByRole("button", { name: "下个月", exact: true }).click();
  await expect(page).toHaveURL(augustUrl);
  const summary = page.getByRole("region", { name: "月度收支" });
  const calendar = page.getByRole("region", { name: "记账日历" });
  const drilldown = calendar.getByRole("link", { name: "查看本月流水" });
  await expect(drilldown).toHaveAttribute("href", historyUrl);
  await expectLanguage(drilldown, "zh-CN");
  const quickEntry = page.getByRole("region", {
    name: "快速记账",
    exact: true,
  });
  await quickEntry
    .getByRole("textbox", { name: "金额", exact: true })
    .fill("88.00");
  await expectNoAccessibilityViolations(page, summary, testInfo);
  await drilldown.focus();
  await expect(drilldown).toBeFocused();
  await drilldown.press("Enter");
  await expect(page).toHaveURL(historyUrl);

  const transactions = page.getByRole("region", {
    name: "Transactions",
    exact: true,
  });
  await expect(transactions.getByLabel("From date")).toHaveValue("2026-08-01");
  await expect(transactions.getByLabel("To date")).toHaveValue("2026-08-31");
  await expect(
    transactions.getByRole("row", {
      name: /收入，2026-08-31，Transaction ID /,
    }),
  ).toContainText("8,500.00 CNY");
  await expect(
    transactions.getByRole("row", {
      name: /支出，2026-08-01，Transaction ID /,
    }),
  ).toContainText("12.99 USD");
  await transactions
    .getByRole("button", { name: "加载更多", exact: true })
    .click();
  await expect(
    transactions.getByRole("row", { name: /Transaction ID/ }),
  ).toHaveCount(4);
  await expect(
    transactions.getByRole("row", {
      name: /Internal Transfer，2026-08-14，Transaction ID /,
    }),
  ).toBeVisible();
  await expect(
    transactions.getByRole("row", {
      name: /Balance Adjustment，2026-08-13，Transaction ID /,
    }),
  ).toBeVisible();
  const monthlyRequests = requests.filter(
    (url) =>
      url.searchParams.get("fromDate") === "2026-08-01" &&
      url.searchParams.get("toDate") === "2026-08-31",
  );
  expect(monthlyRequests.length).toBeGreaterThanOrEqual(2);
  for (const url of monthlyRequests) {
    expect(url.pathname).toBe(`/api/finance/ledgers/${ledger.id}/transactions`);
    const params = new URLSearchParams(url.search);
    params.delete("cursor");
    expect(Object.fromEntries(params)).toEqual({
      fromDate: "2026-08-01",
      pageSize: "50",
      toDate: "2026-08-31",
    });
  }
  expect(
    monthlyRequests.some(
      (url) => url.searchParams.get("cursor") === "opaque-browser-cursor",
    ),
  ).toBe(true);
  await expectNoAccessibilityViolations(page, transactions, testInfo);

  const expenseRow = transactions.getByRole("row", {
    name: /^支出，2026-08-01，Transaction ID /,
  });
  await expenseRow.getByRole("button", { name: /^更多操作/ }).click();
  await page.getByRole("menuitem", { name: /^编辑.*Transaction ID / }).click();
  const edit = page.getByRole("dialog", { name: "Edit Expense" });
  await expect(edit.getByLabel("Amount")).toHaveValue("12.99");
  await edit.press("Escape");
  await expect(
    expenseRow.getByRole("button", { name: /^更多操作/ }),
  ).toBeFocused();
  await transactions
    .getByRole("row", { name: /^收入，2026-08-31/ })
    .getByRole("link", { name: /^查看/ })
    .click();
  await expect(
    page.getByRole("link", { name: "Back to Transactions", exact: true }),
  ).toHaveAttribute("href", historyUrl);
  await page.goBack();
  await expect(page).toHaveURL(historyUrl);
  await expect(
    transactions.getByRole("row", { name: /Transaction ID/ }),
  ).toHaveCount(4);

  await transactions
    .getByLabel("Transaction kind", { exact: true })
    .selectOption("expense");
  await transactions
    .getByRole("button", { name: "Apply filters", exact: true })
    .click();
  await expect(page).toHaveURL(`${historyUrl}&kind=expense`);
  await expect(
    transactions.getByRole("row", { name: /Transaction ID/ }),
  ).toHaveCount(1);
  await page.goBack();
  await expect(page).toHaveURL(historyUrl);
  await expect(
    transactions.getByLabel("Transaction kind", { exact: true }),
  ).toHaveValue("");
  await page.goBack();
  await expect(page).toHaveURL(augustUrl);
  await expect(
    page.getByRole("button", { name: ledger.name, exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: /^2026-08-31/ }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(
    quickEntry.getByRole("textbox", { name: "金额", exact: true }),
  ).toHaveValue("");
  await page.goBack();
  await expect(page).toHaveURL(julyUrl);
  await expect(drilldown).toHaveAttribute(
    "href",
    `/finance/transactions?ledger=${ledger.id}&from=2026-07-01&to=2026-07-31`,
  );
  expectNoBrowserErrors(errors);
});

for (const destination of ["overview", "transactions"] as const) {
  test(`keeps ${destination} list identity clear with fewer visible UUIDs`, async ({
    page,
  }, testInfo) => {
    const errors = collectBrowserErrors(page);
    const first = FinanceTransactionResponse.parse({
      ...financeTransactionPages[0]!.items[0]!,
      categoryAllocations: [
        {
          amount: { amount: "8500.00", currency: "CNY" },
          category: financeCategories[0]!,
        },
      ],
    });
    const similar = FinanceTransactionResponse.parse({
      ...first,
      id: "55555555-5555-4555-8555-555555555556",
      note: "N".repeat(500),
    });
    const transfer = FinanceTransactionResponse.parse({
      ...financeTransactionPages[1]!.items[0]!,
      transactionDate: "2026-08-16",
      sourceAccount: {
        id: financeAccounts[0]!.id,
        name: financeAccounts[0]!.name,
        status: "archived",
      },
      destinationAccount: {
        id: financeAccounts[2]!.id,
        name: financeAccounts[0]!.name,
        status: "active",
      },
    });
    const otherCategory = FinanceTransactionResponse.parse({
      ...first,
      id: "55555555-5555-4555-8555-555555555557",
      categoryAllocations: [
        {
          amount: { amount: "8500.00", currency: "CNY" },
          category: {
            ...financeCategories[0]!,
            id: "33333333-3333-4333-8333-333333333334",
          },
        },
      ],
    });
    const all = [first, similar, transfer, otherCategory];
    await page.route("**/api/finance/ledgers", (route) =>
      route.fulfill({ json: financeLedgers }),
    );
    await page.route("**/api/finance/ledgers/*/accounts", (route) =>
      route.fulfill({ json: financeAccounts }),
    );
    await page.route("**/api/finance/ledgers/*/categories", (route) =>
      route.fulfill({ json: financeCategories }),
    );
    await page.route("**/api/finance/currencies", (route) =>
      route.fulfill({ json: financeCurrencies }),
    );
    await page.route("**/api/finance/ledgers/*/overview?month=*", (route) =>
      route.fulfill({ json: financeOverviewForMonth("2026-08") }),
    );
    await page.route("**/api/finance/ledgers/*/transactions?*", (route) =>
      route.fulfill({
        json: new URL(route.request().url()).searchParams.has("cursor")
          ? { items: all.slice(1), nextCursor: null }
          : { items: [first], nextCursor: "identity-next" },
      }),
    );
    await page.route("**/api/finance/ledgers/*/transactions/*", (route) =>
      route.fulfill({
        json: all.find((item) => route.request().url().endsWith(item.id)),
      }),
    );
    await page.setViewportSize({ height: 900, width: 1024 });
    await page.goto(
      `/finance/${destination}?ledger=${financeLedgers[0]!.id}&month=2026-08&date=2026-08-16`,
    );
    const list =
      destination === "overview"
        ? page.getByRole("region", { name: "当日明细" })
        : page.getByRole("region", { name: "Transactions", exact: true });
    const rows =
      destination === "overview"
        ? list.getByRole("listitem")
        : list.getByRole("row", { name: /Transaction ID/ });
    await expect(rows).toHaveCount(1);
    await expect(
      rows
        .first()
        .getByText("August salary", { exact: true })
        .filter({ visible: true }),
    ).toBeVisible();
    await expect(
      destination === "overview"
        ? rows.first().getByText(/Account ID|Category ID|Transaction ID/)
        : rows
            .first()
            .getByRole("cell")
            .nth(1)
            .getByText(/Account ID|Category ID|Transaction ID/),
    ).toHaveCount(0);
    await expectNoAccessibilityViolations(page, list, testInfo);
    await list.screenshot({ path: testInfo.outputPath("ordinary-list.png") });
    await list
      .getByRole("button", {
        name: "加载更多",
        exact: true,
      })
      .click();
    await expect(rows).toHaveCount(4);
    await expect(
      destination === "overview"
        ? rows.nth(0).getByText(`Transaction ID ${first.id}`, { exact: true })
        : rows
            .nth(0)
            .getByRole("cell")
            .nth(1)
            .getByText(`Transaction ID ${first.id}`, { exact: true }),
    ).toBeVisible();
    await expect(
      destination === "overview"
        ? rows.nth(1).getByText(`Transaction ID ${similar.id}`, { exact: true })
        : rows
            .nth(1)
            .getByRole("cell")
            .nth(1)
            .getByText(`Transaction ID ${similar.id}`, { exact: true }),
    ).toBeVisible();
    await expect(rows.nth(0)).toContainText(
      `Account ID ${financeAccounts[0]!.id}`,
    );
    await expect(rows.nth(2)).toContainText(
      `Account ID ${financeAccounts[2]!.id}`,
    );
    await expect(rows.nth(0)).toContainText(
      `Category ID ${financeCategories[0]!.id}`,
    );
    await expect(rows.nth(3)).toContainText(
      "Category ID 33333333-3333-4333-8333-333333333334",
    );
    for (const width of destination === "transactions"
      ? [1024, 1280, 1920]
      : [1024, 1280]) {
      await page.setViewportSize({ height: 900, width });
      for (const collapsed of destination === "transactions"
        ? [false, true]
        : [false]) {
        if (collapsed) {
          await page.getByRole("button", { name: "收起侧边栏" }).click();
          await expect(page.getByRole("complementary")).toHaveCSS(
            "width",
            "56px",
          );
        }
        expect(
          await page.evaluate(
            () =>
              document.documentElement.scrollWidth <=
              document.documentElement.clientWidth,
          ),
        ).toBe(true);
        for (const row of await rows.all()) {
          expect(
            await row.evaluate(
              (element) => element.scrollWidth <= element.clientWidth,
            ),
          ).toBe(true);
        }
        await expectNoAccessibilityViolations(page, list, testInfo);
        if (collapsed) {
          await page.getByRole("button", { name: "展开侧边栏" }).click();
          await expect(page.getByRole("complementary")).toHaveCSS(
            "width",
            "240px",
          );
        }
      }
    }
    await list.screenshot({ path: testInfo.outputPath("ambiguous-list.png") });
    const view = rows
      .nth(1)
      .getByRole(destination === "overview" ? "button" : "link", {
        name: /^查看/,
      });
    await view.focus();
    await view.press("Enter");
    const detail = page.getByRole("article", { name: "Transaction detail" });
    await expect(detail.getByText(similar.id, { exact: true })).toBeVisible();
    await expect(detail).toContainText(financeAccounts[0]!.id);
    await expect(detail).toContainText(financeCategories[0]!.id);
    await page
      .getByRole("link", {
        name: `Back to ${destination === "overview" ? "Overview" : "Transactions"}`,
        exact: true,
      })
      .click();
    await expect(rows).toHaveCount(4);
    if (destination === "overview") {
      await rows
        .nth(1)
        .getByRole("button", {
          name: new RegExp(`删除.*Transaction ID ${similar.id}$`),
        })
        .click();
    } else {
      await rows
        .nth(1)
        .getByRole("button", { name: /^更多操作/ })
        .click();
      await page
        .getByRole("menuitem", {
          name: new RegExp(`删除.*Transaction ID ${similar.id}$`),
        })
        .click();
    }
    const confirmation = page.getByRole("alertdialog", {
      name: "Delete transaction?",
    });
    await expect(confirmation).toContainText(similar.id);
    await expect(
      confirmation.getByRole("button", { name: "Cancel", exact: true }),
    ).toBeFocused();
    await confirmation.press("Escape");
    await expect(confirmation).not.toBeVisible();
    expectNoBrowserErrors(errors);
  });
}

test("renders accessible responsive Finance Transactions with opaque pagination", async ({
  page,
}, testInfo) => {
  const errors = collectBrowserErrors(page);
  await page.setViewportSize({ height: 900, width: 1024 });
  await page.route("**/api/finance/ledgers", async (route) => {
    await route.fulfill({ json: financeLedgers });
  });
  await page.route("**/api/finance/ledgers/*/accounts", async (route) => {
    await route.fulfill({ json: financeAccounts });
  });
  await page.route(
    "**/api/finance/ledgers/*/accounts/*/balance-adjustment-context**",
    async (route) => {
      const transactionDate = new URL(route.request().url()).searchParams.get(
        "transactionDate",
      );
      await route.fulfill({
        json: BalanceAdjustmentContextResponse.parse({
          account: {
            id: financeAccounts[0]!.id,
            name: financeAccounts[0]!.name,
            status: financeAccounts[0]!.status,
          },
          accountNature: financeAccounts[0]!.nature,
          derivedComparisonBalance: financeAccounts[0]!.currentBalance,
          transactionDate,
        }),
      });
    },
  );
  await page.route("**/api/finance/ledgers/*/categories", async (route) => {
    await route.fulfill({ json: financeCategories });
  });
  await page.route("**/api/finance/currencies", async (route) => {
    await route.fulfill({ json: financeCurrencies });
  });
  await page.route("**/api/finance/ledgers/*/transactions**", async (route) => {
    const cursor = new URL(route.request().url()).searchParams.get("cursor");
    await route.fulfill({
      json:
        cursor === "opaque-browser-cursor"
          ? financeTransactionPages[1]
          : financeTransactionPages[0],
    });
  });
  await page.route("**/api/finance/ledgers/*/transactions/*", async (route) => {
    const id = route.request().url().split("/").at(-1);
    const transaction = financeTransactionPages[0]!.items.find(
      (item) => item.id === id,
    );
    await route.fulfill({ json: transaction, status: transaction ? 200 : 404 });
  });
  const transactions = page.getByRole("region", {
    exact: true,
    name: "Transactions",
  });

  await page.goto(
    `/finance/transactions?ledger=${financeLedgers[0]!.id}&uncategorized=true`,
  );

  await expect(
    transactions.getByRole("row", {
      name: /收入，2026-08-16，Transaction ID /,
    }),
  ).toBeVisible();
  await expect(
    transactions
      .getByRole("row", { name: /支出，2026-08-15，Transaction ID / })
      .getByText("自 Travel card（已归档）"),
  ).toBeVisible();
  expect(
    await page.evaluate<boolean>(
      "document.documentElement.scrollWidth <= document.documentElement.clientWidth",
    ),
  ).toBe(true);
  await expectNoAccessibilityViolations(page, transactions, testInfo);

  const expenseRow = transactions.getByRole("row", {
    name: /^支出，2026-08-15，Transaction ID /,
  });
  const editExpenseMenu = expenseRow.getByRole("button", {
    name: /^更多操作.*支出，2026-08-15/,
  });
  await editExpenseMenu.click();
  await page.getByRole("menuitem", { name: /^编辑.*支出，2026-08-15/ }).click();
  const editDialog = page.getByRole("dialog", { name: "Edit Expense" });
  await expect(editDialog.getByLabel("Account")).toHaveValue(
    financeAccounts[1]!.id,
  );
  await expect(
    editDialog.getByRole("option", { name: /Travel card.*archived/ }),
  ).toHaveCount(1);
  await expect(editDialog.getByLabel("Amount")).toBeEditable();
  for (const width of [1024, 1280]) {
    await page.setViewportSize({ height: 900, width });
    expect(
      await editDialog.evaluate(
        (element) => element.scrollWidth <= element.clientWidth,
      ),
    ).toBe(true);
  }
  await expectNoAccessibilityViolations(page, editDialog, testInfo);
  await editDialog.press("Escape");
  await expect(editDialog).not.toBeVisible();
  await expect(editExpenseMenu).toBeFocused();
  await page.setViewportSize({ height: 900, width: 1024 });

  const recordTransaction = transactions
    .getByRole("group", { name: "Transaction history actions" })
    .getByRole("button", { name: "Record transaction", exact: true });
  await expect(recordTransaction).toBeEnabled();
  await recordTransaction.click();
  await page.getByRole("menuitem", { name: "Expense" }).click();
  const expenseDialog = page.getByRole("dialog", { name: "Record expense" });
  await expect(expenseDialog.getByLabel("Amount")).toBeEditable();
  await expect(expenseDialog.getByLabel("Transaction date")).toBeEditable();
  await expect(
    expenseDialog.getByRole("option", { name: /Travel card/ }),
  ).toHaveCount(0);
  await expect(
    expenseDialog.getByRole("option", { name: /Subscriptions/ }),
  ).toHaveCount(0);
  expect(
    await expenseDialog.evaluate(
      (element) => element.scrollWidth <= element.clientWidth,
    ),
  ).toBe(true);
  await expectNoAccessibilityViolations(page, expenseDialog, testInfo);
  await expenseDialog.press("Escape");
  await expect(expenseDialog).not.toBeVisible();
  await expect(recordTransaction).toBeFocused();

  await recordTransaction.click();
  await page.getByRole("menuitem", { name: "Internal Transfer" }).click();
  const transferDialog = page.getByRole("dialog", {
    name: "Record internal transfer",
  });
  await expect(transferDialog.getByLabel("Source Account")).toHaveValue(
    financeAccounts[0]!.id,
  );
  const transferDestination = transferDialog.getByLabel("Destination Account");
  await expect(transferDestination).toBeEditable();
  await expect(
    transferDestination.getByRole("option", { name: "Reserve cash · CNY" }),
  ).toHaveCount(1);
  await expect(
    transferDestination.getByRole("option", { name: /Operating cash/ }),
  ).toHaveCount(0);
  await expect(
    transferDestination.getByRole("option", { name: /Travel card/ }),
  ).toHaveCount(0);
  await expect(transferDialog.getByText("CNY", { exact: true })).toBeVisible();
  expect(
    await transferDialog.evaluate(
      (element) => element.scrollWidth <= element.clientWidth,
    ),
  ).toBe(true);
  await expectNoAccessibilityViolations(page, transferDialog, testInfo);
  await transferDialog.press("Escape");
  await expect(transferDialog).not.toBeVisible();
  await expect(recordTransaction).toBeFocused();

  await recordTransaction.click();
  await page.getByRole("menuitem", { name: "Balance Adjustment" }).click();
  const adjustmentDialog = page.getByRole("dialog", {
    name: "Record balance adjustment",
  });
  await expect(adjustmentDialog.getByLabel("Account")).toHaveValue(
    financeAccounts[0]!.id,
  );
  await expect(adjustmentDialog.getByText("18,420.35 CNY")).toBeVisible();
  await expect(adjustmentDialog.getByText("Asset")).toBeVisible();
  await expect(
    adjustmentDialog.getByText(/known end-of-day Account Balance/),
  ).toBeVisible();
  await adjustmentDialog.getByLabel("Target balance").fill("18421.35");
  await expect(adjustmentDialog.getByText("+1.00 CNY")).toBeVisible();
  expect(
    await adjustmentDialog.evaluate(
      (element) => element.scrollWidth <= element.clientWidth,
    ),
  ).toBe(true);
  await expectNoAccessibilityViolations(page, adjustmentDialog, testInfo);
  await adjustmentDialog.press("Escape");
  await expect(adjustmentDialog).not.toBeVisible();
  await expect(recordTransaction).toBeFocused();

  await transactions.getByRole("button", { name: "加载更多" }).click();
  await expect(
    transactions.getByRole("row", {
      name: /^Balance Adjustment，2026-08-13，Transaction ID /,
    }),
  ).toBeVisible();
  await expect(transactions.getByRole("status")).toContainText(
    "新增 2 笔，已加载 4 笔。",
  );

  await transactions
    .getByRole("combobox", { name: "Transaction kind" })
    .selectOption("expense");
  await expect(page).not.toHaveURL(/kind=expense/);
  await transactions.getByRole("button", { name: "Apply filters" }).click();
  await expect(page).toHaveURL(/kind=expense/);
  expectNoBrowserErrors(errors);
});

for (const width of [1024, 1280, 1440, 1920]) {
  test(`fits Transaction history to its content width at ${width}px`, async ({
    page,
  }, testInfo) => {
    const errors = collectBrowserErrors(page);
    await page.setViewportSize({ height: 1024, width });
    await page.route("**/api/finance/ledgers", (route) =>
      route.fulfill({ json: financeLedgers }),
    );
    await page.route("**/api/finance/currencies", (route) =>
      route.fulfill({ json: financeCurrencies }),
    );
    await page.route("**/api/finance/ledgers/*/accounts", (route) =>
      route.fulfill({ json: financeAccounts }),
    );
    await page.route("**/api/finance/ledgers/*/categories", (route) =>
      route.fulfill({ json: financeCategories }),
    );
    await page.route("**/api/finance/ledgers/*/transactions?*", (route) =>
      route.fulfill({
        json: {
          items: financeTransactionPages.flatMap((history) => history.items),
          nextCursor: null,
        },
      }),
    );
    await page.route("**/api/finance/ledgers/*/transactions/*", (route) =>
      route.fulfill({
        json: financeTransactionPages
          .flatMap((history) => history.items)
          .find((transaction) =>
            route.request().url().endsWith(transaction.id),
          ),
      }),
    );
    const transactions = page.getByRole("region", {
      exact: true,
      name: "Transactions",
    });
    const table = transactions.getByRole("table", {
      name: /Transaction 流水/,
    });
    const rows = table.getByRole("row", { name: /Transaction ID/ });
    await page.goto(`/finance/transactions?ledger=${financeLedgers[0]!.id}`);
    await expect(rows).toHaveCount(4);
    await expect(table.locator("thead th")).toHaveText([
      "日期",
      "类型",
      "Account",
      "Category",
      "备注",
      "金额",
      "操作",
    ]);

    for (const collapsed of [false, true]) {
      if (collapsed) {
        await page.getByRole("button", { name: "收起侧边栏" }).click();
      }
      await expect(page.getByRole("complementary")).toHaveCSS(
        "width",
        collapsed ? "56px" : "240px",
      );
      await expectNoAccessibilityViolations(page, transactions, testInfo);
      await table.screenshot({
        path: testInfo.outputPath(
          `history-${collapsed ? "collapsed" : "expanded"}.png`,
        ),
      });
      // At the same viewport width, the collapsed shell may reveal more columns;
      // every visible layout must still fit without horizontal scrolling.
      for (const row of await rows.all()) {
        const bounds = await row.boundingBox();
        expect(bounds).not.toBeNull();
        expect(bounds!.height).toBeLessThanOrEqual(144);
        expect(
          await row.evaluate((element) => {
            const bounds = element.getBoundingClientRect();
            return [...element.children].every((child) => {
              if (!child.checkVisibility()) return true;
              const childBounds = child.getBoundingClientRect();
              return (
                childBounds.left >= bounds.left &&
                childBounds.right <= bounds.right
              );
            });
          }),
        ).toBe(true);
        const view = row.getByRole("link", { name: /^查看/ });
        const more = row.getByRole("button", { name: /^更多操作/ });
        const viewBounds = (await view.boundingBox())!;
        const moreBounds = (await more.boundingBox())!;
        expect(moreBounds.y).toBe(viewBounds.y);
        expect(moreBounds.x).toBeGreaterThanOrEqual(
          viewBounds.x + viewBounds.width,
        );
        expect(moreBounds.x + moreBounds.width).toBeLessThanOrEqual(
          bounds!.x + bounds!.width,
        );
      }
      const firstRow = rows.first();
      expect(firstRow).toContainText("2026-08-16");
      expect(firstRow).toContainText("收入");
      const amountCell = firstRow.locator("td").filter({
        hasText: "+8,500.00 CNY",
      });
      await expect(amountCell).toHaveCSS("text-align", "right");
      await expect(firstRow).toContainText("+8,500.00 CNY");
      await expect(firstRow).toContainText("未分类");
      await expect(
        transactions.getByText("自 Travel card（已归档）", { exact: true }),
      ).toBeVisible();
      await expect(
        transactions.getByText("转出 Old wallet（已归档）", {
          exact: true,
        }),
      ).toBeVisible();
      await expect(
        transactions.getByText("转入 Operating cash", { exact: true }),
      ).toBeVisible();
      await expect(
        transactions.getByText("-27.00 CNY", { exact: true }),
      ).toBeVisible();
      const view = firstRow.getByRole("link", { name: /^查看/ });
      await view.focus();
      await page.keyboard.press("Tab");
      const more = firstRow.getByRole("button", { name: /^更多操作/ });
      await expect(more).toBeFocused();
      await more.press("Enter");
      const edit = page.getByRole("menuitem", { name: /^编辑/ }).first();
      await expect(edit).toBeFocused();
      await edit.press("Enter");
      const editDialog = page.getByRole("dialog", {
        name: "Edit Income",
        exact: true,
      });
      await expect(editDialog).toBeVisible();
      await editDialog.press("Escape");
      await expect(more).toBeFocused();
      await more.press("Enter");
      const remove = page.getByRole("menuitem", { name: /^删除/ }).first();
      await remove.press("Enter");
      const confirmation = page.getByRole("alertdialog", {
        name: "Delete transaction?",
      });
      await expect(
        confirmation.getByRole("button", { name: "Cancel" }),
      ).toBeFocused();
      await confirmation.press("Escape");
      await expect(more).toBeFocused();
      expect(
        await page.evaluate(
          () =>
            document.documentElement.scrollWidth <=
            document.documentElement.clientWidth,
        ),
      ).toBe(true);
    }
    expectNoBrowserErrors(errors);
  });
}

for (const viewportWidth of [1024, 1280, 1440, 1920]) {
  test(`wraps long Transaction references at ${viewportWidth}px without horizontal document scroll`, async ({
    page,
  }) => {
    const errors = collectBrowserErrors(page);
    await page.setViewportSize({ height: 900, width: viewportWidth });
    await page.route("**/api/finance/ledgers", async (route) => {
      await route.fulfill({ json: financeLedgers });
    });
    await page.route("**/api/finance/ledgers/*/accounts", async (route) => {
      await route.fulfill({ json: [longTransactionAccount] });
    });
    await page.route("**/api/finance/ledgers/*/categories", async (route) => {
      await route.fulfill({ json: [longTransactionCategory] });
    });
    await page.route("**/api/finance/currencies", async (route) => {
      await route.fulfill({ json: financeCurrencies });
    });
    await page.route(
      "**/api/finance/ledgers/*/transactions**",
      async (route) => {
        await route.fulfill({ json: longReferenceTransactionPage });
      },
    );
    const transactions = page.getByRole("region", {
      exact: true,
      name: "Transactions",
    });

    await page.goto(
      `/finance/transactions?ledger=${financeLedgers[0]!.id}&account_id=${longTransactionAccount.id}&category_id=${longTransactionCategory.id}`,
    );

    const appliedFilters = transactions.getByText(
      `Applied filters: Account ${longTransactionAccountName} · Category ${longTransactionCategoryName}`,
      { exact: true },
    );
    const transaction = transactions.getByRole("row", {
      name: /^收入，2026-08-16，Transaction ID /,
    });
    const accountReference = transaction.getByText(
      `计入 ${longTransactionAccountName}`,
      { exact: true },
    );

    await expect(appliedFilters).toBeVisible();
    await expect(accountReference).toBeVisible();
    await expect(transaction).toContainText(longTransactionCategoryName);
    for (const collapsed of [false, true]) {
      if (collapsed) {
        await page.getByRole("button", { name: "收起侧边栏" }).click();
        await expect(page.getByRole("complementary")).toHaveCSS(
          "width",
          "56px",
        );
      }
      for (const reference of [appliedFilters, accountReference]) {
        expect(
          await reference.evaluate(
            (element) => element.scrollWidth <= element.clientWidth,
          ),
        ).toBe(true);
      }
      expect(
        await transaction.evaluate((element) => {
          const row = element.getBoundingClientRect();
          return [...element.querySelectorAll("a, button")].every((action) => {
            const bounds = action.getBoundingClientRect();
            return bounds.left >= row.left && bounds.right <= row.right;
          });
        }),
      ).toBe(true);
      expect(
        await page.evaluate<boolean>(
          "document.documentElement.scrollWidth <= document.documentElement.clientWidth",
        ),
      ).toBe(true);
    }
    expectNoBrowserErrors(errors);
  });
}

for (const viewportWidth of [1024, 1280]) {
  test(`shows accessible Transaction detail and confirmation at ${viewportWidth}px`, async ({
    page,
  }, testInfo) => {
    const errors = collectBrowserErrors(page);
    const expense = financeTransactionPages[0]!.items[1]!;
    await page.setViewportSize({ height: 900, width: viewportWidth });
    await page.route("**/api/finance/ledgers", async (route) => {
      await route.fulfill({ json: financeLedgers });
    });
    await page.route("**/api/finance/ledgers/*/accounts", async (route) => {
      await route.fulfill({ json: financeAccounts });
    });
    await page.route("**/api/finance/ledgers/*/categories", async (route) => {
      await route.fulfill({ json: financeCategories });
    });
    await page.route("**/api/finance/currencies", async (route) => {
      await route.fulfill({ json: financeCurrencies });
    });
    await page.route(
      "**/api/finance/ledgers/*/transactions**",
      async (route) => {
        await route.fulfill({ json: financeTransactionPages[0] });
      },
    );
    await page.route(
      "**/api/finance/ledgers/*/transactions/*",
      async (route) => {
        await route.fulfill({ json: expense });
      },
    );

    await page.goto(
      `/finance/transactions/${expense.id}?ledger=${financeLedgers[0]!.id}`,
    );
    await expect(
      page.getByRole("heading", { name: "Transaction detail" }),
    ).toBeVisible();
    await expect(page.getByText("Travel card (archived)")).toBeVisible();
    await expect(page.getByText("Subscriptions (archived)")).toBeVisible();
    expect(
      await page.evaluate<boolean>(
        "document.documentElement.scrollWidth <= document.documentElement.clientWidth",
      ),
    ).toBe(true);
    await expectNoAccessibilityViolations(
      page,
      page.getByRole("region", { name: "Transactions" }),
      testInfo,
    );

    await page.getByRole("button", { name: "Delete transaction" }).click();
    const confirmation = page.getByRole("alertdialog", {
      name: "Delete transaction?",
    });
    await expect(
      confirmation.getByRole("button", { name: "Cancel" }),
    ).toBeFocused();
    await expect(confirmation).toContainText("cannot be undone or restored");
    await expectNoAccessibilityViolations(page, confirmation, testInfo);
    await confirmation.getByRole("button", { name: "Cancel" }).click();
    await expect(confirmation).not.toBeVisible();
    await page.getByRole("link", { name: "Back to Transactions" }).click();
    await expect(page).toHaveURL(
      `/finance/transactions?ledger=${financeLedgers[0]!.id}`,
    );
    await page.goBack();
    await expect(
      page.getByRole("heading", { name: "Transaction detail" }),
    ).toBeVisible();
    expectNoBrowserErrors(errors);
  });
}

test("replaces an archived Account Adjustment in an accessible narrow dialog", async ({
  page,
}, testInfo) => {
  const errors = collectBrowserErrors(page);
  const original = financeTransactionPages[1]!.items[1]!;
  if (original.kind !== "balanceAdjustment")
    throw new Error("Expected an Adjustment fixture");
  const archivedAccount = AccountResponse.parse({
    ...financeAccounts[1]!,
    name: longTransactionAccountName,
  });
  const adjustment = FinanceTransactionResponse.parse({
    ...original,
    account: {
      id: archivedAccount.id,
      name: archivedAccount.name,
      status: "archived",
    },
    correctionDelta: { amount: "-27.00", currency: "USD" },
  });
  if (adjustment.kind !== "balanceAdjustment")
    throw new Error("Expected an Adjustment");
  const updated = FinanceTransactionResponse.parse({
    ...adjustment,
    correctionDelta: { amount: "1.00", currency: "USD" },
  });
  if (updated.kind !== "balanceAdjustment")
    throw new Error("Expected an updated Adjustment");
  let current = adjustment;
  await page.setViewportSize({ height: 812, width: 375 });
  await page.route("**/api/finance/ledgers", async (route) => {
    await route.fulfill({ json: financeLedgers });
  });
  await page.route("**/api/finance/ledgers/*/accounts", async (route) => {
    await route.fulfill({ json: [archivedAccount, financeAccounts[0]!] });
  });
  await page.route("**/api/finance/currencies", async (route) => {
    await route.fulfill({ json: financeCurrencies });
  });
  await page.route("**/api/finance/ledgers/*/transactions/*", async (route) => {
    await route.fulfill({ json: current });
  });
  await page.route(
    "**/api/finance/ledgers/*/accounts/*/balance-adjustment-context**",
    async (route) => {
      const url = new URL(route.request().url());
      expect(url.searchParams.get("replacingTransactionId")).toBe(
        adjustment.id,
      );
      expect(url.searchParams.get("transactionDate")).toBe(
        adjustment.transactionDate,
      );
      await route.fulfill({
        json: BalanceAdjustmentContextResponse.parse({
          account: adjustment.account,
          accountNature: "liability",
          derivedComparisonBalance: {
            amount: "9007199254740993.25",
            currency: "USD",
          },
          transactionDate: adjustment.transactionDate,
        }),
      });
    },
  );
  await page.route(
    "**/api/finance/ledgers/*/balance-adjustments/*",
    async (route) => {
      const body = route.request().postDataJSON();
      expect(body).toMatchObject({
        accountId: archivedAccount.id,
        expectedAccountNature: "liability",
        expectedDerivedBalance: {
          amount: "9007199254740993.25",
          currency: "USD",
        },
        targetBalance: { amount: "9007199254740994.25", currency: "USD" },
      });
      current = updated;
      await route.fulfill({
        json: { outcome: "updated", transaction: updated },
      });
    },
  );

  await page.goto(
    `/finance/transactions/${adjustment.id}?ledger=${financeLedgers[0]!.id}`,
  );
  await page.getByRole("button", { name: "Edit Balance Adjustment" }).click();
  const dialog = page.getByRole("dialog", { name: "Edit Balance Adjustment" });
  await expect(dialog.getByRole("combobox", { name: "Account" })).toHaveValue(
    archivedAccount.id,
  );
  await expect(dialog.getByRole("option", { name: /archived/ })).toBeAttached();
  await expect(dialog.getByText("9,007,199,254,740,993.25 USD")).toBeVisible();
  await dialog
    .getByRole("textbox", { name: "Target balance" })
    .fill("9007199254740994.25");
  await expect(dialog.getByText("+1.00 USD")).toBeVisible();
  expect(
    await dialog.evaluate(
      (element) => element.scrollWidth <= element.clientWidth,
    ),
  ).toBe(true);
  expect(
    await dialog.evaluate((element) => {
      const bounds = element.getBoundingClientRect();
      return (
        bounds.left >= 0 &&
        bounds.right <= element.ownerDocument.documentElement.clientWidth
      );
    }),
  ).toBe(true);
  await expectNoAccessibilityViolations(page, dialog, testInfo);
  await dialog.getByRole("button", { name: "Save adjustment" }).click();
  await expect(
    page.getByRole("region", { name: "Transactions" }).getByRole("status"),
  ).toContainText("Balance Adjustment updated.");
  expectNoBrowserErrors(errors);
});

test("keeps long Account names and Transaction identity inside a narrow delete confirmation", async ({
  page,
}, testInfo) => {
  const errors = collectBrowserErrors(page);
  const transaction = longReferenceTransactionPage.items[0]!;
  await page.setViewportSize({ height: 812, width: 375 });
  await page.route("**/api/finance/ledgers", async (route) => {
    await route.fulfill({ json: financeLedgers });
  });
  await page.route("**/api/finance/ledgers/*/transactions/*", async (route) => {
    await route.fulfill({ json: transaction });
  });

  await page.goto(
    `/finance/transactions/${transaction.id}?ledger=${financeLedgers[0]!.id}`,
  );
  await page.getByRole("button", { name: "Delete transaction" }).click();
  const confirmation = page.getByRole("alertdialog", {
    name: "Delete transaction?",
  });
  await expect(confirmation).toContainText(longTransactionAccountName);
  await expect(confirmation).toContainText(`Transaction ID ${transaction.id}`);
  await expect(
    confirmation.getByRole("button", { name: "Cancel" }),
  ).toBeFocused();
  for (const locator of [
    confirmation,
    confirmation.locator('[data-slot="alert-dialog-description"]'),
  ]) {
    expect(
      await locator.evaluate(
        (element) => element.scrollWidth <= element.clientWidth,
      ),
    ).toBe(true);
  }
  expect(
    await confirmation.evaluate((element) => {
      const bounds = element.getBoundingClientRect();
      return (
        bounds.left >= 0 &&
        bounds.right <= element.ownerDocument.documentElement.clientWidth
      );
    }),
  ).toBe(true);
  await expectNoAccessibilityViolations(page, confirmation, testInfo);
  expectNoBrowserErrors(errors);
});

test("carries a new Ledger through setup, four entries, history, detail, and navigation", async ({
  page,
}, testInfo) => {
  test.setTimeout(60_000);
  const errors = collectBrowserErrors(page);
  const missingResources: string[] = [];
  page.on("response", (response) => {
    if (response.status() === 404) missingResources.push(response.url());
  });
  await page.setViewportSize({ height: 900, width: 1024 });
  const secondLedger = LedgerResponse.parse({
    id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    name: "Projects",
  });
  const ledgers: Array<(typeof financeLedgers)[number]> = [];
  const accounts: Array<(typeof financeAccounts)[number]> = [];
  const categories: Array<(typeof financeCategories)[number]> = [];
  const entries: Array<ReturnType<typeof FinanceTransactionResponse.parse>> =
    [];
  const submitted: unknown[] = [];
  const accountRef = (account: (typeof financeAccounts)[number]) => ({
    id: account.id,
    name: account.name,
    status: account.status,
  });
  const expense = FinanceTransactionResponse.parse({
    account: accountRef(financeAccounts[0]!),
    categoryAllocations: [
      {
        amount: { amount: "12.99", currency: "CNY" },
        category: {
          id: financeCategories[0]!.id,
          name: financeCategories[0]!.name,
          status: "active",
        },
      },
    ],
    economicAmount: { amount: "12.99", currency: "CNY" },
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    kind: "expense",
    ledgerId: financeLedgers[0]!.id,
    note: "Cafe",
    transactionDate: "2026-08-16",
  });
  const income = FinanceTransactionResponse.parse({
    account: accountRef(financeAccounts[0]!),
    categoryAllocations: [
      { amount: { amount: "40.00", currency: "CNY" }, category: null },
    ],
    economicAmount: { amount: "40.00", currency: "CNY" },
    id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbc",
    kind: "income",
    ledgerId: financeLedgers[0]!.id,
    note: "Pay",
    transactionDate: "2026-08-15",
  });
  const transfer = FinanceTransactionResponse.parse({
    destinationAccount: accountRef(financeAccounts[2]!),
    destinationAmount: { amount: "5.00", currency: "CNY" },
    id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
    kind: "internalTransfer",
    ledgerId: financeLedgers[0]!.id,
    note: null,
    sourceAccount: accountRef(financeAccounts[0]!),
    sourceAmount: { amount: "5.00", currency: "CNY" },
    transactionDate: "2026-08-14",
  });
  const adjustment = FinanceTransactionResponse.parse({
    account: accountRef(financeAccounts[0]!),
    correctionDelta: { amount: "1.00", currency: "CNY" },
    id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
    kind: "balanceAdjustment",
    ledgerId: financeLedgers[0]!.id,
    note: "Counted",
    transactionDate: "2026-08-13",
  });
  await page.route("**/api/finance/ledgers", async (route) => {
    if (route.request().method() === "POST") {
      const next = ledgers.length === 0 ? financeLedgers[0]! : secondLedger;
      ledgers.push(next);
      await route.fulfill({
        json: createdLedgerReceipt(
          route.request().headers()["idempotency-key"]!,
          next.id,
        ),
        status: 201,
      });
    } else await route.fulfill({ json: ledgers });
  });
  await page.route("**/api/finance/currencies", async (route) => {
    await route.fulfill({ json: financeCurrencies });
  });
  await page.route("**/api/finance/ledgers/*/accounts", async (route) => {
    if (route.request().method() === "POST") {
      const next =
        accounts.length === 0 ? financeAccounts[0]! : financeAccounts[2]!;
      accounts.push(next);
      await route.fulfill({
        json: createdAccountReceipt(
          route.request().headers()["idempotency-key"]!,
          new URL(route.request().url()).pathname.split("/")[4]!,
          next.id,
        ),
        status: 201,
      });
    } else {
      const isPersonal = route.request().url().includes(financeLedgers[0]!.id);
      await route.fulfill({ json: isPersonal ? accounts : [] });
    }
  });
  await page.route("**/api/finance/ledgers/*/categories", async (route) => {
    if (route.request().method() === "POST") {
      categories.push(financeCategories[0]!);
      await route.fulfill({
        json: createdCategoryReceipt(
          route.request().headers()["idempotency-key"]!,
          new URL(route.request().url()).pathname.split("/")[4]!,
          financeCategories[0]!.id,
        ),
        status: 201,
      });
    } else await route.fulfill({ json: categories });
  });
  await page.route(
    "**/api/finance/ledgers/*/overview?month=*",
    async (route) => {
      const url = new URL(route.request().url());
      const month = url.searchParams.get("month")!;
      const ledger = url.pathname.includes(financeLedgers[0]!.id)
        ? financeLedgers[0]!
        : secondLedger;
      const visible = ledger.id === financeLedgers[0]!.id ? entries : [];
      const template = financeOverviewForMonth(month);
      await route.fulfill({
        json: {
          ...template,
          accounts: ledger.id === financeLedgers[0]!.id ? accounts : [],
          days: visible
            .filter((entry) => entry.transactionDate.startsWith(month))
            .map((entry) => ({
              activityByCurrency: [],
              date: entry.transactionDate,
              transactionCount: 1,
              transactionCountByKind: {
                balanceAdjustment: Number(entry.kind === "balanceAdjustment"),
                expense: Number(entry.kind === "expense"),
                income: Number(entry.kind === "income"),
                internalTransfer: Number(entry.kind === "internalTransfer"),
              },
            })),
          financialPositionByCurrency:
            ledger.id === financeLedgers[0]!.id && accounts.length > 0
              ? template.financialPositionByCurrency.slice(0, 1)
              : [],
          ledger,
          monthSummaryByCurrency:
            ledger.id === financeLedgers[0]!.id && accounts.length > 0
              ? template.monthSummaryByCurrency.slice(0, 1)
              : [],
        },
      });
    },
  );
  await page.route(
    "**/api/finance/ledgers/*/accounts/*/balance-adjustment-context**",
    async (route) => {
      await route.fulfill({
        json: BalanceAdjustmentContextResponse.parse({
          account: accountRef(financeAccounts[0]!),
          accountNature: "asset",
          derivedComparisonBalance: {
            amount: "18420.35",
            currency: "CNY",
          },
          transactionDate: new URL(route.request().url()).searchParams.get(
            "transactionDate",
          ),
        }),
      });
    },
  );
  await page.route(
    "**/api/finance/ledgers/*/balance-adjustments",
    async (route) => {
      submitted.push(route.request().postDataJSON());
      entries.unshift(adjustment);
      await route.fulfill({
        json: AdjustmentSubmissionReceipt.parse({
          ...createdTransactionReceipt(
            route.request().headers()["idempotency-key"]!,
            adjustment.ledgerId,
            adjustment.id,
          ),
          operation: "createBalanceAdjustment",
        }),
        status: 200,
      });
    },
  );
  await page.route("**/api/finance/ledgers/*/transactions", async (route) => {
    if (route.request().method() === "POST") {
      const body = route.request().postDataJSON() as { kind: string };
      submitted.push(body);
      const created =
        body.kind === "expense"
          ? expense
          : body.kind === "income"
            ? income
            : transfer;
      entries.unshift(created);
      await route.fulfill({
        json: createdTransactionReceipt(
          route.request().headers()["idempotency-key"]!,
          created.ledgerId,
          created.id,
        ),
        status: 201,
      });
    } else await route.fulfill({ json: { items: entries, nextCursor: null } });
  });
  await page.route("**/api/finance/ledgers/*/transactions?*", async (route) => {
    const url = new URL(route.request().url());
    const isPersonal = url.pathname.includes(financeLedgers[0]!.id);
    const kind = url.searchParams.get("kind");
    const from = url.searchParams.get("fromDate");
    const to = url.searchParams.get("toDate");
    const cursor = url.searchParams.get("cursor");
    const filtered = (isPersonal ? entries : []).filter(
      (entry) =>
        (!kind || entry.kind === kind) &&
        (!from || entry.transactionDate >= from) &&
        (!to || entry.transactionDate <= to),
    );
    const offset = cursor === "opaque-journey-cursor" ? 2 : 0;
    await route.fulfill({
      json: {
        items: filtered.slice(offset, offset + 2),
        nextCursor:
          filtered.length > offset + 2 ? "opaque-journey-cursor" : null,
      },
    });
  });
  await page.route("**/api/finance/ledgers/*/transactions/*", async (route) => {
    const id = new URL(route.request().url()).pathname.split("/").at(-1);
    const index = entries.findIndex((entry) => entry.id === id);
    if (index < 0) {
      await route.fulfill({ json: { detail: "Not found" }, status: 404 });
    } else if (route.request().method() === "DELETE") {
      entries.splice(index, 1);
      await route.fulfill({ status: 204 });
    } else if (route.request().method() === "PUT") {
      const body = route.request().postDataJSON() as { note: string };
      entries[index] = FinanceTransactionResponse.parse({
        ...entries[index],
        note: body.note,
      });
      await route.fulfill({ json: entries[index] });
    } else await route.fulfill({ json: entries[index] });
  });

  await page.goto("/finance/overview");
  await expect(
    page.getByRole("heading", { name: "Create your first Ledger" }),
  ).toBeVisible();
  await page.getByRole("textbox", { name: "Ledger name" }).fill("Personal");
  await page.getByRole("button", { name: "Create Ledger" }).click();
  await expect(page).toHaveURL(new RegExp(`ledger=${financeLedgers[0]!.id}`));
  await page.getByRole("link", { name: "Accounts", exact: true }).click();
  for (const account of [financeAccounts[0]!, financeAccounts[2]!]) {
    await page.getByRole("button", { name: "Create account" }).click();
    const dialog = page.getByRole("dialog", { name: "Create account" });
    await dialog
      .getByRole("textbox", { name: "Account name" })
      .fill(account.name);
    await dialog
      .getByRole("textbox", { name: "Opening balance" })
      .fill(account.openingBalance.amount);
    await dialog
      .getByLabel("Tracking start date")
      .fill(account.trackingStartDate);
    await dialog.getByRole("button", { name: "Create account" }).click();
    await expect(dialog).not.toBeVisible();
  }
  await page.getByRole("link", { name: "Categories", exact: true }).click();
  await page.getByRole("button", { name: "Create category" }).click();
  const categoryDialog = page.getByRole("dialog", { name: "Create category" });
  await categoryDialog
    .getByRole("textbox", { name: "Category name" })
    .fill("Food");
  await categoryDialog.getByRole("button", { name: "Create category" }).click();
  await expect(categoryDialog).not.toBeVisible();

  await page.getByRole("link", { name: "Transactions", exact: true }).click();
  const transactions = page.getByRole("region", {
    exact: true,
    name: "Transactions",
  });
  await expect(
    page.getByRole("heading", { name: "尚无 Transaction" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Record transaction", exact: true }),
  ).toHaveCount(2);
  const record = transactions
    .getByRole("group", { name: "Transaction history actions" })
    .getByRole("button", { name: "Record transaction", exact: true });
  for (const [kind, amount, date, note] of [
    ["Expense", "12.99", "2026-08-16", "Cafe"],
    ["Income", "40.00", "2026-08-15", "Pay"],
  ] as const) {
    await record.click();
    await page.getByRole("menuitem", { name: kind }).click();
    const dialog = page.getByRole("dialog", {
      name: `Record ${kind.toLowerCase()}`,
    });
    if (kind === "Income")
      await expectNoAccessibilityViolations(page, dialog, testInfo);
    await dialog.getByRole("textbox", { name: "Amount" }).fill(amount);
    await dialog.getByLabel("Transaction date").fill(date);
    await dialog.getByRole("textbox", { name: "Note" }).fill(note);
    if (kind === "Expense")
      await dialog
        .getByRole("combobox", { name: "Category" })
        .selectOption(financeCategories[0]!.id);
    await dialog
      .getByRole("button", { name: `Record ${kind.toLowerCase()}` })
      .click();
    await expect(dialog).not.toBeVisible();
  }
  await record.click();
  await page.getByRole("menuitem", { name: "Internal Transfer" }).click();
  const transferDialog = page.getByRole("dialog", {
    name: "Record internal transfer",
  });
  await expectNoAccessibilityViolations(page, transferDialog, testInfo);
  await transferDialog
    .getByRole("combobox", { name: "Destination Account" })
    .selectOption(financeAccounts[2]!.id);
  await transferDialog.getByRole("textbox", { name: "Amount" }).fill("5.00");
  await transferDialog.getByLabel("Transaction date").fill("2026-08-14");
  await transferDialog.getByRole("button", { name: "Record transfer" }).click();
  await expect(transferDialog).not.toBeVisible();
  await record.click();
  await page.getByRole("menuitem", { name: "Balance Adjustment" }).click();
  const adjustmentDialog = page.getByRole("dialog", {
    name: "Record balance adjustment",
  });
  await adjustmentDialog.getByLabel("Transaction date").fill("2026-08-13");
  await adjustmentDialog
    .getByRole("textbox", { name: "Target balance" })
    .fill("18421.35");
  await adjustmentDialog.getByRole("textbox", { name: "Note" }).fill("Counted");
  await adjustmentDialog
    .getByRole("button", { name: "Record adjustment" })
    .click();
  await expect(adjustmentDialog).not.toBeVisible();
  expect(submitted).toHaveLength(4);
  await expect(
    transactions.getByRole("row", { name: /Transaction ID/ }),
  ).toHaveCount(2);
  await transactions.getByRole("button", { name: "加载更多" }).click();
  await expect(
    transactions.getByRole("row", { name: /Transaction ID/ }),
  ).toHaveCount(4);
  for (const kind of [
    "支出",
    "收入",
    "Internal Transfer",
    "Balance Adjustment",
  ]) {
    await expect(
      transactions.getByRole("row", {
        name: new RegExp(`^${kind}，2026-08-1[3-6]，Transaction ID `),
      }),
    ).toBeVisible();
  }
  await expectNoAccessibilityViolations(page, transactions, testInfo);

  await transactions
    .getByRole("row", { name: /^支出，2026-08-16/ })
    .getByRole("link", { name: /^查看/ })
    .click();
  await expect(page).toHaveURL(new RegExp(`/transactions/${expense.id}`));
  await page.getByRole("button", { name: "Edit Expense" }).click();
  const editDialog = page.getByRole("dialog", { name: "Edit Expense" });
  await editDialog.getByRole("textbox", { name: "Note" }).fill("Cafe revised");
  await editDialog.getByRole("button", { name: "Save changes" }).click();
  await expect(editDialog).not.toBeVisible();
  await expect(page.getByRole("article")).toContainText("Cafe revised");
  await page.reload();
  await expect(page.getByRole("article")).toContainText("Cafe revised");
  await page.getByRole("button", { name: "Delete transaction" }).click();
  const confirmation = page.getByRole("alertdialog", {
    name: "Delete transaction?",
  });
  await expect(
    confirmation.getByRole("button", { name: "Cancel" }),
  ).toBeFocused();
  await confirmation
    .getByRole("button", { name: "Delete transaction" })
    .click();
  await expect(page).toHaveURL(
    new RegExp(`/finance/transactions\\?ledger=${financeLedgers[0]!.id}`),
  );
  await expect(transactions.getByRole("row", { name: /^支出，/ })).toHaveCount(
    0,
  );
  await expect(
    page.getByRole("status", { name: "Transaction completion" }),
  ).toHaveText("Transaction deleted.");
  await expect(
    page.getByRole("heading", { name: "Transactions", level: 1 }),
  ).toBeFocused();
  await expect(
    page.getByRole("heading", { name: "Transactions", level: 1 }),
  ).toHaveAccessibleDescription("Transaction deleted.");

  await page.getByRole("link", { name: "Overview", exact: true }).click();
  await page.goto(
    `/finance/overview?ledger=${financeLedgers[0]!.id}&month=2026-08&date=2026-08-15`,
  );
  await expect(page.getByRole("region", { name: "当日明细" })).toContainText(
    "40.00 CNY",
  );
  await page.getByRole("button", { name: "Personal" }).click();
  await page.getByRole("menuitem", { name: "Create Ledger" }).click();
  const ledgerDialog = page.getByRole("dialog", { name: "Create Ledger" });
  await expectNoAccessibilityViolations(page, ledgerDialog, testInfo);
  await ledgerDialog
    .getByRole("textbox", { name: "Ledger name" })
    .fill("Projects");
  await ledgerDialog
    .getByRole("button", { name: "Create", exact: true })
    .click();
  await expect(page).toHaveURL(new RegExp(`ledger=${secondLedger.id}`));
  await expect(
    page.getByRole("region", { name: "Account 余额" }),
  ).toContainText("此 Ledger 尚无 Account");
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`ledger=${financeLedgers[0]!.id}`));
  await page.goForward();
  await expect(page).toHaveURL(new RegExp(`ledger=${secondLedger.id}`));
  await page.reload();
  await expect(page.getByRole("button", { name: "Projects" })).toBeVisible();
  await page.getByRole("button", { name: "Projects" }).click();
  await page.getByRole("menuitem", { name: "Personal" }).click();
  await expect(page).toHaveURL(new RegExp(`ledger=${financeLedgers[0]!.id}`));
  for (const width of [1024, 1280, 1440]) {
    await page.setViewportSize({ height: 900, width });
    for (const destination of [
      "Overview",
      "Transactions",
      "Accounts",
      "Categories",
    ]) {
      await page.getByRole("link", { name: destination, exact: true }).click();
      await expect(
        page.getByRole("region", { name: destination, exact: true }),
      ).toBeVisible();
      expect(
        await page.evaluate<boolean>(
          "document.documentElement.scrollWidth <= document.documentElement.clientWidth",
        ),
      ).toBe(true);
    }
  }
  expect(
    await page.evaluate<boolean>(
      "document.documentElement.scrollWidth <= document.documentElement.clientWidth",
    ),
  ).toBe(true);
  expect(missingResources).toEqual([]);
  expectNoBrowserErrors(errors);
});

test("keeps an Adjustment draft and exact context through a browser conflict", async ({
  page,
}, testInfo) => {
  const errors = collectBrowserErrors(page);
  await page.setViewportSize({ height: 900, width: 1024 });
  const submitted: unknown[] = [];
  let contextReads = 0;
  await page.route("**/api/finance/ledgers", async (route) => {
    await route.fulfill({ json: financeLedgers });
  });
  await page.route("**/api/finance/currencies", async (route) => {
    await route.fulfill({ json: financeCurrencies });
  });
  await page.route("**/api/finance/ledgers/*/accounts", async (route) => {
    await route.fulfill({ json: [financeAccounts[0]] });
  });
  await page.route("**/api/finance/ledgers/*/categories", async (route) => {
    await route.fulfill({ json: financeCategories });
  });
  await page.route("**/api/finance/ledgers/*/transactions?*", async (route) => {
    await route.fulfill({ json: { items: [], nextCursor: null } });
  });
  await page.route(
    "**/api/finance/ledgers/*/accounts/*/balance-adjustment-context**",
    async (route) => {
      contextReads += 1;
      await route.fulfill({
        json: BalanceAdjustmentContextResponse.parse({
          account: {
            id: financeAccounts[0]!.id,
            name: financeAccounts[0]!.name,
            status: "active",
          },
          accountNature: "asset",
          derivedComparisonBalance: {
            amount: contextReads === 1 ? "20.00" : "27.50",
            currency: "CNY",
          },
          transactionDate: new URL(route.request().url()).searchParams.get(
            "transactionDate",
          ),
        }),
      });
    },
  );
  await page.route(
    "**/api/finance/ledgers/*/balance-adjustments",
    async (route) => {
      submitted.push(route.request().postDataJSON());
      if (submitted.length === 1) {
        await route.fulfill({
          json: {
            code: "account_balance_changed",
            detail: "Authoritative context changed.",
            status: 409,
            title: "Conflict",
            type: "about:blank",
            submissionReceipt: AdjustmentSubmissionReceipt.parse({
              ...createdTransactionReceipt(
                route.request().headers()["idempotency-key"]!,
                financeLedgers[0]!.id,
                financeLedgers[0]!.id,
              ),
              operation: "createBalanceAdjustment",
              outcome: {
                kind: "rejected",
                problem: {
                  code: "account_balance_changed",
                  detail: "Authoritative context changed.",
                  status: 409,
                  title: "Conflict",
                  type: "about:blank",
                },
              },
            }),
          },
          status: 409,
        });
      } else {
        await route.fulfill({
          json: AdjustmentSubmissionReceipt.parse({
            ...createdTransactionReceipt(
              route.request().headers()["idempotency-key"]!,
              financeLedgers[0]!.id,
              financeLedgers[0]!.id,
            ),
            operation: "createBalanceAdjustment",
            outcome: { kind: "noChange" },
          }),
        });
      }
    },
  );
  await page.goto(`/finance/transactions?ledger=${financeLedgers[0]!.id}`);
  await page
    .getByRole("group", { name: "Transaction history actions" })
    .getByRole("button", { name: "Record transaction", exact: true })
    .click();
  await page.getByRole("menuitem", { name: "Balance Adjustment" }).click();
  const dialog = page.getByRole("dialog", {
    name: "Record balance adjustment",
  });
  const target = dialog.getByRole("textbox", { name: "Target balance" });
  const note = dialog.getByRole("textbox", { name: "Note" });
  await target.fill("25.00");
  await note.fill("Counted independently");
  await expect(dialog.getByText("+5.00 CNY")).toBeVisible();
  await dialog.getByRole("button", { name: "Record adjustment" }).click();
  const conflict = dialog.getByRole("alert");
  await expect(conflict).toContainText("Account balance changed");
  await expect(conflict).toContainText(
    "Derived balance changed from 20.00 CNY to 27.50 CNY.",
  );
  await expect(dialog.getByText("-2.50 CNY")).toBeVisible();
  await expect(target).toHaveValue("25.00");
  await expect(note).toHaveValue("Counted independently");
  expect(submitted).toHaveLength(1);
  await expectNoAccessibilityViolations(page, dialog, testInfo);
  await dialog.getByRole("button", { name: "Record adjustment" }).click();
  await expect(dialog).not.toBeVisible();
  expect(submitted).toEqual([
    expect.objectContaining({
      expectedDerivedBalance: { amount: "20.00", currency: "CNY" },
      targetBalance: { amount: "25.00", currency: "CNY" },
    }),
    expect.objectContaining({
      expectedDerivedBalance: { amount: "27.50", currency: "CNY" },
      targetBalance: { amount: "25.00", currency: "CNY" },
    }),
  ]);
  expect(errors.pageErrors).toEqual([]);
  expect(errors.consoleErrors).toEqual([
    expect.stringMatching(/Failed to load resource:.*409/),
  ]);
});

test("keeps history usable after a database error and handles a removed detail", async ({
  page,
}, testInfo) => {
  test.setTimeout(75_000);
  const errors = collectBrowserErrors(page);
  let allowNextPage = false;
  let failedPageRequests = 0;
  await page.setViewportSize({ height: 900, width: 1024 });
  await page.route("**/api/finance/ledgers", async (route) => {
    await route.fulfill({ json: financeLedgers });
  });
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
    const cursor = new URL(route.request().url()).searchParams.get("cursor");
    if (cursor && !allowNextPage) {
      failedPageRequests += 1;
      await route.fulfill({
        json: {
          code: "database_unavailable",
          detail: "constraint internal secret 7fca",
          status: 503,
          title: "Service unavailable",
          type: "about:blank",
        },
        status: 503,
      });
    } else {
      await route.fulfill({
        json: cursor ? financeTransactionPages[1] : financeTransactionPages[0],
      });
    }
  });
  await page.route("**/api/finance/ledgers/*/transactions/*", async (route) => {
    await route.fulfill({
      json: {
        code: "finance_transaction_not_found",
        detail: "constraint internal secret 7fca",
        status: 404,
        title: "Not found",
        type: "about:blank",
      },
      status: 404,
    });
  });
  await page.goto(`/finance/transactions?ledger=${financeLedgers[0]!.id}`);
  const transactions = page.getByRole("region", {
    exact: true,
    name: "Transactions",
  });
  await expect(
    transactions.getByRole("row", { name: /Transaction ID/ }),
  ).toHaveCount(2);
  await transactions.getByRole("button", { name: "加载更多" }).click();
  const failure = transactions.getByRole("alert").filter({
    hasText: "无法加载更多 Transaction。",
  });
  await expect(failure).toContainText(
    "无法加载更多 Transaction。已加载的结果仍保留。",
    { timeout: 20_000 },
  );
  await expect(
    transactions.getByRole("row", { name: /Transaction ID/ }),
  ).toHaveCount(2);
  await expect(page.getByText("constraint internal secret 7fca")).toHaveCount(
    0,
  );
  await expectNoAccessibilityViolations(page, transactions, testInfo);
  allowNextPage = true;
  await transactions.getByRole("button", { name: "重试加载更多" }).click();
  await expect(
    transactions.getByRole("row", { name: /Transaction ID/ }),
  ).toHaveCount(4);
  await transactions
    .getByRole("row", { name: /^Balance Adjustment/ })
    .getByRole("link", { name: /^查看/ })
    .click();
  const unavailable = page.getByRole("heading", {
    name: "Transaction unavailable",
  });
  await expect(unavailable).toBeVisible();
  await expect(unavailable).toBeFocused();
  await expect(page.getByText("constraint internal secret 7fca")).toHaveCount(
    0,
  );
  await expectNoAccessibilityViolations(
    page,
    page.getByRole("region", { name: "Transactions" }),
    testInfo,
  );
  expect(failedPageRequests).toBeGreaterThan(0);
  expect(errors.pageErrors).toEqual([]);
  expect(errors.consoleErrors.length).toBeGreaterThanOrEqual(2);
  expect(
    errors.consoleErrors.filter(
      (message) => !/Failed to load resource:.*(503|404)/.test(message),
    ),
  ).toEqual([]);
});

test("recovers Category lifecycle conflicts and preserves locked Account semantics", async ({
  page,
}, testInfo) => {
  test.setTimeout(60_000);
  const errors = collectBrowserErrors(page);
  await page.setViewportSize({ height: 900, width: 1024 });
  const duplicate = CategoryResponse.parse({
    id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
    name: "Subscriptions",
    status: "active",
  });
  const categories = [financeCategories[0]!, duplicate, financeCategories[1]!];
  let unarchiveAttempts = 0;
  await page.route("**/api/finance/ledgers", async (route) => {
    await route.fulfill({ json: financeLedgers });
  });
  await page.route("**/api/finance/currencies", async (route) => {
    await route.fulfill({ json: financeCurrencies });
  });
  await page.route("**/api/finance/ledgers/*/accounts", async (route) => {
    await route.fulfill({ json: financeAccounts });
  });
  await page.route("**/api/finance/ledgers/*/accounts/*", async (route) => {
    await route.fulfill({
      json: {
        code: "finance_account_semantics_locked",
        detail: "database constraint internal secret 7fca",
        status: 409,
        title: "Conflict",
        type: "about:blank",
      },
      status: 409,
    });
  });
  await page.route("**/api/finance/ledgers/*/categories", async (route) => {
    if (route.request().method() === "POST") {
      const terminal = rejectedNestedProblem(
        "createFinanceCategory",
        route.request().headers()["idempotency-key"]!,
        financeLedgers[0]!.id,
      );
      await route.fulfill({
        json: {
          ...terminal,
          code: "finance_category_name_conflict",
          detail: "database constraint internal secret 7fca",
          status: 409,
          title: "Conflict",
          type: "about:blank",
        },
        status: 409,
      });
    } else await route.fulfill({ json: categories });
  });
  await page.route("**/api/finance/ledgers/*/categories/*", async (route) => {
    const body = route.request().postDataJSON() as { name: string };
    const updated = CategoryResponse.parse({
      ...categories[2],
      name: body.name,
    });
    categories[2] = updated;
    await route.fulfill({ json: updated });
  });
  await page.route(
    "**/api/finance/ledgers/*/categories/*/unarchive",
    async (route) => {
      unarchiveAttempts += 1;
      if (unarchiveAttempts === 1) {
        await route.fulfill({
          json: {
            code: "finance_category_name_conflict",
            detail: "database constraint internal secret 7fca",
            status: 409,
            title: "Conflict",
            type: "about:blank",
          },
          status: 409,
        });
      } else {
        const active = CategoryResponse.parse({
          ...categories[2],
          status: "active",
        });
        categories[2] = active;
        await route.fulfill({ json: active });
      }
    },
  );

  await page.goto(`/finance/categories?ledger=${financeLedgers[0]!.id}`);
  const categoryRegion = page.getByRole("region", {
    exact: true,
    name: "Categories",
  });
  await categoryRegion.getByRole("button", { name: "Create category" }).click();
  const create = page.getByRole("dialog", { name: "Create category" });
  const name = create.getByRole("textbox", { name: "Category name" });
  await name.fill("Food");
  await create.getByRole("button", { name: "Create category" }).click();
  await expect(name).toHaveAttribute("aria-invalid", "true");
  await expect(name).toHaveAttribute(
    "aria-errormessage",
    "create-category-name-error",
  );
  await expect(
    create.getByText("A Category with this name already exists."),
  ).toBeVisible();
  await expect(name).toHaveValue("Food");
  await expect(create).not.toContainText("constraint internal secret");
  await expectNoAccessibilityViolations(page, create, testInfo);
  await create.getByRole("button", { name: "Cancel" }).click();
  await expect(
    categoryRegion.getByRole("button", { name: "Create category" }),
  ).toBeFocused();

  const archivedActions = categoryRegion.getByRole("button", {
    name: `Actions for Subscriptions, Category ID ${financeCategories[1]!.id}`,
  });
  await archivedActions.click();
  await page
    .getByRole("menuitem", { name: /Unarchive Subscriptions.*Category ID/ })
    .click();
  const lifecycleError = categoryRegion.getByRole("alert");
  await expect(lifecycleError).toContainText("rename it, then retry Unarchive");
  await expect(lifecycleError).not.toContainText("constraint internal secret");
  await lifecycleError
    .getByRole("button", { name: /Rename Subscriptions/ })
    .click();
  const rename = page.getByRole("dialog", { name: /Rename Subscriptions/ });
  await expectNoAccessibilityViolations(page, rename, testInfo);
  await rename
    .getByRole("textbox", { name: "Category name" })
    .fill("Subscriptions restored");
  await rename.getByRole("button", { name: "Rename category" }).click();
  await expect(rename).not.toBeVisible();
  const restoredActions = categoryRegion.getByRole("button", {
    name: "Actions for Subscriptions restored",
  });
  await restoredActions.click();
  await page
    .getByRole("menuitem", { name: "Unarchive Subscriptions restored" })
    .click();
  await expect(
    categoryRegion
      .getByRole("status")
      .filter({ hasText: "Subscriptions restored unarchived." }),
  ).toContainText("Subscriptions restored unarchived.");
  await expect(restoredActions).toBeFocused();
  expect(unarchiveAttempts).toBe(2);

  await page.getByRole("link", { name: "Accounts", exact: true }).click();
  const accounts = page.getByRole("region", { exact: true, name: "Accounts" });
  const accountActions = accounts.getByRole("button", {
    name: "Actions for Operating cash",
  });
  await accountActions.click();
  await page
    .getByRole("menuitem", {
      name: "Correct nature or currency for Operating cash",
    })
    .click();
  const correction = page.getByRole("dialog", {
    name: "Correct nature or currency",
  });
  await correction
    .getByRole("combobox", { name: "New nature" })
    .selectOption("liability");
  await correction.getByRole("button", { name: "Apply correction" }).click();
  await expect(correction.getByRole("alert")).toContainText(
    "An established financial position or Transaction history prevents reinterpretation.",
  );
  await expect(
    correction.getByRole("combobox", { name: "New nature" }),
  ).toHaveValue("liability");
  await expect(correction).not.toContainText("constraint internal secret");
  await expectNoAccessibilityViolations(page, correction, testInfo);
  await correction.getByRole("button", { name: "Return to Accounts" }).click();
  await expect(accountActions).toBeFocused();
  expect(errors.pageErrors).toEqual([]);
  expect(errors.consoleErrors).toEqual([
    expect.stringMatching(/Failed to load resource:.*409/),
    expect.stringMatching(/Failed to load resource:.*409/),
    expect.stringMatching(/Failed to load resource:.*409/),
  ]);
});

test("does not resurrect detail after pending deletion across Back, Forward, and reload", async ({
  page,
}, testInfo) => {
  const errors = collectBrowserErrors(page);
  const transaction = financeTransactionPages[0]!.items[0]!;
  let deleted = false;
  let detailReads = 0;
  let deletes = 0;
  let releaseDelete!: () => void;
  const deleteResponse = new Promise<void>((resolve) => {
    releaseDelete = resolve;
  });
  await mockOverviewDetails(page);
  await page.route("**/api/finance/ledgers", async (route) => {
    await route.fulfill({ json: financeLedgers });
  });
  await page.route("**/api/finance/ledgers/*/transactions?*", async (route) => {
    await route.fulfill({
      json: { items: deleted ? [] : [transaction], nextCursor: null },
    });
  });
  await page.route(
    `**/api/finance/ledgers/*/transactions/${transaction.id}`,
    async (route) => {
      if (route.request().method() === "DELETE") {
        deletes += 1;
        await deleteResponse;
        deleted = true;
        await route.fulfill({ status: 204 });
        return;
      }
      detailReads += 1;
      if (!deleted) await route.fulfill({ json: transaction });
      else {
        await route.fulfill({ json: { detail: "Not found" }, status: 404 });
      }
    },
  );
  await page.goto(`/finance/transactions?ledger=${financeLedgers[0]!.id}`);
  await page.getByRole("link", { name: /^查看/ }).click();
  await page
    .getByRole("button", { name: "Delete transaction", exact: true })
    .click();
  const deleteStarted = page.waitForRequest(
    (request) =>
      request.method() === "DELETE" && request.url().endsWith(transaction.id),
  );
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Delete transaction", exact: true })
    .click();
  await deleteStarted;
  await page.goBack();
  await expect(
    page.getByRole("row", {
      name: /^收入，2026-08-16，Transaction ID /,
    }),
  ).toBeVisible();
  const deletionConfirmed = page.waitForResponse(
    (response) =>
      response.request().method() === "DELETE" && response.status() === 204,
  );
  releaseDelete();
  await deletionConfirmed;
  await expect(
    page.getByRole("heading", { name: "尚无 Transaction" }),
  ).toBeVisible();
  expect(detailReads).toBe(1);

  await page.goForward();
  await expect(
    page.getByRole("button", { name: "Delete transaction", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Edit Income", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: "Transaction detail", exact: true }),
  ).toHaveCount(0);
  const unavailable = page.getByRole("heading", {
    name: "Transaction unavailable",
  });
  await expect(unavailable).toBeVisible();
  await expect(unavailable).toBeFocused();
  await expect(unavailable).toHaveAccessibleDescription("Transaction deleted.");
  await expect(page.getByRole("status")).toHaveText("Transaction deleted.");
  await expect(page).toHaveURL(
    `/finance/transactions/${transaction.id}?ledger=${financeLedgers[0]!.id}`,
  );
  for (let navigation = 0; navigation < 2; navigation += 1) {
    await page.goBack();
    await expect(
      page.getByRole("heading", { name: "尚无 Transaction" }),
    ).toBeVisible();
    await page.goForward();
    await expect(unavailable).toBeFocused();
  }
  expect(detailReads).toBe(1);
  expect(deletes).toBe(1);
  await page.reload();
  await expect(unavailable).toBeVisible();
  await expect(unavailable).toBeFocused();
  await expect(
    page.getByRole("button", { name: "Delete transaction", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Edit Income", exact: true }),
  ).toHaveCount(0);
  expect(detailReads).toBe(2);
  await expectNoAccessibilityViolations(page, unavailable, testInfo);
  expect(errors.pageErrors).toEqual([]);
  expect(errors.consoleErrors).toEqual([
    expect.stringMatching(/Failed to load resource:.*404/),
  ]);
});

for (const scenario of [
  { detail: "success", status: 204 },
  { detail: "pending", status: 204 },
  { detail: "success", status: 404 },
] as const) {
  test(`keeps remounted detail terminal after ${scenario.status} with a ${scenario.detail} GET`, async ({
    page,
  }, testInfo) => {
    const errors = collectBrowserErrors(page);
    const transaction = financeTransactionPages[0]!.items[0]!;
    let deleted = false;
    let detailReads = 0;
    let deletes = 0;
    let releaseDelete!: () => void;
    let releaseDetail!: () => void;
    const deleteResponse = new Promise<void>((resolve) => {
      releaseDelete = resolve;
    });
    const detailResponse = new Promise<void>((resolve) => {
      releaseDetail = resolve;
    });
    await mockOverviewDetails(page);
    await page.route("**/api/finance/ledgers", async (route) => {
      await route.fulfill({ json: financeLedgers });
    });
    await page.route(
      "**/api/finance/ledgers/*/transactions?*",
      async (route) => {
        await route.fulfill({
          json: { items: deleted ? [] : [transaction], nextCursor: null },
        });
      },
    );
    await page.route(
      `**/api/finance/ledgers/*/transactions/${transaction.id}`,
      async (route) => {
        if (route.request().method() === "DELETE") {
          deletes += 1;
          await deleteResponse;
          deleted = true;
          if (scenario.status === 204) await route.fulfill({ status: 204 });
          else
            await route.fulfill({
              status: 404,
              json: {
                type: "about:blank",
                title: "Not Found",
                status: 404,
                code: "finance_transaction_not_found",
                detail: "Transaction was already removed.",
              },
            });
          return;
        }
        detailReads += 1;
        if (detailReads === 2 && scenario.detail === "pending") {
          await detailResponse;
          if (route.request().failure()) return;
        }
        await route.fulfill({
          json: {
            ...transaction,
            note:
              detailReads === 1
                ? "Original projection"
                : "Remounted projection",
          },
        });
      },
    );
    const detailUrl = `/finance/transactions/${transaction.id}?ledger=${financeLedgers[0]!.id}`;
    await page.goto(`/finance/transactions?ledger=${financeLedgers[0]!.id}`);
    await page.getByRole("link", { name: /^查看/ }).click();
    await page
      .getByRole("button", { name: "Delete transaction", exact: true })
      .click();
    const deleteStarted = page.waitForRequest(
      (request) =>
        request.method() === "DELETE" && request.url().endsWith(transaction.id),
    );
    await page
      .getByRole("alertdialog")
      .getByRole("button", { name: "Delete transaction", exact: true })
      .click();
    await deleteStarted;
    await page.goBack();
    await expect(
      page.getByRole("row", {
        name: /^收入，2026-08-16，Transaction ID /,
      }),
    ).toBeVisible();
    const remountedRead = page.waitForRequest(
      (request) =>
        request.method() === "GET" && request.url().endsWith(transaction.id),
    );
    await page.goForward();
    await remountedRead;
    await expect(
      page.getByText(
        scenario.detail === "pending"
          ? "Original projection"
          : "Remounted projection",
        { exact: true },
      ),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Edit Income", exact: true }),
    ).toBeEnabled();
    await expect(
      page.getByRole("button", { name: "Delete transaction", exact: true }),
    ).toBeEnabled();
    expect(detailReads).toBe(2);
    const abortedRead =
      scenario.detail === "pending"
        ? page.waitForEvent("requestfailed", {
            predicate: (request) =>
              request.method() === "GET" &&
              request.url().endsWith(transaction.id),
          })
        : undefined;
    const deletionConfirmed = page.waitForResponse(
      (response) =>
        response.request().method() === "DELETE" &&
        response.status() === scenario.status,
    );
    releaseDelete();
    await deletionConfirmed;
    const unavailable = page.getByRole("heading", {
      name: "Transaction unavailable",
    });
    const completion =
      scenario.status === 204
        ? "Transaction deleted."
        : "Transaction unavailable. It was already removed.";
    await expect(unavailable).toBeVisible();
    await expect(unavailable).toBeFocused();
    await expect(unavailable).toHaveAccessibleDescription(completion);
    await expect(page.getByRole("status")).toHaveText(completion);
    if (abortedRead) {
      expect((await abortedRead).failure()?.errorText).toContain("ERR_ABORTED");
      releaseDetail();
    }
    await expect(
      page.getByRole("button", { name: "Edit Income", exact: true }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Delete transaction", exact: true }),
    ).toHaveCount(0);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByRole("alertdialog")).toHaveCount(0);
    await expect(
      page.getByText(/Original projection|Remounted projection/),
    ).toHaveCount(0);
    await expect(page).toHaveURL(detailUrl);
    for (let navigation = 0; navigation < 2; navigation += 1) {
      await page.goBack();
      await expect(
        page.getByRole("heading", { name: "尚无 Transaction" }),
      ).toBeVisible();
      await page.goForward();
      await expect(unavailable).toBeFocused();
      await expect(page).toHaveURL(detailUrl);
      await expect(
        page.getByRole("button", { name: "Delete transaction", exact: true }),
      ).toHaveCount(0);
    }
    expect(detailReads).toBe(2);
    expect(deletes).toBe(1);
    await expectNoAccessibilityViolations(page, unavailable, testInfo);
    expect(errors.pageErrors).toEqual([]);
    expect(errors.consoleErrors).toEqual(
      scenario.status === 404
        ? [expect.stringMatching(/Failed to load resource:.*404/)]
        : [],
    );
  });
}

test("restores Overview dialog invokers and announces detail deletion on return", async ({
  page,
}, testInfo) => {
  const errors = collectBrowserErrors(page);
  const transaction = financeTransactionPages[0]!.items[0]!;
  let deleted = false;
  let detailReads = 0;
  await page.setViewportSize({ height: 900, width: 1024 });
  await mockOverviewDetails(page);
  await page.route("**/api/finance/ledgers", async (route) => {
    await route.fulfill({ json: financeLedgers });
  });
  await page.route("**/api/finance/ledgers/*/transactions?*", async (route) => {
    await route.fulfill({
      json: { items: deleted ? [] : [transaction], nextCursor: null },
    });
  });
  await page.route(
    "**/api/finance/ledgers/*/overview?month=*",
    async (route) => {
      const month = new URL(route.request().url()).searchParams.get("month")!;
      const total = { amount: deleted ? "0.00" : "8500.00", currency: "CNY" };
      const summary = {
        currency: "CNY",
        expense: { amount: "0.00", currency: "CNY" },
        income: total,
        net: total,
      };
      await route.fulfill({
        json: FinanceOverviewResponse.parse({
          ...financeOverviewForMonth(month),
          days: deleted
            ? []
            : [
                {
                  activityByCurrency: [{ ...summary, transactionCount: 1 }],
                  date: transaction.transactionDate,
                  transactionCount: 1,
                  transactionCountByKind: {
                    balanceAdjustment: 0,
                    expense: 0,
                    income: 1,
                    internalTransfer: 0,
                  },
                },
              ],
          monthSummaryByCurrency: [summary],
        }),
      });
    },
  );
  await page.route(
    "**/api/finance/ledgers/*/accounts/*/balance-adjustment-context**",
    async (route) => {
      await route.fulfill({
        json: BalanceAdjustmentContextResponse.parse({
          account: {
            id: financeAccounts[0]!.id,
            name: financeAccounts[0]!.name,
            status: "active",
          },
          accountNature: "asset",
          derivedComparisonBalance: financeAccounts[0]!.currentBalance,
          transactionDate: new URL(route.request().url()).searchParams.get(
            "transactionDate",
          ),
        }),
      });
    },
  );
  await page.route(
    `**/api/finance/ledgers/*/transactions/${transaction.id}`,
    async (route) => {
      if (route.request().method() === "DELETE") {
        deleted = true;
        await route.fulfill({ status: 204 });
      } else {
        detailReads += 1;
        await route.fulfill({ json: transaction });
      }
    },
  );
  await page.goto(
    `/finance/overview?ledger=${financeLedgers[0]!.id}&month=2026-08&date=2026-08-16`,
  );
  const invoker = page.getByRole("button", {
    name: "其他 Transaction 操作",
    exact: true,
  });
  await expect(invoker).toBeEnabled();
  for (const [kind, dialogName] of [
    ["Internal Transfer", "Record internal transfer"],
    ["Balance Adjustment", "Record balance adjustment"],
  ] as const) {
    await invoker.press("Enter");
    await page.getByRole("menuitem", { name: kind, exact: true }).click();
    const dialog = page.getByRole("dialog", { name: dialogName, exact: true });
    await expect(dialog.getByLabel("Transaction date")).toHaveValue(
      "2026-08-16",
    );
    if (kind === "Internal Transfer")
      await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
    else await dialog.press("Escape");
    await expect(dialog).not.toBeVisible();
    await expect(invoker).toBeFocused();
  }
  await page
    .getByRole("region", { name: "当日明细" })
    .getByRole("button", {
      name: `查看明细：收入，Transaction ID ${transaction.id}`,
      exact: true,
    })
    .click();
  await page
    .getByRole("button", { name: "Delete transaction", exact: true })
    .click();
  const confirmation = page.getByRole("alertdialog", {
    name: "Delete transaction?",
  });
  await confirmation
    .getByRole("button", { name: "Delete transaction", exact: true })
    .click();
  await expect(page).toHaveURL(
    `/finance/overview?ledger=${financeLedgers[0]!.id}&month=2026-08&date=2026-08-16`,
  );
  await expect(
    page.getByRole("status", { name: "Transaction completion" }),
  ).toHaveText("Transaction deleted.");
  const heading = page.getByRole("heading", { name: "Overview", level: 1 });
  await expect(heading).toBeFocused();
  await expect(heading).toHaveAccessibleDescription("Transaction deleted.");
  await expect(page.getByRole("region", { name: "当日明细" })).toContainText(
    "此日期没有 Transaction",
  );
  expect(detailReads).toBe(1);
  await expectNoAccessibilityViolations(page, heading, testInfo);
  expectNoBrowserErrors(errors);
});

test("contains a maximum-length Ledger name across Finance destinations and supported widths", async ({
  page,
}, testInfo) => {
  const errors = collectBrowserErrors(page);
  const ledger = LedgerResponse.parse({
    ...financeLedgers[0]!,
    name: "W".repeat(100),
  });
  await mockOverviewDetails(page);
  await page.route("**/api/finance/ledgers", async (route) => {
    await route.fulfill({ json: [ledger] });
  });
  await page.route(
    "**/api/finance/ledgers/*/overview?month=*",
    async (route) => {
      const month = new URL(route.request().url()).searchParams.get("month")!;
      await route.fulfill({
        json: { ...financeOverviewForMonth(month), ledger },
      });
    },
  );
  await page.setViewportSize({ height: 900, width: 1024 });
  await page.goto(
    `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-16`,
  );
  for (const width of [1024, 1280, 1440]) {
    await page.setViewportSize({ height: 900, width });
    for (const destination of [
      "Overview",
      "Transactions",
      "Accounts",
      "Categories",
    ]) {
      await page
        .getByRole("navigation", { name: "Finance navigation" })
        .getByRole("link", { name: destination, exact: true })
        .click();
      const surface = page.getByRole("region", {
        name: destination,
        exact: true,
      });
      if (destination === "Overview")
        await expect(
          page.getByRole("region", { name: "Account 余额" }),
        ).toBeVisible();
      else if (destination === "Transactions")
        await expect(
          page.getByRole("heading", { name: "尚无 Transaction" }),
        ).toBeVisible();
      else
        await expect(
          surface.getByText(`${destination} in ${ledger.name}`, {
            exact: true,
          }),
        ).toBeVisible();
      expect(
        await page.evaluate<boolean>(
          "document.documentElement.scrollWidth <= document.documentElement.clientWidth",
        ),
      ).toBe(true);
      const invoker = surface.getByRole("button", {
        name: ledger.name,
        exact: true,
      });
      expect(
        await invoker.evaluate((element, viewportWidth) => {
          const bounds = element.getBoundingClientRect();
          return (
            bounds.left >= 0 &&
            bounds.right <= viewportWidth &&
            element.scrollWidth <= element.clientWidth
          );
        }, width),
      ).toBe(true);
      await invoker.click();
      const menu = page.getByRole("menu");
      const ledgerChoice = menu.getByRole("menuitem", {
        name: ledger.name,
        exact: true,
      });
      await expect(ledgerChoice).toBeVisible();
      expect(
        await ledgerChoice.evaluate(
          (element) => element.scrollWidth <= element.clientWidth,
        ),
      ).toBe(true);
      await menu
        .getByRole("menuitem", {
          name: `Rename ${ledger.name} Ledger`,
          exact: true,
        })
        .click();
      const dialog = page.getByRole("dialog", { name: "Rename Ledger" });
      await expect(
        dialog.getByRole("textbox", { name: "Ledger name" }),
      ).toHaveValue(ledger.name);
      expect(
        await dialog.evaluate(
          (element) => element.scrollWidth <= element.clientWidth,
        ),
      ).toBe(true);
      await dialog.getByRole("button", { name: "Cancel" }).click();
      await expect(dialog).not.toBeVisible();
      if (width === 1024)
        await expectNoAccessibilityViolations(page, surface, testInfo);
    }
  }
  expectNoBrowserErrors(errors);
});

test("preserves Calendar focus and Quick Entry draft during an Overview refresh", async ({
  page,
}, testInfo) => {
  const errors = collectBrowserErrors(page);
  await page.setViewportSize({ height: 900, width: 1024 });
  await mockOverviewDetails(page);
  let overviewReads = 0;
  let releaseRefresh!: () => void;
  const refreshGate = new Promise<void>((resolve) => {
    releaseRefresh = resolve;
  });
  await page.route("**/api/finance/ledgers", async (route) => {
    await route.fulfill({ json: financeLedgers });
  });
  await page.route(
    "**/api/finance/ledgers/*/overview?month=*",
    async (route) => {
      overviewReads += 1;
      if (overviewReads > 1) await refreshGate;
      await route.fulfill({ json: financeOverviewForMonth("2026-08") });
    },
  );
  const initialUrl = `/finance/overview?ledger=${financeLedgers[0]!.id}&month=2026-08&date=2026-08-16`;
  await page.goto(initialUrl);
  const overview = page.getByRole("region", { exact: true, name: "Overview" });
  const calendar = overview.getByRole("grid", {
    name: "2026年8月记账日历",
  });
  const amount = overview
    .getByRole("form", { name: "快速记账" })
    .getByRole("textbox", { name: "金额" });
  await amount.fill("99.25");
  const selected = calendar.getByRole("button", {
    name: /2026-08-16.*已选/,
  });
  await selected.focus();
  await selected.press("ArrowRight");
  const nextDay = calendar.getByRole("button", { name: /2026-08-17/ });
  await expect(nextDay).toBeFocused();
  await expect(page).toHaveURL(initialUrl);
  await page.evaluate("window.dispatchEvent(new Event('visibilitychange'))");
  await expect.poll(() => overviewReads).toBe(2);
  await expect(
    overview.getByRole("status", { name: "" }).filter({
      hasText: "正在刷新 Overview",
    }),
  ).toBeVisible();
  await expect(calendar).toBeVisible();
  await expect(nextDay).toBeFocused();
  await expect(amount).toHaveValue("99.25");
  await expect(page).toHaveURL(initialUrl);
  await expectNoAccessibilityViolations(page, overview, testInfo);
  releaseRefresh();
  await expect(overview.getByText("正在刷新 Overview…")).not.toBeVisible();
  await expect(nextDay).toBeFocused();
  await nextDay.press("Enter");
  await expect(page).toHaveURL(/date=2026-08-17$/);
  await page.goBack();
  await expect(page).toHaveURL(initialUrl);
  await page.reload();
  await expect(
    calendar.getByRole("button", { name: /2026-08-16.*已选/ }),
  ).toBeVisible();
  expectNoBrowserErrors(errors);
});

test("renders the frontend 404 page for an unknown route", async ({
  page,
}, testInfo) => {
  const errors = collectBrowserErrors(page);
  const sidebar = page.getByRole("complementary", {
    name: "Core Console 侧边栏",
  });

  await page.goto("/missing-page");

  await expect(page).toHaveURL(/\/missing-page$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "页面不存在" }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "返回 Home" })).toBeVisible();
  await expectNoAccessibilityViolations(page, sidebar, testInfo);
  expectNoBrowserErrors(errors);
});
