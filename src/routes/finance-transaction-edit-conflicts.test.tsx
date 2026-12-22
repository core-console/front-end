import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw/http";
import { afterEach, describe, expect, it, vi } from "vitest";

import { getListFinanceAccountsQueryKey } from "@/api/generated/core-console";
import {
  getGetFinanceTransactionMockHandler,
  getListFinanceAccountsMockHandler,
  getListFinanceCategoriesMockHandler,
  getListFinanceCurrenciesMockHandler,
  getListFinanceTransactionsMockHandler,
} from "@/api/generated/core-console.msw";
import type { FinanceTransactionResponse } from "@/api/generated/schemas";
import { clearTransactionHistoryReturn } from "@/components/finance/transaction-history-return";
import { server } from "@/mocks/server";
import { renderRoute } from "@/test/render";
import {
  account,
  chooseHistoryAction,
  fullAccount,
  fullAccountRecord,
  ledgerId,
  mockEditReferences,
  mockLedger,
  money,
  otherAccount,
  transactionId,
  transactions,
} from "@/test/transaction-detail";

function transferOriginal(
  source: { id: string; name: string; status: "active" | "archived" },
  destination: { id: string; name: string; status: "active" | "archived" },
) {
  return {
    id: transactionId,
    ledgerId,
    note: "Exact note",
    transactionDate: "2026-08-16",
    kind: "internalTransfer" as const,
    sourceAccount: source,
    destinationAccount: destination,
    sourceAmount: money,
    destinationAmount: money,
  } satisfies FinanceTransactionResponse;
}

function transferResponseFromBody(
  body: {
    amount: { amount: string; currency: "USD" | "CNY" };
    destinationAccountId: string;
    sourceAccountId: string;
    note: string | null;
    transactionDate: string;
  },
  accounts: Array<{
    id: string;
    name: string;
    status: "active" | "archived";
  }>,
) {
  const source = accounts.find((item) => item.id === body.sourceAccountId);
  const destination = accounts.find(
    (item) => item.id === body.destinationAccountId,
  );
  return {
    id: transactionId,
    ledgerId,
    note: body.note,
    transactionDate: body.transactionDate,
    kind: "internalTransfer" as const,
    sourceAccount: {
      id: body.sourceAccountId,
      name: source?.name ?? "Source",
      status: source?.status ?? "active",
    },
    destinationAccount: {
      id: body.destinationAccountId,
      name: destination?.name ?? "Destination",
      status: destination?.status ?? "active",
    },
    sourceAmount: body.amount,
    destinationAmount: body.amount,
  } satisfies FinanceTransactionResponse;
}

describe("Finance Transaction detail", () => {
  afterEach(() => {
    clearTransactionHistoryReturn();
    vi.restoreAllMocks();
  });

  it.each([
    ["finance_account_archived", 409, "Account"],
    ["finance_account_not_found", 404, "Account"],
    ["finance_category_archived", 409, "Category"],
    ["finance_category_not_found", 404, "Category"],
  ] as const)(
    "marks %s on the %s field and preserves the draft",
    async (code, responseStatus, fieldName) => {
      const user = userEvent.setup();
      mockLedger();
      mockEditReferences();
      server.use(
        getGetFinanceTransactionMockHandler(transactions[1]!),
        http.put(
          "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
          () =>
            HttpResponse.json(
              {
                type: "about:blank",
                title: responseStatus === 404 ? "Not Found" : "Conflict",
                status: responseStatus,
                code,
                detail: "Reference changed.",
              },
              { status: responseStatus },
            ),
        ),
      );
      renderRoute(`/finance/transactions/${transactionId}?ledger=${ledgerId}`);
      await user.click(
        await screen.findByRole("button", { name: /^编辑：支出/ }),
      );
      const dialog = await screen.findByRole("dialog", {
        name: "编辑支出",
      });
      await waitFor(() =>
        expect(
          within(dialog).getByRole("button", { name: "保存更改" }),
        ).toBeEnabled(),
      );
      await user.clear(within(dialog).getByRole("textbox", { name: "备注" }));
      await user.type(
        within(dialog).getByRole("textbox", { name: "备注" }),
        "keep draft",
      );
      await user.click(
        within(dialog).getByRole("button", { name: "保存更改" }),
      );
      const field = within(dialog).getByRole("combobox", { name: fieldName });
      await waitFor(() =>
        expect(field).toHaveAttribute("aria-invalid", "true"),
      );
      expect(field).toHaveAttribute(
        "aria-errormessage",
        fieldName === "Account"
          ? "edit-accountId-error"
          : "edit-category-error",
      );
      expect(field).toHaveFocus();
      expect(within(dialog).getByRole("textbox", { name: "备注" })).toHaveValue(
        "keep draft",
      );
      expect(screen.getByRole("dialog", { name: "编辑支出" })).toBeVisible();
    },
  );

  it.each(["source", "destination"] as const)(
    "localizes only the conflicting transfer %s role after replacement and requires explicit correction",
    async (role) => {
      const user = userEvent.setup();
      const originalSource = {
        id: "66666666-6666-4666-8666-666666666681",
        name: "Source wallet",
        status: "active" as const,
      };
      const originalDestination = {
        id: "66666666-6666-4666-8666-666666666682",
        name: "Destination wallet",
        status: "active" as const,
      };
      const alternateSource = {
        id: "66666666-6666-4666-8666-666666666683",
        name: "Alternate source",
        status: "active" as const,
      };
      const alternateDestination = {
        id: "66666666-6666-4666-8666-666666666684",
        name: "Alternate destination",
        status: "active" as const,
      };
      const original = transferOriginal(originalSource, originalDestination);
      const initialAccounts = [
        fullAccountRecord(originalSource),
        fullAccountRecord(originalDestination),
        fullAccountRecord(alternateSource),
        fullAccountRecord(alternateDestination),
      ];
      const conflictingId =
        role === "source" ? alternateSource.id : alternateDestination.id;
      const conflictAccounts = initialAccounts.map((item) =>
        item.id === conflictingId
          ? { ...item, status: "archived" as const }
          : item,
      );
      let conflicted = false;
      let puts = 0;
      let submitted: unknown;
      mockLedger();
      server.use(
        getGetFinanceTransactionMockHandler(original),
        http.get("*/api/finance/ledgers/:ledgerId/accounts", () =>
          HttpResponse.json(conflicted ? conflictAccounts : initialAccounts),
        ),
        getListFinanceCategoriesMockHandler([]),
        getListFinanceCurrenciesMockHandler([{ code: "USD", minorUnit: 2 }]),
        http.put(
          "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
          async ({ request }) => {
            if (puts++ === 0) {
              conflicted = true;
              return HttpResponse.json(
                {
                  type: "about:blank",
                  title: "Conflict",
                  status: 409,
                  code: "finance_account_archived",
                  detail: "A selected Account is archived.",
                },
                { status: 409 },
              );
            }
            const body = (await request.json()) as Parameters<
              typeof transferResponseFromBody
            >[0];
            submitted = body;
            return HttpResponse.json(
              transferResponseFromBody(body, conflictAccounts),
            );
          },
        ),
      );
      renderRoute(`/finance/transactions/${transactionId}?ledger=${ledgerId}`);
      await user.click(
        await screen.findByRole("button", { name: /^编辑：Internal Transfer/ }),
      );
      const dialog = await screen.findByRole("dialog", {
        name: "编辑 Internal Transfer",
      });
      const save = within(dialog).getByRole("button", { name: "保存更改" });
      await waitFor(() => expect(save).toBeEnabled());
      const sourceChoice = within(dialog).getByRole("combobox", {
        name: "转出 Account",
      });
      const destinationChoice = within(dialog).getByRole("combobox", {
        name: "转入 Account",
      });
      const targetChoice = role === "source" ? sourceChoice : destinationChoice;
      const otherChoice = role === "source" ? destinationChoice : sourceChoice;
      await user.selectOptions(
        targetChoice,
        role === "source" ? alternateSource.id : alternateDestination.id,
      );
      const note = within(dialog).getByRole("textbox", { name: "备注" });
      await user.clear(note);
      await user.type(note, "Keep role draft");
      await user.click(save);
      const message =
        role === "source"
          ? "所选转出 Account 已归档，无法保存此替换。请重新选择原有转出 Account 或已启用的 Account 后重试；当前草稿已保留。"
          : "所选转入 Account 已归档，无法保存此替换。请重新选择不同的原有或启用转入 Account 后重试；当前草稿已保留。";
      await waitFor(() =>
        expect(targetChoice).toHaveAccessibleErrorMessage(message),
      );
      expect(targetChoice).toHaveAttribute("aria-invalid", "true");
      expect(otherChoice).not.toHaveAttribute("aria-invalid", "true");
      await waitFor(() => expect(targetChoice).toHaveFocus());
      expect(note).toHaveValue("Keep role draft");
      expect(sourceChoice).toHaveValue(
        role === "source" ? alternateSource.id : originalSource.id,
      );
      expect(destinationChoice).toHaveValue(
        role === "destination"
          ? alternateDestination.id
          : originalDestination.id,
      );
      expect(puts).toBe(1);
      expect(submitted).toBeUndefined();
      await user.click(save);
      expect(puts).toBe(1);
      expect(targetChoice).toHaveFocus();
      await user.selectOptions(
        targetChoice,
        role === "source" ? originalSource.id : originalDestination.id,
      );
      await waitFor(() =>
        expect(targetChoice).not.toHaveAttribute("aria-invalid", "true"),
      );
      await user.click(save);
      await waitFor(() =>
        expect(submitted).toEqual({
          amount: money,
          destinationAccountId: originalDestination.id,
          kind: "internalTransfer",
          note: "Keep role draft",
          sourceAccountId: originalSource.id,
          transactionDate: "2026-08-16",
        }),
      );
      await waitFor(() =>
        expect(
          screen.queryByRole("dialog", { name: "编辑 Internal Transfer" }),
        ).not.toBeInTheDocument(),
      );
    },
  );

  it("localizes both archived transfer roles and requires both explicit reselections", async () => {
    const user = userEvent.setup();
    const originalSource = {
      id: "66666666-6666-4666-8666-666666666691",
      name: "Source wallet",
      status: "active" as const,
    };
    const originalDestination = {
      id: "66666666-6666-4666-8666-666666666692",
      name: "Destination wallet",
      status: "active" as const,
    };
    const alternateSource = {
      id: "66666666-6666-4666-8666-666666666693",
      name: "Alternate source",
      status: "active" as const,
    };
    const alternateDestination = {
      id: "66666666-6666-4666-8666-666666666694",
      name: "Alternate destination",
      status: "active" as const,
    };
    const original = transferOriginal(originalSource, originalDestination);
    const initialAccounts = [
      fullAccountRecord(originalSource),
      fullAccountRecord(originalDestination),
      fullAccountRecord(alternateSource),
      fullAccountRecord(alternateDestination),
    ];
    const conflictAccounts = initialAccounts.map((item) =>
      item.id === alternateSource.id || item.id === alternateDestination.id
        ? { ...item, status: "archived" as const }
        : item,
    );
    let conflicted = false;
    let puts = 0;
    let submitted: unknown;
    mockLedger();
    server.use(
      getGetFinanceTransactionMockHandler(original),
      http.get("*/api/finance/ledgers/:ledgerId/accounts", () =>
        HttpResponse.json(conflicted ? conflictAccounts : initialAccounts),
      ),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([{ code: "USD", minorUnit: 2 }]),
      http.put(
        "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
        async ({ request }) => {
          if (puts++ === 0) {
            conflicted = true;
            return HttpResponse.json(
              {
                type: "about:blank",
                title: "Conflict",
                status: 409,
                code: "finance_account_archived",
                detail: "A selected Account is archived.",
              },
              { status: 409 },
            );
          }
          const body = (await request.json()) as Parameters<
            typeof transferResponseFromBody
          >[0];
          submitted = body;
          return HttpResponse.json(
            transferResponseFromBody(body, conflictAccounts),
          );
        },
      ),
    );
    renderRoute(`/finance/transactions/${transactionId}?ledger=${ledgerId}`);
    await user.click(
      await screen.findByRole("button", { name: /^编辑：Internal Transfer/ }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "编辑 Internal Transfer",
    });
    const save = within(dialog).getByRole("button", { name: "保存更改" });
    await waitFor(() => expect(save).toBeEnabled());
    const sourceChoice = within(dialog).getByRole("combobox", {
      name: "转出 Account",
    });
    const destinationChoice = within(dialog).getByRole("combobox", {
      name: "转入 Account",
    });
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    await user.selectOptions(sourceChoice, alternateSource.id);
    await user.selectOptions(destinationChoice, alternateDestination.id);
    await user.clear(note);
    await user.type(note, "Keep both role draft");
    await user.click(save);
    const sourceMessage =
      "所选转出 Account 已归档，无法保存此替换。请重新选择原有转出 Account 或已启用的 Account 后重试；当前草稿已保留。";
    const destinationMessage =
      "所选转入 Account 已归档，无法保存此替换。请重新选择不同的原有或启用转入 Account 后重试；当前草稿已保留。";
    await waitFor(() =>
      expect(sourceChoice).toHaveAccessibleErrorMessage(sourceMessage),
    );
    await waitFor(() =>
      expect(destinationChoice).toHaveAccessibleErrorMessage(
        destinationMessage,
      ),
    );
    expect(sourceChoice).toHaveAttribute("aria-invalid", "true");
    expect(destinationChoice).toHaveAttribute("aria-invalid", "true");
    await waitFor(() => expect(sourceChoice).toHaveFocus());
    expect(note).toHaveValue("Keep both role draft");
    expect(puts).toBe(1);
    await user.click(save);
    expect(puts).toBe(1);
    expect(sourceChoice).toHaveFocus();
    await user.selectOptions(sourceChoice, originalSource.id);
    await waitFor(() =>
      expect(sourceChoice).not.toHaveAttribute("aria-invalid", "true"),
    );
    expect(destinationChoice).toHaveAttribute("aria-invalid", "true");
    await user.click(save);
    expect(puts).toBe(1);
    expect(destinationChoice).toHaveFocus();
    await user.selectOptions(destinationChoice, originalDestination.id);
    await waitFor(() =>
      expect(destinationChoice).not.toHaveAttribute("aria-invalid", "true"),
    );
    await user.click(save);
    await waitFor(() =>
      expect(submitted).toEqual({
        amount: money,
        destinationAccountId: originalDestination.id,
        kind: "internalTransfer",
        note: "Keep both role draft",
        sourceAccountId: originalSource.id,
        transactionDate: "2026-08-16",
      }),
    );
    expect(puts).toBe(2);
  });

  it("attributes a missing selected transfer destination without treating the Transaction as missing", async () => {
    const user = userEvent.setup();
    const originalSource = {
      id: "66666666-6666-4666-8666-6666666666e1",
      name: "Source wallet",
      status: "active" as const,
    };
    const originalDestination = {
      id: "66666666-6666-4666-8666-6666666666e2",
      name: "Destination wallet",
      status: "active" as const,
    };
    const alternateDestination = {
      id: "66666666-6666-4666-8666-6666666666e3",
      name: "Alternate destination",
      status: "active" as const,
    };
    const original = transferOriginal(originalSource, originalDestination);
    const initialAccounts = [
      fullAccountRecord(originalSource),
      fullAccountRecord(originalDestination),
      fullAccountRecord(alternateDestination),
    ];
    const conflictAccounts = initialAccounts.filter(
      (item) => item.id !== alternateDestination.id,
    );
    let conflicted = false;
    let puts = 0;
    let submitted: unknown;
    mockLedger();
    server.use(
      getGetFinanceTransactionMockHandler(original),
      http.get("*/api/finance/ledgers/:ledgerId/accounts", () =>
        HttpResponse.json(conflicted ? conflictAccounts : initialAccounts),
      ),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([{ code: "USD", minorUnit: 2 }]),
      http.put(
        "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
        async ({ request }) => {
          if (puts++ === 0) {
            conflicted = true;
            return HttpResponse.json(
              {
                type: "about:blank",
                title: "Not Found",
                status: 404,
                code: "finance_account_not_found",
                detail: "Account not found.",
              },
              { status: 404 },
            );
          }
          const body = (await request.json()) as Parameters<
            typeof transferResponseFromBody
          >[0];
          submitted = body;
          return HttpResponse.json(
            transferResponseFromBody(body, conflictAccounts),
          );
        },
      ),
    );
    renderRoute(`/finance/transactions/${transactionId}?ledger=${ledgerId}`);
    await user.click(
      await screen.findByRole("button", { name: /^编辑：Internal Transfer/ }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "编辑 Internal Transfer",
    });
    const save = within(dialog).getByRole("button", { name: "保存更改" });
    await waitFor(() => expect(save).toBeEnabled());
    const sourceChoice = within(dialog).getByRole("combobox", {
      name: "转出 Account",
    });
    const destinationChoice = within(dialog).getByRole("combobox", {
      name: "转入 Account",
    });
    await user.selectOptions(destinationChoice, alternateDestination.id);
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    await user.clear(note);
    await user.type(note, "Keep missing account draft");
    await user.click(save);
    const message =
      "所选转入 Account 已不可用，无法保存此替换。请重新选择不同的原有或启用转入 Account 后重试；当前草稿已保留。";
    await waitFor(() =>
      expect(destinationChoice).toHaveAccessibleErrorMessage(message),
    );
    expect(destinationChoice).toHaveAttribute("aria-invalid", "true");
    expect(sourceChoice).not.toHaveAttribute("aria-invalid", "true");
    await waitFor(() => expect(destinationChoice).toHaveFocus());
    expect(destinationChoice).toHaveValue(alternateDestination.id);
    expect(note).toHaveValue("Keep missing account draft");
    expect(
      screen.getByRole("dialog", { name: "编辑 Internal Transfer" }),
    ).toBeVisible();
    expect(
      screen.queryByRole("heading", { name: "Transaction 不可用" }),
    ).not.toBeInTheDocument();
    expect(puts).toBe(1);
    await user.selectOptions(destinationChoice, originalDestination.id);
    await waitFor(() =>
      expect(destinationChoice).not.toHaveAttribute("aria-invalid", "true"),
    );
    await user.click(save);
    await waitFor(() =>
      expect(submitted).toEqual({
        amount: money,
        destinationAccountId: originalDestination.id,
        kind: "internalTransfer",
        note: "Keep missing account draft",
        sourceAccountId: originalSource.id,
        transactionDate: "2026-08-16",
      }),
    );
    expect(puts).toBe(2);
  });

  it.each([
    {
      code: "finance_account_archived",
      sourceKind: "archived",
      destinationKind: "missing",
      sourceMessage:
        "所选转出 Account 已归档，无法保存此替换。请重新选择原有转出 Account 或已启用的 Account 后重试；当前草稿已保留。",
      destinationMessage:
        "所选转入 Account 已不可用，无法保存此替换。请重新选择不同的原有或启用转入 Account 后重试；当前草稿已保留。",
    },
    {
      code: "finance_account_not_found",
      sourceKind: "missing",
      destinationKind: "archived",
      sourceMessage:
        "所选转出 Account 已不可用，无法保存此替换。请重新选择原有转出 Account 或已启用的 Account 后重试；当前草稿已保留。",
      destinationMessage:
        "所选转入 Account 已归档，无法保存此替换。请重新选择不同的原有或启用转入 Account 后重试；当前草稿已保留。",
    },
  ] as const)(
    "classifies mixed transfer Account conflicts independently for $code",
    async ({
      code,
      sourceKind,
      destinationKind,
      sourceMessage,
      destinationMessage,
    }) => {
      const user = userEvent.setup();
      const originalSource = {
        id: "66666666-6666-4666-8666-6666666666f1",
        name: "Source wallet",
        status: "active" as const,
      };
      const originalDestination = {
        id: "66666666-6666-4666-8666-6666666666f2",
        name: "Destination wallet",
        status: "active" as const,
      };
      const alternateSource = {
        id: "66666666-6666-4666-8666-6666666666f3",
        name: "Alternate source",
        status: "active" as const,
      };
      const alternateDestination = {
        id: "66666666-6666-4666-8666-6666666666f4",
        name: "Alternate destination",
        status: "active" as const,
      };
      const original = transferOriginal(originalSource, originalDestination);
      const initialAccounts = [
        fullAccountRecord(originalSource),
        fullAccountRecord(originalDestination),
        fullAccountRecord(alternateSource),
        fullAccountRecord(alternateDestination),
      ];
      const applyConflict = (
        account: ReturnType<typeof fullAccountRecord>,
        kind: "archived" | "missing",
      ) =>
        kind === "missing" ? [] : [{ ...account, status: "archived" as const }];
      const conflictAccounts = [
        ...applyConflict(fullAccountRecord(alternateSource), sourceKind),
        ...applyConflict(
          fullAccountRecord(alternateDestination),
          destinationKind,
        ),
        fullAccountRecord(originalSource),
        fullAccountRecord(originalDestination),
      ];
      let conflicted = false;
      let puts = 0;
      let submitted: unknown;
      mockLedger();
      server.use(
        getGetFinanceTransactionMockHandler(original),
        http.get("*/api/finance/ledgers/:ledgerId/accounts", () =>
          HttpResponse.json(conflicted ? conflictAccounts : initialAccounts),
        ),
        getListFinanceCategoriesMockHandler([]),
        getListFinanceCurrenciesMockHandler([{ code: "USD", minorUnit: 2 }]),
        http.put(
          "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
          async ({ request }) => {
            if (puts++ === 0) {
              conflicted = true;
              return HttpResponse.json(
                {
                  type: "about:blank",
                  title:
                    code === "finance_account_archived"
                      ? "Conflict"
                      : "Not Found",
                  status: code === "finance_account_archived" ? 409 : 404,
                  code,
                  detail:
                    code === "finance_account_archived"
                      ? "A selected Account is archived."
                      : "A selected Account was not found.",
                },
                { status: code === "finance_account_archived" ? 409 : 404 },
              );
            }
            const body = (await request.json()) as Parameters<
              typeof transferResponseFromBody
            >[0];
            submitted = body;
            return HttpResponse.json(
              transferResponseFromBody(body, conflictAccounts),
            );
          },
        ),
      );
      renderRoute(`/finance/transactions/${transactionId}?ledger=${ledgerId}`);
      await user.click(
        await screen.findByRole("button", { name: /^编辑：Internal Transfer/ }),
      );
      const dialog = await screen.findByRole("dialog", {
        name: "编辑 Internal Transfer",
      });
      const save = within(dialog).getByRole("button", { name: "保存更改" });
      await waitFor(() => expect(save).toBeEnabled());
      const sourceChoice = within(dialog).getByRole("combobox", {
        name: "转出 Account",
      });
      const destinationChoice = within(dialog).getByRole("combobox", {
        name: "转入 Account",
      });
      const note = within(dialog).getByRole("textbox", { name: "备注" });
      await user.selectOptions(sourceChoice, alternateSource.id);
      await user.selectOptions(destinationChoice, alternateDestination.id);
      await user.clear(note);
      await user.type(note, "Mixed conflict draft");
      await user.click(save);
      await waitFor(() =>
        expect(sourceChoice).toHaveAccessibleErrorMessage(sourceMessage),
      );
      await waitFor(() =>
        expect(destinationChoice).toHaveAccessibleErrorMessage(
          destinationMessage,
        ),
      );
      expect(sourceChoice).toHaveAttribute("aria-invalid", "true");
      expect(destinationChoice).toHaveAttribute("aria-invalid", "true");
      await waitFor(() => expect(sourceChoice).toHaveFocus());
      expect(sourceChoice).toHaveValue(alternateSource.id);
      expect(destinationChoice).toHaveValue(alternateDestination.id);
      expect(note).toHaveValue("Mixed conflict draft");
      expect(puts).toBe(1);
      expect(submitted).toBeUndefined();
      await user.click(save);
      expect(puts).toBe(1);
      await user.selectOptions(sourceChoice, originalSource.id);
      await waitFor(() =>
        expect(sourceChoice).not.toHaveAttribute("aria-invalid", "true"),
      );
      expect(destinationChoice).toHaveAttribute("aria-invalid", "true");
      expect(destinationChoice).toHaveAccessibleErrorMessage(
        destinationMessage,
      );
      await user.click(save);
      expect(puts).toBe(1);
      expect(destinationChoice).toHaveFocus();
      await user.selectOptions(destinationChoice, originalDestination.id);
      await waitFor(() =>
        expect(destinationChoice).not.toHaveAttribute("aria-invalid", "true"),
      );
      await user.click(save);
      await waitFor(() =>
        expect(submitted).toEqual({
          amount: money,
          destinationAccountId: originalDestination.id,
          kind: "internalTransfer",
          note: "Mixed conflict draft",
          sourceAccountId: originalSource.id,
          transactionDate: "2026-08-16",
        }),
      );
      expect(puts).toBe(2);
    },
  );

  it("keeps a legal original archived role unmarked beside another invalid transfer role", async () => {
    const user = userEvent.setup();
    const archivedSource = {
      id: "66666666-6666-4666-8666-6666666666e8",
      name: "Old source",
      status: "archived" as const,
    };
    const originalDestination = {
      id: "66666666-6666-4666-8666-6666666666e9",
      name: "Destination wallet",
      status: "active" as const,
    };
    const alternateDestination = {
      id: "66666666-6666-4666-8666-6666666666ea",
      name: "Alternate destination",
      status: "active" as const,
    };
    const original = transferOriginal(archivedSource, originalDestination);
    const initialAccounts = [
      fullAccountRecord(archivedSource),
      fullAccountRecord(originalDestination),
      fullAccountRecord(alternateDestination),
    ];
    const conflictAccounts = initialAccounts.map((item) =>
      item.id === alternateDestination.id
        ? { ...item, status: "archived" as const }
        : item,
    );
    let conflicted = false;
    let puts = 0;
    let submitted: unknown;
    mockLedger();
    server.use(
      getGetFinanceTransactionMockHandler(original),
      http.get("*/api/finance/ledgers/:ledgerId/accounts", () =>
        HttpResponse.json(conflicted ? conflictAccounts : initialAccounts),
      ),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([{ code: "USD", minorUnit: 2 }]),
      http.put(
        "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
        async ({ request }) => {
          if (puts++ === 0) {
            conflicted = true;
            return HttpResponse.json(
              {
                type: "about:blank",
                title: "Conflict",
                status: 409,
                code: "finance_account_archived",
                detail: "A selected Account is archived.",
              },
              { status: 409 },
            );
          }
          const body = (await request.json()) as Parameters<
            typeof transferResponseFromBody
          >[0];
          submitted = body;
          return HttpResponse.json(
            transferResponseFromBody(body, conflictAccounts),
          );
        },
      ),
    );
    renderRoute(`/finance/transactions/${transactionId}?ledger=${ledgerId}`);
    await user.click(
      await screen.findByRole("button", { name: /^编辑：Internal Transfer/ }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "编辑 Internal Transfer",
    });
    const save = within(dialog).getByRole("button", { name: "保存更改" });
    await waitFor(() => expect(save).toBeEnabled());
    const sourceChoice = within(dialog).getByRole("combobox", {
      name: "转出 Account",
    });
    const destinationChoice = within(dialog).getByRole("combobox", {
      name: "转入 Account",
    });
    expect(sourceChoice).toHaveValue(archivedSource.id);
    await user.selectOptions(destinationChoice, alternateDestination.id);
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    await user.clear(note);
    await user.type(note, "Keep archived source draft");
    await user.click(save);
    const destinationMessage =
      "所选转入 Account 已归档，无法保存此替换。请重新选择不同的原有或启用转入 Account 后重试；当前草稿已保留。";
    await waitFor(() =>
      expect(destinationChoice).toHaveAccessibleErrorMessage(
        destinationMessage,
      ),
    );
    await waitFor(() => expect(destinationChoice).toHaveFocus());
    expect(sourceChoice).not.toHaveAttribute("aria-invalid", "true");
    expect(sourceChoice).not.toHaveAttribute("aria-errormessage");
    expect(destinationChoice).toHaveAttribute("aria-invalid", "true");
    expect(sourceChoice).toHaveValue(archivedSource.id);
    expect(destinationChoice).toHaveValue(alternateDestination.id);
    expect(puts).toBe(1);
    await user.selectOptions(destinationChoice, originalDestination.id);
    await waitFor(() =>
      expect(destinationChoice).not.toHaveAttribute("aria-invalid", "true"),
    );
    await user.click(save);
    await waitFor(() =>
      expect(submitted).toEqual({
        amount: money,
        destinationAccountId: originalDestination.id,
        kind: "internalTransfer",
        note: "Keep archived source draft",
        sourceAccountId: archivedSource.id,
        transactionDate: "2026-08-16",
      }),
    );
    expect(puts).toBe(2);
  });

  it("keeps a missing original transfer destination unavailable and blocks PUT before replacement", async () => {
    const user = userEvent.setup();
    const originalSource = {
      id: "66666666-6666-4666-8666-666666666701",
      name: "Source wallet",
      status: "active" as const,
    };
    const missingDestination = {
      id: "66666666-6666-4666-8666-666666666702",
      name: "Destination wallet",
      status: "active" as const,
    };
    const alternateDestination = {
      id: "66666666-6666-4666-8666-666666666703",
      name: "Alternate destination",
      status: "active" as const,
    };
    const original = transferOriginal(originalSource, missingDestination);
    const currentAccounts = [
      fullAccountRecord(originalSource),
      fullAccountRecord(alternateDestination),
    ];
    let puts = 0;
    let submitted: unknown;
    mockLedger();
    server.use(
      getGetFinanceTransactionMockHandler(original),
      getListFinanceAccountsMockHandler(currentAccounts),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([{ code: "USD", minorUnit: 2 }]),
      http.put(
        "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
        async ({ request }) => {
          puts += 1;
          const body = (await request.json()) as Parameters<
            typeof transferResponseFromBody
          >[0];
          submitted = body;
          return HttpResponse.json(
            transferResponseFromBody(body, currentAccounts),
          );
        },
      ),
    );
    renderRoute(`/finance/transactions/${transactionId}?ledger=${ledgerId}`);
    await user.click(
      await screen.findByRole("button", { name: /^编辑：Internal Transfer/ }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "编辑 Internal Transfer",
    });
    const save = within(dialog).getByRole("button", { name: "保存更改" });
    await waitFor(() => expect(save).toBeEnabled());
    const sourceChoice = within(dialog).getByRole("combobox", {
      name: "转出 Account",
    });
    const destinationChoice = within(dialog).getByRole("combobox", {
      name: "转入 Account",
    });
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    expect(sourceChoice).toHaveValue(originalSource.id);
    expect(destinationChoice).toHaveValue(missingDestination.id);
    expect(
      within(destinationChoice).getByRole("option", {
        name: `Destination wallet（Account ID ${missingDestination.id}）（不可用）`,
      }),
    ).toBeDisabled();
    await user.clear(note);
    await user.type(note, "Keep missing destination draft");
    await user.click(save);
    await waitFor(() =>
      expect(destinationChoice).toHaveAccessibleErrorMessage(
        "请选择不同的原有或启用转入 Account。",
      ),
    );
    expect(destinationChoice).toHaveAttribute("aria-invalid", "true");
    await waitFor(() => expect(destinationChoice).toHaveFocus());
    expect(
      within(destinationChoice).getByRole("option", {
        name: `Destination wallet（Account ID ${missingDestination.id}）（不可用）`,
      }),
    ).toBeDisabled();
    expect(destinationChoice).toHaveValue(missingDestination.id);
    expect(note).toHaveValue("Keep missing destination draft");
    expect(puts).toBe(0);
    expect(submitted).toBeUndefined();
    await user.selectOptions(destinationChoice, alternateDestination.id);
    await waitFor(() =>
      expect(destinationChoice).not.toHaveAttribute("aria-invalid", "true"),
    );
    await user.click(save);
    await waitFor(() =>
      expect(submitted).toEqual({
        amount: money,
        destinationAccountId: alternateDestination.id,
        kind: "internalTransfer",
        note: "Keep missing destination draft",
        sourceAccountId: originalSource.id,
        transactionDate: "2026-08-16",
      }),
    );
    expect(puts).toBe(1);
  });

  it("keeps a missing original transfer source unavailable without changing the legal destination", async () => {
    const user = userEvent.setup();
    const missingSource = {
      id: "66666666-6666-4666-8666-666666666711",
      name: "Missing source",
      status: "active" as const,
    };
    const originalDestination = {
      id: "66666666-6666-4666-8666-666666666712",
      name: "Destination wallet",
      status: "active" as const,
    };
    const alternateSource = {
      id: "66666666-6666-4666-8666-666666666713",
      name: "Alternate source",
      status: "active" as const,
    };
    const original = transferOriginal(missingSource, originalDestination);
    const currentAccounts = [
      fullAccountRecord(originalDestination),
      fullAccountRecord(alternateSource),
    ];
    let puts = 0;
    let submitted: unknown;
    mockLedger();
    server.use(
      getGetFinanceTransactionMockHandler(original),
      getListFinanceAccountsMockHandler(currentAccounts),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([{ code: "USD", minorUnit: 2 }]),
      http.put(
        "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
        async ({ request }) => {
          puts += 1;
          const body = (await request.json()) as Parameters<
            typeof transferResponseFromBody
          >[0];
          submitted = body;
          return HttpResponse.json(
            transferResponseFromBody(body, currentAccounts),
          );
        },
      ),
    );
    renderRoute(`/finance/transactions/${transactionId}?ledger=${ledgerId}`);
    await user.click(
      await screen.findByRole("button", { name: /^编辑：Internal Transfer/ }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "编辑 Internal Transfer",
    });
    const save = within(dialog).getByRole("button", { name: "保存更改" });
    await waitFor(() => expect(save).toBeEnabled());
    const sourceChoice = within(dialog).getByRole("combobox", {
      name: "转出 Account",
    });
    const destinationChoice = within(dialog).getByRole("combobox", {
      name: "转入 Account",
    });
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    expect(sourceChoice).toHaveValue(missingSource.id);
    expect(destinationChoice).toHaveValue(originalDestination.id);
    expect(
      within(sourceChoice).getByRole("option", {
        name: `Missing source（Account ID ${missingSource.id}）（不可用）`,
      }),
    ).toBeDisabled();
    expect(
      within(destinationChoice).getByRole("option", {
        name: "Destination wallet · USD",
      }),
    ).toBeEnabled();
    await user.clear(note);
    await user.type(note, "Keep missing source draft");
    await user.click(save);
    await waitFor(() =>
      expect(sourceChoice).toHaveAccessibleErrorMessage(
        "请选择原有转出 Account 或已启用的 Account。",
      ),
    );
    expect(sourceChoice).toHaveAttribute("aria-invalid", "true");
    expect(destinationChoice).not.toHaveAttribute("aria-invalid", "true");
    await waitFor(() => expect(sourceChoice).toHaveFocus());
    expect(sourceChoice).toHaveValue(missingSource.id);
    expect(destinationChoice).toHaveValue(originalDestination.id);
    expect(note).toHaveValue("Keep missing source draft");
    expect(puts).toBe(0);
    await user.selectOptions(sourceChoice, alternateSource.id);
    await waitFor(() =>
      expect(sourceChoice).not.toHaveAttribute("aria-invalid", "true"),
    );
    await user.click(save);
    await waitFor(() =>
      expect(submitted).toEqual({
        amount: money,
        destinationAccountId: originalDestination.id,
        kind: "internalTransfer",
        note: "Keep missing source draft",
        sourceAccountId: alternateSource.id,
        transactionDate: "2026-08-16",
      }),
    );
    expect(puts).toBe(1);
  });

  it("does not allow selecting back a missing original Account after a conflict refresh", async () => {
    const user = userEvent.setup();
    const originalSource = {
      id: "66666666-6666-4666-8666-666666666721",
      name: "Source wallet",
      status: "active" as const,
    };
    const originalDestination = {
      id: "66666666-6666-4666-8666-666666666722",
      name: "Destination wallet",
      status: "active" as const,
    };
    const alternateDestination = {
      id: "66666666-6666-4666-8666-666666666723",
      name: "Alternate destination",
      status: "active" as const,
    };
    const original = transferOriginal(originalSource, originalDestination);
    const initialAccounts = [
      fullAccountRecord(originalSource),
      fullAccountRecord(originalDestination),
      fullAccountRecord(alternateDestination),
    ];
    const conflictAccounts = initialAccounts.filter(
      (item) => item.id !== originalDestination.id,
    );
    let conflicted = false;
    let puts = 0;
    let submitted: unknown;
    mockLedger();
    server.use(
      getGetFinanceTransactionMockHandler(original),
      http.get("*/api/finance/ledgers/:ledgerId/accounts", () =>
        HttpResponse.json(conflicted ? conflictAccounts : initialAccounts),
      ),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([{ code: "USD", minorUnit: 2 }]),
      http.put(
        "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
        async ({ request }) => {
          puts += 1;
          if (puts === 1) {
            conflicted = true;
            return HttpResponse.json(
              {
                type: "about:blank",
                title: "Not Found",
                status: 404,
                code: "finance_account_not_found",
                detail: "Account was not found.",
              },
              { status: 404 },
            );
          }
          const body = (await request.json()) as Parameters<
            typeof transferResponseFromBody
          >[0];
          submitted = body;
          return HttpResponse.json(
            transferResponseFromBody(body, conflictAccounts),
          );
        },
      ),
    );
    renderRoute(`/finance/transactions/${transactionId}?ledger=${ledgerId}`);
    await user.click(
      await screen.findByRole("button", { name: /^编辑：Internal Transfer/ }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "编辑 Internal Transfer",
    });
    const save = within(dialog).getByRole("button", { name: "保存更改" });
    await waitFor(() => expect(save).toBeEnabled());
    const destinationChoice = within(dialog).getByRole("combobox", {
      name: "转入 Account",
    });
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    expect(destinationChoice).toHaveValue(originalDestination.id);
    expect(
      within(destinationChoice).getByRole("option", {
        name: "Destination wallet · USD",
      }),
    ).toBeEnabled();
    await user.clear(note);
    await user.type(note, "Keep conflict missing draft");
    await user.click(save);
    const missingMessage =
      "所选转入 Account 已不可用，无法保存此替换。请重新选择不同的原有或启用转入 Account 后重试；当前草稿已保留。";
    await waitFor(() =>
      expect(destinationChoice).toHaveAccessibleErrorMessage(missingMessage),
    );
    await waitFor(() => expect(destinationChoice).toHaveFocus());
    expect(puts).toBe(1);
    const missingOption = within(destinationChoice).getByRole("option", {
      name: `Destination wallet（Account ID ${originalDestination.id}）（不可用）`,
    });
    expect(missingOption).toBeDisabled();
    await user.selectOptions(destinationChoice, alternateDestination.id);
    await waitFor(() =>
      expect(destinationChoice).not.toHaveAttribute("aria-invalid", "true"),
    );
    expect(missingOption).toBeDisabled();
    expect(destinationChoice).toHaveValue(alternateDestination.id);
    fireEvent.change(destinationChoice, {
      target: { value: originalDestination.id },
    });
    expect(destinationChoice).toHaveValue(originalDestination.id);
    expect(missingOption).toBeDisabled();
    await user.click(save);
    await waitFor(() =>
      expect(destinationChoice).toHaveAccessibleErrorMessage(
        "请选择不同的原有或启用转入 Account。",
      ),
    );
    expect(destinationChoice).toHaveAttribute("aria-invalid", "true");
    await waitFor(() => expect(destinationChoice).toHaveFocus());
    expect(puts).toBe(1);
    expect(note).toHaveValue("Keep conflict missing draft");
    await user.selectOptions(destinationChoice, alternateDestination.id);
    await waitFor(() =>
      expect(destinationChoice).not.toHaveAttribute("aria-invalid", "true"),
    );
    await user.click(save);
    await waitFor(() =>
      expect(submitted).toEqual({
        amount: money,
        destinationAccountId: alternateDestination.id,
        kind: "internalTransfer",
        note: "Keep conflict missing draft",
        sourceAccountId: originalSource.id,
        transactionDate: "2026-08-16",
      }),
    );
    expect(puts).toBe(2);
  });

  it("does not mark an original transfer Account missing when initial Account loading fails until retry succeeds", async () => {
    const user = userEvent.setup();
    const originalSource = {
      id: "66666666-6666-4666-8666-666666666731",
      name: "Source wallet",
      status: "active" as const,
    };
    const originalDestination = {
      id: "66666666-6666-4666-8666-666666666732",
      name: "Destination wallet",
      status: "active" as const,
    };
    const alternateDestination = {
      id: "66666666-6666-4666-8666-666666666733",
      name: "Alternate destination",
      status: "active" as const,
    };
    const original = transferOriginal(originalSource, originalDestination);
    const refreshedAccounts = [
      fullAccountRecord(originalSource),
      fullAccountRecord(alternateDestination),
    ];
    let accountsAvailable = false;
    let puts = 0;
    let submitted: unknown;
    mockLedger();
    server.use(
      getGetFinanceTransactionMockHandler(original),
      http.get("*/api/finance/ledgers/:ledgerId/accounts", () =>
        accountsAvailable
          ? HttpResponse.json(refreshedAccounts)
          : HttpResponse.json({ detail: "Unavailable" }, { status: 503 }),
      ),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([{ code: "USD", minorUnit: 2 }]),
      http.put(
        "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
        async ({ request }) => {
          puts += 1;
          const body = (await request.json()) as Parameters<
            typeof transferResponseFromBody
          >[0];
          submitted = body;
          return HttpResponse.json(
            transferResponseFromBody(body, refreshedAccounts),
          );
        },
      ),
    );
    renderRoute(`/finance/transactions/${transactionId}?ledger=${ledgerId}`);
    await user.click(
      await screen.findByRole("button", { name: /^编辑：Internal Transfer/ }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "编辑 Internal Transfer",
    });
    const retry = await within(dialog).findByRole("button", {
      name: "重试加载Account",
    });
    const destinationChoice = within(dialog).getByRole("combobox", {
      name: "转入 Account",
    });
    const save = within(dialog).getByRole("button", { name: "保存更改" });
    expect(destinationChoice).toBeDisabled();
    expect(save).toBeDisabled();
    expect(destinationChoice).toHaveValue(originalDestination.id);
    expect(
      within(destinationChoice).getByRole("option", {
        name: "Destination wallet · USD",
      }),
    ).not.toHaveAttribute("disabled");
    expect(
      within(destinationChoice).queryByRole("option", { name: /不可用/ }),
    ).not.toBeInTheDocument();
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    await user.clear(note);
    await user.type(note, "Keep recovery draft");
    accountsAvailable = true;
    await user.click(retry);
    await waitFor(() => expect(destinationChoice).toBeEnabled());
    const missingOption = await within(destinationChoice).findByRole("option", {
      name: `Destination wallet（Account ID ${originalDestination.id}）（不可用）`,
    });
    expect(missingOption).toBeDisabled();
    expect(destinationChoice).toHaveValue(originalDestination.id);
    expect(note).toHaveValue("Keep recovery draft");
    expect(save).toBeEnabled();
    await user.click(save);
    await waitFor(() =>
      expect(destinationChoice).toHaveAccessibleErrorMessage(
        "请选择不同的原有或启用转入 Account。",
      ),
    );
    expect(puts).toBe(0);
    await user.selectOptions(destinationChoice, alternateDestination.id);
    await waitFor(() =>
      expect(destinationChoice).not.toHaveAttribute("aria-invalid", "true"),
    );
    await user.click(save);
    await waitFor(() =>
      expect(submitted).toEqual({
        amount: money,
        destinationAccountId: alternateDestination.id,
        kind: "internalTransfer",
        note: "Keep recovery draft",
        sourceAccountId: originalSource.id,
        transactionDate: "2026-08-16",
      }),
    );
    expect(puts).toBe(1);
  });

  it("blocks cached transfer Account data from authorizing PUT after a refresh failure and re-evaluates after recovery", async () => {
    const user = userEvent.setup();
    const originalSource = {
      id: "66666666-6666-4666-8666-666666666741",
      name: "Source wallet",
      status: "active" as const,
    };
    const originalDestination = {
      id: "66666666-6666-4666-8666-666666666742",
      name: "Destination wallet",
      status: "active" as const,
    };
    const alternateDestination = {
      id: "66666666-6666-4666-8666-666666666743",
      name: "Alternate destination",
      status: "active" as const,
    };
    const original = transferOriginal(originalSource, originalDestination);
    const initialAccounts = [
      fullAccountRecord(originalSource),
      fullAccountRecord(originalDestination),
      fullAccountRecord(alternateDestination),
    ];
    const refreshedAccounts = [
      fullAccountRecord(originalSource),
      fullAccountRecord(alternateDestination),
    ];
    let accountsMode: "initial" | "fail" | "missing" = "initial";
    let puts = 0;
    let submitted: unknown;
    mockLedger();
    server.use(
      getGetFinanceTransactionMockHandler(original),
      http.get("*/api/finance/ledgers/:ledgerId/accounts", () => {
        if (accountsMode === "fail")
          return HttpResponse.json({ detail: "Unavailable" }, { status: 503 });
        return HttpResponse.json(
          accountsMode === "missing" ? refreshedAccounts : initialAccounts,
        );
      }),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([{ code: "USD", minorUnit: 2 }]),
      http.put(
        "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
        async ({ request }) => {
          puts += 1;
          const body = (await request.json()) as Parameters<
            typeof transferResponseFromBody
          >[0];
          submitted = body;
          return HttpResponse.json(
            transferResponseFromBody(body, refreshedAccounts),
          );
        },
      ),
    );
    const { queryClient } = renderRoute(
      `/finance/transactions/${transactionId}?ledger=${ledgerId}`,
    );
    await user.click(
      await screen.findByRole("button", { name: /^编辑：Internal Transfer/ }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "编辑 Internal Transfer",
    });
    const save = within(dialog).getByRole("button", { name: "保存更改" });
    await waitFor(() => expect(save).toBeEnabled());
    const destinationChoice = within(dialog).getByRole("combobox", {
      name: "转入 Account",
    });
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    const form = within(dialog).getByRole("form", {
      name: "编辑 Internal Transfer",
    });
    await user.clear(note);
    await user.type(note, "Keep cached protection draft");
    accountsMode = "fail";
    await act(async () => {
      await queryClient.refetchQueries({
        queryKey: getListFinanceAccountsQueryKey(ledgerId),
        exact: true,
      });
    });
    const retry = await within(dialog).findByRole("button", {
      name: "重试加载Account",
    });
    expect(destinationChoice).toBeDisabled();
    expect(save).toBeDisabled();
    fireEvent.submit(form);
    await waitFor(() =>
      expect(
        within(dialog).getByText("无法刷新引用数据。请先重试再保存。"),
      ).toBeVisible(),
    );
    expect(puts).toBe(0);
    expect(note).toHaveValue("Keep cached protection draft");
    accountsMode = "missing";
    await user.click(retry);
    await waitFor(() =>
      expect(
        within(destinationChoice).getByRole("option", {
          name: `Destination wallet（Account ID ${originalDestination.id}）（不可用）`,
        }),
      ).toBeDisabled(),
    );
    expect(destinationChoice).toBeEnabled();
    expect(note).toHaveValue("Keep cached protection draft");
    expect(save).toBeEnabled();
    await user.click(save);
    await waitFor(() =>
      expect(destinationChoice).toHaveAccessibleErrorMessage(
        "请选择不同的原有或启用转入 Account。",
      ),
    );
    expect(puts).toBe(0);
    await user.selectOptions(destinationChoice, alternateDestination.id);
    await waitFor(() =>
      expect(destinationChoice).not.toHaveAttribute("aria-invalid", "true"),
    );
    await user.click(save);
    await waitFor(() =>
      expect(submitted).toEqual({
        amount: money,
        destinationAccountId: alternateDestination.id,
        kind: "internalTransfer",
        note: "Keep cached protection draft",
        sourceAccountId: originalSource.id,
        transactionDate: "2026-08-16",
      }),
    );
    expect(puts).toBe(1);
  });

  it("keeps a missing original ordinary Account unavailable and blocks PUT before replacement", async () => {
    const user = userEvent.setup();
    const original = transactions[1]!;
    if (original.kind !== "expense")
      throw new Error("Expected Expense fixture");
    let puts = 0;
    let submitted: unknown;
    mockLedger();
    server.use(
      getGetFinanceTransactionMockHandler(original),
      getListFinanceAccountsMockHandler([fullAccount(otherAccount)]),
      getListFinanceCategoriesMockHandler([
        {
          id: "44444444-4444-4444-8444-444444444444",
          name: "Food",
          status: "archived",
        },
      ]),
      getListFinanceCurrenciesMockHandler([{ code: "USD", minorUnit: 2 }]),
      http.put(
        "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
        async ({ request }) => {
          puts += 1;
          const body = (await request.json()) as {
            accountId: string;
            note: string | null;
          };
          submitted = body;
          return HttpResponse.json({
            ...original,
            account: {
              id: otherAccount.id,
              name: otherAccount.name,
              status: "active",
            },
            note: body.note,
          });
        },
      ),
    );
    renderRoute(`/finance/transactions/${transactionId}?ledger=${ledgerId}`);
    await user.click(
      await screen.findByRole("button", { name: /^编辑：支出/ }),
    );
    const dialog = await screen.findByRole("dialog", { name: "编辑支出" });
    const save = within(dialog).getByRole("button", { name: "保存更改" });
    await waitFor(() => expect(save).toBeEnabled());
    const accountChoice = within(dialog).getByRole("combobox", {
      name: "Account",
    });
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    expect(accountChoice).toHaveValue(account.id);
    expect(
      within(accountChoice).getByRole("option", {
        name: `Cash（已归档）（Account ID ${account.id}）（不可用）`,
      }),
    ).toBeDisabled();
    await user.clear(note);
    await user.type(note, "Keep missing ordinary draft");
    await user.click(save);
    await waitFor(() =>
      expect(accountChoice).toHaveAccessibleErrorMessage(
        "请选择原有 Account 或已启用的 Account。",
      ),
    );
    expect(accountChoice).toHaveAttribute("aria-invalid", "true");
    await waitFor(() => expect(accountChoice).toHaveFocus());
    expect(puts).toBe(0);
    expect(note).toHaveValue("Keep missing ordinary draft");
    await user.selectOptions(accountChoice, otherAccount.id);
    await waitFor(() =>
      expect(accountChoice).not.toHaveAttribute("aria-invalid", "true"),
    );
    await user.click(save);
    await waitFor(() =>
      expect(submitted).toMatchObject({
        accountId: otherAccount.id,
        economicAmount: money,
        kind: "expense",
        note: "Keep missing ordinary draft",
        transactionDate: "2026-08-16",
      }),
    );
    expect(puts).toBe(1);
  });

  it("keeps a confirmed-missing original transfer destination unavailable through pending and failed refreshes until a fresh success restores it", async () => {
    const user = userEvent.setup();
    const originalSource = {
      id: "66666666-6666-4666-8666-666666666751",
      name: "Source wallet",
      status: "active" as const,
    };
    const missingDestination = {
      id: "66666666-6666-4666-8666-666666666752",
      name: "Destination wallet",
      status: "active" as const,
    };
    const alternateDestination = {
      id: "66666666-6666-4666-8666-666666666753",
      name: "Alternate destination",
      status: "active" as const,
    };
    const original = transferOriginal(originalSource, missingDestination);
    const presentAccounts = [
      fullAccountRecord(originalSource),
      fullAccountRecord(missingDestination),
      fullAccountRecord(alternateDestination),
    ];
    const missingAccounts = [
      fullAccountRecord(originalSource),
      fullAccountRecord(alternateDestination),
    ];
    type AccountsMode = "missing" | "present" | "fail";
    let accountsMode: AccountsMode = "missing";
    let accountGate: Promise<void> | null = null;
    let blockedRefreshStarted = false;
    let releaseAccountGate: (() => void) | undefined;
    let puts = 0;
    let submitted: unknown;
    mockLedger();
    server.use(
      getGetFinanceTransactionMockHandler(original),
      http.get("*/api/finance/ledgers/:ledgerId/accounts", async () => {
        if (accountGate) {
          blockedRefreshStarted = true;
          await accountGate;
        }
        if (accountsMode === "fail")
          return HttpResponse.json({ detail: "Unavailable" }, { status: 503 });
        return HttpResponse.json(
          accountsMode === "present" ? presentAccounts : missingAccounts,
        );
      }),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([{ code: "USD", minorUnit: 2 }]),
      http.put(
        "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
        async ({ request }) => {
          puts += 1;
          const body = (await request.json()) as Parameters<
            typeof transferResponseFromBody
          >[0];
          submitted = body;
          return HttpResponse.json(
            transferResponseFromBody(body, presentAccounts),
          );
        },
      ),
    );
    const { queryClient } = renderRoute(
      `/finance/transactions/${transactionId}?ledger=${ledgerId}`,
    );
    await user.click(
      await screen.findByRole("button", { name: /^编辑：Internal Transfer/ }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "编辑 Internal Transfer",
    });
    const save = within(dialog).getByRole("button", { name: "保存更改" });
    await waitFor(() => expect(save).toBeEnabled());
    const destinationChoice = within(dialog).getByRole("combobox", {
      name: "转入 Account",
    });
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    const missingOption = () =>
      within(destinationChoice).getByRole("option", {
        name: `Destination wallet（Account ID ${missingDestination.id}）（不可用）`,
      });
    expect(destinationChoice).toHaveValue(missingDestination.id);
    expect(missingOption()).toBeDisabled();

    await user.selectOptions(destinationChoice, alternateDestination.id);
    await user.clear(note);
    await user.type(note, "Keep missing account through refresh");
    expect(destinationChoice).toHaveValue(alternateDestination.id);

    accountsMode = "fail";
    accountGate = new Promise<void>((resolve) => {
      releaseAccountGate = resolve;
    });
    blockedRefreshStarted = false;
    const pendingRefresh = queryClient.refetchQueries({
      queryKey: getListFinanceAccountsQueryKey(ledgerId),
      exact: true,
    });
    await waitFor(() => expect(blockedRefreshStarted).toBe(true));
    note.focus();
    expect(missingOption()).toBeDisabled();
    expect(destinationChoice).toBeEnabled();
    expect(destinationChoice).toHaveValue(alternateDestination.id);
    expect(note).toHaveValue("Keep missing account through refresh");
    expect(note).toHaveFocus();
    releaseAccountGate?.();
    await act(async () => {
      await pendingRefresh;
    });
    await waitFor(() => expect(destinationChoice).toBeDisabled());
    await waitFor(() => expect(save).toBeDisabled());
    expect(missingOption()).toBeDisabled();
    expect(note).toHaveValue("Keep missing account through refresh");
    expect(note).toHaveFocus();
    expect(puts).toBe(0);

    accountGate = null;
    accountsMode = "missing";
    await user.click(
      await within(dialog).findByRole("button", {
        name: /重试加载\s*Account/,
      }),
    );
    await waitFor(() => expect(save).toBeEnabled());
    expect(missingOption()).toBeDisabled();
    expect(destinationChoice).toHaveValue(alternateDestination.id);
    expect(note).toHaveValue("Keep missing account through refresh");

    fireEvent.change(destinationChoice, {
      target: { value: missingDestination.id },
    });
    expect(destinationChoice).toHaveValue(missingDestination.id);
    expect(missingOption()).toBeDisabled();
    await user.click(save);
    await waitFor(() =>
      expect(destinationChoice).toHaveAccessibleErrorMessage(
        "请选择不同的原有或启用转入 Account。",
      ),
    );
    await waitFor(() => expect(destinationChoice).toHaveFocus());
    expect(puts).toBe(0);
    expect(note).toHaveValue("Keep missing account through refresh");

    accountsMode = "present";
    await act(async () => {
      await queryClient.refetchQueries({
        queryKey: getListFinanceAccountsQueryKey(ledgerId),
        exact: true,
      });
    });
    await waitFor(() =>
      expect(
        within(destinationChoice).getByRole("option", {
          name: "Destination wallet · USD",
        }),
      ).toBeEnabled(),
    );
    const restoredOption = within(destinationChoice).getByRole("option", {
      name: "Destination wallet · USD",
    });
    expect(restoredOption).toBeEnabled();
    await user.selectOptions(destinationChoice, alternateDestination.id);
    await user.selectOptions(destinationChoice, missingDestination.id);
    await waitFor(() =>
      expect(destinationChoice).not.toHaveAttribute("aria-invalid", "true"),
    );
    await user.click(save);
    await waitFor(() =>
      expect(submitted).toEqual({
        amount: money,
        destinationAccountId: missingDestination.id,
        kind: "internalTransfer",
        note: "Keep missing account through refresh",
        sourceAccountId: originalSource.id,
        transactionDate: "2026-08-16",
      }),
    );
    expect(puts).toBe(1);
  });

  it("keeps an undetermined archived transfer conflict overall and requires explicit correction", async () => {
    const user = userEvent.setup();
    const originalSource = {
      id: "66666666-6666-4666-8666-6666666666a1",
      name: "Source wallet",
      status: "active" as const,
    };
    const originalDestination = {
      id: "66666666-6666-4666-8666-6666666666a2",
      name: "Destination wallet",
      status: "active" as const,
    };
    const alternateSource = {
      id: "66666666-6666-4666-8666-6666666666a3",
      name: "Alternate source",
      status: "active" as const,
    };
    const alternateDestination = {
      id: "66666666-6666-4666-8666-6666666666a4",
      name: "Alternate destination",
      status: "active" as const,
    };
    const original = transferOriginal(originalSource, originalDestination);
    const initialAccounts = [
      fullAccountRecord(originalSource),
      fullAccountRecord(originalDestination),
      fullAccountRecord(alternateSource),
      fullAccountRecord(alternateDestination),
    ];
    let puts = 0;
    let submitted: unknown;
    mockLedger();
    server.use(
      getGetFinanceTransactionMockHandler(original),
      getListFinanceAccountsMockHandler(initialAccounts),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([{ code: "USD", minorUnit: 2 }]),
      http.put(
        "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
        async ({ request }) => {
          if (puts++ === 0)
            return HttpResponse.json(
              {
                type: "about:blank",
                title: "Conflict",
                status: 409,
                code: "finance_account_archived",
                detail: "A selected Account is archived.",
              },
              { status: 409 },
            );
          const body = (await request.json()) as Parameters<
            typeof transferResponseFromBody
          >[0];
          submitted = body;
          return HttpResponse.json(
            transferResponseFromBody(body, initialAccounts),
          );
        },
      ),
    );
    renderRoute(`/finance/transactions/${transactionId}?ledger=${ledgerId}`);
    await user.click(
      await screen.findByRole("button", { name: /^编辑：Internal Transfer/ }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "编辑 Internal Transfer",
    });
    const save = within(dialog).getByRole("button", { name: "保存更改" });
    await waitFor(() => expect(save).toBeEnabled());
    const sourceChoice = within(dialog).getByRole("combobox", {
      name: "转出 Account",
    });
    const destinationChoice = within(dialog).getByRole("combobox", {
      name: "转入 Account",
    });
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    await user.selectOptions(sourceChoice, alternateSource.id);
    await user.selectOptions(destinationChoice, alternateDestination.id);
    await user.clear(note);
    await user.type(note, "Undetermined transfer draft");
    await user.click(save);
    const overallMessage =
      "转出或转入 Account 已归档，无法保存此替换。请重新选择各 Account 后重试；当前草稿已保留。";
    await waitFor(() =>
      expect(within(dialog).getByRole("alert")).toHaveTextContent(
        overallMessage,
      ),
    );
    expect(within(dialog).getByRole("alert")).toBeVisible();
    expect(sourceChoice).not.toHaveAttribute("aria-invalid", "true");
    expect(destinationChoice).not.toHaveAttribute("aria-invalid", "true");
    expect(sourceChoice).toHaveValue(alternateSource.id);
    expect(destinationChoice).toHaveValue(alternateDestination.id);
    expect(note).toHaveValue("Undetermined transfer draft");
    await waitFor(() => expect(save).toHaveFocus());
    expect(puts).toBe(1);
    await user.click(save);
    expect(puts).toBe(1);
    expect(within(dialog).getByRole("alert")).toHaveTextContent(overallMessage);
    expect(sourceChoice).not.toHaveFocus();
    expect(destinationChoice).not.toHaveFocus();
    expect(save).toHaveFocus();
    await user.selectOptions(sourceChoice, originalSource.id);
    await waitFor(() => expect(within(dialog).queryByRole("alert")).toBeNull());
    await user.click(save);
    await waitFor(() =>
      expect(submitted).toEqual({
        amount: money,
        destinationAccountId: alternateDestination.id,
        kind: "internalTransfer",
        note: "Undetermined transfer draft",
        sourceAccountId: originalSource.id,
        transactionDate: "2026-08-16",
      }),
    );
    expect(puts).toBe(2);
  });

  it("blocks on a failed conflict refresh and recovers classification through one Account retry", async () => {
    const user = userEvent.setup();
    const originalSource = {
      id: "66666666-6666-4666-8666-6666666666b1",
      name: "Source wallet",
      status: "active" as const,
    };
    const originalDestination = {
      id: "66666666-6666-4666-8666-6666666666b2",
      name: "Destination wallet",
      status: "active" as const,
    };
    const alternateSource = {
      id: "66666666-6666-4666-8666-6666666666b3",
      name: "Alternate source",
      status: "active" as const,
    };
    const alternateDestination = {
      id: "66666666-6666-4666-8666-6666666666b4",
      name: "Alternate destination",
      status: "active" as const,
    };
    const original = transferOriginal(originalSource, originalDestination);
    const initialAccounts = [
      fullAccountRecord(originalSource),
      fullAccountRecord(originalDestination),
      fullAccountRecord(alternateSource),
      fullAccountRecord(alternateDestination),
    ];
    const conflictAccounts = initialAccounts.map((item) =>
      item.id === alternateSource.id
        ? { ...item, status: "archived" as const }
        : item,
    );
    let conflicted = false;
    let failRefresh = false;
    let puts = 0;
    let submitted: unknown;
    mockLedger();
    server.use(
      getGetFinanceTransactionMockHandler(original),
      http.get("*/api/finance/ledgers/:ledgerId/accounts", () => {
        if (failRefresh)
          return HttpResponse.json({ detail: "Unavailable" }, { status: 503 });
        return HttpResponse.json(
          conflicted ? conflictAccounts : initialAccounts,
        );
      }),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([{ code: "USD", minorUnit: 2 }]),
      http.put(
        "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
        async ({ request }) => {
          if (puts++ === 0) {
            conflicted = true;
            failRefresh = true;
            return HttpResponse.json(
              {
                type: "about:blank",
                title: "Conflict",
                status: 409,
                code: "finance_account_archived",
                detail: "A selected Account is archived.",
              },
              { status: 409 },
            );
          }
          const body = (await request.json()) as Parameters<
            typeof transferResponseFromBody
          >[0];
          submitted = body;
          return HttpResponse.json(
            transferResponseFromBody(body, conflictAccounts),
          );
        },
      ),
    );
    renderRoute(`/finance/transactions/${transactionId}?ledger=${ledgerId}`);
    await user.click(
      await screen.findByRole("button", { name: /^编辑：Internal Transfer/ }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "编辑 Internal Transfer",
    });
    const save = within(dialog).getByRole("button", { name: "保存更改" });
    await waitFor(() => expect(save).toBeEnabled());
    const sourceChoice = within(dialog).getByRole("combobox", {
      name: "转出 Account",
    });
    const destinationChoice = within(dialog).getByRole("combobox", {
      name: "转入 Account",
    });
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    await user.selectOptions(sourceChoice, alternateSource.id);
    await user.clear(note);
    await user.type(note, "Keep refresh failure draft");
    await user.click(save);
    const retry = await within(dialog).findByRole("button", {
      name: "重试加载Account",
    });
    expect(within(dialog).getAllByRole("button", { name: /重试/ })).toEqual([
      retry,
    ]);
    await waitFor(() =>
      expect(
        within(dialog).getByText("无法刷新引用数据。请先重试再保存。"),
      ).toBeVisible(),
    );
    expect(save).toBeDisabled();
    expect(sourceChoice).not.toHaveAttribute("aria-invalid", "true");
    expect(destinationChoice).not.toHaveAttribute("aria-invalid", "true");
    expect(sourceChoice).toHaveValue(alternateSource.id);
    expect(destinationChoice).toHaveValue(originalDestination.id);
    expect(note).toHaveValue("Keep refresh failure draft");
    expect(puts).toBe(1);
    failRefresh = false;
    await user.click(retry);
    const sourceMessage =
      "所选转出 Account 已归档，无法保存此替换。请重新选择原有转出 Account 或已启用的 Account 后重试；当前草稿已保留。";
    await waitFor(() =>
      expect(sourceChoice).toHaveAccessibleErrorMessage(sourceMessage),
    );
    await waitFor(() => expect(sourceChoice).toHaveFocus());
    expect(sourceChoice).toHaveAttribute("aria-invalid", "true");
    expect(destinationChoice).not.toHaveAttribute("aria-invalid", "true");
    expect(note).toHaveValue("Keep refresh failure draft");
    expect(save).toBeEnabled();
    await user.selectOptions(sourceChoice, originalSource.id);
    await user.click(save);
    await waitFor(() =>
      expect(submitted).toEqual({
        amount: money,
        destinationAccountId: originalDestination.id,
        kind: "internalTransfer",
        note: "Keep refresh failure draft",
        sourceAccountId: originalSource.id,
        transactionDate: "2026-08-16",
      }),
    );
    expect(puts).toBe(2);
  });

  it("ignores a stale conflict refresh after the transfer draft changes", async () => {
    const user = userEvent.setup();
    const originalSource = {
      id: "66666666-6666-4666-8666-6666666666c1",
      name: "Source wallet",
      status: "active" as const,
    };
    const originalDestination = {
      id: "66666666-6666-4666-8666-6666666666c2",
      name: "Destination wallet",
      status: "active" as const,
    };
    const alternateSource = {
      id: "66666666-6666-4666-8666-6666666666c3",
      name: "Alternate source",
      status: "active" as const,
    };
    const original = transferOriginal(originalSource, originalDestination);
    const initialAccounts = [
      fullAccountRecord(originalSource),
      fullAccountRecord(originalDestination),
      fullAccountRecord(alternateSource),
    ];
    const conflictAccounts = initialAccounts.map((item) =>
      item.id === alternateSource.id
        ? { ...item, status: "archived" as const }
        : item,
    );
    let conflicted = false;
    let holdAccounts = false;
    let releaseAccounts!: () => void;
    let puts = 0;
    let submitted: unknown;
    const accountGate = new Promise<void>((resolve) => {
      releaseAccounts = resolve;
    });
    mockLedger();
    server.use(
      getGetFinanceTransactionMockHandler(original),
      http.get("*/api/finance/ledgers/:ledgerId/accounts", async () => {
        if (holdAccounts) await accountGate;
        return HttpResponse.json(
          conflicted ? conflictAccounts : initialAccounts,
        );
      }),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([{ code: "USD", minorUnit: 2 }]),
      http.put(
        "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
        async ({ request }) => {
          if (puts++ === 0) {
            conflicted = true;
            holdAccounts = true;
            return HttpResponse.json(
              {
                type: "about:blank",
                title: "Conflict",
                status: 409,
                code: "finance_account_archived",
                detail: "A selected Account is archived.",
              },
              { status: 409 },
            );
          }
          const body = (await request.json()) as Parameters<
            typeof transferResponseFromBody
          >[0];
          submitted = body;
          return HttpResponse.json(
            transferResponseFromBody(body, conflictAccounts),
          );
        },
      ),
    );
    renderRoute(`/finance/transactions/${transactionId}?ledger=${ledgerId}`);
    await user.click(
      await screen.findByRole("button", { name: /^编辑：Internal Transfer/ }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "编辑 Internal Transfer",
    });
    const save = within(dialog).getByRole("button", { name: "保存更改" });
    await waitFor(() => expect(save).toBeEnabled());
    const sourceChoice = within(dialog).getByRole("combobox", {
      name: "转出 Account",
    });
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    await user.selectOptions(sourceChoice, alternateSource.id);
    await user.clear(note);
    await user.type(note, "Draft before stale refresh");
    await user.click(save);
    await waitFor(() => expect(sourceChoice).toHaveValue(alternateSource.id));
    expect(save).toBeDisabled();
    await user.selectOptions(sourceChoice, originalSource.id);
    expect(save).toBeEnabled();
    releaseAccounts();
    await waitFor(() =>
      expect(
        within(dialog).getByRole("combobox", { name: "转出 Account" }),
      ).toHaveValue(originalSource.id),
    );
    expect(sourceChoice).not.toHaveAttribute("aria-invalid", "true");
    expect(within(dialog).queryByRole("alert")).not.toBeInTheDocument();
    expect(note).toHaveValue("Draft before stale refresh");
    await user.click(save);
    await waitFor(() =>
      expect(submitted).toEqual({
        amount: money,
        destinationAccountId: originalDestination.id,
        kind: "internalTransfer",
        note: "Draft before stale refresh",
        sourceAccountId: originalSource.id,
        transactionDate: "2026-08-16",
      }),
    );
    expect(puts).toBe(2);
  });

  it("marks an archived original destination incompatible across currency changes and restores its legal role", async () => {
    const user = userEvent.setup();
    const originalSource = {
      id: "66666666-6666-4666-8666-6666666666d1",
      name: "Source wallet",
      status: "active" as const,
    };
    const archivedDestination = {
      id: "66666666-6666-4666-8666-6666666666d2",
      name: "Old destination",
      status: "archived" as const,
    };
    const cnySource = {
      id: "66666666-6666-4666-8666-6666666666d3",
      name: "CNY source",
      status: "active" as const,
    };
    const cnyDestination = {
      id: "66666666-6666-4666-8666-6666666666d4",
      name: "CNY destination",
      status: "active" as const,
    };
    const original = transferOriginal(originalSource, archivedDestination);
    const accounts = [
      fullAccountRecord(originalSource),
      fullAccountRecord(archivedDestination),
      fullAccountRecord({ ...cnySource, currency: "CNY" }),
      fullAccountRecord({ ...cnyDestination, currency: "CNY" }),
    ];
    let puts = 0;
    let submitted: unknown;
    mockLedger();
    server.use(
      getGetFinanceTransactionMockHandler(original),
      getListFinanceAccountsMockHandler(accounts),
      getListFinanceCategoriesMockHandler([]),
      getListFinanceCurrenciesMockHandler([
        { code: "USD", minorUnit: 2 },
        { code: "CNY", minorUnit: 2 },
      ]),
      http.put(
        "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
        async ({ request }) => {
          puts += 1;
          const body = (await request.json()) as Parameters<
            typeof transferResponseFromBody
          >[0];
          submitted = body;
          return HttpResponse.json({
            ...original,
            note: body.note,
          });
        },
      ),
    );
    renderRoute(`/finance/transactions/${transactionId}?ledger=${ledgerId}`);
    await user.click(
      await screen.findByRole("button", { name: /^编辑：Internal Transfer/ }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "编辑 Internal Transfer",
    });
    const save = within(dialog).getByRole("button", { name: "保存更改" });
    await waitFor(() => expect(save).toBeEnabled());
    const sourceChoice = within(dialog).getByRole("combobox", {
      name: "转出 Account",
    });
    const destinationChoice = within(dialog).getByRole("combobox", {
      name: "转入 Account",
    });
    const originalDestinationOption = within(destinationChoice).getByRole(
      "option",
      {
        name: "Old destination（已归档） · USD",
      },
    );
    expect(originalDestinationOption).not.toBeDisabled();
    expect(destinationChoice).toHaveValue(archivedDestination.id);
    await user.selectOptions(sourceChoice, cnySource.id);
    expect(destinationChoice).toHaveValue(archivedDestination.id);
    expect(
      within(destinationChoice).getByRole("option", {
        name: `Old destination（已归档）（Account ID ${archivedDestination.id}）（不可用）`,
      }),
    ).toBeDisabled();
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    await user.clear(note);
    await user.type(note, "Keep compatibility draft");
    await user.click(save);
    await waitFor(() =>
      expect(destinationChoice).toHaveAccessibleErrorMessage(
        "请选择与转出 Account 币种相同的转入 Account。",
      ),
    );
    await waitFor(() => expect(destinationChoice).toHaveFocus());
    expect(puts).toBe(0);
    expect(destinationChoice).toHaveValue(archivedDestination.id);
    expect(note).toHaveValue("Keep compatibility draft");
    await user.selectOptions(sourceChoice, originalSource.id);
    await waitFor(() =>
      expect(
        within(destinationChoice).getByRole("option", {
          name: "Old destination（已归档） · USD",
        }),
      ).not.toBeDisabled(),
    );
    await waitFor(() =>
      expect(destinationChoice).not.toHaveAttribute("aria-invalid", "true"),
    );
    expect(destinationChoice).toHaveValue(archivedDestination.id);
    await user.click(save);
    await waitFor(() =>
      expect(submitted).toEqual({
        amount: money,
        destinationAccountId: archivedDestination.id,
        kind: "internalTransfer",
        note: "Keep compatibility draft",
        sourceAccountId: originalSource.id,
        transactionDate: "2026-08-16",
      }),
    );
    expect(puts).toBe(1);
  });

  it("keeps an ambiguous Internal Transfer Account conflict on the form", async () => {
    const user = userEvent.setup();
    mockLedger();
    mockEditReferences();
    server.use(
      getGetFinanceTransactionMockHandler(transactions[2]!),
      http.put(
        "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
        () =>
          HttpResponse.json(
            {
              type: "about:blank",
              title: "Conflict",
              status: 409,
              code: "finance_account_archived",
              detail: "A selected Account is archived.",
            },
            { status: 409 },
          ),
      ),
    );
    renderRoute(`/finance/transactions/${transactionId}?ledger=${ledgerId}`);
    await user.click(
      await screen.findByRole("button", { name: /^编辑：Internal Transfer/ }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "编辑 Internal Transfer",
    });
    await waitFor(() =>
      expect(
        within(dialog).getByRole("button", { name: "保存更改" }),
      ).toBeEnabled(),
    );
    await user.clear(within(dialog).getByRole("textbox", { name: "备注" }));
    await user.type(
      within(dialog).getByRole("textbox", { name: "备注" }),
      "keep transfer draft",
    );
    await user.click(within(dialog).getByRole("button", { name: "保存更改" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      /转出或转入 Account 已归档/,
    );
    expect(
      within(dialog).getByRole("combobox", { name: "转出 Account" }),
    ).not.toHaveAttribute("aria-invalid", "true");
    expect(
      within(dialog).getByRole("combobox", { name: "转入 Account" }),
    ).not.toHaveAttribute("aria-invalid", "true");
    expect(within(dialog).getByRole("textbox", { name: "备注" })).toHaveValue(
      "keep transfer draft",
    );
  });

  it("exits obsolete edit state on replacement 404 without recreating the Transaction", async () => {
    const user = userEvent.setup();
    mockLedger();
    mockEditReferences();
    server.use(
      getGetFinanceTransactionMockHandler(transactions[0]!),
      http.put(
        "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
        () =>
          HttpResponse.json(
            {
              type: "about:blank",
              title: "Not Found",
              status: 404,
              code: "finance_transaction_not_found",
              detail: "Transaction not found.",
            },
            { status: 404 },
          ),
      ),
    );
    renderRoute(`/finance/transactions/${transactionId}?ledger=${ledgerId}`);
    await user.click(
      await screen.findByRole("button", { name: /^编辑：收入/ }),
    );
    const dialog = await screen.findByRole("dialog", { name: "编辑收入" });
    await waitFor(() =>
      expect(
        within(dialog).getByRole("button", { name: "保存更改" }),
      ).toBeEnabled(),
    );
    await user.click(within(dialog).getByRole("button", { name: "保存更改" }));
    expect(
      await screen.findByRole("heading", { name: "Transaction 不可用" }),
    ).toBeVisible();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(
      screen.getAllByRole("link", { name: "前往 Transactions" }).at(-1),
    ).toHaveAttribute("href", `/finance/transactions?ledger=${ledgerId}`);
  });

  it("preserves entered values after a kind-immutable conflict", async () => {
    const user = userEvent.setup();
    mockLedger();
    mockEditReferences();
    server.use(
      getGetFinanceTransactionMockHandler(transactions[0]!),
      http.put(
        "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
        () =>
          HttpResponse.json(
            {
              type: "about:blank",
              title: "Conflict",
              status: 409,
              code: "finance_transaction_kind_immutable",
              detail: "Kind is immutable.",
            },
            { status: 409 },
          ),
      ),
    );
    renderRoute(`/finance/transactions/${transactionId}?ledger=${ledgerId}`);
    await user.click(
      await screen.findByRole("button", { name: /^编辑：收入/ }),
    );
    const dialog = await screen.findByRole("dialog", { name: "编辑收入" });
    await waitFor(() =>
      expect(
        within(dialog).getByRole("button", { name: "保存更改" }),
      ).toBeEnabled(),
    );
    await user.clear(within(dialog).getByRole("textbox", { name: "备注" }));
    await user.type(
      within(dialog).getByRole("textbox", { name: "备注" }),
      "keep this draft",
    );
    await user.click(within(dialog).getByRole("button", { name: "保存更改" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      /类型已改变/,
    );
    expect(within(dialog).getByRole("textbox", { name: "备注" })).toHaveValue(
      "keep this draft",
    );
    expect(screen.getByRole("dialog", { name: "编辑收入" })).toBeVisible();
  });

  it("opens Edit directly from filtered history and removes an item that no longer matches", async () => {
    const user = userEvent.setup();
    const original = transactions[1]!;
    if (original.kind !== "expense")
      throw new Error("Expected Expense fixture");
    let replaced = false;
    mockLedger();
    mockEditReferences();
    server.use(
      getListFinanceTransactionsMockHandler(() => ({
        items: replaced ? [] : [original],
        nextCursor: null,
      })),
      getGetFinanceTransactionMockHandler(original),
      http.put(
        "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
        () => {
          replaced = true;
          return HttpResponse.json({
            ...original,
            categoryAllocations: [{ amount: money, category: null }],
          });
        },
      ),
    );
    renderRoute(
      `/finance/transactions?ledger=${ledgerId}&category_id=${original.categoryAllocations[0]!.category!.id}`,
    );
    await chooseHistoryAction(
      user,
      "expense",
      "2026-08-16",
      transactionId,
      "编辑",
    );
    const dialog = await screen.findByRole("dialog", { name: "编辑支出" });
    await waitFor(() =>
      expect(
        within(dialog).getByRole("combobox", { name: "Category" }),
      ).toBeEnabled(),
    );
    await user.selectOptions(
      within(dialog).getByRole("combobox", { name: "Category" }),
      "",
    );
    await user.click(within(dialog).getByRole("button", { name: "保存更改" }));
    expect(
      await screen.findByRole("heading", { name: "没有匹配的 Transaction" }),
    ).toBeVisible();
    expect(
      screen.queryByRole("row", { name: /^支出，/ }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("已更新支出。");
  });

  it("rejects an Account that archives during preflight without changing the draft or sending PUT", async () => {
    const user = userEvent.setup();
    let reads = 0;
    let puts = 0;
    mockLedger();
    mockEditReferences();
    server.use(
      getGetFinanceTransactionMockHandler(transactions[0]!),
      getListFinanceAccountsMockHandler(() => {
        reads++;
        return [
          fullAccount(account),
          {
            ...fullAccount(otherAccount),
            status: reads > 1 ? "archived" : "active",
          },
        ];
      }),
      http.put(
        "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
        () => {
          puts++;
          return HttpResponse.json(transactions[0]!);
        },
      ),
    );
    renderRoute(`/finance/transactions/${transactionId}?ledger=${ledgerId}`);
    await user.click(
      await screen.findByRole("button", { name: /^编辑：收入/ }),
    );
    const dialog = await screen.findByRole("dialog", { name: "编辑收入" });
    const accountChoice = within(dialog).getByRole("combobox", {
      name: "Account",
    });
    await waitFor(() => expect(accountChoice).toBeEnabled());
    await user.selectOptions(accountChoice, otherAccount.id);
    await user.click(within(dialog).getByRole("button", { name: "保存更改" }));
    await waitFor(() =>
      expect(accountChoice).toHaveAccessibleErrorMessage(
        "请选择原有 Account 或已启用的 Account。",
      ),
    );
    expect(accountChoice).toHaveValue(otherAccount.id);
    expect(within(dialog).getByRole("textbox", { name: "金额" })).toHaveValue(
      money.amount,
    );
    expect(puts).toBe(0);
  });

  it("blocks a corrected Account currency instead of retargeting exact Money", async () => {
    const user = userEvent.setup();
    let reads = 0;
    let puts = 0;
    mockLedger();
    mockEditReferences();
    server.use(
      getGetFinanceTransactionMockHandler(transactions[0]!),
      getListFinanceAccountsMockHandler(() => {
        reads++;
        return [
          fullAccount(account),
          reads > 1
            ? {
                ...fullAccount(otherAccount),
                currency: "CNY" as const,
                currentBalance: { amount: "0.00", currency: "CNY" as const },
                openingBalance: { amount: "0.00", currency: "CNY" as const },
              }
            : fullAccount(otherAccount),
        ];
      }),
      getListFinanceCurrenciesMockHandler([
        { code: "USD", minorUnit: 2 },
        { code: "CNY", minorUnit: 2 },
      ]),
      http.put(
        "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
        () => {
          puts++;
          return HttpResponse.json(transactions[0]!);
        },
      ),
    );
    renderRoute(`/finance/transactions/${transactionId}?ledger=${ledgerId}`);
    await user.click(
      await screen.findByRole("button", { name: /^编辑：收入/ }),
    );
    const dialog = await screen.findByRole("dialog", { name: "编辑收入" });
    const accountChoice = within(dialog).getByRole("combobox", {
      name: "Account",
    });
    await waitFor(() => expect(accountChoice).toBeEnabled());
    await user.selectOptions(accountChoice, otherAccount.id);
    expect(within(dialog).getByText("金额币种：USD。")).toBeVisible();
    await user.click(within(dialog).getByRole("button", { name: "保存更改" }));
    await waitFor(() =>
      expect(accountChoice).toHaveAccessibleErrorMessage(
        "所选 Account 的币种已改变。请重新选择后再保存。",
      ),
    );
    expect(accountChoice).toHaveValue(otherAccount.id);
    expect(within(dialog).getByRole("textbox", { name: "金额" })).toHaveValue(
      money.amount,
    );
    expect(puts).toBe(0);
  });

  it("preserves entered values after a protected Transaction rejection", async () => {
    const user = userEvent.setup();
    mockLedger();
    mockEditReferences();
    server.use(
      getGetFinanceTransactionMockHandler(transactions[0]!),
      http.put(
        "*/api/finance/ledgers/:ledgerId/transactions/:transactionId",
        () =>
          HttpResponse.json(
            {
              type: "about:blank",
              title: "Conflict",
              status: 409,
              code: "finance_linked_record_protected",
              detail: "Transaction belongs to a confirmed Advance.",
            },
            { status: 409 },
          ),
      ),
    );
    renderRoute(`/finance/transactions/${transactionId}?ledger=${ledgerId}`);
    const editButton = await screen.findByRole("button", {
      name: /^编辑：收入/,
    });
    await user.click(editButton);
    const dialog = await screen.findByRole("dialog", { name: "编辑收入" });
    await waitFor(() =>
      expect(
        within(dialog).getByRole("button", { name: "保存更改" }),
      ).toBeEnabled(),
    );
    const note = within(dialog).getByRole("textbox", { name: "备注" });
    await user.clear(note);
    await user.type(note, "keep protected draft");
    await user.click(within(dialog).getByRole("button", { name: "保存更改" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "此 Transaction 受已确认的关联记录保护，无法编辑。取消即可保持原记录不变。",
    );
    expect(note).toHaveValue("keep protected draft");
    expect(dialog).toBeVisible();
    expect(
      screen.queryByRole("heading", { name: "Transaction 不可用" }),
    ).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "取消" }));
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    expect(editButton).toHaveFocus();
  });

  it("distinguishes an archived Category named 未分类 from explicit Uncategorized in edit", async () => {
    const user = userEvent.setup();
    const categoryId = "44444444-4444-4444-8444-444444444444";
    const original = {
      ...transactions[1]!,
      categoryAllocations: [
        {
          amount: money,
          category: {
            id: categoryId,
            name: "未分类",
            status: "archived" as const,
          },
        },
      ],
    };
    mockLedger();
    mockEditReferences();
    server.use(
      getGetFinanceTransactionMockHandler(original),
      getListFinanceCategoriesMockHandler([
        { id: categoryId, name: "未分类", status: "archived" },
        {
          id: "77777777-7777-4777-8777-777777777777",
          name: "餐饮",
          status: "active",
        },
      ]),
    );
    renderRoute(`/finance/transactions/${transactionId}?ledger=${ledgerId}`);
    await user.click(
      await screen.findByRole("button", { name: /^编辑：支出/ }),
    );
    const dialog = await screen.findByRole("dialog", { name: "编辑支出" });
    const category = within(dialog).getByRole("combobox", { name: "Category" });
    await waitFor(() => expect(category).toBeEnabled());
    expect(
      within(category).getByRole("option", { name: "未分类" }),
    ).toHaveValue("");
    const archivedOption = within(category).getByRole("option", {
      name: `未分类（已归档）（Category ID ${categoryId}）`,
    });
    expect(archivedOption).toHaveValue(categoryId);
    expect(archivedOption).toBeEnabled();
    expect(category).toHaveValue(categoryId);
    expect(
      within(category).getByRole("option", { name: "餐饮" }),
    ).toBeInTheDocument();
    expect(category).toHaveAccessibleDescription(
      "原有已归档的 Category 可保留；其他选择必须是已启用的 Category 或未分类。 所选 Category 已归档。",
    );
  });
});
