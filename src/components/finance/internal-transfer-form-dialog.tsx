import {
  type FormEvent,
  type ReactNode,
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
  buildWorkflowReferenceLabels,
  unavailableWorkflowReferenceLabel,
} from "@/components/finance/transaction-form-identity";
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
import { locale, localizeTerms, localizeTermsText, messages } from "@/lib/i18n";

type TransferField =
  | "amount"
  | "destinationAccountId"
  | "note"
  | "sourceAccountId"
  | "transactionDate";
type FormErrors = Partial<Record<TransferField, string>>;
type SelectedAccountIdentity = {
  currency: AccountResponse["currency"];
  id: string;
  label: string;
};
type AccountRecoveryReason = "accountReference" | "currencyMismatch";
type AccountRefreshResult =
  { accounts: AccountResponse[]; status: "success" } | { status: "error" };

type InternalTransferFormDialogProps = {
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

function selectedIdentity(
  account: AccountResponse,
  labels: ReturnType<typeof buildWorkflowReferenceLabels>,
): SelectedAccountIdentity {
  return {
    currency: account.currency,
    id: account.id,
    label: labels.text(account),
  };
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
  const accountLabels = buildWorkflowReferenceLabels(accounts, "Account");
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
      initialSource ? selectedIdentity(initialSource, accountLabels) : null,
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
  const sourceAccount = accounts.find(
    (account) => account.id === sourceAccountId,
  );
  const destinationAccount = accounts.find(
    (account) => account.id === destinationAccountId,
  );
  const sourceCurrency = sourceAccount?.currency ?? sourceIdentity?.currency;
  const currency = currencies.find((item) => item.code === sourceCurrency);
  const eligibleDestinations = accounts.filter(
    (account) =>
      account.status === "active" &&
      account.id !== sourceAccountId &&
      account.currency === sourceCurrency,
  );
  const sourceLabel =
    sourceIdentity?.id === sourceAccountId
      ? sourceIdentity.label
      : sourceAccount
        ? accountLabels.text(sourceAccount)
        : undefined;
  const destinationLabel =
    destinationIdentity?.id === destinationAccountId
      ? destinationIdentity.label
      : destinationAccount
        ? accountLabels.text(destinationAccount)
        : undefined;
  const pairKey = `${sourceAccountId}|${destinationAccountId}`;
  const accountsHref = `/finance/accounts${buildFinanceSearch(
    ledgerId,
    initialDate ? { month: initialDate.slice(0, 7), date: initialDate } : {},
  )}`;
  const recoverAccounts = async (
    reason: AccountRecoveryReason,
    isCurrent: () => boolean = () => true,
  ) => {
    if (recoveryPendingRef.current) return;
    recoveryPendingRef.current = true;
    setRecoveryPending(true);
    let result: AccountRefreshResult;
    try {
      result = await refreshAccounts();
    } catch {
      result = { status: "error" };
    }
    if (!isCurrent()) {
      recoveryPendingRef.current = false;
      setRecoveryPending(false);
      return;
    }
    if (result.status === "error") {
      setAccountRecoveryReason(reason);
      setServerError(errorsCopy.refreshFailed);
      submittingRef.current = false;
      recoveryPendingRef.current = false;
      setRecoveryPending(false);
      return;
    }

    const refreshed = result.accounts;
    const refreshedSource = refreshed.find(
      (account) => account.id === sourceAccountId,
    );
    const refreshedDestination = refreshed.find(
      (account) => account.id === destinationAccountId,
    );
    const sourceAvailable = refreshedSource?.status === "active";
    const destinationAvailable = refreshedDestination?.status === "active";
    const nextErrors: FormErrors = {};
    if (reason === "currencyMismatch") {
      const sourceCurrencyChanged =
        sourceAvailable &&
        refreshedSource !== undefined &&
        sourceIdentity !== null &&
        refreshedSource.currency !== sourceIdentity.currency;
      const destinationCurrencyChanged =
        destinationAvailable &&
        refreshedDestination !== undefined &&
        destinationIdentity !== null &&
        refreshedDestination.currency !== destinationIdentity.currency;
      const pairCompatible =
        sourceAvailable &&
        destinationAvailable &&
        refreshedSource !== undefined &&
        refreshedDestination !== undefined &&
        refreshedSource.id !== refreshedDestination.id &&
        refreshedSource.currency === refreshedDestination.currency;

      setSourceAccountIdRequiringReselection(
        sourceCurrencyChanged ? sourceAccountId : "",
      );
      setDestinationAccountIdRequiringReselection(
        destinationCurrencyChanged ? destinationAccountId : "",
      );
      if (!sourceAvailable) {
        nextErrors.sourceAccountId = errorsCopy.sourceUnavailable(sourceLabel);
      } else if (sourceCurrencyChanged) {
        nextErrors.sourceAccountId =
          errorsCopy.sourceCurrencyChanged(sourceLabel);
      }
      if (!destinationAvailable) {
        nextErrors.destinationAccountId =
          errorsCopy.destinationUnavailable(destinationLabel);
      } else if (destinationCurrencyChanged) {
        nextErrors.destinationAccountId =
          errorsCopy.destinationCurrencyChanged(destinationLabel);
      } else if (sourceAvailable && !pairCompatible) {
        nextErrors.destinationAccountId =
          errorsCopy.destinationIncompatible(destinationLabel);
      }
    } else {
      if (!sourceAvailable || destinationAvailable) {
        nextErrors.sourceAccountId = errorsCopy.sourceUnavailable(sourceLabel);
      }
      if (!destinationAvailable || sourceAvailable) {
        nextErrors.destinationAccountId =
          errorsCopy.destinationUnavailable(destinationLabel);
      }
    }
    setAccountRecoveryReason(null);
    setErrors((current) => ({ ...current, ...nextErrors }));
    setServerError(
      Object.keys(nextErrors).length === 0 ? errorsCopy.refreshed : "",
    );
    setFocusField(
      nextErrors.sourceAccountId
        ? "sourceAccountId"
        : nextErrors.destinationAccountId
          ? "destinationAccountId"
          : null,
    );
    submittingRef.current = false;
    recoveryPendingRef.current = false;
    setRecoveryPending(false);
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
          await recoverAccounts("currencyMismatch", isCurrent);
          return;
        }
        if (
          code === "finance_account_archived" ||
          code === "finance_account_not_found"
        ) {
          await recoverAccounts("accountReference", isCurrent);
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
    if (!accountRecoveryReason || workflowPending) return;
    retryAccountRefreshRef.current?.focus();
  }, [accountRecoveryReason, workflowPending]);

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
    if (
      sourceAccountIdRequiringReselection &&
      sourceAccountIdRequiringReselection === sourceAccountId
    ) {
      nextErrors.sourceAccountId =
        errorsCopy.sourceCurrencyChanged(sourceLabel);
    } else if (!sourceAccount || sourceAccount.status !== "active") {
      nextErrors.sourceAccountId = errorsCopy.sourceRequired;
    }
    if (
      destinationAccountIdRequiringReselection &&
      destinationAccountIdRequiringReselection === destinationAccountId
    ) {
      nextErrors.destinationAccountId =
        errorsCopy.destinationCurrencyChanged(destinationLabel);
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
                    nextAccount
                      ? selectedIdentity(nextAccount, accountLabels)
                      : null,
                  );
                  setSourceAccountIdRequiringReselection("");
                  setProtectedPairKey(null);
                  if (
                    destinationAccount &&
                    (destinationAccount.id === nextId ||
                      destinationAccount.currency !== nextAccount?.currency)
                  ) {
                    setDestinationAccountId("");
                    setDestinationIdentity(null);
                    setDestinationAccountIdRequiringReselection("");
                  }
                  clearError("sourceAccountId");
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
                    {unavailableWorkflowReferenceLabel(
                      sourceLabel ?? localizeTermsText(copy.selectedSource),
                      "Account",
                      sourceAccountId,
                    )}
                  </NativeSelectOption>
                ) : null}
                {selectableSources.map((account) => (
                  <NativeSelectOption key={account.id} value={account.id}>
                    {account.id === sourceAccountId && sourceIdentity
                      ? sourceIdentity.label
                      : accountLabels.text(account)}{" "}
                    · {account.currency}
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
                    nextAccount
                      ? selectedIdentity(nextAccount, accountLabels)
                      : null,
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
                    {unavailableWorkflowReferenceLabel(
                      destinationLabel ??
                        localizeTermsText(copy.selectedDestination),
                      "Account",
                      destinationAccountId,
                    )}
                  </NativeSelectOption>
                ) : null}
                {eligibleDestinations.map((account) => (
                  <NativeSelectOption key={account.id} value={account.id}>
                    {account.id === destinationAccountId && destinationIdentity
                      ? destinationIdentity.label
                      : accountLabels.text(account)}{" "}
                    · {account.currency}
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
              data-disabled={workflowPending}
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
                disabled={workflowPending}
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
              data-disabled={workflowPending}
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
                disabled={workflowPending}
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
              data-disabled={workflowPending}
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
