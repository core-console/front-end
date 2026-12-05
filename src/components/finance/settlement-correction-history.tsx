import type { UseQueryResult } from "@tanstack/react-query";
import type {
  AccountResponse,
  ParticipantResponse,
  SettlementCorrectionResponse,
} from "@/api/generated/schemas";
import { SettlementCorrectionConsequences } from "./settlement-correction-consequences";
import { SettlementCancellationConsequences } from "./settlement-cancellation-consequences";
import { Button } from "@/components/ui/button";
import { Alert, AlertTitle } from "@/components/ui/alert";
import { Empty, EmptyHeader, EmptyTitle } from "@/components/ui/empty";

export function SettlementCorrectionHistory({
  ledgerId,
  query,
  includesForgiveness = false,
  general = false,
  participants = [],
  accounts = [],
}: {
  ledgerId: string;
  query: UseQueryResult<SettlementCorrectionResponse[]>;
  includesForgiveness?: boolean;
  general?: boolean;
  participants?: ParticipantResponse[];
  accounts?: AccountResponse[];
}) {
  const historyName =
    includesForgiveness || general
      ? "Settlement Correction history"
      : "Cash repayment Correction history";
  return (
    <section aria-label={historyName} className="flex min-w-0 flex-col gap-3">
      <h3 className="text-lg font-semibold">{historyName}</h3>
      <Button
        variant="outline"
        disabled={query.isFetching}
        onClick={() => void query.refetch()}
      >
        {includesForgiveness || general
          ? "Refresh Settlement Correction history"
          : "Refresh cash Correction history"}
      </Button>
      {query.isPending ? (
        <p role="status">Loading Correction history…</p>
      ) : null}
      {query.isError ? (
        <Alert variant="destructive">
          <AlertTitle>
            Correction history is unavailable. Retry the read; confirmed actions
            remain confirmed.
          </AlertTitle>
        </Alert>
      ) : null}
      {query.data?.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>
              {includesForgiveness || general
                ? "No Settlement Corrections recorded."
                : "No cash repayment Corrections recorded."}
            </EmptyTitle>
          </EmptyHeader>
        </Empty>
      ) : null}
      {query.data?.map((r) => (
        <section
          key={r.id}
          aria-label={`${includesForgiveness || general ? "Settlement" : "Cash"} Correction revision ${r.revision}`}
          className="flex flex-col gap-3 rounded-lg border p-3"
        >
          <h4 className="font-semibold">
            Revision {r.revision} ·{" "}
            {r.cancellation ? "Cancellation" : "Correction"} {r.id}
          </h4>
          <p>Reason: {r.reason}</p>
          <p>
            Actor {r.actorId} · Correction confirmed {r.confirmedAt}
          </p>
          {r.cancellation ? (
            <SettlementCancellationConsequences
              plan={r}
              cancellation={r.cancellation}
              accounts={accounts}
            />
          ) : (
            <SettlementCorrectionConsequences
              plan={r}
              ledgerId={ledgerId}
              participants={participants}
            />
          )}
        </section>
      ))}
    </section>
  );
}
