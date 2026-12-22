import { useState, type ComponentProps } from "react";
import { useGetFinanceParticipantPositions } from "@/api/generated/core-console";
import {
  CreditReturnPreview,
  FinanceRequestDate,
  ParticipantPositionResponse,
  PreviewFinanceSettlementBody,
  type AccountResponse,
  type CurrencyResponse,
  type ParticipantResponse,
} from "@/api/generated/schemas";
import { validCreditReturnPreview } from "./credit-return";
import { CreditApplicationOrigins } from "./credit-application-origins";
import {
  exceedsFinanceNoteLimit,
  isValidAmountForCurrency,
  unsignedDecimalPattern,
} from "./finance-validation";
import { formatFinanceMoney } from "./finance-money";
import { buildAccountWorkflowLabels } from "./account-identity";
import { useCreditSettlementDialog } from "./use-credit-settlement-dialog";
import {
  CreditSettlementDialogActions,
  CreditSettlementDialogFields,
} from "./credit-settlement-dialog-parts";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { FieldGroup, FieldSet, FieldLegend } from "@/components/ui/field";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Alert, AlertTitle } from "@/components/ui/alert";

export function CreditReturnFormDialog({
  ledgerId,
  accounts,
  participants,
  currencies,
  initialParticipantId,
  onClose,
  onConfirmed,
  finalFocus,
  refreshDependencies,
}: {
  ledgerId: string;
  accounts: AccountResponse[];
  participants: ParticipantResponse[];
  currencies: CurrencyResponse[];
  initialParticipantId?: string | undefined;
  onClose: () => void;
  onConfirmed: (id: string, participantId: string) => void;
  finalFocus: ComponentProps<typeof DialogContent>["finalFocus"];
  refreshDependencies: () => Promise<void>;
}) {
  const [participantId, setParticipant] = useState(initialParticipantId ?? "");
  const [accountId, setAccount] = useState("");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  });
  const [note, setNote] = useState("");
  const paying = accounts.find((item) => item.id === accountId);
  const labels = buildAccountWorkflowLabels(accounts);
  const positions = useGetFinanceParticipantPositions(ledgerId, participantId, {
    query: {
      enabled: !!participantId,
      select: (response) =>
        ParticipantPositionResponse.array()
          .refine(
            (rows) =>
              new Set(rows.map((row) => row.currency)).size === rows.length &&
              rows.every(
                (row) =>
                  row.availableCredits.currency === row.currency &&
                  unsignedDecimalPattern.test(row.availableCredits.amount),
              ),
          )
          .parse(response.data),
    },
  });
  const available = positions.data?.find(
    (row) => row.currency === paying?.currency,
  )?.availableCredits;
  const {
    errors,
    error,
    refreshing,
    first,
    confirm,
    create,
    review,
    locked,
    busy,
    previewPending,
    journalReady,
    edit,
    showPreview,
    refresh,
    confirmReview,
  } = useCreditSettlementDialog({
    ledgerId,
    participantId,
    onConfirmed,
    idPrefix: "return",
    validate: () => {
      const invalid: Record<string, string> = {};
      const unit = currencies.find((row) => row.code === paying?.currency);
      if (
        !participants.some(
          (row) => row.id === participantId && row.ledgerId === ledgerId,
        )
      )
        invalid.participant =
          "Choose a Participant in this Ledger. Archived Participants may resolve existing credit.";
      if (!paying || paying.status !== "active" || !unit)
        invalid.account = "Choose an active paying Account in this Ledger.";
      if (
        !FinanceRequestDate.safeParse(date).success ||
        (paying && date < paying.trackingStartDate)
      )
        invalid.date =
          "Enter a valid return date on or after the paying Account Tracking Start Date.";
      if (!isValidAmountForCurrency(amount, unit?.minorUnit))
        invalid.amount =
          "Enter a positive exact amount within the currency precision. Amounts are never rounded.";
      // P strips Python whitespace before counting Unicode code points. Preserve
      // the original text in the draft and durable command, including U+FEFF.
      if (exceedsFinanceNoteLimit(note))
        invalid.note = "Enter a note of at most 500 characters.";
      return invalid;
    },
    buildDraft: () => {
      const parsed = PreviewFinanceSettlementBody.safeParse({
        kind: "creditReturn",
        participantId,
        payingAccountId: accountId,
        transactionDate: date,
        amount: { amount, currency: paying!.currency },
        note: note || null,
      });
      if (
        !parsed.success ||
        !("kind" in parsed.data) ||
        parsed.data.kind !== "creditReturn"
      )
        return null;
      return parsed.data;
    },
    validatePreview: (data, draft) =>
      CreditReturnPreview.refine((item) =>
        validCreditReturnPreview(item, draft.amount, paying!),
      ).parse(data),
    previewFailedMessage:
      "Preview could not be loaded. Your return details are preserved. Refresh dependencies and check available credit, paying Account eligibility and credit Account Tracking Start Dates. Managed Accounts cannot pay returns. Nothing was confirmed.",
    refetchRelated: () => (participantId ? [positions.refetch()] : []),
    refreshDependencies,
  });
  const fields = [
    {
      id: "participant",
      label: "Participant",
      control: (
        <NativeSelect
          ref={first}
          id="return-participant"
          value={participantId}
          onChange={(e) => {
            edit();
            setParticipant(e.target.value);
          }}
          aria-invalid={!!errors.participant}
          aria-describedby={
            errors.participant ? "return-participant-error" : undefined
          }
        >
          <NativeSelectOption value="">Choose Participant</NativeSelectOption>
          {participants
            .filter((row) => row.ledgerId === ledgerId)
            .map((row) => (
              <NativeSelectOption key={row.id} value={row.id}>
                {row.name} ({row.status}) · {row.id}
              </NativeSelectOption>
            ))}
        </NativeSelect>
      ),
    },
    {
      id: "account",
      label: "Paying Account",
      control: (
        <NativeSelect
          id="return-account"
          value={accountId}
          onChange={(e) => {
            edit();
            setAccount(e.target.value);
          }}
          aria-invalid={!!errors.account}
          aria-describedby={errors.account ? "return-account-error" : undefined}
        >
          <NativeSelectOption value="">
            Choose paying Account
          </NativeSelectOption>
          {accounts.map((row) => (
            <NativeSelectOption
              key={row.id}
              value={row.id}
              disabled={row.status !== "active"}
            >
              {labels.get(row.id)} · {row.nature} · {row.currency} ·{" "}
              {row.status}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      ),
    },
    {
      id: "date",
      label: "Return date",
      control: (
        <Input
          id="return-date"
          type="date"
          value={date}
          onChange={(e) => {
            edit();
            setDate(e.target.value);
          }}
          aria-invalid={!!errors.date}
          aria-describedby={errors.date ? "return-date-error" : undefined}
        />
      ),
    },
    {
      id: "amount",
      label: "Return amount",
      control: (
        <Input
          id="return-amount"
          inputMode="decimal"
          value={amount}
          onChange={(e) => {
            edit();
            setAmount(e.target.value);
          }}
          aria-invalid={!!errors.amount}
          aria-describedby={errors.amount ? "return-amount-error" : undefined}
        />
      ),
    },
    {
      id: "note",
      label: "Note",
      control: (
        <Textarea
          id="return-note"
          value={note}
          onChange={(e) => {
            edit();
            setNote(e.target.value);
          }}
          aria-invalid={!!errors.note}
          aria-describedby={errors.note ? "return-note-error" : undefined}
        />
      ),
    },
  ];
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        initialFocus={first}
        finalFocus={finalFocus}
        className="max-h-[calc(100svh-2rem)] overflow-y-auto sm:max-w-2xl"
      >
        <DialogHeader>
          <DialogTitle>Return credit</DialogTitle>
          <DialogDescription>
            Record actual money returned to the Participant from the paying
            Account. Asset balance decreases or paying Liability increases, and
            credit Liability decreases equally. No Income, Expense or receivable
            change. Oldest receipt confirmation origins are consumed first.
            Recorded future-dated effects apply immediately.
          </DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(event) => void showPreview(event)}
          className="flex min-w-0 flex-col gap-4"
        >
          <FieldSet disabled={busy}>
            <FieldLegend className="sr-only">Credit return details</FieldLegend>
            <FieldGroup>
              <CreditSettlementDialogFields
                idPrefix="return"
                fields={fields}
                errors={errors}
              />
            </FieldGroup>
          </FieldSet>
          {paying ? (
            <p role="status">
              Currency: {paying.currency} · Available credit:{" "}
              {positions.isSuccess
                ? available
                  ? formatFinanceMoney(available)
                  : `0 ${paying.currency}`
                : "unavailable"}
              . Preview checks authoritative availability.
            </p>
          ) : null}
          {participantId && positions.isError ? (
            <p role="status">
              Credit availability could not load. Refresh dependencies or
              request an authoritative preview.
            </p>
          ) : null}
          {error || create.error ? (
            <Alert variant="destructive">
              <AlertTitle>{error || create.error}</AlertTitle>
            </Alert>
          ) : null}
          {create.rejected ? (
            <p role="status">
              The original credit return was rejected. Refresh preview and
              deliberately confirm a new action. Your amount, Account and date
              are preserved.
            </p>
          ) : null}
          {create.unresolved ? (
            <p role="status">
              The original credit return is retained in Finance recovery. Check
              its outcome or retry the original submission. Do not return this
              money again.
            </p>
          ) : null}
          {review ? (
            <section
              aria-label="Credit return preview"
              className="flex min-w-0 flex-col gap-3"
            >
              <h2 className="font-semibold">Review credit return</h2>
              <p>
                Return {formatFinanceMoney(review.preview.amount)} on{" "}
                {review.draft.transactionDate} from{" "}
                {labels.get(review.draft.payingAccountId)} to the Participant.
                Credit Liability decreases by the same amount. No Income,
                Expense or receivable change.
              </p>
              <dl className="grid grid-cols-2 gap-2">
                {(
                  [
                    ["Paying balance before", review.preview.payingBalance],
                    ["Paying balance after", review.preview.payingBalanceAfter],
                    [
                      "Available credit before",
                      review.preview.availableCreditBefore,
                    ],
                    [
                      "Available credit after",
                      review.preview.availableCreditAfter,
                    ],
                  ] as const
                ).map(([label, money]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd className="[overflow-wrap:anywhere]">
                      {formatFinanceMoney(money)}
                    </dd>
                  </div>
                ))}
              </dl>
              <CreditApplicationOrigins
                action="return"
                origins={review.preview.origins}
                ledgerId={ledgerId}
                participantId={participantId}
              />
            </section>
          ) : null}
          <CreditSettlementDialogActions
            busy={busy}
            locked={locked}
            refreshing={refreshing}
            previewPending={previewPending}
            rejected={create.rejected}
            pending={create.pending}
            journalReady={journalReady}
            reviewVisible={!!review}
            previewLabel="Preview credit return"
            confirmLabel="Confirm credit return"
            confirmRef={confirm}
            onRefresh={refresh}
            onClose={onClose}
            onConfirm={confirmReview}
          />
        </form>
      </DialogContent>
    </Dialog>
  );
}
