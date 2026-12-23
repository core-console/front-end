import { useMutationState, useQueryClient } from "@tanstack/react-query";
import { EllipsisIcon } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useNavigate } from "react-router";

import {
  getListFinanceAccountsQueryKey,
  useArchiveFinanceAccount,
  useListFinanceAccounts,
  useListFinanceCurrencies,
  useUnarchiveFinanceAccount,
} from "@/api/generated/core-console";
import {
  AccountResponse,
  CurrencyResponse,
  type AccountResponse as Account,
} from "@/api/generated/schemas";
import { rememberAccountHistoryJump } from "@/components/finance/account-history-jump";
import {
  accountIdentityFor,
  buildAccountIdentities,
  type AccountIdentity,
} from "@/components/finance/account-identity";
import { AccountFormDialog } from "@/components/finance/account-form-dialog";
import {
  reconcileAccountList,
  removeAccountFromList,
} from "@/components/finance/account-list-cache";
import { getAccountProblemFeedback } from "@/components/finance/account-problem";
import { AccountSemanticsDialog } from "@/components/finance/account-semantics-dialog";
import { buildFinanceSearch } from "@/components/finance/finance-route-state";
import { formatFinanceMoney } from "@/components/finance/finance-money";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { locale, localizeTerms, localizeTermsText, messages } from "@/lib/i18n";
import { cn } from "@/lib/utils";

type AccountsDestinationProps = {
  ledgerId: string;
  ledgerName: string;
};

type AccountWorkflowTarget = {
  account: Account;
  label: string;
};

type Lifecycle = Account["status"];
type Nature = Account["nature"];

const accountsCopy = messages.finance.accounts;
const actionsCopy = accountsCopy.actions;
const columnsCopy = accountsCopy.columns;
const detailsCopy = accountsCopy.details;

function accountMutationIdentity(value: unknown) {
  if (typeof value !== "object" || value === null) return null;
  if (!("accountId" in value) || !("ledgerId" in value)) return null;
  if (
    typeof value.accountId !== "string" ||
    typeof value.ledgerId !== "string"
  ) {
    return null;
  }
  return { accountId: value.accountId, ledgerId: value.ledgerId };
}

function formatFinanceDate(value: string) {
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(0);
  date.setUTCFullYear(year!, month! - 1, day!);
  return new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
    year: "numeric",
  }).format(date);
}

function AccountRow({
  account,
  changesAvailable,
  identity,
  mutationPending,
  onArchive,
  onCorrect,
  onEdit,
  onUnarchive,
  onViewTransactions,
}: {
  account: Account;
  changesAvailable: boolean;
  identity: AccountIdentity;
  mutationPending: boolean;
  onArchive: (account: Account, invoker: HTMLButtonElement) => void;
  onCorrect: (account: Account, invoker: HTMLButtonElement) => void;
  onEdit: (account: Account, invoker: HTMLButtonElement) => void;
  onUnarchive: (account: Account, invoker: HTMLButtonElement) => void;
  onViewTransactions: (account: Account) => void;
}) {
  const fullIdentityTitle = localizeTermsText(
    accountsCopy.identityId(account.id),
  );
  const details: Array<{
    label: string;
    primary?: boolean;
    value: ReactNode;
  }> = [
    {
      label: detailsCopy.currentBalance,
      primary: true,
      value: formatFinanceMoney(account.currentBalance),
    },
    {
      label: detailsCopy.openingBalance,
      value: formatFinanceMoney(account.openingBalance),
    },
    {
      label: detailsCopy.trackingStart,
      value: (
        <time dateTime={account.trackingStartDate}>
          {formatFinanceDate(account.trackingStartDate)}
        </time>
      ),
    },
    {
      label: detailsCopy.status,
      value:
        account.status === "active" ? detailsCopy.active : detailsCopy.archived,
    },
  ];
  const menuTrigger = (handler: (invoker: HTMLButtonElement) => void) => () => {
    const invoker = document.getElementById(`account-actions-${account.id}`);
    if (invoker instanceof HTMLButtonElement) handler(invoker);
  };

  return (
    <article
      aria-busy={mutationPending}
      aria-label={identity.label}
      className="grid gap-x-4 gap-y-3 border-b border-border px-4 py-3 last:border-b-0 @4xl/accounts:col-span-full @4xl/accounts:grid-cols-subgrid @4xl/accounts:items-center @4xl/accounts:px-0"
      data-account-id={account.id}
    >
      <div className="flex min-w-0 flex-col gap-0.5">
        <h4
          className="min-w-0 text-sm font-medium [overflow-wrap:anywhere]"
          title={fullIdentityTitle}
        >
          {account.name}
        </h4>
        <p className="text-xs text-muted-foreground @4xl/accounts:hidden">
          {localizeTerms(accountsCopy.nature[account.nature])} ·{" "}
          <span lang="en">{account.currency}</span>
        </p>
        {identity.ambiguous ? (
          <p
            className="text-xs [overflow-wrap:anywhere] text-muted-foreground"
            data-account-short-id={identity.shortId}
            title={fullIdentityTitle}
          >
            {localizeTerms(accountsCopy.identityId(identity.shortId))}
          </p>
        ) : null}
      </div>
      {details.map(({ label, primary, value }) => (
        <div
          className="flex min-w-0 items-baseline justify-between gap-3 @4xl/accounts:block"
          key={label}
        >
          <span className="text-xs text-muted-foreground @4xl/accounts:hidden">
            {label}
          </span>
          <span
            className={cn(
              "text-sm whitespace-nowrap tabular-nums",
              primary ? "font-medium text-foreground" : "text-muted-foreground",
            )}
          >
            {value}
          </span>
        </div>
      ))}
      <div className="flex items-center justify-end gap-2">
        <Button
          aria-label={localizeTermsText(actionsCopy.editFor(identity.label))}
          disabled={!changesAvailable || mutationPending}
          id={`account-edit-${account.id}`}
          onClick={(event) => onEdit(account, event.currentTarget)}
          size="sm"
          variant="outline"
        >
          {actionsCopy.edit}
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger
            aria-label={localizeTermsText(
              actionsCopy.actionsFor(identity.label),
            )}
            disabled={mutationPending}
            id={`account-actions-${account.id}`}
            render={<Button size="icon-sm" variant="ghost" />}
          >
            <EllipsisIcon />
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="end"
            aria-label={localizeTermsText(actionsCopy.menuLabel)}
            className="w-72 max-w-(--available-width)"
            lang={locale}
          >
            <DropdownMenuGroup>
              <DropdownMenuLabel className="flex min-w-0 flex-col gap-0.5 px-1.5 py-1 text-xs font-medium text-muted-foreground">
                <span className="[overflow-wrap:anywhere] text-foreground">
                  {account.name}
                </span>
                <span className="font-normal [overflow-wrap:anywhere]">
                  {localizeTerms(accountsCopy.identityId(account.id))}
                </span>
              </DropdownMenuLabel>
              <DropdownMenuItem
                aria-label={localizeTermsText(
                  actionsCopy.correctFor(identity.label),
                )}
                disabled={!changesAvailable}
                onClick={menuTrigger((invoker) => onCorrect(account, invoker))}
              >
                {localizeTerms(actionsCopy.correct)}
              </DropdownMenuItem>
              <DropdownMenuItem
                aria-label={localizeTermsText(
                  actionsCopy.viewTransactionsFor(identity.label),
                )}
                onClick={() => onViewTransactions(account)}
              >
                {localizeTerms(actionsCopy.viewTransactions)}
              </DropdownMenuItem>
              {account.status === "active" ? (
                <DropdownMenuItem
                  aria-label={localizeTermsText(
                    actionsCopy.archiveFor(identity.label),
                  )}
                  onClick={menuTrigger((invoker) =>
                    onArchive(account, invoker),
                  )}
                  variant="destructive"
                >
                  {localizeTerms(actionsCopy.archive)}
                </DropdownMenuItem>
              ) : (
                <DropdownMenuItem
                  aria-label={localizeTermsText(
                    actionsCopy.unarchiveFor(identity.label),
                  )}
                  onClick={menuTrigger((invoker) =>
                    onUnarchive(account, invoker),
                  )}
                >
                  {localizeTerms(actionsCopy.unarchive)}
                </DropdownMenuItem>
              )}
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </article>
  );
}

function AccountNatureGroup({
  accounts,
  changesAvailable,
  identities,
  pendingAccountIds,
  nature,
  onArchive,
  onCorrect,
  onEdit,
  onUnarchive,
  onViewTransactions,
}: {
  accounts: Account[];
  changesAvailable: boolean;
  identities: ReadonlyMap<string, AccountIdentity>;
  pendingAccountIds: ReadonlySet<string>;
  nature: Nature;
  onArchive: (account: Account, invoker: HTMLButtonElement) => void;
  onCorrect: (account: Account, invoker: HTMLButtonElement) => void;
  onEdit: (account: Account, invoker: HTMLButtonElement) => void;
  onUnarchive: (account: Account, invoker: HTMLButtonElement) => void;
  onViewTransactions: (account: Account) => void;
}) {
  const matchingAccounts = accounts.filter(
    (account) => account.nature === nature,
  );
  if (matchingAccounts.length === 0) return null;

  return (
    <section
      aria-labelledby={`${accounts[0]!.status}-${nature}-accounts`}
      className="flex flex-col gap-2"
    >
      <h3
        className="text-sm font-medium text-muted-foreground"
        id={`${accounts[0]!.status}-${nature}-accounts`}
      >
        {localizeTerms(accountsCopy.nature[nature])}
      </h3>
      <div className="overflow-hidden rounded-lg border border-border bg-card @4xl/accounts:grid @4xl/accounts:grid-cols-[minmax(0,1fr)_max-content_max-content_max-content_max-content_max-content] @4xl/accounts:gap-x-4 @4xl/accounts:px-4">
        <div
          aria-hidden="true"
          className="hidden border-b border-border bg-muted/40 py-2 text-xs font-medium text-muted-foreground @4xl/accounts:col-span-full @4xl/accounts:grid @4xl/accounts:grid-cols-subgrid @4xl/accounts:gap-4"
        >
          <span>{localizeTerms(columnsCopy.account)}</span>
          <span>{columnsCopy.currentBalance}</span>
          <span>{columnsCopy.openingBalance}</span>
          <span>{columnsCopy.trackingStart}</span>
          <span>{columnsCopy.status}</span>
          <span>{columnsCopy.actions}</span>
        </div>
        {matchingAccounts.map((account) => (
          <AccountRow
            account={account}
            changesAvailable={changesAvailable}
            identity={identities.get(account.id)!}
            key={account.id}
            mutationPending={pendingAccountIds.has(account.id)}
            onArchive={onArchive}
            onCorrect={onCorrect}
            onEdit={onEdit}
            onUnarchive={onUnarchive}
            onViewTransactions={onViewTransactions}
          />
        ))}
      </div>
    </section>
  );
}

function LifecycleGroup({
  accounts,
  changesAvailable,
  identities,
  lifecycle,
  pendingAccountIds,
  onArchive,
  onCorrect,
  onEdit,
  onUnarchive,
  onViewTransactions,
}: {
  accounts: Account[];
  changesAvailable: boolean;
  identities: ReadonlyMap<string, AccountIdentity>;
  lifecycle: Lifecycle;
  pendingAccountIds: ReadonlySet<string>;
  onArchive: (account: Account, invoker: HTMLButtonElement) => void;
  onCorrect: (account: Account, invoker: HTMLButtonElement) => void;
  onEdit: (account: Account, invoker: HTMLButtonElement) => void;
  onUnarchive: (account: Account, invoker: HTMLButtonElement) => void;
  onViewTransactions: (account: Account) => void;
}) {
  const matchingAccounts = accounts.filter(
    (account) => account.status === lifecycle,
  );
  if (matchingAccounts.length === 0) return null;
  const headingId = `${lifecycle}-accounts-heading`;

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-4">
      <h2 className="text-base font-semibold" id={headingId}>
        {localizeTerms(accountsCopy.lifecycle[lifecycle])}
      </h2>
      {(["asset", "liability"] as const).map((nature) => (
        <AccountNatureGroup
          accounts={matchingAccounts}
          changesAvailable={changesAvailable}
          identities={identities}
          key={nature}
          nature={nature}
          onArchive={onArchive}
          onCorrect={onCorrect}
          onEdit={onEdit}
          onUnarchive={onUnarchive}
          onViewTransactions={onViewTransactions}
          pendingAccountIds={pendingAccountIds}
        />
      ))}
    </section>
  );
}

export function AccountsDestination({
  ledgerId,
  ledgerName,
}: AccountsDestinationProps) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [createOpen, setCreateOpen] = useState(false);
  const [editingAccount, setEditingAccount] = useState<Account | null>(null);
  const [semanticTarget, setSemanticTarget] =
    useState<AccountWorkflowTarget | null>(null);
  const [archiveTarget, setArchiveTarget] =
    useState<AccountWorkflowTarget | null>(null);
  const [feedback, setFeedback] = useState("");
  const [actionError, setActionError] = useState("");
  const [focusAccountActionId, setFocusAccountActionId] = useState("");
  const dialogInvoker = useRef<HTMLButtonElement | null>(null);
  const restoreDialogFocus = useRef(false);
  const archiveCancelRef = useRef<HTMLButtonElement | null>(null);
  const archiveAccountIdRef = useRef("");
  const accountsQuery = useListFinanceAccounts(ledgerId, {
    query: {
      select: (response) => AccountResponse.array().parse(response.data),
    },
  });
  const currenciesQuery = useListFinanceCurrencies({
    query: {
      select: (response) => CurrencyResponse.array().parse(response.data),
    },
  });
  const changesAvailable = (currenciesQuery.data?.length ?? 0) > 0;
  const pendingAccountMutationVariables = [
    ...useMutationState({
      filters: { mutationKey: ["updateFinanceAccount"], status: "pending" },
      select: (mutation) => mutation.state.variables,
    }),
    ...useMutationState({
      filters: { mutationKey: ["archiveFinanceAccount"], status: "pending" },
      select: (mutation) => mutation.state.variables,
    }),
    ...useMutationState({
      filters: {
        mutationKey: ["unarchiveFinanceAccount"],
        status: "pending",
      },
      select: (mutation) => mutation.state.variables,
    }),
  ];
  const pendingAccountIds = new Set(
    pendingAccountMutationVariables.flatMap((variables) => {
      const identity = accountMutationIdentity(variables);
      return identity?.ledgerId === ledgerId ? [identity.accountId] : [];
    }),
  );

  useEffect(() => {
    if (!focusAccountActionId) return;
    const action = document.getElementById(
      `account-actions-${focusAccountActionId}`,
    );
    if (!action) return;
    action.focus();
    setFocusAccountActionId("");
  }, [accountsQuery.data, focusAccountActionId]);

  const archiveMutation = useArchiveFinanceAccount({
    mutation: {
      onError: (error, variables) => {
        const problem = getAccountProblemFeedback(
          error,
          "The Account could not be archived. Try again.",
        );
        if (problem.kind !== "accountNotFound") return;
        removeAccountFromList(queryClient, ledgerId, variables.accountId);
        setActionError(problem.message);
        setArchiveTarget(null);
        void queryClient.invalidateQueries({
          queryKey: getListFinanceAccountsQueryKey(ledgerId),
        });
      },
      onSuccess: (response) => {
        const archived = AccountResponse.parse(response.data);
        const label = accountIdentityFor(
          accountsQuery.data ?? [],
          archived,
          locale,
        ).label;
        reconcileAccountList(queryClient, ledgerId, archived);
        setFeedback(localizeTermsText(accountsCopy.feedback.archived(label)));
        setActionError("");
        setArchiveTarget(null);
        void queryClient.invalidateQueries({
          queryKey: getListFinanceAccountsQueryKey(ledgerId),
        });
      },
    },
  });
  const archiveError = archiveMutation.isError
    ? getAccountProblemFeedback(
        archiveMutation.error,
        "The Account could not be archived. Try again.",
      ).message
    : null;
  const unarchiveMutation = useUnarchiveFinanceAccount({
    mutation: {
      onError: (error, variables) => {
        const problem = getAccountProblemFeedback(
          error,
          "The Account could not be unarchived. Try again.",
        );
        setActionError(problem.message);
        if (problem.kind !== "accountNotFound") return;
        removeAccountFromList(queryClient, ledgerId, variables.accountId);
        void queryClient.invalidateQueries({
          queryKey: getListFinanceAccountsQueryKey(ledgerId),
        });
      },
      onSuccess: (response) => {
        const active = AccountResponse.parse(response.data);
        const label = accountIdentityFor(
          accountsQuery.data ?? [],
          active,
          locale,
        ).label;
        reconcileAccountList(queryClient, ledgerId, active);
        setFeedback(localizeTermsText(accountsCopy.feedback.unarchived(label)));
        setActionError("");
        void queryClient.invalidateQueries({
          queryKey: getListFinanceAccountsQueryKey(ledgerId),
        });
        setFocusAccountActionId(active.id);
      },
    },
  });

  useEffect(() => {
    if (createOpen || editingAccount || !restoreDialogFocus.current) return;
    const invoker = dialogInvoker.current;
    const target =
      invoker?.isConnected && !invoker.disabled
        ? invoker
        : document.getElementById("finance-title");
    target?.focus();
    restoreDialogFocus.current = false;
  }, [createOpen, editingAccount]);

  const closeDialog = () => {
    restoreDialogFocus.current = true;
    setCreateOpen(false);
    setEditingAccount(null);
  };

  if (accountsQuery.isPending || currenciesQuery.isPending) {
    return (
      <div
        aria-label={localizeTermsText(accountsCopy.loading.label)}
        className="@container/accounts flex flex-col gap-7"
        lang={locale}
        role="status"
      >
        <span className="sr-only">
          {localizeTerms(accountsCopy.loading.text)}
        </span>
        <div className="flex items-center justify-between gap-3">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-8 w-28" />
        </div>
        <div className="flex flex-col gap-4">
          <Skeleton className="h-5 w-32" />
          <Skeleton className="h-4 w-16" />
          <div className="overflow-hidden rounded-lg border border-border bg-card p-4">
            <Skeleton className="h-4 w-40" />
            <div className="mt-4 grid gap-3 @4xl/accounts:grid-cols-4">
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-full" />
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (accountsQuery.isError || currenciesQuery.isError) {
    return (
      <div
        className="flex max-w-2xl items-center justify-between gap-4 rounded-lg border border-border bg-card p-6"
        lang={locale}
        role="alert"
      >
        <p className="text-sm">{localizeTerms(accountsCopy.loadError)}</p>
        <Button
          disabled={accountsQuery.isFetching || currenciesQuery.isFetching}
          onClick={() =>
            void Promise.all([
              accountsQuery.refetch(),
              currenciesQuery.refetch(),
            ])
          }
          size="sm"
          variant="outline"
        >
          {accountsCopy.retry}
        </Button>
      </div>
    );
  }

  const identities = buildAccountIdentities(accountsQuery.data, locale);
  const accountLabelFor = (account: Account) =>
    accountIdentityFor(
      [
        ...accountsQuery.data.filter(
          (candidate) => candidate.id !== account.id,
        ),
        account,
      ],
      account,
      locale,
    ).label;

  return (
    <div
      className="@container/accounts flex min-w-0 flex-col gap-7"
      key={ledgerId}
      lang={locale}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="min-w-0 text-sm [overflow-wrap:anywhere] text-muted-foreground">
          {localizeTerms(accountsCopy.ledgerAccounts(ledgerName))}
        </p>
        <Button
          disabled={currenciesQuery.data.length === 0}
          onClick={(event) => {
            dialogInvoker.current = event.currentTarget;
            setActionError("");
            setFeedback("");
            setCreateOpen(true);
          }}
        >
          {localizeTerms(accountsCopy.create)}
        </Button>
      </div>
      {currenciesQuery.data.length === 0 ? (
        <Empty className="border bg-card py-8">
          <EmptyHeader>
            <EmptyTitle>
              <h2>{localizeTerms(accountsCopy.unavailable.title)}</h2>
            </EmptyTitle>
            <EmptyDescription>
              {localizeTerms(accountsCopy.unavailable.description)}
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : null}
      {accountsQuery.data.length === 0 ? (
        <Empty className="border bg-card py-12">
          <EmptyHeader>
            <EmptyTitle>
              <h2>{localizeTerms(accountsCopy.empty.title)}</h2>
            </EmptyTitle>
            <EmptyDescription>
              {localizeTerms(accountsCopy.empty.description)}
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <>
          {accountsQuery.data.every(
            (account) => account.status === "archived",
          ) ? (
            <Empty className="border bg-card py-8">
              <EmptyHeader>
                <EmptyTitle>
                  <h2>{localizeTerms(accountsCopy.noActive.title)}</h2>
                </EmptyTitle>
                <EmptyDescription>
                  {localizeTerms(accountsCopy.noActive.description)}
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : null}
          {(["active", "archived"] as const).map((lifecycle) => (
            <LifecycleGroup
              accounts={accountsQuery.data}
              changesAvailable={changesAvailable}
              identities={identities}
              key={lifecycle}
              lifecycle={lifecycle}
              onArchive={(account, invoker) => {
                dialogInvoker.current = invoker;
                archiveAccountIdRef.current = account.id;
                setActionError("");
                setFeedback("");
                archiveMutation.reset();
                setArchiveTarget({
                  account,
                  label: accountLabelFor(account),
                });
              }}
              onCorrect={(account, invoker) => {
                dialogInvoker.current = invoker;
                setActionError("");
                setFeedback("");
                setSemanticTarget({
                  account,
                  label: accountLabelFor(account),
                });
              }}
              onEdit={(account, invoker) => {
                dialogInvoker.current = invoker;
                setActionError("");
                setFeedback("");
                setEditingAccount(account);
              }}
              onUnarchive={(account, invoker) => {
                dialogInvoker.current = invoker;
                setActionError("");
                setFeedback("");
                unarchiveMutation.mutate({
                  accountId: account.id,
                  ledgerId,
                });
              }}
              onViewTransactions={(account) => {
                rememberAccountHistoryJump(account.id);
                navigate(
                  `/finance/transactions${buildFinanceSearch(
                    ledgerId,
                    {},
                    { accountId: account.id },
                  )}`,
                );
              }}
              pendingAccountIds={pendingAccountIds}
            />
          ))}
        </>
      )}
      <p className="sr-only" lang={locale} role="status">
        {feedback}
      </p>
      {actionError ? (
        // Problem copy is still English until UI-03B localizes it.
        <p className="text-sm text-destructive" lang="en" role="alert">
          {actionError}
        </p>
      ) : null}
      {currenciesQuery.data.length > 0 ? (
        <AccountFormDialog
          currencies={currenciesQuery.data}
          ledgerId={ledgerId}
          onOpenChange={(open) => {
            if (!open) closeDialog();
          }}
          onSaved={(account) =>
            setFeedback(
              localizeTermsText(
                accountsCopy.feedback.created(accountLabelFor(account)),
              ),
            )
          }
          open={createOpen}
        />
      ) : null}
      {editingAccount && currenciesQuery.data.length > 0 ? (
        <AccountFormDialog
          account={editingAccount}
          currencies={currenciesQuery.data}
          ledgerId={ledgerId}
          onOpenChange={(open) => {
            if (!open) closeDialog();
          }}
          onSaved={(account) =>
            setFeedback(
              localizeTermsText(
                accountsCopy.feedback.updated(accountLabelFor(account)),
              ),
            )
          }
          open
        />
      ) : null}
      {semanticTarget && currenciesQuery.data.length > 0 ? (
        <AccountSemanticsDialog
          account={semanticTarget.account}
          accountLabel={semanticTarget.label}
          currencies={currenciesQuery.data}
          ledgerId={ledgerId}
          onOpenChange={(open) => {
            if (!open) setSemanticTarget(null);
          }}
          onSaved={(account) =>
            setFeedback(
              localizeTermsText(
                accountsCopy.feedback.corrected(accountLabelFor(account)),
              ),
            )
          }
          onUnavailable={setActionError}
          open
        />
      ) : null}
      <AlertDialog
        onOpenChange={(open) => {
          if (!open && !archiveMutation.isPending) setArchiveTarget(null);
        }}
        open={archiveTarget !== null}
      >
        <AlertDialogContent
          aria-busy={archiveMutation.isPending}
          finalFocus={() =>
            document.getElementById(
              `account-actions-${archiveAccountIdRef.current}`,
            ) ??
            document.getElementById(
              `account-edit-${archiveAccountIdRef.current}`,
            )
          }
          initialFocus={archiveCancelRef}
        >
          <AlertDialogHeader>
            <AlertDialogTitle>Archive {archiveTarget?.label}?</AlertDialogTitle>
            <AlertDialogDescription>
              Target Account: {archiveTarget?.label}. Archiving does not delete
              this Account, keeps its historical Transactions, keeps it in
              current financial-position calculations, and excludes it from
              ordinary new Transaction references.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {archiveError ? (
            <p className="text-sm text-destructive" role="alert">
              {archiveError}
            </p>
          ) : null}
          <AlertDialogFooter>
            <AlertDialogCancel
              disabled={archiveMutation.isPending}
              ref={archiveCancelRef}
            >
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={archiveMutation.isPending}
              onClick={() => {
                if (!archiveTarget) return;
                archiveMutation.mutate({
                  accountId: archiveTarget.account.id,
                  ledgerId,
                });
              }}
              variant="destructive"
            >
              {archiveMutation.isPending ? "Archiving…" : "Archive Account"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
