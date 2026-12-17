import {
  type FormEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { Link } from "react-router";

import { useFinanceCreate } from "./use-finance-create";
import {
  CreateFinanceTransactionBody,
  FinanceRequestDate,
  ProblemDetails,
  type AccountResponse,
  type CurrencyResponse,
  type FinanceTransactionResponseOutput,
} from "@/api/generated/schemas";
import { buildFinanceSearch } from "@/components/finance/finance-route-state";
import {
  TransactionDependencyStatus,
  type TransactionDependencyQuery,
} from "@/components/finance/transaction-dependency-status";
import { buildWorkflowReferenceLabels } from "@/components/finance/transaction-form-identity";
import { transferCurrencyMismatchDetail } from "@/components/finance/transaction-problem";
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
import { Textarea } from "@/components/ui/textarea";
import {
  glossary,
  locale,
  localizeTerms,
  localizeTermsText,
  messages,
  type LocalizedMessage,
} from "@/lib/i18n";

type TransferField =
  | "amount"
  | "destinationAccountId"
  | "note"
  | "sourceAccountId"
  | "transactionDate";
type FormErrors = Partial<Record<TransferField, LocalizedMessage>>;
type AccountReference = {
  id: string;
  name: string;
  status: AccountResponse["status"];
};
type SelectedAccountIdentity = AccountReference & {
  currency: AccountResponse["currency"];
};
type AccountRecoveryReason =
  "accountReference" | "currencyMismatch" | "passiveRefresh";
type AccountRecoveryTrigger = "manual" | "submission";
type AccountQueryData = {
  data: AccountResponse[] | undefined;
  dataUpdatedAt: number;
};
type TrustedAccountQueryData = {
  data: AccountResponse[];
  dataUpdatedAt: number;
};
type AccountEvaluation = {
  destinationCurrencyChanged: boolean;
  destinationIncompatible: boolean;
  destinationLabel: string | undefined;
  errors: FormErrors;
  focusField: "sourceAccountId" | "destinationAccountId" | null;
  sourceCurrencyChanged: boolean;
  sourceLabel: string | undefined;
};
type AccountRefreshResult =
  { accounts: AccountResponse[]; status: "success" } | { status: "error" };

type InternalTransferFormDialogProps = {
  accountDependencyQuery?: TransactionDependencyQuery<AccountResponse[]>;
  dependencyRecovery?: ReactNode;
  accounts: AccountResponse[];
  currencies: CurrencyResponse[];
  initialDate?: string;
  ledgerId: string;
  onOpenChange: (open: boolean) => void;
  onRecorded: (transaction: FinanceTransactionResponseOutput) => Promise<void>;
  open: boolean;
  refreshAccounts: () => Promise<AccountRefreshResult>;
  submitBlocked?: boolean;
};

const copy = messages.finance.transactions.internalTransfer;
const errorsCopy = copy.errors;
const validationCopy = messages.finance.transactions.formValidation;
const positivePlainDecimalPattern = /^\d+(?:\.\d+)?$/;
const durableIntegerDigitsMax = 131_072;
const sourceTrackingStartDetail =
  "Transaction Date cannot be before the Source Account Tracking Start Date.";
const destinationTrackingStartDetail =
  "Transaction Date cannot be before the Destination Account Tracking Start Date.";

function localDateValue() {
  const now = new Date();
  return [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, "0"),
    String(now.getDate()).padStart(2, "0"),
  ].join("-");
}

function isStrictlyPositiveDecimal(value: string) {
  return positivePlainDecimalPattern.test(value) && /[1-9]/.test(value);
}

function normalizedIntegerDigitCount(value: string) {
  return value.split(".", 1)[0]!.replace(/^0+/, "").length;
}

function selectedIdentity(account: AccountResponse): SelectedAccountIdentity {
  return {
    currency: account.currency,
    id: account.id,
    name: account.name,
    status: account.status,
  };
}

function transferAccountReferences(
  accounts: readonly AccountResponse[],
  ...snapshots: Array<SelectedAccountIdentity | null>
): AccountReference[] {
  const references: AccountReference[] = [...accounts];
  for (const snapshot of snapshots) {
    if (
      snapshot &&
      !references.some((reference) => reference.id === snapshot.id)
    )
      references.push(snapshot);
  }
  return references;
}

function evaluateTransferAccounts(
  freshAccounts: readonly AccountResponse[],
  {
    destinationAccountId,
    destinationSnapshot,
    sourceAccountId,
    sourceSnapshot,
  }: {
    destinationAccountId: string;
    destinationSnapshot: SelectedAccountIdentity | null;
    sourceAccountId: string;
    sourceSnapshot: SelectedAccountIdentity | null;
  },
): AccountEvaluation {
  const sourceFresh = freshAccounts.find(
    (account) => account.id === sourceAccountId,
  );
  const destinationFresh = freshAccounts.find(
    (account) => account.id === destinationAccountId,
  );
  const labels = buildWorkflowReferenceLabels(
    transferAccountReferences(
      freshAccounts,
      sourceSnapshot,
      destinationSnapshot,
    ),
    "Account",
  );
  const sourceReference = sourceFresh ?? sourceSnapshot;
  const destinationReference = destinationFresh ?? destinationSnapshot;
  const sourceLabel = sourceReference
    ? labels.text(sourceReference)
    : undefined;
  const destinationLabel = destinationReference
    ? labels.text(destinationReference)
    : undefined;
  const sourceAvailable = sourceFresh?.status === "active";
  const destinationAvailable = destinationFresh?.status === "active";
  const sourceCurrencyChanged = Boolean(
    sourceAvailable &&
    sourceFresh &&
    sourceSnapshot &&
    sourceFresh.currency !== sourceSnapshot.currency,
  );
  const destinationCurrencyChanged = Boolean(
    destinationAvailable &&
    destinationFresh &&
    destinationSnapshot &&
    destinationFresh.currency !== destinationSnapshot.currency,
  );
  const errors: FormErrors = {};
  if (sourceAccountId) {
    if (!sourceAvailable) {
      errors.sourceAccountId = errorsCopy.sourceUnavailable(sourceLabel);
    } else if (sourceCurrencyChanged) {
      errors.sourceAccountId = errorsCopy.sourceCurrencyChanged(sourceLabel);
    }
  }
  let destinationIncompatible = false;
  if (destinationAccountId) {
    if (!destinationAvailable) {
      errors.destinationAccountId =
        errorsCopy.destinationUnavailable(destinationLabel);
    } else if (destinationCurrencyChanged) {
      errors.destinationAccountId =
        errorsCopy.destinationCurrencyChanged(destinationLabel);
    } else if (
      sourceAvailable &&
      sourceFresh &&
      destinationFresh &&
      (destinationFresh.id === sourceFresh.id ||
        destinationFresh.currency !== sourceFresh.currency)
    ) {
      destinationIncompatible = true;
      errors.destinationAccountId =
        errorsCopy.destinationIncompatible(destinationLabel);
    }
  }
  const focusField = errors.sourceAccountId
    ? "sourceAccountId"
    : errors.destinationAccountId
      ? "destinationAccountId"
      : null;
  return {
    destinationCurrencyChanged,
    destinationIncompatible,
    destinationLabel,
    errors,
    focusField,
    sourceCurrencyChanged,
    sourceLabel,
  };
}

function trustedAccountQueryData(
  query: TransactionDependencyQuery<AccountResponse[]> | undefined,
): TrustedAccountQueryData | null {
  if (
    !query ||
    !query.isSuccess ||
    query.isError ||
    query.isRefetchError ||
    query.isFetching ||
    query.isPending ||
    query.isPlaceholderData ||
    !query.isFetchedAfterMount ||
    query.data === undefined
  )
    return null;
  return { data: query.data, dataUpdatedAt: query.dataUpdatedAt };
}

function parseProblem(error: unknown) {
  return ProblemDetails.safeParse(
    typeof error === "object" && error !== null && "info" in error
      ? error.info
      : undefined,
  );
}

function serverMessage(error: unknown) {
  const result = parseProblem(error);
  if (!result.success) return errorsCopy.failed;
  if (
    result.data.code === "database_unavailable" ||
    result.data.code === "database_not_configured"
  ) {
    return validationCopy.unavailable;
  }
  if (result.data.code === "validation_error") return validationCopy.fields;
  return errorsCopy.failed;
}

export function InternalTransferFormDialog({
  accountDependencyQuery,
  dependencyRecovery,
  accounts,
  currencies,
  initialDate,
  ledgerId,
  onOpenChange,
  onRecorded,
  open,
  refreshAccounts,
  submitBlocked = false,
}: InternalTransferFormDialogProps) {
  const selectableSources = accounts.filter(
    (source) =>
      source.status === "active" &&
      accounts.some(
        (destination) =>
          destination.status === "active" &&
          destination.id !== source.id &&
          destination.currency === source.currency,
      ),
  );
  const hasCompatiblePair = selectableSources.length > 0;
  const initialSource = selectableSources[0];
  const [sourceAccountId, setSourceAccountId] = useState(
    initialSource?.id ?? "",
  );
  const [sourceIdentity, setSourceIdentity] =
    useState<SelectedAccountIdentity | null>(() =>
      initialSource ? selectedIdentity(initialSource) : null,
    );
  const [destinationAccountId, setDestinationAccountId] = useState("");
  const [destinationIdentity, setDestinationIdentity] =
    useState<SelectedAccountIdentity | null>(null);
  const [amount, setAmount] = useState("");
  const [transactionDate, setTransactionDate] = useState(
    initialDate ?? localDateValue,
  );
  const [note, setNote] = useState("");
  const [errors, setErrors] = useState<FormErrors>({});
  const [serverError, setServerError] = useState("");
  const [recoveryPending, setRecoveryPending] = useState(false);
  const [accountRecoveryReason, setAccountRecoveryReason] =
    useState<AccountRecoveryReason | null>(null);
  const [
    sourceAccountIdRequiringReselection,
    setSourceAccountIdRequiringReselection,
  ] = useState("");
  const [
    destinationAccountIdRequiringReselection,
    setDestinationAccountIdRequiringReselection,
  ] = useState("");
  const [protectedPairKey, setProtectedPairKey] = useState<string | null>(null);
  const [focusField, setFocusField] = useState<TransferField | null>(null);
  const sourceRef = useRef<HTMLSelectElement>(null);
  const destinationRef = useRef<HTMLSelectElement>(null);
  const amountRef = useRef<HTMLInputElement>(null);
  const transactionDateRef = useRef<HTMLInputElement>(null);
  const noteRef = useRef<HTMLTextAreaElement>(null);
  const retryAccountRefreshRef = useRef<HTMLButtonElement>(null);
  const submittingRef = useRef(false);
  const recoveryPendingRef = useRef(false);
  const mountedRef = useRef(true);
  const recoveryTokenRef = useRef(0);
  const blockedBaselineRef = useRef<AccountQueryData | null>(null);
  const accountQueryRef = useRef(accountDependencyQuery);
  accountQueryRef.current = accountDependencyQuery;
  const driftFocusSignatureRef = useRef("");
  const driftUpdateSignatureRef = useRef("");
  const focusedRetryRequestRef = useRef(0);
  const [retryFocusRequest, setRetryFocusRequest] = useState(0);
  const sourceAccount = accounts.find(
    (account) => account.id === sourceAccountId,
  );
  const destinationAccount = accounts.find(
    (account) => account.id === destinationAccountId,
  );
  const sourceSnapshot =
    sourceIdentity?.id === sourceAccountId ? sourceIdentity : null;
  const destinationSnapshot =
    destinationIdentity?.id === destinationAccountId
      ? destinationIdentity
      : null;
  const accountLabels = buildWorkflowReferenceLabels(
    transferAccountReferences(accounts, sourceSnapshot, destinationSnapshot),
    "Account",
  );
  const sourceReference = sourceAccount ?? sourceSnapshot;
  const destinationReference = destinationAccount ?? destinationSnapshot;
  const sourceLabel = sourceReference
    ? accountLabels.text(sourceReference)
    : undefined;
  const destinationLabel = destinationReference
    ? accountLabels.text(destinationReference)
    : undefined;
  const sourceCurrency = sourceAccount?.currency ?? sourceSnapshot?.currency;
  const currency = currencies.find((item) => item.code === sourceCurrency);
  const eligibleDestinations = accounts.filter(
    (account) =>
      account.status === "active" &&
      account.id !== sourceAccountId &&
      account.currency === sourceCurrency,
  );
  const sourceCurrencyChanged = Boolean(
    sourceAccount?.status === "active" &&
    sourceSnapshot &&
    sourceAccount.currency !== sourceSnapshot.currency,
  );
  const destinationCurrencyChanged = Boolean(
    destinationAccount?.status === "active" &&
    destinationSnapshot &&
    destinationAccount.currency !== destinationSnapshot.currency,
  );
  const destinationIncompatibleAfterSourceDrift = Boolean(
    sourceCurrencyChanged &&
    !destinationCurrencyChanged &&
    sourceAccount?.status === "active" &&
    destinationAccount?.status === "active" &&
    destinationAccount.id !== sourceAccount.id &&
    destinationAccount.currency !== sourceAccount.currency,
  );
  const pairKey = `${sourceAccountId}|${destinationAccountId}`;
  const accountsHref = `/finance/accounts${buildFinanceSearch(
    ledgerId,
    initialDate ? { month: initialDate.slice(0, 7), date: initialDate } : {},
  )}`;
  const applyAccountEvaluation = useCallback(
    (
      reason: AccountRecoveryReason,
      freshAccounts: readonly AccountResponse[],
    ) => {
      const evaluation = evaluateTransferAccounts(freshAccounts, {
        destinationAccountId,
        destinationSnapshot,
        sourceAccountId,
        sourceSnapshot,
      });
      if (evaluation.sourceCurrencyChanged && sourceAccountId)
        setSourceAccountIdRequiringReselection(sourceAccountId);
      if (evaluation.destinationCurrencyChanged && destinationAccountId)
        setDestinationAccountIdRequiringReselection(destinationAccountId);
      setErrors((current) => {
        const next = { ...current };
        delete next.sourceAccountId;
        delete next.destinationAccountId;
        return { ...next, ...evaluation.errors };
      });
      setServerError(
        reason === "passiveRefresh"
          ? ""
          : Object.keys(evaluation.errors).length === 0
            ? errorsCopy.refreshed
            : "",
      );
      if (evaluation.focusField) setFocusField(evaluation.focusField);
      const focusSignature = [
        evaluation.sourceCurrencyChanged ? sourceAccountId : "",
        evaluation.destinationCurrencyChanged ? destinationAccountId : "",
        evaluation.destinationIncompatible ? destinationAccountId : "",
      ].join("|");
      const updateSignature = `${focusSignature}|${evaluation.sourceLabel ?? ""}|${evaluation.destinationLabel ?? ""}`;
      driftFocusSignatureRef.current = focusSignature;
      driftUpdateSignatureRef.current = updateSignature;
      blockedBaselineRef.current = null;
      setAccountRecoveryReason(null);
    },
    [
      destinationAccountId,
      destinationSnapshot,
      sourceAccountId,
      sourceSnapshot,
    ],
  );
  const recoverAccounts = async (
    reason: AccountRecoveryReason,
    isCurrent: () => boolean = () => true,
    trigger: AccountRecoveryTrigger = "manual",
  ) => {
    if (recoveryPendingRef.current) return;
    const token = ++recoveryTokenRef.current;
    const startingQuery = accountQueryRef.current;
    const startingBaseline: AccountQueryData = {
      data: startingQuery?.data,
      dataUpdatedAt: startingQuery?.dataUpdatedAt ?? 0,
    };
    recoveryPendingRef.current = true;
    setRecoveryPending(true);
    let result: AccountRefreshResult;
    try {
      result = await refreshAccounts();
    } catch {
      result = { status: "error" };
    }
    if (!mountedRef.current || token !== recoveryTokenRef.current) return;
    const finishRecovery = () => {
      submittingRef.current = false;
      recoveryPendingRef.current = false;
      setRecoveryPending(false);
    };
    if (!isCurrent()) {
      finishRecovery();
      return;
    }
    const latestTrusted = trustedAccountQueryData(accountQueryRef.current);
    if (
      latestTrusted &&
      (latestTrusted.data !== startingBaseline.data ||
        latestTrusted.dataUpdatedAt > startingBaseline.dataUpdatedAt)
    ) {
      applyAccountEvaluation(reason, latestTrusted.data);
      finishRecovery();
      return;
    }
    if (result.status === "error") {
      const latestQuery = accountQueryRef.current;
      blockedBaselineRef.current = {
        data: latestQuery?.data,
        dataUpdatedAt: latestQuery?.dataUpdatedAt ?? 0,
      };
      setAccountRecoveryReason(reason);
      setServerError(errorsCopy.refreshFailed);
      if (trigger === "submission")
        setRetryFocusRequest((current) => current + 1);
      finishRecovery();
      return;
    }
    applyAccountEvaluation(reason, result.accounts);
    finishRecovery();
  };
  const create = useFinanceCreate(
    (result) => {
      if (!result.transaction) return;
      void onRecorded(result.transaction);
      onOpenChange(false);
    },
    ledgerId,
    open,
    {
      operation: "createFinanceTransaction",
      onRejected: async (problemValue, isCurrent) => {
        const error = { info: problemValue };
        const problem = parseProblem(error);
        const code = problem.success ? problem.data.code : undefined;
        const detail = problem.success ? problem.data.detail : undefined;
        if (
          code === "validation_error" &&
          detail === transferCurrencyMismatchDetail
        ) {
          await recoverAccounts("currencyMismatch", isCurrent, "submission");
          return;
        }
        if (
          code === "finance_account_archived" ||
          code === "finance_account_not_found"
        ) {
          await recoverAccounts("accountReference", isCurrent, "submission");
          return;
        }
        if (code === "finance_linked_record_protected") {
          setProtectedPairKey(`${sourceAccountId}|${destinationAccountId}`);
          setServerError(errorsCopy.protectedAccounts);
          setFocusField("sourceAccountId");
          submittingRef.current = false;
          return;
        }
        if (
          code === "validation_error" &&
          (detail === sourceTrackingStartDetail ||
            detail === destinationTrackingStartDetail ||
            detail?.includes("Tracking Start Date"))
        ) {
          setErrors((current) => ({
            ...current,
            transactionDate:
              detail === sourceTrackingStartDetail
                ? errorsCopy.sourceTrackingDate
                : detail === destinationTrackingStartDetail
                  ? errorsCopy.destinationTrackingDate
                  : validationCopy.trackingDate,
          }));
          setServerError("");
          setFocusField("transactionDate");
          submittingRef.current = false;
          return;
        }
        submittingRef.current = false;
        setServerError(serverMessage(error));
      },
    },
  );
  const workflowPending = create.pending || recoveryPending;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      recoveryTokenRef.current += 1;
    };
  }, []);

  useEffect(() => {
    if (accountDependencyQuery) return;
    if (
      !retryFocusRequest ||
      focusedRetryRequestRef.current === retryFocusRequest ||
      !accountRecoveryReason ||
      workflowPending
    )
      return;
    const button = retryAccountRefreshRef.current;
    if (!button) return;
    focusedRetryRequestRef.current = retryFocusRequest;
    button.focus();
  }, [
    accountDependencyQuery,
    accountRecoveryReason,
    retryFocusRequest,
    workflowPending,
  ]);

  useEffect(() => {
    if (
      !sourceAccount ||
      !sourceSnapshot ||
      (sourceSnapshot.name === sourceAccount.name &&
        sourceSnapshot.status === sourceAccount.status)
    )
      return;
    setSourceIdentity((current) =>
      current?.id === sourceAccount.id
        ? {
            ...current,
            name: sourceAccount.name,
            status: sourceAccount.status,
          }
        : current,
    );
  }, [sourceAccount, sourceSnapshot]);

  useEffect(() => {
    if (
      !destinationAccount ||
      !destinationSnapshot ||
      (destinationSnapshot.name === destinationAccount.name &&
        destinationSnapshot.status === destinationAccount.status)
    )
      return;
    setDestinationIdentity((current) =>
      current?.id === destinationAccount.id
        ? {
            ...current,
            name: destinationAccount.name,
            status: destinationAccount.status,
          }
        : current,
    );
  }, [destinationAccount, destinationSnapshot]);

  const trustedQueryData = trustedAccountQueryData(accountDependencyQuery);
  const trustedQueryDataIsFresh = Boolean(
    trustedQueryData &&
    blockedBaselineRef.current &&
    (trustedQueryData.data !== blockedBaselineRef.current.data ||
      trustedQueryData.dataUpdatedAt >
        blockedBaselineRef.current.dataUpdatedAt),
  );

  useEffect(() => {
    if (
      !accountRecoveryReason ||
      recoveryPendingRef.current ||
      !trustedQueryData ||
      !trustedQueryDataIsFresh
    )
      return;
    applyAccountEvaluation(accountRecoveryReason, trustedQueryData.data);
  }, [
    accountRecoveryReason,
    applyAccountEvaluation,
    trustedQueryData,
    trustedQueryDataIsFresh,
  ]);

  const driftFocusSignature = [
    sourceCurrencyChanged ? sourceAccountId : "",
    destinationCurrencyChanged ? destinationAccountId : "",
    destinationIncompatibleAfterSourceDrift ? destinationAccountId : "",
  ].join("|");
  const driftUpdateSignature = `${driftFocusSignature}|${sourceLabel ?? ""}|${destinationLabel ?? ""}`;

  useEffect(() => {
    if (!sourceCurrencyChanged && !destinationCurrencyChanged) {
      driftFocusSignatureRef.current = "";
      driftUpdateSignatureRef.current = "";
      return;
    }
    if (
      recoveryPendingRef.current ||
      driftUpdateSignatureRef.current === driftUpdateSignature
    )
      return;
    const shouldFocus = driftFocusSignatureRef.current !== driftFocusSignature;
    driftFocusSignatureRef.current = driftFocusSignature;
    driftUpdateSignatureRef.current = driftUpdateSignature;
    const evaluation = evaluateTransferAccounts(accounts, {
      destinationAccountId,
      destinationSnapshot,
      sourceAccountId,
      sourceSnapshot,
    });
    if (evaluation.sourceCurrencyChanged && sourceAccountId)
      setSourceAccountIdRequiringReselection((current) =>
        current === sourceAccountId ? current : sourceAccountId,
      );
    if (evaluation.destinationCurrencyChanged && destinationAccountId)
      setDestinationAccountIdRequiringReselection((current) =>
        current === destinationAccountId ? current : destinationAccountId,
      );
    setErrors((current) => ({ ...current, ...evaluation.errors }));
    setServerError((current) =>
      current === errorsCopy.refreshFailed ? "" : current,
    );
    if (shouldFocus && evaluation.focusField)
      setFocusField(evaluation.focusField);
  }, [
    accounts,
    destinationAccountId,
    destinationCurrencyChanged,
    destinationIncompatibleAfterSourceDrift,
    destinationSnapshot,
    driftFocusSignature,
    driftUpdateSignature,
    sourceAccountId,
    sourceCurrencyChanged,
    sourceSnapshot,
  ]);

  useEffect(() => {
    if (!focusField) return;
    const target =
      focusField === "sourceAccountId"
        ? sourceRef.current
        : focusField === "destinationAccountId"
          ? destinationRef.current
          : focusField === "amount"
            ? amountRef.current
            : focusField === "transactionDate"
              ? transactionDateRef.current
              : noteRef.current;
    if (!target?.isConnected) return;
    target.focus();
    setFocusField(null);
  }, [accounts, focusField]);

  const clearError = (field: TransferField) => {
    setErrors((current) => {
      const next = { ...current };
      delete next[field];
      return next;
    });
    const accountField =
      field === "sourceAccountId" || field === "destinationAccountId";
    if (!accountRecoveryReason && !(protectedPairKey !== null && !accountField))
      setServerError("");
    create.edited();
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (
      submittingRef.current ||
      workflowPending ||
      accountRecoveryReason ||
      create.unresolved ||
      !create.ready ||
      submitBlocked ||
      !hasCompatiblePair
    ) {
      return;
    }

    if (protectedPairKey === pairKey) {
      setServerError(errorsCopy.protectedAccounts);
      setFocusField("sourceAccountId");
      return;
    }

    const nextErrors: FormErrors = {};
    const trimmedNote = note.trim();
    const sourceNeedsReselection =
      sourceCurrencyChanged ||
      Boolean(
        sourceAccountIdRequiringReselection &&
        sourceAccountIdRequiringReselection === sourceAccountId,
      );
    const destinationNeedsReselection =
      destinationCurrencyChanged ||
      Boolean(
        destinationAccountIdRequiringReselection &&
        destinationAccountIdRequiringReselection === destinationAccountId,
      );
    if (sourceNeedsReselection) {
      nextErrors.sourceAccountId =
        errorsCopy.sourceCurrencyChanged(sourceLabel);
    } else if (!sourceAccount || sourceAccount.status !== "active") {
      nextErrors.sourceAccountId = errorsCopy.sourceRequired;
    }
    if (destinationNeedsReselection) {
      nextErrors.destinationAccountId =
        errorsCopy.destinationCurrencyChanged(destinationLabel);
    } else if (
      sourceNeedsReselection &&
      sourceAccount &&
      destinationAccount &&
      destinationAccount.status === "active" &&
      destinationAccount.id !== sourceAccount.id &&
      destinationAccount.currency !== sourceAccount.currency
    ) {
      nextErrors.destinationAccountId =
        errorsCopy.destinationIncompatible(destinationLabel);
    } else if (
      !destinationAccount ||
      destinationAccount.status !== "active" ||
      destinationAccount.id === sourceAccount?.id ||
      destinationAccount.currency !== sourceAccount?.currency
    ) {
      nextErrors.destinationAccountId = errorsCopy.destinationRequired;
    }
    if (!isStrictlyPositiveDecimal(amount)) {
      nextErrors.amount = validationCopy.positiveAmount;
    } else if (normalizedIntegerDigitCount(amount) > durableIntegerDigitsMax) {
      nextErrors.amount = validationCopy.integerDigits;
    } else if (!currency) {
      nextErrors.amount = validationCopy.currencyUnavailable;
    } else if ((amount.split(".")[1]?.length ?? 0) > currency.minorUnit) {
      nextErrors.amount = validationCopy.fractionDigits(
        currency.code,
        currency.minorUnit,
      );
    }
    if (!FinanceRequestDate.safeParse(transactionDate).success) {
      nextErrors.transactionDate = validationCopy.validDate;
    } else if (
      sourceAccount &&
      transactionDate < sourceAccount.trackingStartDate
    ) {
      nextErrors.transactionDate = errorsCopy.sourceTrackingDate;
    } else if (
      destinationAccount &&
      transactionDate < destinationAccount.trackingStartDate
    ) {
      nextErrors.transactionDate = errorsCopy.destinationTrackingDate;
    }
    if ([...trimmedNote].length > 500) {
      nextErrors.note = validationCopy.noteLength;
    }

    setErrors(nextErrors);
    const firstInvalid = (
      [
        "sourceAccountId",
        "destinationAccountId",
        "amount",
        "transactionDate",
        "note",
      ] as const
    ).find((field) => nextErrors[field]);
    if (firstInvalid) {
      setFocusField(firstInvalid);
      return;
    }
    if (!sourceAccount || !destinationAccount || !currency) return;

    const data = CreateFinanceTransactionBody.parse({
      amount: { amount, currency: sourceAccount.currency },
      destinationAccountId: destinationAccount.id,
      kind: "internalTransfer",
      note: trimmedNote || null,
      sourceAccountId: sourceAccount.id,
      transactionDate,
    });
    submittingRef.current = true;
    void create
      .submit({
        operation: "createFinanceTransaction",
        targetLedgerId: ledgerId,
        body: data,
        workflow: "internalTransfer",
      })
      .finally(() => {
        submittingRef.current = false;
      });
  };

  const formId = "record-internal-transfer";

  return (
    <Dialog
      onOpenChange={(nextOpen) => {
        if (
          !nextOpen &&
          (submittingRef.current ||
            recoveryPendingRef.current ||
            workflowPending)
        )
          return;
        onOpenChange(nextOpen);
      }}
      open={open}
    >
      <DialogContent
        aria-busy={workflowPending}
        className="max-h-[calc(100svh-2rem)] overflow-y-auto sm:max-w-md"
        closeLabel={copy.close}
        finalFocus={false}
        lang={locale}
        showCloseButton={!workflowPending}
      >
        <DialogHeader>
          <DialogTitle>{localizeTerms(copy.title)}</DialogTitle>
          <DialogDescription>
            {localizeTerms(copy.description)}
          </DialogDescription>
        </DialogHeader>
        {dependencyRecovery}
        {accountDependencyQuery ? (
          <TransactionDependencyStatus
            focusRetryRequest={retryFocusRequest}
            label={glossary.account}
            query={accountDependencyQuery}
            retry={() =>
              recoverAccounts(accountRecoveryReason ?? "passiveRefresh")
            }
          />
        ) : null}
        {!hasCompatiblePair ? (
          <div
            className="flex flex-col items-start gap-2 rounded-lg border border-border bg-muted/50 p-3"
            role="alert"
          >
            <p className="font-medium">{localizeTerms(copy.noPairTitle)}</p>
            <p className="text-sm text-muted-foreground">
              {localizeTerms(copy.noPairDescription)}
            </p>
            <Button
              nativeButton={false}
              render={<Link to={accountsHref} />}
              size="sm"
              variant="outline"
            >
              {localizeTerms(copy.manageAccounts)}
            </Button>
          </div>
        ) : null}
        <form
          aria-label={localizeTermsText(copy.title)}
          className="flex flex-col gap-4"
          noValidate
          onSubmit={handleSubmit}
        >
          <FieldGroup>
            <Field
              data-disabled={workflowPending}
              data-invalid={Boolean(errors.sourceAccountId)}
            >
              <FieldLabel htmlFor={`${formId}-source`}>
                {localizeTerms(copy.sourceAccount)}
              </FieldLabel>
              <NativeSelect
                aria-describedby={`${formId}-source-description`}
                aria-errormessage={
                  errors.sourceAccountId ? `${formId}-source-error` : undefined
                }
                aria-invalid={Boolean(errors.sourceAccountId)}
                autoFocus
                disabled={workflowPending || !hasCompatiblePair}
                id={`${formId}-source`}
                onChange={(event) => {
                  const nextId = event.target.value;
                  const nextAccount = selectableSources.find(
                    (account) => account.id === nextId,
                  );
                  setSourceAccountId(nextId);
                  setSourceIdentity(
                    nextAccount ? selectedIdentity(nextAccount) : null,
                  );
                  setSourceAccountIdRequiringReselection("");
                  setProtectedPairKey(null);
                  const clearedDestination = Boolean(
                    nextId &&
                    destinationAccount &&
                    (destinationAccount.id === nextId ||
                      destinationAccount.currency !== nextAccount?.currency),
                  );
                  if (clearedDestination) {
                    setDestinationAccountId("");
                    setDestinationIdentity(null);
                    setDestinationAccountIdRequiringReselection("");
                  }
                  clearError("sourceAccountId");
                  if (
                    clearedDestination ||
                    !destinationAccountIdRequiringReselection
                  )
                    clearError("destinationAccountId");
                  clearError("amount");
                  clearError("transactionDate");
                }}
                ref={sourceRef}
                value={sourceAccountId}
              >
                <NativeSelectOption value="">
                  {localizeTermsText(copy.selectSource)}
                </NativeSelectOption>
                {sourceAccountId &&
                !selectableSources.some(
                  (account) => account.id === sourceAccountId,
                ) ? (
                  <NativeSelectOption disabled value={sourceAccountId}>
                    {accountLabels.unavailableText(
                      sourceReference ?? {
                        id: sourceAccountId,
                        name: localizeTermsText(copy.selectedSource),
                        status: "active",
                      },
                    )}
                  </NativeSelectOption>
                ) : null}
                {selectableSources.map((account) => (
                  <NativeSelectOption key={account.id} value={account.id}>
                    {accountLabels.text(account)} · {account.currency}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
              <FieldDescription id={`${formId}-source-description`}>
                {localizeTerms(copy.sourceDescription)}
              </FieldDescription>
              <FieldError id={`${formId}-source-error`}>
                {localizeTerms(errors.sourceAccountId ?? "")}
              </FieldError>
            </Field>
            <Field
              data-disabled={
                workflowPending || !sourceAccountId || !hasCompatiblePair
              }
              data-invalid={Boolean(errors.destinationAccountId)}
            >
              <FieldLabel htmlFor={`${formId}-destination`}>
                {localizeTerms(copy.destinationAccount)}
              </FieldLabel>
              <NativeSelect
                aria-describedby={`${formId}-destination-description`}
                aria-errormessage={
                  errors.destinationAccountId
                    ? `${formId}-destination-error`
                    : undefined
                }
                aria-invalid={Boolean(errors.destinationAccountId)}
                disabled={
                  workflowPending || !sourceAccountId || !hasCompatiblePair
                }
                id={`${formId}-destination`}
                onChange={(event) => {
                  const nextId = event.target.value;
                  const nextAccount = eligibleDestinations.find(
                    (account) => account.id === nextId,
                  );
                  const hadProtectedPair = protectedPairKey !== null;
                  setDestinationAccountId(nextId);
                  setDestinationIdentity(
                    nextAccount ? selectedIdentity(nextAccount) : null,
                  );
                  setDestinationAccountIdRequiringReselection("");
                  setProtectedPairKey(null);
                  if (hadProtectedPair) clearError("sourceAccountId");
                  clearError("destinationAccountId");
                  clearError("transactionDate");
                }}
                ref={destinationRef}
                value={destinationAccountId}
              >
                <NativeSelectOption value="">
                  {localizeTermsText(copy.selectDestination)}
                </NativeSelectOption>
                {destinationAccountId &&
                !eligibleDestinations.some(
                  (account) => account.id === destinationAccountId,
                ) ? (
                  <NativeSelectOption disabled value={destinationAccountId}>
                    {accountLabels.unavailableText(
                      destinationReference ?? {
                        id: destinationAccountId,
                        name: localizeTermsText(copy.selectedDestination),
                        status: "active",
                      },
                    )}
                  </NativeSelectOption>
                ) : null}
                {eligibleDestinations.map((account) => (
                  <NativeSelectOption key={account.id} value={account.id}>
                    {accountLabels.text(account)} · {account.currency}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
              <FieldDescription id={`${formId}-destination-description`}>
                {localizeTerms(copy.destinationDescription(sourceCurrency))}
              </FieldDescription>
              <FieldError id={`${formId}-destination-error`}>
                {localizeTerms(errors.destinationAccountId ?? "")}
              </FieldError>
            </Field>
            <Field
              data-disabled={create.pending}
              data-invalid={Boolean(errors.amount)}
            >
              <FieldLabel htmlFor={`${formId}-amount`}>
                {localizeTerms(copy.amount)}
              </FieldLabel>
              <Input
                aria-describedby={`${formId}-amount-description`}
                aria-errormessage={
                  errors.amount ? `${formId}-amount-error` : undefined
                }
                aria-invalid={Boolean(errors.amount)}
                disabled={create.pending}
                id={`${formId}-amount`}
                inputMode="decimal"
                onChange={(event) => {
                  setAmount(event.target.value);
                  clearError("amount");
                }}
                ref={amountRef}
                value={amount}
              />
              <FieldDescription id={`${formId}-amount-description`}>
                {localizeTerms(copy.amountCurrency(sourceCurrency))}
              </FieldDescription>
              <FieldError id={`${formId}-amount-error`}>
                {localizeTerms(errors.amount ?? "")}
              </FieldError>
            </Field>
            <Field
              data-disabled={create.pending}
              data-invalid={Boolean(errors.transactionDate)}
            >
              <FieldLabel htmlFor={`${formId}-date`}>
                {localizeTerms(copy.date)}
              </FieldLabel>
              <Input
                aria-errormessage={
                  errors.transactionDate ? `${formId}-date-error` : undefined
                }
                aria-invalid={Boolean(errors.transactionDate)}
                disabled={create.pending}
                id={`${formId}-date`}
                onChange={(event) => {
                  setTransactionDate(event.target.value);
                  clearError("transactionDate");
                }}
                ref={transactionDateRef}
                type="date"
                value={transactionDate}
              />
              <FieldError id={`${formId}-date-error`}>
                {localizeTerms(errors.transactionDate ?? "")}
              </FieldError>
            </Field>
            <Field
              data-disabled={create.pending}
              data-invalid={Boolean(errors.note)}
            >
              <FieldLabel htmlFor={`${formId}-note`}>
                {localizeTerms(copy.note)}
              </FieldLabel>
              <Textarea
                aria-describedby={`${formId}-note-description`}
                aria-errormessage={
                  errors.note ? `${formId}-note-error` : undefined
                }
                aria-invalid={Boolean(errors.note)}
                disabled={create.pending}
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
                {localizeTerms(copy.noteDescription)}
              </FieldDescription>
              <FieldError id={`${formId}-note-error`}>
                {localizeTerms(errors.note ?? "")}
              </FieldError>
            </Field>
          </FieldGroup>
          {(serverError || create.error) && accountRecoveryReason ? (
            <div
              className="flex flex-wrap items-center justify-between gap-3"
              role="alert"
            >
              <p className="text-sm text-destructive">
                {localizeTerms(serverError || create.error || "")}
              </p>
              {!accountDependencyQuery ? (
                <Button
                  disabled={workflowPending}
                  onClick={() => void recoverAccounts(accountRecoveryReason)}
                  ref={retryAccountRefreshRef}
                  size="sm"
                  type="button"
                  variant="outline"
                >
                  {recoveryPending
                    ? localizeTerms(copy.retryingAccounts)
                    : localizeTerms(copy.retryAccounts)}
                </Button>
              ) : null}
            </div>
          ) : serverError || create.error ? (
            <p className="text-sm text-destructive" role="alert">
              {localizeTerms(serverError || create.error || "")}
            </p>
          ) : null}
          {create.unresolved &&
          !create.integrityBlocked &&
          !create.resourceRefreshFailed &&
          !workflowPending ? (
            <Button
              type="button"
              variant="outline"
              onClick={create.startAnother}
            >
              {localizeTerms(messages.finance.quickEntry.startAnother)}
            </Button>
          ) : null}
          <DialogFooter>
            <Button
              disabled={workflowPending}
              onClick={() => {
                if (
                  !submittingRef.current &&
                  !recoveryPendingRef.current &&
                  !workflowPending
                ) {
                  onOpenChange(false);
                }
              }}
              type="button"
              variant="outline"
            >
              {localizeTerms(copy.cancel)}
            </Button>
            <Button
              disabled={
                workflowPending ||
                accountRecoveryReason !== null ||
                create.unresolved ||
                !create.ready ||
                submitBlocked ||
                !hasCompatiblePair
              }
              type="submit"
            >
              {recoveryPending
                ? localizeTerms(copy.refreshingAccounts)
                : create.pending
                  ? localizeTerms(copy.recording)
                  : localizeTerms(copy.record)}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
