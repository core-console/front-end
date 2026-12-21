import { useQueryClient } from "@tanstack/react-query";
import {
  type FormEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";

import {
  getGetFinanceOverviewQueryKey,
  getGetBalanceAdjustmentContextQueryKey,
  getGetFinanceTransactionQueryKey,
  getListFinanceAccountsQueryKey,
  getListFinanceTransactionsQueryKey,
  useGetBalanceAdjustmentContext,
  useGetFinanceTransaction,
  useListFinanceAccounts,
  useListFinanceCurrencies,
  useReplaceBalanceAdjustment,
  type replaceBalanceAdjustmentResponseSuccess,
} from "@/api/generated/core-console";
import {
  AccountResponse,
  BalanceAdjustmentContextResponse,
  CurrencyResponse,
  FinanceRequestDate,
  FinanceTransactionResponse,
  ProblemDetails,
  ReplaceBalanceAdjustmentRequest,
  ReplaceBalanceAdjustmentResultResponse,
  type BalanceAdjustmentContextResponseOutput,
  type FinanceTransactionResponseOutput,
} from "@/api/generated/schemas";
import {
  isMissingAdjustmentTransaction,
  reconcileMissingAdjustmentTransaction,
} from "@/components/finance/balance-adjustment-missing-transaction";
import {
  balanceAdjustmentReplacementKey,
  claimBalanceAdjustmentReplacement,
  observeBalanceAdjustmentTransactionMissing,
  releaseBalanceAdjustmentReplacement,
  useBalanceAdjustmentReplacementPending,
} from "@/components/finance/balance-adjustment-replacement-lock";
import { subtractExactDecimals } from "@/components/finance/finance-decimal";
import { formatFinanceMoney } from "@/components/finance/finance-money";
import {
  getTransactionDeletion,
  useTransactionDeletion,
} from "@/components/finance/transaction-deletion";
import { TransactionDependencyStatus } from "@/components/finance/transaction-dependency-status";
import { buildWorkflowReferenceLabels } from "@/components/finance/transaction-form-identity";
import {
  captureBalanceAdjustmentHistoryMembership,
  reconcileBalanceAdjustmentReplacementHistories,
} from "@/components/finance/transaction-history-cache";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import {
  glossary,
  locale,
  localizeTerms,
  localizeTermsText,
  messages,
  type LocalizedMessage,
} from "@/lib/i18n";

type Adjustment = Extract<
  FinanceTransactionResponseOutput,
  { kind: "balanceAdjustment" }
>;
type Context = BalanceAdjustmentContextResponseOutput;
type ConflictCode =
  "account_balance_changed" | "finance_account_semantics_changed";
type Completion = "updated" | "removed" | "unavailable";
type ReplacementOperation = (
  session: NonNullable<ReturnType<typeof claimBalanceAdjustmentReplacement>>,
) => Promise<Completion | undefined>;
type AccountReference = {
  currency: string;
  id: string;
  name: string;
  status: AccountResponse["status"];
};
type AdjustmentField =
  "accountId" | "note" | "targetBalance" | "transactionDate";
type FieldErrors = Partial<Record<AdjustmentField, LocalizedMessage>>;

const editCopy = messages.finance.transactions.balanceAdjustment.edit;
const sharedCopy = messages.finance.transactions.balanceAdjustment.shared;
const validationCopy =
  messages.finance.transactions.balanceAdjustment.validation;
const conflictCopy = messages.finance.transactions.balanceAdjustment.conflicts;
const problemsCopy = messages.finance.transactions.balanceAdjustment.problems;

const decimal = /^-?\d+(?:\.\d+)?$/;
const durableIntegerDigitsMax = 131_072;

function status(error: unknown) {
  return typeof error === "object" && error !== null && "status" in error
    ? error.status
    : undefined;
}
function problemCode(error: unknown) {
  const parsed = ProblemDetails.safeParse(
    typeof error === "object" && error !== null && "info" in error
      ? error.info
      : undefined,
  );
  return parsed.success ? parsed.data.code : undefined;
}
function validDate(value: string, account: AccountResponse | undefined) {
  return (
    FinanceRequestDate.safeParse(value).success &&
    (!account || value >= account.trackingStartDate)
  );
}
function normalizedIntegerDigitCount(value: string) {
  return value.replace(/^-/, "").split(".", 1)[0]!.replace(/^0+/, "").length;
}
function natureText(nature: "asset" | "liability") {
  return nature === "asset" ? sharedCopy.asset : sharedCopy.liability;
}
function focusMovedSince(request: { origin: Element | null }) {
  const active = document.activeElement;
  return (
    active instanceof HTMLElement &&
    active !== document.body &&
    active !== request.origin &&
    active.matches("input, textarea, select, button")
  );
}

export function BalanceAdjustmentEditDialog({
  ledgerId,
  transactionId,
  onClose,
  onSaved,
  onRemoved,
  onUnavailable,
}: {
  ledgerId: string;
  transactionId: string;
  onClose: () => void;
  onSaved: () => void;
  onRemoved: () => void;
  onUnavailable: () => void;
}) {
  const pending = useBalanceAdjustmentReplacementPending(
    ledgerId,
    transactionId,
  );
  const [needsFreshDetail, setNeedsFreshDetail] = useState(pending);
  const [refreshFailed, setRefreshFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const mounted = useRef(true);
  const completion = useRef<Completion | null>(null);
  const [unavailableCalled, setUnavailableCalled] = useState(false);
  const [initialized, setInitialized] = useState<{
    identity: string;
    transaction: Adjustment;
  } | null>(null);
  const queryClient = useQueryClient();
  const terminalDeletion = useTransactionDeletion(ledgerId, transactionId);
  const detail = useGetFinanceTransaction(ledgerId, transactionId, {
    query: {
      enabled: () =>
        !getTransactionDeletion(queryClient, ledgerId, transactionId),
      refetchOnMount: "always",
      retry: (count, error) => status(error) !== 404 && count < 3,
      select: (response) => FinanceTransactionResponse.parse(response.data),
    },
  });
  const refetchDetail = detail.refetch;
  const ready =
    detail.isFetchedAfterMount &&
    detail.isSuccess &&
    !detail.isFetching &&
    !detail.isRefetchError &&
    !needsFreshDetail &&
    (!pending || busy);
  const identity = balanceAdjustmentReplacementKey(ledgerId, transactionId);
  const matchingAdjustment =
    detail.data?.kind === "balanceAdjustment" &&
    detail.data.id === transactionId &&
    detail.data.ledgerId === ledgerId;
  const changedResource =
    detail.isSuccess && !detail.isFetching && !matchingAdjustment;
  // The host owns settlement, even if its form is no longer mounted.
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const finish = useCallback(
    (outcome: Completion) => {
      if (!mounted.current || completion.current) return;
      completion.current = outcome;
      if (outcome === "updated") onSaved();
      else if (outcome === "removed") onRemoved();
      else onUnavailable();
    },
    [onSaved, onRemoved, onUnavailable],
  );

  async function runReplacement(operation: ReplacementOperation) {
    const session = claimBalanceAdjustmentReplacement(identity);
    if (!session) return;
    setBusy(true);
    try {
      const outcome = await operation(session);
      if (outcome) finish(outcome);
    } finally {
      // Neither releasing authority nor clearing the host's busy state belongs
      // to the form's mount lifetime. Cache reconciliation is awaited above.
      releaseBalanceAdjustmentReplacement(session);
      if (mounted.current) setBusy(false);
    }
  }

  const showForm =
    initialized?.identity === identity &&
    (busy ||
      (!pending &&
        !needsFreshDetail &&
        !isMissingAdjustmentTransaction(detail.error) &&
        !changedResource));

  useEffect(() => {
    if (!ready || !matchingAdjustment) return;
    const transaction = detail.data as Adjustment;
    setInitialized((current) =>
      current?.identity === identity ? current : { identity, transaction },
    );
  }, [ready, matchingAdjustment, detail.data, identity]);

  useEffect(() => {
    if (pending && !busy) setNeedsFreshDetail(true);
  }, [pending, busy]);
  useEffect(() => {
    if (
      pending ||
      !needsFreshDetail ||
      refreshFailed ||
      getTransactionDeletion(queryClient, ledgerId, transactionId)
    )
      return;
    let active = true;
    void refetchDetail().then((result) => {
      if (!active) return;
      if (
        result.isSuccess &&
        !result.isRefetchError &&
        result.data?.kind === "balanceAdjustment" &&
        result.data?.id === transactionId &&
        result.data.ledgerId === ledgerId
      ) {
        setNeedsFreshDetail(false);
      } else if (!isMissingAdjustmentTransaction(result.error)) {
        setRefreshFailed(true);
      }
    });
    return () => {
      active = false;
    };
  }, [
    pending,
    needsFreshDetail,
    refreshFailed,
    refetchDetail,
    ledgerId,
    transactionId,
    queryClient,
  ]);
  useEffect(() => {
    if (
      !unavailableCalled &&
      detail.isFetchedAfterMount &&
      detail.isError &&
      isMissingAdjustmentTransaction(detail.error)
    ) {
      if (observeBalanceAdjustmentTransactionMissing(identity) || busy) return;
      setUnavailableCalled(true);
      void (async () => {
        await reconcileMissingAdjustmentTransaction(
          queryClient,
          ledgerId,
          transactionId,
        );
        finish("unavailable");
      })();
    }
  }, [
    unavailableCalled,
    pending,
    busy,
    detail.isFetchedAfterMount,
    detail.isError,
    detail.error,
    ledgerId,
    transactionId,
    identity,
    queryClient,
    finish,
  ]);

  useEffect(() => {
    if (terminalDeletion) finish("unavailable");
  }, [terminalDeletion, finish]);
  if (terminalDeletion) return null;

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy && !pending) onClose();
      }}
    >
      <DialogContent
        aria-busy={busy || pending}
        className="max-h-[calc(100svh-2rem)] overflow-y-auto sm:max-w-md"
        closeLabel={localizeTermsText(sharedCopy.close)}
        finalFocus={false}
        lang={locale}
        showCloseButton={!busy && !pending}
      >
        <DialogHeader>
          <DialogTitle>{localizeTerms(editCopy.title)}</DialogTitle>
          <DialogDescription>
            {localizeTerms(editCopy.description)}
          </DialogDescription>
        </DialogHeader>
        {initialized?.identity === identity ? (
          <div hidden={!showForm}>
            <div className="grid gap-4">
              <EditForm
                key={identity}
                transaction={initialized.transaction}
                onClose={onClose}
                onUnavailable={() => finish("unavailable")}
                active={showForm}
                busy={busy}
                runReplacement={runReplacement}
              />
            </div>
          </div>
        ) : null}
        {!showForm ? (
          <>
            <p role="status" className="text-sm text-muted-foreground">
              {localizeTerms(
                pending
                  ? editCopy.replacementPending
                  : needsFreshDetail
                    ? editCopy.refreshing
                    : editCopy.loadingDescription,
              )}
            </p>
            {refreshFailed ||
            (detail.isError &&
              !isMissingAdjustmentTransaction(detail.error)) ? (
              <p role="alert">{localizeTerms(editCopy.loadError)}</p>
            ) : null}
            {ready && changedResource ? (
              <p role="alert">{localizeTerms(editCopy.mismatch)}</p>
            ) : null}
            <DialogFooter>
              <Button
                onClick={onClose}
                disabled={pending || busy}
                type="button"
                variant="outline"
              >
                {localizeTerms(sharedCopy.cancel)}
              </Button>
              {changedResource ||
              refreshFailed ||
              (detail.isError &&
                !isMissingAdjustmentTransaction(detail.error)) ? (
                <Button
                  onClick={() => {
                    setRefreshFailed(false);
                    void detail.refetch();
                  }}
                  type="button"
                >
                  {localizeTerms(sharedCopy.retry)}
                </Button>
              ) : null}
            </DialogFooter>
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function EditForm({
  transaction,
  onClose,
  onUnavailable,
  active,
  busy,
  runReplacement,
}: {
  transaction: Adjustment;
  onClose: () => void;
  onUnavailable: () => void;
  active: boolean;
  busy: boolean;
  runReplacement: (operation: ReplacementOperation) => Promise<void>;
}) {
  const queryClient = useQueryClient();
  const ledgerId = transaction.ledgerId;
  const transactionId = transaction.id;
  const pending = useBalanceAdjustmentReplacementPending(
    ledgerId,
    transactionId,
  );
  const key = balanceAdjustmentReplacementKey(ledgerId, transactionId);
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
  const mutation = useReplaceBalanceAdjustment();
  const mounted = useRef(true);
  const unavailableReported = useRef(false);
  const [accountId, setAccountId] = useState(transaction.account.id);
  const [selectedAccountIdentity, setSelectedAccountIdentity] =
    useState<AccountReference | null>(() => ({
      currency: transaction.correctionDelta.currency,
      id: transaction.account.id,
      name: transaction.account.name,
      status: transaction.account.status,
    }));
  const [transactionDate, setTransactionDate] = useState(
    transaction.transactionDate,
  );
  const [targetBalance, setTargetBalance] = useState("");
  const [note, setNote] = useState(transaction.note ?? "");
  const [error, setError] = useState<LocalizedMessage | null>(null);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [uncertain, setUncertain] = useState(false);
  const [conflict, setConflict] = useState<{
    code: ConflictCode;
    previous: Context;
    status: "refreshing" | "failed" | "ready";
  } | null>(null);
  const [accountRefreshFailed, setAccountRefreshFailed] = useState(false);
  const [missingAccountId, setMissingAccountId] = useState("");
  const [accountIdRequiringReselection, setAccountIdRequiringReselection] =
    useState("");
  const accountRef = useRef<HTMLSelectElement>(null);
  const dateRef = useRef<HTMLInputElement>(null);
  const targetRef = useRef<HTMLInputElement>(null);
  const noteRef = useRef<HTMLTextAreaElement>(null);
  const retryConflictContextRefreshRef = useRef<HTMLButtonElement>(null);
  const focusRequestRef = useRef<{
    identity: string;
    origin: Element | null;
  } | null>(null);
  const driftKeyRef = useRef("");
  const mismatchKeyRef = useRef("");
  const selectedIdentity = `${accountId}:${transactionDate}`;
  const identityRef = useRef(selectedIdentity);
  identityRef.current = selectedIdentity;
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const markUnavailable = useCallback(async () => {
    await reconcileMissingAdjustmentTransaction(
      queryClient,
      ledgerId,
      transactionId,
    );
    onUnavailable();
  }, [ledgerId, transactionId, queryClient, onUnavailable]);
  const accounts = accountsQuery.data ?? [];
  const selected = accounts.find((item) => item.id === accountId);
  const original = transaction.account;
  const originalCurrency = transaction.correctionDelta.currency;
  const originalAccount = accounts.find((item) => item.id === original.id);
  const accountsSettled =
    accountsQuery.isSuccess &&
    !accountsQuery.isRefetchError &&
    !accountsQuery.isFetching &&
    !accountsQuery.isPlaceholderData &&
    accountsQuery.data !== undefined;
  const originalReference: AccountReference = originalAccount
    ? {
        currency: originalAccount.currency,
        id: originalAccount.id,
        name: originalAccount.name,
        status: originalAccount.status,
      }
    : {
        currency: originalCurrency,
        id: original.id,
        name: original.name,
        status: original.status,
      };
  const selectedReference: AccountReference | null = selected
    ? {
        currency: selected.currency,
        id: selected.id,
        name: selected.name,
        status: selected.status,
      }
    : selectedAccountIdentity?.id === accountId
      ? selectedAccountIdentity
      : accountId
        ? {
            currency: originalCurrency,
            id: accountId,
            name: localizeTermsText(editCopy.selectedAccount),
            status: "active",
          }
        : null;
  const accountReferences: AccountReference[] = [...accounts];
  for (const reference of [originalReference, selectedReference]) {
    if (
      reference &&
      !accountReferences.some((item) => item.id === reference.id)
    )
      accountReferences.push(reference);
  }
  const accountLabels = buildWorkflowReferenceLabels(
    accountReferences,
    "Account",
  );
  const originalArchivedAvailable =
    originalAccount?.status === "archived" && missingAccountId !== original.id;
  const originalUnavailable =
    accountId === original.id &&
    (missingAccountId === original.id || (accountsSettled && !originalAccount));
  const originalLoading =
    accountId === original.id && !originalAccount && !accountsSettled;
  const selectable = accounts.filter(
    (item) => item.status === "active" && item.id !== missingAccountId,
  );
  const legalAccountRole = (id: string, account: AccountResponse | undefined) =>
    Boolean(account) &&
    (account!.status === "active" ||
      (id === original.id &&
        original.status === "archived" &&
        account!.status === "archived"));
  const contextEnabled =
    validDate(transactionDate, selected) &&
    Boolean(accountId) &&
    accountId !== missingAccountId &&
    accountId !== accountIdRequiringReselection &&
    (accountId === original.id
      ? (Boolean(originalAccount) &&
          legalAccountRole(accountId, originalAccount)) ||
        (!accountsSettled &&
          missingAccountId !== original.id &&
          accountIdRequiringReselection !== original.id)
      : selected?.status === "active");
  const contextQuery = useGetBalanceAdjustmentContext(
    ledgerId,
    accountId,
    { transactionDate, replacingTransactionId: transactionId },
    {
      query: {
        enabled: contextEnabled,
        retry: false,
        refetchOnMount: "always",
        select: (response) => {
          const parsed = BalanceAdjustmentContextResponse.parse(response.data);
          if (
            parsed.account.id !== accountId ||
            parsed.transactionDate !== transactionDate ||
            (accountId !== original.id && parsed.account.status !== "active")
          ) {
            throw new Error(
              "Adjustment context did not match the selected Account and date.",
            );
          }
          return parsed;
        },
      },
    },
  );
  useEffect(() => {
    if (
      !unavailableReported.current &&
      contextQuery.isFetchedAfterMount &&
      contextQuery.isError &&
      problemCode(contextQuery.error) === "finance_transaction_not_found"
    ) {
      if (observeBalanceAdjustmentTransactionMissing(key) || busy) return;
      unavailableReported.current = true;
      void markUnavailable();
    }
  }, [
    pending,
    busy,
    contextQuery.isFetchedAfterMount,
    contextQuery.isError,
    contextQuery.error,
    key,
    markUnavailable,
  ]);
  useEffect(() => {
    if (
      contextQuery.isFetchedAfterMount &&
      contextQuery.isError &&
      problemCode(contextQuery.error) === "finance_account_not_found" &&
      missingAccountId !== accountId
    ) {
      setMissingAccountId(accountId);
      setConflict(null);
      setErrors((current) => ({
        ...current,
        accountId: problemsCopy.accountMissing,
      }));
      void accountsQuery.refetch();
    }
  }, [
    contextQuery.isFetchedAfterMount,
    contextQuery.isError,
    contextQuery.error,
    missingAccountId,
    accountId,
    accountsQuery,
  ]);
  useEffect(() => {
    const data = accountsQuery.data;
    if (
      !accountsQuery.isSuccess ||
      accountsQuery.isRefetchError ||
      accountsQuery.isFetching ||
      accountsQuery.isPlaceholderData ||
      data === undefined ||
      !accountId
    )
      return;
    const account = data.find((item) => item.id === accountId);
    if (
      account &&
      (account.status === "active" ||
        (accountId === original.id &&
          original.status === "archived" &&
          account.status === "archived"))
    )
      return;
    setAccountIdRequiringReselection(accountId);
    setConflict(null);
    const labels = buildWorkflowReferenceLabels(data, "Account");
    setErrors((current) => ({
      ...current,
      accountId: !account
        ? problemsCopy.accountMissing
        : validationCopy.accountArchived(
            labels.text({ ...account, status: "active" }),
          ),
    }));
  }, [
    accountsQuery.data,
    accountsQuery.isFetching,
    accountsQuery.isPlaceholderData,
    accountsQuery.isRefetchError,
    accountsQuery.isSuccess,
    accountId,
    original.id,
    original.status,
  ]);
  const freshQuery =
    contextQuery.isFetchedAfterMount &&
    contextQuery.isSuccess &&
    !contextQuery.isError &&
    !contextQuery.isFetching &&
    !contextQuery.isRefetchError;
  const selectedAccountLabel = selectedReference
    ? accountLabels.text(selectedReference)
    : undefined;
  const currencyDrift =
    accountsSettled &&
    selected &&
    selectedAccountIdentity?.id === accountId &&
    selected.currency !== selectedAccountIdentity.currency
      ? {
          accountId,
          currency: selected.currency,
          previousCurrency: selectedAccountIdentity.currency,
        }
      : null;
  const driftKey = currencyDrift
    ? `${currencyDrift.accountId}:${currencyDrift.previousCurrency}:${currencyDrift.currency}`
    : "";
  useEffect(() => {
    if (!driftKey) {
      driftKeyRef.current = "";
      return;
    }
    if (driftKeyRef.current === driftKey) return;
    driftKeyRef.current = driftKey;
    setTargetBalance("");
    setErrors((current) => {
      if (!current.targetBalance) return current;
      const next = { ...current };
      delete next.targetBalance;
      return next;
    });
  }, [driftKey]);
  const expectedAccountCurrency =
    selectedReference?.currency ??
    (accountId === original.id ? originalCurrency : undefined);
  const conflictPending =
    conflict?.status === "refreshing" || conflict?.status === "failed";
  const contextData =
    !conflictPending && freshQuery ? contextQuery.data : undefined;
  const contextCurrencyMismatch = Boolean(
    contextData &&
    expectedAccountCurrency &&
    contextData.derivedComparisonBalance.currency !== expectedAccountCurrency,
  );
  const mismatchKey =
    contextCurrencyMismatch && contextData && expectedAccountCurrency
      ? `${contextData.derivedComparisonBalance.currency}:${expectedAccountCurrency}`
      : "";
  useEffect(() => {
    if (!mismatchKey) {
      mismatchKeyRef.current = "";
      return;
    }
    if (mismatchKeyRef.current === mismatchKey) return;
    mismatchKeyRef.current = mismatchKey;
    setTargetBalance("");
    setErrors((current) => {
      if (!current.targetBalance) return current;
      const next = { ...current };
      delete next.targetBalance;
      return next;
    });
  }, [mismatchKey]);
  const context =
    contextData && !contextCurrencyMismatch ? contextData : undefined;
  const authoritativeContext =
    accountId === missingAccountId ||
    accountId === accountIdRequiringReselection ||
    currencyDrift
      ? undefined
      : context;
  const currency = currenciesQuery.data?.find(
    (item) =>
      item.code === authoritativeContext?.derivedComparisonBalance.currency,
  );
  const validTarget =
    decimal.test(targetBalance) &&
    normalizedIntegerDigitCount(targetBalance) <= durableIntegerDigitsMax &&
    Boolean(currency) &&
    (targetBalance.split(".")[1]?.length ?? 0) <= (currency?.minorUnit ?? -1);
  const preview =
    authoritativeContext && validTarget
      ? subtractExactDecimals(
          targetBalance,
          authoritativeContext.derivedComparisonBalance.amount,
        )
      : null;
  const dataReady =
    accountsQuery.isFetchedAfterMount &&
    !accountsQuery.isFetching &&
    accountsQuery.isSuccess &&
    !accountsQuery.isRefetchError &&
    currenciesQuery.isFetchedAfterMount &&
    !currenciesQuery.isFetching &&
    currenciesQuery.isSuccess &&
    !currenciesQuery.isRefetchError;
  const dateError: LocalizedMessage | undefined = !FinanceRequestDate.safeParse(
    transactionDate,
  ).success
    ? validationCopy.validDate
    : selected && transactionDate < selected.trackingStartDate
      ? validationCopy.trackingDate
      : errors.transactionDate;

  function changeIdentity(nextAccount: string, nextDate: string) {
    identityRef.current = `${nextAccount}:${nextDate}`;
    focusRequestRef.current = null;
    const nextAccountRecord = accounts.find((item) => item.id === nextAccount);
    const nextIdentity = nextAccountRecord
      ? {
          currency: nextAccountRecord.currency,
          id: nextAccountRecord.id,
          name: nextAccountRecord.name,
          status: nextAccountRecord.status,
        }
      : null;
    const previousCurrency = selectedReference?.currency;
    const nextCurrency =
      nextIdentity?.currency ??
      (nextAccount === original.id ? originalCurrency : undefined);
    if (
      nextAccount !== accountId &&
      previousCurrency !== undefined &&
      nextCurrency !== undefined &&
      previousCurrency !== nextCurrency
    ) {
      setTargetBalance("");
    }
    setAccountId(nextAccount);
    setSelectedAccountIdentity(nextIdentity);
    setTransactionDate(nextDate);
    setConflict(null);
    setError(null);
    setErrors({});
    setAccountRefreshFailed(false);
    setAccountIdRequiringReselection("");
  }

  const confirmCurrencyDrift = () => {
    if (!currencyDrift || !selected) return;
    setSelectedAccountIdentity({
      currency: selected.currency,
      id: selected.id,
      name: selected.name,
      status: selected.status,
    });
    driftKeyRef.current = "";
    setTargetBalance("");
    setErrors((current) => {
      if (!current.targetBalance) return current;
      const next = { ...current };
      delete next.targetBalance;
      return next;
    });
    setConflict(null);
    setError(null);
    const roleAvailable =
      missingAccountId !== accountId &&
      accountIdRequiringReselection !== accountId &&
      legalAccountRole(accountId, selected);
    if (roleAvailable) void contextQuery.refetch({ cancelRefetch: true });
  };

  function clearError(field: AdjustmentField) {
    setErrors((current) => {
      if (!(field in current)) return current;
      const next = { ...current };
      delete next[field];
      return next;
    });
  }

  async function refreshConflict(code: ConflictCode, previous: Context) {
    const identity = identityRef.current;
    if (mounted.current) {
      focusRequestRef.current = {
        identity,
        origin: document.activeElement,
      };
      setConflict({ code, previous, status: "refreshing" });
    }
    const refreshed = await contextQuery.refetch({ cancelRefetch: true });
    if (!mounted.current || identityRef.current !== identity) return;
    if (
      refreshed.isSuccess &&
      !refreshed.isRefetchError &&
      !refreshed.isFetching &&
      refreshed.data?.account.id === accountId &&
      refreshed.data.transactionDate === transactionDate
    ) {
      setConflict({ code, previous, status: "ready" });
    } else {
      setConflict({ code, previous, status: "failed" });
    }
  }

  useEffect(() => {
    if (!active) {
      focusRequestRef.current = null;
      return;
    }
    const request = focusRequestRef.current;
    if (!request || focusMovedSince(request)) {
      if (request) focusRequestRef.current = null;
      return;
    }
    if (request.identity !== selectedIdentity || busy) return;
    if (conflict?.status === "refreshing") return;
    const target = targetRef.current;
    if (
      !authoritativeContext ||
      !target ||
      target.disabled ||
      !target.isConnected
    )
      return;
    focusRequestRef.current = null;
    target.focus();
  }, [active, authoritativeContext, busy, conflict?.status, selectedIdentity]);

  useEffect(() => {
    if (!active) return;
    const request = focusRequestRef.current;
    if (!request || focusMovedSince(request)) {
      if (request) focusRequestRef.current = null;
      return;
    }
    if (
      request.identity !== selectedIdentity ||
      busy ||
      conflict?.status !== "failed"
    )
      return;
    const button = retryConflictContextRefreshRef.current;
    if (!button || button.disabled || !button.isConnected) return;
    focusRequestRef.current = null;
    button.focus();
  }, [active, busy, conflict?.status, selectedIdentity]);

  async function reconcile(
    result: ReturnType<typeof ReplaceBalanceAdjustmentResultResponse.parse>,
    response: replaceBalanceAdjustmentResponseSuccess,
  ) {
    const historyKey = getListFinanceTransactionsQueryKey(ledgerId);
    const detailKey = getGetFinanceTransactionQueryKey(ledgerId, transactionId);
    if (
      result.outcome === "updated" &&
      (result.transaction.id !== transactionId ||
        result.transaction.ledgerId !== ledgerId)
    )
      throw new Error("Replacement response identity mismatch");
    void queryClient.invalidateQueries({
      queryKey: getGetFinanceOverviewQueryKey(ledgerId),
      refetchType: "none",
    });
    const historySnapshot = captureBalanceAdjustmentHistoryMembership(
      queryClient,
      ledgerId,
      transactionId,
    );
    function applyOutcome() {
      if (result.outcome === "updated") {
        queryClient.setQueryData(detailKey, {
          ...response,
          data: result.transaction,
        });
      } else {
        queryClient.removeQueries({ queryKey: detailKey, exact: true });
      }
      reconcileBalanceAdjustmentReplacementHistories(historySnapshot, result);
    }
    await Promise.all([
      queryClient.cancelQueries({ queryKey: historyKey }),
      queryClient.cancelQueries({ queryKey: detailKey }),
    ]);
    applyOutcome();
    await Promise.allSettled([
      queryClient.invalidateQueries({ queryKey: historyKey }),
      queryClient.invalidateQueries({
        queryKey: getListFinanceAccountsQueryKey(ledgerId),
      }),
      queryClient.invalidateQueries({
        queryKey: getGetFinanceOverviewQueryKey(ledgerId),
      }),
      ...[...new Set([original.id, accountId])].map((id) =>
        queryClient.resetQueries({
          predicate: (query) =>
            String(query.queryKey[0]).includes(
              `/finance/ledgers/${ledgerId}/accounts/${id}/balance-adjustment-context`,
            ),
        }),
      ),
    ]);
    await Promise.all([
      queryClient.cancelQueries({ queryKey: historyKey }),
      queryClient.cancelQueries({ queryKey: detailKey }),
    ]);
    applyOutcome();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!active || busy || pending || uncertain) return;
    const trimmedNote = note.trim();
    const nextErrors: FieldErrors = {};
    if (
      currencyDrift ||
      accountId === accountIdRequiringReselection ||
      missingAccountId === accountId ||
      !accountId ||
      (accountId === original.id
        ? !(
            Boolean(originalAccount) &&
            legalAccountRole(accountId, originalAccount)
          )
        : selected?.status !== "active")
    ) {
      nextErrors.accountId = currencyDrift
        ? validationCopy.accountCurrencyChanged(selectedAccountLabel)
        : validationCopy.activeAccount;
    }
    if (!FinanceRequestDate.safeParse(transactionDate).success) {
      nextErrors.transactionDate = validationCopy.validDate;
    } else if (selected && transactionDate < selected.trackingStartDate) {
      nextErrors.transactionDate = validationCopy.trackingDate;
    }
    if (!decimal.test(targetBalance)) {
      nextErrors.targetBalance = validationCopy.targetFormat;
    } else if (
      normalizedIntegerDigitCount(targetBalance) > durableIntegerDigitsMax
    ) {
      nextErrors.targetBalance = validationCopy.targetIntegerDigits;
    } else if (!authoritativeContext) {
      nextErrors.targetBalance = validationCopy.freshContextRequired;
    } else if (!currency) {
      nextErrors.targetBalance = validationCopy.targetCurrencyUnavailable;
    } else if (
      (targetBalance.split(".")[1]?.length ?? 0) > currency.minorUnit
    ) {
      nextErrors.targetBalance = validationCopy.targetFractionDigits(
        currency.code,
        currency.minorUnit,
      );
    }
    if ([...trimmedNote].length > 500) {
      nextErrors.note = validationCopy.noteLength;
    }
    setErrors(nextErrors);
    const firstInvalid = (
      ["accountId", "transactionDate", "targetBalance", "note"] as const
    ).find((field) => nextErrors[field]);
    if (firstInvalid) {
      const target =
        firstInvalid === "accountId"
          ? accountRef.current
          : firstInvalid === "transactionDate"
            ? dateRef.current
            : firstInvalid === "targetBalance"
              ? targetRef.current
              : noteRef.current;
      target?.focus();
      return;
    }
    if (!authoritativeContext || !dataReady || !contextEnabled || !validTarget)
      return;
    setError(null);
    setErrors({});
    await runReplacement(async (session) => {
      let responseReceived = false;
      const transactionMissing = () =>
        session.transactionMissingObserved ||
        isMissingAdjustmentTransaction(
          queryClient.getQueryState(
            getGetFinanceTransactionQueryKey(ledgerId, transactionId),
          )?.error,
        ) ||
        isMissingAdjustmentTransaction(
          queryClient.getQueryState(
            getGetBalanceAdjustmentContextQueryKey(ledgerId, accountId, {
              transactionDate,
              replacingTransactionId: transactionId,
            }),
          )?.error,
        );
      try {
        const data = ReplaceBalanceAdjustmentRequest.parse({
          accountId,
          expectedAccountNature: authoritativeContext.accountNature,
          expectedDerivedBalance: authoritativeContext.derivedComparisonBalance,
          note: trimmedNote || null,
          targetBalance: {
            amount: targetBalance,
            currency: authoritativeContext.derivedComparisonBalance.currency,
          },
          transactionDate,
        });
        const response = await mutation.mutateAsync({
          data,
          ledgerId,
          transactionId,
        });
        responseReceived = true;
        const result = ReplaceBalanceAdjustmentResultResponse.parse(
          response.data,
        );
        await reconcile(result, response);
        return result.outcome;
      } catch (failure) {
        if (responseReceived) {
          if (mounted.current) {
            setUncertain(true);
            setError(problemsCopy.uncertain);
          }
        } else if (
          isMissingAdjustmentTransaction(failure) ||
          transactionMissing()
        ) {
          await reconcileMissingAdjustmentTransaction(
            queryClient,
            ledgerId,
            transactionId,
          );
          return "unavailable";
        } else {
          const code = problemCode(failure);
          if (
            code === "account_balance_changed" ||
            code === "finance_account_semantics_changed"
          ) {
            await refreshConflict(code, authoritativeContext);
          } else if (
            code === "finance_account_archived" ||
            code === "finance_account_not_found"
          ) {
            if (code === "finance_account_not_found") {
              setMissingAccountId(accountId);
              setConflict(null);
              const contextKey = getGetBalanceAdjustmentContextQueryKey(
                ledgerId,
                accountId,
                { transactionDate, replacingTransactionId: transactionId },
              );
              await queryClient.cancelQueries({
                queryKey: contextKey,
                exact: true,
              });
              queryClient.removeQueries({ queryKey: contextKey, exact: true });
            }
            const refreshed = await accountsQuery.refetch();
            const refreshedAccount =
              refreshed.isSuccess && !refreshed.isRefetchError
                ? refreshed.data?.find((item) => item.id === accountId)
                : undefined;
            const archivedRoleLegal =
              code === "finance_account_archived" &&
              accountId === original.id &&
              original.status === "archived" &&
              refreshedAccount?.status === "archived";
            if (mounted.current) {
              setAccountRefreshFailed(
                !refreshed.isSuccess || refreshed.isRefetchError,
              );
              if (!archivedRoleLegal)
                setAccountIdRequiringReselection(accountId);
              setErrors((current) => ({
                ...current,
                accountId:
                  code === "finance_account_archived"
                    ? problemsCopy.accountArchived
                    : problemsCopy.accountMissing,
              }));
              accountRef.current?.focus();
            }
          } else if (mounted.current) {
            setError(
              code === "validation_error"
                ? problemsCopy.validation
                : problemsCopy.replaceFailed,
            );
          }
        }
      }
      // A missing read can arrive while conflict/reference recovery is awaited.
      // Finish its reconciliation before the host releases session authority.
      if (!responseReceived && transactionMissing()) {
        await reconcileMissingAdjustmentTransaction(
          queryClient,
          ledgerId,
          transactionId,
        );
        return "unavailable";
      }
      return undefined;
    });
  }

  return (
    <>
      <form
        aria-label={localizeTermsText(editCopy.title)}
        className="flex flex-col gap-4"
        noValidate
        onSubmit={(event) => void submit(event)}
      >
        <TransactionDependencyStatus
          label={glossary.account}
          query={accountsQuery}
        />
        <TransactionDependencyStatus
          label={messages.finance.transactionDependencies.currency}
          query={currenciesQuery}
        />
        <FieldGroup>
          <Field data-disabled={busy} data-invalid={Boolean(errors.accountId)}>
            <FieldLabel htmlFor="edit-adjustment-account">
              {localizeTerms("{account}")}
            </FieldLabel>
            <NativeSelect
              aria-describedby="edit-adjustment-account-description"
              aria-errormessage={
                errors.accountId ? "edit-adjustment-account-error" : undefined
              }
              aria-invalid={Boolean(errors.accountId)}
              disabled={busy || !accountsQuery.isSuccess}
              id="edit-adjustment-account"
              ref={accountRef}
              value={accountId}
              onChange={(event) =>
                changeIdentity(event.target.value, transactionDate)
              }
            >
              {originalArchivedAvailable && originalAccount ? (
                <NativeSelectOption value={original.id}>
                  {accountLabels.text(originalAccount)} ·{" "}
                  {originalAccount.currency}
                </NativeSelectOption>
              ) : null}
              {originalUnavailable ? (
                <NativeSelectOption disabled value={original.id}>
                  {accountLabels.unavailableText(originalReference)}
                </NativeSelectOption>
              ) : null}
              {originalLoading ? (
                <NativeSelectOption value={original.id}>
                  {accountLabels.text(originalReference)} ·{" "}
                  {originalReference.currency}
                </NativeSelectOption>
              ) : null}
              {accountId !== original.id &&
              !selectable.some((item) => item.id === accountId) ? (
                <NativeSelectOption disabled value={accountId}>
                  {accountLabels.unavailableText(
                    selectedReference ?? {
                      id: accountId,
                      name: localizeTermsText(editCopy.selectedAccount),
                      status: "active",
                    },
                  )}
                </NativeSelectOption>
              ) : null}
              {selectable.map((item) => (
                <NativeSelectOption key={item.id} value={item.id}>
                  {accountLabels.text(item)} · {item.currency}
                </NativeSelectOption>
              ))}
            </NativeSelect>
            <FieldDescription id="edit-adjustment-account-description">
              {localizeTerms(
                editCopy.accountDescription(
                  selectedReference?.status === "archived",
                ),
              )}
            </FieldDescription>
            <FieldError id="edit-adjustment-account-error">
              {errors.accountId ? localizeTerms(errors.accountId) : null}
            </FieldError>
          </Field>
          <Field data-disabled={busy} data-invalid={Boolean(dateError)}>
            <FieldLabel htmlFor="edit-adjustment-date">
              {localizeTerms(editCopy.date)}
            </FieldLabel>
            <Input
              aria-describedby="edit-adjustment-date-description"
              aria-errormessage={
                dateError ? "edit-adjustment-date-error" : undefined
              }
              aria-invalid={Boolean(dateError)}
              disabled={busy}
              id="edit-adjustment-date"
              ref={dateRef}
              type="date"
              value={transactionDate}
              onChange={(event) => {
                changeIdentity(accountId, event.target.value);
              }}
            />
            <FieldDescription id="edit-adjustment-date-description">
              {localizeTerms(editCopy.dateDescription)}
            </FieldDescription>
            <FieldError id="edit-adjustment-date-error">
              {dateError ? localizeTerms(dateError) : null}
            </FieldError>
          </Field>
          {contextQuery.isPending && contextEnabled ? (
            <div
              aria-label={localizeTermsText(editCopy.loadingContextLabel)}
              role="status"
            >
              <Skeleton className="h-5 w-full" />
            </div>
          ) : null}
          {contextQuery.isFetching &&
          !contextQuery.isPending &&
          contextEnabled &&
          conflict?.status !== "refreshing" &&
          !contextQuery.isError &&
          !contextQuery.isRefetchError ? (
            <p role="status">{localizeTerms(editCopy.refreshingContext)}</p>
          ) : null}
          {((contextQuery.isError || contextQuery.isRefetchError) &&
            conflict?.status !== "refreshing" &&
            conflict?.status !== "failed") ||
          (accountRefreshFailed && !accountsQuery.isSuccess) ? (
            <Alert variant="destructive">
              <AlertTitle>
                {localizeTerms(editCopy.contextLoadFailedTitle)}
              </AlertTitle>
              <AlertDescription>
                {problemCode(contextQuery.error) ===
                  "finance_account_not_found" ||
                problemCode(contextQuery.error) ===
                  "finance_account_archived" ? (
                  <p>
                    {localizeTerms(
                      editCopy.unavailableAccountDescription(
                        (originalAccount?.status ?? original.status) ===
                          "archived",
                      ),
                    )}
                  </p>
                ) : null}
                <p>{localizeTerms(editCopy.contextLoadFailedDescription)}</p>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={contextQuery.isFetching || accountsQuery.isFetching}
                  focusableWhenDisabled
                  onClick={() => {
                    if (
                      (contextQuery.isError || contextQuery.isRefetchError) &&
                      contextEnabled
                    )
                      void contextQuery.refetch({ cancelRefetch: false });
                    if (accountsQuery.isError && accountRefreshFailed)
                      void accountsQuery.refetch({ cancelRefetch: false });
                    setAccountRefreshFailed(false);
                  }}
                >
                  {localizeTerms(
                    contextQuery.isFetching
                      ? editCopy.retryingContext
                      : editCopy.retryContext,
                  )}
                </Button>
              </AlertDescription>
            </Alert>
          ) : null}
          {conflict?.status === "refreshing" ? (
            <p role="status">{localizeTerms(editCopy.refreshingContext)}</p>
          ) : null}
          {conflict?.status === "failed" ? (
            <Alert variant="destructive">
              <AlertTitle>
                {localizeTerms(editCopy.contextRefreshFailedTitle)}
              </AlertTitle>
              <AlertDescription>
                <p>{localizeTerms(editCopy.contextRefreshFailedDescription)}</p>
                <Button
                  ref={retryConflictContextRefreshRef}
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() =>
                    void refreshConflict(conflict.code, conflict.previous)
                  }
                >
                  {localizeTerms(editCopy.retryContextRefresh)}
                </Button>
              </AlertDescription>
            </Alert>
          ) : null}
          {currencyDrift ? (
            <Alert>
              <AlertTitle>
                {localizeTerms(sharedCopy.accountCurrencyDriftTitle)}
              </AlertTitle>
              <AlertDescription>
                <p>
                  {localizeTerms(
                    sharedCopy.accountCurrencyDriftDescription(
                      currencyDrift.previousCurrency,
                      currencyDrift.currency,
                    ),
                  )}
                </p>
                <Button
                  className="mt-2"
                  disabled={busy}
                  onClick={confirmCurrencyDrift}
                  size="sm"
                  type="button"
                  variant="outline"
                >
                  {localizeTerms(sharedCopy.confirmAccountCurrency)}
                </Button>
              </AlertDescription>
            </Alert>
          ) : null}
          {!currencyDrift &&
          accountId !== missingAccountId &&
          accountId !== accountIdRequiringReselection &&
          contextCurrencyMismatch ? (
            <Alert variant="destructive">
              <AlertTitle>
                {localizeTerms(sharedCopy.contextCurrencyMismatchTitle)}
              </AlertTitle>
              <AlertDescription>
                <p>
                  {localizeTerms(sharedCopy.contextCurrencyMismatchDescription)}
                </p>
                <Button
                  className="mt-2"
                  disabled={contextQuery.isFetching || !contextEnabled}
                  focusableWhenDisabled
                  onClick={() =>
                    void contextQuery.refetch({ cancelRefetch: true })
                  }
                  size="sm"
                  type="button"
                  variant="outline"
                >
                  {localizeTerms(
                    contextQuery.isFetching
                      ? editCopy.retryingContext
                      : editCopy.retryContext,
                  )}
                </Button>
              </AlertDescription>
            </Alert>
          ) : null}
          {authoritativeContext ? (
            <div className="grid gap-2 rounded-lg border border-border bg-muted/30 p-3 text-sm">
              <div className="flex justify-between gap-2">
                <span>{localizeTerms(editCopy.derivedBalanceExcluding)}</span>
                <strong>
                  {formatFinanceMoney(
                    authoritativeContext.derivedComparisonBalance,
                  )}
                </strong>
              </div>
              <div className="flex justify-between gap-2">
                <span>{localizeTerms(sharedCopy.accountNature)}</span>
                <strong>
                  {localizeTerms(
                    natureText(authoritativeContext.accountNature),
                  )}
                </strong>
              </div>
            </div>
          ) : null}
          {conflict?.status === "ready" && authoritativeContext ? (
            <Alert>
              <AlertTitle>
                {localizeTerms(
                  conflict.code === "account_balance_changed"
                    ? conflictCopy.balanceTitle
                    : conflictCopy.natureTitle,
                )}
              </AlertTitle>
              <AlertDescription>
                {conflict.previous.derivedComparisonBalance.amount !==
                  authoritativeContext.derivedComparisonBalance.amount ||
                conflict.previous.derivedComparisonBalance.currency !==
                  authoritativeContext.derivedComparisonBalance.currency ? (
                  <p>
                    {localizeTerms(
                      conflictCopy.derivedBalanceChanged(
                        formatFinanceMoney(
                          conflict.previous.derivedComparisonBalance,
                        ),
                        formatFinanceMoney(
                          authoritativeContext.derivedComparisonBalance,
                        ),
                      ),
                    )}
                  </p>
                ) : null}
                {conflict.previous.accountNature !==
                authoritativeContext.accountNature ? (
                  <p>
                    {localizeTerms(
                      conflictCopy.natureChanged(
                        natureText(conflict.previous.accountNature),
                        natureText(authoritativeContext.accountNature),
                      ),
                    )}
                  </p>
                ) : null}
                <p>{localizeTerms(conflictCopy.reviewGuidance)}</p>
              </AlertDescription>
            </Alert>
          ) : null}
          <Field
            data-disabled={busy || !authoritativeContext}
            data-invalid={Boolean(errors.targetBalance)}
          >
            <FieldLabel htmlFor="edit-adjustment-target">
              {localizeTerms(editCopy.target)}
            </FieldLabel>
            <Input
              id="edit-adjustment-target"
              ref={targetRef}
              inputMode="decimal"
              disabled={busy || !authoritativeContext}
              value={targetBalance}
              onChange={(event) => {
                setTargetBalance(event.target.value);
                clearError("targetBalance");
                setError(null);
              }}
              aria-invalid={Boolean(errors.targetBalance)}
              aria-describedby="edit-adjustment-target-description"
              aria-errormessage={
                errors.targetBalance
                  ? "edit-adjustment-target-error"
                  : undefined
              }
            />
            <FieldDescription id="edit-adjustment-target-description">
              {localizeTerms(editCopy.targetDescription(currency?.code))}
            </FieldDescription>
            <FieldError id="edit-adjustment-target-error">
              {errors.targetBalance
                ? localizeTerms(errors.targetBalance)
                : null}
            </FieldError>
          </Field>
          {preview !== null && authoritativeContext ? (
            <p className="flex justify-between gap-2 text-sm">
              <span>{localizeTerms(editCopy.correctionDeltaPreview)}</span>
              <strong>
                {preview.startsWith("-") || /^0(?:\.0+)?$/.test(preview)
                  ? ""
                  : "+"}
                {formatFinanceMoney({
                  amount: preview,
                  currency:
                    authoritativeContext.derivedComparisonBalance.currency,
                })}
              </strong>
            </p>
          ) : null}
          <Field data-disabled={busy} data-invalid={Boolean(errors.note)}>
            <FieldLabel htmlFor="edit-adjustment-note">
              {localizeTerms(sharedCopy.note)}
            </FieldLabel>
            <Textarea
              id="edit-adjustment-note"
              rows={3}
              disabled={busy}
              value={note}
              onChange={(event) => {
                setNote(event.target.value);
                clearError("note");
                setError(null);
              }}
              aria-invalid={Boolean(errors.note)}
              aria-describedby="edit-adjustment-note-description"
              aria-errormessage={
                errors.note ? "edit-adjustment-note-error" : undefined
              }
              ref={noteRef}
            />
            <FieldDescription id="edit-adjustment-note-description">
              {localizeTerms(sharedCopy.noteDescription)}
            </FieldDescription>
            <FieldError id="edit-adjustment-note-error">
              {errors.note ? localizeTerms(errors.note) : null}
            </FieldError>
          </Field>
        </FieldGroup>
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {localizeTerms(error)}
          </p>
        ) : null}
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={onClose}
          >
            {localizeTerms(sharedCopy.cancel)}
          </Button>
          <Button
            type="submit"
            disabled={
              busy ||
              uncertain ||
              !authoritativeContext ||
              !dataReady ||
              !contextEnabled ||
              !validTarget
            }
          >
            {localizeTerms(busy ? editCopy.saving : editCopy.save)}
          </Button>
        </DialogFooter>
      </form>
    </>
  );
}
