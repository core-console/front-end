import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw/http";
import { beforeEach, describe, expect, it } from "vitest";

import {
  getGetCurrentUserMockHandler,
  getListFinanceAccountsMockHandler,
  getListFinanceCategoriesMockHandler,
  getListFinanceLedgersMockHandler,
  getListFinanceTransactionsMockHandler,
  getListFinanceTransactionsMockHandler503,
} from "@/api/generated/core-console.msw";
import { server } from "@/mocks/server";
import { renderRoute } from "@/test/render";
import { submissionTestUser } from "@/test/submission-fixtures";
import {
  findHistoryRow,
  getHistoryRow,
  getHistoryRows,
  historyRows,
} from "@/test/transaction-history";
import { ledger, history } from "@/test/transactions";

beforeEach(() => server.use(getGetCurrentUserMockHandler(submissionTestUser)));

describe("Finance Transactions destination", () => {
  it("contains an initial failure and retries only the history region", async () => {
    const user = userEvent.setup();
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([]),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceTransactionsMockHandler503({
        type: "about:blank",
        title: "Service Unavailable",
        status: 503,
        code: "database_unavailable",
        detail: "postgres.internal.example refused the connection",
      }),
    );
    renderRoute(`/finance/transactions?ledger=${ledger.id}`);

    const error = await screen.findByRole("alert", undefined, {
      timeout: 5_000,
    });
    expect(error).toHaveTextContent("无法加载 Transaction 流水");
    expect(error).not.toHaveTextContent(/postgres\.internal/i);
    expect(
      screen.getByRole("form", { name: "筛选 Transaction" }),
    ).toBeVisible();

    server.use(getListFinanceTransactionsMockHandler(history));
    await user.click(within(error).getByRole("button", { name: "重试" }));
    expect(await findHistoryRow("income", "2026-08-16")).toBeVisible();
  });

  it("keeps filters visible during initial loading and distinguishes an empty Ledger", async () => {
    let releaseHistory!: () => void;
    const historyPending = new Promise<void>((resolve) => {
      releaseHistory = resolve;
    });
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([]),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceTransactionsMockHandler(async () => {
        await historyPending;
        return { items: [], nextCursor: null };
      }),
    );
    renderRoute(`/finance/transactions?ledger=${ledger.id}`);

    expect(
      await screen.findByRole("form", { name: "筛选 Transaction" }),
    ).toBeVisible();
    expect(
      screen
        .getAllByRole("status")
        .some((status) =>
          status.textContent?.includes("正在加载 Transaction 流水"),
        ),
    ).toBe(true);

    releaseHistory();
    expect(
      await screen.findByRole("heading", { name: "尚无 Transaction" }),
    ).toBeVisible();
    expect(
      screen.getAllByRole("button", { name: "记录 Transaction" }),
    ).toSatisfy((buttons: HTMLElement[]) =>
      buttons.every((button) => button.hasAttribute("disabled")),
    );
  });

  it("loads the opaque next cursor once, appends in order, and announces unique additions", async () => {
    const user = userEvent.setup();
    const requestedCursors: Array<string | null> = [];
    let releaseNextPage!: () => void;
    const nextPagePending = new Promise<void>((resolve) => {
      releaseNextPage = resolve;
    });
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([]),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceTransactionsMockHandler(async ({ request }) => {
        const cursor = new URL(request.url).searchParams.get("cursor");
        requestedCursors.push(cursor);
        if (cursor === null) {
          return {
            items: [history.items[0]!],
            nextCursor: "opaque.cursor/value",
          };
        }
        await nextPagePending;
        return {
          items: [history.items[0]!, history.items[3]!],
          nextCursor: null,
        };
      }),
    );
    renderRoute(`/finance/transactions?ledger=${ledger.id}`);

    const income = await findHistoryRow("income", "2026-08-16");
    const loadMore = screen.getByRole("button", { name: "加载更多" });
    await user.click(loadMore);

    expect(requestedCursors).toEqual([null, "opaque.cursor/value"]);
    expect(income).toBeVisible();
    expect(
      screen.getByRole("button", { name: "正在加载更多…" }),
    ).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "正在加载更多…" }));
    expect(requestedCursors).toHaveLength(2);

    releaseNextPage();
    expect(
      await findHistoryRow("balanceAdjustment", "2026-08-14"),
    ).toBeVisible();
    expect(getHistoryRows("income", "2026-08-16")).toHaveLength(1);
    expect(screen.getByRole("status", { name: "" })).toHaveTextContent(
      "新增 1 笔，已加载 2 笔。",
    );
    expect(
      screen.queryByRole("button", { name: "加载更多" }),
    ).not.toBeInTheDocument();
    expect(requestedCursors).toEqual([null, "opaque.cursor/value"]);
  });

  it("announces each equal-sized append and ignores cross-page duplicate IDs", async () => {
    const user = userEvent.setup();
    const cursors: Array<string | null> = [];
    const many = Array.from({ length: 24 }, (_, index) => ({
      ...history.items[0]!,
      id: `bbbbbbbb-bbbb-4bbb-8bbb-${String(index + 1).padStart(12, "0")}`,
      note: `Append note ${index + 1}`,
    }));
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([]),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceTransactionsMockHandler(({ request }) => {
        const cursor = new URL(request.url).searchParams.get("cursor");
        cursors.push(cursor);
        if (cursor === null)
          return { items: many.slice(0, 16), nextCursor: "append.1" };
        if (cursor === "append.1")
          return {
            items: [...many.slice(16, 20), many[0]!],
            nextCursor: "append.2",
          };
        return {
          items: [...many.slice(20, 24), many[16]!],
          nextCursor: null,
        };
      }),
    );
    renderRoute(`/finance/transactions?ledger=${ledger.id}`);

    await waitFor(() => expect(historyRows()).toHaveLength(16));
    await user.click(screen.getByRole("button", { name: "加载更多" }));
    await waitFor(() => expect(historyRows()).toHaveLength(20));
    expect(screen.getByRole("status", { name: "" })).toHaveTextContent(
      "新增 4 笔，已加载 20 笔。",
    );

    await user.click(screen.getByRole("button", { name: "加载更多" }));
    await waitFor(() => expect(historyRows()).toHaveLength(24));
    expect(screen.getByRole("status", { name: "" })).toHaveTextContent(
      "新增 4 笔，已加载 24 笔。",
    );
    expect(cursors).toEqual([null, "append.1", "append.2"]);
  });

  it("contains a failed next page and retries the same opaque cursor", async () => {
    const user = userEvent.setup();
    const cursors: Array<string | null> = [];
    let failNextPage = true;
    server.use(
      getListFinanceLedgersMockHandler([ledger]),
      getListFinanceAccountsMockHandler([]),
      getListFinanceCategoriesMockHandler([]),
      http.get(
        "*/api/finance/ledgers/:ledgerId/transactions",
        ({ request }) => {
          const cursor = new URL(request.url).searchParams.get("cursor");
          cursors.push(cursor);
          if (cursor === null) {
            return HttpResponse.json({
              items: [history.items[0]!],
              nextCursor: "still.opaque",
            });
          }
          if (failNextPage) {
            return HttpResponse.json(
              {
                type: "about:blank",
                title: "Service Unavailable",
                status: 503,
                code: "database_unavailable",
                detail: "private database detail",
              },
              { status: 503 },
            );
          }
          return HttpResponse.json({
            items: [history.items[3]!],
            nextCursor: null,
          });
        },
      ),
    );
    renderRoute(`/finance/transactions?ledger=${ledger.id}`);

    await findHistoryRow("income", "2026-08-16");
    await user.click(screen.getByRole("button", { name: "加载更多" }));

    const paginationError = await screen.findByRole("alert");
    expect(paginationError).toHaveTextContent("无法加载更多 Transaction");
    expect(paginationError).not.toHaveTextContent(/private database detail/i);
    expect(
      getHistoryRow("income", "2026-08-16", history.items[0]!.id),
    ).toBeVisible();
    expect(cursors).toEqual([null, "still.opaque"]);

    failNextPage = false;
    await user.click(
      within(paginationError).getByRole("button", {
        name: "重试加载更多",
      }),
    );
    expect(
      await findHistoryRow("balanceAdjustment", "2026-08-14"),
    ).toBeVisible();
    expect(cursors).toEqual([null, "still.opaque", "still.opaque"]);
  });
});
