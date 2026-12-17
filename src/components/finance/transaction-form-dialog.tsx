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
import {
  buildWorkflowReferenceLabels,
  unavailableWorkflowReferenceLabel,
} from "@/components/finance/transaction-form-identity";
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
import {
  glossary,
  locale,
  localizeTerms,
  localizeTermsText,
  messages,
  type LocalizedMessage,
} from "@/lib/i18n";

const copy = messages.finance.quickEntry;
const createCopy = messages.finance.transactions.recording.create;
const formValidationCopy = messages.finance.transactions.formValidation;

type OrdinaryTransactionKind = "expense" | "income";
type FormErrors = Partial<
  Record<
    "accountId" | "amount" | "categoryId" | "note" | "transactionDate",
    LocalizedMessage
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
  const validationCopy = inline ? copy.validation : formValidationCopy;
  const accountLabels = buildAccountWorkflowLabels(
    accounts,
    inline ? locale : undefined,
  );
  const accountResourceLabels = buildWorkflowReferenceLabels(
    accounts,
    "Account",
  );
  const categoryResourceLabels = buildWorkflowReferenceLabels(
    categories,
    "Category",
  );
  const accountLabel = (account: AccountResponse) =>
    inline
      ? (accountLabels.get(account.id) ?? account.name)
      : accountResourceLabels.text(account);
  const categoryLabel = (category: CategoryResponse) =>
    inline
      ? categoryWorkflowLabel(category, categories, locale)
      : categoryResourceLabels.text(category);
  const unavailableOptionLabel = (
    label: string,
    id: string,
    resource: "Account" | "Category",
  ) =>
    inline
      ? copy.unavailable(label)
      : unavailableWorkflowReferenceLabel(label, resource, id);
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
            label: accountLabel(initialAccount),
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
      ? accountLabel(selectedAccount)
      : unavailableAccountLabels.get(accountId));
  const selectedCategoryLabel =
    (selectedCategoryIdentity?.id === categoryId
      ? selectedCategoryIdentity.label
      : undefined) ??
    (selectedCategory
      ? categoryLabel(selectedCategory)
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
          validationCopy.failed,
          {
            locale,
            ...(inline ? {} : { scope: "ordinary" as const }),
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
                localizeTermsText(createCopy.selectedAccount),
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
                localizeTermsText(createCopy.selectedCategory),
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
      nextErrors.amount = validationCopy.positiveAmount;
    } else if (normalizedIntegerDigitCount(amount) > durableIntegerDigitsMax) {
      nextErrors.amount = validationCopy.integerDigits;
    } else if (!selectedCurrency) {
      nextErrors.amount = validationCopy.currencyUnavailable;
    } else if (
      (amount.split(".")[1]?.length ?? 0) > selectedCurrency.minorUnit
    ) {
      nextErrors.amount = validationCopy.fractionDigits(
        selectedCurrency.code,
        selectedCurrency.minorUnit,
      );
    }
    if (
      !selectedAccount ||
      selectedAccount.status !== "active" ||
      !activeAccounts.some((account) => account.id === accountId)
    ) {
      nextErrors.accountId = validationCopy.activeAccount;
    }
    if (
      categoryId &&
      (!selectedCategory ||
        selectedCategory.status !== "active" ||
        !activeCategories.some((category) => category.id === categoryId))
    ) {
      nextErrors.categoryId = validationCopy.activeCategory;
    }
    if (!FinanceRequestDate.safeParse(effectiveDate).success) {
      nextErrors.transactionDate = validationCopy.validDate;
    } else if (
      selectedAccount &&
      effectiveDate < selectedAccount.trackingStartDate
    ) {
      nextErrors.transactionDate = validationCopy.trackingDate;
    }
    if ([...trimmedNote].length > 500) {
      nextErrors.note = validationCopy.noteLength;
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

  const errorNode = (message: LocalizedMessage | undefined) =>
    message
      ? inline && typeof message === "string"
        ? message
        : localizeTerms(message)
      : "";

  const noteField = (
    <Field
      className={inline ? "min-w-40 flex-1 gap-1" : undefined}
      data-invalid={Boolean(errors.note)}
    >
      <FieldLabel htmlFor={`${formId}-note`}>
        {inline ? copy.note : createCopy.note}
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
          placeholder={createCopy.optional}
          ref={noteRef}
          rows={3}
          value={note}
        />
      )}
      <FieldError id={`${formId}-note-error`}>
        {errorNode(errors.note)}
      </FieldError>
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
          {createCopy.cancel}
        </Button>
      ) : null}
      {create.unresolved &&
      !create.integrityBlocked &&
      !create.resourceRefreshFailed &&
      !create.pending ? (
        <Button type="button" variant="outline" onClick={create.startAnother}>
          {copy.startAnother}
        </Button>
      ) : null}
      <Button
        disabled={
          create.pending || submitBlocked || create.unresolved || !create.ready
        }
        type="submit"
      >
        {create.pending ? copy.recording(kind) : copy.record(kind)}
      </Button>
    </>
  );

  const form = (
    <form
      aria-busy={create.pending}
      aria-describedby={inline ? "quick-entry-effective-date" : undefined}
      aria-label={inline ? copy.title : createCopy.title(kind)}
      lang={locale}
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
            {inline ? copy.amount : createCopy.amount}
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
              {inline
                ? copy.amountCurrency(selectedAccount.currency)
                : localizeTerms(
                    createCopy.amountCurrency(selectedAccount.currency),
                  )}
            </FieldDescription>
          ) : (
            <FieldDescription
              className={inline ? "text-xs leading-4" : undefined}
              id={`${formId}-amount-description`}
            >
              {inline
                ? copy.selectCurrencyAccount
                : localizeTerms(createCopy.selectCurrencyAccount)}
            </FieldDescription>
          )}
          <FieldError id={`${formId}-amount-error`}>
            {errorNode(errors.amount)}
          </FieldError>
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
                      label: accountLabel(nextAccount),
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
              {inline
                ? copy.selectAccount
                : localizeTermsText(createCopy.selectAccount)}
            </NativeSelectOption>
            {accountId &&
            !activeAccounts.some((account) => account.id === accountId) ? (
              <NativeSelectOption disabled value={accountId}>
                {unavailableOptionLabel(
                  selectedAccount
                    ? accountLabel(selectedAccount)
                    : (selectedAccountLabel ??
                        localizeTermsText(createCopy.selectedAccount)),
                  accountId,
                  "Account",
                )}
              </NativeSelectOption>
            ) : null}
            {activeAccounts.map((account) => (
              <NativeSelectOption key={account.id} value={account.id}>
                {accountLabel(account)} · {account.currency}
              </NativeSelectOption>
            ))}
          </NativeSelect>
          {!inline ? (
            <FieldDescription id={`${formId}-account-description`}>
              {localizeTerms(createCopy.accountDescription)}
            </FieldDescription>
          ) : null}
          <FieldError id={`${formId}-account-error`}>
            {errorNode(errors.accountId)}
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
                      label: categoryLabel(nextCategory),
                    }
                  : null,
              );
              clearFieldError("categoryId");
            }}
            ref={categoryRef}
            value={categoryId}
          >
            <NativeSelectOption value="">
              {inline ? copy.uncategorized : createCopy.uncategorized}
            </NativeSelectOption>
            {categoryId &&
            !activeCategories.some((category) => category.id === categoryId) ? (
              <NativeSelectOption disabled value={categoryId}>
                {unavailableOptionLabel(
                  selectedCategory
                    ? categoryLabel(selectedCategory)
                    : (selectedCategoryLabel ??
                        localizeTermsText(createCopy.selectedCategory)),
                  categoryId,
                  "Category",
                )}
              </NativeSelectOption>
            ) : null}
            {activeCategories.map((category) => (
              <NativeSelectOption key={category.id} value={category.id}>
                {categoryLabel(category)}
              </NativeSelectOption>
            ))}
          </NativeSelect>
          {!inline ? (
            <FieldDescription id={`${formId}-category-description`}>
              {localizeTerms(createCopy.categoryDescription)}
            </FieldDescription>
          ) : null}
          <FieldError id={`${formId}-category-error`}>
            {errorNode(errors.categoryId)}
          </FieldError>
        </Field>
        {!inline ? (
          <Field data-invalid={Boolean(errors.transactionDate)}>
            <FieldLabel htmlFor={`${formId}-date`}>
              {localizeTerms(createCopy.date)}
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
                clearFieldError("transactionDate");
              }}
              ref={transactionDateRef}
              type="date"
              value={transactionDate}
            />
            <FieldError id={`${formId}-date-error`}>
              {errorNode(errors.transactionDate)}
            </FieldError>
          </Field>
        ) : errors.transactionDate ? (
          <p className="text-sm text-destructive" role="alert">
            {errorNode(errors.transactionDate)}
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
          {localizeTerms(serverError)}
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
        closeLabel={createCopy.close}
        finalFocus={false}
        lang={locale}
        showCloseButton={!create.pending}
      >
        <DialogHeader>
          <DialogTitle>{createCopy.title(kind)}</DialogTitle>
          <DialogDescription>
            {localizeTerms(createCopy.description(kind))}
          </DialogDescription>
        </DialogHeader>
        {dependencyRecovery}
        {form}
      </DialogContent>
    </Dialog>
  );
}
