import {
  isLocalizedFinanceCreate,
  submissionLabel,
  submissionDescription,
  rejectionMessage,
} from "./submission-journal";
import { locale, localizeTerms, localizeTermsText, messages } from "@/lib/i18n";

import { Link, useLocation } from "react-router";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { useFinanceSubmissions } from "./finance-submission-context";
import type { LedgerResponse } from "@/api/generated/schemas";

const copy = messages.finance.quickEntry.recovery;
export function FinanceSubmissionRecovery({
  ledgers,
}: {
  ledgers: LedgerResponse[];
}) {
  const journal = useFinanceSubmissions();
  const location = useLocation();
  const ledgerId = new URLSearchParams(location.search).get("ledger");
  const overview =
    location.pathname === "/finance/overview" &&
    ledgers.some((ledger) => ledger.id === ledgerId);
  const transactionsSurface =
    location.pathname === "/finance/transactions" ||
    location.pathname.startsWith("/finance/transactions/");
  const hasLocalizedTransaction = journal.records.some((record) =>
    isLocalizedFinanceCreate(record),
  );
  const localizedContent = transactionsSurface || hasLocalizedTransaction;
  const localizedStatus = localizedContent || overview;
  return (
    <section
      aria-label={
        localizedContent
          ? localizeTermsText(copy.heading)
          : "Finance submission recovery"
      }
      lang={localizedContent ? locale : "en"}
      className="flex flex-col gap-3"
    >
      {!journal.ready && !journal.storageError ? (
        <p
          role="status"
          className="text-sm text-muted-foreground"
          lang={localizedStatus ? locale : "en"}
        >
          {localizedStatus
            ? localizeTerms(copy.userUnavailable)
            : "Current User is unavailable or loading. Finance creation and recovery require an active user."}
        </p>
      ) : null}
      {journal.storageError ? (
        <Alert variant="destructive" lang={localizedStatus ? locale : "en"}>
          <AlertTitle>
            {localizedStatus
              ? localizeTerms(copy.storageTitle)
              : "Browser recovery unavailable"}
          </AlertTitle>
          <AlertDescription>
            {localizedStatus
              ? localizeTerms(journal.storageError.localizedMessage)
              : journal.storageError.message}
          </AlertDescription>
          <Button
            onClick={() => void journal.recover()}
            size="sm"
            variant="outline"
          >
            {localizedStatus ? localizeTerms(copy.reload) : "Reload recovery"}
          </Button>
        </Alert>
      ) : null}
      {journal.records.length ? (
        <h2
          className="text-base font-semibold"
          lang={localizedContent ? locale : "en"}
        >
          {localizedContent
            ? localizeTerms(copy.heading)
            : "Finance submissions"}
        </h2>
      ) : null}
      {journal.records.map((record) => {
        const pending = journal.busy.has(
          JSON.stringify([
            record.apiBaseUrl,
            record.ownerId,
            record.submissionId,
          ]),
        );
        const resolution =
          record.state === "resolved" ? record.resolution : null;
        const outcome =
          resolution?.kind === "receipt" ? resolution.receipt.outcome : null;
        const localized = isLocalizedFinanceCreate(record);
        const adjustment = record.operation === "createBalanceAdjustment";
        const label = submissionLabel(record);
        const description =
          record.operation === "createBalanceAdjustment"
            ? copy.balanceAdjustmentDescription(
                record.body.targetBalance.amount,
                record.body.targetBalance.currency,
                record.body.transactionDate,
              )
            : localized && record.operation === "createFinanceTransaction"
              ? record.body.kind === "internalTransfer"
                ? copy.internalTransferDescription(
                    record.body.amount.amount,
                    record.body.amount.currency,
                    record.body.transactionDate,
                  )
                : copy.description(
                    record.body.kind,
                    record.body.economicAmount.amount,
                    record.body.economicAmount.currency,
                    record.body.transactionDate,
                  )
              : submissionDescription(record);
        const originalLedger = ledgers.find(
          (ledger) => ledger.id === record.targetLedgerId,
        );
        const title =
          resolution?.kind === "notAdmitted"
            ? localized
              ? copy.notAdmitted
              : "Command not admitted"
            : outcome?.kind === "created"
              ? localized
                ? adjustment
                  ? copy.adjustmentCreated
                  : copy.created
                : `${label} created`
              : outcome?.kind === "noChange"
                ? localized && adjustment
                  ? copy.adjustmentNoChange
                  : "Balance Adjustment requires no change"
                : outcome?.kind === "rejected"
                  ? localized
                    ? adjustment
                      ? copy.adjustmentRejected
                      : copy.rejected
                    : `${label} create rejected`
                  : localized
                    ? adjustment
                      ? copy.adjustmentUnknown
                      : copy.unknown
                    : `${label} outcome unknown`;
        const accessibleTitle = localized
          ? copy.titleDescription(title, description)
          : `${title}: ${description}`;
        const storeMessage = journal.messages[record.submissionId];
        const descriptionCopy = storeMessage
          ? localized
            ? localizeTerms(storeMessage)
            : storeMessage
          : record.integrityBlocked
            ? localized
              ? localizeTerms(copy.conflict)
              : "Submission identity conflict. Recovery is blocked; do not create a replacement."
            : resolution
              ? outcome?.kind === "rejected"
                ? localized
                  ? localizeTerms(
                      adjustment
                        ? copy.adjustmentRejectedGuidance
                        : copy.rejectedGuidance,
                    )
                  : `${rejectionMessage(record)} Corrected content needs a new submission.`
                : localized
                  ? localizeTerms(copy.saved)
                  : "The outcome is saved. Acknowledge it to remove this browser recovery record."
              : localized
                ? localizeTerms(
                    adjustment ? copy.adjustmentRetained : copy.retained,
                  )
                : `The original command is saved in this browser. Checking its outcome does not create a ${label}.`;
        return (
          <Alert
            key={record.submissionId}
            lang={localized ? locale : "en"}
            role="status"
            aria-label={
              localized ? localizeTermsText(accessibleTitle) : accessibleTitle
            }
          >
            <AlertTitle>
              <span className="[overflow-wrap:anywhere]">
                {localized ? localizeTerms(accessibleTitle) : accessibleTitle}
              </span>
            </AlertTitle>
            <AlertDescription>
              <p>{descriptionCopy}</p>
              {record.operation === "createFinanceAccount" ? (
                <p className="[overflow-wrap:anywhere]">
                  Opening balance: {record.body.openingBalance.amount}{" "}
                  {record.body.openingBalance.currency}; {record.body.nature};
                  tracking from {record.body.trackingStartDate}.
                </p>
              ) : null}
              {record.operation === "createBalanceAdjustment" ? (
                <p className="[overflow-wrap:anywhere]">
                  {localized ? (
                    localizeTerms(
                      copy.adjustmentDetails(
                        record.body.accountId,
                        record.body.expectedDerivedBalance.amount,
                        record.body.expectedDerivedBalance.currency,
                        record.body.expectedAccountNature === "asset"
                          ? messages.finance.transactions.balanceAdjustment
                              .shared.asset
                          : messages.finance.transactions.balanceAdjustment
                              .shared.liability,
                      ),
                    )
                  ) : (
                    <>
                      Original Account: {record.body.accountId}; expected
                      balance: {record.body.expectedDerivedBalance.amount}{" "}
                      {record.body.expectedDerivedBalance.currency}; expected
                      nature: {record.body.expectedAccountNature}.
                    </>
                  )}
                </p>
              ) : null}
              {record.targetLedgerId ? (
                <p className="[overflow-wrap:anywhere]">
                  {localized ? (
                    localizeTerms(
                      copy.originalLedger(
                        originalLedger?.name ?? record.targetLedgerId,
                      ),
                    )
                  ) : (
                    <>
                      Original Ledger:{" "}
                      {originalLedger?.name ?? record.targetLedgerId}
                    </>
                  )}
                </p>
              ) : null}
              <div className="flex flex-wrap items-center gap-2 pt-2">
                {record.state === "unresolved" ? (
                  <>
                    <Button
                      disabled={pending}
                      onClick={() => void journal.lookup(record)}
                      size="sm"
                      variant="outline"
                    >
                      {localized ? copy.check : "Check outcome"}
                    </Button>
                    <Button
                      disabled={pending || record.integrityBlocked}
                      onClick={() => void journal.retry(record)}
                      size="sm"
                    >
                      {localized ? copy.retry : "Retry original submission"}
                    </Button>
                  </>
                ) : (
                  <>
                    {outcome?.kind === "created" ? (
                      <>
                        <Link
                          className="underline underline-offset-4"
                          to={
                            record.operation ===
                            "createFinanceSettlementCorrection"
                              ? `/finance/repayments?ledger=${record.targetLedgerId}&settlement_id=${record.body.settlementId}`
                              : record.operation ===
                                  "createFinanceAdvanceCorrection"
                                ? `/finance/advances?ledger=${record.targetLedgerId}&advance_id=${record.body.advanceId}`
                                : record.operation === "createFinanceLedger"
                                  ? `/finance/overview?ledger=${outcome.resource.id}`
                                  : record.operation ===
                                      "createFinanceSettlement"
                                    ? `/finance/repayments?ledger=${record.targetLedgerId}&participant_id=${record.body.participantId}&settlement_id=${outcome.resource.id}`
                                    : record.operation ===
                                        "createFinanceAdvance"
                                      ? `/finance/advances?ledger=${record.targetLedgerId}${"participantId" in record.body ? `&participant_id=${record.body.participantId}` : ""}&advance_id=${outcome.resource.id}`
                                      : `/finance/${record.operation === "createFinanceAccount" ? "accounts" : record.operation === "createFinanceCategory" ? "categories" : "transactions"}?ledger=${record.targetLedgerId}`
                          }
                        >
                          {localized ? (
                            localizeTerms(copy.open)
                          ) : (
                            <>
                              Open{" "}
                              {record.operation ===
                                "createFinanceSettlementCorrection" ||
                              record.operation ===
                                "createFinanceAdvanceCorrection"
                                ? `${label} history`
                                : record.operation === "createFinanceLedger"
                                  ? "Ledger"
                                  : record.operation === "createFinanceAccount"
                                    ? "Accounts"
                                    : record.operation ===
                                        "createFinanceSettlement"
                                      ? "Settlement"
                                      : record.operation ===
                                          "createFinanceAdvance"
                                        ? "Advance"
                                        : record.operation ===
                                            "createFinanceCategory"
                                          ? "Categories"
                                          : "Transactions"}
                            </>
                          )}
                        </Link>
                      </>
                    ) : null}
                    {outcome?.kind === "created" ||
                    outcome?.kind === "noChange" ? (
                      <Button
                        disabled={pending}
                        onClick={() => void journal.refreshResourceList(record)}
                        size="sm"
                        variant="outline"
                      >
                        {localized
                          ? adjustment
                            ? localizeTerms(copy.adjustmentRefresh)
                            : localizeTerms(copy.refresh)
                          : record.operation === "createBalanceAdjustment"
                            ? "Refresh Finance resources"
                            : record.operation === "createFinanceSettlement"
                              ? "Refresh Settlement source"
                              : record.operation === "createFinanceAdvance"
                                ? "Refresh Advance source"
                                : `Refresh ${label} list`}
                      </Button>
                    ) : null}
                    <Button
                      disabled={pending}
                      onClick={() => void journal.acknowledge(record)}
                      size="sm"
                      variant="outline"
                    >
                      {localized ? copy.acknowledge : "Acknowledge outcome"}
                    </Button>
                  </>
                )}
              </div>
            </AlertDescription>
          </Alert>
        );
      })}
    </section>
  );
}
