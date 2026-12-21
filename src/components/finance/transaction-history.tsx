import { useInfiniteQuery } from "@tanstack/react-query";
import { EllipsisIcon } from "lucide-react";
import {
  Fragment,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Link, useLocation } from "react-router";

import {
  getListFinanceTransactionsQueryKey,
  listFinanceTransactions,
} from "@/api/generated/core-console";
import {
  TransactionHistoryPageResponse,
  type AccountResponse,
  type CategoryResponse,
  type ListFinanceTransactionsParamsOutput,
  type MoneyResponse,
  type TransactionHistoryPageResponseOutput,
} from "@/api/generated/schemas";
import { BalanceAdjustmentEditDialog } from "@/components/finance/balance-adjustment-edit-dialog";
import { formatFinanceAmount } from "@/components/finance/finance-money";
import {
  buildFinanceSearch,
  type FinanceRouteState,
  type PortableFinanceState,
} from "@/components/finance/finance-route-state";
import { overviewKindLabels } from "@/components/finance/overview-transaction-kind";
import { TransactionDeleteDialog } from "@/components/finance/transaction-delete-dialog";
import {
  clearTransactionHistoryReturn,
  peekTransactionHistoryReturn,
  rememberTransactionHistoryReturn,
} from "@/components/finance/transaction-history-return";
import { TransactionEditDialog } from "@/components/finance/transaction-edit-dialog";
import { TransactionKindName } from "@/components/finance/transaction-kind-name";
import { ReferenceName } from "@/components/finance/reference-name";
import {
  buildTransactionListIdentity,
  type TransactionListIdentity,
} from "@/components/finance/transaction-list-identity";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { locale, localizeTerms, messages } from "@/lib/i18n";
import { cn } from "@/lib/utils";

type Transaction = TransactionHistoryPageResponseOutput["items"][number];

const copy = messages.finance.transactions.history;

function historyViewLinkId(transactionId: string) {
  return `transaction-history-view-${transactionId}`;
}

function isHistoryReturnState(state: unknown) {
  return (
    typeof state === "object" &&
    state !== null &&
    "historyReturn" in state &&
    state.historyReturn === true
  );
}

function TransactionActionContext({
  date,
  prefix = "：",
  transaction,
}: {
  date: string;
  prefix?: string;
  transaction: Transaction;
}) {
  return (
    <span className="sr-only" lang={locale}>
      {prefix}
      <TransactionKindName kind={transaction.kind} />，{date}，
      <span lang="en">{copy.transactionIdLabel}</span> {transaction.id}
    </span>
  );
}

function splitMoneyGroups(amount: string) {
  const groups: string[] = [];
  let start = 0;
  for (let index = 0; index < amount.length; index += 1) {
    if (amount[index] !== ",") continue;
    groups.push(amount.slice(start, index + 1));
    start = index + 1;
  }
  groups.push(amount.slice(start));
  return groups;
}

function moneyGroupText(value: string) {
  return splitMoneyGroups(value).map((group, index) => (
    <Fragment key={index}>
      {index > 0 ? <wbr /> : null}
      {group}
    </Fragment>
  ));
}

function moneyLabelText(label: string, amount: string) {
  const index = label.indexOf(amount);
  if (index < 0) return label;
  return (
    <>
      {label.slice(0, index)}
      {moneyGroupText(amount)}
      {label.slice(index + amount.length)}
    </>
  );
}

function Money({
  amount,
  className,
  currency,
  prefix,
}: {
  amount: string;
  className?: string;
  currency: string;
  prefix?: string;
}) {
  return (
    <span className={cn("min-w-0 [overflow-wrap:anywhere]", className)}>
      {moneyGroupText(`${prefix ?? ""}${amount}`)}{" "}
      <span className="text-xs font-medium text-muted-foreground" lang="en">
        {currency}
      </span>
    </span>
  );
}

function moneyAmount(money: MoneyResponse) {
  return formatFinanceAmount(money);
}

function adjustmentAmount(money: MoneyResponse) {
  const amount = formatFinanceAmount(money);
  return amount.startsWith("-") ? amount : `+${amount}`;
}

function CategoryValue({
  identity,
  transaction,
}: {
  identity: TransactionListIdentity;
  transaction: Transaction;
}) {
  if (transaction.kind !== "income" && transaction.kind !== "expense") {
    return (
      <>
        <span aria-hidden="true">—</span>
        <span className="sr-only">{copy.notApplicable}</span>
      </>
    );
  }

  const category = transaction.categoryAllocations[0]?.category;
  return category ? (
    <ReferenceName parts={identity.categoryParts(category)} />
  ) : (
    copy.uncategorized
  );
}

function NoteValue({ note }: { note: string | null }) {
  return note ? (
    <span className="line-clamp-1 min-w-0">{note}</span>
  ) : (
    <>
      <span aria-hidden="true">—</span>
      <span className="sr-only">{copy.noNote}</span>
    </>
  );
}

function AccountValue({
  identity,
  transaction,
}: {
  identity: TransactionListIdentity;
  transaction: Transaction;
}) {
  if (transaction.kind === "internalTransfer") {
    return (
      <>
        <span className="block">
          {copy.transferSourceAccountRole}{" "}
          <ReferenceName
            parts={identity.accountParts(transaction.sourceAccount)}
          />
        </span>
        <span className="block text-muted-foreground">
          {copy.transferDestinationAccountRole}{" "}
          <ReferenceName
            parts={identity.accountParts(transaction.destinationAccount)}
          />
        </span>
      </>
    );
  }

  const role =
    transaction.kind === "income"
      ? copy.incomeAccountRole
      : transaction.kind === "expense"
        ? copy.expenseAccountRole
        : null;
  return (
    <>
      {role ? `${role} ` : null}
      <ReferenceName parts={identity.accountParts(transaction.account)} />
    </>
  );
}

function AmountValue({ transaction }: { transaction: Transaction }) {
  if (transaction.kind === "income" || transaction.kind === "expense") {
    return (
      <Money
        amount={moneyAmount(transaction.economicAmount)}
        className={cn(
          "font-medium tabular-nums",
          transaction.kind === "income" && "text-primary",
        )}
        currency={transaction.economicAmount.currency}
        prefix={transaction.kind === "income" ? "+" : "−"}
      />
    );
  }

  if (transaction.kind === "internalTransfer") {
    const destinationAmount = `${moneyAmount(transaction.destinationAmount)} ${transaction.destinationAmount.currency}`;
    return (
      <span className="flex flex-col items-end gap-0.5 [overflow-wrap:anywhere] tabular-nums">
        <Money
          amount={moneyAmount(transaction.sourceAmount)}
          className="font-medium"
          currency={transaction.sourceAmount.currency}
        />
        <span className="text-xs text-muted-foreground">
          {moneyLabelText(
            copy.transferDestinationAmount(destinationAmount),
            destinationAmount,
          )}
        </span>
      </span>
    );
  }

  return (
    <Money
      amount={adjustmentAmount(transaction.correctionDelta)}
      className="font-medium tabular-nums"
      currency={transaction.correctionDelta.currency}
    />
  );
}

function CombinedMetadata({
  identity,
  transaction,
}: {
  identity: TransactionListIdentity;
  transaction: Transaction;
}) {
  return (
    <div className="mt-0.5 flex min-w-0 flex-wrap items-baseline gap-x-1 text-xs text-muted-foreground @min-[935px]/history:hidden">
      <span className="min-w-0 [overflow-wrap:anywhere] @min-[800px]/history:hidden">
        <span className="sr-only">{localizeTerms(copy.categoryPrefix)}</span>
        <CategoryValue identity={identity} transaction={transaction} />
      </span>
      <span className="flex min-w-0 flex-1 basis-0 items-baseline gap-1 [overflow-wrap:anywhere]">
        <span aria-hidden="true" className="@min-[800px]/history:hidden">
          ·
        </span>
        <span className="sr-only">{copy.notePrefix}</span>
        <NoteValue note={transaction.note} />
      </span>
    </div>
  );
}

function TransactionRowActions({
  date,
  onDelete,
  onEdit,
  onView,
  transaction,
  viewHref,
}: {
  date: string;
  onDelete: (invoker: HTMLButtonElement) => void;
  onEdit: (invoker: HTMLButtonElement) => void;
  onView: (transaction: Transaction) => void;
  transaction: Transaction;
  viewHref: string;
}) {
  const triggerId = `transaction-actions-${transaction.id}`;
  const invoker = () => {
    const element = document.getElementById(triggerId);
    return element instanceof HTMLButtonElement ? element : null;
  };

  return (
    <div className="flex items-center justify-end gap-1">
      <Link
        className="inline-flex h-6 scroll-mt-12 items-center justify-center rounded-[min(var(--radius-md),10px)] px-2 text-xs font-medium whitespace-nowrap transition-colors outline-none hover:bg-muted focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
        id={historyViewLinkId(transaction.id)}
        onClick={(event) => {
          if (
            event.defaultPrevented ||
            event.button !== 0 ||
            event.metaKey ||
            event.ctrlKey ||
            event.shiftKey ||
            event.altKey
          )
            return;
          onView(transaction);
        }}
        to={viewHref}
      >
        {copy.view}
        <TransactionActionContext
          date={date}
          prefix={copy.viewContextPrefix}
          transaction={transaction}
        />
      </Link>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              className="scroll-mt-12"
              id={triggerId}
              size="icon-xs"
              variant="ghost"
            />
          }
        >
          <EllipsisIcon aria-hidden="true" />
          <span className="sr-only">{copy.more}</span>
          <TransactionActionContext date={date} transaction={transaction} />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-32" lang={locale}>
          <DropdownMenuGroup>
            <DropdownMenuItem
              onClick={() => {
                const element = invoker();
                if (element) onEdit(element);
              }}
            >
              {copy.edit}
              <TransactionActionContext date={date} transaction={transaction} />
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() => {
                const element = invoker();
                if (element) onDelete(element);
              }}
              variant="destructive"
            >
              {copy.delete}
              <TransactionActionContext date={date} transaction={transaction} />
            </DropdownMenuItem>
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

function TransactionRow({
  identity,
  ledgerId,
  onDelete,
  onEdit,
  onView,
  portable,
  resource,
  transaction,
}: {
  identity: TransactionListIdentity;
  ledgerId: string;
  onDelete: (transaction: Transaction, invoker: HTMLButtonElement) => void;
  onEdit: (transaction: Transaction, invoker: HTMLButtonElement) => void;
  onView: (transaction: Transaction) => void;
  portable: PortableFinanceState;
  resource: FinanceRouteState["resource"];
  transaction: Transaction;
}) {
  const kind = overviewKindLabels[transaction.kind].label;
  const date = transaction.transactionDate;

  return (
    <tr
      aria-label={copy.rowLabel(kind, date, transaction.id)}
      className="h-[46px] align-middle last:[&>td]:border-b-0"
    >
      <td className="border-b border-border px-3 py-1 align-middle text-sm whitespace-nowrap tabular-nums">
        <time dateTime={date}>{date}</time>
      </td>
      <td className="border-b border-border px-3 py-1 align-middle text-sm">
        <span className="block font-medium">
          <TransactionKindName kind={transaction.kind} />
        </span>
        {identity.ambiguousTransactions.has(transaction.id) ? (
          <span className="mt-0.5 block text-xs font-normal [overflow-wrap:anywhere] text-muted-foreground">
            <span lang="en">{copy.transactionIdLabel}</span> {transaction.id}
          </span>
        ) : null}
      </td>
      <td className="min-w-0 border-b border-border px-3 py-1 align-middle text-sm [overflow-wrap:anywhere]">
        <span className="block min-w-0">
          <AccountValue identity={identity} transaction={transaction} />
        </span>
        <CombinedMetadata identity={identity} transaction={transaction} />
      </td>
      <td className="hidden w-[8rem] border-b border-border px-3 py-1 align-middle text-sm [overflow-wrap:anywhere] text-muted-foreground @min-[800px]/history:table-cell">
        <CategoryValue identity={identity} transaction={transaction} />
      </td>
      <td className="hidden w-[9rem] border-b border-border px-3 py-1 align-middle text-sm [overflow-wrap:anywhere] text-muted-foreground @min-[935px]/history:table-cell">
        <NoteValue note={transaction.note} />
      </td>
      <td className="border-b border-border px-3 py-1 text-right align-middle text-sm">
        <span className="flex justify-end">
          <AmountValue transaction={transaction} />
        </span>
      </td>
      <td className="border-b border-border py-1 pr-2 pl-1 align-middle">
        <TransactionRowActions
          date={date}
          onDelete={(invoker) => onDelete(transaction, invoker)}
          onEdit={(invoker) => onEdit(transaction, invoker)}
          onView={onView}
          transaction={transaction}
          viewHref={`/finance/transactions/${transaction.id}${buildFinanceSearch(
            ledgerId,
            portable,
            resource,
          )}`}
        />
      </td>
    </tr>
  );
}

function HistoryHeader() {
  return (
    <thead className="sticky top-0 z-10 bg-background">
      <tr className="border-b border-border text-xs font-medium text-muted-foreground">
        <th className="w-[7rem] px-3 py-2 text-left font-medium" scope="col">
          {copy.columns.date}
        </th>
        <th className="w-[10rem] px-3 py-2 text-left font-medium" scope="col">
          {copy.columns.kind}
        </th>
        <th className="px-3 py-2 text-left font-medium" scope="col">
          <span lang="en">{localizeTerms(copy.columns.account)}</span>
        </th>
        <th
          className="hidden w-[8rem] px-3 py-2 text-left font-medium @min-[800px]/history:table-cell"
          scope="col"
        >
          <span lang="en">{localizeTerms(copy.columns.category)}</span>
        </th>
        <th
          className="hidden w-[9rem] px-3 py-2 text-left font-medium @min-[935px]/history:table-cell"
          scope="col"
        >
          {copy.columns.note}
        </th>
        <th className="w-[9.5rem] px-3 py-2 text-right font-medium" scope="col">
          {copy.columns.amount}
        </th>
        <th
          className="w-[5.75rem] py-2 pr-2 pl-1 text-right font-medium"
          scope="col"
        >
          {copy.columns.actions}
        </th>
      </tr>
    </thead>
  );
}

export function TransactionHistory({
  accounts,
  categories,
  emptyAction,
  filterKey,
  hasAppliedFilters,
  ledgerId,
  onAnnounce,
  onClearFilters,
  params,
  portable,
  resource,
}: {
  accounts: AccountResponse[] | undefined;
  categories: CategoryResponse[] | undefined;
  emptyAction?: ReactNode;
  filterKey: string;
  hasAppliedFilters: boolean;
  ledgerId: string;
  onAnnounce: (message: ReactNode) => void;
  onClearFilters: () => void;
  params: ListFinanceTransactionsParamsOutput;
  portable: PortableFinanceState;
  resource: FinanceRouteState["resource"];
}) {
  const location = useLocation();
  const [deleteTarget, setDeleteTarget] = useState<Transaction | null>(null);
  const [editTarget, setEditTarget] = useState<Transaction | null>(null);
  const deleteInvoker = useRef<HTMLButtonElement | null>(null);
  const editInvoker = useRef<HTMLButtonElement | null>(null);
  const restoreDeleteFocus = useRef(false);
  const restoreEditFocus = useRef(false);
  const paginationSnapshot = useRef({ count: 0, key: "", pages: 0 });
  const queryKey = useMemo(
    () => [...getListFinanceTransactionsQueryKey(ledgerId, params), "infinite"],
    [ledgerId, params],
  );
  const query = useInfiniteQuery({
    initialPageParam: undefined as string | undefined,
    queryFn: async ({
      pageParam,
      signal,
    }): Promise<TransactionHistoryPageResponseOutput> => {
      const response = await listFinanceTransactions(
        ledgerId,
        {
          ...params,
          ...(pageParam === undefined ? {} : { cursor: pageParam }),
        },
        { signal },
      );
      return TransactionHistoryPageResponse.parse(response.data);
    },
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    queryKey,
  });
  const transactions = useMemo(() => {
    const seen = new Set<string>();
    const result: Transaction[] = [];

    for (const page of query.data?.pages ?? []) {
      for (const transaction of page.items) {
        if (seen.has(transaction.id)) continue;
        seen.add(transaction.id);
        result.push(transaction);
      }
    }

    return result;
  }, [query.data?.pages]);
  const identity = useMemo(
    () =>
      buildTransactionListIdentity(transactions, accounts, categories, {
        activeSuffix: copy.activeSuffix,
        archivedSuffix: copy.archivedSuffix,
        identitySuffix: copy.identitySuffix,
      }),
    [transactions, accounts, categories],
  );
  const announce = (message: ReactNode) =>
    onAnnounce(<span lang={locale}>{message}</span>);
  const returnChecked = useRef(false);
  const restoredReturnLink = useRef<HTMLAnchorElement | null>(null);

  useLayoutEffect(() => {
    if (returnChecked.current) return;
    const intent = peekTransactionHistoryReturn();
    if (!intent) {
      returnChecked.current = true;
      return;
    }
    if (intent.ledgerId !== ledgerId || intent.filterKey !== filterKey) {
      clearTransactionHistoryReturn();
      returnChecked.current = true;
      return;
    }
    const fromReturnLink = isHistoryReturnState(location.state);
    if (
      location.key !== intent.originKey &&
      !intent.returnKeys.includes(location.key) &&
      !fromReturnLink
    ) {
      // This is an unrelated history entry. Keep the intent for a genuine
      // Back/Forward return without moving focus here.
      returnChecked.current = true;
      return;
    }
    returnChecked.current = true;
    // Restore only from already-loaded results. Waiting for a late response
    // would move focus after the reviewer has started interacting.
    if (query.isPending) return;
    const link = document.getElementById(
      historyViewLinkId(intent.transactionId),
    );
    if (!(link instanceof HTMLAnchorElement) || !link.isConnected) {
      clearTransactionHistoryReturn();
      document.getElementById("finance-title")?.focus();
      return;
    }
    if (fromReturnLink && !intent.returnKeys.includes(location.key))
      intent.returnKeys.push(location.key);
    restoredReturnLink.current = link;
    if (intent.scrollY > 0) window.scrollTo(0, intent.scrollY);
    link.focus({ preventScroll: intent.scrollY > 0 });
    const bounds = link.getBoundingClientRect();
    if (bounds.top < 0 || bounds.bottom > window.innerHeight)
      link.scrollIntoView({ block: "nearest" });
  }, [filterKey, ledgerId, location.key, location.state, query.isPending]);
  useEffect(() => {
    const link = restoredReturnLink.current;
    if (!link || link.isConnected) return;
    restoredReturnLink.current = null;
    // A late refresh that removes the focused row must leave a predictable
    // destination rather than dropping focus to the document body.
    if (document.activeElement === document.body)
      document.getElementById("finance-title")?.focus();
  }, [transactions]);

  useEffect(() => {
    const pageCount = query.data?.pages.length ?? 0;
    const previous = paginationSnapshot.current;

    if (previous.key !== filterKey) {
      paginationSnapshot.current = {
        count: transactions.length,
        key: filterKey,
        pages: pageCount,
      };
      onAnnounce("");
      return;
    }

    if (previous.pages > 0 && pageCount > previous.pages) {
      const added = transactions.length - previous.count;
      if (added > 0) {
        onAnnounce(
          <span lang={locale}>
            {localizeTerms(copy.appended(added, transactions.length))}
          </span>,
        );
      }
    }

    paginationSnapshot.current = {
      count: transactions.length,
      key: filterKey,
      pages: pageCount,
    };
  }, [filterKey, onAnnounce, query.data?.pages.length, transactions.length]);

  useEffect(() => {
    if (editTarget || !restoreEditFocus.current) return;
    const invoker = editInvoker.current;
    const target =
      invoker?.isConnected && !invoker.disabled
        ? invoker
        : document.getElementById("finance-title");
    target?.focus();
    restoreEditFocus.current = false;
  }, [editTarget]);

  useEffect(() => {
    if (deleteTarget || !restoreDeleteFocus.current) return;
    const invoker = deleteInvoker.current;
    const target =
      invoker?.isConnected && !invoker.disabled
        ? invoker
        : document.getElementById("finance-title");
    target?.focus();
    restoreDeleteFocus.current = false;
  }, [deleteTarget]);

  const kindLabel = (transaction: Transaction) =>
    overviewKindLabels[transaction.kind].label;

  let historyContent: ReactNode;

  if (query.isPending) {
    historyContent = (
      <div
        className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4"
        role="status"
      >
        <span className="sr-only">{localizeTerms(copy.loading)}</span>
        <Skeleton className="h-8 w-full" />
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-12 w-full" />
      </div>
    );
  } else if (query.isError && !query.data) {
    historyContent = (
      <div
        className="flex flex-col items-start gap-3 rounded-lg border border-border bg-card p-6"
        role="alert"
      >
        <p>{localizeTerms(copy.initialError)}</p>
        <Button
          disabled={query.isFetching}
          onClick={() => void query.refetch()}
          size="sm"
          variant="outline"
        >
          {copy.retry}
        </Button>
      </div>
    );
  } else if (transactions.length === 0) {
    historyContent = (
      <Empty className="border border-border bg-card">
        <EmptyHeader>
          <EmptyTitle>
            <h2>
              {hasAppliedFilters
                ? localizeTerms(copy.noMatchTitle)
                : localizeTerms(copy.emptyTitle)}
            </h2>
          </EmptyTitle>
          <EmptyDescription>
            {hasAppliedFilters
              ? localizeTerms(copy.noMatchDescription)
              : localizeTerms(copy.emptyDescription)}
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          {hasAppliedFilters ? (
            <Button
              onClick={onClearFilters}
              size="sm"
              type="button"
              variant="outline"
            >
              {copy.clearFilters}
            </Button>
          ) : (
            emptyAction
          )}
        </EmptyContent>
      </Empty>
    );
  } else {
    historyContent = (
      <div className="@container/history min-w-0 rounded-lg border border-border bg-card">
        <table className="w-full table-fixed border-separate border-spacing-0 text-left">
          <caption className="sr-only">
            {localizeTerms(copy.tableLabel)}。{localizeTerms(copy.tableCaption)}
          </caption>
          <HistoryHeader />
          <tbody>
            {transactions.map((transaction) => (
              <TransactionRow
                identity={identity}
                key={transaction.id}
                ledgerId={ledgerId}
                onDelete={(target, invoker) => {
                  deleteInvoker.current = invoker;
                  setDeleteTarget(target);
                }}
                onEdit={(target, invoker) => {
                  editInvoker.current = invoker;
                  setEditTarget(target);
                }}
                onView={(transaction) => {
                  rememberTransactionHistoryReturn({
                    filterKey,
                    ledgerId,
                    originKey: location.key,
                    returnKeys: [],
                    scrollY: window.scrollY,
                    transactionId: transaction.id,
                  });
                }}
                portable={portable}
                resource={resource}
                transaction={transaction}
              />
            ))}
          </tbody>
        </table>
        <div className="border-t border-border">
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
            <p className="text-xs text-muted-foreground">
              {copy.loaded(transactions.length)}
            </p>
            {query.isFetchNextPageError ? null : query.hasNextPage ? (
              <Button
                disabled={query.isFetchingNextPage}
                onClick={() =>
                  void query.fetchNextPage({ cancelRefetch: false })
                }
                size="sm"
                type="button"
                variant="outline"
              >
                {query.isFetchingNextPage ? copy.loadingMore : copy.loadMore}
              </Button>
            ) : null}
          </div>
          {query.isFetchNextPageError ? (
            <div
              className="flex flex-wrap items-center gap-2 border-t border-border px-3 py-2"
              role="alert"
            >
              <p className="min-w-0 flex-1 text-sm">
                {localizeTerms(copy.appendError)}
              </p>
              <Button
                disabled={query.isFetchingNextPage}
                onClick={() =>
                  void query.fetchNextPage({ cancelRefetch: false })
                }
                size="sm"
                type="button"
                variant="outline"
              >
                {copy.retryMore}
              </Button>
            </div>
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-w-0 flex-col gap-3" lang={locale}>
      {historyContent}
      {deleteTarget ? (
        <TransactionDeleteDialog
          onClose={() => {
            restoreDeleteFocus.current = true;
            setDeleteTarget(null);
          }}
          onDeleted={() => {
            deleteInvoker.current = null;
            restoreDeleteFocus.current = true;
            const kind = deleteTarget.kind;
            const label = kindLabel(deleteTarget);
            const sentence = copy.deleted(
              label,
              overviewKindLabels[kind].lang === "en",
            );
            const index = sentence.indexOf(label);
            announce(
              <>
                {sentence.slice(0, index)}
                <TransactionKindName kind={kind} />
                {sentence.slice(index + label.length)}
              </>,
            );
            setDeleteTarget(null);
          }}
          onUnavailable={() => {
            deleteInvoker.current = null;
            restoreDeleteFocus.current = true;
            announce(localizeTerms(copy.unavailable));
            setDeleteTarget(null);
          }}
          open
          transaction={deleteTarget}
        />
      ) : null}
      {editTarget?.kind === "balanceAdjustment" ? (
        <BalanceAdjustmentEditDialog
          ledgerId={ledgerId}
          transactionId={editTarget.id}
          onClose={() => {
            restoreEditFocus.current = true;
            setEditTarget(null);
          }}
          onSaved={() => {
            restoreEditFocus.current = true;
            announce(copy.updated(kindLabel(editTarget)));
            setEditTarget(null);
          }}
          onRemoved={() => {
            editInvoker.current = null;
            restoreEditFocus.current = true;
            announce(copy.removed(kindLabel(editTarget)));
            setEditTarget(null);
          }}
          onUnavailable={() => {
            editInvoker.current = null;
            restoreEditFocus.current = true;
            announce(localizeTerms(copy.unavailable));
            setEditTarget(null);
          }}
        />
      ) : editTarget ? (
        <TransactionEditDialog
          ledgerId={ledgerId}
          transactionId={editTarget.id}
          onClose={() => {
            restoreEditFocus.current = true;
            setEditTarget(null);
          }}
          onSaved={(kind) => {
            restoreEditFocus.current = true;
            announce(copy.updated(overviewKindLabels[kind].label));
            setEditTarget(null);
          }}
          onUnavailable={() => {
            editInvoker.current = null;
            restoreEditFocus.current = true;
            announce(localizeTerms(copy.unavailable));
            setEditTarget(null);
          }}
        />
      ) : null}
    </div>
  );
}
