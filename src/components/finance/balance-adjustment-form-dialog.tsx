import {
  type FormEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";

import { useGetBalanceAdjustmentContext } from "@/api/generated/core-console";
import {
  BalanceAdjustmentContextResponse,
  CreateBalanceAdjustmentBody,
  FinanceRequestDate,
  ProblemDetails,
  type AccountResponse,
  type BalanceAdjustmentContextResponseOutput,
  type CurrencyResponse,
} from "@/api/generated/schemas";
import { subtractExactDecimals } from "@/components/finance/finance-decimal";
import { formatFinanceMoney } from "@/components/finance/finance-money";
import { buildWorkflowReferenceLabels } from "@/components/finance/transaction-form-identity";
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
  locale,
  localizeTerms,
  localizeTermsText,
  messages,
  type LocalizedMessage,
} from "@/lib/i18n";
import { useFinanceCreate } from "./use-finance-create";

type AdjustmentField =
  "accountId" | "note" | "targetBalance" | "transactionDate";
type FormErrors = Partial<Record<AdjustmentField, LocalizedMessage>>;
type SelectedAccountIdentity = {
  currency: AccountResponse["currency"];
  id: string;
  name: string;
  status: AccountResponse["status"];
};
type ConflictCode =
  "account_balance_changed" | "finance_account_semantics_changed";
type ConflictReview = {
  code: ConflictCode;
  current: BalanceAdjustmentContextResponseOutput;
  previous: BalanceAdjustmentContextResponseOutput;
};
type ConflictReviewState = Omit<ConflictReview, "current">;
type ContextRecovery = {
  code: ConflictCode;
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
const conflictCopy = copy.conflicts;
const problemsCopy = copy.problems;

const signedPlainDecimalPattern = /^-?\d+(?:\.\d+)?$/;
const durableIntegerDigitsMax = 131_072;

function localDateValue() {
  const now = new Date();
  return [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, "0"),
    String(now.getDate()).padStart(2, "0"),
  ].join("-");
}

function normalizedIntegerDigitCount(value: string) {
  return value.replace(/^-/, "").split(".", 1)[0]!.replace(/^0+/, "").length;
}

function transactionDateError(
  value: string,
  account: AccountResponse | undefined,
): LocalizedMessage | undefined {
  if (!FinanceRequestDate.safeParse(value).success)
    return validationCopy.validDate;
  if (account && value < account.trackingStartDate)
    return validationCopy.trackingDate;
  return undefined;
}

function parseProblem(error: unknown) {
  return ProblemDetails.safeParse(
    typeof error === "object" && error !== null && "info" in error
      ? error.info
      : undefined,
  );
}

function problemMessage(error: unknown): LocalizedMessage {
  const problem = parseProblem(error);
  if (!problem.success) return problemsCopy.createFailed;
  if (
    problem.data.code === "database_unavailable" ||
    problem.data.code === "database_not_configured"
  )
    return problemsCopy.unavailable;
  if (problem.data.code === "validation_error") return problemsCopy.validation;
  return problemsCopy.createFailed;
}

function conflictCode(error: unknown): ConflictCode | null {
  const problem = parseProblem(error);
  if (!problem.success) return null;
  return problem.data.code === "account_balance_changed" ||
    problem.data.code === "finance_account_semantics_changed"
    ? problem.data.code
    : null;
}

function staleAccountCode(error: unknown): AccountRecovery["code"] | null {
  const problem = parseProblem(error);
  if (!problem.success) return null;
  return problem.data.code === "finance_account_archived" ||
    problem.data.code === "finance_account_not_found"
    ? problem.data.code
    : null;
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
          {localizeTerms(natureText(context.accountNature))}
        </span>
      </div>
    </div>
  );
}

function ConflictReviewAlert({ review }: { review: ConflictReview }) {
  const balanceChanged =
    review.previous.derivedComparisonBalance.amount !==
      review.current.derivedComparisonBalance.amount ||
    review.previous.derivedComparisonBalance.currency !==
      review.current.derivedComparisonBalance.currency;
  const natureChanged =
    review.previous.accountNature !== review.current.accountNature;

  return (
    <Alert>
      <AlertTitle>
        {localizeTerms(
          review.code === "account_balance_changed"
            ? conflictCopy.balanceTitle
            : conflictCopy.natureTitle,
        )}
      </AlertTitle>
      <AlertDescription className="flex flex-col gap-1">
        {balanceChanged ? (
          <p>
            {localizeTerms(
              conflictCopy.derivedBalanceChanged(
                formatFinanceMoney(review.previous.derivedComparisonBalance),
                formatFinanceMoney(review.current.derivedComparisonBalance),
              ),
            )}
          </p>
        ) : null}
        {natureChanged ? (
          <p>
            {localizeTerms(
              conflictCopy.natureChanged(
                natureText(review.previous.accountNature),
                natureText(review.current.accountNature),
              ),
            )}
          </p>
        ) : null}
        <p>{localizeTerms(conflictCopy.reviewGuidance)}</p>
      </AlertDescription>
    </Alert>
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
    initialDate ?? localDateValue,
  );
  const [targetBalance, setTargetBalance] = useState("");
  const [note, setNote] = useState("");
  const [errors, setErrors] = useState<FormErrors>({});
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
    FinanceRequestDate.safeParse(transactionDate).success &&
    transactionDate >= selectedAccount.trackingStartDate,
  );
  const contextQuery = useGetBalanceAdjustmentContext(
    ledgerId,
    accountId,
    { transactionDate },
    {
      query: {
        enabled: contextEnabled,
        refetchOnMount: "always",
        retry: false,
        select: (response) => {
          const parsed = BalanceAdjustmentContextResponse.parse(response.data);
          if (
            parsed.account.id !== accountId ||
            parsed.account.status !== "active" ||
            parsed.transactionDate !== transactionDate
          ) {
            throw new Error(
              "Balance Adjustment context did not match the selected Account and date.",
            );
          }
          return parsed;
        },
      },
    },
  );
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
  const targetIsValid =
    signedPlainDecimalPattern.test(targetBalance) &&
    normalizedIntegerDigitCount(targetBalance) <= durableIntegerDigitsMax &&
    Boolean(currency) &&
    (targetBalance.split(".")[1]?.length ?? 0) <= (currency?.minorUnit ?? -1);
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
    setErrors((current) => {
      if (!current.targetBalance) return current;
      const next = { ...current };
      delete next.targetBalance;
      return next;
    });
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
    setErrors((current) => {
      if (!current.targetBalance) return current;
      const next = { ...current };
      delete next.targetBalance;
      return next;
    });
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
    setErrors((current) => {
      if (!current.targetBalance) return current;
      const next = { ...current };
      delete next.targetBalance;
      return next;
    });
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

    const nextErrors: FormErrors = {};
    const trimmedNote = note.trim();
    if (accountIdRequiringReselection === accountId) {
      nextErrors.accountId = validationCopy.anotherActiveAccount;
    } else if (!selectedAccount || selectedAccount.status !== "active") {
      nextErrors.accountId = validationCopy.activeAccount;
    }
    const dateError = transactionDateError(transactionDate, selectedAccount);
    if (dateError) nextErrors.transactionDate = dateError;
    if (!signedPlainDecimalPattern.test(targetBalance)) {
      nextErrors.targetBalance = validationCopy.targetFormat;
    } else if (
      normalizedIntegerDigitCount(targetBalance) > durableIntegerDigitsMax
    ) {
      nextErrors.targetBalance = validationCopy.targetIntegerDigits;
    } else if (!context) {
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
            ? transactionDateRef.current
            : firstInvalid === "targetBalance"
              ? targetBalanceRef.current
              : noteRef.current;
      target?.focus();
      return;
    }
    if (!selectedAccount || !context) return;

    const data = CreateBalanceAdjustmentBody.parse({
      accountId: selectedAccount.id,
      expectedAccountNature: context.accountNature,
      expectedDerivedBalance: context.derivedComparisonBalance,
      note: trimmedNote || null,
      targetBalance: {
        amount: targetBalance,
        currency: context.derivedComparisonBalance.currency,
      },
      transactionDate,
    });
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
            <Field
              data-disabled={workflowPending}
              data-invalid={Boolean(errors.accountId)}
            >
              <FieldLabel htmlFor={`${formId}-account`}>
                {localizeTerms(createCopy.account)}
              </FieldLabel>
              <NativeSelect
                aria-describedby={`${formId}-account-description`}
                aria-errormessage={
                  errors.accountId ? `${formId}-account-error` : undefined
                }
                aria-invalid={Boolean(errors.accountId)}
                autoFocus
                disabled={workflowPending}
                id={`${formId}-account`}
                onChange={(event) => {
                  const nextId = event.target.value;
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
                  const nextDateError = transactionDateError(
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
                ref={accountRef}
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
              </NativeSelect>
              <FieldDescription id={`${formId}-account-description`}>
                {localizeTerms(createCopy.accountDescription)}
              </FieldDescription>
              <FieldError id={`${formId}-account-error`}>
                {errors.accountId ? localizeTerms(errors.accountId) : null}
              </FieldError>
            </Field>
            <Field
              data-disabled={workflowPending}
              data-invalid={Boolean(errors.transactionDate)}
            >
              <FieldLabel htmlFor={`${formId}-date`}>
                {localizeTerms(createCopy.date)}
              </FieldLabel>
              <Input
                aria-describedby={`${formId}-date-description`}
                aria-errormessage={
                  errors.transactionDate ? `${formId}-date-error` : undefined
                }
                aria-invalid={Boolean(errors.transactionDate)}
                disabled={workflowPending}
                id={`${formId}-date`}
                onChange={(event) => {
                  const nextDate = event.target.value;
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
                  const nextDateError = transactionDateError(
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
                ref={transactionDateRef}
                type="date"
                value={transactionDate}
              />
              <FieldDescription id={`${formId}-date-description`}>
                {localizeTerms(createCopy.dateDescription)}
              </FieldDescription>
              <FieldError id={`${formId}-date-error`}>
                {errors.transactionDate
                  ? localizeTerms(errors.transactionDate)
                  : null}
              </FieldError>
            </Field>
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
              <ConflictReviewAlert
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
                    disabled={workflowPending}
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
            !selectedAccountInactive &&
            contextCurrencyMismatch ? (
              <Alert variant="destructive">
                <AlertTitle>
                  {localizeTerms(sharedCopy.contextCurrencyMismatchTitle)}
                </AlertTitle>
                <AlertDescription>
                  <p>
                    {localizeTerms(
                      sharedCopy.contextCurrencyMismatchDescription,
                    )}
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
                        ? createCopy.retryingContext
                        : createCopy.retryContext,
                    )}
                  </Button>
                </AlertDescription>
              </Alert>
            ) : null}
            <Field
              data-disabled={!context || workflowPending}
              data-invalid={Boolean(errors.targetBalance)}
            >
              <FieldLabel htmlFor={`${formId}-target`}>
                {localizeTerms(createCopy.target)}
              </FieldLabel>
              <Input
                aria-describedby={`${formId}-target-description`}
                aria-errormessage={
                  errors.targetBalance ? `${formId}-target-error` : undefined
                }
                aria-invalid={Boolean(errors.targetBalance)}
                disabled={!context || workflowPending}
                id={`${formId}-target`}
                inputMode="decimal"
                onChange={(event) => {
                  setTargetBalance(event.target.value);
                  clearError("targetBalance");
                }}
                ref={targetBalanceRef}
                value={targetBalance}
              />
              <FieldDescription id={`${formId}-target-description`}>
                {localizeTerms(createCopy.targetDescription(currency?.code))}
              </FieldDescription>
              <FieldError id={`${formId}-target-error`}>
                {errors.targetBalance
                  ? localizeTerms(errors.targetBalance)
                  : null}
              </FieldError>
            </Field>
            {context && previewAmount !== null ? (
              <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
                <span className="text-muted-foreground">
                  {localizeTerms(createCopy.correctionDelta)}
                </span>
                <span className="font-medium">
                  {previewAmount.startsWith("-") ||
                  /^0(?:\.0+)?$/.test(previewAmount)
                    ? ""
                    : "+"}
                  {formatFinanceMoney({
                    amount: previewAmount,
                    currency: context.derivedComparisonBalance.currency,
                  })}
                </span>
              </div>
            ) : null}
            <Field
              data-disabled={workflowPending}
              data-invalid={Boolean(errors.note)}
            >
              <FieldLabel htmlFor={`${formId}-note`}>
                {localizeTerms(sharedCopy.note)}
              </FieldLabel>
              <Textarea
                aria-describedby={`${formId}-note-description`}
                aria-errormessage={
                  errors.note ? `${formId}-note-error` : undefined
                }
                aria-invalid={Boolean(errors.note)}
                disabled={workflowPending}
                id={`${formId}-note`}
                onChange={(event) => {
                  setNote(event.target.value);
                  clearError("note");
                }}
                ref={noteRef}
                rows={3}
                value={note}
              />
              <FieldDescription id={`${formId}-note-description`}>
                {localizeTerms(sharedCopy.noteDescription)}
              </FieldDescription>
              <FieldError id={`${formId}-note-error`}>
                {errors.note ? localizeTerms(errors.note) : null}
              </FieldError>
            </Field>
          </FieldGroup>
          <DialogFooter>
            <Button
              disabled={workflowPending}
              onClick={() => onOpenChange(false)}
              type="button"
              variant="outline"
            >
              {localizeTerms(sharedCopy.cancel)}
            </Button>
            <Button
              disabled={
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
              type="submit"
            >
              {localizeTerms(
                create.pending ? createCopy.recording : createCopy.record,
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
