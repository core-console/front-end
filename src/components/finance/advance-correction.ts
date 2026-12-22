import { z } from "zod";
import {
  CreateFinanceAdvanceCorrectionBody,
  PreviewFinanceAdvanceCorrectionBody,
} from "@/api/generated/schemas";
// P trims Python whitespace and counts Unicode code points, preserving the authored command.
export const correctionText = (value: string) =>
  value.replace(
    /^[\p{White_Space}\u001c-\u001f]+|[\p{White_Space}\u001c-\u001f]+$/gu,
    "",
  );
const reason = z.string().refine((value) => {
  const n = [...correctionText(value)].length;
  return n > 0 && n <= 500;
});
const note = z
  .string()
  .refine((value) => [...correctionText(value)].length <= 500)
  .nullable()
  .optional();
export const correctionDraftBody = z.union([
  PreviewFinanceAdvanceCorrectionBody.options[0].extend({ reason, note }),
  PreviewFinanceAdvanceCorrectionBody.options[1].extend({ reason }),
  PreviewFinanceAdvanceCorrectionBody.options[2].extend({ reason }),
]);
export const correctionCommandBody = z.union([
  CreateFinanceAdvanceCorrectionBody.options[0].extend({ reason, note }),
  CreateFinanceAdvanceCorrectionBody.options[1].extend({ reason }),
  CreateFinanceAdvanceCorrectionBody.options[2].extend({ reason }),
]);
import {
  AdvanceCorrectionPreview,
  AdvanceCorrectionResponse,
  type MoneyResponse,
} from "@/api/generated/schemas";
import { advanceObligations } from "./advance-source";
import { validCorrectionReturns } from "./correction-return-facts";
import { subtractExactDecimals } from "./finance-decimal";
import { signedDecimalPattern } from "./finance-validation";
export const correctionEqual = (a: string, b: string) =>
  /^0(?:\.0+)?$/.test(subtractExactDecimals(a, b));
const sum = (values: string[]) =>
  values.reduce(
    (total, value) =>
      subtractExactDecimals(
        total,
        value.startsWith("-") ? value.slice(1) : `-${value}`,
      ),
    "0",
  );
const zero = (value: string) => correctionEqual(value, "0");
const signed = (value: string) => signedDecimalPattern.test(value);
function validPlan(plan: AdvanceCorrectionPreview, ledgerId: string) {
  const cancelled = plan.after.cancelled === true;
  const dateCorrection =
    !!plan.after.originalTransactionDate &&
    plan.before.transactionDate !== plan.after.transactionDate;
  const unit = plan.before.amount.currency;
  const money = (m: MoneyResponse, nonnegative = false) =>
    m.currency === unit &&
    signed(m.amount) &&
    (!nonnegative || !m.amount.startsWith("-"));
  const unique = (ids: string[]) => new Set(ids).size === ids.length;
  const identities = advanceObligations(plan.before);
  if (
    plan.before.cancelled ||
    (cancelled &&
      (plan.after.fundingAccountId !== plan.before.fundingAccountId ||
        plan.after.transactionDate !== plan.before.transactionDate ||
        plan.after.note !== plan.before.note ||
        plan.after.obligations.length !== identities.length ||
        plan.debtorAttribution)) ||
    plan.advanceId !== plan.before.id ||
    plan.after.id !== plan.advanceId ||
    plan.before.ledgerId !== ledgerId ||
    plan.after.ledgerId !== ledgerId ||
    plan.before.confirmedAt !== plan.after.confirmedAt ||
    !/^[0-9a-f]{64}$/.test(plan.previewToken)
  )
    return false;
  if (
    plan.fundingChanged !==
    (plan.before.fundingAccountId !== plan.after.fundingAccountId ||
      !correctionEqual(plan.before.amount.amount, plan.after.amount.amount))
  )
    return false;
  if (
    !unique(plan.accountEffects.map((a) => a.accountId)) ||
    !plan.accountEffects.every(
      (a) => money(a.balanceBefore) && money(a.balanceAfter),
    )
  )
    return false;
  for (const [source, effects] of [
    [plan.before, plan.financialEffectsBefore],
    [plan.after, plan.financialEffectsAfter],
  ] as const) {
    const obligations = advanceObligations(source);
    if (
      !money(source.amount, true) ||
      zero(source.amount.amount) !== (source.cancelled === true) ||
      !money(source.ownerShare, true) ||
      !unique(obligations.map((o) => o.id)) ||
      !unique(obligations.map((o) => o.participantId)) ||
      !unique(obligations.map((o) => o.receivableAccountId)) ||
      !correctionEqual(
        sum([
          source.ownerShare.amount,
          ...obligations.map((o) => o.principal.amount),
        ]),
        source.amount.amount,
      )
    )
      return false;
    if (
      !obligations.every(
        (o) =>
          o.ledgerId === ledgerId &&
          o.advanceId === source.id &&
          o.sourceDate === source.transactionDate &&
          [
            o.principal,
            o.remaining,
            o.cashPaid,
            o.forgiven,
            o.creditApplied,
          ].every((m) => money(m, true)) &&
          correctionEqual(
            o.principal.amount,
            sum([
              o.remaining.amount,
              o.cashPaid.amount,
              o.forgiven.amount,
              o.creditApplied.amount,
            ]),
          ),
      )
    )
      return false;
    const ids =
      "transactionIds" in source
        ? source.transactionIds
        : [source.transactionId];
    if (
      !unique(ids) ||
      !unique(effects.map((e) => e.transactionId)) ||
      ids.length !== effects.length ||
      !effects.every(
        (e) =>
          ids.includes(e.transactionId) &&
          e.transactionDate === source.transactionDate &&
          e.note === source.note &&
          money(e.ownerExpense, true),
      )
    )
      return false;
    const funding = plan.accountEffects.find(
      (a) => a.accountId === source.fundingAccountId,
    );
    if (!funding) return false;
    const fundingDelta = (amount: string) =>
      funding.nature === "asset" ? `-${amount}` : amount;
    const active = obligations.filter((o) => !zero(o.principal.amount));
    if (
      effects.length !==
      active.length + (zero(source.ownerShare.amount) ? 0 : 1)
    )
      return false;
    if (
      !active.every(
        (o) =>
          effects.filter(
            (e) =>
              e.kind === "internalTransfer" &&
              zero(e.ownerExpense.amount) &&
              e.movements.length === 2 &&
              e.movements.some(
                (m) =>
                  m.accountId === source.fundingAccountId &&
                  m.role === "source" &&
                  money(m.amount) &&
                  correctionEqual(
                    m.amount.amount,
                    fundingDelta(o.principal.amount),
                  ),
              ) &&
              e.movements.some(
                (m) =>
                  m.accountId === o.receivableAccountId &&
                  m.role === "destination" &&
                  money(m.amount) &&
                  correctionEqual(m.amount.amount, o.principal.amount),
              ),
          ).length === 1,
      )
    )
      return false;
    if (
      !zero(source.ownerShare.amount) &&
      effects.filter(
        (e) =>
          e.kind === "expense" &&
          correctionEqual(e.ownerExpense.amount, source.ownerShare.amount) &&
          e.movements.length === 1 &&
          e.movements[0]!.accountId === source.fundingAccountId &&
          e.movements[0]!.role === "primary" &&
          money(e.movements[0]!.amount) &&
          correctionEqual(
            e.movements[0]!.amount.amount,
            fundingDelta(source.ownerShare.amount),
          ),
      ).length !== 1
    )
      return false;
  }
  if (
    !identities.every((old) =>
      plan.after.obligations.some(
        (o) =>
          o.id === old.id &&
          o.participantId === old.participantId &&
          o.receivableAccountId === old.receivableAccountId,
      ),
    )
  )
    return false;
  const releases = plan.cashReleases ?? [];
  if (
    !unique(releases.map((r) => `${r.settlementId}:${r.position}`)) ||
    !identities.every((old) => {
      const after = plan.after.obligations.find((o) => o.id === old.id);
      return (
        after &&
        correctionEqual(
          subtractExactDecimals(old.cashPaid.amount, after.cashPaid.amount),
          sum(
            releases
              .filter((r) => r.obligationId === old.id)
              .map((r) => r.released.amount),
          ),
        )
      );
    }) ||
    !releases.every((r) => {
      const obligation = identities.find((o) => o.id === r.obligationId);
      const effect = r.financialEffect;
      return (
        obligation &&
        r.position > 0 &&
        r.confirmationOrder > 0 &&
        [
          r.receiptAmount,
          r.cashBefore,
          r.cashAfter,
          r.released,
          r.creditBefore,
          r.creditAfter,
        ].every((m) => money(m, true)) &&
        !zero(r.released.amount) &&
        (!dateCorrection ||
          (r.transactionDate < plan.after.transactionDate &&
            zero(r.cashAfter.amount))) &&
        correctionEqual(
          subtractExactDecimals(r.cashBefore.amount, r.cashAfter.amount),
          r.released.amount,
        ) &&
        correctionEqual(
          subtractExactDecimals(r.creditAfter.amount, r.creditBefore.amount),
          r.released.amount,
        ) &&
        effect.kind === "internalTransfer" &&
        effect.transactionDate === r.transactionDate &&
        money(effect.ownerExpense, true) &&
        zero(effect.ownerExpense.amount) &&
        effect.movements.length === 2 &&
        effect.movements.some(
          (m) =>
            m.accountId === r.creditAccountId &&
            m.role === "source" &&
            money(m.amount) &&
            correctionEqual(m.amount.amount, r.released.amount),
        ) &&
        effect.movements.some(
          (m) =>
            m.accountId === obligation.receivableAccountId &&
            m.role === "destination" &&
            money(m.amount) &&
            correctionEqual(m.amount.amount, r.released.amount),
        ) &&
        plan.accountEffects.some(
          (a) => a.accountId === r.creditAccountId && a.nature === "liability",
        )
      );
    })
  )
    return false;
  const restatements = plan.forgivenessRestatements ?? [];
  const applications = plan.creditApplications ?? [];
  if (
    !unique(applications.map((a) => `${a.settlementId}:${a.position}`)) ||
    !applications.every((a) => {
      const obligation = identities.find((o) => o.id === a.obligationId);
      const origin = a.origin;
      const effect = a.financialEffect;
      if (
        !obligation ||
        a.position < 1 ||
        a.confirmationOrder <= origin.confirmationOrder ||
        origin.ledgerId !== ledgerId ||
        origin.participantId !== obligation.participantId ||
        (!zero(a.appliedBefore.amount) &&
          (origin.transactionDate > a.transactionDate ||
            a.transactionDate < obligation.sourceDate)) ||
        (dateCorrection &&
          (a.transactionDate < plan.after.transactionDate
            ? !zero(a.appliedAfter.amount)
            : !zero(a.restored.amount))) ||
        ![
          a.originalApplied,
          a.appliedBefore,
          a.appliedAfter,
          a.restored,
          origin.amount,
          origin.available,
        ].every((m) => money(m, true)) ||
        zero(a.originalApplied.amount) ||
        subtractExactDecimals(
          a.originalApplied.amount,
          a.appliedBefore.amount,
        ).startsWith("-") ||
        !correctionEqual(
          subtractExactDecimals(a.appliedBefore.amount, a.appliedAfter.amount),
          a.restored.amount,
        )
      )
        return false;
      if (zero(a.restored.amount)) return effect === null;
      return (
        effect?.kind === "internalTransfer" &&
        effect.transactionDate === a.transactionDate &&
        money(effect.ownerExpense, true) &&
        zero(effect.ownerExpense.amount) &&
        effect.movements.length === 2 &&
        effect.movements.some(
          (m) =>
            m.accountId === origin.liabilityAccountId &&
            m.role === "source" &&
            money(m.amount) &&
            correctionEqual(m.amount.amount, a.restored.amount),
        ) &&
        effect.movements.some(
          (m) =>
            m.accountId === obligation.receivableAccountId &&
            m.role === "destination" &&
            money(m.amount) &&
            correctionEqual(m.amount.amount, a.restored.amount),
        ) &&
        plan.accountEffects.some(
          (m) =>
            m.accountId === origin.liabilityAccountId &&
            m.nature === "liability",
        )
      );
    })
  )
    return false;
  if (
    !unique(
      restatements.map((r) => JSON.stringify([r.settlementId, r.position])),
    ) ||
    !unique(restatements.map((r) => r.expenseTransactionId)) ||
    !restatements.every(
      (r) =>
        identities.some(
          (o) => o.id === r.obligationId && o.sourceDate <= r.transactionDate,
        ) &&
        r.position > 0 &&
        r.confirmationOrder > 0 &&
        (!dateCorrection ||
          (r.transactionDate < plan.after.transactionDate &&
            zero(r.forgivenAfter.amount))) &&
        [r.originalForgiven, r.forgivenBefore, r.forgivenAfter].every((m) =>
          money(m, true),
        ) &&
        (cancelled
          ? zero(r.forgivenAfter.amount)
          : !subtractExactDecimals(
              r.originalForgiven.amount,
              r.forgivenBefore.amount,
            ).startsWith("-")) &&
        subtractExactDecimals(
          r.forgivenAfter.amount,
          r.forgivenBefore.amount,
        ).startsWith("-"),
    ) ||
    !plan.after.obligations.every((after) => {
      const old = identities.find((o) => o.id === after.id);
      const forgivenessReduction = subtractExactDecimals(
        old?.forgiven.amount ?? "0",
        after.forgiven.amount,
      );
      const cashReduced =
        old && !correctionEqual(old.cashPaid.amount, after.cashPaid.amount);
      const creditRows = applications.filter(
        (a) => a.obligationId === after.id,
      );
      const creditRestored = creditRows.some((a) => !zero(a.restored.amount));
      const released = cashReduced || creditRestored;
      return (
        correctionEqual(
          old?.creditApplied.amount ?? "0",
          sum(creditRows.map((a) => a.appliedBefore.amount)),
        ) &&
        correctionEqual(
          after.creditApplied.amount,
          sum(creditRows.map((a) => a.appliedAfter.amount)),
        ) &&
        correctionEqual(
          forgivenessReduction,
          sum(
            restatements
              .filter((r) => r.obligationId === after.id)
              .map((r) =>
                subtractExactDecimals(
                  r.forgivenBefore.amount,
                  r.forgivenAfter.amount,
                ),
              ),
          ),
        ) &&
        (dateCorrection ||
          ((!released || zero(after.forgiven.amount)) &&
            ((zero(forgivenessReduction) && !released) ||
              zero(after.remaining.amount))))
      );
    })
  )
    return false;
  const positions = plan.participantPositions ?? [];
  const returnedOrigins = plan.returnedCreditOrigins ?? [];
  const appliedOrigins = plan.appliedCreditOrigins ?? [];
  if (
    positions.length !==
      (cancelled ||
      dateCorrection ||
      plan.debtorAttribution ||
      applications.length ||
      returnedOrigins.length
        ? plan.after.obligations.length
        : 0) ||
    !unique(positions.map((p) => p.participantId)) ||
    !positions.every((p) => {
      const after = plan.after.obligations.find(
        (o) => o.participantId === p.participantId,
      );
      const before = identities.find((o) => o.id === after?.id);
      return (
        after &&
        [
          p.outstandingReceivablesBefore,
          p.outstandingReceivablesAfter,
          p.availableCreditBefore,
          p.availableCreditAfter,
        ].every((m) => money(m, true)) &&
        correctionEqual(
          subtractExactDecimals(
            p.outstandingReceivablesAfter.amount,
            p.outstandingReceivablesBefore.amount,
          ),
          subtractExactDecimals(
            after.remaining.amount,
            before?.remaining.amount ?? "0",
          ),
        ) &&
        correctionEqual(
          subtractExactDecimals(
            p.availableCreditAfter.amount,
            p.availableCreditBefore.amount,
          ),
          sum([
            ...releases
              .filter((r) => r.obligationId === after.id)
              .map((r) => r.released.amount),
            ...applications
              .filter((a) => a.obligationId === after.id)
              .map((a) => a.restored.amount),
          ]),
        )
      );
    })
  )
    return false;
  if (
    (!cancelled &&
      !dateCorrection &&
      !plan.debtorAttribution &&
      appliedOrigins.length > 0) ||
    appliedOrigins.some(
      (item) =>
        item.origin.hasReturnedCredit ||
        item.returns.length ||
        !item.applications.length,
    ) ||
    returnedOrigins.some(
      (item) => !item.origin.hasReturnedCredit || !item.returns.length,
    ) ||
    !unique(
      [...returnedOrigins, ...appliedOrigins].map(
        ({ origin }) => origin.settlementId,
      ),
    ) ||
    ![...returnedOrigins, ...appliedOrigins].every(
      ({
        origin,
        receiptAmount,
        retainedAfter,
        availableAfter,
        returns,
        applications,
      }) => {
        if (
          origin.ledgerId !== ledgerId ||
          !identities.some((o) => o.participantId === origin.participantId) ||
          !validCorrectionReturns(returns, origin, unit) ||
          ![
            receiptAmount,
            retainedAfter,
            availableAfter,
            origin.amount,
            origin.available,
            ...applications.flatMap((a) => [
              a.originalApplied,
              a.appliedBefore,
              a.appliedAfter,
              a.released,
            ]),
          ].every((m) => money(m, true))
        )
          return false;
        const returned = returns.map((item) => item.originAmount.amount);
        return (
          correctionEqual(
            origin.amount.amount,
            sum([
              origin.available.amount,
              ...returned,
              ...applications.map((a) => a.appliedBefore.amount),
            ]),
          ) &&
          correctionEqual(
            retainedAfter.amount,
            sum([
              availableAfter.amount,
              ...returned,
              ...applications.map((a) => a.appliedAfter.amount),
            ]),
          )
        );
      },
    )
  )
    return false;
  const delta = new Map<string, string>();
  for (const [sign, effects] of [
    [-1, plan.financialEffectsBefore],
    [1, plan.financialEffectsAfter],
  ] as const)
    for (const e of effects)
      for (const m of e.movements) {
        const v =
          sign === 1
            ? m.amount.amount
            : subtractExactDecimals("0", m.amount.amount);
        delta.set(m.accountId, sum([delta.get(m.accountId) ?? "0", v]));
      }
  for (const restatement of restatements) {
    const obligation = identities.find(
      (o) => o.id === restatement.obligationId,
    )!;
    const reduction = subtractExactDecimals(
      restatement.forgivenBefore.amount,
      restatement.forgivenAfter.amount,
    );
    delta.set(
      obligation.receivableAccountId,
      sum([delta.get(obligation.receivableAccountId) ?? "0", reduction]),
    );
  }
  for (const consequence of [...releases, ...applications])
    for (const movement of consequence.financialEffect?.movements ?? [])
      delta.set(
        movement.accountId,
        sum([delta.get(movement.accountId) ?? "0", movement.amount.amount]),
      );
  return (
    [...delta.keys()].every((id) =>
      plan.accountEffects.some((a) => a.accountId === id),
    ) &&
    plan.accountEffects.every((a) =>
      correctionEqual(
        subtractExactDecimals(a.balanceAfter.amount, a.balanceBefore.amount),
        delta.get(a.accountId) ?? "0",
      ),
    )
  );
}
export function parseCorrectionPreview(
  data: unknown,
  ledgerId: string,
  draft: PreviewFinanceAdvanceCorrectionBody,
) {
  return AdvanceCorrectionPreview.refine(
    (plan) =>
      validPlan(plan, ledgerId) &&
      plan.advanceId === draft.advanceId &&
      plan.reason === correctionText(draft.reason) &&
      "kind" in draft === (plan.after.cancelled === true) &&
      ("kind" in draft
        ? plan.after.cancelled === true
        : "correctedTransactionDate" in draft
          ? !plan.debtorAttribution &&
            plan.before.transactionDate !== draft.correctedTransactionDate &&
            plan.after.transactionDate === draft.correctedTransactionDate
          : plan.debtorAttribution?.originalParticipantId ===
              draft.debtorAttribution?.originalParticipantId &&
            plan.debtorAttribution?.correctedParticipantId ===
              draft.debtorAttribution?.correctedParticipantId &&
            plan.after.fundingAccountId === draft.fundingAccountId &&
            plan.after.transactionDate === draft.transactionDate &&
            plan.after.note ===
              (draft.note == null
                ? null
                : correctionText(draft.note) || null) &&
            plan.after.amount.currency === draft.amount.currency &&
            correctionEqual(plan.after.amount.amount, draft.amount.amount) &&
            correctionEqual(
              plan.after.ownerShare.amount,
              draft.ownerShare.amount,
            ) &&
            plan.after.obligations.filter((o) => !zero(o.principal.amount))
              .length === draft.participantShares.length &&
            draft.participantShares.every((s) =>
              plan.after.obligations.some(
                (o) =>
                  o.participantId === s.participantId &&
                  o.principal.currency === s.amount.currency &&
                  correctionEqual(o.principal.amount, s.amount.amount),
              ),
            )),
  ).parse(data);
}
export function parseCorrection(
  data: unknown,
  ledgerId: string,
  advanceId: string,
  id?: string,
) {
  return AdvanceCorrectionResponse.refine(
    (p) =>
      p.ledgerId === ledgerId &&
      p.advanceId === advanceId &&
      (!id || p.id === id) &&
      p.revision > 0 &&
      validPlan(p, ledgerId),
  ).parse(data);
}
