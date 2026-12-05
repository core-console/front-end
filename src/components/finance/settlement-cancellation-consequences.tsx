import type {
  AccountResponse,
  MoneyResponse,
  SettlementCancellation,
  SettlementCorrectionPreview,
} from "@/api/generated/schemas";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { subtractExactDecimals as subtract } from "./finance-decimal";
import { formatFinanceMoney as money } from "./finance-money";
import { CorrectionParticipantPositions } from "./correction-participant-positions";

function ConsequenceTable({
  label,
  columns,
  rows,
}: {
  label: string;
  columns: string[];
  rows: { id: string; values: string[] }[];
}) {
  if (!rows.length) return null;
  return (
    <section aria-label={label}>
      <h4 className="font-medium">{label}</h4>
      <Table>
        <TableHeader>
          <TableRow>
            {columns.map((column) => (
              <TableHead scope="col" key={column}>
                {column}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map(({ id, values }) => (
            <TableRow key={id}>
              {values.map((value, index) => (
                <TableCell key={columns[index]} className="whitespace-normal">
                  {value}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </section>
  );
}

export function SettlementCancellationConsequences({
  plan,
  cancellation,
  accounts = [],
}: {
  plan: SettlementCorrectionPreview;
  cancellation: SettlementCancellation;
  accounts?: AccountResponse[];
}) {
  const { original, origins, applications, returns, blockedReasons } =
    cancellation;
  const zero = { amount: "0", currency: plan.before.amount.currency };
  const total = (values: MoneyResponse[]) =>
    money({
      ...zero,
      amount: values.reduce(
        (result, value) => subtract(result, subtract("0", value.amount)),
        "0",
      ),
    });
  const effectTotal = (
    effects: SettlementCorrectionPreview["financialEffectsBefore"],
    kind: "income" | "expense",
  ) => total(effects.map((effect) => effect[kind] ?? zero));
  const account = (id: string) =>
    accounts.find((row) => row.id === id)?.name ?? id;
  const counterpart = plan.receivingAccountId ?? cancellation.payingAccountId;
  const after = new Map(plan.obligationsAfter.map((row) => [row.id, row]));
  const byPosition = new Map(
    plan.before.allocations.map((row) => [row.position, row]),
  );
  const postingsAfter = new Map(
    plan.financialEffectsAfter.map((effect) => [effect.transactionId, effect]),
  );
  const movements = (
    effect: SettlementCorrectionPreview["financialEffectsBefore"][number],
  ) =>
    effect.movements
      .map(
        (movement) =>
          `${account(movement.accountId)} ${money(movement.amount)}`,
      )
      .join(", ");
  const amountLabel =
    cancellation.targetKind === "creditReturn"
      ? "Credit returned"
      : cancellation.targetKind === "creditApplication"
        ? "Credit applied"
        : "Cash receipt";
  return (
    <div className="flex min-w-0 flex-col gap-4 [overflow-wrap:anywhere]">
      {blockedReasons.length > 0 && (
        <Alert variant="destructive">
          <AlertTitle>Cancellation is blocked</AlertTitle>
          <AlertDescription>
            <ul className="list-disc pl-5">
              {blockedReasons.map((reason) => (
                <li key={reason}>{reason}</li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      )}
      <p>
        Settlement {plan.settlementId} · Confirmation order{" "}
        {plan.confirmationOrder}
      </p>
      <p>
        {plan.originalTransactionDate ?? plan.transactionDate} · Effective date{" "}
        {plan.transactionDate}
        {counterpart && ` · ${account(counterpart)}`}
      </p>
      {cancellation.originalReceivingAccountId &&
        cancellation.originalReceivingAccountId !== plan.receivingAccountId && (
          <p>
            Original receiving Account{" "}
            {account(cancellation.originalReceivingAccountId)}
          </p>
        )}
      {!!plan.selectedObligationIds?.length && (
        <p>Confirmed scope {plan.selectedObligationIds.join(", ")}</p>
      )}
      <ConsequenceTable
        label="Settlement composition"
        columns={[
          "Effect",
          "Originally recorded",
          "Effective before",
          "After cancellation",
        ]}
        rows={[
          ...(plan.receivingAccountId || cancellation.targetKind !== "standard"
            ? [
                {
                  id: "amount",
                  values: [
                    amountLabel,
                    money(original.amount),
                    money(plan.before.amount),
                    money(plan.after.amount),
                  ],
                },
              ]
            : []),
          ...(plan.before.forgivenessAmount
            ? [
                {
                  id: "forgiveness",
                  values: [
                    "Forgiveness",
                    money(original.forgivenessAmount ?? zero),
                    money(plan.before.forgivenessAmount),
                    money(plan.after.forgivenessAmount ?? zero),
                  ],
                },
              ]
            : []),
          {
            id: "credit",
            values: [
              "Originated Credit",
              money(original.retainedCredit),
              money(plan.before.retainedCredit),
              money(plan.after.retainedCredit),
            ],
          },
          {
            id: "income",
            values: [
              "Accepted surplus Income",
              money(original.acceptedSurplus),
              money(plan.before.acceptedSurplus),
              money(plan.after.acceptedSurplus),
            ],
          },
        ]}
      />
      <ConsequenceTable
        label="Allocations in release order"
        columns={[
          "Position",
          "Obligation",
          "Effect",
          "Originally recorded",
          "Released",
        ]}
        rows={cancellation.allocationReleaseOrder.flatMap((position) => {
          const row = byPosition.get(position);
          return row
            ? [
                {
                  id: String(position),
                  values: [
                    String(position),
                    row.obligationId,
                    row.forgiven ? "Forgiveness" : "Cash",
                    money(row.originalForgiven ?? row.originalCashPaid),
                    money(row.forgiven ?? row.cashPaid),
                  ],
                },
              ]
            : [];
        })}
      />
      <ConsequenceTable
        label="Affected Obligations"
        columns={[
          "Obligation",
          "Remaining before",
          "Reopened",
          "Remaining after",
        ]}
        rows={plan.obligationsBefore.flatMap((row) => {
          const effective = after.get(row.id);
          return effective
            ? [
                {
                  id: row.id,
                  values: [
                    row.id,
                    money(row.remaining),
                    money({
                      ...row.remaining,
                      amount: subtract(
                        effective.remaining.amount,
                        row.remaining.amount,
                      ),
                    }),
                    money(effective.remaining),
                  ],
                },
              ]
            : [];
        })}
      />
      <ConsequenceTable
        label="Credit by original receipt"
        columns={[
          "Receipt",
          "Original Credit",
          "Effective Credit before",
          "Effective Credit after",
          "Available before",
          "Available after",
        ]}
        rows={origins.map(
          ({ origin, originalAmount, retainedAfter, availableAfter }) => ({
            id: origin.settlementId,
            values: [
              `${origin.transactionDate} · ${origin.settlementId}`,
              money(originalAmount),
              money(origin.amount),
              money(retainedAfter),
              money(origin.available),
              money(availableAfter),
            ],
          }),
        )}
      />
      <ConsequenceTable
        label="Credit Applications"
        columns={[
          "Application / position",
          "Original receipt",
          "Obligation",
          "Original",
          "Effective before",
          "Effective after",
        ]}
        rows={applications.map((row) => ({
          id: row.applicationTransactionId,
          values: [
            `${row.transactionDate} · ${row.settlementId} / ${row.position}`,
            row.originSettlementId,
            row.obligationId,
            money(row.originalApplied),
            money(row.appliedBefore),
            money(row.appliedAfter),
          ],
        }))}
      />
      <ConsequenceTable
        label="Credit Returns"
        columns={[
          "Return / position",
          "Original receipt",
          "Paying Account",
          "Original",
          "Effective before",
          "Effective after",
        ]}
        rows={returns.map((row) => ({
          id: row.transactionId,
          values: [
            `${row.transactionDate} · ${row.settlementId} / ${row.position}`,
            row.originSettlementId,
            account(row.payingAccountId),
            money(row.originAmount),
            money(row.returnedBefore),
            money(row.returnedAfter),
          ],
        }))}
      />
      <ConsequenceTable
        label="Account balances"
        columns={["Account", "Before", "Change", "After"]}
        rows={plan.accountEffects.map((row) => ({
          id: row.accountId,
          values: [
            account(row.accountId),
            money(row.balanceBefore),
            money({
              ...row.balanceBefore,
              amount: subtract(
                row.balanceAfter.amount,
                row.balanceBefore.amount,
              ),
            }),
            money(row.balanceAfter),
          ],
        }))}
      />
      <ConsequenceTable
        label="Reporting effects"
        columns={["Classification", "Before", "After"]}
        rows={["income", "expense"].map((kind) => ({
          id: kind,
          values: [
            kind === "income" ? "Income" : "Expense",
            effectTotal(
              plan.financialEffectsBefore,
              kind === "income" ? "income" : "expense",
            ),
            effectTotal(
              plan.financialEffectsAfter,
              kind === "income" ? "income" : "expense",
            ),
          ],
        }))}
      />
      <ConsequenceTable
        label="Linked Transactions"
        columns={[
          "Date",
          "Transaction",
          "Account movements before cancellation",
          "Effective Account movements",
        ]}
        rows={plan.financialEffectsBefore.map((row) => {
          const effective = postingsAfter.get(row.transactionId);
          return {
            id: row.transactionId,
            values: [
              row.transactionDate,
              `${row.kind} · ${row.transactionId}`,
              movements(row),
              effective ? movements(effective) : "Cancelled",
            ],
          };
        })}
      />
      <CorrectionParticipantPositions
        positions={plan.participantPositions ?? []}
        person={(id) => id}
      />
    </div>
  );
}
