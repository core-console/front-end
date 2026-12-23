import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type FormEvent } from "react";

import {
  getListFinanceAccountsQueryKey,
  useUpdateFinanceAccount,
} from "@/api/generated/core-console";
import {
  AccountResponse,
  CorrectAccountSemanticsRequest,
  type AccountResponse as Account,
  type CurrencyResponse,
} from "@/api/generated/schemas";
import type { AccountIdentity } from "@/components/finance/account-identity";
import {
  reconcileAccountList,
  removeAccountFromList,
} from "@/components/finance/account-list-cache";
import {
  accountProblemSubject,
  getAccountProblemFeedback,
} from "@/components/finance/account-problem";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import {
  locale,
  localizeTerms,
  localizeTermsText,
  messages,
  type LocalizedMessage,
} from "@/lib/i18n";

type AccountSemanticsDialogProps = {
  account: Account;
  identity: AccountIdentity;
  currencies: CurrencyResponse[];
  ledgerId: string;
  onOpenChange: (open: boolean) => void;
  onSaved: (account: Account) => void;
  onUnavailable: (message: LocalizedMessage) => void;
  open: boolean;
};

const accountsCopy = messages.finance.accounts;
const correctCopy = accountsCopy.correctDialog;
const fieldsCopy = accountsCopy.fields;

export function AccountSemanticsDialog({
  account,
  identity,
  currencies,
  ledgerId,
  onOpenChange,
  onSaved,
  onUnavailable,
  open,
}: AccountSemanticsDialogProps) {
  const queryClient = useQueryClient();
  const [nature, setNature] = useState(account.nature);
  const [currencyCode, setCurrencyCode] = useState(account.currency);
  const submitRef = useRef<HTMLButtonElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const problemSubject = accountProblemSubject(account, identity);
  const natureLabel = (value: Account["nature"]) =>
    localizeTerms(value === "asset" ? fieldsCopy.asset : fieldsCopy.liability);
  const mutation = useUpdateFinanceAccount({
    mutation: {
      onError: (error) => {
        const problem = getAccountProblemFeedback(
          error,
          "correct",
          problemSubject,
        );
        if (problem.kind !== "accountNotFound") return;
        removeAccountFromList(queryClient, ledgerId, account.id);
        onUnavailable(problem.message);
        onOpenChange(false);
        void queryClient.invalidateQueries({
          queryKey: getListFinanceAccountsQueryKey(ledgerId),
        });
      },
      onSuccess: (response) => {
        const corrected = AccountResponse.parse(response.data);
        reconcileAccountList(queryClient, ledgerId, corrected);
        onSaved(corrected);
        onOpenChange(false);
        void queryClient.invalidateQueries({
          queryKey: getListFinanceAccountsQueryKey(ledgerId),
        });
      },
    },
  });
  const problemFeedback = mutation.isError
    ? getAccountProblemFeedback(mutation.error, "correct", problemSubject)
    : null;
  const problemKey = problemFeedback
    ? localizeTermsText(problemFeedback.message)
    : null;
  const semanticsLocked = problemFeedback?.kind === "semanticsLocked";
  const hasChanges =
    nature !== account.nature || currencyCode !== account.currency;
  const resetMutation = mutation.reset;

  useEffect(() => {
    if (!problemKey || mutation.isPending) return;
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
  }, [mutation.isPending, problemKey]);

  useEffect(() => {
    if (!open) return;
    setNature(account.nature);
    setCurrencyCode(account.currency);
    resetMutation();
  }, [account, open, resetMutation]);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!hasChanges) return;

    const data = CorrectAccountSemanticsRequest.parse({
      ...(currencyCode !== account.currency ? { currency: currencyCode } : {}),
      ...(nature !== account.nature ? { nature } : {}),
    });
    mutation.mutate({ accountId: account.id, data, ledgerId });
  };

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen && mutation.isPending) return;
    onOpenChange(nextOpen);
  };

  return (
    <Dialog onOpenChange={handleOpenChange} open={open}>
      <DialogContent
        className="max-h-[calc(100svh-2rem)] overflow-x-hidden overflow-y-auto sm:max-w-md"
        closeLabel={localizeTermsText(accountsCopy.close)}
        finalFocus={() =>
          document.getElementById(`account-actions-${account.id}`) ??
          document.getElementById("accounts-action-error") ??
          null
        }
        lang={locale}
        showCloseButton={!mutation.isPending}
      >
        <DialogHeader className="min-w-0 pr-8">
          <DialogTitle>{localizeTerms(correctCopy.title)}</DialogTitle>
          <DialogDescription>
            {localizeTerms(
              correctCopy.description(
                account.name,
                identity.ambiguous ? account.id : undefined,
              ),
            )}
          </DialogDescription>
        </DialogHeader>
        <form
          aria-busy={mutation.isPending}
          className="flex min-w-0 flex-col gap-5"
          onSubmit={handleSubmit}
        >
          <div className="flex min-w-0 flex-col gap-3 text-sm">
            <p className="[overflow-wrap:anywhere]">
              {localizeTerms(correctCopy.eligibility)}
            </p>
            <p className="[overflow-wrap:anywhere] text-muted-foreground">
              {localizeTerms(correctCopy.denomination)}
            </p>
            <dl className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm">
              <dt className="text-muted-foreground">
                {localizeTerms(accountsCopy.columns.account)}
              </dt>
              <dd className="min-w-0 [overflow-wrap:anywhere]">
                {account.name}
              </dd>
              <dt className="text-muted-foreground">
                {localizeTerms(correctCopy.currentNature)}
              </dt>
              <dd>{natureLabel(account.nature)}</dd>
              <dt className="text-muted-foreground">
                {localizeTerms(correctCopy.currentCurrency)}
              </dt>
              <dd>
                <span lang="en">{account.currency}</span>
              </dd>
            </dl>
          </div>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="correct-account-nature">
                {localizeTerms(correctCopy.newNature)}
              </FieldLabel>
              <NativeSelect
                id="correct-account-nature"
                onChange={(event) => {
                  setNature(event.target.value as Account["nature"]);
                  if (mutation.isError) mutation.reset();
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
              <FieldLabel htmlFor="correct-account-currency">
                {localizeTerms(correctCopy.newCurrency)}
              </FieldLabel>
              <NativeSelect
                id="correct-account-currency"
                onChange={(event) => {
                  setCurrencyCode(
                    event.target.value as CurrencyResponse["code"],
                  );
                  if (mutation.isError) mutation.reset();
                }}
                value={currencyCode}
              >
                {currencies.map((currency) => (
                  <NativeSelectOption key={currency.code} value={currency.code}>
                    {currency.code}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </Field>
          </FieldGroup>
          {problemFeedback ? (
            <p
              className="text-sm [overflow-wrap:anywhere] text-destructive"
              role="alert"
            >
              {localizeTerms(problemFeedback.message)}
            </p>
          ) : null}
          <DialogFooter>
            <Button
              disabled={mutation.isPending}
              onClick={() => handleOpenChange(false)}
              ref={cancelRef}
              type="button"
              variant="outline"
            >
              {localizeTerms(
                semanticsLocked
                  ? correctCopy.returnToAccounts
                  : accountsCopy.cancel,
              )}
            </Button>
            <Button
              disabled={!hasChanges || mutation.isPending}
              ref={submitRef}
              type="submit"
            >
              {localizeTerms(
                mutation.isPending ? correctCopy.applying : correctCopy.apply,
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
