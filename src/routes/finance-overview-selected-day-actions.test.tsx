import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw/http";
import { describe, expect, it } from "vitest";

import {
  getGetFinanceOverviewMockHandler,
  getGetFinanceTransactionMockHandler,
  getListFinanceAccountsMockHandler,
  getListFinanceCategoriesMockHandler,
  getListFinanceCurrenciesMockHandler,
  getListFinanceTransactionsMockHandler,
} from "@/api/generated/core-console.msw";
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

  it.each(["mouse", "keyboard"] as const)(
    "deletes selected-day activity with %s activation and restores stable destination focus",
    async (activation) => {
      const user = userEvent.setup();
      let deleted = false;
      let deletes = 0;
      let releaseDelete!: () => void;
      const deleteResponse = new Promise<void>((resolve) => {
        releaseDelete = resolve;
      });
      server.use(
        getGetFinanceOverviewMockHandler(() => ({
          ...overview,
          days: deleted ? [] : overview.days,
        })),
        getListFinanceTransactionsMockHandler(() => ({
          items: deleted ? [] : [dayTransactions[0]],
          nextCursor: null,
        })),
        http.delete(
          "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
          async () => {
            deletes += 1;
            await deleteResponse;
            deleted = true;
            return new HttpResponse(null, { status: 204 });
          },
        ),
      );
      const { router } = renderRoute(
        `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-16`,
      );
      const action = await screen.findByRole(
        "button",
        { name: /删除：收入.*aaaaaaa1/ },
        { timeout: 5_000 },
      );
      const heading = screen.getByRole("heading", {
        level: 1,
        name: "Overview",
      });
      if (activation === "keyboard") {
        action.focus();
        await user.keyboard("{Enter}");
      } else await user.click(action);
      const dialog = screen.getByRole("alertdialog", {
        name: "删除 Transaction？",
      });
      await waitFor(() =>
        expect(
          within(dialog).getByRole("button", { name: "取消" }),
        ).toHaveFocus(),
      );
      const confirm = within(dialog).getByRole("button", {
        name: "删除 Transaction",
      });
      if (activation === "keyboard") {
        await user.tab();
        expect(confirm).toHaveFocus();
        await user.keyboard("{Enter}");
      } else await user.click(confirm);
      await waitFor(() => expect(deletes).toBe(1));
      expect(action).toBeInTheDocument();
      expect(heading).not.toHaveFocus();
      releaseDelete();
      const announcement = await screen.findByText(/已删除/);
      const liveRegion = announcement.closest<HTMLElement>(
        "[aria-live='polite']",
      );
      expect(liveRegion).toHaveTextContent("已删除 Transaction。");
      expect(liveRegion).toHaveAttribute("aria-live", "polite");
      expect(liveRegion).toHaveAttribute("lang", "zh-CN");
      expect(within(liveRegion!).getByText("Transaction")).toHaveAttribute(
        "lang",
        "en",
      );
      expect(await screen.findByText(/此日期没有/)).toBeVisible();
      expect(action).not.toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: /删除：收入.*aaaaaaa1/ }),
      ).not.toBeInTheDocument();
      await waitFor(() => expect(heading).toHaveFocus());
      expect(heading.isConnected).toBe(true);
      expect(heading).not.toHaveAttribute("aria-disabled", "true");
      expect(document.body).not.toHaveFocus();
      expect(router.state.location.pathname).toBe("/finance/overview");
      expect(router.state.location.search).toBe(
        `?ledger=${ledger.id}&month=2026-08&date=2026-08-16`,
      );
    },
  );

  it("restores focus to the selected-day Delete action when its confirmation is cancelled", async () => {
    const user = userEvent.setup();
    server.use(
      getGetFinanceOverviewMockHandler(overview),
      getListFinanceTransactionsMockHandler({
        items: [dayTransactions[0]],
        nextCursor: null,
      }),
    );
    renderRoute(
      `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-16`,
    );
    const remove = await screen.findByRole("button", {
      name: /删除：收入.*aaaaaaa1/,
    });
    await user.click(remove);
    const dialog = await screen.findByRole("alertdialog", {
      name: "删除 Transaction？",
    });
    await waitFor(() =>
      expect(
        within(dialog).getByRole("button", { name: "取消" }),
      ).toHaveFocus(),
    );
    await user.click(within(dialog).getByRole("button", { name: "取消" }));
    await waitFor(() => expect(remove).toHaveFocus());
    expect(
      screen.queryByRole("alertdialog", { name: "删除 Transaction？" }),
    ).not.toBeInTheDocument();
  });

  it("restores focus to the selected-day Edit action when its dialog is cancelled", async () => {
    const user = userEvent.setup();
    const account = { ...overview.accounts[0]!, status: "active" as const };
    const original = {
      ...dayTransactions[0],
      account: {
        id: account.id,
        name: account.name,
        status: "active" as const,
      },
      categoryAllocations: [
        { amount: dayTransactions[0].economicAmount, category: null },
      ],
    };
    server.use(
      getGetFinanceOverviewMockHandler({ ...overview, accounts: [account] }),
      getListFinanceAccountsMockHandler([account]),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([{ code: "CNY", minorUnit: 2 }]),
      getListFinanceTransactionsMockHandler({
        items: [original],
        nextCursor: null,
      }),
      getGetFinanceTransactionMockHandler(original),
    );
    renderRoute(
      `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-16`,
    );
    const edit = await screen.findByRole("button", {
      name: /编辑：收入.*aaaaaaa1/,
    });
    await user.click(edit);
    const dialog = await screen.findByRole("dialog", { name: "编辑收入" });
    await user.click(within(dialog).getByRole("button", { name: "取消" }));
    await waitFor(() => expect(edit).toHaveFocus());
    expect(
      screen.queryByRole("dialog", { name: "编辑收入" }),
    ).not.toBeInTheDocument();
  });

  it("suppresses cached Calendar counts after direct Delete until Overview confirms the removal", async () => {
    const user = userEvent.setup();
    let deleted = false;
    let requests = 0;
    let releaseRefresh!: () => void;
    const deferred = new Promise<void>((resolve) => {
      releaseRefresh = resolve;
    });
    server.use(
      getListFinanceTransactionsMockHandler(() => ({
        items: deleted ? [] : [dayTransactions[0]],
        nextCursor: null,
      })),
      http.get("*/api/finance/ledgers/:ledgerId/overview", async () => {
        requests += 1;
        if (requests > 1) await deferred;
        return HttpResponse.json({
          ...overview,
          days: deleted ? [] : overview.days,
        });
      }),
      http.delete(
        "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
        () => {
          deleted = true;
          return new HttpResponse(null, { status: 204 });
        },
      ),
    );
    renderRoute(
      `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-16`,
    );
    await screen.findByRole("button", { name: /2026-08-16.*1 笔 Transaction/ });
    await user.click(
      await screen.findByRole("button", { name: /删除：收入.*aaaaaaa1/ }),
    );
    const dialog = await screen.findByRole("alertdialog", {
      name: "删除 Transaction？",
    });
    await user.click(
      within(dialog).getByRole("button", { name: "删除 Transaction" }),
    );
    await waitFor(() => expect(requests).toBe(2));
    expect(
      screen.getByRole("button", { name: /2026-08-16.*正在更新活动/ }),
    ).toBeVisible();
    expect(screen.getByRole("region", { name: "当日明细" })).toHaveTextContent(
      "正在更新当日 Transaction 计数…",
    );
    releaseRefresh();
    expect(
      await screen.findByRole("button", {
        name: /2026-08-16.*无 Transaction/,
      }),
    ).toBeVisible();
  });

  it("localizes selected-day deletion facts and restores focus when cancelled with Escape", async () => {
    const user = userEvent.setup();
    const transaction = dayTransactions[0]!;
    let deletes = 0;
    server.use(
      getGetFinanceOverviewMockHandler(overview),
      getListFinanceAccountsMockHandler([...overview.accounts]),
      getListFinanceTransactionsMockHandler({
        items: [transaction],
        nextCursor: null,
      }),
      http.delete(
        "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
        () => {
          deletes += 1;
          return new HttpResponse(null, { status: 204 });
        },
      ),
    );
    renderRoute(
      `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-16`,
    );
    const remove = await screen.findByRole(
      "button",
      { name: /删除：收入.*aaaaaaa1/ },
      { timeout: 5_000 },
    );
    await user.click(remove);
    const dialog = await screen.findByRole("alertdialog", {
      name: "删除 Transaction？",
    });
    expect(dialog).toHaveAttribute("lang", "zh-CN");
    expect(dialog).toHaveTextContent("2026-08-16");
    expect(dialog).toHaveTextContent("收入");
    expect(dialog).toHaveTextContent("+9,007,199,254,740,993.25 CNY");
    expect(dialog).toHaveTextContent("计入");
    expect(dialog).toHaveTextContent("Savings（已归档）");
    expect(dialog).toHaveTextContent(`Account ID ${overview.accounts[0]!.id}`);
    expect(dialog).toHaveTextContent(`Transaction ID ${transaction.id}`);
    expect(dialog).toHaveTextContent(
      "删除会立即改变相关 Account 余额与统计，且无法撤销或恢复。",
    );
    await waitFor(() =>
      expect(
        within(dialog).getByRole("button", { name: "取消" }),
      ).toHaveFocus(),
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await user.keyboard("{Escape}");
    await waitFor(() =>
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument(),
    );
    await waitFor(() => expect(remove).toHaveFocus());
    expect(deletes).toBe(0);
  });

  it("keeps a selected-day Transaction after a protected deletion rejection", async () => {
    const user = userEvent.setup();
    const transaction = dayTransactions[0]!;
    let deletes = 0;
    server.use(
      getGetFinanceOverviewMockHandler(overview),
      getListFinanceAccountsMockHandler([...overview.accounts]),
      getListFinanceTransactionsMockHandler({
        items: [transaction],
        nextCursor: null,
      }),
      http.delete(
        "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
        () => {
          deletes += 1;
          return HttpResponse.json(
            {
              code: "finance_linked_record_protected",
              detail: "Protected by a confirmed Advance or Settlement.",
              status: 409,
              title: "Conflict",
              type: "about:blank",
            },
            { status: 409 },
          );
        },
      ),
    );
    renderRoute(
      `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-16`,
    );
    const remove = await screen.findByRole(
      "button",
      { name: /删除：收入.*aaaaaaa1/ },
      { timeout: 5_000 },
    );
    await user.click(remove);
    const dialog = await screen.findByRole("alertdialog", {
      name: "删除 Transaction？",
    });
    await user.click(
      within(dialog).getByRole("button", { name: "删除 Transaction" }),
    );
    const alert = await within(dialog).findByRole("alert");
    expect(alert).toHaveTextContent(
      "此 Transaction 受已确认的关联记录保护，无法删除。取消即可保持原记录不变。",
    );
    expect(deletes).toBe(1);
    expect(remove).toBeVisible();
    expect(dialog).toBeVisible();
    await user.keyboard("{Escape}");
    await waitFor(() =>
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument(),
    );
    await waitFor(() => expect(remove).toHaveFocus());
    expect(deletes).toBe(1);
  });

  it("removes an unavailable selected-day Transaction after 404 without recreation", async () => {
    const user = userEvent.setup();
    const transaction = dayTransactions[0]!;
    let missing = false;
    let deletes = 0;
    let overviewReads = 0;
    let posts = 0;
    server.use(
      http.get("*/api/finance/ledgers/:ledgerId/overview", () => {
        overviewReads += 1;
        return HttpResponse.json({
          ...overview,
          days: missing ? [] : overview.days,
        });
      }),
      getListFinanceAccountsMockHandler([...overview.accounts]),
      getListFinanceTransactionsMockHandler(() => ({
        items: missing ? [] : [transaction],
        nextCursor: null,
      })),
      http.delete(
        "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
        () => {
          deletes += 1;
          missing = true;
          return HttpResponse.json(
            {
              code: "finance_transaction_not_found",
              detail: "Missing",
              status: 404,
              title: "Not found",
              type: "about:blank",
            },
            { status: 404 },
          );
        },
      ),
      http.post("*/api/finance/ledgers/:ledgerId/transactions", () => {
        posts += 1;
        return HttpResponse.json({}, { status: 500 });
      }),
    );
    renderRoute(
      `/finance/overview?ledger=${ledger.id}&month=2026-08&date=2026-08-16`,
    );
    const remove = await screen.findByRole(
      "button",
      { name: /删除：收入.*aaaaaaa1/ },
      { timeout: 5_000 },
    );
    await user.click(remove);
    const dialog = await screen.findByRole("alertdialog", {
      name: "删除 Transaction？",
    });
    await user.click(
      within(dialog).getByRole("button", { name: "删除 Transaction" }),
    );
    await waitFor(() => expect(deletes).toBe(1));
    const announcement = await screen.findByText(/不可用，可能已被移除/);
    expect(announcement.closest("[aria-live='polite']")).toHaveTextContent(
      "此 Transaction 不可用，可能已被移除。",
    );
    expect(await screen.findByText(/此日期没有/)).toBeVisible();
    await waitFor(() => expect(overviewReads).toBeGreaterThanOrEqual(2));
    expect(
      screen.queryByRole("button", { name: /删除：收入.*aaaaaaa1/ }),
    ).not.toBeInTheDocument();
    const heading = screen.getByRole("heading", { level: 1, name: "Overview" });
    await waitFor(() => expect(heading).toHaveFocus());
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(deletes).toBe(1);
    expect(posts).toBe(0);
  });
});
