/// <reference lib="dom" />
import { AxeBuilder } from "@axe-core/playwright";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";

import {
  adjustmentTestContext,
  adjustmentTestResource,
} from "../src/test/adjustment-submission-fixtures.ts";
import { submissionTestUser } from "../src/test/submission-fixtures.ts";
import {
  transactionTestAccounts as accounts,
  transactionTestCategories as categories,
  transactionTestDate as date,
  transactionTestLedger as ledger,
  transactionTestResource,
} from "../src/test/transaction-submission-fixtures.ts";
import { barrier, stored } from "./support/submission-journal.ts";

async function installApi(
  context: BrowserContext,
  page: Page,
  editKind:
    "income" | "expense" | "internalTransfer" | "balanceAdjustment" = "expense",
) {
  const editResource =
    editKind === "balanceAdjustment"
      ? adjustmentTestResource
      : transactionTestResource(editKind);
  const requests: string[] = [];
  const pageErrors: string[] = [];
  const consoleErrors: string[] = [];
  const failures: string[] = [];
  const failed = new Set<string>();
  let hold: ReturnType<typeof barrier> | undefined;
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  await context.route("**/api/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    requests.push(`${request.method()} ${url.pathname}${url.search}`);
    const dependency = url.pathname.split("/").at(-1)!;
    if (failed.has(dependency)) {
      failures.push(url.pathname);
      return route.fulfill({
        status: 503,
        json: { detail: "private database address" },
      });
    }
    if (hold && ["currencies", "accounts", "categories"].includes(dependency))
      await hold.promise;
    if (url.pathname === "/api/me")
      return route.fulfill({ json: submissionTestUser });
    if (url.pathname === "/api/finance/ledgers")
      return route.fulfill({ json: [ledger] });
    if (dependency === "currencies")
      return route.fulfill({
        json: [
          { code: "USD", minorUnit: 2 },
          { code: "JPY", minorUnit: 0 },
        ],
      });
    if (dependency === "accounts") return route.fulfill({ json: accounts });
    if (dependency === "categories") return route.fulfill({ json: categories });
    if (dependency === "balance-adjustment-context")
      return route.fulfill({
        json: {
          ...adjustmentTestContext,
          transactionDate: url.searchParams.get("transactionDate"),
        },
      });
    if (dependency === "transactions") {
      if (request.method() === "POST")
        return route.fulfill({ status: 201, json: {} });
      return route.fulfill({
        json: url.searchParams.has("cursor")
          ? {
              items: [
                {
                  ...transactionTestResource("income"),
                  id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaab",
                },
              ],
              nextCursor: null,
            }
          : {
              items: [transactionTestResource("expense")],
              nextCursor: "retained.cursor",
            },
      });
    }
    if (url.pathname.includes("/submissions/"))
      return route.fulfill({
        json: {
          state: "unfinished",
          submissionId: dependency,
          commandVersion: "1",
          operation: "createFinanceTransaction",
          targetLedgerId: ledger.id,
          admittedAt: "2026-10-05T00:00:00Z",
        },
      });
    if (url.pathname.endsWith(`/transactions/${editResource.id}`))
      return route.fulfill({ json: editResource });
    throw new Error(
      `Unexpected API request: ${request.method()} ${url.pathname}`,
    );
  });
  return {
    requests,
    failed,
    hold() {
      hold = barrier();
    },
    release() {
      hold?.release();
      hold = undefined;
    },
    assertErrors() {
      expect(pageErrors).toEqual([]);
      expect(consoleErrors).toEqual(
        failures.map(() =>
          expect.stringMatching(/^Failed to load resource:.*503/),
        ),
      );
    },
  };
}

const editCopy = (kind: string) =>
  kind === "balanceAdjustment"
    ? {
        dialogName: "Edit Balance Adjustment",
        amountLabel: "Target balance",
        noteLabel: "Note",
        saveLabel: "Save adjustment",
      }
    : {
        dialogName:
          kind === "income"
            ? "编辑收入"
            : kind === "expense"
              ? "编辑支出"
              : "编辑 Internal Transfer",
        amountLabel: "金额",
        noteLabel: "备注",
        saveLabel: "保存更改",
      };
const createCopy = (kind: string) =>
  kind === "Expense"
    ? {
        menuName: "支出",
        dialogName: "记录支出",
        amountLabel: "金额",
        dateLabel: "Transaction 日期",
        noteLabel: "备注",
        submitLabel: "记录支出",
      }
    : kind === "Income"
      ? {
          menuName: "收入",
          dialogName: "记录收入",
          amountLabel: "金额",
          dateLabel: "Transaction 日期",
          noteLabel: "备注",
          submitLabel: "记录收入",
        }
      : kind === "Internal Transfer"
        ? {
            menuName: "Internal Transfer",
            dialogName: "Record internal transfer",
            amountLabel: "Amount",
            dateLabel: "Transaction date",
            noteLabel: "Note",
            submitLabel: "Record transfer",
          }
        : {
            menuName: "Balance Adjustment",
            dialogName: "Record balance adjustment",
            amountLabel: "Target balance",
            dateLabel: "Transaction date",
            noteLabel: "Note",
            submitLabel: "Record adjustment",
          };

for (const [kind, dependency, label] of [
  ["income", "categories", "Category"],
  ["expense", "currencies", "币种"],
  ["internalTransfer", "accounts", "Account"],
  ["balanceAdjustment", "currencies", "币种"],
  ["balanceAdjustment", "accounts", "Account"],
] as const) {
  test(`${kind} edit: recovers only failed ${dependency} and preserves the draft`, async ({
    page,
    context,
  }) => {
    const api = await installApi(context, page, kind);
    await page.goto(
      `/finance/transactions/${transactionTestResource("expense").id}?ledger=${ledger.id}`,
    );
    await page
      .getByRole("button", {
        name: new RegExp(
          `^编辑：${
            kind === "income"
              ? "收入"
              : kind === "expense"
                ? "支出"
                : kind === "internalTransfer"
                  ? "Internal Transfer"
                  : "Balance Adjustment"
          }`,
        ),
      })
      .click();
    const copy = editCopy(kind);
    const dialog = page.getByRole("dialog", { name: copy.dialogName });
    const amount = dialog.getByLabel(copy.amountLabel, { exact: true });
    await amount.fill("42.25");
    await dialog
      .getByLabel(copy.noteLabel, { exact: true })
      .fill("Keep edited draft");
    api.failed.add(dependency);
    await page.evaluate(() =>
      window.dispatchEvent(new Event("visibilitychange")),
    );
    const retry = dialog.getByRole("button", {
      name: new RegExp(`重试加载\\s*${label}`),
    });
    await expect(retry).toBeEnabled({ timeout: 15_000 });
    const save = dialog.getByRole("button", {
      name: copy.saveLabel,
      exact: true,
    });
    await expect(save).toBeDisabled();
    await expect(
      dialog.getByLabel(copy.noteLabel, { exact: true }),
    ).toBeFocused();
    await accessible(page);
    const before = [...api.requests];
    api.failed.clear();
    api.hold();
    await retry.focus();
    await page.keyboard.press("Enter");
    await expect(dialog.getByText(`正在重试加载${label}…`)).toBeVisible();
    await page.keyboard.press("Enter");
    api.release();
    await expect(dialog.getByText(`${label}数据已恢复。`)).toBeVisible();
    await expect(retry).toBeFocused();
    await expect(amount).toHaveValue("42.25");
    await expect(
      dialog.getByLabel(copy.noteLabel, { exact: true }),
    ).toHaveValue("Keep edited draft");
    await expect(save).toBeEnabled();
    expect(api.requests.slice(before.length)).toEqual([
      expect.stringMatching(new RegExp(`^GET .*/${dependency}$`)),
    ]);
    expect(
      api.requests.filter((request) => /^(POST|PUT|DELETE) /.test(request)),
    ).toEqual([]);
    await accessible(page);
    api.assertErrors();
  });
}

async function accessible(page: Page) {
  await page.locator("body").evaluate(async (element) => {
    await Promise.all(
      element
        .getAnimations({ subtree: true })
        .map((animation) => animation.finished.catch(() => undefined)),
    );
  });
  expect(
    (
      await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
        .analyze()
    ).violations,
  ).toEqual([]);
}

for (const [dependency, label] of [
  ["currencies", "币种"],
  ["accounts", "Account"],
  ["categories", "Category"],
] as const) {
  test(`${dependency}: keyboard retry preserves work and distinguishes later background loading`, async ({
    page,
    context,
  }) => {
    const api = await installApi(context, page);
    api.failed.add(dependency);
    const entry = `/finance/transactions?ledger=${ledger.id}&from=2026-10-01&to=2026-10-31&account_id=${accounts[0].id}&category_id=${categories[0].id}`;
    await page.goto(entry);
    await expect(page.getByText(`正在加载${label}…`)).toBeVisible();
    const retry = page.getByRole("button", {
      name: new RegExp(`重试加载\\s*${label}`),
    });
    await expect(retry).toBeEnabled({ timeout: 15_000 });
    await expect(page.getByRole("alert")).not.toContainText(
      "private database address",
    );
    await page.getByRole("button", { name: "加载更多" }).click();
    await expect(page.getByRole("row", { name: /Transaction ID/ })).toHaveCount(
      2,
    );
    await page.getByLabel("起始日期").fill("2026-10-03");
    await accessible(page);
    const before = [...api.requests];
    api.failed.clear();
    api.hold();
    await retry.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByText(`正在重试加载${label}…`)).toBeVisible();
    await expect(retry).toBeDisabled();
    await expect(retry).toBeFocused();
    await page.keyboard.press("Enter");
    await accessible(page);
    api.release();
    await expect(page.getByText(`${label}数据已恢复。`)).toBeVisible();
    await expect(retry).toBeFocused();
    await expect(page.getByLabel("起始日期")).toHaveValue("2026-10-03");
    await expect(
      page
        .getByRole("form", { name: "筛选 Transaction" })
        .getByLabel("Account", { exact: true }),
    ).toHaveValue(accounts[0].id);
    await expect(
      page
        .getByRole("form", { name: "筛选 Transaction" })
        .getByLabel("Category", { exact: true }),
    ).toHaveValue(`category:${categories[0].id}`);
    await expect(page.getByRole("row", { name: /Transaction ID/ })).toHaveCount(
      2,
    );
    await expect(page).toHaveURL(entry);
    await expect(
      page.getByRole("button", { name: "Personal", exact: true }),
    ).toBeVisible();
    expect(api.requests.slice(before.length)).toEqual([
      expect.stringMatching(new RegExp(`^GET .*/${dependency}$`)),
    ]);
    await accessible(page);
    if (dependency === "accounts")
      await page.screenshot({
        path: "test-results/transactions-dependency-recovered.png",
        fullPage: true,
      });
    api.hold();
    await page.evaluate(() =>
      window.dispatchEvent(new Event("visibilitychange")),
    );
    await expect(
      page.getByRole("status").filter({ hasText: `正在加载${label}…` }),
    ).toBeVisible();
    await expect(page.getByText(`正在重试加载${label}…`)).toHaveCount(0);
    await expect(retry).toBeFocused();
    await expect(retry).toBeDisabled();
    await accessible(page);
    api.release();
    await expect(page.getByText(`${label}数据已恢复。`)).toBeVisible();
    await expect(retry).toBeFocused();
    await expect(page.getByLabel("起始日期")).toHaveValue("2026-10-03");
    await expect(page.getByRole("row", { name: /Transaction ID/ })).toHaveCount(
      2,
    );
    await expect(page).toHaveURL(entry);
    expect(
      api.requests.filter((request) => /^(POST|PUT|DELETE) /.test(request)),
    ).toEqual([]);
    await accessible(page);
    api.assertErrors();
  });
}

for (const kind of [
  "Expense",
  "Income",
  "Internal Transfer",
  "Balance Adjustment",
] as const) {
  test(`${kind}: dependency recovery retains the open form and its work`, async ({
    page,
    context,
  }) => {
    const api = await installApi(context, page);
    const copy = createCopy(kind);
    await page.goto(`/finance/transactions?ledger=${ledger.id}`);
    await page.getByRole("button", { name: "记录 Transaction" }).click();
    await page
      .getByRole("menuitem", { name: copy.menuName, exact: true })
      .click();
    const dialog = page.getByRole("dialog", { name: copy.dialogName });
    await dialog.getByLabel(copy.amountLabel, { exact: true }).fill("42.25");
    await dialog.getByLabel(copy.dateLabel).fill(date);
    await dialog
      .getByLabel(copy.noteLabel, { exact: true })
      .fill("Keep this draft");
    if (kind === "Expense") {
      await dialog
        .getByRole("button", { name: copy.submitLabel, exact: true })
        .click();
      await expect(dialog.getByRole("alert")).toContainText("结果未知");
    }
    const retained = await stored(page);
    await dialog
      .getByLabel(copy.noteLabel, { exact: true })
      .fill("Keep edited draft");
    api.failed.add("accounts");
    await page.evaluate(() =>
      window.dispatchEvent(new Event("visibilitychange")),
    );
    const retry = dialog.getByRole("button", {
      name: /重试加载\s*Account/,
    });
    await expect(retry).toBeEnabled({ timeout: 15_000 });
    await expect(
      dialog.getByLabel(copy.noteLabel, { exact: true }),
    ).toBeFocused();
    await accessible(page);
    const before = [...api.requests];
    api.failed.clear();
    api.hold();
    await retry.focus();
    await page.keyboard.press("Enter");
    await expect(dialog.getByText("正在重试加载Account…")).toBeVisible();
    await dialog.getByLabel(copy.noteLabel, { exact: true }).focus();
    api.release();
    await expect(dialog.getByText("Account数据已恢复。")).toBeVisible();
    await expect(
      dialog.getByLabel(copy.noteLabel, { exact: true }),
    ).toBeFocused();
    await expect(
      dialog.getByLabel(copy.noteLabel, { exact: true }),
    ).toHaveValue("Keep edited draft");
    await expect(
      dialog.getByLabel(copy.amountLabel, { exact: true }),
    ).toHaveValue("42.25");
    await expect(dialog.getByLabel(copy.dateLabel)).toHaveValue(date);
    expect(api.requests.slice(before.length)).toEqual([
      `GET /api/finance/ledgers/${ledger.id}/accounts`,
    ]);
    expect(await stored(page)).toEqual(retained);
    if (kind === "Expense") {
      expect(retained).toHaveLength(1);
      await dialog.getByRole("button", { name: "取消", exact: true }).click();
      await expect(
        page.getByRole("button", { name: "重试原始提交" }),
      ).toBeEnabled();
      expect(
        api.requests.filter((request) => request.startsWith("POST ")),
      ).toHaveLength(1);
    } else
      expect(
        api.requests.filter((request) => request.startsWith("POST ")),
      ).toEqual([]);
    await accessible(page);
    api.assertErrors();
  });
}
