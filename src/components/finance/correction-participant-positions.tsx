import type { CorrectionParticipantPosition } from "@/api/generated/schemas";
import { subtractExactDecimals } from "./finance-decimal";
import { formatFinanceMoney as money } from "./finance-money";

export function CorrectionParticipantPositions({
  positions,
  person,
}: {
  positions: CorrectionParticipantPosition[];
  person: (id: string) => string;
}) {
  return (
    <section
      aria-label="Gross Participant positions"
      className="flex flex-col gap-2 rounded-md border p-3"
    >
      <h4 className="font-semibold">Gross Participant positions</h4>
      {positions.map((position) => {
        const {
          outstandingReceivablesBefore: before,
          outstandingReceivablesAfter: after,
          availableCreditBefore: creditBefore,
          availableCreditAfter: creditAfter,
        } = position;
        return (
          <div key={position.participantId}>
            <p>{person(position.participantId)}</p>
            <p>
              Outstanding receivables {money(before)} → {money(after)}
            </p>
            <p>
              Available Credit {money(creditBefore)} → {money(creditAfter)}
            </p>
            <p>
              Net exposure{" "}
              {money({
                ...before,
                amount: subtractExactDecimals(
                  before.amount,
                  creditBefore.amount,
                ),
              })}
              {" → "}
              {money({
                ...after,
                amount: subtractExactDecimals(after.amount, creditAfter.amount),
              })}
            </p>
          </div>
        );
      })}
    </section>
  );
}
