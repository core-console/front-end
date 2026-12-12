import { useInfiniteQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router";

import {
  getListFinanceTransactionsQueryKey,
  listFinanceTransactions,
  useListFinanceAccounts,
} from "@/api/generated/core-console";
import {
  AccountResponse,
  TransactionHistoryPageResponse,
  type TransactionHistoryPageResponseOutput,
} from "@/api/generated/schemas";
import { BalanceAdjustmentEditDialog } from "@/components/finance/balance-adjustment-edit-dialog";
import {
  formatFinanceMoney,
  formatSignedFinanceMoney,
} from "@/components/finance/finance-money";
import { buildFinanceSearch } from "@/components/finance/finance-route-state";
import { formatOverviewDate } from "@/components/finance/overview-date";
import {
  overviewKindLabels,
  type OverviewTransactionKind,
} from "@/components/finance/overview-transaction-kind";
import { TransactionDeleteDialog } from "@/components/finance/transaction-detail";
import { TransactionEditDialog } from "@/components/finance/transaction-edit-dialog";
import {
  buildTransactionListIdentity,
  type TransactionListIdentity,
} from "@/components/finance/transaction-list-identity";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { glossary, locale, messages } from "@/lib/i18n";

const copy = messages.finance.overview.selectedDay;
const announcement = {
  deleted: (
    <span lang={locale}>
      已删除 <span lang="en">{glossary.transaction}</span>。
    </span>
  ),
  updated: (
    <span lang={locale}>
      已更新 <span lang="en">{glossary.transaction}</span>。
    </span>
  ),
  adjustmentUpdated: (
    <span lang={locale}>
      已更新 <span lang="en">{glossary.balanceAdjustment}</span>。
    </span>
  ),
  adjustmentRemoved: (
    <span lang={locale}>
      已移除 <span lang="en">{glossary.balanceAdjustment}</span>。
    </span>
  ),
  unavailable: (
    <span lang={locale}>
      此 <span lang="en">{glossary.transaction}</span> 不可用，可能已被移除。
    </span>
  ),
};

type Transaction = TransactionHistoryPageResponseOutput["items"][number];

function KindName({ kind }: { kind: OverviewTransactionKind }) {
  const label = overviewKindLabels[kind];
  return <span lang={label.lang}>{label.label}</span>;
}

function restoreOverviewFocus(target: HTMLElement | null) {
  const focusTarget = target?.isConnected
    ? target
    : document.getElementById("finance-title");
  focusTarget?.focus();
}

function describeTransaction(
  transaction: Transaction,
  identity: TransactionListIdentity,
) {
  if (transaction.kind === "internalTransfer") {
    return copy.transferMeaning(
      formatFinanceMoney(transaction.sourceAmount),
      identity.account(transaction.sourceAccount),
      identity.account(transaction.destinationAccount),
      formatFinanceMoney(transaction.destinationAmount),
    );
  }
  if (transaction.kind === "balanceAdjustment") {
    return copy.adjustmentMeaning(
      formatSignedFinanceMoney(transaction.correctionDelta),
      identity.account(transaction.account),
    );
  }
  if (transaction.kind === "income") {
    return copy.incomeMeaning(
      formatFinanceMoney(transaction.economicAmount),
      identity.account(transaction.account),
    );
  }
  return copy.expenseMeaning(
    formatFinanceMoney(transaction.economicAmount),
    identity.account(transaction.account),
  );
}

export function OverviewSelectedDay({
  countStatus,
  count,
  date,
  ledgerId,
  onAnnounce,
  onRecord,
}: {
  countStatus: "ready" | "updating" | "unavailable";
  count: number | undefined;
  date: string;
  ledgerId: string;
  onAnnounce: (message: ReactNode) => void;
  onRecord: () => void;
}) {
  const [editTarget, setEditTarget] = useState<Transaction | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Transaction | null>(null);
  const editInvoker = useRef<HTMLButtonElement | null>(null);
  const restoreEditFocus = useRef(false);
  const restoreDeleteFocus = useRef(false);
  useEffect(() => {
    if (deleteTarget || !restoreDeleteFocus.current) return;
    restoreOverviewFocus(null);
    restoreDeleteFocus.current = false;
  }, [deleteTarget]);
  useEffect(() => {
    if (editTarget || !restoreEditFocus.current) return;
    restoreOverviewFocus(editInvoker.current);
    restoreEditFocus.current = false;
  }, [editTarget]);
  const accountsQuery = useListFinanceAccounts(ledgerId, {
    query: {
      select: (response) => AccountResponse.array().parse(response.data),
    },
  });
  const canRecord =
    accountsQuery.isSuccess &&
    !accountsQuery.isFetching &&
    accountsQuery.data.some((account) => account.status === "active");
  const params = useMemo(() => ({ fromDate: date, toDate: date }), [date]);
  const queryKey = useMemo(
    () => [...getListFinanceTransactionsQueryKey(ledgerId, params), "infinite"],
    [ledgerId, params],
  );
  const query = useInfiniteQuery({
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam, signal }) => {
      const response = await listFinanceTransactions(
        ledgerId,
        { ...params, ...(pageParam ? { cursor: pageParam } : {}) },
        { signal },
      );
      const page = TransactionHistoryPageResponse.parse(response.data);
      if (
        page.items.some(
          (item) => item.ledgerId !== ledgerId || item.transactionDate !== date,
        )
      ) {
        throw new Error(
          "Selected-day response does not match its requested context.",
        );
      }
      return page;
    },
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    queryKey,
  });
  const items = useMemo(() => {
    const seen = new Set<string>();
    return (query.data?.pages.flatMap((page) => page.items) ?? []).filter(
      (item) => {
        if (seen.has(item.id)) return false;
        seen.add(item.id);
        return true;
      },
    );
  }, [query.data]);
  const listIdentity = useMemo(
    () =>
      buildTransactionListIdentity(items, accountsQuery.data, undefined, {
        archivedSuffix: copy.archivedSuffix,
        identitySuffix: copy.identitySuffix,
      }),
    [items, accountsQuery.data],
  );

  const countLabel =
    countStatus === "updating" ? (
      copy.updating
    ) : countStatus === "unavailable" ? (
      copy.unavailable
    ) : (
      <>
        {/* Overview omits inactive days; an absent day is an authoritative zero. */}
        {copy.countPrefix(count ?? 0)}{" "}
        <span lang="en">{glossary.transaction}</span>
      </>
    );

  return (
    <section
      aria-labelledby="selected-day-title"
      className="min-w-0 rounded-lg border border-border bg-card"
      lang={locale}
    >
      <div className="border-b border-border p-4">
        <h2 className="text-base font-semibold" id="selected-day-title">
          {copy.title}
        </h2>
        <p className="text-sm text-muted-foreground">
          <time dateTime={date}>{formatOverviewDate(date, locale)}</time>
          {" · "}
          <span aria-live="polite">{countLabel}</span>
        </p>
      </div>
      {query.isPending ? (
        <div
          aria-label={copy.loadingLabel}
          className="flex flex-col gap-2 p-4"
          role="status"
        >
          <Skeleton className="h-20 w-full" />
          <Skeleton className="h-20 w-full" />
        </div>
      ) : query.isError && !query.data ? (
        <div
          aria-label={copy.errorLabel}
          className="flex flex-col items-start gap-2 p-4"
          role="alert"
        >
          <p>{copy.error}</p>
          <Button
            disabled={query.isFetching}
            onClick={() => void query.refetch()}
            size="sm"
            variant="outline"
          >
            {copy.retry}
          </Button>
        </div>
      ) : items.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>
              {copy.emptyTitlePrefix}{" "}
              <span lang="en">{glossary.transaction}</span>
            </EmptyTitle>
            <EmptyDescription>{copy.emptyDescription}</EmptyDescription>
          </EmptyHeader>
          <Button
            disabled={!canRecord}
            onClick={onRecord}
            size="sm"
            type="button"
            variant="outline"
          >
            {copy.record}
          </Button>
        </Empty>
      ) : (
        <ul className="divide-y divide-border">
          {items.map((item) => (
            <li
              className="grid min-w-0 gap-3 p-4 @2xl/overview:grid-cols-[minmax(0,1fr)_auto] @2xl/overview:items-start @2xl/overview:gap-4"
              key={item.id}
            >
              <div className="flex min-w-0 flex-col gap-1">
                <p className="text-sm font-semibold">
                  <KindName kind={item.kind} />
                </p>
                <p className="min-w-0 text-sm [overflow-wrap:anywhere] tabular-nums">
                  {describeTransaction(item, listIdentity)}
                </p>
                {item.kind === "income" || item.kind === "expense" ? (
                  <p className="min-w-0 text-sm [overflow-wrap:anywhere] text-muted-foreground">
                    {item.categoryAllocations.map((allocation, index) => (
                      <span key={index}>
                        {index > 0 ? " · " : null}
                        {allocation.category
                          ? copy.categoryAllocation(
                              listIdentity.category(allocation.category),
                              formatFinanceMoney(allocation.amount),
                            )
                          : copy.uncategorizedAllocation(
                              formatFinanceMoney(allocation.amount),
                            )}
                      </span>
                    ))}
                  </p>
                ) : null}
                {item.note ? (
                  <p className="min-w-0 text-sm [overflow-wrap:anywhere] text-muted-foreground">
                    {item.note}
                  </p>
                ) : null}
                {listIdentity.ambiguousTransactions.has(item.id) ? (
                  <p className="text-xs [overflow-wrap:anywhere] text-muted-foreground">
                    {copy.transactionId(item.id)}
                  </p>
                ) : null}
              </div>
              <div className="flex flex-wrap gap-2 @2xl/overview:justify-end">
                <Button
                  nativeButton={false}
                  render={
                    <Link
                      aria-label={copy.viewLabel(
                        overviewKindLabels[item.kind].label,
                        item.id,
                      )}
                      to={`/finance/transactions/${item.id}${buildFinanceSearch(ledgerId, { date, month: date.slice(0, 7) })}&return=overview`}
                    />
                  }
                  size="xs"
                  variant="outline"
                >
                  {copy.view}
                </Button>
                <Button
                  aria-label={copy.editLabel(
                    overviewKindLabels[item.kind].label,
                    item.id,
                  )}
                  onClick={(event) => {
                    editInvoker.current = event.currentTarget;
                    setEditTarget(item);
                  }}
                  size="xs"
                  type="button"
                  variant="outline"
                >
                  {copy.edit}
                </Button>
                <Button
                  aria-label={copy.deleteLabel(
                    overviewKindLabels[item.kind].label,
                    item.id,
                  )}
                  onClick={() => setDeleteTarget(item)}
                  size="xs"
                  type="button"
                  variant="outline"
                >
                  {copy.delete}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {query.isRefetchError && query.data ? (
        <div className="flex flex-wrap items-center gap-2 p-4" role="alert">
          <p>{copy.refreshError}</p>
          <Button
            disabled={query.isFetching}
            onClick={() => void query.refetch()}
            size="sm"
            variant="outline"
          >
            {copy.retry}
          </Button>
        </div>
      ) : null}
      {query.isFetchNextPageError ? (
        <div className="flex flex-wrap items-center gap-2 p-4" role="alert">
          <p>{copy.nextPageError}</p>
          <Button
            disabled={query.isFetchingNextPage}
            onClick={() => void query.fetchNextPage({ cancelRefetch: false })}
            size="sm"
            variant="outline"
          >
            {copy.retryMore}
          </Button>
        </div>
      ) : query.hasNextPage ? (
        <Button
          className="m-4"
          disabled={query.isFetchingNextPage}
          onClick={() => void query.fetchNextPage({ cancelRefetch: false })}
          size="sm"
          variant="outline"
        >
          {query.isFetchingNextPage ? copy.loadingMore : copy.loadMore}
        </Button>
      ) : null}
      {deleteTarget ? (
        <TransactionDeleteDialog
          onClose={() => setDeleteTarget(null)}
          onDeleted={() => {
            restoreDeleteFocus.current = true;
            onAnnounce(announcement.deleted);
            setDeleteTarget(null);
          }}
          onUnavailable={() => {
            restoreDeleteFocus.current = true;
            onAnnounce(announcement.unavailable);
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
            onAnnounce(announcement.adjustmentUpdated);
            setEditTarget(null);
          }}
          onRemoved={() => {
            restoreEditFocus.current = true;
            onAnnounce(announcement.adjustmentRemoved);
            setEditTarget(null);
          }}
          onUnavailable={() => {
            restoreEditFocus.current = true;
            onAnnounce(announcement.unavailable);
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
          onSaved={() => {
            restoreEditFocus.current = true;
            onAnnounce(announcement.updated);
            setEditTarget(null);
          }}
          onUnavailable={() => {
            restoreEditFocus.current = true;
            onAnnounce(announcement.unavailable);
            setEditTarget(null);
          }}
        />
      ) : null}
    </section>
  );
}
