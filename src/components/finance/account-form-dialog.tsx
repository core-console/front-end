import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type FormEvent } from "react";

import {
  getListFinanceAccountsQueryKey,
  useUpdateFinanceAccount,
} from "@/api/generated/core-console";
import {
  AccountResponse,
  CreateFinanceAccountBody,
  FinanceRequestDate,
  UpdateAccountRequest,
  type AccountResponse as Account,
  type CurrencyResponse,
} from "@/api/generated/schemas";
import {
  accountIdentityFor,
  type AccountIdentity,
} from "@/components/finance/account-identity";
import { reconcileAccountList } from "@/components/finance/account-list-cache";
import {
  accountProblemSubject,
  getAccountProblemFeedback,
} from "@/components/finance/account-problem";
import { signedDecimalPattern } from "@/components/finance/finance-validation";
import { formatFinanceMoney } from "@/components/finance/finance-money";
import { localFinanceDate } from "@/components/finance/overview-date";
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
  locale,
  localizeTerms,
  localizeTermsText,
  messages,
  type LocalizedMessage,
} from "@/lib/i18n";
import { useFinanceCreate } from "./use-finance-create";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";

type AccountFormDialogProps = {
  account?: Account;
  currencies: CurrencyResponse[];
  finalFocus?: () => HTMLElement | null;
  identity?: AccountIdentity;
  ledgerId: string;
  onOpenChange: (open: boolean) => void;
  onSaved: (account: Account) => void;
  open: boolean;
};

type FormErrors = Partial<
  Record<"name" | "openingBalance" | "trackingStartDate", LocalizedMessage>
>;

const CreateAccountRequestWithoutName = CreateFinanceAccountBody.omit({
  name: true,
});
const UpdateAccountRequestWithoutName = UpdateAccountRequest.omit({
  name: true,
});

const accountsCopy = messages.finance.accounts;
const fieldsCopy = accountsCopy.fields;
const createCopy = accountsCopy.createDialog;
const editCopy = accountsCopy.editDialog;
const validationCopy = accountsCopy.validation;

function withoutError(errors: FormErrors, key: keyof FormErrors) {
  const nextErrors = { ...errors };
  delete nextErrors[key];
  return nextErrors;
}

const zeroAmount = "0";

export function AccountFormDialog({
  account,
  currencies,
  finalFocus,
  identity,
  ledgerId,
  onOpenChange,
  onSaved,
  open,
}: AccountFormDialogProps) {
  const queryClient = useQueryClient();
  const initialCurrency = currencies[0]!;
  const [name, setName] = useState(account?.name ?? "");
  const [nature, setNature] = useState<Account["nature"]>(
    account?.nature ?? "asset",
  );
  const [currencyCode, setCurrencyCode] = useState(
    account?.currency ?? initialCurrency.code,
  );
  const [openingBalance, setOpeningBalance] = useState(
    account?.openingBalance.amount ?? zeroAmount,
  );
  const [trackingStartDate, setTrackingStartDate] = useState(
    account?.trackingStartDate ?? localFinanceDate,
  );
  const [errors, setErrors] = useState<FormErrors>({});
  const nameRef = useRef<HTMLInputElement>(null);
  const openingBalanceRef = useRef<HTMLInputElement>(null);
  const trackingStartRef = useRef<HTMLInputElement>(null);
  const submitRef = useRef<HTMLButtonElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const editIdentity = account
    ? (identity ?? accountIdentityFor([account], account))
    : undefined;
  const problemSubject = accountProblemSubject(
    account ?? { id: "", name: "" },
    { ambiguous: editIdentity?.ambiguous ?? false },
  );

  const finish = async (response: { data: unknown }) => {
    const savedAccount = AccountResponse.parse(response.data);
    reconcileAccountList(queryClient, ledgerId, savedAccount);
    onSaved(savedAccount);
    onOpenChange(false);
    await queryClient.invalidateQueries({
      queryKey: getListFinanceAccountsQueryKey(ledgerId),
    });
  };
  const create = useFinanceCreate(
    (result) => {
      if (!result.account) return;
      onSaved(result.account);
      onOpenChange(false);
    },
    ledgerId,
    open && !account,
  );
  const updateMutation = useUpdateFinanceAccount({
    mutation: {
      onError: (error) => {
        const feedback = getAccountProblemFeedback(
          error,
          "update",
          problemSubject,
        );
        if (feedback.field !== "trackingStartDate") return;
        setErrors((current) => ({
          ...current,
          trackingStartDate: feedback.message,
        }));
        queueMicrotask(() => trackingStartRef.current?.focus());
      },
      onSuccess: finish,
    },
  });
  const mutation = updateMutation;
  const pending = account ? mutation.isPending : create.pending;
  const updateProblem =
    account && mutation.isError
      ? getAccountProblemFeedback(mutation.error, "update", problemSubject)
      : null;
  const createProblem: LocalizedMessage | null =
    !account && create.error
      ? create.succeeded
        ? createCopy.refreshFailed
        : create.rejected
          ? createCopy.rejected
          : create.notAdmitted
            ? createCopy.notAdmitted
            : create.unresolved
              ? createCopy.unknown
              : createCopy.failed
      : null;
  const serverError: LocalizedMessage | null = !account
    ? createProblem
    : updateProblem?.field
      ? null
      : (updateProblem?.message ?? null);
  const serverErrorKey = serverError ? localizeTermsText(serverError) : null;
  const resetUpdateMutation = updateMutation.reset;

  useEffect(() => {
    if (!serverErrorKey || pending) return;
    const active = document.activeElement;
    if (
      active instanceof HTMLElement &&
      active !== document.body &&
      active.closest('[role="dialog"],[role="alertdialog"]')
    )
      return;
    const target = submitRef.current?.disabled
      ? cancelRef.current
      : submitRef.current;
    target?.focus();
  }, [pending, serverErrorKey]);

  useEffect(() => {
    if (!open) return;
    setName(account?.name ?? "");
    setNature(account?.nature ?? "asset");
    setCurrencyCode(account?.currency ?? initialCurrency.code);
    setOpeningBalance(account?.openingBalance.amount ?? zeroAmount);
    setTrackingStartDate(account?.trackingStartDate ?? localFinanceDate());
    setErrors({});
    resetUpdateMutation();
  }, [account, initialCurrency.code, open, resetUpdateMutation]);

  const selectedCurrency =
    currencies.find((currency) => currency.code === currencyCode) ??
    initialCurrency;
  const formId = account ? "edit-account" : "create-account";
  const dialogTitle = account
    ? localizeTerms(
        editCopy.title(
          account.name,
          editIdentity?.ambiguous ? editIdentity.shortId : undefined,
        ),
      )
    : localizeTerms(createCopy.title);
  const dialogDescription = account
    ? localizeTerms(
        editCopy.description(
          account.name,
          editIdentity?.ambiguous ? account.id : undefined,
        ),
      )
    : localizeTerms(createCopy.description);

  const clearFieldError = (key: keyof FormErrors) => {
    create.edited();
    setErrors((current) => withoutError(current, key));
    if (mutation.isError) mutation.reset();
  };

  const handleCurrencyChange = (nextCode: CurrencyResponse["code"]) => {
    create.edited();
    const nextCurrency = currencies.find(
      (currency) => currency.code === nextCode,
    );
    if (!nextCurrency) return;
    if (openingBalance === zeroAmount) {
      setOpeningBalance(zeroAmount);
    }
    setCurrencyCode(nextCode);
    setErrors((current) => withoutError(current, "openingBalance"));
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const normalizedName = name.trim();
    const fractionLength = openingBalance.split(".")[1]?.length ?? 0;
    const nextErrors: FormErrors = {};
    if (!normalizedName) {
      nextErrors.name = validationCopy.nameRequired;
    } else if ([...normalizedName].length > 100) {
      nextErrors.name = validationCopy.nameTooLong;
    }
    if (!signedDecimalPattern.test(openingBalance)) {
      nextErrors.openingBalance = validationCopy.decimal;
    } else if (fractionLength > selectedCurrency.minorUnit) {
      nextErrors.openingBalance =
        selectedCurrency.minorUnit === 0
          ? validationCopy.fractionZero(currencyCode)
          : validationCopy.fractionMax(
              currencyCode,
              selectedCurrency.minorUnit,
            );
    }
    if (!FinanceRequestDate.safeParse(trackingStartDate).success) {
      nextErrors.trackingStartDate = validationCopy.trackingDate;
    }

    setErrors(nextErrors);
    if (nextErrors.name) {
      nameRef.current?.focus();
      return;
    }
    if (nextErrors.openingBalance) {
      openingBalanceRef.current?.focus();
      return;
    }
    if (nextErrors.trackingStartDate) {
      trackingStartRef.current?.focus();
      return;
    }

    if (account) {
      updateMutation.mutate({
        accountId: account.id,
        data: {
          ...UpdateAccountRequestWithoutName.parse({
            openingBalance: { amount: openingBalance, currency: currencyCode },
            trackingStartDate,
          }),
          name: normalizedName,
        } satisfies UpdateAccountRequest,
        ledgerId,
      });
    } else {
      void create.submit({
        operation: "createFinanceAccount",
        targetLedgerId: ledgerId,
        workflow: "account",
        body: {
          ...CreateAccountRequestWithoutName.parse({
            currency: currencyCode,
            nature,
            openingBalance: { amount: openingBalance, currency: currencyCode },
            trackingStartDate,
          }),
          name: normalizedName,
        },
      });
    }
  };

  return (
    <Dialog onOpenChange={onOpenChange} open={open}>
      <DialogContent
        className="max-h-[calc(100svh-2rem)] overflow-x-hidden overflow-y-auto sm:max-w-md"
        closeLabel={localizeTermsText(accountsCopy.close)}
        finalFocus={finalFocus}
        lang={locale}
      >
        <DialogHeader className="min-w-0 pr-8">
          <DialogTitle
            title={
              account
                ? localizeTermsText(accountsCopy.identityId(account.id))
                : undefined
            }
          >
            {dialogTitle}
          </DialogTitle>
          <DialogDescription>{dialogDescription}</DialogDescription>
        </DialogHeader>
        <form
          className="flex min-w-0 flex-col gap-4"
          noValidate
          onSubmit={handleSubmit}
        >
          <FieldGroup>
            <Field data-invalid={Boolean(errors.name)}>
              <FieldLabel htmlFor={`${formId}-name`}>
                {localizeTerms(fieldsCopy.name)}
              </FieldLabel>
              <Input
                aria-describedby={
                  errors.name ? `${formId}-name-error` : undefined
                }
                aria-errormessage={
                  errors.name ? `${formId}-name-error` : undefined
                }
                aria-invalid={Boolean(errors.name)}
                autoFocus
                id={`${formId}-name`}
                onChange={(event) => {
                  setName(event.target.value);
                  clearFieldError("name");
                }}
                ref={nameRef}
                value={name}
              />
              {errors.name ? (
                <FieldError id={`${formId}-name-error`}>
                  {localizeTerms(errors.name)}
                </FieldError>
              ) : null}
            </Field>

            {account ? (
              <dl className="grid min-w-0 grid-cols-3 gap-3 rounded-lg border border-border bg-muted/40 p-3">
                <div className="flex min-w-0 flex-col gap-1">
                  <dt className="text-xs text-muted-foreground">
                    {localizeTerms(fieldsCopy.nature)}
                  </dt>
                  <dd className="min-w-0 text-sm font-medium [overflow-wrap:anywhere]">
                    {account.nature === "asset"
                      ? fieldsCopy.asset
                      : fieldsCopy.liability}
                  </dd>
                </div>
                <div className="flex min-w-0 flex-col gap-1">
                  <dt className="text-xs text-muted-foreground">
                    {localizeTerms(fieldsCopy.currency)}
                  </dt>
                  <dd className="min-w-0 text-sm font-medium [overflow-wrap:anywhere]">
                    <span lang="en">{account.currency}</span>
                  </dd>
                </div>
                <div className="flex min-w-0 flex-col gap-1">
                  <dt className="text-xs text-muted-foreground">
                    {localizeTerms(fieldsCopy.currentBalance)}
                  </dt>
                  <dd className="min-w-0 text-sm font-medium [overflow-wrap:anywhere] tabular-nums">
                    {formatFinanceMoney(account.currentBalance)}
                  </dd>
                </div>
              </dl>
            ) : (
              <>
                <Field>
                  <FieldLabel htmlFor="create-account-nature">
                    {localizeTerms(fieldsCopy.nature)}
                  </FieldLabel>
                  <NativeSelect
                    id="create-account-nature"
                    onChange={(event) => {
                      create.edited();
                      setNature(event.target.value as Account["nature"]);
                    }}
                    value={nature}
                  >
                    <NativeSelectOption value="asset">
                      {fieldsCopy.asset}
                    </NativeSelectOption>
                    <NativeSelectOption value="liability">
                      {fieldsCopy.liability}
                    </NativeSelectOption>
                  </NativeSelect>
                </Field>
                <Field>
                  <FieldLabel htmlFor="create-account-currency">
                    {localizeTerms(fieldsCopy.currency)}
                  </FieldLabel>
                  <NativeSelect
                    id="create-account-currency"
                    onChange={(event) =>
                      handleCurrencyChange(
                        event.target.value as CurrencyResponse["code"],
                      )
                    }
                    value={currencyCode}
                  >
                    {currencies.map((currency) => (
                      <NativeSelectOption
                        key={currency.code}
                        value={currency.code}
                      >
                        {currency.code}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                </Field>
              </>
            )}

            <Field data-invalid={Boolean(errors.openingBalance)}>
              <FieldLabel htmlFor={`${formId}-opening-balance`}>
                {localizeTerms(fieldsCopy.openingBalance)}
              </FieldLabel>
              <Input
                aria-describedby={
                  errors.openingBalance
                    ? `${formId}-opening-description ${formId}-opening-error`
                    : `${formId}-opening-description`
                }
                aria-errormessage={
                  errors.openingBalance ? `${formId}-opening-error` : undefined
                }
                aria-invalid={Boolean(errors.openingBalance)}
                id={`${formId}-opening-balance`}
                inputMode="decimal"
                onChange={(event) => {
                  setOpeningBalance(event.target.value);
                  clearFieldError("openingBalance");
                }}
                ref={openingBalanceRef}
                value={openingBalance}
              />
              <FieldDescription id={`${formId}-opening-description`}>
                {localizeTerms(fieldsCopy.openingBalanceHint(currencyCode))}
              </FieldDescription>
              {errors.openingBalance ? (
                <FieldError id={`${formId}-opening-error`}>
                  {localizeTerms(errors.openingBalance)}
                </FieldError>
              ) : null}
            </Field>
            <Field data-invalid={Boolean(errors.trackingStartDate)}>
              <FieldLabel htmlFor={`${formId}-tracking-start`}>
                {localizeTerms(fieldsCopy.trackingStartDate)}
              </FieldLabel>
              <Input
                aria-describedby={
                  errors.trackingStartDate
                    ? `${formId}-tracking-start-error`
                    : undefined
                }
                aria-errormessage={
                  errors.trackingStartDate
                    ? `${formId}-tracking-start-error`
                    : undefined
                }
                aria-invalid={Boolean(errors.trackingStartDate)}
                id={`${formId}-tracking-start`}
                onChange={(event) => {
                  setTrackingStartDate(event.target.value);
                  clearFieldError("trackingStartDate");
                }}
                ref={trackingStartRef}
                type="date"
                value={trackingStartDate}
              />
              {errors.trackingStartDate ? (
                <FieldError id={`${formId}-tracking-start-error`}>
                  {localizeTerms(errors.trackingStartDate)}
                </FieldError>
              ) : null}
            </Field>
          </FieldGroup>
          {serverError ? (
            <p
              className="text-sm [overflow-wrap:anywhere] text-destructive"
              role="alert"
            >
              {localizeTerms(serverError)}
            </p>
          ) : null}
          {!account &&
          create.unresolved &&
          !create.integrityBlocked &&
          !pending ? (
            <Button
              type="button"
              variant="outline"
              onClick={create.startAnother}
            >
              {localizeTerms(createCopy.startAnother)}
            </Button>
          ) : null}
          <DialogFooter>
            <Button
              disabled={pending}
              onClick={() => onOpenChange(false)}
              ref={cancelRef}
              type="button"
              variant="outline"
            >
              {accountsCopy.cancel}
            </Button>
            <Button
              disabled={
                pending || (!account && (create.unresolved || !create.ready))
              }
              ref={submitRef}
              type="submit"
            >
              {localizeTerms(
                pending
                  ? account
                    ? editCopy.submitting
                    : createCopy.submitting
                  : account
                    ? editCopy.submit
                    : createCopy.submit,
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
