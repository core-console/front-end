import { useMutationState } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router";

import {
  useListFinanceAccounts,
  useListFinanceCategories,
  useListFinanceCurrencies,
} from "@/api/generated/core-console";
import {
  AccountResponse,
  CategoryResponse,
  CurrencyResponse,
  ListFinanceTransactionsParams,
} from "@/api/generated/schemas";
import type { FinanceTransactionResponseOutput } from "@/api/generated/schemas";
import { BalanceAdjustmentFormDialog } from "@/components/finance/balance-adjustment-form-dialog";
import {
  buildFinanceSearch,
  type FinanceRouteState,
  type PortableFinanceState,
} from "@/components/finance/finance-route-state";
import { InternalTransferFormDialog } from "@/components/finance/internal-transfer-form-dialog";
import { TransactionFormDialog } from "@/components/finance/transaction-form-dialog";
import { TransactionDependencyStatus } from "@/components/finance/transaction-dependency-status";
import { TransactionHistory } from "@/components/finance/transaction-history";
import { glossary, messages } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";

type OrdinaryTransactionKind = "expense" | "income";
type RecordTransactionKind =
  OrdinaryTransactionKind | "balanceAdjustment" | "internalTransfer";
type TransactionKind = NonNullable<ListFinanceTransactionsParams["kind"]>;
type AppliedFilters = {
  portable: PortableFinanceState;
  resource: FinanceRouteState["resource"];
};
type FilterDraft = {
  accountId: string;
  category: string;
  from: string;
  kind: "" | TransactionKind;
  to: string;
};

const transactionKindLabels = {
  balanceAdjustment: "Balance Adjustment",
  expense: "Expense",
  income: "Income",
  internalTransfer: "Internal Transfer",
} as const;

function referenceLabel(reference: { name: string; status: string }) {
  return `${reference.name}${
    reference.status === "archived" ? " (archived)" : ""
  }`;
}

function filtersToDraft(filters: AppliedFilters): FilterDraft {
  return {
    accountId: filters.resource.accountId ?? "",
    category:
      filters.portable.uncategorized === "true"
        ? "uncategorized"
        : filters.resource.categoryId
          ? `category:${filters.resource.categoryId}`
          : "",
    from: filters.portable.from ?? "",
    kind: (filters.portable.kind as TransactionKind | undefined) ?? "",
    to: filters.portable.to ?? "",
  };
}

function appliedFilterKey(filters: AppliedFilters) {
  return [
    filters.portable.from,
    filters.portable.to,
    filters.portable.kind,
    filters.portable.uncategorized,
    filters.resource.accountId,
    filters.resource.categoryId,
  ].join("|");
}

function transactionMutationLedgerId(variables: unknown) {
  if (
    typeof variables !== "object" ||
    variables === null ||
    !("ledgerId" in variables) ||
    typeof variables.ledgerId !== "string"
  ) {
    return undefined;
  }
  return variables.ledgerId;
}

function RecordTransactionMenu({
  disabled,
  id,
  onSelect,
  transferAvailable,
}: {
  disabled: boolean;
  id: string;
  onSelect: (kind: RecordTransactionKind, invoker: HTMLButtonElement) => void;
  transferAvailable: boolean;
}) {
  const selectKind = (kind: RecordTransactionKind) => {
    const invoker = document.getElementById(id);
    if (invoker instanceof HTMLButtonElement) onSelect(kind, invoker);
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button disabled={disabled} id={id} lang="en" size="sm" />}
      >
        Record transaction
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" lang="en">
        <DropdownMenuGroup>
          <DropdownMenuItem onClick={() => selectKind("expense")}>
            Expense
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => selectKind("income")}>
            Income
          </DropdownMenuItem>
          <DropdownMenuItem
            disabled={!transferAvailable}
            onClick={() => selectKind("internalTransfer")}
          >
            Internal Transfer
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => selectKind("balanceAdjustment")}>
            Balance Adjustment
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function FilterForm({
  accounts,
  accountsUnavailable,
  appliedFilters,
  categories,
  ledgerId,
}: {
  accounts: AccountResponse[];
  accountsUnavailable: boolean;
  appliedFilters: AppliedFilters;
  categories: CategoryResponse[];
  ledgerId: string;
}) {
  const navigate = useNavigate();
  const [draft, setDraft] = useState<FilterDraft>(() =>
    filtersToDraft(appliedFilters),
  );
  const [dateError, setDateError] = useState("");
  const fromDateRef = useRef<HTMLInputElement | null>(null);

  const apply = () => {
    if (draft.from && draft.to && draft.from > draft.to) {
      setDateError("From date must be on or before To date.");
      fromDateRef.current?.focus();
      return;
    }

    setDateError("");
    const categoryId = draft.category.startsWith("category:")
      ? draft.category.slice("category:".length)
      : undefined;
    navigate(
      `/finance/transactions${buildFinanceSearch(
        ledgerId,
        {
          date: appliedFilters.portable.date,
          ...(draft.from ? { from: draft.from } : {}),
          ...(draft.kind ? { kind: draft.kind } : {}),
          month: appliedFilters.portable.month,
          ...(draft.to ? { to: draft.to } : {}),
          ...(draft.category === "uncategorized"
            ? { uncategorized: "true" }
            : {}),
        },
        {
          ...(draft.accountId ? { accountId: draft.accountId } : {}),
          ...(categoryId ? { categoryId } : {}),
        },
      )}`,
    );
  };

  const clear = () => {
    setDraft({ accountId: "", category: "", from: "", kind: "", to: "" });
    setDateError("");
    navigate(
      `/finance/transactions${buildFinanceSearch(ledgerId, {
        date: appliedFilters.portable.date,
        month: appliedFilters.portable.month,
      })}`,
    );
  };

  return (
    <form
      aria-label="Transaction filters"
      className="flex min-w-0 flex-col gap-3 rounded-lg border border-border bg-card p-4"
      onSubmit={(event) => {
        event.preventDefault();
        apply();
      }}
    >
      <FieldGroup className="grid min-w-0 gap-3 md:grid-cols-2 xl:grid-cols-5">
        <Field data-invalid={dateError ? true : undefined}>
          <FieldLabel htmlFor="transaction-filter-from">From date</FieldLabel>
          <Input
            aria-describedby={dateError ? "transaction-date-error" : undefined}
            aria-invalid={dateError ? true : undefined}
            id="transaction-filter-from"
            onChange={(event) =>
              setDraft((current) => ({
                ...current,
                from: event.target.value,
              }))
            }
            ref={fromDateRef}
            type="date"
            value={draft.from}
          />
        </Field>
        <Field data-invalid={dateError ? true : undefined}>
          <FieldLabel htmlFor="transaction-filter-to">To date</FieldLabel>
          <Input
            aria-invalid={dateError ? true : undefined}
            id="transaction-filter-to"
            onChange={(event) =>
              setDraft((current) => ({
                ...current,
                to: event.target.value,
              }))
            }
            type="date"
            value={draft.to}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="transaction-filter-account">Account</FieldLabel>
          <NativeSelect
            disabled={accountsUnavailable}
            id="transaction-filter-account"
            onChange={(event) =>
              setDraft((current) => ({
                ...current,
                accountId: event.target.value,
              }))
            }
            value={draft.accountId}
          >
            <NativeSelectOption value="">All Accounts</NativeSelectOption>
            {draft.accountId &&
            !accounts.some((account) => account.id === draft.accountId) ? (
              <NativeSelectOption value={draft.accountId}>
                Selected Account unavailable
              </NativeSelectOption>
            ) : null}
            {accounts.map((account) => (
              <NativeSelectOption key={account.id} value={account.id}>
                {referenceLabel(account)}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
        <Field>
          <FieldLabel htmlFor="transaction-filter-kind">
            Transaction kind
          </FieldLabel>
          <NativeSelect
            id="transaction-filter-kind"
            onChange={(event) =>
              setDraft((current) => ({
                ...current,
                kind: event.target.value as FilterDraft["kind"],
              }))
            }
            value={draft.kind}
          >
            <NativeSelectOption value="">All kinds</NativeSelectOption>
            <NativeSelectOption value="income">Income</NativeSelectOption>
            <NativeSelectOption value="expense">Expense</NativeSelectOption>
            <NativeSelectOption value="internalTransfer">
              Internal Transfer
            </NativeSelectOption>
            <NativeSelectOption value="balanceAdjustment">
              Balance Adjustment
            </NativeSelectOption>
          </NativeSelect>
        </Field>
        <Field>
          <FieldLabel htmlFor="transaction-filter-category">
            Category
          </FieldLabel>
          <NativeSelect
            id="transaction-filter-category"
            onChange={(event) =>
              setDraft((current) => ({
                ...current,
                category: event.target.value,
              }))
            }
            value={draft.category}
          >
            <NativeSelectOption value="">All Categories</NativeSelectOption>
            <NativeSelectOption value="uncategorized">
              Uncategorized
            </NativeSelectOption>
            {draft.category.startsWith("category:") &&
            !categories.some(
              (category) => `category:${category.id}` === draft.category,
            ) ? (
              <NativeSelectOption value={draft.category}>
                Selected Category unavailable
              </NativeSelectOption>
            ) : null}
            {categories.map((category) => (
              <NativeSelectOption
                key={category.id}
                value={`category:${category.id}`}
              >
                {referenceLabel(category)}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
      </FieldGroup>
      {dateError ? (
        <p
          className="text-sm text-destructive"
          id="transaction-date-error"
          role="alert"
        >
          {dateError}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <Button aria-label="Apply filters" size="sm" type="submit">
          Apply
        </Button>
        <Button
          aria-label="Clear filters"
          onClick={clear}
          size="sm"
          type="button"
          variant="ghost"
        >
          Clear
        </Button>
        <p className="text-sm text-muted-foreground">
          Editing filters does not change results until Apply.
        </p>
      </div>
    </form>
  );
}

export function TransactionsDestination({
  ledgerId,
  portable,
  resource,
}: {
  ledgerId: string;
  portable: PortableFinanceState;
  resource: FinanceRouteState["resource"];
}) {
  const navigate = useNavigate();
  const [dialogKind, setDialogKind] = useState<RecordTransactionKind | null>(
    null,
  );
  const dialogInvoker = useRef<HTMLButtonElement | null>(null);
  const focusRestorePending = useRef(false);
  const appliedFilters = useMemo<AppliedFilters>(
    () => ({
      portable: {
        date: portable.date,
        from: portable.from,
        kind: portable.kind,
        month: portable.month,
        to: portable.to,
        uncategorized: portable.uncategorized,
      },
      resource: {
        accountId: resource.accountId,
        categoryId: resource.categoryId,
      },
    }),
    [
      portable.from,
      portable.date,
      portable.kind,
      portable.month,
      portable.to,
      portable.uncategorized,
      resource.accountId,
      resource.categoryId,
    ],
  );
  const params = useMemo(
    () =>
      ListFinanceTransactionsParams.parse({
        accountId: resource.accountId,
        categoryId: resource.categoryId,
        fromDate: portable.from,
        kind: portable.kind,
        toDate: portable.to,
        uncategorized: portable.uncategorized === "true" ? true : undefined,
      }),
    [
      portable.from,
      portable.kind,
      portable.to,
      portable.uncategorized,
      resource.accountId,
      resource.categoryId,
    ],
  );
  const accountsQuery = useListFinanceAccounts(ledgerId, {
    query: {
      select: (response) => AccountResponse.array().parse(response.data),
    },
  });
  const categoriesQuery = useListFinanceCategories(ledgerId, {
    query: {
      select: (response) => CategoryResponse.array().parse(response.data),
    },
  });
  const currenciesQuery = useListFinanceCurrencies({
    query: {
      select: (response) => CurrencyResponse.array().parse(response.data),
    },
  });
  const pendingTransactionVariables = useMutationState({
    filters: { mutationKey: ["createFinanceTransaction"], status: "pending" },
    select: (mutation) => mutation.state.variables,
  });
  const createPending = pendingTransactionVariables.some(
    (variables) => transactionMutationLedgerId(variables) === ledgerId,
  );
  const pendingAdjustmentVariables = useMutationState({
    filters: { mutationKey: ["createBalanceAdjustment"], status: "pending" },
    select: (mutation) => mutation.state.variables,
  });
  const adjustmentPending = pendingAdjustmentVariables.some(
    (variables) => transactionMutationLedgerId(variables) === ledgerId,
  );
  const workflowPending = createPending || adjustmentPending;
  const activeAccounts = (accountsQuery.data ?? []).filter(
    (account) => account.status === "active",
  );
  const recordAvailable =
    accountsQuery.isSuccess &&
    currenciesQuery.isSuccess &&
    activeAccounts.some((account) =>
      currenciesQuery.data.some(
        (currency) => currency.code === account.currency,
      ),
    ) &&
    !workflowPending;
  const hasCompatibleTransferPair = activeAccounts.some((source) =>
    activeAccounts.some(
      (destination) =>
        destination.id !== source.id &&
        destination.currency === source.currency,
    ),
  );
  const transferAvailable = recordAvailable && hasCompatibleTransferPair;

  useEffect(() => {
    if (!focusRestorePending.current || dialogKind || workflowPending) return;

    const invoker = dialogInvoker.current;
    const recordFallback = document.getElementById(
      "record-transaction-trigger",
    );
    const headingFallback = document.getElementById("finance-title");
    const target =
      [invoker, recordFallback].find(
        (candidate): candidate is HTMLButtonElement =>
          candidate instanceof HTMLButtonElement &&
          candidate.isConnected &&
          !candidate.disabled,
      ) ??
      (headingFallback instanceof HTMLElement && headingFallback.isConnected
        ? headingFallback
        : null);
    if (!target) return;

    target.focus();
    focusRestorePending.current = false;
  }, [dialogKind, recordAvailable, workflowPending]);
  const [announcement, setAnnouncement] = useState<ReactNode>("");
  const hasAppliedFilters = Boolean(
    portable.from ||
    portable.to ||
    portable.kind ||
    portable.uncategorized ||
    resource.accountId ||
    resource.categoryId,
  );
  const appliedAccount = accountsQuery.data?.find(
    (account) => account.id === resource.accountId,
  );
  const appliedCategory = categoriesQuery.data?.find(
    (category) => category.id === resource.categoryId,
  );
  const appliedFilterDescriptions = [
    portable.from ? `From ${portable.from}` : null,
    portable.to ? `To ${portable.to}` : null,
    resource.accountId
      ? `Account ${appliedAccount ? referenceLabel(appliedAccount) : "unavailable"}`
      : null,
    portable.kind
      ? transactionKindLabels[portable.kind as TransactionKind]
      : null,
    portable.uncategorized === "true"
      ? "Uncategorized"
      : resource.categoryId
        ? `Category ${appliedCategory ? referenceLabel(appliedCategory) : "unavailable"}`
        : null,
  ].filter((description): description is string => description !== null);
  const openTransactionDialog = (
    kind: RecordTransactionKind,
    invoker: HTMLButtonElement,
  ) => {
    dialogInvoker.current = invoker;
    setAnnouncement("");
    setDialogKind(kind);
  };
  const closeTransactionDialog = () => {
    focusRestorePending.current = true;
    setDialogKind(null);
  };
  const recordTransaction = async (
    transaction: FinanceTransactionResponseOutput,
  ) => {
    setAnnouncement(
      `${
        transaction.kind === "expense"
          ? "Expense"
          : transaction.kind === "income"
            ? "Income"
            : "Internal Transfer"
      } recorded.`,
    );
  };

  const recordBalanceAdjustment = async (outcome: "created" | "noChange") => {
    setAnnouncement(
      outcome === "created"
        ? "Balance Adjustment recorded."
        : "Balance already matched the target. No Balance Adjustment was created.",
    );
  };

  const dependencyRecovery = (
    <>
      <TransactionDependencyStatus
        label={messages.finance.transactionDependencies.currency}
        query={currenciesQuery}
      />
      <TransactionDependencyStatus
        label={glossary.account}
        query={accountsQuery}
      />
      <TransactionDependencyStatus
        label={glossary.category}
        query={categoriesQuery}
      />
    </>
  );

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div
        aria-label="Transaction history actions"
        className="flex flex-wrap items-center justify-between gap-3"
        role="group"
      >
        <p className="min-w-0 flex-1 text-sm [overflow-wrap:anywhere] text-muted-foreground">
          {hasAppliedFilters
            ? `Applied filters: ${appliedFilterDescriptions.join(" · ")}`
            : "No filters applied. Showing all transactions in backend order."}
        </p>
        <RecordTransactionMenu
          disabled={!recordAvailable}
          id="record-transaction-trigger"
          onSelect={openTransactionDialog}
          transferAvailable={transferAvailable}
        />
      </div>
      {accountsQuery.isSuccess && activeAccounts.length === 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card p-4">
          <p className="text-sm text-muted-foreground">
            Record transaction is unavailable until this Ledger has an active
            Account.
          </p>
          <Button
            nativeButton={false}
            render={
              <Link to={`/finance/accounts${buildFinanceSearch(ledgerId)}`} />
            }
            size="sm"
            variant="outline"
          >
            Manage Accounts
          </Button>
        </div>
      ) : null}
      {accountsQuery.isSuccess &&
      activeAccounts.length > 0 &&
      !hasCompatibleTransferPair ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card p-4">
          <p className="text-sm text-muted-foreground">
            Internal Transfer is unavailable until this Ledger has two active
            Accounts in the same currency.
          </p>
          <Button
            nativeButton={false}
            render={
              <Link to={`/finance/accounts${buildFinanceSearch(ledgerId)}`} />
            }
            size="sm"
            variant="outline"
          >
            Manage Accounts
          </Button>
        </div>
      ) : null}
      {dialogKind ? null : dependencyRecovery}
      <FilterForm
        key={appliedFilterKey(appliedFilters)}
        accounts={accountsQuery.data ?? []}
        accountsUnavailable={accountsQuery.isError}
        appliedFilters={appliedFilters}
        categories={categoriesQuery.data ?? []}
        ledgerId={ledgerId}
      />
      <TransactionHistory
        accounts={accountsQuery.data}
        categories={categoriesQuery.data}
        emptyAction={
          <RecordTransactionMenu
            disabled={!recordAvailable}
            id="record-transaction-empty-trigger"
            onSelect={openTransactionDialog}
            transferAvailable={transferAvailable}
          />
        }
        filterKey={appliedFilterKey(appliedFilters)}
        hasAppliedFilters={hasAppliedFilters}
        ledgerId={ledgerId}
        onAnnounce={setAnnouncement}
        onClearFilters={() =>
          navigate(
            `/finance/transactions${buildFinanceSearch(ledgerId, {
              date: portable.date,
              month: portable.month,
            })}`,
          )
        }
        params={params}
        portable={appliedFilters.portable}
        resource={appliedFilters.resource}
      />
      <p aria-live="polite" className="sr-only" role="status">
        {announcement}
      </p>
      {dialogKind === "balanceAdjustment" ? (
        <BalanceAdjustmentFormDialog
          dependencyRecovery={dependencyRecovery}
          accounts={accountsQuery.data ?? []}
          currencies={currenciesQuery.data ?? []}
          ledgerId={ledgerId}
          onAdjusted={recordBalanceAdjustment}
          onOpenChange={(open) => {
            if (!open) closeTransactionDialog();
          }}
          open
          refreshAccounts={async () => {
            const result = await accountsQuery.refetch();
            return result.isSuccess && !result.isRefetchError
              ? { accounts: result.data, status: "success" }
              : { status: "error" };
          }}
        />
      ) : dialogKind === "internalTransfer" ? (
        <InternalTransferFormDialog
          dependencyRecovery={dependencyRecovery}
          accounts={accountsQuery.data ?? []}
          currencies={currenciesQuery.data ?? []}
          ledgerId={ledgerId}
          onOpenChange={(open) => {
            if (!open) closeTransactionDialog();
          }}
          onRecorded={recordTransaction}
          open
          refreshAccounts={async () => {
            const result = await accountsQuery.refetch();
            return result.isSuccess && !result.isRefetchError
              ? { accounts: result.data, status: "success" }
              : { status: "error" };
          }}
        />
      ) : dialogKind ? (
        <TransactionFormDialog
          dependencyRecovery={dependencyRecovery}
          accounts={accountsQuery.data ?? []}
          categories={categoriesQuery.data ?? []}
          currencies={currenciesQuery.data ?? []}
          kind={dialogKind}
          ledgerId={ledgerId}
          onOpenChange={(open) => {
            if (!open) closeTransactionDialog();
          }}
          onRecorded={recordTransaction}
          open
          refreshReferences={() =>
            Promise.all([accountsQuery.refetch(), categoriesQuery.refetch()])
          }
        />
      ) : null}
    </div>
  );
}
