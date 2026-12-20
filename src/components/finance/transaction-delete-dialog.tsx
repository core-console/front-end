import { useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useEffect, useRef, useState } from "react";

import { useDeleteFinanceTransaction } from "@/api/generated/core-console";
import {
  type FinanceTransactionResponseOutput,
  type MoneyResponse,
} from "@/api/generated/schemas";
import {
  formatFinanceAmount,
  formatSignedFinanceAmount,
} from "@/components/finance/finance-money";
import { ReferenceName } from "@/components/finance/reference-name";
import {
  getTransactionDeletion,
  settleTransactionDeletion,
  useTransactionDeletion,
} from "@/components/finance/transaction-deletion";
import { TransactionKindName } from "@/components/finance/transaction-kind-name";
import {
  buildResourceReferenceLabels,
  type TransactionReferenceParts,
} from "@/components/finance/transaction-list-identity";
import { isTransactionNotFound } from "@/components/finance/transaction-problem";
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
import { locale, localizeTerms, messages } from "@/lib/i18n";

type Transaction = FinanceTransactionResponseOutput;
type DeletionFailure = "failed" | "protected";
type Reference = { id: string; name: string; status: string };

const copy = messages.finance.transactions.delete;
const historyCopy = messages.finance.transactions.history;
const identityOptions = {
  activeSuffix: historyCopy.activeSuffix,
  archivedSuffix: historyCopy.archivedSuffix,
} as const;

function isProtectedDeletion(error: unknown) {
  if (typeof error !== "object" || error === null || !("info" in error))
    return false;
  const info = error.info;
  return (
    typeof info === "object" &&
    info !== null &&
    "code" in info &&
    info.code === "finance_linked_record_protected"
  );
}

function MoneyValue({ money }: { money: MoneyResponse }) {
  return (
    <>
      {formatFinanceAmount(money)} <span lang="en">{money.currency}</span>
    </>
  );
}

function DeleteAmount({ transaction }: { transaction: Transaction }) {
  if (transaction.kind === "internalTransfer") {
    return (
      <span className="flex min-w-0 flex-col items-end gap-1">
        <span className="min-w-0 text-base font-semibold [overflow-wrap:anywhere] tabular-nums">
          <span className="text-xs font-normal text-muted-foreground">
            {localizeTerms(copy.sourceAmount)}：
          </span>{" "}
          <MoneyValue money={transaction.sourceAmount} />
        </span>
        <span className="min-w-0 text-xs [overflow-wrap:anywhere] text-muted-foreground tabular-nums">
          {localizeTerms(copy.destinationAmount)}：
          <MoneyValue money={transaction.destinationAmount} />
        </span>
      </span>
    );
  }

  if (transaction.kind === "balanceAdjustment") {
    const formatted = formatSignedFinanceAmount(transaction.correctionDelta);
    return (
      <span className="min-w-0 text-base font-semibold [overflow-wrap:anywhere] tabular-nums">
        <span className="sr-only">{localizeTerms(copy.correctionDelta)}：</span>
        {formatted}{" "}
        <span lang="en">{transaction.correctionDelta.currency}</span>
      </span>
    );
  }

  return (
    <span className="min-w-0 text-base font-semibold [overflow-wrap:anywhere] tabular-nums">
      <span className="sr-only">{localizeTerms(copy.amount)}：</span>
      {transaction.kind === "income" ? "+" : "−"}
      <MoneyValue money={transaction.economicAmount} />
    </span>
  );
}

function DeleteRow({
  children,
  label,
}: {
  children: ReactNode;
  label: ReactNode;
}) {
  return (
    <span className="grid min-w-0 grid-cols-[6.25rem_minmax(0,1fr)] gap-x-3">
      <span className="text-muted-foreground">{label} </span>
      <span className="min-w-0 font-medium [overflow-wrap:anywhere] text-foreground">
        {children}
      </span>
    </span>
  );
}

function AccountValue({
  prefix,
  reference,
}: {
  prefix?: ReactNode;
  reference: Reference;
}) {
  const parts: TransactionReferenceParts = buildResourceReferenceLabels(
    [reference],
    "Account",
    identityOptions,
  ).parts(reference);
  return (
    <>
      <span className="block min-w-0">
        {prefix ? (
          <span className="font-normal text-muted-foreground">{prefix} </span>
        ) : null}
        <ReferenceName parts={parts} showIdentity={false} />
      </span>
      <span
        className="block text-xs font-normal text-muted-foreground"
        lang="en"
      >
        {historyCopy.identitySuffix("Account", reference.id)}
      </span>
    </>
  );
}

function DeleteProjection({ transaction }: { transaction: Transaction }) {
  if (transaction.kind === "internalTransfer") {
    return (
      <>
        <DeleteRow label={localizeTerms(copy.sourceAccount)}>
          <AccountValue reference={transaction.sourceAccount} />
        </DeleteRow>{" "}
        <DeleteRow label={localizeTerms(copy.destinationAccount)}>
          <AccountValue reference={transaction.destinationAccount} />
        </DeleteRow>
      </>
    );
  }
  if (transaction.kind === "balanceAdjustment") {
    return (
      <DeleteRow label={localizeTerms(copy.account)}>
        <AccountValue reference={transaction.account} />
      </DeleteRow>
    );
  }
  return (
    <DeleteRow label={localizeTerms(copy.account)}>
      <AccountValue
        prefix={localizeTerms(
          transaction.kind === "income" ? copy.intoAccount : copy.fromAccount,
        )}
        reference={transaction.account}
      />
    </DeleteRow>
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
  const confirming = useRef(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<DeletionFailure | null>(null);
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
    if (
      confirming.current ||
      deleting ||
      getTransactionDeletion(queryClient, ledgerId, transactionId)
    )
      return;
    confirming.current = true;
    setDeleting(true);
    setError(null);
    let stale = false;
    try {
      await mutation.mutateAsync({ ledgerId, transactionId });
    } catch (failure) {
      if (isTransactionNotFound(failure)) {
        stale = true;
      } else {
        confirming.current = false;
        if (mounted.current) {
          setDeleting(false);
          setError(isProtectedDeletion(failure) ? "protected" : "failed");
        }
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
        if (!nextOpen && !deleting) onClose();
      }}
      open={open}
    >
      <AlertDialogContent
        aria-busy={deleting}
        className="max-h-[calc(100svh-2rem)] overflow-y-auto sm:max-w-md"
        initialFocus={cancelRef}
        lang={locale}
      >
        <AlertDialogHeader>
          <AlertDialogTitle>{localizeTerms(copy.title)}</AlertDialogTitle>
          <AlertDialogDescription className="w-full min-w-0 text-left text-sm text-pretty [overflow-wrap:anywhere] text-muted-foreground">
            <span className="flex min-w-0 flex-col border-b border-border pb-3 text-right">
              <DeleteAmount transaction={transaction} />
            </span>{" "}
            <span className="flex min-w-0 flex-col gap-2 pt-1">
              <DeleteRow label={localizeTerms(copy.date)}>
                <time dateTime={transaction.transactionDate}>
                  {transaction.transactionDate}
                </time>
              </DeleteRow>{" "}
              <DeleteRow label={localizeTerms(copy.kind)}>
                <TransactionKindName kind={transaction.kind} />
              </DeleteRow>{" "}
              <DeleteProjection transaction={transaction} />{" "}
              <DeleteRow label={localizeTerms(copy.transactionId)}>
                <span lang="en">{transaction.id}</span>
              </DeleteRow>
            </span>{" "}
            <span className="mt-3 block font-medium text-destructive">
              {localizeTerms(copy.impact)}
            </span>
          </AlertDialogDescription>
        </AlertDialogHeader>
        {error ? (
          <p
            className="min-w-0 text-sm font-medium [overflow-wrap:anywhere] text-destructive"
            role="alert"
          >
            {localizeTerms(
              error === "protected" ? copy.protected : copy.failed,
            )}
          </p>
        ) : null}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={deleting} ref={cancelRef}>
            {localizeTerms(copy.cancel)}
          </AlertDialogCancel>
          <AlertDialogAction
            disabled={deleting}
            onClick={() => void confirm()}
            variant="destructive"
          >
            {localizeTerms(deleting ? copy.deleting : copy.confirm)}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
