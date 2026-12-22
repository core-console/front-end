import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";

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
import { submissionTestUser } from "@/test/submission-fixtures";
import { findHistoryRow, getHistoryRow } from "@/test/transaction-history";
import {
  ledger,
  teamLedger,
  accountId,
  duplicateAccountId,
  destinationAccountId,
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
  it("keeps edits local until Apply and makes Category and Uncategorized exclusive", async () => {
    const user = userEvent.setup();
    const requestUrls: URL[] = [];
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([...accounts]),
      getListFinanceCategoriesMockHandler([...categories]),
      getListFinanceTransactionsMockHandler(({ request }) => {
        requestUrls.push(new URL(request.url));
        return { items: [], nextCursor: null };
      }),
    );
    const { router } = renderRoute(
      `/finance/transactions?ledger=${ledger.id}&from=2026-08-01&to=2026-08-31&kind=expense&account_id=${accountId}&uncategorized=true`,
    );

    await screen.findByRole(
      "heading",
      { name: "没有匹配的 Transaction" },
      { timeout: 5_000 },
    );
    expect(requestUrls).toHaveLength(1);
    expect(Object.fromEntries(requestUrls[0]!.searchParams)).toEqual({
      accountId,
      fromDate: "2026-08-01",
      kind: "expense",
      pageSize: "50",
      toDate: "2026-08-31",
      uncategorized: "true",
    });
    expect(screen.getByRole("group", { name: "已应用筛选" })).toHaveTextContent(
      "已应用筛选：从 2026-08-01 · 至 2026-08-31 · Account Cash · 支出 · Category 未分类",
    );

    const category = screen.getByRole("combobox", { name: "Category" });
    expect(
      within(category).getByRole("option", {
        name: "Salary（已归档）",
      }),
    ).toBeInTheDocument();
    await user.selectOptions(category, `category:${categoryId}`);
    await user.selectOptions(
      screen.getByRole("combobox", { name: "类型" }),
      "income",
    );

    expect(requestUrls).toHaveLength(1);
    expect(router.state.location.search).toContain("uncategorized=true");
    expect(router.state.location.search).not.toContain("category_id");

    await user.click(screen.getByRole("button", { name: "应用" }));

    await waitFor(() => expect(requestUrls).toHaveLength(2));
    expect(router.state.location.search).toContain(`category_id=${categoryId}`);
    expect(router.state.location.search).toContain("kind=income");
    expect(router.state.location.search).not.toContain("uncategorized");
    expect(Object.fromEntries(requestUrls[1]!.searchParams)).toEqual({
      accountId,
      categoryId,
      fromDate: "2026-08-01",
      kind: "income",
      pageSize: "50",
      toDate: "2026-08-31",
    });

    await user.click(
      within(screen.getByRole("form", { name: "筛选 Transaction" })).getByRole(
        "button",
        { name: "清除" },
      ),
    );
    await waitFor(() => expect(requestUrls).toHaveLength(3));
    expect(router.state.location.search).toBe(`?ledger=${ledger.id}`);
    expect(Object.fromEntries(requestUrls[2]!.searchParams)).toEqual({
      pageSize: "50",
    });
  });

  it("blocks a reversed draft date range without changing results or URL", async () => {
    const user = userEvent.setup();
    let requests = 0;
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([]),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceTransactionsMockHandler(() => {
        requests += 1;
        return history;
      }),
    );
    const { router } = renderRoute(`/finance/transactions?ledger=${ledger.id}`);
    await findHistoryRow("income", "2026-08-16");

    await user.type(screen.getByLabelText("起始日期"), "2026-09-01");
    await user.type(screen.getByLabelText("结束日期"), "2026-08-01");
    await user.click(screen.getByRole("button", { name: "应用" }));

    expect(screen.getByRole("alert")).toHaveTextContent(
      "起始日期不能晚于结束日期。",
    );
    expect(screen.getByLabelText("起始日期")).toHaveFocus();
    await waitFor(() => expect(requests).toBe(1));
    expect(router.state.location.search).toBe(`?ledger=${ledger.id}`);
  });

  it("normalizes malformed addressed filters before making a request", async () => {
    const requestUrls: URL[] = [];
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([]),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceTransactionsMockHandler(({ request }) => {
        requestUrls.push(new URL(request.url));
        return { items: [], nextCursor: null };
      }),
    );
    const { router } = renderRoute(
      `/finance/transactions?ledger=${ledger.id}&from=2026-09-01&to=2026-08-01&kind=not-a-kind&account_id=not-an-account&category_id=${categoryId}&uncategorized=true&cursor=client-cursor`,
    );

    await screen.findByRole(
      "heading",
      { name: "没有匹配的 Transaction" },
      { timeout: 5_000 },
    );

    expect(requestUrls).toHaveLength(1);
    expect(Object.fromEntries(requestUrls[0]!.searchParams)).toEqual({
      pageSize: "50",
      uncategorized: "true",
    });
    expect(router.state.location.search).toBe(
      `?ledger=${ledger.id}&uncategorized=true`,
    );
    expect(screen.getByLabelText("起始日期")).toHaveValue("");
    expect(screen.getByLabelText("结束日期")).toHaveValue("");
    expect(screen.getByRole("combobox", { name: "Category" })).toHaveValue(
      "uncategorized",
    );
    expect(screen.getByRole("group", { name: "已应用筛选" })).toHaveTextContent(
      "已应用筛选：Category 未分类",
    );
  });

  it("keeps drafts separate from applied filters and restores them on Back and Forward", async () => {
    const user = userEvent.setup();
    const requests: URL[] = [];
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([...accounts]),
      getListFinanceCategoriesMockHandler([...categories]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(({ request }) => {
        const url = new URL(request.url);
        requests.push(url);
        return {
          items:
            url.searchParams.get("kind") === "expense"
              ? [history.items[1]!]
              : history.items,
          nextCursor: null,
        };
      }),
    );
    const { router } = renderRoute(`/finance/transactions?ledger=${ledger.id}`);
    await findHistoryRow("income", "2026-08-16");
    expect(screen.getByRole("group", { name: "已应用筛选" })).toHaveTextContent(
      "全部 Transaction，按后端顺序显示。",
    );
    expect(
      screen.queryByText("筛选修改尚未应用，结果仍对应已应用的筛选。"),
    ).not.toBeInTheDocument();

    const kind = screen.getByRole("combobox", { name: "类型" });
    await user.selectOptions(kind, "expense");
    expect(
      screen.getByText("筛选修改尚未应用，结果仍对应已应用的筛选。"),
    ).toBeVisible();
    expect(kind).toHaveValue("expense");
    expect(requests).toHaveLength(1);
    expect(router.state.location.search).toBe(`?ledger=${ledger.id}`);
    expect(
      getHistoryRow("income", "2026-08-16", history.items[0]!.id),
    ).toBeVisible();

    const apply = screen.getByRole("button", { name: "应用" });
    apply.focus();
    await user.click(apply);
    await waitFor(() => expect(requests).toHaveLength(2));
    expect(router.state.location.search).toBe(
      `?ledger=${ledger.id}&kind=expense`,
    );
    expect(requests[1]!.searchParams.get("kind")).toBe("expense");
    expect(
      screen.queryByText("筛选修改尚未应用，结果仍对应已应用的筛选。"),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("group", { name: "已应用筛选" })).toHaveTextContent(
      "已应用筛选：支出",
    );
    expect(
      screen.queryByRole("row", { name: /^收入，2026-08-16/ }),
    ).not.toBeInTheDocument();
    expect(apply).toHaveFocus();

    await router.navigate(-1);
    await waitFor(() =>
      expect(screen.getByRole("combobox", { name: "类型" })).toHaveValue(""),
    );
    expect(router.state.location.search).toBe(`?ledger=${ledger.id}`);
    expect(screen.getByRole("group", { name: "已应用筛选" })).toHaveTextContent(
      "全部 Transaction，按后端顺序显示。",
    );
    expect(
      await findHistoryRow("income", "2026-08-16", history.items[0]!.id),
    ).toBeVisible();

    await router.navigate(1);
    await waitFor(() =>
      expect(screen.getByRole("combobox", { name: "类型" })).toHaveValue(
        "expense",
      ),
    );
    expect(screen.getByRole("group", { name: "已应用筛选" })).toHaveTextContent(
      "已应用筛选：支出",
    );

    const clear = screen.getByRole("button", { name: "清除" });
    clear.focus();
    await user.click(clear);
    await waitFor(() =>
      expect(router.state.location.search).toBe(`?ledger=${ledger.id}`),
    );
    expect(screen.getByRole("combobox", { name: "类型" })).toHaveValue("");
    expect(clear).toHaveFocus();
    expect(screen.getByRole("group", { name: "已应用筛选" })).toHaveTextContent(
      "全部 Transaction，按后端顺序显示。",
    );
    expect(
      screen.getByRole("button", { name: "记录 Transaction" }),
    ).toBeEnabled();
  });

  it("returns distinct result sets and summaries for two same-name Accounts", async () => {
    const user = userEvent.setup();
    const firstCash = {
      ...accounts[0],
      id: accountId,
      name: "现金",
    };
    const secondCash = {
      ...accounts[0],
      id: duplicateAccountId,
      name: "现金",
    };
    const incomeForFirst = {
      ...history.items[0]!,
      account: {
        id: firstCash.id,
        name: firstCash.name,
        status: firstCash.status,
      },
      id: "aaaaaaa5-aaaa-4aaa-8aaa-aaaaaaaaaaa5",
    };
    const transferIntoSecond = {
      destinationAccount: {
        id: secondCash.id,
        name: secondCash.name,
        status: secondCash.status,
      },
      destinationAmount: { amount: "25.00", currency: "USD" },
      id: "aaaaaaa6-aaaa-4aaa-8aaa-aaaaaaaaaaa6",
      kind: "internalTransfer" as const,
      ledgerId: ledger.id,
      note: "转入同名 Account",
      sourceAccount: {
        id: destinationAccountId,
        name: "储蓄",
        status: "active" as const,
      },
      sourceAmount: { amount: "25.00", currency: "USD" },
      transactionDate: "2026-08-15",
    };
    const requests: URL[] = [];
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([firstCash, secondCash]),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(({ request }) => {
        const url = new URL(request.url);
        requests.push(url);
        const selected = url.searchParams.get("accountId");
        return TransactionHistoryPageResponse.parse({
          items:
            selected === firstCash.id
              ? [incomeForFirst]
              : selected === secondCash.id
                ? [transferIntoSecond]
                : [incomeForFirst, transferIntoSecond],
          nextCursor: null,
        });
      }),
    );
    renderRoute(`/finance/transactions?ledger=${ledger.id}`);
    await findHistoryRow("income", "2026-08-16", incomeForFirst.id);
    const account = screen.getByRole("combobox", { name: "Account" });
    expect(
      within(account).getByRole("option", {
        name: `现金（Account ID ${firstCash.id}）`,
      }),
    ).toBeInTheDocument();
    expect(
      within(account).getByRole("option", {
        name: `现金（Account ID ${secondCash.id}）`,
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "记录 Transaction" }),
    ).toBeEnabled();

    await user.selectOptions(account, firstCash.id);
    await user.click(screen.getByRole("button", { name: "应用" }));
    await waitFor(() => expect(requests).toHaveLength(2));
    expect(requests[1]!.searchParams.get("accountId")).toBe(firstCash.id);
    expect(
      await findHistoryRow("income", "2026-08-16", incomeForFirst.id),
    ).toBeVisible();
    expect(
      screen.queryByRole("row", {
        name: new RegExp(`Transaction ID ${transferIntoSecond.id}$`),
      }),
    ).not.toBeInTheDocument();
    const summary = screen.getByRole("group", { name: "已应用筛选" });
    expect(summary).toHaveAttribute("lang", "zh-CN");
    expect(summary).toHaveTextContent(
      `Account 现金（Account ID ${firstCash.id}）`,
    );
    expect(within(summary).getByText("Account ID")).toHaveAttribute(
      "lang",
      "en",
    );

    await user.selectOptions(account, secondCash.id);
    await user.click(screen.getByRole("button", { name: "应用" }));
    await waitFor(() => expect(requests).toHaveLength(3));
    expect(requests[2]!.searchParams.get("accountId")).toBe(secondCash.id);
    const transfer = await findHistoryRow(
      "internalTransfer",
      "2026-08-15",
      transferIntoSecond.id,
    );
    expect(transfer).toHaveTextContent("转入 现金");
    expect(
      screen.queryByRole("row", {
        name: new RegExp(`Transaction ID ${incomeForFirst.id}$`),
      }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("group", { name: "已应用筛选" })).toHaveTextContent(
      `Account 现金（Account ID ${secondCash.id}）`,
    );
  });

  it("matches either side of an Internal Transfer for the Account filter", async () => {
    const user = userEvent.setup();
    const sourceAccount = {
      ...accounts[0],
      id: accountId,
      name: "转出账户",
    };
    const destinationAccount = {
      ...accounts[0],
      id: duplicateAccountId,
      name: "转入账户",
    };
    const transfer = TransactionHistoryPageResponse.parse({
      items: [
        {
          destinationAccount: {
            id: destinationAccount.id,
            name: destinationAccount.name,
            status: destinationAccount.status,
          },
          destinationAmount: { amount: "88.00", currency: "USD" },
          id: "aaaaaaa7-aaaa-4aaa-8aaa-aaaaaaaaaaa7",
          kind: "internalTransfer",
          ledgerId: ledger.id,
          note: "任一方向均可筛选",
          sourceAccount: {
            id: sourceAccount.id,
            name: sourceAccount.name,
            status: sourceAccount.status,
          },
          sourceAmount: { amount: "88.00", currency: "USD" },
          transactionDate: "2026-08-15",
        },
      ],
      nextCursor: null,
    }).items[0]!;
    const requests: URL[] = [];
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([sourceAccount, destinationAccount]),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(({ request }) => {
        const url = new URL(request.url);
        requests.push(url);
        const selected = url.searchParams.get("accountId");
        return TransactionHistoryPageResponse.parse({
          items:
            selected === sourceAccount.id || selected === destinationAccount.id
              ? [transfer]
              : [],
          nextCursor: null,
        });
      }),
    );
    renderRoute(`/finance/transactions?ledger=${ledger.id}`);
    await screen.findByRole(
      "heading",
      { name: "尚无 Transaction" },
      { timeout: 5_000 },
    );
    const account = screen.getByRole("combobox", { name: "Account" });

    await user.selectOptions(account, sourceAccount.id);
    await user.click(screen.getByRole("button", { name: "应用" }));
    await waitFor(() => expect(requests).toHaveLength(2));
    expect(requests[1]!.searchParams.get("accountId")).toBe(sourceAccount.id);
    expect(
      await findHistoryRow("internalTransfer", "2026-08-15", transfer.id),
    ).toHaveTextContent("转出 转出账户");
    expect(screen.getByRole("group", { name: "已应用筛选" })).toHaveTextContent(
      "Account 转出账户",
    );

    await user.selectOptions(account, destinationAccount.id);
    await user.click(screen.getByRole("button", { name: "应用" }));
    await waitFor(() => expect(requests).toHaveLength(3));
    expect(requests[2]!.searchParams.get("accountId")).toBe(
      destinationAccount.id,
    );
    expect(
      await findHistoryRow("internalTransfer", "2026-08-15", transfer.id),
    ).toHaveTextContent("转入 转入账户");
    expect(screen.getByRole("group", { name: "已应用筛选" })).toHaveTextContent(
      "Account 转入账户",
    );
  });

  it("distinguishes archived, label-colliding, unclassified and unavailable filter resources", async () => {
    const user = userEvent.setup();
    const archivedCash = {
      ...accounts[0],
      id: accountId,
      name: "现金",
      status: "archived" as const,
    };
    const activeCollidingCash = {
      ...accounts[0],
      id: duplicateAccountId,
      name: "现金（已归档）",
      status: "active" as const,
    };
    const namedUnclassified = {
      id: categoryId,
      name: "未分类",
      status: "active" as const,
    };
    const duplicateUnclassified = {
      id: "88888888-8888-4888-8888-888888888890",
      name: "未分类",
      status: "active" as const,
    };
    const archivedSubscription = {
      id: activeCategoryId,
      name: "订阅",
      status: "archived" as const,
    };
    const activeCollidingSubscription = {
      id: duplicateCategoryId,
      name: "订阅（已归档）",
      status: "active" as const,
    };
    const missingAccountId = "22222222-2222-4222-8222-222222222299";
    const missingCategoryId = "77777777-7777-4777-8777-777777777799";
    const requests: URL[] = [];
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([archivedCash, activeCollidingCash]),
      getListFinanceCategoriesMockHandler([
        namedUnclassified,
        duplicateUnclassified,
        archivedSubscription,
        activeCollidingSubscription,
      ]),
      getListFinanceCurrenciesMockHandler([...currencies]),
      getListFinanceTransactionsMockHandler(({ request }) => {
        requests.push(new URL(request.url));
        return { items: [], nextCursor: null };
      }),
    );
    renderRoute(
      `/finance/transactions?ledger=${ledger.id}&account_id=${missingAccountId}&category_id=${missingCategoryId}`,
    );
    await screen.findByRole(
      "heading",
      { name: "没有匹配的 Transaction" },
      { timeout: 5_000 },
    );

    const account = screen.getByRole("combobox", { name: "Account" });
    expect(account).toHaveValue(missingAccountId);
    expect(
      within(account).getByRole("option", {
        name: `所选 Account 不可用（Account ID ${missingAccountId}）`,
      }),
    ).toBeInTheDocument();
    expect(
      within(account).getByRole("option", {
        name: `现金（已归档）（Account ID ${archivedCash.id}）`,
      }),
    ).toBeInTheDocument();
    expect(
      within(account).getByRole("option", {
        name: `现金（已归档）（启用）（Account ID ${activeCollidingCash.id}）`,
      }),
    ).toBeInTheDocument();

    const category = screen.getByRole("combobox", { name: "Category" });
    expect(category).toHaveValue(`category:${missingCategoryId}`);
    expect(
      within(category).getByRole("option", {
        name: `所选 Category 不可用（Category ID ${missingCategoryId}）`,
      }),
    ).toBeInTheDocument();
    expect(
      within(category).getByRole("option", {
        name: `未分类（Category ID ${namedUnclassified.id}）`,
      }),
    ).toBeInTheDocument();
    expect(
      within(category).getByRole("option", {
        name: `未分类（Category ID ${duplicateUnclassified.id}）`,
      }),
    ).toBeInTheDocument();
    expect(
      within(category).getByRole("option", {
        name: `订阅（已归档）（Category ID ${archivedSubscription.id}）`,
      }),
    ).toBeInTheDocument();
    expect(
      within(category).getByRole("option", {
        name: `订阅（已归档）（启用）（Category ID ${activeCollidingSubscription.id}）`,
      }),
    ).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "已应用筛选" })).toHaveTextContent(
      `所选 Account 不可用（Account ID ${missingAccountId}） · 所选 Category 不可用（Category ID ${missingCategoryId}）`,
    );

    await user.selectOptions(account, archivedCash.id);
    await user.selectOptions(category, `category:${namedUnclassified.id}`);
    await user.click(screen.getByRole("button", { name: "应用" }));
    await waitFor(() => expect(requests).toHaveLength(2));
    expect(requests[1]!.searchParams.get("accountId")).toBe(archivedCash.id);
    expect(requests[1]!.searchParams.get("categoryId")).toBe(
      namedUnclassified.id,
    );
    expect(screen.getByRole("group", { name: "已应用筛选" })).toHaveTextContent(
      `Account 现金（已归档）（Account ID ${archivedCash.id}） · Category 未分类（Category ID ${namedUnclassified.id}）`,
    );
  });

  it("keeps inclusive dates and resets pagination when applied filters change", async () => {
    const user = userEvent.setup();
    const requests: URL[] = [];
    const firstPage = {
      items: [history.items[0]!],
      nextCursor: "old-page",
    };
    const secondPage = {
      items: [history.items[3]!],
      nextCursor: null,
    };
    const filteredPage = {
      items: [history.items[1]!],
      nextCursor: null,
    };
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([]),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceTransactionsMockHandler(({ request }) => {
        const url = new URL(request.url);
        requests.push(url);
        if (url.searchParams.has("fromDate")) return filteredPage;
        if (url.searchParams.has("cursor")) return secondPage;
        return firstPage;
      }),
    );
    renderRoute(`/finance/transactions?ledger=${ledger.id}`);
    await findHistoryRow("income", "2026-08-16", history.items[0]!.id);
    await user.click(screen.getByRole("button", { name: "加载更多" }));
    await findHistoryRow(
      "balanceAdjustment",
      "2026-08-14",
      history.items[3]!.id,
    );
    expect(requests).toHaveLength(2);

    await user.type(screen.getByLabelText("起始日期"), "2026-08-16");
    await user.type(screen.getByLabelText("结束日期"), "2026-08-16");
    await user.click(screen.getByRole("button", { name: "应用" }));
    await waitFor(() => expect(requests).toHaveLength(3));
    const appliedRequest = requests[2]!;
    expect(appliedRequest.searchParams.get("fromDate")).toBe("2026-08-16");
    expect(appliedRequest.searchParams.get("toDate")).toBe("2026-08-16");
    expect(appliedRequest.searchParams.has("cursor")).toBe(false);
    expect(
      await findHistoryRow("expense", "2026-08-16", history.items[1]!.id),
    ).toBeVisible();
    expect(
      screen.queryByRole("row", {
        name: new RegExp(`Transaction ID ${history.items[3]!.id}$`),
      }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("group", { name: "已应用筛选" })).toHaveTextContent(
      "已应用筛选：从 2026-08-16 · 至 2026-08-16",
    );
  });

  it("starts a separate Ledger result set while preserving only portable filters", async () => {
    const user = userEvent.setup();
    const requests: Array<{ ledgerId: string; search: string }> = [];
    server.use(
      getListFinanceLedgersMockHandler([ledger, teamLedger]),
      getListFinanceAccountsMockHandler([]),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceTransactionsMockHandler(({ request, params }) => {
        requests.push({
          ledgerId: String(params.ledgerId),
          search: new URL(request.url).search,
        });
        return { items: [], nextCursor: null };
      }),
    );
    const { router } = renderRoute(
      `/finance/transactions?ledger=${ledger.id}&month=2026-08&date=2026-08-16&from=2026-08-01&kind=expense&uncategorized=true&account_id=${accountId}`,
    );

    await screen.findByRole(
      "heading",
      { name: "没有匹配的 Transaction" },
      { timeout: 5_000 },
    );
    await user.click(screen.getByRole("button", { name: "Personal" }));
    await user.click(
      await screen.findByRole("menuitem", { name: "Team fund" }),
    );

    await waitFor(() => expect(requests).toHaveLength(2));
    expect(requests[0]!.ledgerId).toBe(ledger.id);
    expect(requests[0]!.search).toContain(`accountId=${accountId}`);
    expect(requests[1]).toEqual({
      ledgerId: teamLedger.id,
      search:
        "?fromDate=2026-08-01&kind=expense&uncategorized=true&pageSize=50",
    });
    expect(router.state.location.search).toBe(
      `?ledger=${teamLedger.id}&month=2026-08&date=2026-08-16&from=2026-08-01&kind=expense&uncategorized=true`,
    );
    expect(screen.getByLabelText("起始日期")).toHaveValue("2026-08-01");
    expect(screen.getByRole("combobox", { name: "Account" })).toHaveValue("");
    expect(screen.getByRole("combobox", { name: "类型" })).toHaveValue(
      "expense",
    );
    expect(screen.getByRole("combobox", { name: "Category" })).toHaveValue(
      "uncategorized",
    );
    expect(screen.getByRole("group", { name: "已应用筛选" })).toHaveTextContent(
      "已应用筛选：从 2026-08-01 · 支出 · Category 未分类",
    );
  });
});
