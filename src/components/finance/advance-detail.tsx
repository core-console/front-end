import { useRef, useState } from "react";
import { useIsMutating } from "@tanstack/react-query";
import { AdvanceCorrectionFormDialog } from "./advance-correction-form-dialog";
import { AdvanceCorrectionHistory } from "./advance-correction-history";
import { parseCorrection } from "./advance-correction";
import { useFinanceSubmissions } from "./finance-submission-context";
import { Link } from "react-router";
import {
  useGetFinanceAdvance,
  useListFinanceAdvanceCorrections,
} from "@/api/generated/core-console";
import {
  type AccountResponse,
  type ParticipantResponse,
} from "@/api/generated/schemas";
import { formatFinanceMoney } from "./finance-money";
import { parseAdvanceSource, advanceObligations } from "./advance-source";
import { Alert, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

export function AdvanceDetail({
  ledgerId,
  advanceId,
  accounts,
  participants,
  dependenciesReady = true,
  refreshDependencies = async () => {},
}: {
  ledgerId: string;
  advanceId: string;
  accounts: AccountResponse[];
  participants: ParticipantResponse[];
  dependenciesReady?: boolean;
  refreshDependencies?: () => Promise<void>;
}) {
  const [correcting, setCorrecting] = useState<
    "facts" | "attribution" | "date" | "cancel" | null
  >(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const cancelTrigger = useRef<HTMLButtonElement>(null);
  const sourceHeading = useRef<HTMLHeadingElement>(null);
  const dateTrigger = useRef<HTMLButtonElement>(null);
  const attributionTrigger = useRef<HTMLButtonElement>(null);
  const journal = useFinanceSubmissions();
  const pending =
    useIsMutating({ mutationKey: ["createFinanceAdvanceCorrection"] }) > 0;
  const retained = journal.records.some(
    (r) =>
      r.operation === "createFinanceAdvanceCorrection" &&
      r.targetLedgerId === ledgerId &&
      r.state === "unresolved",
  );
  const query = useGetFinanceAdvance(ledgerId, advanceId, {
    query: {
      select: (response) =>
        parseAdvanceSource(response.data, ledgerId, advanceId),
    },
  });
  const history = useListFinanceAdvanceCorrections(ledgerId, advanceId, {
    query: {
      select: (response) => {
        const rows = response.data.map((data) =>
          parseCorrection(data, ledgerId, advanceId),
        );
        if (
          new Set(rows.map((r) => r.id)).size !== rows.length ||
          rows.some((r, i) => r.revision !== i + 1)
        )
          throw new Error("Correction history order is invalid.");
        return rows;
      },
    },
  });
  const cancelled =
    query.data?.cancelled ||
    history.data?.some((revision) => revision.after.cancelled) ||
    journal.records.some(
      (record) =>
        record.operation === "createFinanceAdvanceCorrection" &&
        record.targetLedgerId === ledgerId &&
        record.body.advanceId === advanceId &&
        record.commandVersion === "4" &&
        record.state === "resolved" &&
        !record.integrityBlocked &&
        record.resolution.kind === "receipt" &&
        record.resolution.receipt.outcome.kind === "created",
    );
  const item = cancelled && !query.data?.cancelled ? undefined : query.data;
  const funding = accounts.find(
    (account) => account.id === item?.fundingAccountId,
  );
  const allocated = item?.hasConfirmedAllocations;
  const correctionUnavailable =
    !dependenciesReady ||
    !journal.ready ||
    !journal.recoveryLoaded ||
    pending ||
    retained;
  return (
    <section
      aria-label="Confirmed Advance source"
      className="flex min-w-0 flex-col gap-3 rounded-lg border bg-card p-4 [overflow-wrap:anywhere]"
    >
      <h2 ref={sourceHeading} tabIndex={-1} className="text-lg font-semibold">
        Confirmed Advance source
      </h2>
      {cancelled ? <p role="status">Advance cancelled</p> : null}
      {query.isPending ? <p role="status">Loading Advance source…</p> : null}
      {query.isError ? (
        <Alert variant="destructive">
          <AlertTitle>
            {cancelled
              ? "Advance source is unavailable. The cancellation is confirmed."
              : "Advance source is unavailable. A confirmed receipt stays confirmed; do not record it again."}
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
          {!cancelled ? (
            <>
              <Button
                ref={trigger}
                disabled={correctionUnavailable}
                onClick={() => setCorrecting("facts")}
              >
                Correct Advance
              </Button>
              <Button
                ref={dateTrigger}
                variant="outline"
                disabled={correctionUnavailable}
                onClick={() => setCorrecting("date")}
              >
                Correct Advance date
              </Button>
              {allocated && (
                <Button
                  ref={attributionTrigger}
                  variant="outline"
                  disabled={correctionUnavailable}
                  onClick={() => setCorrecting("attribution")}
                >
                  Correct debtor attribution
                </Button>
              )}
              <Button
                ref={cancelTrigger}
                variant="outline"
                disabled={correctionUnavailable}
                onClick={() => setCorrecting("cancel")}
              >
                Cancel Advance
              </Button>
            </>
          ) : null}
          {retained ? (
            <p role="status">
              Resolve the retained Advance Correction in Finance recovery before
              correcting another Advance in this Ledger.
            </p>
          ) : null}
          <dl className="grid gap-3 sm:grid-cols-2">
            {[
              ["Advance ID", item.id],
              [
                "Funding Account",
                funding
                  ? `${funding.name} · ${funding.nature === "liability" ? "Liability" : "Asset"} · ${funding.id}`
                  : item.fundingAccountId,
              ],
              ...(item.originalTransactionDate
                ? [["Originally recorded date", item.originalTransactionDate]]
                : []),
              [
                item.originalTransactionDate ? "Effective date" : "Source date",
                item.transactionDate,
              ],
              ["Total funding", formatFinanceMoney(item.amount)],
              ["Owner share", formatFinanceMoney(item.ownerShare)],
              ["Confirmed at", item.confirmedAt],
              ["Note", item.note || "—"],
            ].map(([label, value]) => (
              <div key={label}>
                <dt className="text-sm text-muted-foreground">{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          {advanceObligations(item).map((obligation) => {
            const person = participants.find(
              (participant) => participant.id === obligation.participantId,
            );
            return (
              <section
                key={obligation.id}
                aria-label={`Participant ${obligation.participantId}`}
                className="flex flex-col gap-2"
              >
                <h3 className="font-semibold">
                  {person
                    ? `${person.name} (${person.status}) · ${person.id}`
                    : obligation.participantId}
                </h3>
                <dl className="grid gap-2 sm:grid-cols-2">
                  {[
                    ["Obligation ID", obligation.id],
                    ["Receivable Account ID", obligation.receivableAccountId],
                    ["Principal", formatFinanceMoney(obligation.principal)],
                    ["Remaining", formatFinanceMoney(obligation.remaining)],
                    ["Cash paid", formatFinanceMoney(obligation.cashPaid)],
                    ["Forgiven", formatFinanceMoney(obligation.forgiven)],
                    [
                      "Credit applied",
                      formatFinanceMoney(obligation.creditApplied),
                    ],
                  ].map(([label, value]) => (
                    <div key={label}>
                      <dt className="text-sm text-muted-foreground">{label}</dt>
                      <dd>{value}</dd>
                    </div>
                  ))}
                </dl>
                <Link
                  className="underline underline-offset-4"
                  to={`/finance/advances?ledger=${ledgerId}&participant_id=${obligation.participantId}&advance_id=${item.id}`}
                >
                  Inspect Participant receivables
                </Link>
              </section>
            );
          })}
          {correcting && !cancelled ? (
            <AdvanceCorrectionFormDialog
              key={journal.partitionKey + "|" + ledgerId + "|" + advanceId}
              source={item}
              attribution={correcting === "attribution"}
              dateOnly={correcting === "date"}
              cancellation={correcting === "cancel"}
              accounts={accounts}
              participants={participants}
              onClose={() => setCorrecting(null)}
              onConfirmed={() => {
                setCorrecting(null);
                void query.refetch();
              }}
              finalFocus={
                correcting === "attribution"
                  ? attributionTrigger
                  : correcting === "date"
                    ? dateTrigger
                    : correcting === "cancel"
                      ? () => cancelTrigger.current ?? sourceHeading.current
                      : trigger
              }
              refreshDependencies={async () => {
                await Promise.allSettled([
                  refreshDependencies(),
                  query.refetch(),
                ]);
              }}
            />
          ) : null}
          <p className="text-sm text-muted-foreground">
            Total funding: {formatFinanceMoney(item.amount)}. Owner purchase
            Expense: {formatFinanceMoney(item.ownerShare)}. Participant
            principal is not personal Expense. Income is unchanged. Receivables
            are already included in the Ledger financial position.
          </p>
          {("transactionIds" in item
            ? item.transactionIds
            : [item.transactionId]
          ).map((transactionId) => (
            <div key={transactionId} className="flex flex-col gap-1">
              <span>{transactionId}</span>
              <Link
                className="underline underline-offset-4"
                to={`/finance/transactions/${transactionId}?ledger=${ledgerId}`}
              >
                View linked Transaction
              </Link>
            </div>
          ))}
        </>
      ) : null}
      <AdvanceCorrectionHistory
        query={history}
        accounts={accounts}
        participants={participants}
      />
    </section>
  );
}
