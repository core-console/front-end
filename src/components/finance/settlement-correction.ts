import { z } from "zod";
import {
  CreateFinanceSettlementCorrectionBody,
  PreviewFinanceSettlementCorrectionBody,
  SettlementCorrectionPreview,
  SettlementCorrectionResponse,
  type MoneyResponse,
} from "@/api/generated/schemas";
import { correctionEqual as equal, correctionText } from "./advance-correction";
import { validCorrectionReturns } from "./correction-return-facts";
import { subtractExactDecimals as subtract } from "./finance-decimal";
import type { SettlementSource } from "./settlement-source";

// Match P's trimmed Unicode code-point limit without changing authored recovery text.
const reason = z.string().refine((value) => {
  const length = [...correctionText(value)].length;
  return length > 0 && length <= 500;
});
export const settlementCancellationDraft =
  PreviewFinanceSettlementCorrectionBody.options[3].extend({ reason });
export const settlementCorrectionDraft = z.union([
  PreviewFinanceSettlementCorrectionBody.options[0].extend({ reason }),
  PreviewFinanceSettlementCorrectionBody.options[1].extend({ reason }),
  PreviewFinanceSettlementCorrectionBody.options[2].extend({ reason }),
]);
export const settlementCorrectionCommand = z.union([
  CreateFinanceSettlementCorrectionBody.options[0].extend({ reason }),
  CreateFinanceSettlementCorrectionBody.options[1].extend({ reason }),
  CreateFinanceSettlementCorrectionBody.options[2].extend({ reason }),
  CreateFinanceSettlementCorrectionBody.options[3].extend({ reason }),
]);

const sum = (values: string[]) =>
  values.reduce((a, b) => subtract(a, subtract("0", b)), "0");
const unique = (ids: string[]) => new Set(ids).size === ids.length;
export function settlementCorrectionEligible(source: SettlementSource) {
  return (
    !source.cancelled &&
    (!("kind" in source) ||
      source.kind === "combined" ||
      source.kind === "forgiveness")
  );
}

function effectiveReceiptAmount(source: SettlementSource) {
  return (
    ("effectiveCashAmount" in source ? source.effectiveCashAmount : null)
      ?.amount ?? source.amount.amount
  );
}

export function settlementAccountCorrectionEligible(source: SettlementSource) {
  return (
    settlementCorrectionEligible(source) &&
    "receivingAccountId" in source &&
    /[1-9]/.test(effectiveReceiptAmount(source))
  );
}

function validCreditCorrection(
  p: SettlementCorrectionPreview,
  ledgerId: string,
) {
  const credit = p.creditCorrection;
  if (!credit) return true;
  const { origin, applications, participantPosition } = credit;
  const returns = credit.returns ?? [];
  const directCash = credit.directCashReleasedForReturns;
  if (
    origin.ledgerId !== ledgerId ||
    origin.settlementId !== p.settlementId ||
    origin.participantId !== p.participantId ||
    origin.receivingAccountId !== p.receivingAccountId ||
    origin.confirmationOrder !== p.confirmationOrder ||
    origin.transactionDate !== p.transactionDate ||
    origin.confirmedAt !== p.originalConfirmedAt ||
    Boolean(origin.hasReturnedCredit) !== returns.length > 0 ||
    (!p.receivingAccountChange && returns.length > 0 !== Boolean(directCash)) ||
    participantPosition.participantId !== p.participantId ||
    (!p.receivingAccountChange &&
      !p.correctedTransactionDate &&
      applications.length === 0 &&
      returns.length === 0) ||
    !validCorrectionReturns(returns, origin, p.before.amount.currency)
  )
    return false;
  const monies = [
    origin.amount,
    origin.available,
    credit.availableAfter,
    participantPosition.outstandingReceivablesBefore,
    participantPosition.outstandingReceivablesAfter,
    participantPosition.availableCreditBefore,
    participantPosition.availableCreditAfter,
    ...(directCash ? [directCash] : []),
    ...applications.flatMap((a) => [
      a.originalApplied,
      a.appliedBefore,
      a.appliedAfter,
      a.released,
    ]),
  ];
  if (
    !monies.every(
      (m) =>
        m.currency === p.before.amount.currency &&
        /^\d+(?:\.\d+)?$/.test(m.amount),
    )
  )
    return false;
  const before = new Map(p.obligationsBefore.map((o) => [o.id, o]));
  const after = new Map(p.obligationsAfter.map((o) => [o.id, o]));
  const releases = new Map<string, string>();
  const effects = new Map(
    p.financialEffectsAfter.map((e) => [e.transactionId, e]),
  );
  for (const a of applications) {
    if (
      !before.has(a.obligationId) ||
      !after.has(a.obligationId) ||
      !equal(
        subtract(a.appliedBefore.amount, a.appliedAfter.amount),
        a.released.amount,
      )
    )
      return false;
    if (equal(a.released.amount, "0")) {
      if (a.restatementTransactionId) return false;
    } else {
      const effect =
        a.restatementTransactionId && effects.get(a.restatementTransactionId);
      if (
        !effect ||
        effect.kind !== "internalTransfer" ||
        effect.transactionDate !== a.transactionDate
      )
        return false;
    }
    releases.set(
      a.obligationId,
      sum([releases.get(a.obligationId) ?? "0", a.released.amount]),
    );
  }
  const returned = returns.map((r) => r.originAmount.amount);
  return (
    equal(origin.amount.amount, p.before.retainedCredit.amount) &&
    equal(
      origin.available.amount,
      subtract(
        origin.amount.amount,
        sum([...returned, ...applications.map((a) => a.appliedBefore.amount)]),
      ),
    ) &&
    equal(
      credit.availableAfter.amount,
      subtract(
        p.after.retainedCredit.amount,
        sum([...returned, ...applications.map((a) => a.appliedAfter.amount)]),
      ),
    ) &&
    [...releases].every(([id, released]) =>
      equal(
        subtract(
          before.get(id)!.creditApplied.amount,
          after.get(id)!.creditApplied.amount,
        ),
        released,
      ),
    )
  );
}

function validCashPlan(p: SettlementCorrectionPreview, ledgerId: string) {
  const currency = p.before.amount.currency;
  const money = (m: MoneyResponse, nonnegative = true) =>
    m.currency === currency &&
    /^-?\d+(?:\.\d+)?$/.test(m.amount) &&
    (!nonnegative || !m.amount.startsWith("-"));
  if (!/^[0-9a-f]{64}$/.test(p.previewToken) || p.confirmationOrder < 1)
    return false;
  const affectedIds = new Set([
    ...p.before.allocations.map((a) => a.obligationId),
    ...(p.creditCorrection?.applications.map((a) => a.obligationId) ?? []),
  ]);
  if (
    !unique(p.before.allocations.map((a) => a.obligationId)) ||
    p.after.allocations.length !== p.before.allocations.length ||
    p.obligationsBefore.length !== affectedIds.size ||
    p.obligationsAfter.length !== affectedIds.size ||
    !unique(p.accountEffects.map((a) => a.accountId))
  )
    return false;
  for (const [facts, obligations] of [
    [p.before, p.obligationsBefore],
    [p.after, p.obligationsAfter],
  ] as const) {
    if (
      ![facts.amount, facts.retainedCredit, facts.acceptedSurplus].every((m) =>
        money(m),
      ) ||
      !equal(
        facts.amount.amount,
        sum([
          ...facts.allocations.map((a) => a.cashPaid.amount),
          facts.retainedCredit.amount,
          facts.acceptedSurplus.amount,
        ]),
      )
    )
      return false;
    for (const [i, a] of facts.allocations.entries()) {
      const original = p.before.allocations[i]!;
      if (
        a.obligationId !== original.obligationId ||
        a.position !== original.position ||
        (i > 0 && a.position <= facts.allocations[i - 1]!.position) ||
        !money(a.cashPaid) ||
        !money(a.originalCashPaid) ||
        !equal(a.originalCashPaid.amount, original.originalCashPaid.amount) ||
        obligations[i]?.id !== a.obligationId
      )
        return false;
    }
    if (!unique(obligations.map((o) => o.id))) return false;
    for (const o of obligations) {
      if (
        !affectedIds.has(o.id) ||
        o.ledgerId !== ledgerId ||
        (o.participantId !== p.participantId &&
          o.participantId !== p.originalScopeParticipantId) ||
        ![
          o.principal,
          o.cashPaid,
          o.forgiven,
          o.creditApplied,
          o.remaining,
        ].every((m) => money(m)) ||
        !equal(
          o.principal.amount,
          sum([
            o.cashPaid.amount,
            o.forgiven.amount,
            o.creditApplied.amount,
            o.remaining.amount,
          ]),
        )
      )
        return false;
    }
  }
  if (
    !p.obligationsAfter.every((o, i) => {
      const b = p.obligationsBefore[i]!;
      return (
        o.id === b.id &&
        o.advanceId === b.advanceId &&
        o.receivableAccountId === b.receivableAccountId &&
        o.sourceDate === b.sourceDate &&
        equal(o.principal.amount, b.principal.amount) &&
        equal(o.forgiven.amount, b.forgiven.amount) &&
        (p.creditCorrection ||
          equal(o.creditApplied.amount, b.creditApplied.amount)) &&
        equal(
          subtract(o.cashPaid.amount, b.cashPaid.amount),
          subtract(
            p.after.allocations[i]?.cashPaid.amount ?? "0",
            p.before.allocations[i]?.cashPaid.amount ?? "0",
          ),
        )
      );
    })
  )
    return false;
  const delta = new Map<string, string>();
  for (const [effects, negative] of [
    [p.financialEffectsBefore, true],
    [p.financialEffectsAfter, false],
  ] as const) {
    if (!unique(effects.map((e) => e.transactionId))) return false;
    for (const e of effects) {
      if (
        (e.transactionDate !== p.transactionDate &&
          (e.kind !== "internalTransfer" ||
            e.movements.some((m) => m.accountId === p.receivingAccountId))) ||
        !money(e.income) ||
        !unique(e.movements.map((m) => m.accountId)) ||
        !e.movements.every((m) => money(m.amount, false))
      )
        return false;
      for (const m of e.movements)
        delta.set(
          m.accountId,
          sum([
            delta.get(m.accountId) ?? "0",
            negative ? subtract("0", m.amount.amount) : m.amount.amount,
          ]),
        );
    }
  }
  return (
    [...delta.keys()].every((id) =>
      p.accountEffects.some((a) => a.accountId === id),
    ) &&
    p.accountEffects.every(
      (a) =>
        money(a.balanceBefore, false) &&
        money(a.balanceAfter, false) &&
        equal(
          subtract(a.balanceAfter.amount, a.balanceBefore.amount),
          delta.get(a.accountId) ?? "0",
        ),
    )
  );
}
function validAccountPlan(p: SettlementCorrectionPreview, ledgerId: string) {
  const change = p.receivingAccountChange;
  if (
    !change ||
    change.before.id !== p.receivingAccountId ||
    change.before.id === change.after.id
  )
    return false;
  const before = p.accountEffects.find(
    (account) => account.accountId === change.before.id,
  );
  const after = p.accountEffects.find(
    (account) => account.accountId === change.after.id,
  );
  const { amount, currency } = p.before.amount;
  return (
    /^[0-9a-f]{64}$/.test(p.previewToken) &&
    !p.correctedParticipantId &&
    /^\d+(?:\.\d+)?$/.test(amount) &&
    /[1-9]/.test(amount) &&
    JSON.stringify(p.before) === JSON.stringify(p.after) &&
    JSON.stringify(p.obligationsBefore) ===
      JSON.stringify(p.obligationsAfter) &&
    p.obligationsBefore.every((item) => item.ledgerId === ledgerId) &&
    p.accountEffects.length === 2 &&
    !!before &&
    !!after &&
    [before, after].every(
      (account) =>
        account.balanceBefore.currency === currency &&
        account.balanceAfter.currency === currency,
    ) &&
    equal(
      subtract(before.balanceAfter.amount, before.balanceBefore.amount),
      before.nature === "asset" ? subtract("0", amount) : amount,
    ) &&
    equal(
      subtract(after.balanceAfter.amount, after.balanceBefore.amount),
      after.nature === "asset" ? amount : subtract("0", amount),
    )
  );
}

function validPlan(p: SettlementCorrectionPreview, ledgerId: string) {
  if (p.cancellation)
    return (
      /^[0-9a-f]{64}$/.test(p.previewToken) &&
      p.confirmationOrder > 0 &&
      equal(p.after.amount.amount, "0") &&
      [...p.obligationsBefore, ...p.obligationsAfter].every(
        (o) => o.ledgerId === ledgerId,
      ) &&
      p.cancellation.origins.every((row) => row.origin.ledgerId === ledgerId)
    );
  if (!validCreditCorrection(p, ledgerId)) return false;
  if (p.correctedTransactionDate) {
    return (
      /^[0-9a-f]{64}$/.test(p.previewToken) &&
      !!p.originalTransactionDate &&
      p.correctedTransactionDate !== p.transactionDate &&
      !p.receivingAccountChange &&
      !p.correctedParticipantId &&
      p.before.amount.currency === p.after.amount.currency &&
      equal(p.before.amount.amount, p.after.amount.amount) &&
      equal(p.before.acceptedSurplus.amount, p.after.acceptedSurplus.amount) &&
      p.before.categoryId === p.after.categoryId &&
      p.before.allocations.length === p.after.allocations.length &&
      p.after.allocations.every((row, index) => {
        const original = p.before.allocations[index]!;
        return (
          row.position === original.position &&
          row.obligationId === original.obligationId
        );
      }) &&
      [...p.obligationsBefore, ...p.obligationsAfter].every(
        (o) => o.ledgerId === ledgerId,
      )
    );
  }
  if (p.receivingAccountChange) return validAccountPlan(p, ledgerId);
  if (p.correctedParticipantId) {
    const positions = p.participantPositions ?? [];
    const selected = new Set(p.selectedObligationIds);
    return (
      p.participantId !== p.correctedParticipantId &&
      !p.creditCorrection?.returns?.length &&
      p.before.amount.currency === p.after.amount.currency &&
      equal(p.before.amount.amount, p.after.amount.amount) &&
      equal(p.before.acceptedSurplus.amount, p.after.acceptedSurplus.amount) &&
      p.before.categoryId === p.after.categoryId &&
      positions.length === 2 &&
      positions.some((row) => row.participantId === p.participantId) &&
      positions.some((row) => row.participantId === p.correctedParticipantId) &&
      p.before.allocations.length === p.after.allocations.length &&
      p.after.allocations.every((row, index) => {
        const original = p.before.allocations[index]!;
        return (
          row.position === original.position &&
          row.obligationId === original.obligationId &&
          (!selected.size || selected.has(row.obligationId)) &&
          equal(row.cashPaid.amount, "0") &&
          (!row.forgiven || equal(row.forgiven.amount, "0"))
        );
      }) &&
      [...p.obligationsBefore, ...p.obligationsAfter].every(
        (o) => o.ledgerId === ledgerId,
      ) &&
      equal(
        p.after.amount.amount,
        sum([p.after.retainedCredit.amount, p.after.acceptedSurplus.amount]),
      )
    );
  }
  if (p.participantPositions?.length) return false;
  if (!p.before.forgivenessAmount) return validCashPlan(p, ledgerId);
  const selected = new Set(p.selectedObligationIds);
  const downstream = new Set(
    p.creditCorrection?.applications.map((a) => a.obligationId),
  );
  return (
    !!p.after.forgivenessAmount &&
    selected.size > 0 &&
    [...p.before.allocations, ...p.after.allocations].every((a) =>
      selected.has(a.obligationId),
    ) &&
    [...p.obligationsBefore, ...p.obligationsAfter].every(
      (o) =>
        (selected.has(o.id) || downstream.has(o.id)) &&
        o.ledgerId === ledgerId &&
        (o.participantId === p.participantId ||
          o.participantId === p.originalScopeParticipantId),
    )
  );
}
export function parseSettlementCorrectionPreview(
  data: unknown,
  source: SettlementSource,
  draft: z.infer<typeof settlementCorrectionDraft>,
) {
  return SettlementCorrectionPreview.refine(
    (p) =>
      settlementCorrectionEligible(source) &&
      !p.cancellation &&
      validPlan(p, source.ledgerId) &&
      p.settlementId === source.id &&
      p.settlementId === draft.settlementId &&
      p.participantId === source.participantId &&
      p.receivingAccountId ===
        ("receivingAccountId" in source ? source.receivingAccountId : null) &&
      p.transactionDate === source.transactionDate &&
      p.originalConfirmedAt === source.confirmedAt &&
      p.confirmationOrder === source.confirmationOrder &&
      p.before.amount.currency === source.amount.currency &&
      p.reason === correctionText(draft.reason) &&
      ("correctedReceivingAccountId" in draft
        ? settlementAccountCorrectionEligible(source) &&
          p.receivingAccountChange?.after.id ===
            draft.correctedReceivingAccountId &&
          equal(p.before.amount.amount, effectiveReceiptAmount(source))
        : "correctedTransactionDate" in draft
          ? p.correctedTransactionDate === draft.correctedTransactionDate &&
            p.originalTransactionDate ===
              ("originalTransactionDate" in source
                ? (source.originalTransactionDate ?? source.transactionDate)
                : source.transactionDate)
          : !p.correctedTransactionDate &&
            !p.receivingAccountChange &&
            (p.correctedParticipantId ?? undefined) ===
              draft.correctedParticipantId &&
            p.after.amount.currency === draft.amount.currency &&
            equal(p.after.amount.amount, draft.amount.amount) &&
            (draft.correctedParticipantId
              ? !p.after.forgivenessAmount ||
                equal(p.after.forgivenessAmount.amount, "0")
              : draft.forgivenessAmount
                ? p.after.forgivenessAmount?.currency ===
                    draft.forgivenessAmount.currency &&
                  equal(
                    p.after.forgivenessAmount.amount,
                    draft.forgivenessAmount.amount,
                  )
                : !p.after.forgivenessAmount) &&
            p.excessDisposition === draft.excessDisposition &&
            (Boolean(draft.correctedParticipantId) ||
              p.after.categoryId === draft.categoryId)) &&
      JSON.stringify(p.selectedObligationIds) ===
        JSON.stringify(
          "selectedObligationIds" in source
            ? source.selectedObligationIds
            : null,
        ),
  ).parse(data);
}

export function parseSettlementCancellationPreview(
  data: unknown,
  source: SettlementSource,
  draft: z.infer<typeof settlementCancellationDraft>,
) {
  const targetKind =
    "kind" in source &&
    (source.kind === "creditApplication" || source.kind === "creditReturn")
      ? source.kind
      : "standard";
  return SettlementCorrectionPreview.refine(
    (p) =>
      validPlan(p, source.ledgerId) &&
      p.cancellation?.targetKind === targetKind &&
      p.cancellation.cashDidNotOccur === draft.cashDidNotOccur &&
      p.settlementId === source.id &&
      p.settlementId === draft.settlementId &&
      p.participantId === source.participantId &&
      p.confirmationOrder === source.confirmationOrder &&
      p.originalConfirmedAt === source.confirmedAt &&
      p.transactionDate === source.transactionDate &&
      p.before.amount.currency === source.amount.currency &&
      p.reason === correctionText(draft.reason),
  ).parse(data);
}
export function parseSettlementCorrection(
  data: unknown,
  ledgerId: string,
  settlementId: string,
  id?: string,
) {
  return SettlementCorrectionResponse.refine(
    (p) =>
      p.ledgerId === ledgerId &&
      p.settlementId === settlementId &&
      (!id || p.id === id) &&
      p.revision > 0 &&
      !p.cancellation?.blockedReasons.length &&
      validPlan(p, ledgerId),
  ).parse(data);
}

export function parseSettlementCorrectionHistory(
  data: unknown[],
  ledgerId: string,
  settlementId: string,
) {
  const rows = data.map((row) =>
    parseSettlementCorrection(row, ledgerId, settlementId),
  );
  if (
    !unique(rows.map((row) => row.id)) ||
    rows.some((row, index) => row.revision !== index + 1)
  )
    throw new Error("Invalid Correction history order.");
  return rows;
}
