import {
  type FormEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";

import { useFinanceCreate } from "./use-finance-create";
import {
  CreateFinanceTransactionBody,
  FinanceRequestDate,
  type AccountResponse,
  type CategoryResponse,
  type CurrencyResponse,
  type FinanceTransactionResponseOutput,
} from "@/api/generated/schemas";
import { buildAccountWorkflowLabels } from "@/components/finance/account-identity";
import { categoryWorkflowLabel } from "@/components/finance/category-identity";
import { getTransactionProblemFeedback } from "@/components/finance/transaction-problem";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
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
import { formatOverviewDateWithoutWeekday } from "@/components/finance/overview-date";
import { glossary, locale, messages } from "@/lib/i18n";

const copy = messages.finance.quickEntry;

type OrdinaryTransactionKind = "expense" | "income";
type FormErrors = Partial<
  Record<
    "accountId" | "amount" | "categoryId" | "note" | "transactionDate",
    string
  >
>;
type SelectedReferenceIdentity = {
  id: string;
  label: string;
};

type TransactionFormDialogProps = {
  dependencyRecovery?: ReactNode;
  accounts: AccountResponse[];
  categories: CategoryResponse[];
  currencies: CurrencyResponse[];
  kind: OrdinaryTransactionKind;
  ledgerId: string;
  onOpenChange: (open: boolean) => void;
  onRecorded: (transaction: FinanceTransactionResponseOutput) => Promise<void>;
  open: boolean;
  refreshReferences: () => Promise<unknown>;
  inlineDate?: string;
  submitBlocked?: boolean;
};

const positivePlainDecimalPattern = /^\d+(?:\.\d+)?$/;
const durableIntegerDigitsMax = 131_072;

function localDateValue() {
  const now = new Date();
  return [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, "0"),
    String(now.getDate()).padStart(2, "0"),
  ].join("-");
}

function withoutError(errors: FormErrors, key: keyof FormErrors) {
  const nextErrors = { ...errors };
  delete nextErrors[key];
  return nextErrors;
}

function isStrictlyPositiveDecimal(value: string) {
  return positivePlainDecimalPattern.test(value) && /[1-9]/.test(value);
}

function normalizedIntegerDigitCount(value: string) {
  const integer = value.split(".", 1)[0]!.replace(/^0+/, "");
  return integer.length;
}

export function TransactionFormDialog({
  dependencyRecovery,
  accounts,
  categories,
  currencies,
  kind,
  ledgerId,
  onOpenChange,
  onRecorded,
  open,
  refreshReferences,
  inlineDate,
  submitBlocked = false,
}: TransactionFormDialogProps) {
  const inline = inlineDate !== undefined;
  const accountLabels = buildAccountWorkflowLabels(
    accounts,
    inline ? locale : undefined,
  );
  const initialAccount = accounts.find(
    (account) => account.status === "active",
  );
  const initialAccountId = initialAccount?.id ?? "";
  const [amount, setAmount] = useState("");
  const [accountId, setAccountId] = useState(initialAccountId);
  const [selectedAccountIdentity, setSelectedAccountIdentity] =
    useState<SelectedReferenceIdentity | null>(() =>
      initialAccount
        ? {
            id: initialAccount.id,
            label: accountLabels.get(initialAccount.id) ?? initialAccount.name,
          }
        : null,
    );
  const [categoryId, setCategoryId] = useState("");
  const [selectedCategoryIdentity, setSelectedCategoryIdentity] =
    useState<SelectedReferenceIdentity | null>(null);
  const [transactionDate, setTransactionDate] = useState(localDateValue);
  const [note, setNote] = useState("");
  const [errors, setErrors] = useState<FormErrors>({});
  const [unavailableAccountLabels, setUnavailableAccountLabels] = useState(
    () => new Map<string, string>(),
  );
  const [unavailableCategoryLabels, setUnavailableCategoryLabels] = useState(
    () => new Map<string, string>(),
  );
  const [focusField, setFocusField] = useState<
    "accountId" | "categoryId" | "transactionDate" | null
  >(null);
  const amountRef = useRef<HTMLInputElement>(null);
  const accountRef = useRef<HTMLSelectElement>(null);
  const categoryRef = useRef<HTMLSelectElement>(null);
  const transactionDateRef = useRef<HTMLInputElement>(null);
  const noteRef = useRef<HTMLTextAreaElement>(null);
  const inlineNoteRef = useRef<HTMLInputElement>(null);
  const submittingRef = useRef(false);
  const focusAfterSuccessRef = useRef(false);
  const effectiveDate = inlineDate ?? transactionDate;
  const selectedAccount = accounts.find((account) => account.id === accountId);
  const selectedCategory = categories.find(
    (category) => category.id === categoryId,
  );
  const selectedAccountLabel =
    (selectedAccountIdentity?.id === accountId
      ? selectedAccountIdentity.label
      : undefined) ??
    (selectedAccount
      ? accountLabels.get(selectedAccount.id)
      : unavailableAccountLabels.get(accountId));
  const selectedCategoryLabel =
    (selectedCategoryIdentity?.id === categoryId
      ? selectedCategoryIdentity.label
      : undefined) ??
    (selectedCategory
      ? categoryWorkflowLabel(
          selectedCategory,
          categories,
          inline ? locale : undefined,
        )
      : unavailableCategoryLabels.get(categoryId));
  const selectedCurrency = currencies.find(
    (currency) => currency.code === selectedAccount?.currency,
  );

  const create = useFinanceCreate(
    async (result, isCurrent) => {
      if (!result.transaction) return;
      if (inline) {
        await onRecorded(result.transaction);
        if (!isCurrent()) return;
        setAmount("");
        setNote("");
        setErrors({});
        focusAfterSuccessRef.current = true;
      } else {
        void onRecorded(result.transaction);
        onOpenChange(false);
      }
    },
    ledgerId,
    open,
    {
      operation: "createFinanceTransaction",
      continueAfterCreated: inline,
      onRejected: async (problem, isCurrent) => {
        const error = { info: problem };

        const feedback = getTransactionProblemFeedback(
          error,
          inline
            ? copy.validation.failed
            : `The ${kind} could not be recorded. Try again.`,
          {
            ...(inline ? { locale } : {}),
            ...(selectedAccountLabel === undefined
              ? {}
              : { accountLabel: selectedAccountLabel }),
            ...(selectedCategoryLabel === undefined
              ? {}
              : { categoryLabel: selectedCategoryLabel }),
          },
        );
        if (!feedback.field) return;
        setErrors((current) => ({
          ...current,
          [feedback.field!]: feedback.message,
        }));
        if (feedback.field === "accountId") {
          setUnavailableAccountLabels((current) => {
            const next = new Map(current);
            next.set(
              accountId,
              selectedAccountLabel ??
                selectedAccount?.name ??
                (inline ? copy.selectedAccount : "Selected Account"),
            );
            return next;
          });
        }
        if (feedback.field === "categoryId") {
          setUnavailableCategoryLabels((current) => {
            const next = new Map(current);
            next.set(
              categoryId,
              selectedCategoryLabel ??
                selectedCategory?.name ??
                (inline ? copy.selectedCategory : "Selected Category"),
            );
            return next;
          });
        }
        if (feedback.field === "accountId" || feedback.field === "categoryId") {
          await refreshReferences();
        }
        if (isCurrent()) setFocusField(feedback.field);
      },
    },
  );

  useEffect(() => {
    if (!create.pending && focusAfterSuccessRef.current) {
      focusAfterSuccessRef.current = false;
      amountRef.current?.focus();
    }
  }, [create.pending]);

  useEffect(() => {
    if (!focusField) return;
    const target =
      focusField === "accountId"
        ? accountRef.current
        : focusField === "categoryId"
          ? categoryRef.current
          : transactionDateRef.current;
    if (!target?.isConnected) return;
    target.focus();
    setFocusField(null);
  }, [accounts, categories, focusField]);

  const serverError = create.error;
  const activeAccounts = accounts.filter(
    (account) =>
      account.status === "active" && !unavailableAccountLabels.has(account.id),
  );
  const activeCategories = categories.filter(
    (category) =>
      category.status === "active" &&
      !unavailableCategoryLabels.has(category.id),
  );
  const formId = inline ? "quick-entry" : `record-${kind}`;
  const kindLabel = kind === "expense" ? "Expense" : "Income";

  const markEdited = create.edited;
  useEffect(() => {
    markEdited();
  }, [inlineDate, kind, markEdited]);

  const clearFieldError = (key: keyof FormErrors) => {
    setErrors((current) => withoutError(current, key));
    create.edited();
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (
      create.pending ||
      submittingRef.current ||
      submitBlocked ||
      create.unresolved ||
      !create.ready
    )
      return;

    const nextErrors: FormErrors = {};
    const trimmedNote = note.trim();
    if (!isStrictlyPositiveDecimal(amount)) {
      nextErrors.amount = inline
        ? copy.validation.positiveAmount
        : "Enter a positive plain decimal amount.";
    } else if (normalizedIntegerDigitCount(amount) > durableIntegerDigitsMax) {
      nextErrors.amount = inline
        ? copy.validation.integerDigits
        : "Amount has too many integer digits.";
    } else if (!selectedCurrency) {
      nextErrors.amount = inline
        ? copy.validation.currencyUnavailable
        : "Amount currency is unavailable for this Account.";
    } else if (
      (amount.split(".")[1]?.length ?? 0) > selectedCurrency.minorUnit
    ) {
      nextErrors.amount = inline
        ? copy.validation.fractionDigits(
            selectedCurrency.code,
            selectedCurrency.minorUnit,
          )
        : selectedCurrency.minorUnit === 0
          ? `${selectedCurrency.code} amounts cannot include fractional digits.`
          : `${selectedCurrency.code} amounts support at most ${selectedCurrency.minorUnit} fractional digits.`;
    }
    if (!selectedAccount || selectedAccount.status !== "active") {
      nextErrors.accountId = inline
        ? copy.validation.activeAccount
        : "Choose an active Account.";
    }
    if (
      categoryId &&
      (!selectedCategory || selectedCategory.status !== "active")
    ) {
      nextErrors.categoryId = inline
        ? copy.validation.activeCategory
        : "Choose an active Category or explicit Uncategorized.";
    }
    if (!FinanceRequestDate.safeParse(effectiveDate).success) {
      nextErrors.transactionDate = inline
        ? copy.validation.validDate
        : "Enter a valid Transaction Date.";
    } else if (
      selectedAccount &&
      effectiveDate < selectedAccount.trackingStartDate
    ) {
      nextErrors.transactionDate = inline
        ? copy.validation.trackingDate
        : "Choose a Transaction Date on or after the Account's Tracking Start Date.";
    }
    if ([...trimmedNote].length > 500) {
      nextErrors.note = inline
        ? copy.validation.noteLength
        : "Note must be 500 characters or fewer.";
    }

    setErrors(nextErrors);
    if (nextErrors.amount) {
      amountRef.current?.focus();
      return;
    }
    if (nextErrors.accountId) {
      accountRef.current?.focus();
      return;
    }
    if (nextErrors.categoryId) {
      categoryRef.current?.focus();
      return;
    }
    if (nextErrors.transactionDate) {
      (inline ? accountRef : transactionDateRef).current?.focus();
      return;
    }
    if (nextErrors.note) {
      (inline ? inlineNoteRef : noteRef).current?.focus();
      return;
    }
    if (!selectedAccount || !selectedCurrency) return;

    const money = {
      amount,
      currency: selectedAccount.currency,
    };
    const data = CreateFinanceTransactionBody.parse({
      accountId: selectedAccount.id,
      categoryAllocations: [
        {
          amount: money,
          categoryId: categoryId || null,
        },
      ],
      economicAmount: money,
      kind,
      note: trimmedNote || null,
      transactionDate: effectiveDate,
    });
    submittingRef.current = true;
    void create
      .submit({
        operation: "createFinanceTransaction",
        targetLedgerId: ledgerId,
        body: data,
        workflow: inline ? "quickEntry" : "transaction",
      })
      .finally(() => {
        submittingRef.current = false;
      });
  };

  const noteField = (
    <Field
      className={inline ? "min-w-40 flex-1 gap-1" : undefined}
      data-invalid={Boolean(errors.note)}
    >
      <FieldLabel htmlFor={`${formId}-note`}>
        {inline ? copy.note : "Note"}
      </FieldLabel>
      {inline ? (
        <Input
          aria-errormessage={errors.note ? `${formId}-note-error` : undefined}
          aria-invalid={Boolean(errors.note)}
          disabled={create.pending}
          id={`${formId}-note`}
          onChange={(event) => {
            setNote(event.target.value);
            clearFieldError("note");
          }}
          placeholder={copy.optional}
          ref={inlineNoteRef}
          value={note}
        />
      ) : (
        <Textarea
          aria-errormessage={errors.note ? `${formId}-note-error` : undefined}
          aria-invalid={Boolean(errors.note)}
          disabled={create.pending}
          id={`${formId}-note`}
          onChange={(event) => {
            setNote(event.target.value);
            clearFieldError("note");
          }}
          placeholder="Optional"
          ref={noteRef}
          rows={3}
          value={note}
        />
      )}
      <FieldError id={`${formId}-note-error`}>{errors.note}</FieldError>
    </Field>
  );

  const actionButtons = (
    <>
      {!inline ? (
        <Button
          disabled={create.pending}
          onClick={() => onOpenChange(false)}
          type="button"
          variant="ghost"
        >
          Cancel
        </Button>
      ) : null}
      {create.unresolved && !create.integrityBlocked && !create.pending ? (
        <Button type="button" variant="outline" onClick={create.startAnother}>
          {inline ? copy.startAnother : "Start a separate Transaction create"}
        </Button>
      ) : null}
      <Button
        disabled={
          create.pending || submitBlocked || create.unresolved || !create.ready
        }
        type="submit"
      >
        {inline
          ? create.pending
            ? copy.recording(kind)
            : copy.record(kind)
          : create.pending
            ? `Recording ${kind}…`
            : `Record ${kind}`}
      </Button>
    </>
  );

  const form = (
    <form
      aria-busy={create.pending}
      aria-describedby={inline ? "quick-entry-effective-date" : undefined}
      aria-label={inline ? copy.title : `Record ${kind}`}
      lang={inline ? locale : undefined}
      className={inline ? "flex flex-col gap-2.5" : "flex flex-col gap-4"}
      noValidate
      onSubmit={handleSubmit}
    >
      {inline ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div aria-label={copy.kind} className="flex gap-2" role="group">
            <Button
              aria-pressed={kind === "expense"}
              disabled={create.pending}
              onClick={() => onOpenChange(false)}
              type="button"
              variant={kind === "expense" ? "default" : "outline"}
            >
              {copy.expense}
            </Button>
            <Button
              aria-pressed={kind === "income"}
              disabled={create.pending}
              onClick={() => onOpenChange(true)}
              type="button"
              variant={kind === "income" ? "default" : "outline"}
            >
              {copy.income}
            </Button>
          </div>
          <p
            className="text-sm text-muted-foreground"
            id="quick-entry-effective-date"
          >
            <span className="sr-only">{copy.effectiveDate}</span>
            <span aria-hidden="true">{copy.dateLabel}</span>
            <time dateTime={effectiveDate}>
              {formatOverviewDateWithoutWeekday(effectiveDate, locale)}
            </time>
          </p>
        </div>
      ) : null}
      <FieldGroup className={inline ? "gap-2.5" : undefined}>
        <Field
          className={inline ? "gap-1" : undefined}
          data-invalid={Boolean(errors.amount)}
        >
          <FieldLabel htmlFor={`${formId}-amount`}>
            {inline ? copy.amount : "Amount"}
          </FieldLabel>
          <Input
            aria-describedby={`${formId}-amount-description${inline ? " quick-entry-effective-date" : ""}`}
            aria-errormessage={
              errors.amount ? `${formId}-amount-error` : undefined
            }
            aria-invalid={Boolean(errors.amount)}
            autoFocus={!inline}
            disabled={create.pending}
            id={`${formId}-amount`}
            inputMode="decimal"
            onChange={(event) => {
              setAmount(event.target.value);
              clearFieldError("amount");
            }}
            ref={amountRef}
            value={amount}
          />
          {selectedAccount ? (
            <FieldDescription
              className={inline ? "text-xs leading-4" : undefined}
              id={`${formId}-amount-description`}
            >
              {inline ? (
                copy.amountCurrency(selectedAccount.currency)
              ) : (
                <>
                  Amount currency: <span>{selectedAccount.currency}</span> from
                  the selected Account.
                </>
              )}
            </FieldDescription>
          ) : (
            <FieldDescription
              className={inline ? "text-xs leading-4" : undefined}
              id={`${formId}-amount-description`}
            >
              {inline
                ? copy.selectCurrencyAccount
                : "Select an Account to establish currency."}
            </FieldDescription>
          )}
          <FieldError id={`${formId}-amount-error`}>{errors.amount}</FieldError>
        </Field>
        <Field
          className={inline ? "gap-1" : undefined}
          data-invalid={Boolean(errors.accountId)}
        >
          <FieldLabel htmlFor={`${formId}-account`}>
            <span lang="en">{glossary.account}</span>
          </FieldLabel>
          <NativeSelect
            aria-describedby={
              inline
                ? `${formId}-references-guidance`
                : `${formId}-account-description`
            }
            aria-errormessage={
              errors.accountId ? `${formId}-account-error` : undefined
            }
            aria-invalid={Boolean(errors.accountId)}
            disabled={create.pending}
            id={`${formId}-account`}
            onChange={(event) => {
              const nextAccountId = event.target.value;
              const nextAccount = activeAccounts.find(
                (account) => account.id === nextAccountId,
              );
              setAccountId(nextAccountId);
              setSelectedAccountIdentity(
                nextAccount
                  ? {
                      id: nextAccount.id,
                      label:
                        accountLabels.get(nextAccount.id) ?? nextAccount.name,
                    }
                  : null,
              );
              clearFieldError("accountId");
              clearFieldError("amount");
              clearFieldError("transactionDate");
            }}
            ref={accountRef}
            value={accountId}
          >
            <NativeSelectOption value="">
              {inline ? copy.selectAccount : "Select an Account"}
            </NativeSelectOption>
            {accountId &&
            !activeAccounts.some((account) => account.id === accountId) ? (
              <NativeSelectOption disabled value={accountId}>
                {inline
                  ? copy.unavailable(
                      selectedAccountLabel ?? copy.selectedAccount,
                    )
                  : `${selectedAccountLabel ?? "Selected Account"} (unavailable)`}
              </NativeSelectOption>
            ) : null}
            {activeAccounts.map((account) => (
              <NativeSelectOption key={account.id} value={account.id}>
                {accountLabels.get(account.id)} · {account.currency}
              </NativeSelectOption>
            ))}
          </NativeSelect>
          {!inline ? (
            <FieldDescription id={`${formId}-account-description`}>
              Only active Accounts can be selected. The selected Account
              supplies currency.
            </FieldDescription>
          ) : null}
          <FieldError id={`${formId}-account-error`}>
            {errors.accountId}
          </FieldError>
        </Field>
        <Field
          className={inline ? "gap-1" : undefined}
          data-invalid={Boolean(errors.categoryId)}
        >
          {inline ? (
            <div className="flex items-baseline justify-between gap-2">
              <FieldLabel htmlFor={`${formId}-category`}>
                <span lang="en">{glossary.category}</span>
              </FieldLabel>
              <span
                aria-hidden="true"
                className="text-xs text-muted-foreground"
              >
                {copy.optional}
              </span>
            </div>
          ) : (
            <FieldLabel htmlFor={`${formId}-category`}>
              <span lang="en">{glossary.category}</span>
            </FieldLabel>
          )}
          <NativeSelect
            aria-describedby={
              inline
                ? `${formId}-references-guidance`
                : `${formId}-category-description`
            }
            aria-errormessage={
              errors.categoryId ? `${formId}-category-error` : undefined
            }
            aria-invalid={Boolean(errors.categoryId)}
            disabled={create.pending}
            id={`${formId}-category`}
            onChange={(event) => {
              const nextCategoryId = event.target.value;
              const nextCategory = activeCategories.find(
                (category) => category.id === nextCategoryId,
              );
              setCategoryId(nextCategoryId);
              setSelectedCategoryIdentity(
                nextCategory
                  ? {
                      id: nextCategory.id,
                      label: categoryWorkflowLabel(
                        nextCategory,
                        categories,
                        inline ? locale : undefined,
                      ),
                    }
                  : null,
              );
              clearFieldError("categoryId");
            }}
            ref={categoryRef}
            value={categoryId}
          >
            <NativeSelectOption value="">
              {inline ? copy.uncategorized : "Uncategorized"}
            </NativeSelectOption>
            {categoryId &&
            !activeCategories.some((category) => category.id === categoryId) ? (
              <NativeSelectOption disabled value={categoryId}>
                {inline
                  ? copy.unavailable(
                      selectedCategoryLabel ?? copy.selectedCategory,
                    )
                  : `${selectedCategoryLabel ?? "Selected Category"} (unavailable)`}
              </NativeSelectOption>
            ) : null}
            {activeCategories.map((category) => (
              <NativeSelectOption key={category.id} value={category.id}>
                {categoryWorkflowLabel(
                  category,
                  categories,
                  inline ? locale : undefined,
                )}
              </NativeSelectOption>
            ))}
          </NativeSelect>
          {!inline ? (
            <FieldDescription id={`${formId}-category-description`}>
              Categories are optional; Uncategorized is a complete allocation.
            </FieldDescription>
          ) : null}
          <FieldError id={`${formId}-category-error`}>
            {errors.categoryId}
          </FieldError>
        </Field>
        {!inline ? (
          <Field data-invalid={Boolean(errors.transactionDate)}>
            <FieldLabel htmlFor={`${formId}-date`}>Transaction date</FieldLabel>
            <Input
              aria-errormessage={
                errors.transactionDate ? `${formId}-date-error` : undefined
              }
              aria-invalid={Boolean(errors.transactionDate)}
              disabled={create.pending}
              id={`${formId}-date`}
              onChange={(event) => {
                setTransactionDate(event.target.value);
                clearFieldError("transactionDate");
              }}
              ref={transactionDateRef}
              type="date"
              value={transactionDate}
            />
            <FieldError id={`${formId}-date-error`}>
              {errors.transactionDate}
            </FieldError>
          </Field>
        ) : errors.transactionDate ? (
          <p className="text-sm text-destructive" role="alert">
            {errors.transactionDate}
          </p>
        ) : null}
        {inline ? (
          <p
            className="text-xs leading-4 text-muted-foreground"
            id={`${formId}-references-guidance`}
          >
            {copy.referencesGuidance}
          </p>
        ) : (
          noteField
        )}
      </FieldGroup>
      {serverError ? (
        <p className="text-sm text-destructive" role="alert">
          {serverError}
        </p>
      ) : null}
      <div
        className={
          inline ? "flex flex-wrap items-end gap-2" : "flex justify-end gap-2"
        }
      >
        {inline ? noteField : null}
        {actionButtons}
      </div>
    </form>
  );

  if (inline) return form;

  return (
    <Dialog
      onOpenChange={(nextOpen) => {
        if (!nextOpen && create.pending) return;
        onOpenChange(nextOpen);
      }}
      open={open}
    >
      <DialogContent
        aria-busy={create.pending}
        className="max-h-[calc(100svh-2rem)] overflow-y-auto sm:max-w-md"
        finalFocus={false}
        showCloseButton={!create.pending}
      >
        <DialogHeader>
          <DialogTitle>Record {kind}</DialogTitle>
          <DialogDescription>
            Record a complete {kindLabel} in this Ledger. The selected Account
            supplies currency, and the Transaction Date may be in the future.
          </DialogDescription>
        </DialogHeader>
        {dependencyRecovery}
        {form}
      </DialogContent>
    </Dialog>
  );
}
