import {
  type FormEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";

import {
  CreateBalanceAdjustmentBody,
  type AccountResponse,
  type BalanceAdjustmentContextResponseOutput,
  type CurrencyResponse,
} from "@/api/generated/schemas";
import {
  type AdjustmentField,
  type AdjustmentFieldErrors,
  balanceAdjustmentDateError,
  balanceAdjustmentNatureText,
  balanceAdjustmentNoteError,
  balanceAdjustmentRequestValues,
  balanceAdjustmentTargetBalanceError,
  focusMovedSince,
  isValidBalanceAdjustmentDate,
  isValidBalanceAdjustmentTarget,
  useBalanceAdjustmentContextQuery,
  withoutAdjustmentTargetError,
  type BalanceAdjustmentConflictCode,
} from "@/components/finance/balance-adjustment-dialog-shared";
import {
  BalanceAdjustmentAccountField,
  BalanceAdjustmentConflictAlert,
  BalanceAdjustmentContextMismatchAlert,
  BalanceAdjustmentCurrencyDriftAlert,
  BalanceAdjustmentDateField,
  BalanceAdjustmentDialogFooter,
  BalanceAdjustmentNoteField,
  BalanceAdjustmentTargetField,
} from "@/components/finance/balance-adjustment-dialog-parts";
import { subtractExactDecimals } from "@/components/finance/finance-decimal";
import {
  formatFinanceMoney,
  formatSignedFinanceMoney,
} from "@/components/finance/finance-money";
import { localFinanceDate } from "@/components/finance/overview-date";
import { buildWorkflowReferenceLabels } from "@/components/finance/transaction-form-identity";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { FieldGroup } from "@/components/ui/field";
import { NativeSelectOption } from "@/components/ui/native-select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  locale,
  localizeTerms,
  localizeTermsText,
  messages,
  type LocalizedMessage,
} from "@/lib/i18n";
import { problemCode } from "@/lib/problem-details";
import { useFinanceCreate } from "./use-finance-create";

type SelectedAccountIdentity = {
  currency: AccountResponse["currency"];
  id: string;
  name: string;
  status: AccountResponse["status"];
};
type ConflictReview = {
  code: BalanceAdjustmentConflictCode;
  current: BalanceAdjustmentContextResponseOutput;
  previous: BalanceAdjustmentContextResponseOutput;
};
type ConflictReviewState = Omit<ConflictReview, "current">;
type ContextRecovery = {
  code: BalanceAdjustmentConflictCode;
  previous: BalanceAdjustmentContextResponseOutput;
  status: "failed" | "refreshing";
};
type AccountRecovery = {
  code: "finance_account_archived" | "finance_account_not_found";
  status: "failed" | "refreshing";
};
type AccountRefreshResult =
  { accounts: AccountResponse[]; status: "success" } | { status: "error" };

type BalanceAdjustmentFormDialogProps = {
  dependencyRecovery?: ReactNode;
  accounts: AccountResponse[];
  currencies: CurrencyResponse[];
  initialDate?: string;
  ledgerId: string;
  onAdjusted: (outcome: "created" | "noChange") => Promise<void>;
  onOpenChange: (open: boolean) => void;
  open: boolean;
  refreshAccounts: () => Promise<AccountRefreshResult>;
  submitBlocked?: boolean;
};

const copy = messages.finance.transactions.balanceAdjustment;
const createCopy = copy.create;
const sharedCopy = copy.shared;
const validationCopy = copy.validation;
const problemsCopy = copy.problems;

function problemMessage(error: unknown): LocalizedMessage {
  const code = problemCode(error);
  if (code === "database_unavailable" || code === "database_not_configured")
    return problemsCopy.unavailable;
  if (code === "validation_error") return problemsCopy.validation;
  return problemsCopy.createFailed;
}

function conflictCode(error: unknown): BalanceAdjustmentConflictCode | null {
  const code = problemCode(error);
  return code === "account_balance_changed" ||
    code === "finance_account_semantics_changed"
    ? code
    : null;
}

function staleAccountCode(error: unknown): AccountRecovery["code"] | null {
  const code = problemCode(error);
  return code === "finance_account_archived" ||
    code === "finance_account_not_found"
    ? code
    : null;
}

function ContextReview({
  context,
}: {
  context: BalanceAdjustmentContextResponseOutput;
}) {
  return (
    <div className="grid gap-2 rounded-lg border border-border bg-muted/30 p-3 text-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="text-muted-foreground">
          {localizeTerms(createCopy.derivedBalance)}
        </span>
        <span className="font-medium">
          {formatFinanceMoney(context.derivedComparisonBalance)}
        </span>
      </div>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="text-muted-foreground">
          {localizeTerms(sharedCopy.accountNature)}
        </span>
        <span className="font-medium">
          {localizeTerms(balanceAdjustmentNatureText(context.accountNature))}
        </span>
      </div>
    </div>
  );
}

export function BalanceAdjustmentFormDialog({
  dependencyRecovery,
  accounts,
  currencies,
  initialDate,
  ledgerId,
  onAdjusted,
  onOpenChange,
  open,
  refreshAccounts,
  submitBlocked = false,
}: BalanceAdjustmentFormDialogProps) {
  const selectableAccounts = accounts.filter(
    (account) =>
      account.status === "active" &&
      currencies.some((currency) => currency.code === account.currency),
  );
  const initialAccount = selectableAccounts[0];
  const [accountId, setAccountId] = useState(initialAccount?.id ?? "");
  const [selectedAccountIdentity, setSelectedAccountIdentity] =
    useState<SelectedAccountIdentity | null>(() =>
      initialAccount
        ? {
            currency: initialAccount.currency,
            id: initialAccount.id,
            name: initialAccount.name,
            status: initialAccount.status,
          }
        : null,
    );
  const [transactionDate, setTransactionDate] = useState(
    initialDate ?? localFinanceDate,
  );
  const [targetBalance, setTargetBalance] = useState("");
  const [note, setNote] = useState("");
  const [errors, setErrors] = useState<AdjustmentFieldErrors>({});
  const [conflictReview, setConflictReview] =
    useState<ConflictReviewState | null>(null);
  const [contextRecovery, setContextRecovery] =
    useState<ContextRecovery | null>(null);
  const [conflictRequirement, setConflictRequirement] = useState<
    Pick<ContextRecovery, "code" | "previous"> | undefined
  >();
  const [accountRecovery, setAccountRecovery] =
    useState<AccountRecovery | null>(null);
  const [accountIdRequiringReselection, setAccountIdRequiringReselection] =
    useState("");
  const [focusAccount, setFocusAccount] = useState(false);
  const accountRef = useRef<HTMLSelectElement>(null);
  const transactionDateRef = useRef<HTMLInputElement>(null);
  const targetBalanceRef = useRef<HTMLInputElement>(null);
  const noteRef = useRef<HTMLTextAreaElement>(null);
  const retryContextRefreshRef = useRef<HTMLButtonElement>(null);
  const focusRequestRef = useRef<{
    key: string;
    origin: Element | null;
  } | null>(null);
  const driftKeyRef = useRef("");
  const mismatchKeyRef = useRef("");
  const inactiveKeyRef = useRef("");
  const submittingRef = useRef(false);
  const finishRecoveryRef = useRef<(() => void) | null>(null);
  const selectedContextRef = useRef({ accountId, transactionDate });
  selectedContextRef.current = { accountId, transactionDate };
  const submittedContextRef =
    useRef<BalanceAdjustmentContextResponseOutput | null>(null);
  const selectedAccount = accounts.find((account) => account.id === accountId);
  const selectedAccountReference =
    selectedAccount ??
    (selectedAccountIdentity?.id === accountId
      ? selectedAccountIdentity
      : undefined);
  const accountReferences: Array<{
    currency?: string;
    id: string;
    name: string;
    status: AccountResponse["status"];
  }> = [...accounts];
  if (
    selectedAccountReference &&
    !accountReferences.some(
      (account) => account.id === selectedAccountReference.id,
    )
  )
    accountReferences.push(selectedAccountReference);
  const accountLabels = buildWorkflowReferenceLabels(
    accountReferences,
    "Account",
  );
  const selectedAccountLabel = selectedAccountReference
    ? accountLabels.text(selectedAccountReference)
    : undefined;
  const unavailableAccountLabel = selectedAccount
    ? accountLabels.text({ ...selectedAccount, status: "active" })
    : selectedAccountLabel;
  const currencyDrift =
    open &&
    selectedAccount &&
    selectedAccountIdentity?.id === accountId &&
    selectedAccount.currency !== selectedAccountIdentity.currency
      ? {
          accountId,
          currency: selectedAccount.currency,
          previousCurrency: selectedAccountIdentity.currency,
        }
      : null;
  const driftKey = currencyDrift
    ? `${currencyDrift.accountId}:${currencyDrift.previousCurrency}:${currencyDrift.currency}`
    : "";
  const selectedAccountInactive =
    open &&
    Boolean(accountId) &&
    (selectedAccount
      ? selectedAccount.status !== "active"
      : selectedAccountIdentity?.id === accountId);
  const inactiveKey = selectedAccountInactive
    ? `${accountId}:${selectedAccount?.status ?? "missing"}`
    : "";
  const contextEnabled = Boolean(
    open &&
    selectedAccount?.status === "active" &&
    isValidBalanceAdjustmentDate(transactionDate, selectedAccount),
  );
  const contextQuery = useBalanceAdjustmentContextQuery({
    accountId,
    enabled: contextEnabled,
    ledgerId,
    matches: (parsed) =>
      parsed.account.id === accountId &&
      parsed.account.status === "active" &&
      parsed.transactionDate === transactionDate,
    mismatchMessage:
      "Balance Adjustment context did not match the selected Account and date.",
    transactionDate,
  });
  const refetchContext = contextQuery.refetch;
  const contextFresh =
    contextEnabled &&
    contextQuery.isFetchedAfterMount &&
    contextQuery.isSuccess &&
    !contextQuery.isError &&
    !contextQuery.isFetching &&
    !contextQuery.isRefetchError;
  const contextData =
    !contextRecovery && !currencyDrift && contextFresh
      ? contextQuery.data
      : undefined;
  const contextCurrencyMismatch = Boolean(
    contextData &&
    selectedAccount &&
    contextData.derivedComparisonBalance.currency !== selectedAccount.currency,
  );
  const mismatchKey =
    contextCurrencyMismatch && contextData && selectedAccount
      ? `${contextData.derivedComparisonBalance.currency}:${selectedAccount.currency}`
      : "";
  const context =
    contextData && !contextCurrencyMismatch ? contextData : undefined;
  const currency = context
    ? currencies.find(
        (item) => item.code === context.derivedComparisonBalance.currency,
      )
    : undefined;
  const targetIsValid = isValidBalanceAdjustmentTarget(targetBalance, currency);
  const previewAmount =
    context && !contextQuery.isRefetchError && targetIsValid
      ? subtractExactDecimals(
          targetBalance,
          context.derivedComparisonBalance.amount,
        )
      : null;
  useEffect(() => {
    if (!driftKey) {
      driftKeyRef.current = "";
      return;
    }
    if (driftKeyRef.current === driftKey) return;
    driftKeyRef.current = driftKey;
    setTargetBalance("");
    setErrors(withoutAdjustmentTargetError);
    setConflictReview(null);
    setConflictRequirement(undefined);
  }, [driftKey]);
  useEffect(() => {
    if (!mismatchKey) {
      mismatchKeyRef.current = "";
      return;
    }
    if (mismatchKeyRef.current === mismatchKey) return;
    mismatchKeyRef.current = mismatchKey;
    setTargetBalance("");
    setErrors(withoutAdjustmentTargetError);
    setConflictReview(null);
    setConflictRequirement(undefined);
  }, [mismatchKey]);
  useEffect(() => {
    if (!inactiveKey) {
      inactiveKeyRef.current = "";
      return;
    }
    if (inactiveKeyRef.current === inactiveKey) return;
    inactiveKeyRef.current = inactiveKey;
    setAccountIdRequiringReselection(accountId);
    setErrors((current) => ({
      ...current,
      accountId:
        selectedAccount?.status === "archived"
          ? validationCopy.accountArchived(unavailableAccountLabel)
          : validationCopy.accountMissing(unavailableAccountLabel),
    }));
  }, [
    accountId,
    inactiveKey,
    selectedAccount?.status,
    unavailableAccountLabel,
  ]);
  const confirmCurrencyDrift = () => {
    if (!currencyDrift || !selectedAccount) return;
    setSelectedAccountIdentity({
      currency: selectedAccount.currency,
      id: selectedAccount.id,
      name: selectedAccount.name,
      status: selectedAccount.status,
    });
    driftKeyRef.current = "";
    setTargetBalance("");
    setErrors(withoutAdjustmentTargetError);
    setConflictReview(null);
    setConflictRequirement(undefined);
    setContextRecovery(null);
    if (selectedAccount.status === "active")
      void contextQuery.refetch({ cancelRefetch: true });
  };
  const refreshConflictContext = ({
    code,
    previous,
  }: Pick<ContextRecovery, "code" | "previous">) => {
    focusRequestRef.current = {
      key: `${accountId}:${transactionDate}`,
      origin: document.activeElement,
    };
    setConflictRequirement({ code, previous });
    setConflictReview(null);
    setContextRecovery({ code, previous, status: "refreshing" });
    return new Promise<void>((resolve) => {
      finishRecoveryRef.current = resolve;
    });
  };
  const finishRecovery = () => {
    finishRecoveryRef.current?.();
    finishRecoveryRef.current = null;
  };
  useEffect(
    () => () => {
      finishRecoveryRef.current?.();
      finishRecoveryRef.current = null;
    },
    [],
  );
  useEffect(() => {
    if (contextRecovery?.status !== "refreshing") return;
    if (!contextEnabled) {
      setContextRecovery({ ...contextRecovery, status: "failed" });
      submittingRef.current = false;
      finishRecovery();
      return;
    }

    let current = true;
    const { code, previous } = contextRecovery;
    void refetchContext({ cancelRefetch: true }).then((refreshed) => {
      if (
        !current ||
        selectedContextRef.current.accountId !== accountId ||
        selectedContextRef.current.transactionDate !== transactionDate
      ) {
        return;
      }
      if (
        refreshed.isSuccess &&
        !refreshed.isRefetchError &&
        refreshed.data?.account.id === accountId &&
        refreshed.data.transactionDate === transactionDate
      ) {
        setConflictReview(
          previous.account.id === accountId &&
            previous.transactionDate === transactionDate
            ? { code, previous }
            : null,
        );
        setContextRecovery(null);
      } else {
        setContextRecovery({ code, previous, status: "failed" });
      }
      submittingRef.current = false;
      finishRecovery();
    });
    return () => {
      current = false;
    };
  }, [
    accountId,
    contextEnabled,
    contextRecovery,
    refetchContext,
    transactionDate,
  ]);
  const recoverAccountReference = async (
    code: AccountRecovery["code"],
    isCurrent = () => true,
  ) => {
    setAccountRecovery({ code, status: "refreshing" });
    let result: AccountRefreshResult;
    try {
      result = await refreshAccounts();
    } catch {
      result = { status: "error" };
    }
    if (!isCurrent()) return;
    if (result.status === "error") {
      setAccountRecovery({ code, status: "failed" });
      submittingRef.current = false;
      return;
    }

    const refreshedAccount = result.accounts.find(
      (account) => account.id === accountId,
    );
    if (refreshedAccount?.status !== "active") {
      setAccountIdRequiringReselection(accountId);
      setErrors((current) => ({
        ...current,
        accountId:
          code === "finance_account_archived"
            ? validationCopy.accountArchived(selectedAccountLabel)
            : validationCopy.accountMissing(selectedAccountLabel),
      }));
      setFocusAccount(true);
    }
    setAccountRecovery(null);
    submittingRef.current = false;
  };
  const create = useFinanceCreate(
    async (result) => {
      if (
        result.record.state !== "resolved" ||
        result.record.resolution.kind !== "receipt"
      )
        return;
      const outcome = result.record.resolution.receipt.outcome.kind;
      if (outcome !== "created" && outcome !== "noChange") return;
      void onAdjusted(outcome);
      onOpenChange(false);
    },
    ledgerId,
    open,
    {
      operation: "createBalanceAdjustment",
      onRejected: async (problem, isCurrent) => {
        const error = { info: problem };
        const code = conflictCode(error);
        const previous = submittedContextRef.current;
        if (code && previous) {
          await refreshConflictContext({ code, previous });
          return;
        }
        const accountCode = staleAccountCode(error);
        if (accountCode) {
          await recoverAccountReference(accountCode, isCurrent);
          return;
        }
        submittingRef.current = false;
        setErrors((current) => ({
          ...current,
          targetBalance: problemMessage(error),
        }));
      },
    },
  );
  const workflowPending =
    create.pending ||
    contextRecovery?.status === "refreshing" ||
    accountRecovery?.status === "refreshing";
  const formId = "record-balance-adjustment";

  useEffect(() => {
    if (!focusAccount || workflowPending) return;
    accountRef.current?.focus();
    setFocusAccount(false);
  }, [accounts, focusAccount, workflowPending]);

  useEffect(() => {
    if (!open) focusRequestRef.current = null;
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const request = focusRequestRef.current;
    if (!request || focusMovedSince(request)) {
      if (request) focusRequestRef.current = null;
      return;
    }
    if (
      request.key !== `${accountId}:${transactionDate}` ||
      workflowPending ||
      !context
    )
      return;
    const target = targetBalanceRef.current;
    if (!target || target.disabled || !target.isConnected) return;
    focusRequestRef.current = null;
    target.focus();
  }, [accountId, context, open, transactionDate, workflowPending]);

  useEffect(() => {
    if (!open) return;
    const request = focusRequestRef.current;
    if (!request || focusMovedSince(request)) {
      if (request) focusRequestRef.current = null;
      return;
    }
    if (
      request.key !== `${accountId}:${transactionDate}` ||
      workflowPending ||
      contextRecovery?.status !== "failed"
    )
      return;
    const button = retryContextRefreshRef.current;
    if (!button || button.disabled || !button.isConnected) return;
    focusRequestRef.current = null;
    button.focus();
  }, [
    accountId,
    contextRecovery?.status,
    open,
    transactionDate,
    workflowPending,
  ]);

  const retryConflictRefresh = () => {
    if (contextRecovery?.status !== "failed") return;
    void refreshConflictContext(contextRecovery);
  };

  const contextAccountCode =
    contextEnabled && (contextQuery.isError || contextQuery.isRefetchError)
      ? staleAccountCode(contextQuery.error)
      : null;
  useEffect(() => {
    if (
      !open ||
      !contextAccountCode ||
      accountIdRequiringReselection === accountId
    )
      return;
    setAccountIdRequiringReselection(accountId);
    setErrors((current) => ({
      ...current,
      accountId:
        contextAccountCode === "finance_account_archived"
          ? validationCopy.accountArchived(selectedAccountLabel)
          : validationCopy.accountMissing(selectedAccountLabel),
    }));
    void refreshAccounts();
  }, [
    accountId,
    accountIdRequiringReselection,
    contextAccountCode,
    open,
    refreshAccounts,
    selectedAccountLabel,
  ]);

  const clearError = (field: AdjustmentField) => {
    create.edited();
    setErrors((current) => {
      const next = { ...current };
      delete next[field];
      return next;
    });
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (
      submittingRef.current ||
      workflowPending ||
      submitBlocked ||
      create.unresolved ||
      !create.ready
    )
      return;

    const nextErrors: AdjustmentFieldErrors = {};
    const trimmedNote = note.trim();
    if (accountIdRequiringReselection === accountId) {
      nextErrors.accountId = validationCopy.anotherActiveAccount;
    } else if (!selectedAccount || selectedAccount.status !== "active") {
      nextErrors.accountId = validationCopy.activeAccount;
    }
    const dateError = balanceAdjustmentDateError(
      transactionDate,
      selectedAccount,
    );
    if (dateError) nextErrors.transactionDate = dateError;
    const targetError = balanceAdjustmentTargetBalanceError(
      targetBalance,
      context,
      currency,
    );
    if (targetError) nextErrors.targetBalance = targetError;
    const noteError = balanceAdjustmentNoteError(trimmedNote);
    if (noteError) nextErrors.note = noteError;

    setErrors(nextErrors);
    const firstInvalid = (
      ["accountId", "transactionDate", "targetBalance", "note"] as const
    ).find((field) => nextErrors[field]);
    if (firstInvalid) {
      const target =
        firstInvalid === "accountId"
          ? accountRef.current
          : firstInvalid === "transactionDate"
            ? transactionDateRef.current
            : firstInvalid === "targetBalance"
              ? targetBalanceRef.current
              : noteRef.current;
      target?.focus();
      return;
    }
    if (!selectedAccount || !context) return;

    const data = CreateBalanceAdjustmentBody.parse(
      balanceAdjustmentRequestValues({
        accountId: selectedAccount.id,
        context,
        note: trimmedNote,
        targetBalance,
        transactionDate,
      }),
    );
    setConflictReview(null);
    submittedContextRef.current = context;
    submittingRef.current = true;
    void create
      .submit({
        operation: "createBalanceAdjustment",
        targetLedgerId: ledgerId,
        body: data,
        workflow: "balanceAdjustment",
      })
      .finally(() => {
        submittingRef.current = false;
      });
  };

  return (
    <Dialog
      onOpenChange={(nextOpen) => {
        if (!nextOpen && (submittingRef.current || workflowPending)) return;
        onOpenChange(nextOpen);
      }}
      open={open}
    >
      <DialogContent
        aria-busy={workflowPending}
        className="max-h-[calc(100svh-2rem)] overflow-y-auto sm:max-w-md"
        closeLabel={localizeTermsText(sharedCopy.close)}
        finalFocus={false}
        lang={locale}
        showCloseButton={!workflowPending}
      >
        <DialogHeader>
          <DialogTitle>{localizeTerms(createCopy.title)}</DialogTitle>
          <DialogDescription>
            {localizeTerms(createCopy.description)}
          </DialogDescription>
        </DialogHeader>
        {dependencyRecovery}
        <form
          aria-label={localizeTermsText(createCopy.title)}
          className="flex flex-col gap-4"
          noValidate
          onSubmit={handleSubmit}
        >
          <FieldGroup>
            {create.error && !create.rejected ? (
              <Alert variant="destructive">
                <AlertTitle>
                  {localizeTerms(
                    create.unresolved && !create.succeeded
                      ? createCopy.outcomeUnknownTitle
                      : createCopy.submissionTitle,
                  )}
                </AlertTitle>
                <AlertDescription>
                  {localizeTerms(create.error)}
                </AlertDescription>
              </Alert>
            ) : null}
            {create.unresolved ? (
              <Alert>
                <AlertTitle>
                  {localizeTerms(createCopy.retainedTitle)}
                </AlertTitle>
                <AlertDescription>
                  {localizeTerms(
                    create.succeeded
                      ? createCopy.outcomeConfirmed
                      : createCopy.outcomePending,
                  )}
                  <Button
                    disabled={workflowPending || create.integrityBlocked}
                    onClick={() => create.startAnother()}
                    size="sm"
                    type="button"
                    variant="outline"
                  >
                    {localizeTerms(createCopy.startAnother)}
                  </Button>
                </AlertDescription>
              </Alert>
            ) : null}
            <BalanceAdjustmentAccountField
              autoFocus
              description={createCopy.accountDescription}
              error={errors.accountId}
              fieldDisabled={workflowPending}
              id={`${formId}-account`}
              label={createCopy.account}
              onChange={(nextId) => {
                focusRequestRef.current = null;
                selectedContextRef.current = {
                  accountId: nextId,
                  transactionDate,
                };
                const nextAccount = selectableAccounts.find(
                  (account) => account.id === nextId,
                );
                setAccountId(nextId);
                setSelectedAccountIdentity(
                  nextAccount
                    ? {
                        currency: nextAccount.currency,
                        id: nextAccount.id,
                        name: nextAccount.name,
                        status: nextAccount.status,
                      }
                    : null,
                );
                setConflictReview(null);
                setContextRecovery(
                  conflictRequirement
                    ? { ...conflictRequirement, status: "refreshing" }
                    : null,
                );
                setAccountRecovery(null);
                setAccountIdRequiringReselection("");
                setTargetBalance("");
                inactiveKeyRef.current = "";
                driftKeyRef.current = "";
                mismatchKeyRef.current = "";
                clearError("accountId");
                clearError("targetBalance");
                clearError("transactionDate");
                const nextDateError = balanceAdjustmentDateError(
                  transactionDate,
                  nextAccount,
                );
                if (nextDateError) {
                  setErrors((current) => ({
                    ...current,
                    transactionDate: nextDateError,
                  }));
                }
              }}
              selectDisabled={workflowPending}
              selectRef={accountRef}
              value={accountId}
            >
              <NativeSelectOption value="">
                {localizeTermsText(createCopy.selectAccount)}
              </NativeSelectOption>
              {accountId &&
              !selectableAccounts.some(
                (account) => account.id === accountId,
              ) ? (
                <NativeSelectOption disabled value={accountId}>
                  {accountLabels.unavailableText(
                    selectedAccountReference ?? {
                      id: accountId,
                      name: localizeTermsText(createCopy.selectedAccount),
                      status: "active",
                    },
                  )}
                </NativeSelectOption>
              ) : null}
              {selectableAccounts.map((account) => (
                <NativeSelectOption key={account.id} value={account.id}>
                  {accountLabels.text(account)} · {account.currency}
                </NativeSelectOption>
              ))}
            </BalanceAdjustmentAccountField>
            <BalanceAdjustmentDateField
              description={createCopy.dateDescription}
              disabled={workflowPending}
              error={errors.transactionDate}
              id={`${formId}-date`}
              inputRef={transactionDateRef}
              label={createCopy.date}
              onChange={(nextDate) => {
                focusRequestRef.current = null;
                selectedContextRef.current = {
                  accountId,
                  transactionDate: nextDate,
                };
                setTransactionDate(nextDate);
                setConflictReview(null);
                setContextRecovery(
                  conflictRequirement
                    ? { ...conflictRequirement, status: "refreshing" }
                    : null,
                );
                clearError("transactionDate");
                clearError("targetBalance");
                const nextDateError = balanceAdjustmentDateError(
                  nextDate,
                  selectedAccount,
                );
                if (nextDateError) {
                  setErrors((current) => ({
                    ...current,
                    transactionDate: nextDateError,
                  }));
                }
              }}
              value={transactionDate}
            />
            {contextRecovery?.status === "refreshing" ? (
              <div
                aria-label={localizeTermsText(createCopy.refreshingLabel)}
                className="flex flex-col gap-2"
                role="status"
              >
                <p className="text-sm text-muted-foreground">
                  {localizeTerms(createCopy.refreshing)}
                </p>
                <Skeleton className="h-5 w-full" />
                <Skeleton className="h-5 w-full" />
              </div>
            ) : contextRecovery?.status === "failed" ? (
              <Alert variant="destructive">
                <AlertTitle>
                  {localizeTerms(createCopy.contextRefreshFailedTitle)}
                </AlertTitle>
                <AlertDescription>
                  <p>
                    {localizeTerms(createCopy.contextRefreshFailedDescription)}
                  </p>
                  <Button
                    className="mt-2"
                    onClick={retryConflictRefresh}
                    ref={retryContextRefreshRef}
                    size="sm"
                    type="button"
                    variant="outline"
                  >
                    {localizeTerms(createCopy.retryContextRefresh)}
                  </Button>
                </AlertDescription>
              </Alert>
            ) : contextQuery.isError || contextQuery.isRefetchError ? (
              <Alert variant="destructive">
                <AlertTitle>
                  {localizeTerms(createCopy.contextLoadFailedTitle)}
                </AlertTitle>
                <AlertDescription>
                  <p>
                    {localizeTerms(createCopy.contextLoadFailedDescription)}
                  </p>
                  <Button
                    className="mt-2"
                    disabled={contextQuery.isFetching}
                    focusableWhenDisabled
                    onClick={() =>
                      void contextQuery.refetch({ cancelRefetch: false })
                    }
                    size="sm"
                    type="button"
                    variant="outline"
                  >
                    {localizeTerms(
                      contextQuery.isFetching
                        ? createCopy.retryingContext
                        : createCopy.retryContext,
                    )}
                  </Button>
                </AlertDescription>
              </Alert>
            ) : contextEnabled &&
              (contextQuery.isPending || contextQuery.isFetching) ? (
              <div
                aria-label={localizeTermsText(createCopy.loadingLabel)}
                className="flex flex-col gap-2"
                role="status"
              >
                <Skeleton className="h-5 w-full" />
                <Skeleton className="h-5 w-full" />
              </div>
            ) : context ? (
              <ContextReview context={context} />
            ) : null}
            {conflictReview && context ? (
              <BalanceAdjustmentConflictAlert
                descriptionClassName="flex flex-col gap-1"
                review={{ ...conflictReview, current: context }}
              />
            ) : null}
            {accountRecovery?.status === "refreshing" ? (
              <p role="status">
                {localizeTerms(createCopy.retryAccountRefreshText)}
              </p>
            ) : accountRecovery?.status === "failed" ? (
              <Alert variant="destructive">
                <AlertTitle>
                  {localizeTerms(createCopy.accountRefreshFailedTitle)}
                </AlertTitle>
                <AlertDescription>
                  <p>
                    {localizeTerms(createCopy.accountRefreshFailedDescription)}
                  </p>
                  <Button
                    className="mt-2"
                    onClick={() =>
                      void recoverAccountReference(accountRecovery.code)
                    }
                    size="sm"
                    type="button"
                    variant="outline"
                  >
                    {localizeTerms(createCopy.retryAccountRefresh)}
                  </Button>
                </AlertDescription>
              </Alert>
            ) : null}
            {currencyDrift ? (
              <BalanceAdjustmentCurrencyDriftAlert
                currencyDrift={currencyDrift}
                disabled={workflowPending}
                onConfirm={confirmCurrencyDrift}
              />
            ) : null}
            {!currencyDrift &&
            !selectedAccountInactive &&
            contextCurrencyMismatch ? (
              <BalanceAdjustmentContextMismatchAlert
                disabled={contextQuery.isFetching || !contextEnabled}
                onRetry={() =>
                  void contextQuery.refetch({ cancelRefetch: true })
                }
                retrying={contextQuery.isFetching}
                retryLabel={createCopy.retryContext}
                retryingLabel={createCopy.retryingContext}
              />
            ) : null}
            <BalanceAdjustmentTargetField
              description={createCopy.targetDescription(currency?.code)}
              disabled={!context || workflowPending}
              error={errors.targetBalance}
              id={`${formId}-target`}
              inputRef={targetBalanceRef}
              label={createCopy.target}
              onChange={(value) => {
                setTargetBalance(value);
                clearError("targetBalance");
              }}
              value={targetBalance}
            />
            {context && previewAmount !== null ? (
              <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
                <span className="text-muted-foreground">
                  {localizeTerms(createCopy.correctionDelta)}
                </span>
                <span className="font-medium">
                  {formatSignedFinanceMoney(
                    {
                      amount: previewAmount,
                      currency: context.derivedComparisonBalance.currency,
                    },
                    { signZero: false },
                  )}
                </span>
              </div>
            ) : null}
            <BalanceAdjustmentNoteField
              description={sharedCopy.noteDescription}
              disabled={workflowPending}
              error={errors.note}
              id={`${formId}-note`}
              label={sharedCopy.note}
              onChange={(value) => {
                setNote(value);
                clearError("note");
              }}
              textareaRef={noteRef}
              value={note}
            />
          </FieldGroup>
          <BalanceAdjustmentDialogFooter
            cancelDisabled={workflowPending}
            cancelLabel={sharedCopy.cancel}
            onCancel={() => onOpenChange(false)}
            submitDisabled={
              !context ||
              !create.ready ||
              create.unresolved ||
              workflowPending ||
              submitBlocked ||
              selectedAccount?.status !== "active" ||
              contextQuery.isRefetchError ||
              contextRecovery?.status === "failed" ||
              accountRecovery?.status === "failed" ||
              accountIdRequiringReselection === accountId
            }
            submitLabel={
              create.pending ? createCopy.recording : createCopy.record
            }
          />
        </form>
      </DialogContent>
    </Dialog>
  );
}
