import { messages } from "@/lib/i18n";

import { z } from "zod";

import {
  CreateFinanceLedgerBody,
  CreateFinanceAccountBody,
  CreateFinanceCategoryBody,
  CreateFinanceTransactionBody,
  CreateBalanceAdjustmentBody,
  CreateFinanceAdvanceBody,
  CreateFinanceSettlementBody,
} from "@/api/generated/schemas";
import { resolveApiBaseUrl } from "@/config/env";
import { settlementCorrectionCommand } from "./settlement-correction";
import { correctionCommandBody } from "./advance-correction";
import { settlementCommandBody } from "./settlement-command-schema";
import {
  equalJson,
  submissionResolutionSchema,
  validResolution,
  type SubmissionResolution,
} from "./submission-evidence";

const recoveryCopy = messages.finance.quickEntry.recovery;

export const submissionDatabaseName = "core-console.finance.submissions";
const storeName = "submissions";
export const journalChangedEvent = "finance-submissions-changed";

// Only authored recovery guidance may be presented to users. Parser, browser,
// and transport exceptions can contain response content or internal details.
export class SubmissionRecoveryError extends Error {
  readonly localizedMessage: string;

  constructor(message: string, localizedMessage: string = recoveryCopy.failed) {
    super(message);
    this.localizedMessage = localizedMessage;
  }
}

export const normalizedApiBaseUrl = resolveApiBaseUrl;

const namespaceSchema = z.strictObject({
  apiBaseUrl: z.url().refine((value) => normalizedApiBaseUrl(value) === value),
  ownerId: z.uuid(),
});
export type SubmissionNamespace = z.infer<typeof namespaceSchema>;
const commandShape = {
  ...namespaceSchema.shape,
  localSchemaVersion: z.literal(1),
  submissionId: z.uuidv4(),
  preparedAt: z.iso.datetime(),
  integrityBlocked: z.boolean(),
};
const ledgerCommand = z.strictObject({
  operation: z.literal("createFinanceLedger"),
  endpoint: z.literal("/finance/ledgers"),
  targetLedgerId: z.null(),
  body: CreateFinanceLedgerBody,
  workflow: z.enum(["onboarding", "additional"]),
});
// OpenAPI maxLength counts Unicode code points; generated JS .max counts UTF-16 units.
const nestedCreateName = z.string().refine((value) => [...value].length <= 100);
const accountCommand = z.strictObject({
  operation: z.literal("createFinanceAccount"),
  endpoint: z.string(),
  targetLedgerId: z.uuid(),
  body: CreateFinanceAccountBody.extend({
    name: nestedCreateName,
  }),
  workflow: z.literal("account"),
});
const categoryCommand = z.strictObject({
  operation: z.literal("createFinanceCategory"),
  endpoint: z.string(),
  targetLedgerId: z.uuid(),
  body: CreateFinanceCategoryBody.extend({
    name: nestedCreateName,
  }),
  workflow: z.literal("category"),
});
const transactionCommand = z.strictObject({
  operation: z.literal("createFinanceTransaction"),
  endpoint: z.string(),
  targetLedgerId: z.uuid(),
  body: CreateFinanceTransactionBody,
  workflow: z.enum(["quickEntry", "transaction", "internalTransfer"]),
});
const adjustmentCommand = z.strictObject({
  operation: z.literal("createBalanceAdjustment"),
  endpoint: z.string(),
  targetLedgerId: z.uuid(),
  body: CreateBalanceAdjustmentBody,
  workflow: z.literal("balanceAdjustment"),
});
const advanceCommand = z.strictObject({
  operation: z.literal("createFinanceAdvance"),
  endpoint: z.string(),
  targetLedgerId: z.uuid(),
  body: CreateFinanceAdvanceBody,
  workflow: z.literal("advance"),
});
const settlementCommand = z.strictObject({
  operation: z.literal("createFinanceSettlement"),
  endpoint: z.string(),
  targetLedgerId: z.uuid(),
  body: settlementCommandBody,
  workflow: z.literal("settlement"),
});
const correctionCommand = z.strictObject({
  operation: z.literal("createFinanceAdvanceCorrection"),
  endpoint: z.string(),
  targetLedgerId: z.uuid(),
  body: correctionCommandBody,
  workflow: z.literal("advanceCorrection"),
});
const receiptCorrectionCommand = z.strictObject({
  operation: z.literal("createFinanceSettlementCorrection"),
  endpoint: z.string(),
  targetLedgerId: z.uuid(),
  body: settlementCorrectionCommand,
  workflow: z.literal("settlementCorrection"),
});

function settlementCorrectionCommandVersion(
  body: z.infer<typeof settlementCorrectionCommand>,
) {
  if ("kind" in body) return "6";
  if ("correctedTransactionDate" in body) return "5";
  if ("correctedReceivingAccountId" in body) return "4";
  if (body.correctedParticipantId) return "3";
  return body.forgivenessAmount ? "2" : "1";
}
function advanceCorrectionCommandVersion(
  body: z.infer<typeof correctionCommandBody>,
) {
  if ("kind" in body) return "4";
  if ("correctedTransactionDate" in body) return "3";
  return body.debtorAttribution ? "2" : "1";
}
export type CreateSubmissionCommand =
  | Omit<z.infer<typeof receiptCorrectionCommand>, "endpoint">
  | Omit<z.infer<typeof correctionCommand>, "endpoint">
  | Omit<z.infer<typeof ledgerCommand>, "endpoint">
  | Omit<z.infer<typeof accountCommand>, "endpoint">
  | Omit<z.infer<typeof categoryCommand>, "endpoint">
  | Omit<z.infer<typeof transactionCommand>, "endpoint">
  | Omit<z.infer<typeof adjustmentCommand>, "endpoint">
  | Omit<z.infer<typeof advanceCommand>, "endpoint">
  | Omit<z.infer<typeof settlementCommand>, "endpoint">;
function recordsFor<T extends z.ZodRawShape, V extends z.ZodType>(
  shape: T,
  commandVersion: V,
) {
  return z.discriminatedUnion("state", [
    z.strictObject({
      ...commandShape,
      ...shape,
      commandVersion,
      state: z.literal("unresolved"),
    }),
    z.strictObject({
      ...commandShape,
      ...shape,
      commandVersion,
      state: z.literal("resolved"),
      resolution: submissionResolutionSchema,
    }),
  ]);
}
const recordSchema = z
  .discriminatedUnion("operation", [
    recordsFor(
      receiptCorrectionCommand.shape,
      z.enum(["1", "2", "3", "4", "5", "6"]),
    ),
    recordsFor(correctionCommand.shape, z.enum(["1", "2", "3", "4"])),
    recordsFor(ledgerCommand.shape, z.literal("1")),
    recordsFor(accountCommand.shape, z.literal("1")),
    recordsFor(categoryCommand.shape, z.literal("1")),
    recordsFor(transactionCommand.shape, z.literal("1")),
    recordsFor(adjustmentCommand.shape, z.literal("1")),
    recordsFor(advanceCommand.shape, z.enum(["1", "2"])),
    recordsFor(
      settlementCommand.shape,
      z.enum(["1", "2", "3", "4", "5", "6", "7", "8"]),
    ),
  ])
  .refine(
    (record) =>
      record.operation !== "createFinanceSettlementCorrection" ||
      record.commandVersion === settlementCorrectionCommandVersion(record.body),
    "Settlement Correction grammar does not match its command version.",
  )
  .refine(
    (record) =>
      record.operation !== "createFinanceAdvanceCorrection" ||
      record.commandVersion === advanceCorrectionCommandVersion(record.body),
    "Advance Correction grammar does not match its command version.",
  )
  .refine(
    (record) =>
      record.operation !== "createFinanceAdvance" ||
      (record.commandVersion === "2") === "participantShares" in record.body,
    "Advance grammar does not match its command version.",
  )
  .refine(
    (record) =>
      record.operation !== "createFinanceSettlement" ||
      record.commandVersion === settlementCommandVersion(record.body),
    "Settlement grammar does not match its command version.",
  )
  .refine(
    (record) =>
      record.operation !== "createFinanceTransaction" ||
      (record.body.kind === "internalTransfer") ===
        (record.workflow === "internalTransfer"),
    "Transaction workflow does not match its kind.",
  )
  .refine(
    (record) => record.endpoint === endpointFor(record),
    "Submission endpoint does not match its operation and scope.",
  )
  .refine(
    (record) =>
      record.state === "unresolved" ||
      validResolution(record, record.resolution),
    "Submission evidence does not match its command.",
  );
export type FinanceSubmission = z.infer<typeof recordSchema>;

function settlementCommandVersion(
  body: z.infer<typeof CreateFinanceSettlementBody>,
) {
  if ("kind" in body && body.kind === "creditReturn") return "8";
  if ("kind" in body && body.kind === "creditApplication") return "7";
  if ("kind" in body && body.kind === "combined") return "6";
  if ("kind" in body && body.kind === "forgiveness") return "5";
  if ("selectedObligationIds" in body) return "4";
  if (!("excessDisposition" in body)) return "1";
  return body.excessDisposition === "acceptIncome" ? "3" : "2";
}

export function submissionLabel(
  record: Pick<FinanceSubmission, "operation"> & {
    commandVersion?: FinanceSubmission["commandVersion"];
  },
) {
  switch (record.operation) {
    case "createFinanceSettlementCorrection":
      if (record.commandVersion === "6") return "Settlement cancellation";
      if (record.commandVersion === "4") return "Receiving Account Correction";
      if (record.commandVersion === "5") return "Settlement date Correction";
      if (record.commandVersion === "3")
        return "Settlement attribution Correction";
      return record.commandVersion === "2"
        ? "Settlement Correction"
        : "Cash repayment Correction";
    case "createFinanceAdvanceCorrection":
      if (record.commandVersion === "4") return "Advance cancellation";
      return record.commandVersion === "2"
        ? "Debtor attribution Correction"
        : "Advance Correction";
    case "createFinanceLedger":
      return "Ledger";
    case "createFinanceAccount":
      return "Account";
    case "createFinanceCategory":
      return "Category";
    case "createFinanceTransaction":
      return "Transaction";
    case "createBalanceAdjustment":
      return "Balance Adjustment";
    case "createFinanceAdvance":
      return "Advance";
    case "createFinanceSettlement":
      return "Settlement";
  }
}

export function isQuickEntrySubmission(command: CreateSubmissionCommand) {
  return (
    command.operation === "createFinanceTransaction" &&
    command.workflow === "quickEntry" &&
    command.body.kind !== "internalTransfer"
  );
}

export function rejectionMessage(record: FinanceSubmission) {
  if (record.operation === "createFinanceSettlementCorrection")
    return `The ${submissionLabel(record)} was rejected without financial effects. Preserve the draft, request a fresh complete preview and confirm again.`;
  if (
    record.operation === "createFinanceAdvanceCorrection" &&
    record.commandVersion === "4"
  )
    return "The Advance cancellation was rejected without financial effects. Keep the reason and review a fresh preview before confirming again.";
  if (record.operation === "createFinanceAdvanceCorrection")
    return "The Advance Correction was rejected without financial effects. Preserve the corrected facts, refresh dependencies and the complete preview, then explicitly confirm again. Some linked settlement consequences require a separate correction.";
  if (
    record.operation === "createFinanceSettlement" &&
    "kind" in record.body &&
    record.body.kind === "creditReturn"
  )
    return "The credit return was rejected without financial effects. Preserve the draft, refresh the preview and review current paying Account, credit availability and ordered origins before a deliberate new confirmation.";
  if (record.operation === "createFinanceSettlement")
    return `${"kind" in record.body && record.body.kind === "creditApplication" ? "The credit application" : "kind" in record.body && record.body.kind === "combined" ? "The combined Settlement" : "kind" in record.body ? "The forgiveness" : "The repayment"} was rejected without financial effects. Preserve the draft, refresh the preview and review current Allocations before a deliberate new confirmation.`;
  if (record.operation === "createFinanceAdvance") {
    const stale =
      record.state === "resolved" &&
      record.resolution.kind === "receipt" &&
      record.resolution.receipt.outcome.kind === "rejected" &&
      record.resolution.receipt.outcome.problem.code ===
        "finance_advance_preview_stale";
    return stale
      ? "The Advance preview is stale. The original action was rejected without financial effects. Refresh the preview and review current consequences before a new confirmation."
      : "The Advance was rejected without financial effects. Refresh dependencies and the preview before a new confirmation.";
  }
  if (isQuickEntrySubmission(record)) return recoveryCopy.rejectedGuidance;
  if (record.operation === "createBalanceAdjustment")
    return "The Balance Adjustment command was rejected. Review current Account context before creating a new submission.";
  if (record.operation === "createFinanceTransaction")
    return "The Transaction command was rejected. Review the draft before creating a new submission.";
  return record.operation === "createFinanceAccount"
    ? "The Account command was rejected. Review the draft before creating a new submission."
    : `A ${submissionLabel(record)} with this name already exists.`;
}

function endpointFor(command: CreateSubmissionCommand) {
  switch (command.operation) {
    case "createFinanceSettlementCorrection":
      return `/finance/ledgers/${command.targetLedgerId}/settlement-corrections`;
    case "createFinanceAdvanceCorrection":
      return `/finance/ledgers/${command.targetLedgerId}/advance-corrections`;
    case "createFinanceLedger":
      return "/finance/ledgers";
    case "createFinanceAccount":
      return `/finance/ledgers/${command.targetLedgerId}/accounts`;
    case "createFinanceCategory":
      return `/finance/ledgers/${command.targetLedgerId}/categories`;
    case "createFinanceTransaction":
      return `/finance/ledgers/${command.targetLedgerId}/transactions`;
    case "createBalanceAdjustment":
      return `/finance/ledgers/${command.targetLedgerId}/balance-adjustments`;
    case "createFinanceAdvance":
      return `/finance/ledgers/${command.targetLedgerId}/advances`;
    case "createFinanceSettlement":
      return `/finance/ledgers/${command.targetLedgerId}/settlements`;
  }
}

export function submissionDescription(record: FinanceSubmission) {
  if (record.operation === "createFinanceSettlementCorrection") {
    if ("kind" in record.body)
      return `Settlement cancellation · ${record.body.settlementId} · Reason ${record.body.reason}`;
    if ("correctedTransactionDate" in record.body)
      return `${submissionLabel(record)} · ${record.body.settlementId} · Effective date ${record.body.correctedTransactionDate} · Reason ${record.body.reason}`;
    if ("correctedReceivingAccountId" in record.body)
      return `${submissionLabel(record)} · ${record.body.settlementId} · Account ${record.body.correctedReceivingAccountId} · Reason ${record.body.reason}`;
    return `${submissionLabel(record)} · ${record.body.settlementId} · Cash ${record.body.amount.amount} ${record.body.amount.currency}${record.body.forgivenessAmount ? ` · Forgiven ${record.body.forgivenessAmount.amount} ${record.body.forgivenessAmount.currency}` : ""} · Reason ${record.body.reason} · Excess ${record.body.excessDisposition} · Category ${record.body.categoryId ?? "Uncategorized"}`;
  }
  if (record.operation === "createFinanceAdvanceCorrection") {
    if ("kind" in record.body)
      return `Advance cancellation · ${record.body.advanceId} · Reason ${record.body.reason}`;
    if ("correctedTransactionDate" in record.body)
      return `Advance date Correction · ${record.body.advanceId} · Effective date ${record.body.correctedTransactionDate} · Reason ${record.body.reason}`;
    return [
      "Advance Correction",
      record.body.advanceId,
      "Reason",
      record.body.reason,
      "Funding",
      record.body.amount.amount,
      record.body.amount.currency,
      "Owner Expense",
      record.body.ownerShare.amount,
      record.body.transactionDate,
    ].join(" · ");
  }
  if (record.operation === "createFinanceSettlement") {
    const receipt = `${record.body.amount.amount} ${record.body.amount.currency} · ${record.body.transactionDate} · Participant ${record.body.participantId}`;
    if ("kind" in record.body && record.body.kind === "creditReturn")
      return `Credit return ${receipt} · Paying Account ${record.body.payingAccountId} · No Income, Expense or receivable change`;
    if ("kind" in record.body && record.body.kind === "creditApplication")
      return `Credit application ${receipt} · Selected Obligations ${record.body.selectedObligationIds.join(", ")} · No new cash, Income, Expense or forgiveness`;
    if ("kind" in record.body) {
      const action =
        record.body.kind === "combined"
          ? `Combined Settlement · Cash received ${receipt} · Forgiveness ${record.body.forgivenessAmount.amount} ${record.body.forgivenessAmount.currency}`
          : `Forgiveness ${receipt}`;
      return `${action} · Reason ${record.body.reason} · Selected Obligations ${record.body.selectedObligationIds.join(", ")}`;
    }
    if (
      "excessDisposition" in record.body &&
      record.body.excessDisposition === "acceptIncome"
    ) {
      const classification = record.body.categoryAllocations[0]!;
      return `${receipt} · Accepted Income ${classification.amount.amount} ${classification.amount.currency} · Category ${classification.categoryId ?? "Uncategorized"}`;
    }
    return receipt;
  }
  if (record.operation === "createFinanceAdvance")
    return `${record.body.amount.amount} ${record.body.amount.currency} · ${record.body.transactionDate} · Participants ${"participantShares" in record.body ? record.body.participantShares.map((share) => share.participantId).join(", ") : record.body.participantId}`;
  if (record.operation === "createBalanceAdjustment")
    return `Target ${record.body.targetBalance.amount} ${record.body.targetBalance.currency} · ${record.body.transactionDate}`;
  if (record.operation !== "createFinanceTransaction") return record.body.name;
  const money =
    record.body.kind === "internalTransfer"
      ? record.body.amount
      : record.body.economicAmount;
  return `${record.body.kind === "internalTransfer" ? "Internal Transfer" : record.body.kind === "income" ? "Income" : "Expense"} ${money.amount} ${money.currency} · ${record.body.transactionDate}`;
}

const key = (record: SubmissionNamespace & { submissionId: string }) => [
  record.apiBaseUrl,
  record.ownerId,
  record.submissionId,
];

async function openJournal(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) {
      reject(
        new SubmissionRecoveryError(
          "Browser storage is unavailable. Enable IndexedDB before creating in Finance.",
          recoveryCopy.storageUnavailable,
        ),
      );
      return;
    }
    const request = indexedDB.open(submissionDatabaseName, 1);
    let blocked = false;
    request.onupgradeneeded = (event) => {
      // Version 1 has no predecessor. Future migrations must preserve every command.
      if (event.oldVersion === 0) {
        request.result.createObjectStore(storeName, {
          keyPath: ["apiBaseUrl", "ownerId", "submissionId"],
        });
      }
    };
    request.onblocked = () => {
      blocked = true;
      reject(
        new SubmissionRecoveryError(
          "Browser storage upgrade is blocked. Close other Core Console tabs and reload; retained submissions must be preserved.",
          recoveryCopy.storageBlocked,
        ),
      );
    };
    request.onerror = () =>
      reject(
        new SubmissionRecoveryError(
          "Browser storage could not open. Reload without clearing site data.",
          recoveryCopy.storageOpenFailed,
        ),
      );
    request.onsuccess = () => {
      const db = request.result;
      if (blocked) {
        db.close();
        return;
      }
      db.onversionchange = () => {
        db.close();
        window.dispatchEvent(new Event(journalChangedEvent));
      };
      resolve(db);
    };
  });
}

async function transaction<T>(
  mode: IDBTransactionMode,
  action: (store: IDBObjectStore, result: (value: T) => void) => void,
): Promise<T> {
  const db = await openJournal();
  return new Promise((resolve, reject) => {
    let value: T;
    let failure: unknown;
    let tx: IDBTransaction;
    try {
      tx = db.transaction(storeName, mode);
    } catch {
      db.close();
      reject(
        new SubmissionRecoveryError(
          "Browser recovery storage is incompatible. Update or reload Core Console without clearing site data.",
          recoveryCopy.storageIncompatible,
        ),
      );
      return;
    }
    tx.oncomplete = () => {
      db.close();
      resolve(value);
    };
    tx.onabort = () => {
      db.close();
      reject(
        failure instanceof SubmissionRecoveryError
          ? failure
          : new SubmissionRecoveryError(
              "Browser storage write failed. The submitted command remains recoverable; reload without clearing site data.",
              recoveryCopy.storageWriteFailed,
            ),
      );
    };
    tx.onerror = () => {
      /* onabort supplies the transaction result */
    };
    try {
      const store = tx.objectStore(storeName);
      if (
        !equalJson(store.keyPath, ["apiBaseUrl", "ownerId", "submissionId"]) ||
        store.autoIncrement
      )
        throw new SubmissionRecoveryError(
          "Browser recovery storage is incompatible. Update or reload Core Console without clearing site data.",
          recoveryCopy.storageIncompatible,
        );
      action(store, (result) => {
        value = result;
      });
    } catch (error) {
      failure = error;
      tx.abort();
    }
  });
}

function parseStored(value: unknown): FinanceSubmission {
  const parsed = recordSchema.safeParse(value);
  if (!parsed.success)
    throw new SubmissionRecoveryError(
      "A retained submission is incompatible or damaged. Recovery is blocked; do not clear site data. Update or reload Core Console.",
      recoveryCopy.damaged,
    );
  return parsed.data;
}

function notifyJournal() {
  window.dispatchEvent(new Event(journalChangedEvent));
  if (typeof BroadcastChannel !== "undefined") {
    try {
      const channel = new BroadcastChannel(submissionDatabaseName);
      channel.postMessage("changed");
      channel.close();
    } catch {
      /* Notifications are hints; durable rereads remain authoritative. */
    }
  }
}

export async function prepareLedgerSubmission(
  namespace: SubmissionNamespace,
  body: { name: string },
  workflow: "onboarding" | "additional",
): Promise<FinanceSubmission> {
  return prepareSubmission(namespace, {
    operation: "createFinanceLedger",
    targetLedgerId: null,
    body,
    workflow,
  });
}

export async function prepareSubmission(
  namespace: SubmissionNamespace,
  command: CreateSubmissionCommand,
  submissionId = crypto.randomUUID(),
): Promise<FinanceSubmission> {
  const record = recordSchema.parse({
    ...namespaceSchema.parse(namespace),
    localSchemaVersion: 1,
    submissionId,
    commandVersion:
      command.operation === "createFinanceSettlement"
        ? settlementCommandVersion(command.body)
        : command.operation === "createFinanceSettlementCorrection"
          ? settlementCorrectionCommandVersion(command.body)
          : command.operation === "createFinanceAdvanceCorrection"
            ? advanceCorrectionCommandVersion(command.body)
            : command.operation === "createFinanceAdvance" &&
                "participantShares" in command.body
              ? "2"
              : "1",
    ...structuredClone(command),
    endpoint: endpointFor(command),
    preparedAt: new Date().toISOString(),
    state: "unresolved",
    integrityBlocked: false,
  });
  try {
    if (navigator.storage?.persist)
      void navigator.storage.persist().catch(() => undefined);
  } catch {
    /* Persistent storage denial alone does not block preparation. */
  }
  await transaction<void>("readwrite", (store) => {
    store.add(record);
  });
  notifyJournal();
  return record;
}

export async function readSubmissions(
  namespace: SubmissionNamespace,
): Promise<FinanceSubmission[]> {
  namespaceSchema.parse({
    apiBaseUrl: namespace.apiBaseUrl,
    ownerId: namespace.ownerId,
  });
  const values = await transaction<unknown[]>("readonly", (store, result) => {
    const request = store.getAll(
      IDBKeyRange.bound(
        [namespace.apiBaseUrl, namespace.ownerId],
        [namespace.apiBaseUrl, namespace.ownerId, []],
      ),
    );
    request.onsuccess = () => result(request.result);
  });
  return values.map(parseStored);
}

export async function readSubmission(
  identity: SubmissionNamespace & { submissionId: string },
): Promise<FinanceSubmission | null> {
  namespaceSchema.parse({
    apiBaseUrl: identity.apiBaseUrl,
    ownerId: identity.ownerId,
  });
  z.uuidv4().parse(identity.submissionId);
  const value = await transaction<unknown>("readonly", (store, result) => {
    const request = store.get(key(identity));
    request.onsuccess = () => result(request.result);
  });
  return value === undefined ? null : parseStored(value);
}

async function updateExisting(
  identity: FinanceSubmission,
  update: (current: FinanceSubmission) => FinanceSubmission | null,
): Promise<FinanceSubmission | null> {
  let failure: unknown;
  const result = await transaction<FinanceSubmission | null>(
    "readwrite",
    (store, result) => {
      const request = store.get(key(identity));
      request.onsuccess = () => {
        try {
          if (request.result === undefined) {
            result(null);
            return;
          }
          const current = parseStored(request.result);
          if (
            !equalJson(current.body, identity.body) ||
            current.commandVersion !== identity.commandVersion ||
            current.operation !== identity.operation ||
            current.targetLedgerId !== identity.targetLedgerId ||
            current.endpoint !== identity.endpoint ||
            current.workflow !== identity.workflow ||
            current.preparedAt !== identity.preparedAt ||
            current.localSchemaVersion !== identity.localSchemaVersion
          )
            throw new SubmissionRecoveryError(
              "The retained command changed. Recovery is blocked.",
              recoveryCopy.commandChanged,
            );
          const next = update(current);
          if (next) store.put(recordSchema.parse(next));
          else store.delete(key(current));
          result(next);
        } catch (error) {
          failure = error;
          store.transaction.abort();
        }
      };
    },
  ).catch((error: unknown) => {
    throw failure instanceof SubmissionRecoveryError ? failure : error;
  });
  notifyJournal();
  return result;
}

export async function resolveSubmission(
  record: FinanceSubmission,
  resolution: SubmissionResolution,
) {
  return updateExisting(record, (current) => {
    if (!validResolution(current, submissionResolutionSchema.parse(resolution)))
      throw new SubmissionRecoveryError(
        "Submission evidence does not match. Recovery is blocked.",
        recoveryCopy.evidenceMismatch,
      );
    if (current.state === "resolved") {
      if (!equalJson(current.resolution, resolution))
        throw new SubmissionRecoveryError(
          "Conflicting outcome evidence. Recovery is blocked.",
          recoveryCopy.conflictingEvidence,
        );
      return current;
    }
    return { ...current, state: "resolved", resolution };
  });
}

export async function blockConflictingSubmission(record: FinanceSubmission) {
  return updateExisting(record, (current) =>
    current.state === "unresolved"
      ? { ...current, integrityBlocked: true }
      : current,
  );
}

export async function acknowledgeSubmission(record: FinanceSubmission) {
  return updateExisting(record, (current) => {
    if (current.state !== "resolved")
      throw new SubmissionRecoveryError(
        "Only a durably resolved submission can be acknowledged.",
        recoveryCopy.unresolvedAcknowledgement,
      );
    return null;
  });
}
