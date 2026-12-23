import { expect, test } from "@playwright/test";

import { CategoryResponse } from "../src/api/generated/schemas/index.ts";
import { rejectedNestedProblem } from "../src/test/submission-fixtures.ts";

import {
  collectBrowserErrors,
  expectNoAccessibilityViolations,
  expectNoBrowserErrors,
} from "./support/browser-assertions.ts";
import { mockCurrentUser } from "./support/console-fixtures.ts";
import {
  financeAccounts,
  financeCategories,
  financeCurrencies,
  financeLedgers,
} from "./support/finance-fixtures.ts";

test.beforeEach(async ({ page }) => {
  await mockCurrentUser(page);
});

test("renders accessible responsive Finance Accounts and Categories", async ({
  page,
}, testInfo) => {
  test.setTimeout(90_000);
  const errors = collectBrowserErrors(page);
  await page.setViewportSize({ height: 900, width: 1024 });

  await test.step("Accounts", async () => {
    await page.route("**/api/finance/ledgers", async (route) => {
      await route.fulfill({ json: financeLedgers });
    });
    await page.route("**/api/finance/currencies", async (route) => {
      await route.fulfill({ json: financeCurrencies });
    });
    await page.route("**/api/finance/ledgers/*/accounts", async (route) => {
      await route.fulfill({ json: financeAccounts });
    });
    const accounts = page.getByRole("region", {
      exact: true,
      name: "Accounts",
    });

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
    await page
      .getByRole("menuitem", { name: "Archive Operating cash" })
      .click();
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
  });

  await test.step("Categories", async () => {
    let currentCategories = [...financeCategories];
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
    await archiveDining
      .getByRole("button", { name: "Archive Category" })
      .click();
    await expect(archiveDining).not.toBeVisible();
    await expectVisibleSuccess("Dining archived.");
    await expect(diningActions).toBeFocused();

    await diningActions.click();
    await page.getByRole("menuitem", { name: "Unarchive Dining" }).click();
    await expectVisibleSuccess("Dining unarchived.");
    await expect(diningActions).toBeFocused();
  });

  expectNoBrowserErrors(errors);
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
