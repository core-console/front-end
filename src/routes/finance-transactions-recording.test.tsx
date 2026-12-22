import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw/http";
import { beforeEach, describe, expect, it } from "vitest";

import {
  getListFinanceAccountsQueryKey,
  getListFinanceCategoriesQueryKey,
  getListFinanceCurrenciesQueryKey,
} from "@/api/generated/core-console";
import {
  getGetCurrentUserMockHandler,
  getListFinanceAccountsMockHandler,
  getListFinanceCategoriesMockHandler,
  getListFinanceCurrenciesMockHandler,
  getListFinanceLedgersMockHandler,
  getListFinanceTransactionsMockHandler,
} from "@/api/generated/core-console.msw";
import { TransactionHistoryPageResponse } from "@/api/generated/schemas";
import { server } from "@/mocks/server";
import { renderRoute } from "@/test/render";
import {
  rejectedTransactionReceipt,
  submissionTestUser,
} from "@/test/submission-fixtures";
import { transactionCreateHandler } from "@/test/transaction-handlers";
import { findHistoryRow, historyRows } from "@/test/transaction-history";
import {
  ledger,
  accountId,
  duplicateAccountId,
  categoryId,
  activeCategoryId,
  duplicateCategoryId,
  accounts,
  categories,
  currencies,
  history,
} from "@/test/transactions";

beforeEach(() => server.use(getGetCurrentUserMockHandler(submissionTestUser)));

describe("Finance Transactions destination", () => {
  it("keeps other failed dependencies untouched when a manual retry fails again", async () => {
    const user = userEvent.setup();
    const requests: string[] = [];
    let accountAvailable = false;
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
      http.get("*/api/finance/ledgers/:ledgerId/accounts", () => {
        requests.push("accounts");
        return accountAvailable
          ? HttpResponse.json(accounts)
          : HttpResponse.json(
              { detail: "private database address" },
              { status: 503 },
            );
      }),
      http.get("*/api/finance/ledgers/:ledgerId/categories", () => {
        requests.push("categories");
        return HttpResponse.json({}, { status: 503 });
      }),
    );
    renderRoute(`/finance/transactions?ledger=${ledger.id}`);
    const retry = await screen.findByRole(
      "button",
      { name: "重试加载Account" },
      { timeout: 5_000 },
    );
    await screen.findByRole("button", { name: "重试加载Category" });
    expect(
      screen
        .getAllByRole("alert")
        .map((alert) => alert.textContent)
        .join(),
    ).not.toContain("private database address");
    const before = [...requests];
    await user.click(retry);
    await waitFor(() =>
      expect(retry).not.toHaveAttribute("aria-disabled", "true"),
    );
    expect(screen.getAllByRole("alert")).toHaveLength(2);
    expect(requests).toEqual([...before, "accounts"]);
    accountAvailable = true;
    await user.click(retry);
    await screen.findByText(
      (_, element) => element?.textContent === "Account数据已恢复。",
    );
    expect(screen.getByRole("alert")).toHaveTextContent("无法加载Category");
    expect(requests).toEqual([...before, "accounts", "accounts"]);
  });

  it("recovers a failed Category refresh inside an open form without losing its draft or focus", async () => {
    const user = userEvent.setup();
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([...accounts]),
      getListFinanceCategoriesMockHandler([...categories]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
    );
    const { queryClient } = renderRoute(
      `/finance/transactions?ledger=${ledger.id}`,
    );
    const trigger = await screen.findByRole(
      "button",
      { name: "记录 Transaction" },
      { timeout: 5_000 },
    );
    await waitFor(() => expect(trigger).toBeEnabled());
    await user.click(trigger);
    await user.click(await screen.findByRole("menuitem", { name: "支出" }));
    const dialog = screen.getByRole("dialog", { name: "记录支出" });
    const amount = within(dialog).getByLabelText("金额");
    const note = within(dialog).getByLabelText("备注");
    await user.type(amount, "42.25");
    await user.selectOptions(
      within(dialog).getByLabelText("Category"),
      activeCategoryId,
    );
    await user.type(note, "Keep this draft");
    server.use(
      http.get("*/api/finance/ledgers/:ledgerId/categories", () =>
        HttpResponse.json({}, { status: 503 }),
      ),
    );
    await act(async () => {
      await queryClient.refetchQueries({
        queryKey: getListFinanceCategoriesQueryKey(ledger.id),
        exact: true,
      });
    });
    expect(note).toHaveFocus();
    const retry = await within(dialog).findByRole("button", {
      name: "重试加载Category",
    });
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.use(
      getListFinanceCategoriesMockHandler(async () => {
        await gate;
        return [...categories];
      }),
    );
    await user.click(retry);
    await within(dialog).findByText(
      (_, element) => element?.textContent === "正在重试加载Category…",
    );
    await user.click(note);
    release();
    await within(dialog).findByText(
      (_, element) => element?.textContent === "Category数据已恢复。",
    );
    expect(note).toHaveFocus();
    expect(note).toHaveValue("Keep this draft");
    expect(amount).toHaveValue("42.25");
    expect(within(dialog).getByLabelText("Category")).toHaveValue(
      activeCategoryId,
    );
    expect(screen.getByRole("dialog")).toBe(dialog);
  });

  it.each([
    ["currencies", "币种"],
    ["accounts", "Account"],
    ["categories", "Category"],
  ])(
    "recovers only failed %s and distinguishes later background loading without resetting work",
    async (path, label) => {
      const user = userEvent.setup();
      const requests: string[] = [];
      let fail = true;
      let release!: () => void;
      let gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      server.use(
        getListFinanceLedgersMockHandler([ledger]),
        http.get("*/api/finance/currencies", async () =>
          dependency("currencies", currencies),
        ),
        http.get("*/api/finance/ledgers/:ledgerId/accounts", async () =>
          dependency("accounts", accounts),
        ),
        http.get("*/api/finance/ledgers/:ledgerId/categories", async () =>
          dependency("categories", categories),
        ),
        getListFinanceTransactionsMockHandler(({ request }) => {
          requests.push("history");
          return new URL(request.url).searchParams.has("cursor")
            ? { items: [history.items[3]!], nextCursor: null }
            : { items: [history.items[0]!], nextCursor: "preserved.cursor" };
        }),
      );
      async function dependency(
        name: string,
        data: typeof currencies | typeof accounts | typeof categories,
      ) {
        requests.push(name);
        if (name === path) {
          if (fail) return HttpResponse.json({}, { status: 503 });
          await gate;
        }
        return HttpResponse.json(data);
      }
      const entry = `/finance/transactions?ledger=${ledger.id}&from=2026-08-01&to=2026-08-31`;
      const { router, queryClient } = renderRoute(entry);
      const retry = await screen.findByRole(
        "button",
        { name: `重试加载${label}` },
        { timeout: 5_000 },
      );
      expect(screen.getByRole("alert")).toHaveTextContent(`无法加载${label}`);
      await user.click(screen.getByRole("button", { name: "加载更多" }));
      await findHistoryRow("balanceAdjustment", "2026-08-14");
      await user.clear(screen.getByLabelText("起始日期"));
      await user.type(screen.getByLabelText("起始日期"), "2026-08-03");
      const before = [...requests];
      fail = false;
      await user.click(retry);
      expect(
        await screen.findByText(
          (_, element) => element?.textContent === `正在重试加载${label}…`,
        ),
      ).toBeVisible();
      expect(retry).toHaveAttribute("aria-disabled", "true");
      expect(retry).toHaveFocus();
      await user.keyboard("{Enter}");
      expect(requests).toEqual([...before, path]);
      release();
      expect(
        await screen.findByText(
          (_, element) => element?.textContent === `${label}数据已恢复。`,
        ),
      ).toBeVisible();
      expect(retry).toHaveFocus();
      expect(screen.getByLabelText("起始日期")).toHaveValue("2026-08-03");
      expect(historyRows()).toHaveLength(2);
      expect(
        router.state.location.pathname + router.state.location.search,
      ).toBe(entry);
      expect(requests).toEqual([...before, path]);
      gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      const queryKey =
        path === "currencies"
          ? getListFinanceCurrenciesQueryKey()
          : path === "accounts"
            ? getListFinanceAccountsQueryKey(ledger.id)
            : getListFinanceCategoriesQueryKey(ledger.id);
      let background!: Promise<void>;
      act(() => {
        background = queryClient.refetchQueries({ queryKey, exact: true });
      });
      expect(
        await screen.findByText(
          (_, element) => element?.textContent === `正在加载${label}…`,
        ),
      ).toBeVisible();
      expect(
        screen.queryByText(
          (_, element) => element?.textContent === `正在重试加载${label}…`,
        ),
      ).not.toBeInTheDocument();
      expect(retry).toHaveFocus();
      expect(retry).toHaveAttribute("aria-disabled", "true");
      release();
      await act(async () => background);
      expect(
        await screen.findByText(
          (_, element) => element?.textContent === `${label}数据已恢复。`,
        ),
      ).toBeVisible();
      expect(retry).toHaveFocus();
      expect(screen.getByLabelText("起始日期")).toHaveValue("2026-08-03");
      expect(historyRows()).toHaveLength(2);
      expect(
        router.state.location.pathname + router.state.location.search,
      ).toBe(entry);
      expect(requests).toEqual([...before, path, path]);
    },
  );

  it("distinguishes duplicate references and associates each picker description", async () => {
    const user = userEvent.setup();
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([
        accounts[0],
        {
          ...accounts[0],
          id: duplicateAccountId,
        },
      ]),
      getListFinanceCategoriesMockHandler([
        categories[0],
        {
          ...categories[0],
          id: duplicateCategoryId,
        },
      ]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
    );
    renderRoute(`/finance/transactions?ledger=${ledger.id}`);

    const trigger = await screen.findByRole(
      "button",
      { name: "记录 Transaction" },
      { timeout: 5_000 },
    );
    await waitFor(() => expect(trigger).toBeEnabled());
    await user.click(trigger);
    await user.click(await screen.findByRole("menuitem", { name: "支出" }));

    const dialog = screen.getByRole("dialog", { name: "记录支出" });
    const account = within(dialog).getByRole("combobox", { name: "Account" });
    const category = within(dialog).getByRole("combobox", {
      name: "Category",
    });
    expect(
      within(account).getByRole("option", {
        name: `Cash（Account ID ${accountId}） · USD`,
      }),
    ).toBeInTheDocument();
    expect(
      within(account).getByRole("option", {
        name: `Cash（Account ID ${duplicateAccountId}） · USD`,
      }),
    ).toBeInTheDocument();
    expect(
      within(category).getByRole("option", {
        name: `Groceries（Category ID ${activeCategoryId}）`,
      }),
    ).toBeInTheDocument();
    expect(
      within(category).getByRole("option", {
        name: `Groceries（Category ID ${duplicateCategoryId}）`,
      }),
    ).toBeInTheDocument();
    expect(account).toHaveAccessibleDescription(
      "仅可选择启用的 Account。所选 Account 决定金额币种。",
    );
    expect(category).toHaveAccessibleDescription(
      "Category 可选；未分类即可完成分配。",
    );
  });

  it("records a fixed Expense with exact Account currency and complete Category allocation", async () => {
    const user = userEvent.setup();
    let created = false;
    let submittedBody: unknown;
    const createdExpense = {
      account: {
        id: accountId,
        name: "Cash",
        status: "active",
      },
      categoryAllocations: [
        {
          amount: { amount: "9007199254740993.25", currency: "USD" },
          category: {
            id: activeCategoryId,
            name: "Groceries",
            status: "active",
          },
        },
      ],
      economicAmount: {
        amount: "9007199254740993.25",
        currency: "USD",
      },
      id: "99999999-9999-4999-8999-999999999999",
      kind: "expense",
      ledgerId: ledger.id,
      note: "Large exact purchase",
      transactionDate: "2027-01-02",
    } satisfies TransactionHistoryPageResponse["items"][number];
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([...accounts]),
      getListFinanceCategoriesMockHandler([...categories]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(() => ({
        items: created ? [createdExpense, ...history.items] : history.items,
        nextCursor: null,
      })),
      transactionCreateHandler(async ({ request }) => {
        submittedBody = await request.json();
        created = true;
        return HttpResponse.json(createdExpense, { status: 201 });
      }),
    );
    renderRoute(`/finance/transactions?ledger=${ledger.id}`);

    await findHistoryRow("income", "2026-08-16");
    const recordTransaction = screen.getByRole("button", {
      name: "记录 Transaction",
    });
    await waitFor(() => expect(recordTransaction).toBeEnabled());
    await user.click(recordTransaction);
    await user.click(await screen.findByRole("menuitem", { name: "支出" }));

    const dialog = screen.getByRole("dialog", { name: "记录支出" });
    expect(
      within(dialog).queryByRole("combobox", { name: /kind/i }),
    ).not.toBeInTheDocument();
    expect(
      within(dialog).queryByRole("option", { name: /Old wallet/ }),
    ).not.toBeInTheDocument();
    expect(
      within(dialog).queryByRole("option", { name: /Salary/ }),
    ).not.toBeInTheDocument();

    await user.type(
      within(dialog).getByRole("textbox", { name: "金额" }),
      "9007199254740993.25",
    );
    await user.selectOptions(
      within(dialog).getByRole("combobox", { name: "Account" }),
      accountId,
    );
    expect(
      within(dialog).getByRole("textbox", { name: "金额" }),
    ).toHaveAccessibleDescription("金额币种：USD，由所选 Account 决定。");
    await user.selectOptions(
      within(dialog).getByRole("combobox", { name: "Category" }),
      activeCategoryId,
    );
    await user.clear(within(dialog).getByLabelText("Transaction 日期"));
    await user.type(
      within(dialog).getByLabelText("Transaction 日期"),
      "2027-01-02",
    );
    await user.type(
      within(dialog).getByRole("textbox", { name: "备注" }),
      "  Large exact purchase  ",
    );
    await user.click(within(dialog).getByRole("button", { name: "记录支出" }));

    await waitFor(() =>
      expect(submittedBody).toEqual({
        accountId,
        categoryAllocations: [
          {
            amount: { amount: "9007199254740993.25", currency: "USD" },
            categoryId: activeCategoryId,
          },
        ],
        economicAmount: {
          amount: "9007199254740993.25",
          currency: "USD",
        },
        kind: "expense",
        note: "Large exact purchase",
        transactionDate: "2027-01-02",
      }),
    );
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "记录支出" }),
      ).not.toBeInTheDocument(),
    );
    expect(screen.getByRole("status", { name: "" })).toHaveTextContent(
      "已记录支出。",
    );
    expect(await findHistoryRow("expense", "2027-01-02")).toHaveTextContent(
      "9,007,199,254,740,993.25 USD",
    );
  });

  it("records Income as explicit Uncategorized and focuses the first invalid field", async () => {
    const user = userEvent.setup();
    let submittedBody: unknown;
    const today = new Date();
    const localToday = [
      today.getFullYear(),
      String(today.getMonth() + 1).padStart(2, "0"),
      String(today.getDate()).padStart(2, "0"),
    ].join("-");
    const createdIncome = {
      account: { id: accountId, name: "Cash", status: "active" },
      categoryAllocations: [
        {
          amount: { amount: "12.5", currency: "USD" },
          category: null,
        },
      ],
      economicAmount: { amount: "12.5", currency: "USD" },
      id: "99999999-9999-4999-8999-999999999998",
      kind: "income",
      ledgerId: ledger.id,
      note: null,
      transactionDate: localToday,
    } satisfies TransactionHistoryPageResponse["items"][number];
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([...accounts]),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
      transactionCreateHandler(async ({ request }) => {
        submittedBody = await request.json();
        return HttpResponse.json(createdIncome, { status: 201 });
      }),
    );
    renderRoute(`/finance/transactions?ledger=${ledger.id}`);

    const trigger = await screen.findByRole("button", {
      name: "记录 Transaction",
    });
    await waitFor(() => expect(trigger).toBeEnabled());
    await user.click(trigger);
    await user.click(await screen.findByRole("menuitem", { name: "收入" }));

    const dialog = screen.getByRole("dialog", { name: "记录收入" });
    const amount = within(dialog).getByRole("textbox", { name: "金额" });
    expect(within(dialog).getByLabelText("Transaction 日期")).toHaveValue(
      localToday,
    );
    expect(
      within(dialog).getByRole("combobox", { name: "Category" }),
    ).toHaveValue("");
    await user.type(amount, "1.234");
    await user.click(within(dialog).getByRole("button", { name: "记录收入" }));
    expect(
      within(dialog).getByText("USD 金额最多支持 2 位小数。"),
    ).toBeVisible();
    expect(amount).toHaveFocus();
    expect(submittedBody).toBeUndefined();

    await user.clear(amount);
    await user.type(amount, "12.5");
    await user.type(
      within(dialog).getByRole("textbox", { name: "备注" }),
      "   ",
    );
    await user.click(within(dialog).getByRole("button", { name: "记录收入" }));

    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "记录收入" }),
      ).not.toBeInTheDocument(),
    );
    await waitFor(() =>
      expect(submittedBody).toEqual({
        accountId,
        categoryAllocations: [
          {
            amount: { amount: "12.5", currency: "USD" },
            categoryId: null,
          },
        ],
        economicAmount: { amount: "12.5", currency: "USD" },
        kind: "income",
        note: null,
        transactionDate: localToday,
      }),
    );
    expect(screen.getByRole("status", { name: "" })).toHaveTextContent(
      "已记录收入。",
    );
  });

  it("offers four localized workflows with unambiguous choices and local date defaults", async () => {
    const user = userEvent.setup();
    const today = new Date();
    const localToday = [
      today.getFullYear(),
      String(today.getMonth() + 1).padStart(2, "0"),
      String(today.getDate()).padStart(2, "0"),
    ].join("-");
    const collidingAccounts = [
      { ...accounts[0], name: "Cash（已归档）" },
      {
        ...accounts[0],
        id: duplicateAccountId,
        name: "Cash（已归档）",
      },
    ];
    const namedUncategorized = {
      id: categoryId,
      name: "未分类",
      status: "active" as const,
    };
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler(collidingAccounts),
      getListFinanceCategoriesMockHandler([namedUncategorized]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
    );
    renderRoute(`/finance/transactions?ledger=${ledger.id}`);

    const trigger = await screen.findByRole(
      "button",
      { name: "记录 Transaction" },
      { timeout: 5_000 },
    );
    await waitFor(() => expect(trigger).toBeEnabled());
    expect(trigger).toHaveAttribute("lang", "zh-CN");
    expect(within(trigger).getByText("Transaction")).toHaveAttribute(
      "lang",
      "en",
    );
    await user.click(trigger);
    const menu = await screen.findByRole("menu");
    expect(menu).toHaveAttribute("lang", "zh-CN");
    expect(
      within(menu)
        .getAllByRole("menuitem")
        .map((item) => item.textContent),
    ).toEqual(["支出", "收入", "Internal Transfer", "Balance Adjustment"]);
    await user.click(within(menu).getByRole("menuitem", { name: "支出" }));

    const dialog = await screen.findByRole("dialog", { name: "记录支出" });
    expect(dialog).toHaveAttribute("lang", "zh-CN");
    expect(dialog).toHaveTextContent(
      "在此 Ledger 中记录一笔完整的支出。所选 Account 决定币种，Transaction 日期可以晚于今天。",
    );
    expect(
      within(dialog).getByRole("textbox", { name: "金额" }),
    ).toHaveAccessibleDescription("金额币种：USD，由所选 Account 决定。");
    expect(within(dialog).getByLabelText("Transaction 日期")).toHaveValue(
      localToday,
    );
    expect(
      within(dialog).queryByRole("combobox", { name: /kind|类型/i }),
    ).not.toBeInTheDocument();
    const account = within(dialog).getByRole("combobox", { name: "Account" });
    expect(
      within(account).getByRole("option", {
        name: `Cash（已归档）（启用）（Account ID ${accountId}） · USD`,
      }),
    ).toBeInTheDocument();
    expect(
      within(account).getByRole("option", {
        name: `Cash（已归档）（启用）（Account ID ${duplicateAccountId}） · USD`,
      }),
    ).toBeInTheDocument();
    expect(
      within(account).queryByRole("option", { name: /Old wallet/ }),
    ).not.toBeInTheDocument();
    const category = within(dialog).getByRole("combobox", {
      name: "Category",
    });
    expect(
      within(category).getByRole("option", { name: "未分类" }),
    ).toHaveValue("");
    expect(
      within(category).getByRole("option", {
        name: `未分类（Category ID ${categoryId}）`,
      }),
    ).toHaveValue(categoryId);
  });

  it("distinguishes archived-only and no-account guidance while recording stays unavailable", async () => {
    let accountMode: "archived-only" | "none" = "archived-only";
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      http.get("*/api/finance/ledgers/:ledgerId/accounts", () =>
        HttpResponse.json(accountMode === "archived-only" ? [accounts[1]] : []),
      ),
      getListFinanceCategoriesMockHandler([...categories]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler({ items: [], nextCursor: null }),
    );
    const { unmount } = renderRoute(
      `/finance/transactions?ledger=${ledger.id}`,
    );
    expect(
      await screen.findByText(
        (_, element) =>
          element?.textContent ===
          "此 Ledger 只有已归档的 Account。请取消归档或新建 Account，再记录 Transaction。",
      ),
    ).toBeVisible();
    expect(
      screen.getAllByRole("button", { name: "记录 Transaction" }),
    ).toSatisfy((buttons: HTMLElement[]) =>
      buttons.every((button) => button.hasAttribute("disabled")),
    );
    expect(
      screen.getByRole("button", { name: "管理 Accounts" }),
    ).toHaveAttribute("href", `/finance/accounts?ledger=${ledger.id}`);
    unmount();

    accountMode = "none";
    renderRoute(`/finance/transactions?ledger=${ledger.id}`);
    expect(
      await screen.findByText(
        (_, element) =>
          element?.textContent ===
          "此 Ledger 尚无 Account。请先新建 Account，再记录 Transaction。",
      ),
    ).toBeVisible();
    expect(screen.queryByText(/只有已归档的 Account/)).not.toBeInTheDocument();
  });

  it("keeps protected Account rejection distinct and preserves the ordinary draft", async () => {
    const user = userEvent.setup();
    let posts = 0;
    const problem = {
      type: "about:blank",
      title: "Conflict",
      status: 409,
      code: "finance_linked_record_protected",
      detail: "Account is linked to a confirmed Advance.",
    };
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([...accounts]),
      getListFinanceCategoriesMockHandler([...categories]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
      http.post(
        "*/api/finance/ledgers/:ledgerId/transactions",
        ({ request }) => {
          posts += 1;
          return HttpResponse.json(
            {
              ...problem,
              submissionReceipt: rejectedTransactionReceipt(
                request.headers.get("Idempotency-Key")!,
                ledger.id,
                problem,
              ),
            },
            { status: 409 },
          );
        },
      ),
    );
    renderRoute(`/finance/transactions?ledger=${ledger.id}`);
    const trigger = await screen.findByRole("button", {
      name: "记录 Transaction",
    });
    await waitFor(() => expect(trigger).toBeEnabled());
    await user.click(trigger);
    await user.click(await screen.findByRole("menuitem", { name: "支出" }));
    const dialog = screen.getByRole("dialog", { name: "记录支出" });
    const account = within(dialog).getByRole("combobox", { name: "Account" });
    await user.type(
      within(dialog).getByRole("textbox", { name: "金额" }),
      "42.00",
    );
    await user.selectOptions(
      within(dialog).getByRole("combobox", { name: "Category" }),
      activeCategoryId,
    );
    const date = within(dialog).getByLabelText("Transaction 日期");
    await user.clear(date);
    await user.type(date, "2027-02-01");
    await user.type(
      within(dialog).getByRole("textbox", { name: "备注" }),
      "Keep protected draft",
    );
    await user.click(within(dialog).getByRole("button", { name: "记录支出" }));

    const message =
      "所选 Account Cash 受关联记录保护，不能用于普通 Transaction。请选择其他启用的 Account；其他输入已保留。";
    await waitFor(() => expect(account).toHaveFocus());
    expect(account).toHaveAccessibleErrorMessage(message);
    expect(
      within(account).getByRole("option", {
        name: `Cash（Account ID ${accountId}）（不可用）`,
      }),
    ).toBeDisabled();
    expect(within(dialog).getByRole("textbox", { name: "金额" })).toHaveValue(
      "42.00",
    );
    expect(within(dialog).getByRole("textbox", { name: "备注" })).toHaveValue(
      "Keep protected draft",
    );
    expect(posts).toBe(1);

    await user.click(within(dialog).getByRole("button", { name: "记录支出" }));
    await waitFor(() =>
      expect(account).toHaveAccessibleErrorMessage("请选择启用的 Account。"),
    );
    expect(posts).toBe(1);
    await user.click(within(dialog).getByRole("button", { name: "取消" }));
    const rejected = await screen.findByRole("status", {
      name: /^Transaction 创建被拒绝:/,
    });
    expect(rejected).toHaveTextContent("请检查草稿");
    expect(rejected).toHaveAttribute("lang", "zh-CN");
    expect(
      screen.getByRole("button", { name: "确认结果" }),
    ).toBeInTheDocument();
  });

  it("keeps every value through backend validation and a later server error", async () => {
    const user = userEvent.setup();
    let requests = 0;
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([...accounts]),
      getListFinanceCategoriesMockHandler([...categories]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(history),
      transactionCreateHandler(() => {
        requests += 1;
        if (requests === 1) {
          return HttpResponse.json(
            {
              code: "validation_error",
              detail:
                "Transaction Date cannot be before the Account Tracking Start Date.",
              status: 422,
              title: "Validation error",
              type: "about:blank",
            },
            { status: 422 },
          );
        }
        return HttpResponse.json(
          {
            code: "database_unavailable",
            detail: "internal database host unavailable",
            status: 503,
            title: "Service unavailable",
            type: "about:blank",
          },
          { status: 503 },
        );
      }),
    );
    renderRoute(`/finance/transactions?ledger=${ledger.id}`);

    const trigger = await screen.findByRole("button", {
      name: "记录 Transaction",
    });
    await waitFor(() => expect(trigger).toBeEnabled());
    await user.click(trigger);
    await user.click(await screen.findByRole("menuitem", { name: "收入" }));
    const dialog = screen.getByRole("dialog", { name: "记录收入" });
    const amount = within(dialog).getByRole("textbox", { name: "金额" });
    const category = within(dialog).getByRole("combobox", {
      name: "Category",
    });
    const date = within(dialog).getByLabelText("Transaction 日期");
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    await user.type(amount, "25.00");
    await user.selectOptions(category, activeCategoryId);
    await user.clear(date);
    await user.type(date, "2027-04-05");
    await user.type(note, "Keep after every failure");
    await user.click(within(dialog).getByRole("button", { name: "记录收入" }));

    expect(
      (await within(dialog).findAllByRole("alert")).some(
        (alert) =>
          alert.textContent ===
          "请选择不早于 Account 跟踪起始日期的 Transaction 日期。",
      ),
    ).toBe(true);
    await waitFor(() => expect(date).toHaveFocus());
    expect(amount).toHaveValue("25.00");
    expect(category).toHaveValue(activeCategoryId);
    expect(note).toHaveValue("Keep after every failure");

    await user.clear(date);
    await user.type(date, "2027-04-06");
    await user.click(within(dialog).getByRole("button", { name: "记录收入" }));
    expect(
      await within(dialog).findByRole("alert", {
        name: "",
      }),
    ).toHaveTextContent("结果未知");
    expect(amount).toHaveValue("25.00");
    expect(category).toHaveValue(activeCategoryId);
    expect(date).toHaveValue("2027-04-06");
    expect(note).toHaveValue("Keep after every failure");
    expect(
      within(dialog).queryByText("internal database host unavailable"),
    ).not.toBeInTheDocument();
    expect(requests).toBe(2);
  });
});
