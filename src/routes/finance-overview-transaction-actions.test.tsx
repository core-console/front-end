import {
  adjustmentCreateHandler,
  type AdjustmentFixtureResult,
} from "@/test/adjustment-handlers";
import { transactionCreateHandler } from "@/test/transaction-handlers";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw/http";
import { describe, expect, it } from "vitest";

import { getListFinanceAccountsQueryKey } from "@/api/generated/core-console";
import {
  getGetFinanceOverviewMockHandler,
  getListFinanceAccountsMockHandler,
  getListFinanceAccountsMockHandler503,
  getListFinanceCategoriesMockHandler,
  getListFinanceCategoriesMockHandler503,
  getListFinanceCurrenciesMockHandler,
  getListFinanceTransactionsMockHandler,
} from "@/api/generated/core-console.msw";
import type {
  BalanceAdjustmentContextResponse,
  TransactionHistoryPageResponse,
} from "@/api/generated/schemas";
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

  it("keeps the open transfer dialog through an Accounts refetch failure and retries only Accounts", async () => {
    const user = userEvent.setup();
    const first = { ...overview.accounts[0]!, status: "active" as const };
    const second = {
      ...first,
      id: "22222222-2222-4222-8222-222222222222",
      name: "Cash",
    };
    server.use(
      getGetFinanceOverviewMockHandler({
        ...overview,
        accounts: [first, second],
      }),
      getListFinanceAccountsMockHandler([first, second]),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([{ code: "CNY", minorUnit: 2 }]),
      getListFinanceTransactionsMockHandler({ items: [], nextCursor: null }),
    );
    const { queryClient } = renderRoute(
      `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-17`,
    );
    const menu = await screen.findByRole("button", {
      name: "其他 Transaction 操作",
    });
    await waitFor(() => expect(menu).toBeEnabled());
    await user.click(menu);
    await user.click(
      await screen.findByRole("menuitem", { name: "Internal Transfer" }),
    );
    const dialog = screen.getByRole("dialog", {
      name: "记录 Internal Transfer",
    });
    await user.selectOptions(
      within(dialog).getByRole("combobox", { name: "转入 Account" }),
      second.id,
    );
    await user.type(
      within(dialog).getByRole("textbox", { name: "金额" }),
      "25.00",
    );
    await user.type(
      within(dialog).getByRole("textbox", { name: "备注" }),
      "Keep Overview transfer draft",
    );
    server.use(getListFinanceAccountsMockHandler503());
    await queryClient.invalidateQueries({
      queryKey: getListFinanceAccountsQueryKey(ledger.id),
    });
    const retry = await within(dialog).findByRole("button", {
      name: "重试加载Account",
    });
    expect(
      within(dialog).getByRole("button", { name: "记录 Internal Transfer" }),
    ).toBeDisabled();
    expect(
      within(dialog).getByRole("combobox", { name: "转出 Account" }),
    ).toHaveValue(first.id);
    expect(
      within(dialog).getByRole("combobox", { name: "转入 Account" }),
    ).toHaveValue(second.id);
    expect(within(dialog).getByRole("textbox", { name: "金额" })).toHaveValue(
      "25.00",
    );
    expect(within(dialog).getByRole("textbox", { name: "备注" })).toHaveValue(
      "Keep Overview transfer draft",
    );
    server.use(getListFinanceAccountsMockHandler([first, second]));
    await user.click(retry);
    await waitFor(() =>
      expect(
        within(dialog).getByRole("button", { name: "记录 Internal Transfer" }),
      ).toBeEnabled(),
    );
    expect(within(dialog).getByRole("textbox", { name: "备注" })).toHaveValue(
      "Keep Overview transfer draft",
    );
  });

  it("starts secondary dialogs on the selected date and restores their menu invoker on cancellation", async () => {
    const user = userEvent.setup();
    const first = { ...overview.accounts[0]!, status: "active" as const };
    const second = {
      ...first,
      id: "22222222-2222-4222-8222-222222222222",
      name: "Cash",
    };
    server.use(
      getGetFinanceOverviewMockHandler(overview),
      getListFinanceAccountsMockHandler([first, second]),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([{ code: "CNY", minorUnit: 2 }]),
      getListFinanceTransactionsMockHandler({ items: [], nextCursor: null }),
    );
    renderRoute(
      `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-17`,
    );
    const menu = await screen.findByRole("button", {
      name: "其他 Transaction 操作",
    });
    await waitFor(() => expect(menu).toBeEnabled());
    await user.click(menu);
    await user.click(
      await screen.findByRole("menuitem", { name: "Internal Transfer" }),
    );
    const transfer = screen.getByRole("dialog", {
      name: "记录 Internal Transfer",
    });
    expect(within(transfer).getByLabelText("Transaction 日期")).toHaveValue(
      "2026-08-17",
    );
    await user.click(within(transfer).getByRole("button", { name: "取消" }));
    await waitFor(() => expect(menu).toHaveFocus());
    await user.click(
      await screen.findByRole("button", { name: "其他 Transaction 操作" }),
    );
    await user.click(
      await screen.findByRole("menuitem", { name: "Balance Adjustment" }),
    );
    const adjustment = screen.getByRole("dialog", {
      name: /Balance Adjustment/i,
    });
    expect(within(adjustment).getByLabelText("Transaction 日期")).toHaveValue(
      "2026-08-17",
    );
    await user.click(within(adjustment).getByRole("button", { name: "取消" }));
    await waitFor(() => expect(menu).toHaveFocus());
  });

  it("keeps counts authoritative for no-change Adjustment and suppresses them for a created Adjustment", async () => {
    const user = userEvent.setup();
    const account = { ...overview.accounts[0]!, status: "active" as const };
    const adjustment = {
      ...dayTransactions[3],
      account: {
        id: account.id,
        name: account.name,
        status: "active" as const,
      },
      correctionDelta: { amount: "5.00", currency: "CNY" },
      transactionDate: "2026-08-17",
    } satisfies TransactionHistoryPageResponse["items"][number];
    let created = false;
    let requests = 0;
    let releaseRefresh!: () => void;
    const deferred = new Promise<void>((resolve) => {
      releaseRefresh = resolve;
    });
    server.use(
      getListFinanceAccountsMockHandler([account]),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([{ code: "CNY", minorUnit: 2 }]),
      getListFinanceTransactionsMockHandler(() => ({
        items: created ? [adjustment] : [],
        nextCursor: null,
      })),
      http.get("*/api/finance/ledgers/:ledgerId/overview", async () => {
        requests += 1;
        if (requests > 1) await deferred;
        return HttpResponse.json({
          ...overview,
          accounts: [account],
          days: created
            ? [
                {
                  ...overview.days[0]!,
                  date: "2026-08-17",
                  transactionCountByKind: {
                    balanceAdjustment: 1,
                    expense: 0,
                    income: 0,
                    internalTransfer: 0,
                  },
                },
              ]
            : [],
        });
      }),
      http.get(
        "*/api/finance/ledgers/:ledgerId/accounts/:accountId/balance-adjustment-context",
        ({ request }) =>
          HttpResponse.json({
            account: { id: account.id, name: account.name, status: "active" },
            accountNature: "asset",
            derivedComparisonBalance: { amount: "20.00", currency: "CNY" },
            transactionDate:
              new URL(request.url).searchParams.get("transactionDate") ?? "",
          } satisfies BalanceAdjustmentContextResponse),
      ),
      adjustmentCreateHandler(async ({ request }) => {
        const body = (await request.json()) as {
          targetBalance: { amount: string };
        };
        if (body.targetBalance.amount === "20.00")
          return HttpResponse.json({
            outcome: "noChange",
            transaction: null,
          } satisfies AdjustmentFixtureResult);
        created = true;
        return HttpResponse.json({
          outcome: "created",
          transaction: adjustment,
        } satisfies AdjustmentFixtureResult);
      }),
    );
    renderRoute(
      `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-17`,
    );
    const openAdjustment = async () => {
      const menu = await screen.findByRole("button", {
        name: "其他 Transaction 操作",
      });
      await waitFor(() => expect(menu).toBeEnabled());
      await user.click(menu);
      await user.click(
        await screen.findByRole("menuitem", { name: "Balance Adjustment" }),
      );
      const dialog = screen.getByRole("dialog", {
        name: "记录 Balance Adjustment",
      });
      await within(dialog).findByText("20.00 CNY");
      return dialog;
    };
    let dialog = await openAdjustment();
    await user.type(
      within(dialog).getByRole("textbox", { name: "目标余额" }),
      "20.00",
    );
    await user.click(
      within(dialog).getByRole("button", { name: "记录 Balance Adjustment" }),
    );
    const announcement = await screen.findByRole("status", {
      name: "Finance Overview 状态通知",
    });
    await waitFor(() =>
      expect(announcement).toHaveTextContent(
        "余额已与目标一致，未创建 Balance Adjustment。",
      ),
    );
    expect(announcement).not.toHaveTextContent("已记录");
    expect(announcement).not.toHaveTextContent("Transaction");
    expect(announcement).toHaveAttribute("lang", "zh-CN");
    expect(
      within(announcement).getByText("Balance Adjustment"),
    ).toHaveAttribute("lang", "en");
    expect(requests).toBe(1);
    expect(
      screen.getByRole("button", { name: /2026-08-17.*无 Transaction/ }),
    ).toBeVisible();

    dialog = await openAdjustment();
    await user.type(
      within(dialog).getByRole("textbox", { name: "目标余额" }),
      "25.00",
    );
    await user.click(
      within(dialog).getByRole("button", { name: "记录 Balance Adjustment" }),
    );
    await waitFor(() =>
      expect(announcement).toHaveTextContent("已记录 Balance Adjustment。"),
    );
    await waitFor(() => expect(requests).toBe(2));
    expect(
      screen.getByRole("button", { name: /2026-08-17.*正在更新活动/ }),
    ).toBeVisible();
    expect(screen.getByRole("region", { name: "当日明细" })).toHaveTextContent(
      "正在更新当日 Transaction 计数…",
    );
    releaseRefresh();
    expect(
      await screen.findByRole("button", {
        name: /2026-08-17.*1 笔 Transaction.*Balance Adjustment/,
      }),
    ).toBeVisible();
  });

  it("explains why Internal Transfer is unavailable without a same-currency Account pair", async () => {
    const user = userEvent.setup();
    const first = { ...overview.accounts[0]!, status: "active" as const };
    const second = {
      ...first,
      id: "22222222-2222-4222-8222-222222222222",
      name: "USD Cash",
      currency: "USD" as const,
      currentBalance: { amount: "0.00", currency: "USD" as const },
      openingBalance: { amount: "0.00", currency: "USD" as const },
    };
    server.use(
      getGetFinanceOverviewMockHandler({
        ...overview,
        accounts: [first, second],
      }),
      getListFinanceAccountsMockHandler([first, second]),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([
        { code: "CNY", minorUnit: 2 },
        { code: "USD", minorUnit: 2 },
      ]),
      getListFinanceTransactionsMockHandler({ items: [], nextCursor: null }),
    );
    renderRoute(
      `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-17`,
    );
    const menu = await screen.findByRole("button", {
      name: "其他 Transaction 操作",
    });
    await waitFor(() => expect(menu).toBeEnabled());
    await user.click(menu);
    expect(
      await screen.findByRole("menuitem", { name: "Internal Transfer" }),
    ).toHaveAttribute("aria-disabled", "true");
    expect(
      screen.getByText(/两个不同的启用 Account，且币种相同/),
    ).toBeVisible();
    expect(
      screen.getByRole("link", {
        name: "管理用于 Internal Transfer 的 Accounts",
      }),
    ).toHaveAttribute(
      "href",
      `/finance/accounts?ledger=${ledger.id}&month=2026-08&date=2026-08-17`,
    );
  });

  it("keeps Internal Transfer available when only Categories fail to load", async () => {
    const user = userEvent.setup();
    const source = { ...overview.accounts[0]!, status: "active" as const };
    const destination = {
      ...source,
      id: "22222222-2222-4222-8222-222222222222",
      name: "Cash",
    };
    const transfer = {
      destinationAccount: {
        id: destination.id,
        name: destination.name,
        status: "active" as const,
      },
      destinationAmount: { amount: "25.00", currency: "CNY" as const },
      id: "99999999-9999-4999-8999-999999999997",
      kind: "internalTransfer",
      ledgerId: ledger.id,
      note: "Category-independent transfer",
      sourceAccount: {
        id: source.id,
        name: source.name,
        status: "active" as const,
      },
      sourceAmount: { amount: "25.00", currency: "CNY" as const },
      transactionDate: "2026-08-17",
    } satisfies TransactionHistoryPageResponse["items"][number];
    let submittedBody: unknown;
    server.use(
      getGetFinanceOverviewMockHandler({
        ...overview,
        accounts: [source, destination],
      }),
      getListFinanceAccountsMockHandler([source, destination]),
      getListFinanceCategoriesMockHandler503(),
      getListFinanceCurrenciesMockHandler([{ code: "CNY", minorUnit: 2 }]),
      getListFinanceTransactionsMockHandler({ items: [], nextCursor: null }),
      transactionCreateHandler(async ({ request }) => {
        submittedBody = await request.json();
        return HttpResponse.json(transfer, { status: 201 });
      }),
    );
    renderRoute(
      `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-17`,
    );
    expect(
      await screen.findByText("无法加载快速记账所需数据，请重试。"),
    ).toBeVisible();
    const menu = screen.getByRole("button", { name: "其他 Transaction 操作" });
    await waitFor(() => expect(menu).toBeEnabled());
    await user.click(menu);
    const transferItem = await screen.findByRole("menuitem", {
      name: "Internal Transfer",
    });
    expect(transferItem).not.toHaveAttribute("aria-disabled", "true");
    await user.click(transferItem);
    const dialog = await screen.findByRole("dialog", {
      name: "记录 Internal Transfer",
    });
    await user.selectOptions(
      within(dialog).getByRole("combobox", { name: "转入 Account" }),
      destination.id,
    );
    await user.type(
      within(dialog).getByRole("textbox", { name: "金额" }),
      "25.00",
    );
    await user.type(
      within(dialog).getByRole("textbox", { name: "备注" }),
      "Category-independent transfer",
    );
    await user.click(
      within(dialog).getByRole("button", { name: "记录 Internal Transfer" }),
    );
    await waitFor(() =>
      expect(submittedBody).toEqual({
        amount: { amount: "25.00", currency: "CNY" },
        destinationAccountId: destination.id,
        kind: "internalTransfer",
        note: "Category-independent transfer",
        sourceAccountId: source.id,
        transactionDate: "2026-08-17",
      }),
    );
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "记录 Internal Transfer" }),
      ).not.toBeInTheDocument(),
    );
    expect(
      screen.getByText("无法加载快速记账所需数据，请重试。"),
    ).toBeVisible();
  });

  it("auto-recovers a failed transfer conflict refresh from Overview and allows explicit replacement", async () => {
    const user = userEvent.setup();
    const source = {
      ...overview.accounts[0]!,
      name: "Cash",
      status: "active" as const,
    };
    const destination = {
      ...source,
      id: "22222222-2222-4222-8222-222222222222",
      name: "Savings",
    };
    const alternateDestination = {
      ...source,
      id: "22222222-2222-4222-8222-222222222223",
      name: "Reserve",
    };
    let mode: "initial" | "failRefresh" | "archivedDestination" = "initial";
    let postRequests = 0;
    let submittedBody: unknown;
    const transfer = {
      destinationAccount: {
        id: alternateDestination.id,
        name: alternateDestination.name,
        status: "active" as const,
      },
      destinationAmount: { amount: "25.00", currency: "CNY" as const },
      id: "99999999-9999-4999-8999-999999999987",
      kind: "internalTransfer",
      ledgerId: ledger.id,
      note: "Overview auto recovery draft",
      sourceAccount: {
        id: source.id,
        name: source.name,
        status: "active" as const,
      },
      sourceAmount: { amount: "25.00", currency: "CNY" as const },
      transactionDate: "2026-08-17",
    } satisfies TransactionHistoryPageResponse["items"][number];
    server.use(
      getGetFinanceOverviewMockHandler({
        ...overview,
        accounts: [source, destination, alternateDestination],
      }),
      http.get("*/api/finance/ledgers/:ledgerId/accounts", () => {
        if (mode === "failRefresh")
          return HttpResponse.json({ detail: "Unavailable" }, { status: 503 });
        return HttpResponse.json(
          mode === "archivedDestination"
            ? [
                source,
                { ...destination, status: "archived" as const },
                alternateDestination,
              ]
            : [source, destination, alternateDestination],
        );
      }),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([{ code: "CNY", minorUnit: 2 }]),
      getListFinanceTransactionsMockHandler({ items: [], nextCursor: null }),
      transactionCreateHandler(async ({ request }) => {
        postRequests += 1;
        if (postRequests === 1) {
          mode = "failRefresh";
          return HttpResponse.json(
            {
              type: "about:blank",
              title: "Conflict",
              status: 409,
              code: "finance_account_archived",
              detail: "Account is archived.",
            },
            { status: 409 },
          );
        }
        submittedBody = await request.json();
        return HttpResponse.json(transfer, { status: 201 });
      }),
    );
    renderRoute(
      `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-17`,
    );
    const menu = await screen.findByRole("button", {
      name: "其他 Transaction 操作",
    });
    await waitFor(() => expect(menu).toBeEnabled());
    await user.click(menu);
    await user.click(
      await screen.findByRole("menuitem", { name: "Internal Transfer" }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "记录 Internal Transfer",
    });
    const destinationChoice = within(dialog).getByRole("combobox", {
      name: "转入 Account",
    });
    await user.selectOptions(destinationChoice, destination.id);
    await user.type(
      within(dialog).getByRole("textbox", { name: "金额" }),
      "25.00",
    );
    await user.type(
      within(dialog).getByRole("textbox", { name: "备注" }),
      "Overview auto recovery draft",
    );
    const submit = within(dialog).getByRole("button", {
      name: "记录 Internal Transfer",
    });
    await user.click(submit);
    await within(dialog).findByRole("button", { name: "重试加载Account" });

    mode = "archivedDestination";
    expect(postRequests).toBe(1);
    act(() => window.dispatchEvent(new Event("visibilitychange")));
    const message =
      "所选转入 Account Savings（已归档） 已不可用。请选择其他兼容的启用转入 Account；其他输入已保留。";
    await waitFor(() =>
      expect(destinationChoice).toHaveAccessibleErrorMessage(message),
    );
    await waitFor(() => expect(destinationChoice).toHaveFocus());
    expect(destinationChoice).toHaveValue(destination.id);
    expect(
      within(destinationChoice).getByRole("option", {
        name: `Savings（已归档）（Account ID ${destination.id}）（不可用）`,
      }),
    ).toBeDisabled();
    expect(submit).toBeEnabled();
    await user.click(submit);
    expect(postRequests).toBe(1);
    await user.selectOptions(destinationChoice, alternateDestination.id);
    await waitFor(() =>
      expect(destinationChoice).not.toHaveAttribute("aria-invalid", "true"),
    );
    await user.click(submit);
    await waitFor(() =>
      expect(submittedBody).toEqual({
        amount: { amount: "25.00", currency: "CNY" },
        destinationAccountId: alternateDestination.id,
        kind: "internalTransfer",
        note: "Overview auto recovery draft",
        sourceAccountId: source.id,
        transactionDate: "2026-08-17",
      }),
    );
    expect(postRequests).toBe(2);
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "记录 Internal Transfer" }),
      ).not.toBeInTheDocument(),
    );
  });

  it("announces a recorded Internal Transfer with a localized catalog message", async () => {
    const user = userEvent.setup();
    const source = {
      ...overview.accounts[0]!,
      status: "active" as const,
      currentBalance: { amount: "20.00", currency: "CNY" as const },
    };
    const destination = {
      ...source,
      id: "22222222-2222-4222-8222-222222222222",
      name: "Cash",
      currentBalance: { amount: "5.00", currency: "CNY" as const },
    };
    const transfer = {
      destinationAccount: {
        id: destination.id,
        name: destination.name,
        status: "active" as const,
      },
      destinationAmount: { amount: "25.00", currency: "CNY" as const },
      id: "99999999-9999-4999-8999-999999999998",
      kind: "internalTransfer",
      ledgerId: ledger.id,
      note: null,
      sourceAccount: {
        id: source.id,
        name: source.name,
        status: "active" as const,
      },
      sourceAmount: { amount: "25.00", currency: "CNY" as const },
      transactionDate: "2026-08-17",
    } satisfies TransactionHistoryPageResponse["items"][number];
    server.use(
      getGetFinanceOverviewMockHandler({
        ...overview,
        accounts: [source, destination],
      }),
      getListFinanceAccountsMockHandler([source, destination]),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([{ code: "CNY", minorUnit: 2 }]),
      getListFinanceTransactionsMockHandler({ items: [], nextCursor: null }),
      transactionCreateHandler(() =>
        HttpResponse.json(transfer, { status: 201 }),
      ),
    );
    renderRoute(
      `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-17`,
    );
    const menu = await screen.findByRole("button", {
      name: "其他 Transaction 操作",
    });
    await waitFor(() => expect(menu).toBeEnabled());
    await user.click(menu);
    await user.click(
      await screen.findByRole("menuitem", { name: "Internal Transfer" }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "记录 Internal Transfer",
    });
    expect(within(dialog).getByLabelText("Transaction 日期")).toHaveValue(
      "2026-08-17",
    );
    await user.selectOptions(
      within(dialog).getByRole("combobox", { name: "转入 Account" }),
      destination.id,
    );
    await user.type(
      within(dialog).getByRole("textbox", { name: "金额" }),
      "25.00",
    );
    await user.click(
      within(dialog).getByRole("button", { name: "记录 Internal Transfer" }),
    );
    const announcement = await screen.findByRole("status", {
      name: "Finance Overview 状态通知",
    });
    await waitFor(() =>
      expect(announcement).toHaveTextContent("已记录 Internal Transfer。"),
    );
    expect(announcement).toHaveAttribute("lang", "zh-CN");
    expect(within(announcement).getByText("Internal Transfer")).toHaveAttribute(
      "lang",
      "en",
    );
  });
});
