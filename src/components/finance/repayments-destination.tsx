import { useRef, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { z } from "zod";
import { useIsMutating } from "@tanstack/react-query";
import {
  useListFinanceAccounts,
  useListFinanceParticipants,
  useListFinanceCurrencies,
  useListFinanceParticipantSettlements,
  useListFinanceSettlementCorrections,
  useGetFinanceSettlement,
} from "@/api/generated/core-console";
import {
  AccountResponse,
  ParticipantResponse,
  CurrencyResponse,
} from "@/api/generated/schemas";
import { SettlementCorrectionFormDialog } from "./settlement-correction-form-dialog";
import { SettlementCancellationDialog } from "./settlement-cancellation-dialog";
import { SettlementCorrectionHistory } from "./settlement-correction-history";
import {
  parseSettlementCorrectionHistory,
  settlementAccountCorrectionEligible,
  settlementCorrectionEligible,
} from "./settlement-correction";
import { useFinanceSubmissions } from "./finance-submission-context";
import { CreditApplicationFormDialog } from "./credit-application-form-dialog";
import { CreditReturnFormDialog } from "./credit-return-form-dialog";
import { CreditApplicationOrigins } from "./credit-application-origins";
import { RepaymentFormDialog } from "./repayment-form-dialog";
import { ForgivenessFormDialog } from "./forgiveness-form-dialog";
import { ParticipantObligations } from "./participant-obligations";
import { ParticipantCredits } from "./participant-credits";
import { SettlementAllocations } from "./settlement-allocations";
import {
  parseSettlementSource,
  settlementSourceSchema,
  type SettlementSource,
} from "./settlement-source";
import { formatFinanceMoney } from "./finance-money";
import { subtractExactDecimals } from "./finance-decimal";
import { Field, FieldLabel } from "@/components/ui/field";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { Button } from "@/components/ui/button";
import { Alert, AlertTitle } from "@/components/ui/alert";
import {
  Empty,
  EmptyHeader,
  EmptyTitle,
  EmptyDescription,
} from "@/components/ui/empty";

function restatedCreditApplied(item: SettlementSource) {
  if (
    !("kind" in item) ||
    item.kind !== "creditApplication" ||
    !item.allocations.some((allocation) => allocation.effectiveCreditApplied)
  )
    return null;

  return {
    currency: item.amount.currency,
    amount: item.allocations.reduce(
      (total, allocation) =>
        subtractExactDecimals(
          total,
          `-${(allocation.effectiveCreditApplied ?? allocation.creditApplied).amount}`,
        ),
      "0",
    ),
  };
}

function SettlementDetail({
  ledgerId,
  id,
  participantId,
  accounts,
  participants,
  onAttributionConfirmed,
}: {
  ledgerId: string;
  id: string;
  participantId?: string | undefined;
  accounts: AccountResponse[];
  participants: ParticipantResponse[];
  onAttributionConfirmed: (participantId: string) => void;
}) {
  const [correctionOpen, setCorrectionOpen] = useState<
    "facts" | "attribution" | "account" | "date" | null
  >(null);
  const correctionTrigger = useRef<HTMLButtonElement>(null);
  const attributionTrigger = useRef<HTMLButtonElement>(null);
  const accountTrigger = useRef<HTMLButtonElement>(null);
  const dateTrigger = useRef<HTMLButtonElement>(null);
  const cancellationTrigger = useRef<HTMLButtonElement>(null);
  const detailHeading = useRef<HTMLHeadingElement>(null);
  const [cancellationOpen, setCancellationOpen] = useState(false);
  const [cancelledLocally, setCancelledLocally] = useState(false);
  const cancellationConfirmed = useRef(false);
  const correctionConfirmed = useRef(false);
  const journal = useFinanceSubmissions();
  const pendingCorrection =
    useIsMutating({ mutationKey: ["createFinanceSettlementCorrection"] }) > 0;
  const retainedCorrection = journal.records.some(
    (r) =>
      r.operation === "createFinanceSettlementCorrection" &&
      r.targetLedgerId === ledgerId &&
      r.state === "unresolved",
  );
  const query = useGetFinanceSettlement(ledgerId, id, {
    query: {
      select: (response) =>
        parseSettlementSource(response.data, ledgerId, id, participantId),
    },
  });
  const history = useListFinanceSettlementCorrections(ledgerId, id, {
    query: {
      select: (response) =>
        parseSettlementCorrectionHistory(response.data, ledgerId, id),
    },
  });
  const cancellation = history.data?.find((revision) => revision.cancellation);
  const cancelled =
    query.data?.cancelled ||
    !!cancellation ||
    cancelledLocally ||
    journal.records.some(
      (record) =>
        record.operation === "createFinanceSettlementCorrection" &&
        record.targetLedgerId === ledgerId &&
        record.commandVersion === "6" &&
        record.body.settlementId === id &&
        record.state === "resolved" &&
        !record.integrityBlocked &&
        record.resolution.kind === "receipt" &&
        record.resolution.receipt.outcome.kind === "created",
    );
  const item =
    cancelled && !query.data?.cancelled && !cancellationOpen
      ? undefined
      : query.data;
  const person = participants.find(
    (person) => person.id === item?.participantId,
  );
  const originalParticipant =
    item && "originalParticipantId" in item ? item.originalParticipantId : null;
  const originalPerson = participants.find((p) => p.id === originalParticipant);
  const correctionUnavailable =
    !journal.ready ||
    !journal.recoveryLoaded ||
    pendingCorrection ||
    retainedCorrection;
  const account = accounts.find(
    (account) =>
      item &&
      "receivingAccountId" in item &&
      account.id === item.receivingAccountId,
  );
  const payingAccount = accounts.find(
    (account) =>
      item && "payingAccountId" in item && account.id === item.payingAccountId,
  );
  const creditOrigin =
    item && "creditOrigin" in item ? item.creditOrigin : undefined;
  const correctedApplication = item && restatedCreditApplied(item);
  const surplus =
    item && "acceptedSurplus" in item ? item.acceptedSurplus : null;
  const original = cancellation?.cancellation?.original;
  const recordedSurplus = original?.acceptedSurplus ?? surplus;
  const effectiveSurplus =
    cancellation?.after.acceptedSurplus ?? item?.effectiveAmount;
  const hasIncome = !cancelled && !!surplus;
  const includesForgiveness =
    item &&
    "kind" in item &&
    (item.kind === "forgiveness" || item.kind === "combined");
  return (
    <section
      aria-label="Confirmed Settlement"
      className="flex min-w-0 flex-col gap-3 rounded-lg border bg-card p-4 [overflow-wrap:anywhere]"
    >
      <h2 ref={detailHeading} tabIndex={-1} className="text-lg font-semibold">
        {cancelled ? "Cancelled Settlement" : "Confirmed Settlement"}
      </h2>
      {query.isPending ? <p role="status">Loading Settlement…</p> : null}
      {query.isError ? (
        <Alert variant="destructive">
          <AlertTitle>
            {cancelled
              ? "Cancellation is confirmed. The Settlement detail could not refresh."
              : "Settlement source is unavailable. Retry the detail read."}
          </AlertTitle>
          <Button
            variant="outline"
            disabled={query.isFetching}
            onClick={() => void query.refetch()}
          >
            Retry source
          </Button>
        </Alert>
      ) : null}
      {item ? (
        <>
          {!cancelled && !query.isError ? (
            <Button
              ref={cancellationTrigger}
              variant="outline"
              disabled={correctionUnavailable}
              onClick={() => setCancellationOpen(true)}
            >
              Cancel incorrect Settlement
            </Button>
          ) : null}
          {cancellationOpen ? (
            <SettlementCancellationDialog
              source={item}
              accounts={accounts}
              onClose={() => setCancellationOpen(false)}
              onConfirmed={() => {
                cancellationConfirmed.current = true;
                setCancelledLocally(true);
                setCancellationOpen(false);
              }}
              finalFocus={() =>
                !cancellationConfirmed.current &&
                cancellationTrigger.current &&
                !cancellationTrigger.current.disabled
                  ? cancellationTrigger.current
                  : detailHeading.current
              }
            />
          ) : null}
          {retainedCorrection ? (
            <p role="status">
              Resolve the retained Correction in Finance recovery before another
              Correction.
            </p>
          ) : null}
          {!cancelled && settlementCorrectionEligible(item) ? (
            <>
              <Button
                ref={correctionTrigger}
                variant="outline"
                disabled={correctionUnavailable}
                onClick={() => {
                  correctionConfirmed.current = false;
                  setCorrectionOpen("facts");
                }}
              >
                {includesForgiveness
                  ? "kind" in item && item.kind === "forgiveness"
                    ? "Correct forgiveness"
                    : "Correct combined Settlement"
                  : "Correct cash repayment"}
              </Button>
              <Button
                ref={dateTrigger}
                variant="outline"
                disabled={correctionUnavailable}
                onClick={() => {
                  correctionConfirmed.current = false;
                  setCorrectionOpen("date");
                }}
              >
                Correct Settlement date
              </Button>
              {settlementAccountCorrectionEligible(item) && (
                <Button
                  ref={accountTrigger}
                  variant="outline"
                  disabled={correctionUnavailable}
                  onClick={() => {
                    correctionConfirmed.current = false;
                    setCorrectionOpen("account");
                  }}
                >
                  Correct receiving Account
                </Button>
              )}
              {"allocations" in item && item.allocations.length > 0 && (
                <Button
                  ref={attributionTrigger}
                  variant="outline"
                  disabled={correctionUnavailable}
                  onClick={() => {
                    correctionConfirmed.current = false;
                    setCorrectionOpen("attribution");
                  }}
                >
                  Correct Settlement attribution
                </Button>
              )}
              {correctionOpen ? (
                <SettlementCorrectionFormDialog
                  source={item}
                  attribution={correctionOpen === "attribution"}
                  accountOnly={correctionOpen === "account"}
                  dateOnly={correctionOpen === "date"}
                  accounts={accounts}
                  refreshingSource={query.isFetching}
                  refreshSource={query.refetch}
                  participants={participants}
                  onClose={() => setCorrectionOpen(null)}
                  onConfirmed={(correctedParticipantId) => {
                    correctionConfirmed.current = true;
                    setCorrectionOpen(null);
                    if (correctedParticipantId)
                      onAttributionConfirmed(correctedParticipantId);
                  }}
                  finalFocus={() => {
                    const trigger =
                      correctionOpen === "attribution"
                        ? attributionTrigger.current
                        : correctionOpen === "account"
                          ? accountTrigger.current
                          : correctionOpen === "date"
                            ? dateTrigger.current
                            : correctionTrigger.current;
                    return correctionConfirmed.current ||
                      !trigger ||
                      trigger.disabled
                      ? document.getElementById("finance-title")
                      : trigger;
                  }}
                />
              ) : null}
            </>
          ) : null}
          <dl className="grid gap-3 sm:grid-cols-2">
            {[
              ["Settlement ID", item.id],
              ...("payingAccountId" in item
                ? [
                    [
                      "Paying Account",
                      `${payingAccount?.name ?? item.payingAccountId} · ${payingAccount?.nature ?? ""} · ${item.payingAccountId}`,
                    ],
                  ]
                : []),
              [
                originalParticipant && "receivingAccountId" in item
                  ? "Corrected payer and receipt owner"
                  : "Participant",
                `${person?.name ?? item.participantId} (${person?.status ?? "unavailable"}) · ${item.participantId}`,
              ],
              ...(originalParticipant
                ? [
                    [
                      "Originally recorded Participant",
                      originalPerson
                        ? `${originalPerson.name} · ${originalParticipant}`
                        : originalParticipant,
                    ],
                  ]
                : []),
              ...("receivingAccountId" in item
                ? [
                    [
                      "Receiving Account",
                      `${account?.name ?? item.receivingAccountId} · ${account?.nature ?? ""} · ${item.receivingAccountId}`,
                    ],
                  ]
                : []),
              ...("reason" in item ? [["Reason", item.reason]] : []),
              ...("originalTransactionDate" in item &&
              item.originalTransactionDate
                ? [["Originally recorded date", item.originalTransactionDate]]
                : []),
              [
                "originalTransactionDate" in item &&
                item.originalTransactionDate
                  ? "Effective date"
                  : "kind" in item && item.kind === "forgiveness"
                    ? "Forgiveness date"
                    : "kind" in item && item.kind === "creditReturn"
                      ? "Return date"
                      : "kind" in item && item.kind === "creditApplication"
                        ? "Application date"
                        : "Receipt date",
                item.transactionDate,
              ],
              [
                cancelled
                  ? "Recorded Settlement amount"
                  : "kind" in item && item.kind === "forgiveness"
                    ? "Originally forgiven"
                    : "kind" in item && item.kind === "creditReturn"
                      ? "Credit returned / Account outflow"
                      : "kind" in item && item.kind === "creditApplication"
                        ? correctedApplication
                          ? "Originally applied credit"
                          : "Credit applied"
                        : "Cash received",
                formatFinanceMoney(
                  ("kind" in item && item.kind === "forgiveness"
                    ? original?.forgivenessAmount
                    : original?.amount) ?? item.amount,
                ),
              ],
              ...(cancelled && item.effectiveAmount
                ? [
                    [
                      "Effective Settlement amount",
                      formatFinanceMoney(item.effectiveAmount),
                    ],
                  ]
                : []),
              ...(correctedApplication
                ? [
                    [
                      "Effective credit applied",
                      formatFinanceMoney(correctedApplication),
                    ],
                  ]
                : []),
              ...("forgivenessAmount" in item
                ? [
                    [
                      "Originally forgiven",
                      formatFinanceMoney(item.forgivenessAmount),
                    ],
                  ]
                : []),
              ...("effectiveCashAmount" in item && item.effectiveCashAmount
                ? [
                    [
                      "Corrected cash receipt",
                      formatFinanceMoney(item.effectiveCashAmount),
                    ],
                  ]
                : []),
              ...("effectiveForgivenessAmount" in item &&
              item.effectiveForgivenessAmount
                ? [
                    [
                      "Effective forgiveness",
                      formatFinanceMoney(item.effectiveForgivenessAmount),
                    ],
                  ]
                : []),
              ...(cancelled &&
              recordedSurplus &&
              effectiveSurplus &&
              (surplus || /[1-9]/.test(recordedSurplus.amount))
                ? [
                    [
                      "Recorded surplus Income",
                      formatFinanceMoney(recordedSurplus),
                    ],
                    [
                      "Effective surplus Income",
                      formatFinanceMoney(effectiveSurplus),
                    ],
                  ]
                : hasIncome && surplus
                  ? [["Accepted surplus Income", formatFinanceMoney(surplus)]]
                  : []),
              ...(creditOrigin
                ? [
                    [
                      hasIncome
                        ? "Released Credit"
                        : "Retained credit Liability",
                      formatFinanceMoney(creditOrigin.amount),
                    ],
                    [
                      "Available from this receipt",
                      formatFinanceMoney(creditOrigin.available),
                    ],
                    [
                      "Credit Liability Account",
                      creditOrigin.liabilityAccountId,
                    ],
                  ]
                : []),
              ["Confirmed at", item.confirmedAt],
              ["Confirmation order", String(item.confirmationOrder)],
              ["Note", item.note || "—"],
            ].map(([label, value]) => (
              <div key={label}>
                <dt className="text-sm text-muted-foreground">{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          <p className="text-sm text-muted-foreground">
            {cancelled ? (
              "Correction history shows the recorded amounts and the effective Account movements after cancellation."
            ) : "kind" in item && item.kind === "creditReturn" ? (
              "Actual paying Account outflow and matching credit Liability reduction. No Income, Expense or receivable change. Origin consumption retains its confirmed order and balances."
            ) : "kind" in item && item.kind === "creditApplication" ? (
              "Receivables and credit Liability decrease equally. No new cash, Income, Expense or forgiveness. Allocations and origin consumption retain their confirmed order and balances."
            ) : "kind" in item ? (
              "Allocations retain their confirmed positions. The table shows restated debt at the original Settlement boundary. Effective forgiveness equals the Forgiveness Expense."
            ) : (
              <>
                Effective cash Allocations and retained remaining projections
                include confirmed Corrections. Original cash amounts and order
                remain in Correction history. Current debt appears separately
                below. Later backdated Advances do not redistribute this
                receipt. Principal creates no Income or Expense; no forgiveness
                or credit is applied.
              </>
            )}
          </p>
          {!cancelled && creditOrigin ? (
            <p>Credit from this receipt is owed to the Participant.</p>
          ) : null}
          {hasIncome ? (
            <p>
              Accepted surplus increases Income. Open the Income Transaction for
              its Category classification.
            </p>
          ) : null}
          {"selectedObligationIds" in item ? (
            <div className="text-sm [overflow-wrap:anywhere]">
              <h3 className="font-medium">Confirmed selected scope</h3>
              <p>{item.selectedObligationIds.join(", ")}</p>
              <p>
                Unselected debt was not resolved by this Settlement. Current
                unpaid composition remains visible below.
              </p>
            </div>
          ) : null}
          {"origins" in item ? (
            <CreditApplicationOrigins
              action={item.kind === "creditReturn" ? "return" : "application"}
              origins={item.origins}
              cancelled={!!cancelled}
              ledgerId={ledgerId}
              participantId={item.participantId}
            />
          ) : null}
          {"allocations" in item ? (
            <SettlementAllocations
              confirmed
              allocations={item.allocations}
              ledgerId={ledgerId}
              participantId={originalParticipant ?? item.participantId}
            />
          ) : null}
          {!cancelled &&
            item.transactionIds.map((transactionId) => (
              <Link
                key={transactionId}
                className="underline underline-offset-4"
                to={`/finance/transactions/${transactionId}?ledger=${ledgerId}`}
              >
                {"incomeTransactionId" in item &&
                transactionId === item.incomeTransactionId
                  ? "View accepted Income Transaction"
                  : hasIncome && transactionId === creditOrigin?.transactionId
                    ? "View released Credit Internal Transfer"
                    : "kind" in item && item.kind === "creditReturn"
                      ? "View linked credit return Internal Transfer"
                      : "kind" in item && item.kind === "creditApplication"
                        ? "View linked credit application Internal Transfer"
                        : "kind" in item && item.kind === "combined"
                          ? transactionId === creditOrigin?.transactionId
                            ? "View linked Credit Internal Transfer"
                            : "View linked Transaction"
                          : "kind" in item
                            ? "View linked Expense Transaction"
                            : "View linked Transaction"}{" "}
                · {transactionId}
              </Link>
            ))}
          <Link
            className="underline underline-offset-4"
            to={`/finance/repayments?ledger=${ledgerId}&participant_id=${item.participantId}&settlement_id=${item.id}`}
          >
            Inspect current Participant debt and Settlement history
          </Link>
        </>
      ) : null}
      <SettlementCorrectionHistory
        ledgerId={ledgerId}
        query={history}
        includesForgiveness={!!includesForgiveness}
        general={
          !!cancelled ||
          !item ||
          !!(
            item &&
            "kind" in item &&
            (item.kind === "creditApplication" || item.kind === "creditReturn")
          )
        }
        participants={participants}
        accounts={accounts}
      />
    </section>
  );
}
function RepaymentHistory({
  ledgerId,
  participantId,
}: {
  ledgerId: string;
  participantId: string;
}) {
  const query = useListFinanceParticipantSettlements(ledgerId, participantId, {
    query: {
      select: (response) =>
        settlementSourceSchema
          .array()
          .refine((items) =>
            items.every(
              (item) =>
                item.ledgerId === ledgerId &&
                item.participantId === participantId,
            ),
          )
          .parse(response.data),
    },
  });
  return (
    <section
      aria-label="Settlement history"
      className="flex min-w-0 flex-col gap-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">Settlement history</h2>
        {/* Restore full text contrast as soon as the button is enabled. */}
        <Button
          variant="outline"
          className="transition-[background-color,border-color,box-shadow,color,translate]"
          disabled={query.isFetching}
          onClick={() => void query.refetch()}
        >
          Refresh Settlement history
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">
        Chronological cash, forgiveness, credit application and return activity
        by event date, then immutable confirmation order. Follow each source for
        its retained Allocation composition.
      </p>
      {query.isPending ? (
        <p role="status">Loading Settlement history…</p>
      ) : null}
      {query.isError ? (
        <Alert variant="destructive">
          <AlertTitle>
            Settlement history could not refresh. Retry the read; confirmed
            actions remain confirmed.
          </AlertTitle>
        </Alert>
      ) : null}
      {query.data?.length === 0 ? (
        <Empty className="border bg-card">
          <EmptyHeader>
            <EmptyTitle>No Settlements</EmptyTitle>
            <EmptyDescription>
              Confirmed cash receipts, forgiveness, credit applications and
              returns will appear here.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : null}
      {query.data?.length ? (
        <ol className="flex flex-col gap-2">
          {query.data.map((item) => {
            const correctedApplication = restatedCreditApplied(item);
            return (
              <li key={item.id}>
                <Link
                  className="underline underline-offset-4"
                  to={`/finance/repayments?ledger=${ledgerId}&participant_id=${participantId}&settlement_id=${item.id}`}
                >
                  {item.transactionDate} ·{" "}
                  {item.cancelled
                    ? "Cancelled Settlement"
                    : "kind" in item && item.kind === "forgiveness"
                      ? "Forgiven"
                      : "kind" in item && item.kind === "creditReturn"
                        ? "Credit returned"
                        : "kind" in item && item.kind === "creditApplication"
                          ? correctedApplication
                            ? "Effective credit applied"
                            : "Credit applied"
                          : "Cash received"}{" "}
                  {formatFinanceMoney(
                    item.effectiveAmount ||
                      correctedApplication ||
                      ("effectiveCashAmount" in item &&
                        item.effectiveCashAmount) ||
                      ("effectiveForgivenessAmount" in item &&
                        item.kind === "forgiveness" &&
                        item.effectiveForgivenessAmount) ||
                      item.amount,
                  )}
                  {correctedApplication &&
                    ` · Originally applied ${formatFinanceMoney(item.amount)}`}
                  {"forgivenessAmount" in item
                    ? ` · Forgiven ${formatFinanceMoney(item.effectiveForgivenessAmount ?? item.forgivenessAmount)}`
                    : ""}{" "}
                  · Confirmation {item.confirmationOrder}
                </Link>
              </li>
            );
          })}
        </ol>
      ) : null}
    </section>
  );
}
export function RepaymentsDestination({ ledgerId }: { ledgerId: string }) {
  const [returnOpen, setReturnOpen] = useState(false);
  const returnTrigger = useRef<HTMLButtonElement>(null);
  const [creditOpen, setCreditOpen] = useState(false);
  const creditTrigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [forgivenessOpen, setForgivenessOpen] = useState(false);
  const [combinedOpen, setCombinedOpen] = useState(false);
  const combinedTrigger = useRef<HTMLButtonElement>(null);
  const forgivenessTrigger = useRef<HTMLButtonElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const confirmed = useRef(false);
  const [params, setParams] = useSearchParams();
  const journal = useFinanceSubmissions();
  const pending =
    useIsMutating({ mutationKey: ["createFinanceSettlement"] }) > 0;
  const retained = journal.records.some(
    (record) =>
      record.operation === "createFinanceSettlement" &&
      record.targetLedgerId === ledgerId &&
      record.state === "unresolved",
  );
  function address(name: string) {
    const values = params.getAll(name);
    if (!values.length) return { valid: true, id: undefined };
    const parsed = z.uuid().safeParse(values.length === 1 ? values[0] : "");
    return {
      valid: parsed.success,
      id: parsed.success ? parsed.data : undefined,
    };
  }
  const person = address("participant_id");
  const settlement = address("settlement_id");
  const accounts = useListFinanceAccounts(ledgerId, {
    query: {
      select: (response) => AccountResponse.array().parse(response.data),
    },
  });
  const participants = useListFinanceParticipants(ledgerId, {
    query: {
      select: (response) =>
        ParticipantResponse.array()
          .refine((items) => items.every((item) => item.ledgerId === ledgerId))
          .parse(response.data),
    },
  });
  const currencies = useListFinanceCurrencies({
    query: {
      select: (response) => CurrencyResponse.array().parse(response.data),
    },
  });
  const ready =
    accounts.isSuccess && participants.isSuccess && currencies.isSuccess;
  const selected = participants.data?.find((item) => item.id === person.id);
  const refresh = async () => {
    await Promise.allSettled([
      accounts.refetch(),
      participants.refetch(),
      currencies.refetch(),
    ]);
  };
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <p className="text-sm text-muted-foreground">
        Record accumulated or partial cash repayments. Allocate
        deterministically within all eligible debt or an explicitly selected
        subset in one currency, oldest Advance date first. Explicitly retain
        surplus as Participant credit, including receipts without eligible debt.
        Record standalone forgiveness separately to waive selected debt with a
        matching Expense and unchanged cash. Apply existing credit explicitly to
        selected debt without new cash or P&L. Return available credit through
        an explicit paying Account outflow with matching Liability reduction.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          ref={returnTrigger}
          variant="outline"
          disabled={
            !ready ||
            !journal.ready ||
            !journal.recoveryLoaded ||
            pending ||
            retained
          }
          onClick={() => {
            confirmed.current = false;
            setReturnOpen(true);
          }}
        >
          Return credit
        </Button>
        <Button
          ref={creditTrigger}
          variant="outline"
          disabled={
            !ready ||
            !journal.ready ||
            !journal.recoveryLoaded ||
            pending ||
            retained
          }
          onClick={() => {
            confirmed.current = false;
            setCreditOpen(true);
          }}
        >
          Apply credit
        </Button>
        <Button
          ref={trigger}
          disabled={
            !ready ||
            !journal.ready ||
            !journal.recoveryLoaded ||
            pending ||
            retained
          }
          onClick={() => {
            confirmed.current = false;
            setOpen(true);
          }}
        >
          Record repayment
        </Button>
        <Button
          ref={forgivenessTrigger}
          variant="outline"
          disabled={
            !ready ||
            !journal.ready ||
            !journal.recoveryLoaded ||
            pending ||
            retained
          }
          onClick={() => {
            confirmed.current = false;
            setForgivenessOpen(true);
          }}
        >
          Record forgiveness
        </Button>
        <Button
          ref={combinedTrigger}
          variant="outline"
          disabled={
            !ready ||
            !journal.ready ||
            !journal.recoveryLoaded ||
            pending ||
            retained
          }
          onClick={() => {
            confirmed.current = false;
            setCombinedOpen(true);
          }}
        >
          Record combined Settlement
        </Button>
        <Button variant="outline" onClick={refresh}>
          Refresh dependencies
        </Button>
      </div>
      {!ready &&
      !accounts.isError &&
      !participants.isError &&
      !currencies.isError ? (
        <p role="status">Loading repayment dependencies…</p>
      ) : null}
      {accounts.isError || participants.isError || currencies.isError ? (
        <Alert variant="destructive">
          <AlertTitle>
            Repayment dependencies could not be loaded. Refresh dependencies to
            try again.
          </AlertTitle>
        </Alert>
      ) : null}
      {retained ? (
        <p role="status">
          Resolve the retained Settlement in Finance recovery before recording
          another Settlement in this Ledger.
        </p>
      ) : null}
      {participants.data ? (
        <Field>
          <FieldLabel htmlFor="repayment-history-participant">
            Inspect Participant repayments
          </FieldLabel>
          <NativeSelect
            id="repayment-history-participant"
            value={selected?.id ?? ""}
            onChange={(event) => {
              const next = new URLSearchParams({ ledger: ledgerId });
              if (event.target.value)
                next.set("participant_id", event.target.value);
              setParams(next);
            }}
          >
            <NativeSelectOption value="">Choose Participant</NativeSelectOption>
            {participants.data.map((item) => (
              <NativeSelectOption key={item.id} value={item.id}>
                {item.name} ({item.status}) · {item.id}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
      ) : null}
      {!person.valid ||
      !settlement.valid ||
      (person.id && participants.isSuccess && !selected) ? (
        <Alert variant="destructive">
          <AlertTitle>
            The addressed Participant or Settlement is unavailable in this
            Ledger. Choose a valid Participant to continue.
          </AlertTitle>
        </Alert>
      ) : null}
      {person.valid &&
      settlement.valid &&
      settlement.id &&
      (!person.id || selected) ? (
        <SettlementDetail
          key={settlement.id}
          ledgerId={ledgerId}
          id={settlement.id}
          participantId={person.id}
          accounts={accounts.data ?? []}
          participants={participants.data ?? []}
          onAttributionConfirmed={(participantId) =>
            setParams(
              {
                ledger: ledgerId,
                participant_id: participantId,
                settlement_id: settlement.id!,
              },
              { replace: true },
            )
          }
        />
      ) : null}
      {person.valid && selected ? (
        <>
          <ParticipantCredits
            key={`credits-${selected.id}`}
            ledgerId={ledgerId}
            participantId={selected.id}
          />
          <RepaymentHistory
            key={`history-${selected.id}`}
            ledgerId={ledgerId}
            participantId={selected.id}
          />
          <ParticipantObligations
            key={selected.id}
            ledgerId={ledgerId}
            participantId={selected.id}
          />
        </>
      ) : null}
      {returnOpen && accounts.data && participants.data && currencies.data ? (
        <CreditReturnFormDialog
          ledgerId={ledgerId}
          accounts={accounts.data}
          participants={participants.data}
          currencies={currencies.data}
          initialParticipantId={selected?.id}
          onClose={() => setReturnOpen(false)}
          onConfirmed={(id, participantId) => {
            confirmed.current = true;
            setReturnOpen(false);
            setParams({
              ledger: ledgerId,
              participant_id: participantId,
              settlement_id: id,
            });
          }}
          finalFocus={() =>
            confirmed.current || returnTrigger.current?.disabled
              ? document.getElementById("finance-title")
              : returnTrigger.current
          }
          refreshDependencies={refresh}
        />
      ) : null}
      {creditOpen && participants.data && currencies.data ? (
        <CreditApplicationFormDialog
          ledgerId={ledgerId}
          participants={participants.data}
          currencies={currencies.data}
          initialParticipantId={selected?.id}
          onClose={() => setCreditOpen(false)}
          onConfirmed={(id, participantId) => {
            confirmed.current = true;
            setCreditOpen(false);
            setParams({
              ledger: ledgerId,
              participant_id: participantId,
              settlement_id: id,
            });
          }}
          finalFocus={() =>
            confirmed.current
              ? document.getElementById("finance-title")
              : creditTrigger.current
          }
          refreshDependencies={refresh}
        />
      ) : null}
      {open && accounts.data && participants.data && currencies.data ? (
        <RepaymentFormDialog
          ledgerId={ledgerId}
          accounts={accounts.data}
          participants={participants.data}
          currencies={currencies.data}
          initialParticipantId={selected?.id}
          onClose={() => setOpen(false)}
          onConfirmed={(id, participantId) => {
            confirmed.current = true;
            setOpen(false);
            setParams({
              ledger: ledgerId,
              participant_id: participantId,
              settlement_id: id,
            });
          }}
          finalFocus={() =>
            // Let dialog cleanup own focus so it cannot overwrite success focus.
            confirmed.current
              ? document.getElementById("finance-title")
              : trigger.current
          }
          refreshDependencies={refresh}
        />
      ) : null}
      {combinedOpen && accounts.data && participants.data && currencies.data ? (
        <ForgivenessFormDialog
          combined
          accounts={accounts.data}
          ledgerId={ledgerId}
          participants={participants.data}
          currencies={currencies.data}
          initialParticipantId={selected?.id}
          onClose={() => setCombinedOpen(false)}
          onConfirmed={(id, participantId) => {
            confirmed.current = true;
            setCombinedOpen(false);
            setParams({
              ledger: ledgerId,
              participant_id: participantId,
              settlement_id: id,
            });
          }}
          finalFocus={() =>
            confirmed.current
              ? document.getElementById("finance-title")
              : combinedTrigger.current
          }
          refreshDependencies={refresh}
        />
      ) : null}
      {forgivenessOpen && participants.data && currencies.data ? (
        <ForgivenessFormDialog
          ledgerId={ledgerId}
          participants={participants.data}
          currencies={currencies.data}
          initialParticipantId={selected?.id}
          onClose={() => setForgivenessOpen(false)}
          onConfirmed={(id, participantId) => {
            confirmed.current = true;
            setForgivenessOpen(false);
            setParams({
              ledger: ledgerId,
              participant_id: participantId,
              settlement_id: id,
            });
          }}
          finalFocus={() =>
            confirmed.current
              ? document.getElementById("finance-title")
              : forgivenessTrigger.current
          }
          refreshDependencies={refresh}
        />
      ) : null}
    </div>
  );
}
