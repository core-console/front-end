import { messages } from "@/lib/i18n";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PropsWithChildren,
} from "react";
import { useLocation } from "react-router";

import {
  createFinanceLedger,
  createFinanceAccount,
  createFinanceCategory,
  createFinanceTransaction,
  createBalanceAdjustment,
  createFinanceAdvance,
  createFinanceAdvanceCorrection,
  createFinanceSettlementCorrection,
  getFinanceSettlementCorrection,
  getGetFinanceSettlementCorrectionQueryKey,
  getFinanceAdvanceCorrection,
  getGetFinanceAdvanceCorrectionQueryKey,
  createFinanceSettlement,
  getFinanceSettlement,
  listFinanceSettlementCorrections,
  listFinanceAdvanceCorrections,
  getGetFinanceSettlementQueryKey,
  getListFinanceParticipantSettlementsQueryKey,
  getGetFinanceParticipantPositionsQueryKey,
  getListFinanceParticipantCreditsQueryKey,
  getFinanceAdvance,
  getGetFinanceAdvanceQueryKey,
  getListFinanceParticipantObligationsQueryKey,
  getGetFinanceOverviewQueryKey,
  getListFinanceTransactionsQueryKey,
  getGetBalanceAdjustmentContextQueryKey,
  getCurrentUser,
  getFinanceSubmission,
  getGetCurrentUserQueryKey,
  getListFinanceLedgersQueryKey,
  listFinanceLedgers,
  listFinanceAccounts,
  listFinanceCategories,
  getListFinanceAccountsQueryKey,
  getListFinanceCategoriesQueryKey,
  useGetCurrentUser,
} from "@/api/generated/core-console";
import {
  AdvanceCorrectionResponse,
  FinanceSubmissionResponse,
  LedgerResponse,
  AccountResponse,
  CategoryResponse,
  MeResponse,
  SettlementCorrectionResponse,
} from "@/api/generated/schemas";
import { env } from "@/config/env";
import {
  parseSettlementCorrection,
  parseSettlementCorrectionHistory,
} from "./settlement-correction";
import { parseCorrection } from "./advance-correction";
import {
  parseAdvanceSource,
  advanceObligations,
  type AdvanceSource,
} from "./advance-source";
import { parseSettlementSource } from "./settlement-source";
import { subtractExactDecimals } from "./finance-decimal";
import { refreshSubmittedTransaction } from "./transaction-submission-refresh";
import { withSubmissionLock } from "./submission-coordination";
import {
  correlates,
  createResponseResolution,
  errorBody,
  errorResolution,
  nonterminalProblem,
  type SubmissionResolution,
} from "./submission-evidence";
import {
  acknowledgeSubmission,
  blockConflictingSubmission,
  journalChangedEvent,
  normalizedApiBaseUrl,
  prepareSubmission,
  readSubmission,
  readSubmissions,
  resolveSubmission,
  submissionDatabaseName,
  SubmissionRecoveryError,
  type FinanceSubmission,
  type SubmissionNamespace,
  isLocalizedFinanceCreate,
  submissionLabel,
  rejectionMessage,
} from "./submission-journal";

import {
  FinanceSubmissionContext,
  type SubmitResult,
  type SubmissionContext,
} from "./finance-submission-context";

const recoveryCopy = messages.finance.quickEntry.recovery;

const namespaceKey = (namespace: SubmissionNamespace | null) =>
  namespace ? `${namespace.apiBaseUrl}|${namespace.ownerId}` : "";
const submissionToken = (record: FinanceSubmission) =>
  JSON.stringify([record.apiBaseUrl, record.ownerId, record.submissionId]);
type RunningSubmission = {
  task: Promise<void>;
  kind: "lookup" | "retry" | "other";
};
const messageFor = (error: unknown, localized = false) =>
  error instanceof SubmissionRecoveryError
    ? localized
      ? error.localizedMessage
      : error.message
    : localized
      ? recoveryCopy.failed
      : "Recovery could not complete. Check the outcome again; the original submission is retained.";

const submissionMessage = (
  record: FinanceSubmission,
  english: string,
  chinese: string,
) => (isLocalizedFinanceCreate(record) ? chinese : english);

export function FinanceSubmissionsProvider({ children }: PropsWithChildren) {
  const queryClient = useQueryClient();
  const location = useLocation();
  const currentUser = useGetCurrentUser({
    query: { select: (response) => MeResponse.parse(response.data) },
  });
  const apiBaseUrl = normalizedApiBaseUrl(env.VITE_API_BASE_URL);
  const ownerId = currentUser.isSuccess ? currentUser.data.id : undefined;
  const namespace = useMemo(
    () => (ownerId ? { apiBaseUrl, ownerId } : null),
    [apiBaseUrl, ownerId],
  );
  const activeKey = namespaceKey(namespace);
  const active = useRef<SubmissionNamespace | null>(namespace);
  const loadRevision = useRef(0);
  useLayoutEffect(() => {
    active.current = namespace;
    return () => {
      active.current = null;
      loadRevision.current += 1;
    };
  }, [namespace]);
  const [view, setView] = useState<{
    key: string;
    records: FinanceSubmission[];
    storageError: { message: string; localizedMessage: string } | null;
    messages: Record<
      string,
      { state: FinanceSubmission["state"]; text: string }
    >;
  }>({ key: "", records: [], storageError: null, messages: {} });
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const running = useRef(new Map<string, RunningSubmission>());
  const matches = useCallback(
    (owner: SubmissionNamespace) => {
      const current = queryClient.getQueryData<
        Awaited<ReturnType<typeof getCurrentUser>>
      >(getGetCurrentUserQueryKey());
      // Query updates precede React's namespace layout effect. Close that gap
      // before completing a form or projecting the previous owner's resources.
      const user = MeResponse.safeParse(current?.data);
      return (
        namespaceKey(active.current) === namespaceKey(owner) &&
        normalizedApiBaseUrl(env.VITE_API_BASE_URL) === owner.apiBaseUrl &&
        user.success &&
        user.data.id === owner.ownerId
      );
    },
    [queryClient],
  );
  const showMessage = useCallback(
    (record: FinanceSubmission, message: string) => {
      if (matches(record))
        setView((previous) => {
          if (
            record.state === "unresolved" &&
            previous.records.some(
              (current) =>
                current.submissionId === record.submissionId &&
                current.state === "resolved",
            )
          )
            return previous;
          return {
            ...previous,
            key: namespaceKey(record),
            records:
              previous.key === namespaceKey(record) ? previous.records : [],
            storageError:
              previous.key === namespaceKey(record)
                ? previous.storageError
                : null,
            messages: {
              ...(previous.key === namespaceKey(record)
                ? previous.messages
                : {}),
              [record.submissionId]: { state: record.state, text: message },
            },
          };
        });
    },
    [matches],
  );
  const load = useCallback(
    async (owner: SubmissionNamespace) => {
      // A completed IndexedDB read can be delivered after a newer read or
      // acknowledgement. Only the latest read may publish its snapshot.
      const revision = matches(owner) ? ++loadRevision.current : null;
      try {
        const records = await readSubmissions(owner);
        if (
          revision !== null &&
          matches(owner) &&
          revision === loadRevision.current
        )
          setView((previous) => ({
            key: namespaceKey(owner),
            records,
            storageError: null,
            messages: Object.fromEntries(
              Object.entries(
                previous.key === namespaceKey(owner) ? previous.messages : {},
              ).filter(([id, message]) => {
                const current = records.find(
                  (record) => record.submissionId === id,
                );
                // Feedback may arrive before the first snapshot of a prepared
                // or resolved command. Correlate it to its own durable state.
                return current && current.state === message.state;
              }),
            ),
          }));
        return records;
      } catch (error) {
        if (
          revision !== null &&
          matches(owner) &&
          revision === loadRevision.current
        )
          setView({
            key: namespaceKey(owner),
            records: [],
            storageError: {
              message: messageFor(error),
              localizedMessage: messageFor(error, true),
            },
            messages: {},
          });
        throw error;
      }
    },
    [matches],
  );
  const assertOwner = useCallback(
    async (owner: SubmissionNamespace) => {
      if (!matches(owner))
        throw new SubmissionRecoveryError(
          "Current User or API changed. Return to the original user and API to recover this submission.",
          recoveryCopy.ownerChanged,
        );
      const response = await getCurrentUser({ cache: "no-store" });
      const user = MeResponse.parse(response.data);
      if (matches(owner) && user.id !== owner.ownerId)
        queryClient.setQueryData(getGetCurrentUserQueryKey(), response);
      if (user.id !== owner.ownerId || !matches(owner))
        throw new SubmissionRecoveryError(
          "Current User changed or is unavailable. Reload to recover under the original user.",
          recoveryCopy.userChanged,
        );
    },
    [matches, queryClient],
  );

  const refresh = useCallback(
    async (
      record: FinanceSubmission,
    ): Promise<
      Pick<
        SubmitResult,
        | "ledger"
        | "account"
        | "category"
        | "transaction"
        | "advance"
        | "settlement"
        | "refreshing"
        | "message"
      >
    > => {
      const label = submissionLabel(record);
      try {
        await assertOwner(record);
        let resource: Pick<
          SubmitResult,
          | "ledger"
          | "account"
          | "category"
          | "transaction"
          | "advance"
          | "settlement"
          | "refreshing"
        > = {};
        const outcome =
          record.state === "resolved" && record.resolution.kind === "receipt"
            ? record.resolution.receipt.outcome
            : null;
        if (outcome?.kind !== "created" && outcome?.kind !== "noChange")
          return resource;
        if (record.operation === "createBalanceAdjustment") {
          resource = await refreshSubmittedTransaction(
            queryClient,
            record,
            outcome.kind === "created" ? outcome.resource.id : undefined,
            () => matches(record),
            () => showMessage(record, recoveryCopy.adjustmentRefreshFailed),
          );
          const message =
            outcome.kind === "noChange"
              ? recoveryCopy.adjustmentNoChangeConfirmed
              : resource.transaction
                ? recoveryCopy.adjustmentConfirmed
                : recoveryCopy.adjustmentUnavailable;
          showMessage(record, message);
          return { ...resource, message };
        }
        if (outcome.kind !== "created") return resource;
        const id = outcome.resource.id;
        switch (record.operation) {
          case "createFinanceSettlement": {
            if (!matches(record)) return {};
            void Promise.allSettled(
              [
                getListFinanceParticipantObligationsQueryKey(
                  record.targetLedgerId,
                  record.body.participantId,
                ),
                getListFinanceParticipantSettlementsQueryKey(
                  record.targetLedgerId,
                  record.body.participantId,
                ),
                getGetFinanceParticipantPositionsQueryKey(
                  record.targetLedgerId,
                  record.body.participantId,
                ),
                getListFinanceParticipantCreditsQueryKey(
                  record.targetLedgerId,
                  record.body.participantId,
                ),
                getListFinanceAccountsQueryKey(record.targetLedgerId),
                getListFinanceTransactionsQueryKey(record.targetLedgerId),
                getGetFinanceOverviewQueryKey(record.targetLedgerId),
                ...("receivingAccountId" in record.body
                  ? [
                      getGetBalanceAdjustmentContextQueryKey(
                        record.targetLedgerId,
                        record.body.receivingAccountId,
                      ),
                    ]
                  : []),
                ...("payingAccountId" in record.body
                  ? [
                      getGetBalanceAdjustmentContextQueryKey(
                        record.targetLedgerId,
                        record.body.payingAccountId,
                      ),
                    ]
                  : []),
              ].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
            );
            // Each generated detail key embeds its ID in a single URL string.
            void queryClient.invalidateQueries({
              predicate: (query) =>
                typeof query.queryKey[0] === "string" &&
                query.queryKey[0].startsWith(
                  getGetFinanceAdvanceQueryKey(record.targetLedgerId, "")[0],
                ),
            });
            const response = await getFinanceSettlement(
              record.targetLedgerId,
              id,
              { cache: "no-store" },
            );
            const settlement = parseSettlementSource(
              response.data,
              record.targetLedgerId,
              id,
              record.body.participantId,
            );
            if (
              ("payingAccountId" in record.body &&
                (!("payingAccountId" in settlement) ||
                  settlement.payingAccountId !==
                    record.body.payingAccountId)) ||
              ("receivingAccountId" in record.body &&
                !("receivingAccountId" in settlement)) ||
              ("kind" in record.body &&
                (!("kind" in settlement) ||
                  settlement.kind !== record.body.kind ||
                  ("reason" in record.body &&
                    (!("reason" in settlement) ||
                      settlement.reason !== record.body.reason.trim())) ||
                  ("selectedObligationIds" in record.body &&
                    (!("selectedObligationIds" in settlement) ||
                      settlement.selectedObligationIds.length !==
                        record.body.selectedObligationIds.length ||
                      !record.body.selectedObligationIds.every((id) =>
                        settlement.selectedObligationIds.includes(id),
                      ))) ||
                  !/^-?\d+(?:\.\d+)?$/.test(settlement.amount.amount) ||
                  !/^0(?:\.0+)?$/.test(
                    subtractExactDecimals(
                      settlement.amount.amount,
                      record.body.amount.amount,
                    ),
                  ))) ||
              (("originalTransactionDate" in settlement
                ? settlement.originalTransactionDate
                : undefined) ?? settlement.transactionDate) !==
                record.body.transactionDate ||
              settlement.amount.currency !== record.body.amount.currency
            )
              throw new Error(
                "Settlement source does not match the confirmed command.",
              );
            if (
              "receivingAccountId" in record.body &&
              "receivingAccountId" in settlement &&
              record.body.receivingAccountId !== settlement.receivingAccountId
            ) {
              const history = await listFinanceSettlementCorrections(
                record.targetLedgerId,
                id,
                { cache: "no-store" },
              );
              let receivingAccountId = record.body.receivingAccountId;
              for (const {
                receivingAccountChange,
              } of parseSettlementCorrectionHistory(
                history.data,
                record.targetLedgerId,
                id,
              )) {
                if (!receivingAccountChange) continue;
                if (receivingAccountChange.before.id !== receivingAccountId)
                  throw new Error(
                    "Correction history does not match the original receiving Account.",
                  );
                receivingAccountId = receivingAccountChange.after.id;
              }
              if (receivingAccountId !== settlement.receivingAccountId)
                throw new Error(
                  "Correction history does not identify the current receiving Account.",
                );
            }
            if (!matches(record)) return {};
            const key = getGetFinanceSettlementQueryKey(
              record.targetLedgerId,
              id,
            );
            await queryClient.cancelQueries({ queryKey: key });
            if (!matches(record)) return {};
            queryClient.setQueryData(key, { ...response, data: settlement });
            resource = { settlement };
            break;
          }
          case "createFinanceSettlementCorrection":
          case "createFinanceAdvanceCorrection": {
            if (!matches(record)) return {};
            // A coordinated restatement changes source/history and linked Ledger projections.
            void queryClient.invalidateQueries({
              predicate: (query) =>
                query.queryKey.some(
                  (key) =>
                    typeof key === "string" &&
                    key.startsWith(
                      env.VITE_API_BASE_URL +
                        "/finance/ledgers/" +
                        record.targetLedgerId +
                        "/",
                    ),
                ),
            });
            const cash =
              record.operation === "createFinanceSettlementCorrection";
            const response = cash
              ? await getFinanceSettlementCorrection(
                  record.targetLedgerId,
                  id,
                  { cache: "no-store" },
                )
              : await getFinanceAdvanceCorrection(record.targetLedgerId, id, {
                  cache: "no-store",
                });
            const correction = cash
              ? parseSettlementCorrection(
                  response.data,
                  record.targetLedgerId,
                  record.body.settlementId,
                  id,
                )
              : parseCorrection(
                  response.data,
                  record.targetLedgerId,
                  record.body.advanceId,
                  id,
                );
            if (
              !cash &&
              "kind" in record.body &&
              (!("cancelled" in correction.after) ||
                !correction.after.cancelled ||
                correction.previewToken !== record.body.previewToken)
            )
              throw new Error(
                "The confirmed cancellation did not match the recorded command.",
              );
            if (
              !cash &&
              "correctedTransactionDate" in record.body &&
              (!("transactionDate" in correction.after) ||
                correction.after.transactionDate !==
                  record.body.correctedTransactionDate ||
                correction.previewToken !== record.body.previewToken)
            )
              throw new Error(
                "The confirmed Advance date Correction did not match the recorded command.",
              );
            if (
              cash &&
              "kind" in record.body &&
              (!("cancellation" in correction) ||
                correction.cancellation?.cashDidNotOccur !==
                  record.body.cashDidNotOccur ||
                correction.previewToken !== record.body.previewToken)
            )
              throw new Error(
                "The confirmed Settlement cancellation did not match the recorded command.",
              );
            if (
              cash &&
              "correctedTransactionDate" in record.body &&
              (!("correctedTransactionDate" in correction) ||
                correction.correctedTransactionDate !==
                  record.body.correctedTransactionDate ||
                correction.previewToken !== record.body.previewToken)
            )
              throw new Error(
                "The confirmed date Correction did not match the recorded command.",
              );
            if (
              cash &&
              "correctedReceivingAccountId" in record.body &&
              (!("receivingAccountChange" in correction) ||
                correction.receivingAccountChange?.after.id !==
                  record.body.correctedReceivingAccountId ||
                correction.previewToken !== record.body.previewToken)
            )
              throw new Error(
                "The confirmed receiving Account Correction did not match the recorded command.",
              );
            if (!matches(record)) return {};
            if (cash) {
              const key = getGetFinanceSettlementCorrectionQueryKey(
                record.targetLedgerId,
                id,
              );
              await queryClient.cancelQueries({ queryKey: key });
              if (!matches(record)) return {};
              queryClient.setQueryData(key, {
                ...response,
                data: correction as SettlementCorrectionResponse,
              });
            } else {
              const key = getGetFinanceAdvanceCorrectionQueryKey(
                record.targetLedgerId,
                id,
              );
              await queryClient.cancelQueries({ queryKey: key });
              if (!matches(record)) return {};
              queryClient.setQueryData(key, {
                ...response,
                data: correction as AdvanceCorrectionResponse,
              });
            }
            showMessage(
              record,
              `${submissionLabel(record)} is confirmed. Its retained history is available; financial views refresh separately.`,
            );
            return {};
          }
          case "createFinanceAdvance": {
            if (!matches(record)) return {};
            void Promise.allSettled([
              ...("participantShares" in record.body
                ? record.body.participantShares.map(
                    (share) => share.participantId,
                  )
                : [record.body.participantId]
              ).flatMap((participantId) =>
                [
                  getListFinanceParticipantObligationsQueryKey(
                    record.targetLedgerId,
                    participantId,
                  ),
                  getGetFinanceParticipantPositionsQueryKey(
                    record.targetLedgerId,
                    participantId,
                  ),
                ].map((queryKey) =>
                  queryClient.invalidateQueries({ queryKey }),
                ),
              ),
              queryClient.invalidateQueries({
                queryKey: getListFinanceAccountsQueryKey(record.targetLedgerId),
              }),
              queryClient.invalidateQueries({
                queryKey: getListFinanceTransactionsQueryKey(
                  record.targetLedgerId,
                ),
              }),
              queryClient.invalidateQueries({
                queryKey: getGetFinanceOverviewQueryKey(record.targetLedgerId),
              }),
              queryClient.invalidateQueries({
                queryKey: getGetBalanceAdjustmentContextQueryKey(
                  record.targetLedgerId,
                  record.body.fundingAccountId,
                ),
              }),
            ]);
            const response = await getFinanceAdvance(
              record.targetLedgerId,
              id,
              { cache: "no-store" },
            );
            const advance = parseAdvanceSource(
              response.data,
              record.targetLedgerId,
              id,
            );
            const participantIds =
              "participantShares" in record.body
                ? record.body.participantShares.map(
                    (share) => share.participantId,
                  )
                : [record.body.participantId];
            const hasSubmittedParticipants = (source: AdvanceSource) => {
              const obligations = advanceObligations(source);
              return (
                obligations.length === participantIds.length &&
                participantIds.every((participantId) =>
                  obligations.some(
                    (item) => item.participantId === participantId,
                  ),
                )
              );
            };
            // A Correction can add a debtor while retaining the original Obligation.
            // Verify the submitted attribution against the original facts in that case.
            if (advance.cancelled || !hasSubmittedParticipants(advance)) {
              const history = await listFinanceAdvanceCorrections(
                record.targetLedgerId,
                id,
                { cache: "no-store" },
              );
              const original = history.data
                .map((revision) =>
                  parseCorrection(revision, record.targetLedgerId, id),
                )
                .find((revision) => revision.revision === 1)?.before;
              if (!original)
                throw new Error(
                  "Original Advance facts are unavailable. Retry source refresh.",
                );
              if (!hasSubmittedParticipants(original))
                throw new Error(
                  "Advance source attribution does not match the confirmed command.",
                );
            }
            if (!matches(record)) return {};
            const key = getGetFinanceAdvanceQueryKey(record.targetLedgerId, id);
            await queryClient.cancelQueries({ queryKey: key });
            if (!matches(record)) return {};
            queryClient.setQueryData(key, { ...response, data: advance });
            resource = { advance };
            break;
          }
          case "createFinanceTransaction": {
            resource = await refreshSubmittedTransaction(
              queryClient,
              record,
              id,
              () => matches(record),
              () =>
                showMessage(
                  record,
                  submissionMessage(
                    record,
                    "Transaction creation is confirmed. Your Transaction list could not refresh. Retry the list refresh; do not create again.",
                    recoveryCopy.refreshFailed,
                  ),
                ),
            );
            break;
          }
          case "createFinanceLedger": {
            const response = await listFinanceLedgers({ cache: "no-store" });
            const values = LedgerResponse.array().parse(response.data);
            if (!matches(record)) return {};
            queryClient.setQueryData(getListFinanceLedgersQueryKey(), response);
            resource = { ledger: values.find((value) => value.id === id) };
            break;
          }
          case "createFinanceAccount": {
            const response = await listFinanceAccounts(record.targetLedgerId, {
              cache: "no-store",
            });
            const values = AccountResponse.array().parse(response.data);
            if (!matches(record)) return {};
            queryClient.setQueryData(
              getListFinanceAccountsQueryKey(record.targetLedgerId),
              response,
            );
            resource = { account: values.find((value) => value.id === id) };
            break;
          }
          case "createFinanceCategory": {
            const response = await listFinanceCategories(
              record.targetLedgerId,
              { cache: "no-store" },
            );
            const values = CategoryResponse.array().parse(response.data);
            if (!matches(record)) return {};
            queryClient.setQueryData(
              getListFinanceCategoriesQueryKey(record.targetLedgerId),
              response,
            );
            resource = { category: values.find((value) => value.id === id) };
            break;
          }
        }
        const message =
          resource.ledger ||
          resource.account ||
          resource.category ||
          resource.transaction ||
          resource.advance ||
          resource.settlement
            ? record.operation === "createFinanceTransaction"
              ? submissionMessage(
                  record,
                  "Transaction creation is confirmed. View Transactions for its current state.",
                  recoveryCopy.confirmed,
                )
              : record.operation === "createFinanceSettlement"
                ? "Settlement is confirmed. Its retained Allocations are available; current financial views refresh separately."
                : record.operation === "createFinanceAdvance"
                  ? "Advance creation is confirmed. Its source is available; current financial views refresh separately."
                  : `${label} creation is confirmed. Your ${label} list is current.`
            : record.operation === "createFinanceSettlement"
              ? "Settlement is confirmed. Its source could not refresh. Retry the resource read; do not confirm again."
              : record.operation === "createFinanceAdvance"
                ? "Advance creation is confirmed. Its source could not refresh. Retry the resource read; do not confirm again."
                : submissionMessage(
                    record,
                    `${label} creation is confirmed. The ${label} is currently unavailable; it will not be recreated.`,
                    recoveryCopy.resourceUnavailable,
                  );
        showMessage(record, message);
        return { ...resource, message };
      } catch {
        const message =
          record.operation === "createBalanceAdjustment"
            ? recoveryCopy.adjustmentRefreshFailed
            : record.operation === "createFinanceSettlement"
              ? "Settlement is confirmed. Its source could not refresh. Retry the resource read; do not confirm again."
              : record.operation === "createFinanceAdvance"
                ? "Advance creation is confirmed. Its source could not refresh. Retry the resource read; do not confirm again."
                : submissionMessage(
                    record,
                    `${label} creation is confirmed. Your ${label} list could not refresh. Retry the list refresh; do not create again.`,
                    recoveryCopy.refreshFailed,
                  );
        showMessage(record, message);
        return { message };
      }
    },
    [assertOwner, matches, queryClient, showMessage],
  );

  const settle = useCallback(
    async (
      record: FinanceSubmission,
      resolution: SubmissionResolution,
    ): Promise<SubmitResult> => {
      const resolved = await resolveSubmission(record, resolution);
      await load(record);
      if (!resolved) return { record };
      if (
        resolved.state === "resolved" &&
        resolved.resolution.kind === "receipt" &&
        (resolved.resolution.receipt.outcome.kind === "created" ||
          resolved.resolution.receipt.outcome.kind === "noChange")
      ) {
        const refreshed = await refresh(resolved);
        return resolved.operation === "createFinanceLedger"
          ? { record: resolved, ledger: refreshed.ledger }
          : { record: resolved, ...refreshed };
      }
      return {
        record: resolved,
        message:
          resolution.kind === "notAdmitted"
            ? submissionMessage(
                record,
                "This command was not admitted. Correct the draft and create a new submission.",
                recoveryCopy.notAdmittedGuidance,
              )
            : rejectionMessage(resolved),
      };
    },
    [load, refresh],
  );

  const dispatch = useCallback(
    async (identity: FinanceSubmission): Promise<SubmitResult> => {
      await assertOwner(identity);
      const record = await readSubmission(identity);
      if (!record)
        throw new SubmissionRecoveryError(
          "This submission was already acknowledged. It will not be retried.",
          recoveryCopy.alreadyAcknowledged,
        );
      if (record.state === "resolved") return { record };
      if (record.integrityBlocked)
        throw new SubmissionRecoveryError(
          "The submission identity conflicts with another command. Recovery is blocked; do not retry or create a replacement.",
          recoveryCopy.conflict,
        );
      await assertOwner(record);
      let resolution: SubmissionResolution | null;
      try {
        const headers = {
          "Idempotency-Key": record.submissionId,
          "Finance-Command-Version": record.commandVersion,
          "Finance-Submission-Owner": record.ownerId,
        };
        const response =
          record.operation === "createFinanceSettlementCorrection"
            ? await createFinanceSettlementCorrection(
                record.targetLedgerId,
                record.body,
                headers,
              )
            : record.operation === "createFinanceAdvanceCorrection"
              ? await createFinanceAdvanceCorrection(
                  record.targetLedgerId,
                  record.body,
                  headers,
                )
              : record.operation === "createFinanceLedger"
                ? await createFinanceLedger(record.body, headers)
                : record.operation === "createFinanceAccount"
                  ? await createFinanceAccount(
                      record.targetLedgerId,
                      record.body,
                      headers,
                    )
                  : record.operation === "createFinanceCategory"
                    ? await createFinanceCategory(
                        record.targetLedgerId,
                        record.body,
                        headers,
                      )
                    : record.operation === "createBalanceAdjustment"
                      ? await createBalanceAdjustment(
                          record.targetLedgerId,
                          record.body,
                          headers,
                        )
                      : record.operation === "createFinanceSettlement"
                        ? await createFinanceSettlement(
                            record.targetLedgerId,
                            record.body,
                            headers,
                          )
                        : record.operation === "createFinanceAdvance"
                          ? await createFinanceAdvance(
                              record.targetLedgerId,
                              record.body,
                              headers,
                            )
                          : await createFinanceTransaction(
                              record.targetLedgerId,
                              record.body,
                              headers,
                            );
        resolution = createResponseResolution(record, response.data);
        if (!resolution)
          throw new SubmissionRecoveryError(
            "The response evidence does not match this submission. Check its outcome; do not create again.",
            recoveryCopy.responseMismatch,
          );
      } catch (error) {
        resolution = errorResolution(record, errorBody(error));
        if (!resolution) {
          const problem = nonterminalProblem(error);
          const unknownEnglish = `The ${submissionLabel(record)} outcome is unknown. Check the outcome or retry the original submission. Do not submit the draft again.`;
          const unknownLocalized =
            record.operation === "createBalanceAdjustment"
              ? recoveryCopy.adjustmentUnknownGuidance
              : recoveryCopy.unknownGuidance;
          let message = submissionMessage(
            record,
            unknownEnglish,
            unknownLocalized,
          );
          if (problem.success) {
            const code = problem.data.code;
            if (
              code === "finance_submission_content_conflict" ||
              code === "finance_submission_version_mismatch"
            ) {
              await blockConflictingSubmission(record);
              message = submissionMessage(
                record,
                "The submission identity conflicts with another command. Recovery is blocked; do not create a replacement.",
                recoveryCopy.conflict,
              );
            } else if (
              code === "finance_submission_protocol_required" ||
              code === "finance_submission_protocol_invalid" ||
              code === "finance_command_version_unsupported" ||
              code === "finance_command_version_closed"
            ) {
              message = submissionMessage(
                record,
                "Update Core Console before recovering this submission. Its original command and version are retained.",
                recoveryCopy.update,
              );
            } else if (problem.data.status === 403) {
              message = submissionMessage(
                record,
                "Access is unavailable. Return to the original active user to recover this submission.",
                recoveryCopy.access,
              );
            }
          }
          showMessage(record, message);
          await load(record);
          return { record, message };
        }
      }
      return settle(record, resolution);
    },
    [assertOwner, load, settle, showMessage],
  );

  const transactionRetry = useMutation({
    mutationKey: ["createFinanceTransaction"],
    mutationFn: async ({
      record,
    }: {
      ledgerId: string;
      record: FinanceSubmission;
    }) => {
      const result = await dispatch(record);
      await result.refreshing;
      return result;
    },
  });
  const adjustmentRetry = useMutation({
    mutationKey: ["createBalanceAdjustment"],
    mutationFn: async ({
      record,
    }: {
      ledgerId: string;
      record: FinanceSubmission;
    }) => {
      const result = await dispatch(record);
      await result.refreshing;
      return result;
    },
  });

  const receiptCorrectionRetry = useMutation({
    mutationKey: ["createFinanceSettlementCorrection"],
    mutationFn: ({ record }: { ledgerId: string; record: FinanceSubmission }) =>
      dispatch(record),
  });
  const correctionRetry = useMutation({
    mutationKey: ["createFinanceAdvanceCorrection"],
    mutationFn: ({ record }: { ledgerId: string; record: FinanceSubmission }) =>
      dispatch(record),
  });
  const advanceRetry = useMutation({
    mutationKey: ["createFinanceAdvance"],
    mutationFn: ({ record }: { ledgerId: string; record: FinanceSubmission }) =>
      dispatch(record),
  });
  const settlementRetry = useMutation({
    mutationKey: ["createFinanceSettlement"],
    mutationFn: ({ record }: { ledgerId: string; record: FinanceSubmission }) =>
      dispatch(record),
  });

  const run = useCallback(
    (
      record: FinanceSubmission,
      action: () => Promise<void>,
      kind: RunningSubmission["kind"] = "other",
    ) => {
      const token = submissionToken(record);
      const existing = running.current.get(token);
      // Automatic lookups and ordinary actions coalesce with whatever is
      // already running. An explicit retry coalesces only with another retry
      // and otherwise chains behind the current task as its own intent.
      if (existing && (kind !== "retry" || existing.kind === "retry"))
        return existing.task;
      const task = Promise.resolve()
        .then(async () => {
          if (existing) await existing.task;
          await action();
        })
        .catch((error: unknown) => {
          showMessage(
            record,
            messageFor(error, isLocalizedFinanceCreate(record)),
          );
        })
        .finally(() => {
          if (running.current.get(token)?.task === task)
            running.current.delete(token);
          setBusy(new Set(running.current.keys()));
        });
      running.current.set(token, { task, kind });
      setBusy(new Set(running.current.keys()));
      return task;
    },
    [showMessage],
  );

  const lookup = useCallback(
    async (identity: FinanceSubmission) => {
      if (running.current.has(submissionToken(identity))) return;
      return run(identity, async () => {
        await withSubmissionLock(
          identity,
          async () => {
            await assertOwner(identity);
            const record = await readSubmission(identity);
            if (!record || record.state !== "unresolved") {
              await load(identity);
              return;
            }
            const response = await getFinanceSubmission(
              record.submissionId,
              { "Finance-Submission-Owner": record.ownerId },
              { cache: "no-store" },
            );
            const evidence = FinanceSubmissionResponse.parse(response.data);
            if (evidence.state === "terminal") {
              if (!correlates(record, evidence.receipt))
                throw new SubmissionRecoveryError(
                  "Outcome evidence does not match the original command. Recovery is blocked.",
                  recoveryCopy.outcomeMismatch,
                );
              await settle(record, {
                kind: "receipt",
                receipt: evidence.receipt,
              });
            } else {
              if (!correlates(record, evidence))
                throw new SubmissionRecoveryError(
                  "Lookup evidence does not match the original command. Recovery is blocked.",
                  recoveryCopy.lookupMismatch,
                );
              showMessage(
                record,
                submissionMessage(
                  record,
                  "The original submission is unfinished. Retry it explicitly to continue.",
                  recoveryCopy.unfinished,
                ),
              );
            }
          },
          "lookup",
        );
      });
    },
    [assertOwner, load, run, settle, showMessage],
  );

  const recover = useCallback(async () => {
    const owner = active.current;
    if (!owner) return;
    try {
      const records = await load(owner);
      await Promise.all(
        records.filter((record) => record.state === "unresolved").map(lookup),
      );
    } catch {
      /* load reports persistence failures */
    }
  }, [load, lookup]);

  useEffect(() => {
    void recover();
  }, [activeKey, location.key, recover]);
  useEffect(() => {
    const reread = () => {
      const owner = active.current;
      if (owner) void load(owner).catch(() => undefined);
    };
    const activate = () => {
      if (document.visibilityState === "visible") void recover();
    };
    let channel: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== "undefined")
        channel = new BroadcastChannel(submissionDatabaseName);
    } catch {
      /* Activation and explicit recovery reread storage without notifications. */
    }
    if (channel) channel.onmessage = reread;
    window.addEventListener(journalChangedEvent, reread);
    window.addEventListener("focus", activate);
    document.addEventListener("visibilitychange", activate);
    return () => {
      channel?.close();
      window.removeEventListener(journalChangedEvent, reread);
      window.removeEventListener("focus", activate);
      document.removeEventListener("visibilitychange", activate);
    };
  }, [load, recover]);

  const visible =
    view.key === activeKey
      ? view
      : { records: [], storageError: null, messages: {} };
  const submit: SubmissionContext["submit"] = async (command, prepared) => {
    const owner = active.current;
    if (!owner)
      throw new SubmissionRecoveryError(
        "Current User is unavailable. Restore access before creating in Finance.",
        recoveryCopy.userRequired,
      );
    await assertOwner(owner);
    // Existing corrupt/incompatible records block preparation without erasing evidence.
    await load(owner);
    const submissionId = crypto.randomUUID();
    // Claim before IndexedDB makes the command visible to another page. The
    // claim covers preparation, owner checks, POST and durable resolution.
    const result = await withSubmissionLock(
      { ...owner, submissionId },
      async () => {
        const record = await prepareSubmission(owner, command, submissionId);
        let submitted: SubmitResult = { record };
        await run(record, async () => {
          if (matches(owner)) prepared(record.submissionId);
          try {
            submitted = await dispatch(record);
          } catch (error) {
            const message = messageFor(error, isLocalizedFinanceCreate(record));
            showMessage(record, message);
            submitted = { record, message };
          }
        });
        return submitted;
      },
    );
    if (!result)
      throw new SubmissionRecoveryError(
        "This submission is already executing in another page. Check its outcome after that attempt finishes.",
      );
    return result;
  };
  return (
    <FinanceSubmissionContext
      value={{
        partitionKey: activeKey,
        isCurrentNamespace: () => Boolean(namespace && matches(namespace)),
        ready: Boolean(namespace) && !visible.storageError,
        recoveryLoaded: Boolean(namespace) && view.key === activeKey,
        ...visible,
        messages: Object.fromEntries(
          Object.entries(visible.messages).map(([id, message]) => [
            id,
            message.text,
          ]),
        ),
        busy,
        submit,
        lookup,
        retry: async (record) => {
          // Preserve an explicit click racing a recovery read. Waiting does
          // not grant execution intent to the automatic lookup itself:
          // run() registers the retry as its own task before any lookup can
          // start, chaining it behind an already-running read.
          return run(
            record,
            async () => {
              await withSubmissionLock(
                record,
                async () => {
                  const result =
                    record.operation === "createFinanceSettlementCorrection"
                      ? await receiptCorrectionRetry.mutateAsync({
                          ledgerId: record.targetLedgerId,
                          record,
                        })
                      : record.operation === "createFinanceAdvanceCorrection"
                        ? await correctionRetry.mutateAsync({
                            ledgerId: record.targetLedgerId,
                            record,
                          })
                        : record.operation === "createFinanceTransaction"
                          ? await transactionRetry.mutateAsync({
                              ledgerId: record.targetLedgerId,
                              record,
                            })
                          : record.operation === "createBalanceAdjustment"
                            ? await adjustmentRetry.mutateAsync({
                                ledgerId: record.targetLedgerId,
                                record,
                              })
                            : record.operation === "createFinanceSettlement"
                              ? await settlementRetry.mutateAsync({
                                  ledgerId: record.targetLedgerId,
                                  record,
                                })
                              : record.operation === "createFinanceAdvance"
                                ? await advanceRetry.mutateAsync({
                                    ledgerId: record.targetLedgerId,
                                    record,
                                  })
                                : await dispatch(record);
                  if (result.message) showMessage(record, result.message);
                  // Uncertain original-key retries and outcome checks may overlap:
                  // backend idempotency and retained evidence own convergence.
                },
                "retry",
              );
            },
            "retry",
          );
        },
        acknowledge: (record) =>
          run(record, async () => {
            await assertOwner(record);
            await acknowledgeSubmission(record);
            await load(record);
          }),
        refreshResourceList: (record) =>
          run(record, async () => {
            const result = await refresh(record);
            await result.refreshing;
          }),
        recover,
      }}
    >
      {children}
    </FinanceSubmissionContext>
  );
}
