import { useMutationState } from "@tanstack/react-query";
import {
  Fragment,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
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
import { consumeAccountHistoryJump } from "@/components/finance/account-history-jump";
import { BalanceAdjustmentFormDialog } from "@/components/finance/balance-adjustment-form-dialog";
import {
  buildFinanceSearch,
  type FinanceRouteState,
  type PortableFinanceState,
} from "@/components/finance/finance-route-state";
import { InternalTransferFormDialog } from "@/components/finance/internal-transfer-form-dialog";
import { ReferenceName } from "@/components/finance/reference-name";
import { TransactionFormDialog } from "@/components/finance/transaction-form-dialog";
import { TransactionDependencyStatus } from "@/components/finance/transaction-dependency-status";
import { TransactionHistory } from "@/components/finance/transaction-history";
import { TransactionKindName } from "@/components/finance/transaction-kind-name";
import { buildResourceReferenceLabels } from "@/components/finance/transaction-list-identity";
import {
  overviewKindLabels,
  overviewKindOrder,
  type OverviewTransactionKind,
} from "@/components/finance/overview-transaction-kind";
import {
  glossary,
  locale,
  localizeTerms,
  localizeTermsText,
  messages,
} from "@/lib/i18n";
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

const filterCopy = messages.finance.transactions.filters;
const historyCopy = messages.finance.transactions.history;
const recordingCopy = messages.finance.transactions.recording;
const announcementCopy = messages.finance.overview.announcements;
const quickCopy = messages.finance.quickEntry;
const filterIdentityOptions = {
  activeSuffix: historyCopy.activeSuffix,
  archivedSuffix: historyCopy.archivedSuffix,
  identitySuffix: historyCopy.identitySuffix,
} as const;
const recordKindOrder: readonly OverviewTransactionKind[] = [
  "expense",
  "income",
  "internalTransfer",
  "balanceAdjustment",
];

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
        render={<Button disabled={disabled} id={id} lang={locale} size="sm" />}
      >
        {localizeTerms(recordingCopy.trigger)}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-44" lang={locale}>
        <DropdownMenuGroup>
          {recordKindOrder.map((kind) => (
            <DropdownMenuItem
              disabled={kind === "internalTransfer" && !transferAvailable}
              key={kind}
              onClick={() => selectKind(kind)}
            >
              <TransactionKindName kind={kind} />
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function FilterForm({
  accountLabels,
  accounts,
  accountsPending,
  accountsUnavailable,
  appliedFilters,
  categoryLabels,
  categories,
  categoriesPending,
  ledgerId,
}: {
  accountLabels: ReturnType<typeof buildResourceReferenceLabels>;
  accounts: AccountResponse[];
  accountsPending: boolean;
  accountsUnavailable: boolean;
  appliedFilters: AppliedFilters;
  categoryLabels: ReturnType<typeof buildResourceReferenceLabels>;
  categories: CategoryResponse[];
  categoriesPending: boolean;
  ledgerId: string;
}) {
  const navigate = useNavigate();
  const appliedKey = appliedFilterKey(appliedFilters);
  const appliedKeyRef = useRef(appliedKey);
  const [draft, setDraft] = useState<FilterDraft>(() =>
    filtersToDraft(appliedFilters),
  );
  const [dateError, setDateError] = useState("");
  const fromDateRef = useRef<HTMLInputElement | null>(null);

  useLayoutEffect(() => {
    if (appliedKeyRef.current === appliedKey) return;
    appliedKeyRef.current = appliedKey;
    setDraft(filtersToDraft(appliedFilters));
    setDateError("");
  }, [appliedFilters, appliedKey]);

  const appliedAsDraft = filtersToDraft(appliedFilters);
  const dirty = (Object.keys(draft) as Array<keyof FilterDraft>).some(
    (field) => draft[field] !== appliedAsDraft[field],
  );

  const apply = () => {
    if (draft.from && draft.to && draft.from > draft.to) {
      setDateError(filterCopy.invalidRange);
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
    if (!Object.values(appliedAsDraft).some(Boolean)) return;
    navigate(
      `/finance/transactions${buildFinanceSearch(ledgerId, {
        date: appliedFilters.portable.date,
        month: appliedFilters.portable.month,
      })}`,
    );
  };

  return (
    <form
      aria-label={localizeTermsText(filterCopy.formLabel)}
      className="flex min-w-0 flex-col gap-2 rounded-lg border border-border bg-card p-3"
      lang={locale}
      onSubmit={(event) => {
        event.preventDefault();
        apply();
      }}
    >
      <FieldGroup className="grid min-w-0 items-end gap-x-3 gap-y-2 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-[repeat(5,minmax(0,1fr))_auto]">
        <Field data-invalid={dateError ? true : undefined}>
          <FieldLabel htmlFor="transaction-filter-from">
            {filterCopy.from}
          </FieldLabel>
          <Input
            aria-describedby={dateError ? "transaction-date-error" : undefined}
            aria-invalid={dateError ? true : undefined}
            id="transaction-filter-from"
            onChange={(event) => {
              setDateError("");
              setDraft((current) => ({
                ...current,
                from: event.target.value,
              }));
            }}
            ref={fromDateRef}
            type="date"
            value={draft.from}
          />
        </Field>
        <Field data-invalid={dateError ? true : undefined}>
          <FieldLabel htmlFor="transaction-filter-to">
            {filterCopy.to}
          </FieldLabel>
          <Input
            aria-describedby={dateError ? "transaction-date-error" : undefined}
            aria-invalid={dateError ? true : undefined}
            id="transaction-filter-to"
            onChange={(event) => {
              setDateError("");
              setDraft((current) => ({
                ...current,
                to: event.target.value,
              }));
            }}
            type="date"
            value={draft.to}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="transaction-filter-account">
            {localizeTerms(historyCopy.columns.account)}
          </FieldLabel>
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
            <NativeSelectOption value="">
              {localizeTermsText(filterCopy.allAccounts)}
            </NativeSelectOption>
            {draft.accountId &&
            !accounts.some((account) => account.id === draft.accountId) ? (
              <NativeSelectOption value={draft.accountId}>
                {accountsPending
                  ? localizeTermsText(
                      filterCopy.loadingAccount(draft.accountId),
                    )
                  : localizeTermsText(
                      filterCopy.unavailableAccount(draft.accountId),
                    )}
              </NativeSelectOption>
            ) : null}
            {accounts.map((account) => (
              <NativeSelectOption key={account.id} value={account.id}>
                {accountLabels.text(account)}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
        <Field>
          <FieldLabel htmlFor="transaction-filter-kind">
            {filterCopy.kind}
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
            <NativeSelectOption value="">
              {filterCopy.allKinds}
            </NativeSelectOption>
            {overviewKindOrder.map((kind) => (
              <NativeSelectOption
                key={kind}
                lang={overviewKindLabels[kind].lang}
                value={kind}
              >
                {overviewKindLabels[kind].label}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
        <Field>
          <FieldLabel htmlFor="transaction-filter-category">
            {localizeTerms(historyCopy.columns.category)}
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
            <NativeSelectOption value="">
              {localizeTermsText(filterCopy.allCategories)}
            </NativeSelectOption>
            <NativeSelectOption value="uncategorized">
              {filterCopy.uncategorized}
            </NativeSelectOption>
            {draft.category.startsWith("category:") &&
            !categories.some(
              (category) => `category:${category.id}` === draft.category,
            ) ? (
              <NativeSelectOption value={draft.category}>
                {categoriesPending
                  ? localizeTermsText(
                      filterCopy.loadingCategory(
                        draft.category.slice("category:".length),
                      ),
                    )
                  : localizeTermsText(
                      filterCopy.unavailableCategory(
                        draft.category.slice("category:".length),
                      ),
                    )}
              </NativeSelectOption>
            ) : null}
            {categories.map((category) => (
              <NativeSelectOption
                key={category.id}
                value={`category:${category.id}`}
              >
                {categoryLabels.text(category)}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
        <div className="flex items-end gap-2 md:col-span-2 lg:col-span-1">
          <Button type="submit">{filterCopy.apply}</Button>
          <Button onClick={clear} type="button" variant="ghost">
            {filterCopy.clear}
          </Button>
        </div>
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
      {dirty ? (
        <p className="text-xs text-muted-foreground" role="status">
          {filterCopy.draftHint}
        </p>
      ) : null}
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
  const accountLabels = useMemo(
    () =>
      buildResourceReferenceLabels(
        accountsQuery.data ?? [],
        "Account",
        filterIdentityOptions,
      ),
    [accountsQuery.data],
  );
  const categoryLabels = useMemo(
    () =>
      buildResourceReferenceLabels(
        categoriesQuery.data ?? [],
        "Category",
        filterIdentityOptions,
      ),
    [categoriesQuery.data],
  );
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
  const accounts = accountsQuery.data ?? [];
  const activeAccounts = accounts.filter(
    (account) => account.status === "active",
  );
  const hasArchivedAccounts = accounts.some(
    (account) => account.status === "archived",
  );
  const referencesFresh =
    accountsQuery.isSuccess &&
    categoriesQuery.isSuccess &&
    currenciesQuery.isSuccess &&
    accountsQuery.isFetchedAfterMount &&
    categoriesQuery.isFetchedAfterMount &&
    currenciesQuery.isFetchedAfterMount &&
    !accountsQuery.isFetching &&
    !categoriesQuery.isFetching &&
    !currenciesQuery.isFetching &&
    !accountsQuery.isRefetchError &&
    !categoriesQuery.isRefetchError &&
    !currenciesQuery.isRefetchError;
  const transferReferencesFresh =
    accountsQuery.isSuccess &&
    currenciesQuery.isSuccess &&
    accountsQuery.isFetchedAfterMount &&
    currenciesQuery.isFetchedAfterMount &&
    !accountsQuery.isFetching &&
    !currenciesQuery.isFetching &&
    !accountsQuery.isRefetchError &&
    !currenciesQuery.isRefetchError;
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
    // The Accounts "View transactions" jump focuses the stable route heading;
    // detail-return focus still goes to the transaction's View link.
    if (!consumeAccountHistoryJump(resource.accountId)) return;
    document.getElementById("finance-title")?.focus();
  }, [resource.accountId]);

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
  const appliedAccount = accountsQuery.data?.find(
    (account) => account.id === resource.accountId,
  );
  const appliedCategory = categoriesQuery.data?.find(
    (category) => category.id === resource.categoryId,
  );
  const appliedFilterDescriptions: Array<{
    content: ReactNode;
    key: string;
  }> = [];
  if (portable.from) {
    appliedFilterDescriptions.push({
      content: filterCopy.rangeFrom(portable.from),
      key: "from",
    });
  }
  if (portable.to) {
    appliedFilterDescriptions.push({
      content: filterCopy.rangeTo(portable.to),
      key: "to",
    });
  }
  if (resource.accountId) {
    appliedFilterDescriptions.push({
      content: appliedAccount ? (
        <>
          <span lang="en">{glossary.account}</span>{" "}
          <ReferenceName parts={accountLabels.parts(appliedAccount)} />
        </>
      ) : accountsQuery.isPending ? (
        localizeTerms(filterCopy.loadingAccount(resource.accountId))
      ) : (
        localizeTerms(filterCopy.unavailableAccount(resource.accountId))
      ),
      key: "account",
    });
  }
  if (portable.kind) {
    const kind = overviewKindLabels[portable.kind as TransactionKind];
    appliedFilterDescriptions.push({
      content: <span lang={kind.lang}>{kind.label}</span>,
      key: "kind",
    });
  }
  if (portable.uncategorized === "true") {
    appliedFilterDescriptions.push({
      content: (
        <>
          <span lang="en">{glossary.category}</span> {filterCopy.uncategorized}
        </>
      ),
      key: "uncategorized",
    });
  } else if (resource.categoryId) {
    appliedFilterDescriptions.push({
      content: appliedCategory ? (
        <>
          <span lang="en">{glossary.category}</span>{" "}
          <ReferenceName parts={categoryLabels.parts(appliedCategory)} />
        </>
      ) : categoriesQuery.isPending ? (
        localizeTerms(filterCopy.loadingCategory(resource.categoryId))
      ) : (
        localizeTerms(filterCopy.unavailableCategory(resource.categoryId))
      ),
      key: "category",
    });
  }
  const hasAppliedFilters = appliedFilterDescriptions.length > 0;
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
    if (transaction.kind === "expense" || transaction.kind === "income") {
      setAnnouncement(quickCopy.recorded(transaction.kind));
      return;
    }
    setAnnouncement(
      localizeTerms(
        transaction.kind === "internalTransfer"
          ? announcementCopy.internalTransferRecorded
          : announcementCopy.balanceAdjustmentRecorded,
      ),
    );
  };

  const recordBalanceAdjustment = async (outcome: "created" | "noChange") => {
    setAnnouncement(
      localizeTerms(
        outcome === "created"
          ? announcementCopy.balanceAdjustmentRecorded
          : announcementCopy.balanceAdjustmentNoChange,
      ),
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
  const transferDependencyRecovery = (
    <TransactionDependencyStatus
      label={messages.finance.transactionDependencies.currency}
      query={currenciesQuery}
    />
  );
  const adjustmentDependencyRecovery = (
    <>
      <TransactionDependencyStatus
        label={messages.finance.transactionDependencies.currency}
        query={currenciesQuery}
      />
      <TransactionDependencyStatus
        label={glossary.account}
        query={accountsQuery}
      />
    </>
  );

  return (
    <div className="flex min-w-0 flex-col gap-4" lang={locale}>
      <div
        aria-label={localizeTermsText(recordingCopy.actionsLabel)}
        className="flex flex-wrap items-center justify-between gap-3"
        role="group"
      >
        <div
          aria-label={filterCopy.appliedLabel}
          className="min-w-0 flex-1"
          lang={locale}
          role="group"
        >
          <p className="text-sm [overflow-wrap:anywhere] text-muted-foreground">
            {hasAppliedFilters ? (
              <>
                <span className="font-medium text-foreground">
                  {filterCopy.appliedLabel}：
                </span>
                {appliedFilterDescriptions.map((description, index) => (
                  <Fragment key={description.key}>
                    {index > 0 ? <span> · </span> : null}
                    {description.content}
                  </Fragment>
                ))}
              </>
            ) : (
              localizeTerms(filterCopy.noApplied)
            )}
          </p>
        </div>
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
            {localizeTerms(
              hasArchivedAccounts
                ? recordingCopy.archivedOnlyGuidance
                : recordingCopy.noAccountGuidance,
            )}
          </p>
          <Button
            nativeButton={false}
            render={
              <Link to={`/finance/accounts${buildFinanceSearch(ledgerId)}`} />
            }
            size="sm"
            variant="outline"
          >
            {localizeTerms(recordingCopy.manageAccounts)}
          </Button>
        </div>
      ) : null}
      {accountsQuery.isSuccess &&
      activeAccounts.length > 0 &&
      !hasCompatibleTransferPair ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card p-4">
          <p className="text-sm text-muted-foreground">
            {localizeTerms(recordingCopy.transferUnavailableGuidance)}
          </p>
          <Button
            nativeButton={false}
            render={
              <Link to={`/finance/accounts${buildFinanceSearch(ledgerId)}`} />
            }
            size="sm"
            variant="outline"
          >
            {localizeTerms(recordingCopy.manageAccounts)}
          </Button>
        </div>
      ) : null}
      {dialogKind ? null : dependencyRecovery}
      <FilterForm
        accountLabels={accountLabels}
        accounts={accountsQuery.data ?? []}
        accountsPending={accountsQuery.isPending}
        accountsUnavailable={accountsQuery.isError}
        appliedFilters={appliedFilters}
        categoryLabels={categoryLabels}
        categories={categoriesQuery.data ?? []}
        categoriesPending={categoriesQuery.isPending}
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
      <p aria-live="polite" className="sr-only" lang={locale} role="status">
        {announcement}
      </p>
      {dialogKind === "balanceAdjustment" ? (
        <BalanceAdjustmentFormDialog
          dependencyRecovery={adjustmentDependencyRecovery}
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
          submitBlocked={!transferReferencesFresh}
        />
      ) : dialogKind === "internalTransfer" ? (
        <InternalTransferFormDialog
          accountDependencyQuery={accountsQuery}
          dependencyRecovery={transferDependencyRecovery}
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
          submitBlocked={!transferReferencesFresh}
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
          submitBlocked={!referencesFresh}
        />
      ) : null}
    </div>
  );
}
