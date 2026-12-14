import { useQueryClient } from "@tanstack/react-query";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import { Link, useNavigate } from "react-router";

import {
  useDeleteFinanceTransaction,
  useGetFinanceTransaction,
} from "@/api/generated/core-console";
import { FinanceTransactionResponse } from "@/api/generated/schemas";
import type { FinanceTransactionResponseOutput } from "@/api/generated/schemas";
import {
  formatFinanceAmount,
  formatFinanceMoney,
  formatSignedFinanceMoney,
} from "@/components/finance/finance-money";
import { BalanceAdjustmentEditDialog } from "@/components/finance/balance-adjustment-edit-dialog";
import {
  isMissingAdjustmentTransaction,
  reconcileMissingAdjustmentTransaction,
} from "@/components/finance/balance-adjustment-missing-transaction";
import {
  balanceAdjustmentReplacementKey,
  observeBalanceAdjustmentTransactionMissing,
  useBalanceAdjustmentReplacementPending,
} from "@/components/finance/balance-adjustment-replacement-lock";
import { ReferenceName } from "@/components/finance/reference-name";
import { TransactionEditDialog } from "@/components/finance/transaction-edit-dialog";
import { TransactionKindName } from "@/components/finance/transaction-kind-name";
import {
  getTransactionDeletion,
  settleTransactionDeletion,
  useTransactionDeletion,
} from "@/components/finance/transaction-deletion";
import {
  buildFinanceSearch,
  type FinanceRouteState,
} from "@/components/finance/finance-route-state";
import {
  buildResourceReferenceLabels,
  type TransactionReferenceParts,
} from "@/components/finance/transaction-list-identity";
import {
  overviewKindLabels,
  type OverviewTransactionKind,
} from "@/components/finance/overview-transaction-kind";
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
import { locale, localizeTerms, localizeTermsText, messages } from "@/lib/i18n";

type Transaction = FinanceTransactionResponseOutput;

const copy = messages.finance.transactions.detail;
const historyCopy = messages.finance.transactions.history;
const identityOptions = {
  activeSuffix: historyCopy.activeSuffix,
  archivedSuffix: historyCopy.archivedSuffix,
} as const;

// Deletion confirmation copy remains owned by the dedicated deletion workflow.
const deleteKindLabels = {
  balanceAdjustment: "Balance Adjustment",
  expense: "Expense",
  income: "Income",
  internalTransfer: "Internal Transfer",
} as const;
const deleteDateFormatter = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "long",
  timeZone: "UTC",
  year: "numeric",
});

function formatDeleteDate(value: string) {
  return deleteDateFormatter.format(new Date(`${value}T00:00:00Z`));
}

function localizedKindSentence(
  sentence: string,
  kind: OverviewTransactionKind,
) {
  const label = overviewKindLabels[kind].label;
  const index = sentence.indexOf(label);
  if (index < 0) return sentence;
  return (
    <>
      {sentence.slice(0, index)}
      <TransactionKindName kind={kind} />
      {sentence.slice(index + label.length)}
    </>
  );
}

function ReferenceValue({
  amount,
  prefix,
  reference,
  resource,
}: {
  amount?: string;
  prefix?: ReactNode;
  reference: { id: string; name: string; status: string };
  resource: "Account" | "Category";
}) {
  const parts: TransactionReferenceParts = buildResourceReferenceLabels(
    [reference],
    resource,
    identityOptions,
  ).parts(reference);
  return (
    <div className="min-w-0">
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
        {prefix ? (
          <span className="text-muted-foreground">{prefix}</span>
        ) : null}
        <span className="min-w-0 [overflow-wrap:anywhere]">
          <ReferenceName parts={parts} showIdentity={false} />
        </span>
        {amount ? (
          <span className="text-sm text-muted-foreground tabular-nums">
            {amount}
          </span>
        ) : null}
      </div>
      <span className="block text-xs text-muted-foreground" lang="en">
        {historyCopy.identitySuffix(resource, reference.id)}
      </span>
    </div>
  );
}

function DetailRow({
  children,
  label,
}: {
  children: ReactNode;
  label: ReactNode;
}) {
  return (
    <>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 font-medium [overflow-wrap:anywhere]">
        {children}
      </dd>
    </>
  );
}

function HeaderAmount({ transaction }: { transaction: Transaction }) {
  if (transaction.kind === "income" || transaction.kind === "expense") {
    return (
      <p className="min-w-0 text-right text-xl font-semibold [overflow-wrap:anywhere] tabular-nums">
        <span className="sr-only">{localizeTerms(copy.amount)}：</span>
        <span aria-hidden="true">
          {transaction.kind === "income" ? "+" : "−"}
        </span>
        {formatFinanceAmount(transaction.economicAmount)}{" "}
        <span className="text-sm font-medium text-muted-foreground" lang="en">
          {transaction.economicAmount.currency}
        </span>
      </p>
    );
  }
  if (transaction.kind === "internalTransfer") {
    return (
      <div className="min-w-0 text-right">
        <p className="text-xl font-semibold [overflow-wrap:anywhere] tabular-nums">
          <span className="sr-only">{localizeTerms(copy.sourceAmount)}：</span>
          {formatFinanceMoney(transaction.sourceAmount)}
        </p>
        <p className="mt-1 text-sm [overflow-wrap:anywhere] text-muted-foreground tabular-nums">
          {copy.destinationAccount}{" "}
          {formatFinanceMoney(transaction.destinationAmount)}
        </p>
      </div>
    );
  }
  return (
    <p className="min-w-0 text-right text-xl font-semibold [overflow-wrap:anywhere] tabular-nums">
      <span className="sr-only">{localizeTerms(copy.correctionDelta)}：</span>
      {formatSignedFinanceMoney(transaction.correctionDelta)}
    </p>
  );
}

function CategoryValues({ transaction }: { transaction: Transaction }) {
  if (transaction.kind !== "income" && transaction.kind !== "expense") {
    return (
      <>
        <span aria-hidden="true">—</span>
        <span className="sr-only">{copy.notApplicable}</span>
      </>
    );
  }
  return (
    <div className="flex min-w-0 flex-col gap-2">
      {transaction.categoryAllocations.map((allocation, index) =>
        allocation.category ? (
          <ReferenceValue
            amount={formatFinanceMoney(allocation.amount)}
            key={index}
            reference={allocation.category}
            resource="Category"
          />
        ) : (
          <span
            className="flex min-w-0 flex-wrap items-baseline gap-x-2"
            key={index}
          >
            <span>{copy.uncategorized}</span>
            <span className="text-sm text-muted-foreground tabular-nums">
              {formatFinanceMoney(allocation.amount)}
            </span>
          </span>
        ),
      )}
    </div>
  );
}

function TransactionProjection({ transaction }: { transaction: Transaction }) {
  if (transaction.kind === "income" || transaction.kind === "expense") {
    return (
      <>
        <DetailRow label={localizeTerms(copy.account)}>
          <ReferenceValue
            prefix={
              transaction.kind === "income"
                ? copy.intoAccount
                : copy.fromAccount
            }
            reference={transaction.account}
            resource="Account"
          />
        </DetailRow>
        <DetailRow label={localizeTerms(copy.category)}>
          <CategoryValues transaction={transaction} />
        </DetailRow>
      </>
    );
  }
  if (transaction.kind === "internalTransfer") {
    return (
      <DetailRow label={localizeTerms(copy.account)}>
        <ReferenceValue
          prefix={copy.sourceAccount}
          reference={transaction.sourceAccount}
          resource="Account"
        />
        <div className="mt-1">
          <ReferenceValue
            prefix={copy.destinationAccount}
            reference={transaction.destinationAccount}
            resource="Account"
          />
        </div>
      </DetailRow>
    );
  }
  return (
    <>
      <DetailRow label={localizeTerms(copy.account)}>
        <ReferenceValue reference={transaction.account} resource="Account" />
      </DetailRow>
      <DetailRow label={localizeTerms(copy.category)}>
        <CategoryValues transaction={transaction} />
      </DetailRow>
    </>
  );
}

function deleteSummary(transaction: Transaction) {
  const reference = (value: { id: string; name: string; status: string }) =>
    `${value.name}${value.status === "archived" ? " (archived)" : ""} (Account ID ${value.id})`;
  if (transaction.kind === "internalTransfer") {
    return `${formatFinanceMoney(transaction.sourceAmount)} leaves ${reference(transaction.sourceAccount)} and ${formatFinanceMoney(transaction.destinationAmount)} enters ${reference(transaction.destinationAccount)}.`;
  }
  if (transaction.kind === "balanceAdjustment") {
    return `The signed correction ${formatSignedFinanceMoney(transaction.correctionDelta)} for ${reference(transaction.account)} will be removed.`;
  }
  return `${formatFinanceMoney(transaction.economicAmount)} ${transaction.kind === "income" ? "enters" : "leaves"} ${reference(transaction.account)}.`;
}

function isNotFound(error: unknown) {
  return (
    typeof error === "object" &&
    error !== null &&
    "status" in error &&
    error.status === 404
  );
}

export function TransactionDeleteDialog({
  onClose,
  onDeleted,
  onUnavailable,
  open,
  transaction,
}: {
  onClose: () => void;
  onDeleted: () => void;
  onUnavailable: () => void;
  open: boolean;
  transaction: Transaction;
}) {
  const queryClient = useQueryClient();
  const cancelRef = useRef<HTMLButtonElement>(null);
  const mounted = useRef(true);
  const [error, setError] = useState("");
  const mutation = useDeleteFinanceTransaction();
  const ledgerId = transaction.ledgerId;
  const transactionId = transaction.id;
  const terminalDeletion = useTransactionDeletion(ledgerId, transactionId);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const confirm = async () => {
    if (getTransactionDeletion(queryClient, ledgerId, transactionId)) return;
    setError("");
    let stale = false;
    try {
      await mutation.mutateAsync({ ledgerId, transactionId });
    } catch (failure) {
      if (isNotFound(failure)) {
        stale = true;
      } else {
        if (mounted.current)
          setError("Transaction could not be deleted. Try again.");
        return;
      }
    }
    await settleTransactionDeletion(
      queryClient,
      transaction,
      stale ? "unavailable" : "deleted",
    );
    if (mounted.current) {
      if (stale) onUnavailable();
      else onDeleted();
    }
  };

  if (terminalDeletion) return null;

  return (
    <AlertDialog
      onOpenChange={(nextOpen) => {
        if (!nextOpen && !mutation.isPending) onClose();
      }}
      open={open}
    >
      <AlertDialogContent
        aria-busy={mutation.isPending}
        initialFocus={cancelRef}
      >
        <AlertDialogHeader>
          <AlertDialogTitle>Delete transaction?</AlertDialogTitle>
          <AlertDialogDescription className="min-w-0 [overflow-wrap:anywhere]">
            <span className="block">Transaction ID {transactionId}</span>
            <span className="block">
              {formatDeleteDate(transaction.transactionDate)} ·{" "}
              {deleteKindLabels[transaction.kind]}. {deleteSummary(transaction)}{" "}
              Deletion immediately changes derived balances and statistics. This
              cannot be undone or restored.
            </span>
          </AlertDialogDescription>
        </AlertDialogHeader>
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={mutation.isPending} ref={cancelRef}>
            Cancel
          </AlertDialogCancel>
          <AlertDialogAction
            disabled={mutation.isPending}
            onClick={() => void confirm()}
            variant="destructive"
          >
            {mutation.isPending ? "Deleting…" : "Delete transaction"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function TransactionDetail({
  ledgerId,
  resource,
  routeState,
  transactionId,
  returnToOverview,
}: {
  ledgerId: string;
  resource: FinanceRouteState["resource"];
  routeState: FinanceRouteState;
  transactionId: string;
  returnToOverview: boolean;
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [deleteTarget, setDeleteTarget] = useState<Transaction | null>(null);
  const terminalDeletion = useTransactionDeletion(ledgerId, transactionId);
  const [editOpen, setEditOpen] = useState(false);
  const [adjustmentEditOpen, setAdjustmentEditOpen] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const [announcement, setAnnouncement] = useState<ReactNode>("");
  const adjustmentCompletion = useRef<
    "updated" | "removed" | "unavailable" | null
  >(null);
  const mounted = useRef(true);
  const adjustmentReplacementPending = useBalanceAdjustmentReplacementPending(
    ledgerId,
    transactionId,
  );
  const unavailableHeading = useRef<HTMLHeadingElement>(null);
  const editButton = useRef<HTMLButtonElement>(null);
  const restoreEditFocus = useRef(false);
  const historyHref = `/finance/transactions${buildFinanceSearch(ledgerId, routeState.portable, resource)}`;
  const returnHref =
    returnToOverview && routeState.portable.month && routeState.portable.date
      ? `/finance/overview${buildFinanceSearch(ledgerId, { month: routeState.portable.month, date: routeState.portable.date })}`
      : historyHref;
  const transactionQuery = useGetFinanceTransaction(ledgerId, transactionId, {
    query: {
      enabled: () =>
        !unavailable &&
        !getTransactionDeletion(queryClient, ledgerId, transactionId),
      retry: (count, error) => !isNotFound(error) && count < 3,
      select: (response) => FinanceTransactionResponse.parse(response.data),
    },
  });
  const transaction = transactionQuery.data;
  const detailMissing = isMissingAdjustmentTransaction(transactionQuery.error);
  const detailMismatch =
    transaction &&
    (transaction.id !== transactionId ||
      transaction.ledgerId !== ledgerId ||
      (adjustmentEditOpen && transaction.kind !== "balanceAdjustment"));
  const notAvailable =
    Boolean(terminalDeletion) ||
    unavailable ||
    (!adjustmentEditOpen && !adjustmentReplacementPending && detailMissing) ||
    (!adjustmentReplacementPending && detailMismatch);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const finishAdjustmentUnavailable = useCallback(() => {
    if (!mounted.current || adjustmentCompletion.current) return;
    adjustmentCompletion.current = "unavailable";
    setAdjustmentEditOpen(false);
    setUnavailable(true);
    setAnnouncement(localizeTerms(copy.unavailableAnnouncement));
  }, []);
  useEffect(() => {
    if (!adjustmentEditOpen || !detailMissing || unavailable) return;
    if (
      observeBalanceAdjustmentTransactionMissing(
        balanceAdjustmentReplacementKey(ledgerId, transactionId),
      )
    )
      return;
    void reconcileMissingAdjustmentTransaction(
      queryClient,
      ledgerId,
      transactionId,
    ).then(finishAdjustmentUnavailable);
  }, [
    adjustmentEditOpen,
    adjustmentReplacementPending,
    detailMissing,
    unavailable,
    ledgerId,
    transactionId,
    queryClient,
    finishAdjustmentUnavailable,
  ]);

  useEffect(() => {
    if (notAvailable) unavailableHeading.current?.focus();
  }, [notAvailable]);
  useEffect(() => {
    if (editOpen || adjustmentEditOpen || !restoreEditFocus.current) return;
    const target = editButton.current?.isConnected
      ? editButton.current
      : document.getElementById("finance-title");
    target?.focus();
    restoreEditFocus.current = false;
  }, [editOpen, adjustmentEditOpen]);

  const unavailableMessage =
    terminalDeletion === "deleted"
      ? localizeTerms(copy.deleted)
      : terminalDeletion === "unavailable"
        ? localizeTerms(copy.unavailableAnnouncement)
        : announcement;
  const hasUnavailableMessage = Boolean(terminalDeletion || announcement);

  let content: ReactNode;
  if (notAvailable) {
    content = (
      <div
        className="flex flex-col gap-3 rounded-lg border border-border bg-card p-6"
        lang={locale}
      >
        {hasUnavailableMessage ? (
          <p role="status">
            <span id="transaction-unavailable-message">
              {unavailableMessage}
            </span>
          </p>
        ) : null}
        <h2
          aria-describedby={
            hasUnavailableMessage
              ? "transaction-unavailable-message"
              : undefined
          }
          className="text-lg font-semibold"
          ref={unavailableHeading}
          tabIndex={-1}
        >
          {localizeTerms(copy.unavailableTitle)}
        </h2>
        <p className="text-sm text-muted-foreground">
          {localizeTerms(copy.unavailableDescription)}
        </p>
        <Link className="w-fit text-sm underline" to={historyHref}>
          {localizeTerms(copy.goToTransactions)}
        </Link>
      </div>
    );
  } else if (adjustmentReplacementPending && detailMismatch) {
    content = (
      <p lang={locale} role="status">
        {localizeTerms(copy.replacementPending)}
      </p>
    );
  } else if (transactionQuery.isPending) {
    content = (
      <p
        aria-label={localizeTermsText(copy.loadingLabel)}
        lang={locale}
        role="status"
      >
        {localizeTerms(copy.loading)}
      </p>
    );
  } else if ((transactionQuery.isError && !editOpen) || !transaction) {
    content = (
      <div
        className="rounded-lg border border-border bg-card p-6"
        lang={locale}
      >
        <p role="alert">{localizeTerms(copy.error)}</p>
        <Button
          onClick={() => void transactionQuery.refetch()}
          size="sm"
          variant="outline"
        >
          {copy.retry}
        </Button>
        <Link className="ml-3 text-sm underline" to={historyHref}>
          {localizeTerms(copy.goToTransactions)}
        </Link>
      </div>
    );
  } else {
    const kindLabel = overviewKindLabels[transaction.kind].label;
    content = (
      <div className="flex min-w-0 flex-col gap-4" lang={locale}>
        <p aria-live="polite" className="sr-only" lang={locale} role="status">
          {announcement}
        </p>
        <Link
          className="inline-flex w-fit items-center gap-1 text-sm underline"
          state={returnToOverview ? undefined : { historyReturn: true }}
          to={returnHref}
        >
          <span aria-hidden="true">←</span>
          {localizeTerms(
            returnToOverview ? copy.backToOverview : copy.backToTransactions,
          )}
        </Link>
        <article
          aria-labelledby="transaction-detail-title"
          className="min-w-0 rounded-lg border border-border bg-card p-4 sm:p-6"
        >
          <h2 className="sr-only" id="transaction-detail-title">
            {localizeTerms(copy.title)}
          </h2>
          <div className="flex min-w-0 flex-wrap items-start justify-between gap-4 border-b border-border pb-4">
            <p className="min-w-0 text-lg font-semibold">
              <TransactionKindName kind={transaction.kind} />
            </p>
            <HeaderAmount transaction={transaction} />
          </div>
          <dl className="mt-4 grid min-w-0 grid-cols-[6rem_minmax(0,1fr)] gap-x-4 gap-y-3 text-sm">
            <DetailRow label={localizeTerms(copy.date)}>
              <time dateTime={transaction.transactionDate}>
                {transaction.transactionDate}
              </time>
            </DetailRow>
            <DetailRow label={localizeTerms(copy.kind)}>
              <TransactionKindName kind={transaction.kind} />
            </DetailRow>
            <TransactionProjection transaction={transaction} />
            <DetailRow label={localizeTerms(copy.note)}>
              {transaction.note ?? copy.noNote}
            </DetailRow>
            <DetailRow label={localizeTerms(copy.transactionId)}>
              <span lang="en">{transaction.id}</span>
            </DetailRow>
          </dl>
          {transaction.kind === "balanceAdjustment" ? (
            <p className="mt-4 text-sm text-muted-foreground">
              {localizeTerms(copy.adjustmentSemantics)}
            </p>
          ) : null}
          <div className="mt-5 flex flex-wrap gap-2">
            <Button
              aria-label={copy.editLabel(kindLabel, transaction.id)}
              ref={editButton}
              onClick={() => {
                if (transaction.kind === "balanceAdjustment") {
                  adjustmentCompletion.current = null;
                  setAdjustmentEditOpen(true);
                } else setEditOpen(true);
              }}
            >
              {copy.edit}
            </Button>
            <Button
              aria-label={copy.deleteLabel(kindLabel, transaction.id)}
              className="text-destructive hover:text-destructive"
              onClick={() => setDeleteTarget(transaction)}
              variant="outline"
            >
              {copy.delete}
            </Button>
          </div>
        </article>
        {editOpen ? (
          <TransactionEditDialog
            ledgerId={ledgerId}
            transactionId={transactionId}
            onClose={() => {
              restoreEditFocus.current = true;
              setEditOpen(false);
            }}
            onSaved={(kind) => {
              restoreEditFocus.current = true;
              setEditOpen(false);
              setAnnouncement(
                localizedKindSentence(
                  copy.updated(overviewKindLabels[kind].label),
                  kind,
                ),
              );
            }}
            onUnavailable={() => {
              setEditOpen(false);
              setUnavailable(true);
              setAnnouncement(localizeTerms(copy.unavailableAnnouncement));
            }}
          />
        ) : null}
      </div>
    );
  }
  return (
    <>
      {content}
      {deleteTarget ? (
        <TransactionDeleteDialog
          open
          transaction={deleteTarget}
          onClose={() => setDeleteTarget(null)}
          onDeleted={() => {
            flushSync(() => {
              setDeleteTarget(null);
              setUnavailable(true);
            });
            navigate(returnHref, {
              flushSync: true,
              replace: true,
              state: { deletedTransactionLedgerId: ledgerId },
            });
          }}
          onUnavailable={() => {
            flushSync(() => {
              setDeleteTarget(null);
              setUnavailable(true);
              setAnnouncement(localizeTerms(copy.unavailableAnnouncement));
            });
          }}
        />
      ) : null}
      {adjustmentEditOpen && !terminalDeletion ? (
        <BalanceAdjustmentEditDialog
          ledgerId={ledgerId}
          transactionId={transactionId}
          onClose={() => {
            restoreEditFocus.current = true;
            setAdjustmentEditOpen(false);
          }}
          onSaved={() => {
            if (adjustmentCompletion.current) return;
            adjustmentCompletion.current = "updated";
            restoreEditFocus.current = true;
            setAdjustmentEditOpen(false);
            setAnnouncement(
              localizedKindSentence(
                copy.updated(overviewKindLabels.balanceAdjustment.label),
                "balanceAdjustment",
              ),
            );
          }}
          onRemoved={() => {
            if (adjustmentCompletion.current) return;
            adjustmentCompletion.current = "removed";
            setAdjustmentEditOpen(false);
            setUnavailable(true);
            setAnnouncement(
              localizedKindSentence(
                copy.removed(overviewKindLabels.balanceAdjustment.label),
                "balanceAdjustment",
              ),
            );
          }}
          onUnavailable={finishAdjustmentUnavailable}
        />
      ) : null}
    </>
  );
}
