import { transactionCreateHandler } from "@/test/transaction-handlers";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw/http";
import { describe, expect, it } from "vitest";

import {
  getListFinanceAccountsQueryKey,
  getListFinanceCategoriesQueryKey,
} from "@/api/generated/core-console";
import {
  getGetFinanceOverviewMockHandler,
  getListFinanceAccountsMockHandler,
  getListFinanceAccountsMockHandler503,
  getListFinanceCategoriesMockHandler,
  getListFinanceCurrenciesMockHandler,
  getListFinanceLedgersMockHandler,
  getListFinanceTransactionsMockHandler,
} from "@/api/generated/core-console.msw";
import type { TransactionHistoryPageResponse } from "@/api/generated/schemas";
import { server } from "@/mocks/server";
import {
  dayTransactions,
  ledger,
  overview,
  setupFinanceOverviewTest,
} from "@/test/finance-overview";
import { renderRoute } from "@/test/render";

describe("Finance Overview", () => {
  setupFinanceOverviewTest();

  it("keeps the date and Quick Entry draft when 记一笔 focuses Amount", async () => {
    const user = userEvent.setup();
    const account = { ...overview.accounts[0]!, status: "active" as const };
    let createRequests = 0;
    server.use(
      getGetFinanceOverviewMockHandler({ ...overview, accounts: [account] }),
      getListFinanceAccountsMockHandler([account]),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([{ code: "CNY", minorUnit: 2 }]),
      getListFinanceTransactionsMockHandler({ items: [], nextCursor: null }),
      http.post("*/api/finance/ledgers/:ledgerId/transactions", () => {
        createRequests += 1;
        return HttpResponse.json({}, { status: 500 });
      }),
    );
    const { router } = renderRoute(
      `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-17`,
    );
    const form = await screen.findByRole("form", { name: "快速记账" });
    const amount = within(form).getByRole("textbox", { name: "金额" });
    const note = within(form).getByRole("textbox", { name: "备注" });
    expect(amount).not.toHaveFocus();
    await user.type(amount, "12.34");
    await user.type(note, "Lunch");
    await user.click(within(form).getByRole("button", { name: "收入" }));

    const shortcut = await screen.findByRole("button", { name: "记一笔" });
    shortcut.focus();
    expect(shortcut).toHaveFocus();
    await user.keyboard("{Enter}");

    expect(amount).toHaveFocus();
    expect(amount).toHaveValue("12.34");
    expect(note).toHaveValue("Lunch");
    expect(within(form).getByRole("button", { name: "收入" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(
      screen.getByRole("button", { name: /2026-08-17.*已选/ }),
    ).toHaveAttribute("aria-pressed", "true");
    expect(router.state.location.search).toBe(
      `?ledger=${ledger.id}&month=2026-08&date=2026-08-17`,
    );
    expect(createRequests).toBe(0);
  });

  it("keeps the no-active-Account remedy reachable from 记一笔", async () => {
    const user = userEvent.setup();
    const archived = overview.accounts[0]!;
    server.use(
      getGetFinanceOverviewMockHandler({ ...overview, accounts: [archived] }),
      getListFinanceAccountsMockHandler([archived]),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([{ code: "CNY", minorUnit: 2 }]),
      getListFinanceTransactionsMockHandler({ items: [], nextCursor: null }),
    );
    renderRoute(
      `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-17`,
    );
    const quickEntry = await screen.findByRole("region", {
      name: "快速记账",
    });
    const remedy =
      await within(quickEntry).findByText(/快速记账需要启用的 Account/);

    await user.click(await screen.findByRole("button", { name: "记一笔" }));

    expect(
      screen.getByRole("heading", { level: 2, name: "快速记账" }),
    ).toHaveFocus();
    expect(remedy).toBeVisible();
    expect(
      screen.queryByRole("form", { name: "快速记账" }),
    ).not.toBeInTheDocument();
  });

  it("does not duplicate a pending submission through 记一笔", async () => {
    const user = userEvent.setup();
    const account = { ...overview.accounts[0]!, status: "active" as const };
    const createdExpense = {
      ...dayTransactions[1]!,
      id: "99999999-9999-4999-8999-999999999998",
      transactionDate: "2026-08-17",
    };
    let createRequests = 0;
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.use(
      getGetFinanceOverviewMockHandler({
        ...overview,
        accounts: [account],
        days: [],
      }),
      getListFinanceAccountsMockHandler([account]),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([{ code: "CNY", minorUnit: 2 }]),
      getListFinanceTransactionsMockHandler({ items: [], nextCursor: null }),
      transactionCreateHandler(async () => {
        createRequests += 1;
        await held;
        return HttpResponse.json(createdExpense, { status: 201 });
      }),
    );
    renderRoute(
      `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-17`,
    );
    const form = await screen.findByRole("form", { name: "快速记账" });
    const amount = within(form).getByRole("textbox", { name: "金额" });
    await user.type(amount, "35.00");
    await user.click(within(form).getByRole("button", { name: "记录支出" }));
    await waitFor(() => expect(createRequests).toBe(1));
    expect(amount).toBeDisabled();

    await user.click(await screen.findByRole("button", { name: "记一笔" }));

    expect(
      screen.getByRole("heading", { level: 2, name: "快速记账" }),
    ).toHaveFocus();
    expect(createRequests).toBe(1);
    release();
    await waitFor(() => expect(amount).toHaveValue(""));
  });

  it("submits Quick Entry from the keyboard with the selected date and retains its reusable choices", async () => {
    const user = userEvent.setup();
    let created = false;
    let submitted: unknown;
    const account = { ...overview.accounts[0]!, status: "active" as const };
    const category = {
      id: "77777777-7777-4777-8777-777777777777",
      name: "Food",
      status: "active" as const,
    };
    const createdIncome = {
      account: { id: account.id, name: account.name, status: "active" },
      categoryAllocations: [
        {
          amount: { amount: "9007199254740993.25", currency: "CNY" },
          category,
        },
      ],
      economicAmount: { amount: "9007199254740993.25", currency: "CNY" },
      id: "99999999-9999-4999-8999-999999999999",
      kind: "income",
      ledgerId: ledger.id,
      note: "Award",
      transactionDate: "2026-08-17",
    } satisfies TransactionHistoryPageResponse["items"][number];
    server.use(
      getGetFinanceOverviewMockHandler(() => ({
        ...overview,
        days: created
          ? [
              {
                ...overview.days[0]!,
                date: "2026-08-17",
                transactionCount: 1,
                transactionCountByKind: {
                  balanceAdjustment: 0,
                  expense: 0,
                  income: 1,
                  internalTransfer: 0,
                },
              },
            ]
          : [],
      })),
      getListFinanceAccountsMockHandler([account]),
      getListFinanceCategoriesMockHandler([category]),
      getListFinanceCurrenciesMockHandler([{ code: "CNY", minorUnit: 2 }]),
      getListFinanceTransactionsMockHandler(() => ({
        items: created ? [createdIncome] : [],
        nextCursor: null,
      })),
      transactionCreateHandler(async ({ request }) => {
        submitted = await request.json();
        created = true;
        return HttpResponse.json(createdIncome, { status: 201 });
      }),
    );
    renderRoute(
      `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-17`,
    );
    const form = await screen.findByRole("form", { name: "快速记账" });
    await user.click(within(form).getByRole("button", { name: "收入" }));
    const amount = within(form).getByRole("textbox", { name: "金额" });
    await user.type(amount, "9007199254740993.25");
    await user.selectOptions(
      within(form).getByRole("combobox", { name: "Category" }),
      category.id,
    );
    await user.type(
      within(form).getByRole("textbox", { name: "备注" }),
      "Award{Enter}",
    );
    await waitFor(() =>
      expect(submitted).toEqual({
        accountId: account.id,
        categoryAllocations: [
          {
            amount: { amount: "9007199254740993.25", currency: "CNY" },
            categoryId: category.id,
          },
        ],
        economicAmount: { amount: "9007199254740993.25", currency: "CNY" },
        kind: "income",
        note: "Award",
        transactionDate: "2026-08-17",
      }),
    );
    await waitFor(() => expect(amount).toHaveValue(""));
    await waitFor(() => expect(amount).toHaveFocus());
    expect(within(form).getByRole("textbox", { name: "备注" })).toHaveValue("");
    expect(within(form).getByRole("button", { name: "收入" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(
      within(form).getByRole("combobox", { name: "Category" }),
    ).toHaveValue(category.id);
    expect(await screen.findByText("已记录收入。")).toBeInTheDocument();
    expect(
      await within(screen.getByRole("region", { name: "当日明细" })).findByText(
        /9,007,199,254,740,993.25 CNY 计入 Savings/,
      ),
    ).toBeVisible();
    expect(
      screen.getByRole("button", {
        name: /2026-08-17.*1 笔 Transaction.*收入/,
      }),
    ).toBeVisible();
  });

  it("announces a confirmed Quick Entry write and hides stale activity counts until a failed Overview refresh is retried", async () => {
    const user = userEvent.setup();
    let created = false;
    let requests = 0;
    let releaseRefresh!: () => void;
    const deferred = new Promise<void>((resolve) => {
      releaseRefresh = resolve;
    });
    const account = { ...overview.accounts[0]!, status: "active" as const };
    const createdExpense = {
      account: { id: account.id, name: account.name, status: "active" },
      categoryAllocations: [
        { amount: { amount: "12.34", currency: "CNY" }, category: null },
      ],
      economicAmount: { amount: "12.34", currency: "CNY" },
      id: "99999999-9999-4999-8999-999999999999",
      kind: "expense",
      ledgerId: ledger.id,
      note: null,
      transactionDate: "2026-08-17",
    } satisfies TransactionHistoryPageResponse["items"][number];
    server.use(
      getListFinanceAccountsMockHandler([account]),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([{ code: "CNY", minorUnit: 2 }]),
      getListFinanceTransactionsMockHandler(() => ({
        items: created ? [createdExpense] : [],
        nextCursor: null,
      })),
      http.get("*/api/finance/ledgers/:ledgerId/overview", async () => {
        requests += 1;
        if (requests === 2) {
          await deferred;
          return HttpResponse.json(
            { type: "about:blank", title: "Unavailable", status: 503 },
            { status: 503 },
          );
        }
        return HttpResponse.json({
          ...overview,
          accounts: [account],
          days: created
            ? [
                {
                  ...overview.days[0]!,
                  date: "2026-08-17",
                  transactionCount: 1,
                  transactionCountByKind: {
                    balanceAdjustment: 0,
                    expense: 1,
                    income: 0,
                    internalTransfer: 0,
                  },
                },
              ]
            : [],
        });
      }),
      transactionCreateHandler(() => {
        created = true;
        return HttpResponse.json(createdExpense, { status: 201 });
      }),
    );
    renderRoute(
      `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-17`,
    );
    const form = await screen.findByRole("form", { name: "快速记账" });
    const amount = within(form).getByRole("textbox", { name: "金额" });
    await screen.findByText(/此日期没有/);
    await user.type(amount, "12.34{Enter}");
    expect(await screen.findByText("已记录支出。")).toBeInTheDocument();
    await waitFor(() => expect(amount).toHaveValue(""));
    await waitFor(() => expect(amount).toHaveFocus());
    expect(requests).toBe(2);
    const day = screen.getByRole("region", { name: "当日明细" });
    expect(await within(day).findByText(/12.34 CNY 自 Savings/)).toBeVisible();
    expect(within(day).queryByText(/0 笔/)).not.toBeInTheDocument();
    expect(
      within(day).getByText(/正在更新当日 Transaction 计数…/),
    ).toBeVisible();
    expect(
      screen.getByRole("button", { name: /2026-08-17.*正在更新活动/ }),
    ).toBeVisible();
    releaseRefresh();
    await screen.findByRole("alert", { name: "Finance Overview 错误" });
    expect(within(day).getByText(/当日 Transaction 计数不可用/)).toBeVisible();
    await user.click(screen.getByRole("button", { name: "重试 Overview" }));
    await waitFor(() => expect(requests).toBe(3));
    expect(within(day).getByText(/1 笔/)).toBeVisible();
    expect(
      screen.getByRole("button", { name: /2026-08-17.*1 笔 Transaction/ }),
    ).toBeVisible();
  });

  it("keeps counts unavailable across consecutive writes and ignores the older delayed Overview response", async () => {
    const user = userEvent.setup();
    const account = { ...overview.accounts[0]!, status: "active" as const };
    const recorded: TransactionHistoryPageResponse["items"] = [];
    let requests = 0;
    let olderReturned = false;
    let releaseOlder!: () => void;
    let releaseLatest!: () => void;
    const older = new Promise<void>((resolve) => {
      releaseOlder = resolve;
    });
    const latest = new Promise<void>((resolve) => {
      releaseLatest = resolve;
    });
    server.use(
      getListFinanceAccountsMockHandler([account]),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([{ code: "CNY", minorUnit: 2 }]),
      getListFinanceTransactionsMockHandler(() => ({
        items: [...recorded].reverse(),
        nextCursor: null,
      })),
      http.get("*/api/finance/ledgers/:ledgerId/overview", async () => {
        requests += 1;
        const count = recorded.length;
        if (requests === 2) {
          await older;
          olderReturned = true;
        }
        if (requests === 3) await latest;
        return HttpResponse.json({
          ...overview,
          accounts: [account],
          days: count
            ? [
                {
                  ...overview.days[0]!,
                  date: "2026-08-17",
                  transactionCount: count,
                  transactionCountByKind: {
                    balanceAdjustment: 0,
                    expense: count,
                    income: 0,
                    internalTransfer: 0,
                  },
                },
              ]
            : [],
        });
      }),
      transactionCreateHandler(async ({ request }) => {
        const body = (await request.json()) as {
          economicAmount: { amount: string };
        };
        const transaction = {
          ...dayTransactions[1],
          id: `99999999-9999-4999-8999-99999999999${recorded.length + 1}`,
          account: {
            id: account.id,
            name: account.name,
            status: "active" as const,
          },
          categoryAllocations: [
            {
              amount: { amount: body.economicAmount.amount, currency: "CNY" },
              category: null,
            },
          ],
          economicAmount: {
            amount: body.economicAmount.amount,
            currency: "CNY",
          },
          transactionDate: "2026-08-17",
        } satisfies TransactionHistoryPageResponse["items"][number];
        recorded.push(transaction);
        return HttpResponse.json(transaction, { status: 201 });
      }),
    );
    renderRoute(
      `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-17`,
    );
    const form = await screen.findByRole("form", { name: "快速记账" });
    const amount = within(form).getByRole("textbox", { name: "金额" });
    await screen.findByText(/此日期没有/);
    await user.type(amount, "10.00{Enter}");
    await waitFor(() => expect(requests).toBe(2));
    await waitFor(() => expect(amount).toHaveValue(""));
    await waitFor(() =>
      expect(
        within(form).getByRole("button", { name: "记录支出" }),
      ).toBeEnabled(),
    );
    await user.type(amount, "20.00{Enter}");
    await waitFor(() => expect(requests).toBe(3));
    const calendarDay = screen.getByRole("button", {
      name: /2026-08-17.*正在更新活动/,
    });
    expect(calendarDay).toBeVisible();
    expect(screen.getByRole("region", { name: "当日明细" })).toHaveTextContent(
      "正在更新当日 Transaction 计数…",
    );
    releaseOlder();
    await waitFor(() => expect(olderReturned).toBe(true));
    expect(calendarDay).toHaveAccessibleName(/正在更新活动/);
    releaseLatest();
    await waitFor(() =>
      expect(calendarDay).toHaveAccessibleName(/2 笔 Transaction.*支出/),
    );
  });

  it("announces each consecutive confirmed Expense with a distinct status update", async () => {
    const user = userEvent.setup();
    const account = { ...overview.accounts[0]!, status: "active" as const };
    const recorded: TransactionHistoryPageResponse["items"] = [];
    server.use(
      getListFinanceAccountsMockHandler([account]),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([{ code: "CNY", minorUnit: 2 }]),
      getListFinanceTransactionsMockHandler(() => ({
        items: [...recorded].reverse(),
        nextCursor: null,
      })),
      transactionCreateHandler(async ({ request }) => {
        const body = (await request.json()) as {
          economicAmount: { amount: string; currency: "CNY" };
        };
        const transaction = {
          ...dayTransactions[1],
          id: `99999999-9999-4999-8999-99999999999${recorded.length + 1}`,
          account: {
            id: account.id,
            name: account.name,
            status: "active" as const,
          },
          categoryAllocations: [
            { amount: body.economicAmount, category: null },
          ],
          economicAmount: body.economicAmount,
          transactionDate: "2026-08-17",
        } satisfies TransactionHistoryPageResponse["items"][number];
        recorded.push(transaction);
        return HttpResponse.json(transaction, { status: 201 });
      }),
    );
    renderRoute(
      `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-17`,
    );
    const form = await screen.findByRole("form", { name: "快速记账" });
    const amount = within(form).getByRole("textbox", { name: "金额" });
    const announcement = await screen.findByRole("status", {
      name: "Finance Overview 状态通知",
    });
    // DOM-level evidence only: each confirmation must mutate the polite status
    // region. Actual screen-reader announcement still needs manual verification.
    const updates: string[] = [];
    const observer = new MutationObserver(() => {
      updates.push(announcement.textContent ?? "");
    });
    observer.observe(announcement, {
      characterData: true,
      childList: true,
      subtree: true,
    });
    await screen.findByText(/此日期没有/);

    await user.type(amount, "10.00{Enter}");
    await waitFor(() => expect(recorded).toHaveLength(1));
    await waitFor(() => expect(announcement).toHaveTextContent("已记录支出。"));
    await waitFor(() => expect(updates).toEqual(["已记录支出。"]));
    await waitFor(() => expect(amount).toHaveValue(""));
    await waitFor(() => expect(amount).toHaveFocus());

    await user.type(amount, "20.00{Enter}");
    await waitFor(() => expect(recorded).toHaveLength(2));
    await waitFor(() =>
      expect(updates).toEqual(["已记录支出。", "已记录支出。"]),
    );
    expect(announcement).toHaveTextContent("已记录支出。");
    await waitFor(() => expect(amount).toHaveFocus());
    observer.disconnect();
  });

  it("retargets one draft across date history and abandons it at a Ledger boundary", async () => {
    const user = userEvent.setup();
    const otherLedger = {
      id: "b9aa59ad-aa6b-49f5-9f4c-8ed071ea3f74",
      name: "Team fund",
    };
    server.use(
      getListFinanceLedgersMockHandler([ledger, otherLedger]),
      getGetFinanceOverviewMockHandler(({ request }) => ({
        ...overview,
        ledger: request.url.includes(otherLedger.id) ? otherLedger : ledger,
        month: new URL(request.url).searchParams.get("month") ?? "2026-08",
        days: [],
      })),
      getListFinanceAccountsMockHandler([
        { ...overview.accounts[0]!, status: "active" },
      ]),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([{ code: "CNY", minorUnit: 2 }]),
      getListFinanceTransactionsMockHandler({ items: [], nextCursor: null }),
    );
    const { router } = renderRoute(
      `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-16`,
    );
    const form = await screen.findByRole("form", { name: "快速记账" });
    const amount = within(form).getByRole("textbox", { name: "金额" });
    await user.type(amount, "12.34");
    await user.type(
      within(form).getByRole("textbox", { name: "备注" }),
      "Lunch",
    );
    await user.click(
      await screen.findByRole("button", {
        name: /2026-08-17.*无 Transaction/,
      }),
    );
    expect(router.state.location.search).toContain("date=2026-08-17");
    expect(amount).toHaveValue("12.34");
    expect(within(form).getByRole("textbox", { name: "备注" })).toHaveValue(
      "Lunch",
    );
    expect(form.querySelector("time")).toHaveAttribute(
      "datetime",
      "2026-08-17",
    );
    await router.navigate(-1);
    await waitFor(() =>
      expect(form.querySelector("time")).toHaveAttribute(
        "datetime",
        "2026-08-16",
      ),
    );
    expect(amount).toHaveValue("12.34");
    await router.navigate(1);
    await waitFor(() =>
      expect(form.querySelector("time")).toHaveAttribute(
        "datetime",
        "2026-08-17",
      ),
    );
    expect(amount).toHaveValue("12.34");
    await user.click(screen.getByRole("button", { name: "下个月" }));
    await waitFor(() =>
      expect(form.querySelector("time")).toHaveAttribute(
        "datetime",
        "2026-09-17",
      ),
    );
    expect(amount).toHaveValue("12.34");
    await router.navigate(-1);
    await waitFor(() =>
      expect(form.querySelector("time")).toHaveAttribute(
        "datetime",
        "2026-08-17",
      ),
    );
    expect(amount).toHaveValue("12.34");
    await user.click(screen.getByRole("button", { name: "Personal" }));
    await user.click(
      await screen.findByRole("menuitem", { name: "Team fund" }),
    );
    expect(router.state.location.search).toContain(`ledger=${otherLedger.id}`);
    const nextForm = await screen.findByRole("form", { name: "快速记账" });
    expect(within(nextForm).getByRole("textbox", { name: "金额" })).toHaveValue(
      "",
    );
    expect(nextForm.querySelector("time")).toHaveAttribute(
      "datetime",
      "2026-08-17",
    );
  });

  it("preserves focused draft fields and requires explicit replacement of archived references", async () => {
    const user = userEvent.setup();
    let archived = false;
    let submissions = 0;
    const first = { ...overview.accounts[0]!, status: "active" as const };
    const second = { ...first, id: "22222222-2222-4222-8222-222222222222" };
    const category = {
      id: "77777777-7777-4777-8777-777777777777",
      name: "Food",
      status: "active" as const,
    };
    server.use(
      getGetFinanceOverviewMockHandler(overview),
      getListFinanceAccountsMockHandler(() => [
        archived ? { ...first, status: "archived" } : first,
        second,
      ]),
      getListFinanceCategoriesMockHandler(() => [
        archived ? { ...category, status: "archived" } : category,
      ]),
      getListFinanceCurrenciesMockHandler([{ code: "CNY", minorUnit: 2 }]),
      getListFinanceTransactionsMockHandler({ items: [], nextCursor: null }),
      transactionCreateHandler(() => {
        submissions += 1;
        return HttpResponse.json({}, { status: 500 });
      }),
    );
    const { queryClient } = renderRoute(
      `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-17`,
    );
    const form = await screen.findByRole("form", { name: "快速记账" });
    const amount = within(form).getByRole("textbox", { name: "金额" });
    const accountSelect = within(form).getByRole("combobox", {
      name: "Account",
    });
    const categorySelect = within(form).getByRole("combobox", {
      name: "Category",
    });
    await user.type(amount, "12.34");
    await user.selectOptions(categorySelect, category.id);
    amount.focus();
    archived = true;
    await Promise.all([
      queryClient.invalidateQueries({
        queryKey: getListFinanceAccountsQueryKey(ledger.id),
      }),
      queryClient.invalidateQueries({
        queryKey: getListFinanceCategoriesQueryKey(ledger.id),
      }),
    ]);
    expect(amount).toHaveFocus();
    expect(amount).toHaveValue("12.34");
    expect(accountSelect).toHaveValue(first.id);
    expect(categorySelect).toHaveValue(category.id);
    await waitFor(() =>
      expect(
        within(accountSelect).getByRole("option", { name: /不可用/ }),
      ).toBeDisabled(),
    );
    expect(
      within(categorySelect).getByRole("option", { name: /不可用/ }),
    ).toBeDisabled();
    await user.click(within(form).getByRole("button", { name: "记录支出" }));
    expect(submissions).toBe(0);
    expect(accountSelect).toHaveFocus();
    await user.selectOptions(accountSelect, second.id);
    await user.click(within(form).getByRole("button", { name: "记录支出" }));
    expect(submissions).toBe(0);
    expect(categorySelect).toHaveFocus();
  });

  it("blocks every Overview creation entry when the Ledger has no active Account", async () => {
    server.use(
      getGetFinanceOverviewMockHandler(overview),
      getListFinanceAccountsMockHandler(overview.accounts),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([{ code: "CNY", minorUnit: 2 }]),
      getListFinanceTransactionsMockHandler({ items: [], nextCursor: null }),
    );
    renderRoute(
      `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-17`,
    );
    const quickEntry = await screen.findByRole("region", {
      name: "快速记账",
    });
    expect(
      await within(quickEntry).findByText(/快速记账需要启用的 Account/),
    ).toBeVisible();
    expect(
      within(quickEntry).getByRole("link", {
        name: "新建或取消归档 Account",
      }),
    ).toHaveAttribute("href", expect.stringContaining("/finance/accounts"));
    expect(
      within(quickEntry).getByRole("button", {
        name: "其他 Transaction 操作",
      }),
    ).toBeDisabled();
    expect(
      await screen.findByRole("button", { name: "为此日期记账" }),
    ).toBeDisabled();
    expect(
      screen.queryByRole("form", { name: "快速记账" }),
    ).not.toBeInTheDocument();
  });

  it("preserves the Quick Entry draft when its last active Account becomes archived", async () => {
    const user = userEvent.setup();
    let archived = false;
    const account = { ...overview.accounts[0]!, status: "active" as const };
    server.use(
      getGetFinanceOverviewMockHandler(overview),
      getListFinanceAccountsMockHandler(() => [
        archived ? { ...account, status: "archived" } : account,
      ]),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([{ code: "CNY", minorUnit: 2 }]),
      getListFinanceTransactionsMockHandler({ items: [], nextCursor: null }),
    );
    const { queryClient } = renderRoute(
      `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-17`,
    );
    const form = await screen.findByRole("form", { name: "快速记账" });
    const amount = within(form).getByRole("textbox", { name: "金额" });
    await user.type(amount, "12.34");
    amount.focus();
    archived = true;
    await queryClient.invalidateQueries({
      queryKey: getListFinanceAccountsQueryKey(ledger.id),
    });
    expect(form).toBeInTheDocument();
    expect(amount).toHaveFocus();
    expect(amount).toHaveValue("12.34");
    await waitFor(() =>
      expect(
        within(form).getByRole("button", { name: "记录支出" }),
      ).toBeDisabled(),
    );
    expect(
      screen.getByRole("link", { name: "新建或取消归档 Account" }),
    ).toBeVisible();
    expect(screen.getByRole("button", { name: "为此日期记账" })).toBeDisabled();
  });

  it("keeps cached Quick Entry references and keyboard focus after an Accounts refetch failure", async () => {
    const user = userEvent.setup();
    const account = { ...overview.accounts[0]!, status: "active" as const };
    server.use(
      getGetFinanceOverviewMockHandler({ ...overview, accounts: [account] }),
      getListFinanceAccountsMockHandler([account]),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([{ code: "CNY", minorUnit: 2 }]),
      getListFinanceTransactionsMockHandler({ items: [], nextCursor: null }),
    );
    const { queryClient } = renderRoute(
      `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-17`,
    );
    const form = await screen.findByRole("form", { name: "快速记账" });
    const amount = within(form).getByRole("textbox", { name: "金额" });
    await user.type(amount, "12.34");
    amount.focus();
    server.use(getListFinanceAccountsMockHandler503());
    await queryClient.invalidateQueries({
      queryKey: getListFinanceAccountsQueryKey(ledger.id),
    });
    expect(form).toBeInTheDocument();
    expect(amount).toHaveValue("12.34");
    expect(amount).toHaveFocus();
    expect(await screen.findByText(/无法刷新快速记账所需数据/)).toBeVisible();
    expect(
      within(form).getByRole("button", { name: "记录支出" }),
    ).toBeDisabled();
    server.use(getListFinanceAccountsMockHandler([account]));
    await user.click(
      screen.getByRole("button", { name: "重试加载快速记账数据" }),
    );
    await waitFor(() =>
      expect(
        within(form).getByRole("button", { name: "记录支出" }),
      ).toBeEnabled(),
    );
    expect(amount).toHaveValue("12.34");
  });
});
