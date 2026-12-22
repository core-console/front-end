import type { ReactNode, Ref } from "react";

import {
  balanceAdjustmentNatureText,
  type BalanceAdjustmentConflictCode,
} from "@/components/finance/balance-adjustment-dialog-shared";
import type { BalanceAdjustmentContextResponseOutput } from "@/api/generated/schemas";
import { formatFinanceMoney } from "@/components/finance/finance-money";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { DialogFooter } from "@/components/ui/dialog";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { localizeTerms, messages, type LocalizedMessage } from "@/lib/i18n";

const sharedCopy = messages.finance.transactions.balanceAdjustment.shared;
const conflictCopy = messages.finance.transactions.balanceAdjustment.conflicts;

type AdjustmentInputFieldProps = {
  description: LocalizedMessage;
  disabled: boolean;
  error: LocalizedMessage | undefined;
  id: string;
  label: LocalizedMessage;
  onChange: (value: string) => void;
  value: string;
};

export function BalanceAdjustmentConflictAlert({
  descriptionClassName,
  review,
}: {
  descriptionClassName?: string;
  review: {
    code: BalanceAdjustmentConflictCode;
    current: BalanceAdjustmentContextResponseOutput;
    previous: BalanceAdjustmentContextResponseOutput;
  };
}) {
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
      <AlertDescription className={descriptionClassName}>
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
                balanceAdjustmentNatureText(review.previous.accountNature),
                balanceAdjustmentNatureText(review.current.accountNature),
              ),
            )}
          </p>
        ) : null}
        <p>{localizeTerms(conflictCopy.reviewGuidance)}</p>
      </AlertDescription>
    </Alert>
  );
}

export function BalanceAdjustmentCurrencyDriftAlert({
  currencyDrift,
  disabled,
  onConfirm,
}: {
  currencyDrift: { currency: string; previousCurrency: string };
  disabled: boolean;
  onConfirm: () => void;
}) {
  return (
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
          disabled={disabled}
          onClick={onConfirm}
          size="sm"
          type="button"
          variant="outline"
        >
          {localizeTerms(sharedCopy.confirmAccountCurrency)}
        </Button>
      </AlertDescription>
    </Alert>
  );
}

export function BalanceAdjustmentContextMismatchAlert({
  disabled,
  onRetry,
  retrying,
  retryLabel,
  retryingLabel,
}: {
  disabled: boolean;
  onRetry: () => void;
  retrying: boolean;
  retryLabel: LocalizedMessage;
  retryingLabel: LocalizedMessage;
}) {
  return (
    <Alert variant="destructive">
      <AlertTitle>
        {localizeTerms(sharedCopy.contextCurrencyMismatchTitle)}
      </AlertTitle>
      <AlertDescription>
        <p>{localizeTerms(sharedCopy.contextCurrencyMismatchDescription)}</p>
        <Button
          className="mt-2"
          disabled={disabled}
          focusableWhenDisabled
          onClick={onRetry}
          size="sm"
          type="button"
          variant="outline"
        >
          {localizeTerms(retrying ? retryingLabel : retryLabel)}
        </Button>
      </AlertDescription>
    </Alert>
  );
}

export function BalanceAdjustmentAccountField({
  autoFocus,
  children,
  description,
  error,
  fieldDisabled,
  id,
  label,
  onChange,
  selectDisabled,
  selectRef,
  value,
}: {
  autoFocus?: boolean;
  children: ReactNode;
  description: LocalizedMessage;
  error: LocalizedMessage | undefined;
  fieldDisabled: boolean;
  id: string;
  label: LocalizedMessage;
  onChange: (value: string) => void;
  selectDisabled: boolean;
  selectRef: Ref<HTMLSelectElement>;
  value: string;
}) {
  const descriptionId = `${id}-description`;
  const errorId = `${id}-error`;

  return (
    <Field data-disabled={fieldDisabled} data-invalid={Boolean(error)}>
      <FieldLabel htmlFor={id}>{localizeTerms(label)}</FieldLabel>
      <NativeSelect
        aria-describedby={descriptionId}
        aria-errormessage={error ? errorId : undefined}
        aria-invalid={Boolean(error)}
        autoFocus={autoFocus}
        disabled={selectDisabled}
        id={id}
        onChange={(event) => onChange(event.target.value)}
        ref={selectRef}
        value={value}
      >
        {children}
      </NativeSelect>
      <FieldDescription id={descriptionId}>
        {localizeTerms(description)}
      </FieldDescription>
      <FieldError id={errorId}>
        {error ? localizeTerms(error) : null}
      </FieldError>
    </Field>
  );
}

export function BalanceAdjustmentDateField({
  description,
  disabled,
  error,
  id,
  inputRef,
  label,
  onChange,
  value,
}: AdjustmentInputFieldProps & {
  inputRef: Ref<HTMLInputElement>;
}) {
  const descriptionId = `${id}-description`;
  const errorId = `${id}-error`;

  return (
    <Field data-disabled={disabled} data-invalid={Boolean(error)}>
      <FieldLabel htmlFor={id}>{localizeTerms(label)}</FieldLabel>
      <Input
        aria-describedby={descriptionId}
        aria-errormessage={error ? errorId : undefined}
        aria-invalid={Boolean(error)}
        disabled={disabled}
        id={id}
        onChange={(event) => onChange(event.target.value)}
        ref={inputRef}
        type="date"
        value={value}
      />
      <FieldDescription id={descriptionId}>
        {localizeTerms(description)}
      </FieldDescription>
      <FieldError id={errorId}>
        {error ? localizeTerms(error) : null}
      </FieldError>
    </Field>
  );
}

export function BalanceAdjustmentTargetField({
  description,
  disabled,
  error,
  id,
  inputRef,
  label,
  onChange,
  value,
}: AdjustmentInputFieldProps & {
  inputRef: Ref<HTMLInputElement>;
}) {
  const descriptionId = `${id}-description`;
  const errorId = `${id}-error`;

  return (
    <Field data-disabled={disabled} data-invalid={Boolean(error)}>
      <FieldLabel htmlFor={id}>{localizeTerms(label)}</FieldLabel>
      <Input
        aria-describedby={descriptionId}
        aria-errormessage={error ? errorId : undefined}
        aria-invalid={Boolean(error)}
        disabled={disabled}
        id={id}
        inputMode="decimal"
        onChange={(event) => onChange(event.target.value)}
        ref={inputRef}
        value={value}
      />
      <FieldDescription id={descriptionId}>
        {localizeTerms(description)}
      </FieldDescription>
      <FieldError id={errorId}>
        {error ? localizeTerms(error) : null}
      </FieldError>
    </Field>
  );
}

export function BalanceAdjustmentNoteField({
  description,
  disabled,
  error,
  id,
  label,
  onChange,
  textareaRef,
  value,
}: AdjustmentInputFieldProps & {
  textareaRef: Ref<HTMLTextAreaElement>;
}) {
  const descriptionId = `${id}-description`;
  const errorId = `${id}-error`;

  return (
    <Field data-disabled={disabled} data-invalid={Boolean(error)}>
      <FieldLabel htmlFor={id}>{localizeTerms(label)}</FieldLabel>
      <Textarea
        aria-describedby={descriptionId}
        aria-errormessage={error ? errorId : undefined}
        aria-invalid={Boolean(error)}
        disabled={disabled}
        id={id}
        onChange={(event) => onChange(event.target.value)}
        ref={textareaRef}
        rows={3}
        value={value}
      />
      <FieldDescription id={descriptionId}>
        {localizeTerms(description)}
      </FieldDescription>
      <FieldError id={errorId}>
        {error ? localizeTerms(error) : null}
      </FieldError>
    </Field>
  );
}

export function BalanceAdjustmentDialogFooter({
  cancelDisabled,
  cancelLabel,
  onCancel,
  submitDisabled,
  submitLabel,
}: {
  cancelDisabled: boolean;
  cancelLabel: LocalizedMessage;
  onCancel: () => void;
  submitDisabled: boolean;
  submitLabel: LocalizedMessage;
}) {
  return (
    <DialogFooter>
      <Button
        disabled={cancelDisabled}
        onClick={onCancel}
        type="button"
        variant="outline"
      >
        {localizeTerms(cancelLabel)}
      </Button>
      <Button disabled={submitDisabled} type="submit">
        {localizeTerms(submitLabel)}
      </Button>
    </DialogFooter>
  );
}
