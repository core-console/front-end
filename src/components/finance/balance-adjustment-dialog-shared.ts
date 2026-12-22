import { useGetBalanceAdjustmentContext } from "@/api/generated/core-console";
import {
  BalanceAdjustmentContextResponse,
  FinanceRequestDate,
  type AccountResponse,
  type BalanceAdjustmentContextResponseOutput,
  type CurrencyResponse,
} from "@/api/generated/schemas";
import {
  exceedsDurableIntegerDigits,
  signedDecimalPattern,
} from "@/components/finance/finance-validation";
import { messages, type LocalizedMessage } from "@/lib/i18n";

const sharedCopy = messages.finance.transactions.balanceAdjustment.shared;
const validationCopy =
  messages.finance.transactions.balanceAdjustment.validation;

export type AdjustmentField =
  "accountId" | "note" | "targetBalance" | "transactionDate";
export type AdjustmentFieldErrors = Partial<
  Record<AdjustmentField, LocalizedMessage>
>;
export type BalanceAdjustmentConflictCode =
  "account_balance_changed" | "finance_account_semantics_changed";

export function balanceAdjustmentNatureText(nature: "asset" | "liability") {
  return nature === "asset" ? sharedCopy.asset : sharedCopy.liability;
}

export function focusMovedSince(request: { origin: Element | null }) {
  const active = document.activeElement;
  return (
    active instanceof HTMLElement &&
    active !== document.body &&
    active !== request.origin &&
    active.matches("input, textarea, select, button")
  );
}

export function isValidBalanceAdjustmentDate(
  value: string,
  account: Pick<AccountResponse, "trackingStartDate"> | undefined,
) {
  return (
    FinanceRequestDate.safeParse(value).success &&
    (!account || value >= account.trackingStartDate)
  );
}

export function balanceAdjustmentDateError(
  value: string,
  account: Pick<AccountResponse, "trackingStartDate"> | undefined,
): LocalizedMessage | undefined {
  if (!FinanceRequestDate.safeParse(value).success)
    return validationCopy.validDate;
  if (account && value < account.trackingStartDate)
    return validationCopy.trackingDate;
  return undefined;
}

export function isValidBalanceAdjustmentTarget(
  targetBalance: string,
  currency: Pick<CurrencyResponse, "minorUnit"> | undefined,
) {
  return (
    signedDecimalPattern.test(targetBalance) &&
    !exceedsDurableIntegerDigits(targetBalance) &&
    Boolean(currency) &&
    (targetBalance.split(".")[1]?.length ?? 0) <= (currency?.minorUnit ?? -1)
  );
}

export function balanceAdjustmentTargetBalanceError(
  targetBalance: string,
  context: BalanceAdjustmentContextResponseOutput | undefined,
  currency: CurrencyResponse | undefined,
): LocalizedMessage | undefined {
  if (!signedDecimalPattern.test(targetBalance))
    return validationCopy.targetFormat;
  if (exceedsDurableIntegerDigits(targetBalance))
    return validationCopy.targetIntegerDigits;
  if (!context) return validationCopy.freshContextRequired;
  if (!currency) return validationCopy.targetCurrencyUnavailable;
  if ((targetBalance.split(".")[1]?.length ?? 0) > currency.minorUnit)
    return validationCopy.targetFractionDigits(
      currency.code,
      currency.minorUnit,
    );
  return undefined;
}

export function balanceAdjustmentNoteError(
  trimmedNote: string,
): LocalizedMessage | undefined {
  return [...trimmedNote].length > 500 ? validationCopy.noteLength : undefined;
}

export function withoutAdjustmentTargetError(
  errors: AdjustmentFieldErrors,
): AdjustmentFieldErrors {
  if (!errors.targetBalance) return errors;
  const next = { ...errors };
  delete next.targetBalance;
  return next;
}

export function balanceAdjustmentRequestValues({
  accountId,
  context,
  note,
  targetBalance,
  transactionDate,
}: {
  accountId: string;
  context: BalanceAdjustmentContextResponseOutput;
  note: string;
  targetBalance: string;
  transactionDate: string;
}) {
  return {
    accountId,
    expectedAccountNature: context.accountNature,
    expectedDerivedBalance: context.derivedComparisonBalance,
    note: note || null,
    targetBalance: {
      amount: targetBalance,
      currency: context.derivedComparisonBalance.currency,
    },
    transactionDate,
  };
}

export function useBalanceAdjustmentContextQuery({
  ledgerId,
  accountId,
  transactionDate,
  replacingTransactionId,
  enabled,
  matches,
  mismatchMessage,
}: {
  ledgerId: string;
  accountId: string;
  transactionDate: string;
  replacingTransactionId?: string;
  enabled: boolean;
  matches: (context: BalanceAdjustmentContextResponseOutput) => boolean;
  mismatchMessage: string;
}) {
  return useGetBalanceAdjustmentContext(
    ledgerId,
    accountId,
    replacingTransactionId !== undefined
      ? { transactionDate, replacingTransactionId }
      : { transactionDate },
    {
      query: {
        enabled,
        refetchOnMount: "always",
        retry: false,
        select: (response) => {
          const parsed = BalanceAdjustmentContextResponse.parse(response.data);
          if (!matches(parsed)) throw new Error(mismatchMessage);
          return parsed;
        },
      },
    },
  );
}
