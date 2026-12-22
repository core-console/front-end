import {
  useEffect,
  useRef,
  useState,
  type ComponentProps,
  type FormEvent,
} from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  getListFinanceAccountsQueryKey,
  useListFinanceCategories,
  usePreviewFinanceSettlementCorrection,
} from "@/api/generated/core-console";
import {
  CategoryResponse,
  FinanceRequestDate,
  type AccountResponse,
  SettlementCorrectionPreview,
  type ParticipantResponse,
  type PreviewFinanceSettlementCorrectionBody,
} from "@/api/generated/schemas";
import type { SettlementSource } from "./settlement-source";
import {
  parseSettlementCorrectionPreview,
  settlementCorrectionDraft,
} from "./settlement-correction";
import { correctionText } from "./advance-correction";
import { equalDecimal } from "./combined-settlement";
import {
  exceedsDurableIntegerDigits,
  unsignedDecimalPattern,
} from "./finance-validation";
import { SettlementCorrectionConsequences } from "./settlement-correction-consequences";
import { useFinanceSubmissions } from "./finance-submission-context";
import { errorBody } from "./submission-evidence";
import { useFinanceCreate } from "./use-finance-create";
import { problemFromValue } from "@/lib/problem-details";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import {
  Field,
  FieldSet,
  FieldGroup,
  FieldLabel,
  FieldError,
} from "@/components/ui/field";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Alert, AlertTitle } from "@/components/ui/alert";

export function SettlementCorrectionFormDialog({
  source,
  accounts = [],
  participants = [],
  attribution = false,
  accountOnly = false,
  dateOnly = false,
  refreshingSource = false,
  refreshSource,
  onClose,
  onConfirmed,
  finalFocus,
}: {
  source: SettlementSource;
  accounts?: AccountResponse[];
  participants?: ParticipantResponse[];
  attribution?: boolean;
  accountOnly?: boolean;
  dateOnly?: boolean;
  refreshingSource?: boolean;
  refreshSource?: () => Promise<{ data: SettlementSource | undefined }>;
  onClose: () => void;
  onConfirmed: (correctedParticipantId?: string) => void;
  finalFocus: ComponentProps<typeof DialogContent>["finalFocus"];
}) {
  const variant = "kind" in source ? source.kind : "cash";
  const recordedParticipant = participants.find(
    (p) => p.id === source.participantId,
  );
  const standalone = variant === "forgiveness";
  const cashOnly = variant === "cash";
  const editFacts = !attribution && !accountOnly && !dateOnly;
  const title = dateOnly
    ? "Correct Settlement date"
    : accountOnly
      ? "Correct receiving Account"
      : attribution
        ? "Correct Settlement attribution"
        : cashOnly
          ? "Correct cash repayment"
          : standalone
            ? "Correct forgiveness"
            : "Correct combined Settlement";
  const [reason, setReason] = useState("");
  const [correctedTransactionDate, setCorrectedTransactionDate] = useState(
    source.transactionDate,
  );
  const dateAtOpen = useRef(source.transactionDate);
  const dateAlreadyApplied =
    dateOnly &&
    correctedTransactionDate !== dateAtOpen.current &&
    correctedTransactionDate === source.transactionDate;
  const [correctedParticipantId, setCorrectedParticipantId] = useState("");
  const [correctedReceivingAccountId, setCorrectedReceivingAccountId] =
    useState("");
  const recordedAccountId =
    "receivingAccountId" in source ? source.receivingAccountId : null;
  const recordedAccount = accounts.find(
    (account) => account.id === recordedAccountId,
  );
  const eligibleAccounts = accountOnly
    ? accounts.filter(
        (account) =>
          account.id !== recordedAccountId &&
          account.status === "active" &&
          account.currency === source.amount.currency &&
          account.trackingStartDate <= source.transactionDate,
      )
    : [];
  const recordedCash = standalone
    ? "0"
    : ("effectiveCashAmount" in source && source.effectiveCashAmount?.amount) ||
      source.amount.amount;
  const [amount, setAmount] = useState(recordedCash);
  const [forgiveness, setForgiveness] = useState(
    ("effectiveForgivenessAmount" in source &&
      source.effectiveForgivenessAmount?.amount) ||
      ("forgivenessAmount" in source
        ? source.forgivenessAmount.amount
        : source.amount.amount),
  );
  const [disposition, setDisposition] = useState<
    "none" | "retainCredit" | "acceptIncome"
  >("none");
  const [categoryId, setCategoryId] = useState("");
  const [review, setReview] = useState<{
    draft: PreviewFinanceSettlementCorrectionBody;
    plan: SettlementCorrectionPreview;
  } | null>(null);
  const [error, setError] = useState("");
  const [refreshingAccountSource, setRefreshingAccountSource] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const first = useRef<HTMLTextAreaElement>(null),
    accountSelect = useRef<HTMLSelectElement>(null),
    confirm = useRef<HTMLButtonElement>(null);
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  const journal = useFinanceSubmissions();
  const queryClient = useQueryClient();
  const create = useFinanceCreate(
    () => onConfirmed(review?.plan.correctedParticipantId ?? undefined),
    `${source.ledgerId}|${source.id}`,
    true,
    {
      operation: "createFinanceSettlementCorrection",
      onRejected: async (problem, isCurrent) => {
        if (
          dateOnly &&
          problemFromValue(problem)?.code ===
            "finance_settlement_correction_preview_stale"
        ) {
          const current = await refreshDateSource();
          if (
            isCurrent() &&
            current?.transactionDate === correctedTransactionDate
          )
            setError("Another session already applied this Settlement date.");
        }
      },
    },
  );
  const preview = usePreviewFinanceSettlementCorrection({
    mutation: { retry: false },
  });
  const categories = useListFinanceCategories(source.ledgerId, {
    query: {
      select: (response) => CategoryResponse.array().parse(response.data),
      enabled: disposition === "acceptIncome",
    },
  });
  const shown = create.rejected || dateAlreadyApplied ? null : review;
  const busy =
    create.pending ||
    create.unresolved ||
    preview.isPending ||
    refreshingAccountSource ||
    ((attribution || accountOnly || dateOnly) && refreshingSource);
  useEffect(() => {
    if (shown) confirm.current?.focus();
  }, [shown]);
  useEffect(() => {
    if (create.rejected && !refreshingSource) first.current?.focus();
  }, [create.rejected, refreshingSource]);
  useEffect(() => {
    if ((attribution || accountOnly) && create.rejected) void refreshSource?.();
    if (accountOnly && create.rejected)
      void queryClient.invalidateQueries({
        queryKey: getListFinanceAccountsQueryKey(source.ledgerId),
      });
  }, [
    accountOnly,
    attribution,
    create.rejected,
    queryClient,
    refreshSource,
    source.ledgerId,
  ]);
  function edit() {
    create.edited();
    setReview(null);
    setErrors({});
    setError("");
  }
  async function refreshDateSource() {
    setRefreshingAccountSource(true);
    try {
      const [result] = await Promise.all([
        refreshSource?.(),
        queryClient.invalidateQueries({
          queryKey: getListFinanceAccountsQueryKey(source.ledgerId),
        }),
      ]);
      return result?.data;
    } finally {
      if (active.current) setRefreshingAccountSource(false);
    }
  }
  async function showPreview(e: FormEvent) {
    e.preventDefault();
    if (busy || dateAlreadyApplied || !journal.isCurrentNamespace()) return;
    if (create.rejected) create.startAnother();
    setReview(null);
    setError("");
    const invalid: Record<string, string> = {};
    const length = [...correctionText(reason)].length;
    if (!length || length > 500)
      invalid.reason = "Enter a reason of 1 to 500 characters.";
    if (dateOnly) {
      if (
        !FinanceRequestDate.safeParse(correctedTransactionDate).success ||
        correctedTransactionDate === source.transactionDate
      )
        invalid.date = "Enter a different Settlement date.";
      else if (
        recordedAccount &&
        correctedTransactionDate < recordedAccount.trackingStartDate
      )
        invalid.date =
          "Date precedes the receiving Account Tracking Start Date.";
    }
    const exact = (value: string, positive: boolean) =>
      unsignedDecimalPattern.test(value) &&
      (!positive || /[1-9]/.test(value)) &&
      (value.split(".")[1]?.length ?? 0) <=
        (source.amount.currency === "JPY" ? 0 : 2) &&
      !exceedsDurableIntegerDigits(value);
    if (
      attribution &&
      !participants.some(
        (p) =>
          p.id === correctedParticipantId &&
          p.id !== source.participantId &&
          p.ledgerId === source.ledgerId &&
          p.status === "active",
      )
    )
      invalid.participant = "Choose a different active Participant.";
    if (
      accountOnly &&
      !eligibleAccounts.some(
        (account) => account.id === correctedReceivingAccountId,
      )
    )
      invalid.account = "Choose an eligible receiving Account.";
    if (editFacts && !standalone && !exact(amount, cashOnly))
      invalid.amount = cashOnly
        ? "Enter a positive exact amount in the original currency."
        : "Enter an exact cash amount in the original currency.";
    if (
      editFacts &&
      !cashOnly &&
      !exact(forgiveness, standalone || !/[1-9]/.test(amount))
    )
      invalid.forgiveness =
        "Enter an exact forgiveness amount in the original currency.";
    if (
      editFacts &&
      disposition === "acceptIncome" &&
      (!categories.isSuccess ||
        (categoryId &&
          !categories.data.some(
            (c) => c.id === categoryId && c.status === "active",
          )))
    )
      invalid.category =
        "Load and choose an active Income Category, or Uncategorized.";
    setErrors(invalid);
    if (Object.keys(invalid).length) {
      document
        .getElementById(`cash-correction-${Object.keys(invalid)[0]}`)
        ?.focus();
      return;
    }
    const retainsCredit = !equalDecimal(
      recordedCash,
      ("acceptedSurplus" in source && source.acceptedSurplus?.amount) || "0",
    );
    const draft = settlementCorrectionDraft.parse(
      dateOnly
        ? { settlementId: source.id, correctedTransactionDate, reason }
        : accountOnly
          ? {
              settlementId: source.id,
              correctedReceivingAccountId,
              reason,
            }
          : {
              settlementId: source.id,
              amount: {
                amount: attribution ? recordedCash : amount,
                currency: source.amount.currency,
              },
              ...(!attribution &&
                !cashOnly && {
                  forgivenessAmount: {
                    amount: forgiveness,
                    currency: source.amount.currency,
                  },
                }),
              reason,
              excessDisposition: attribution
                ? retainsCredit
                  ? "retainCredit"
                  : "none"
                : disposition,
              categoryId:
                !attribution && disposition === "acceptIncome"
                  ? categoryId || null
                  : null,
              ...(attribution && { correctedParticipantId }),
            },
    );
    try {
      const response = await preview.mutateAsync({
        ledgerId: source.ledgerId,
        data: draft,
      });
      if (!active.current || !journal.isCurrentNamespace()) return;
      if (dateOnly) {
        const candidate = SettlementCorrectionPreview.safeParse(response.data);
        if (
          candidate.success &&
          candidate.data.settlementId === source.id &&
          (candidate.data.transactionDate !== source.transactionDate ||
            candidate.data.receivingAccountId !== recordedAccountId ||
            candidate.data.participantId !== source.participantId)
        ) {
          await refreshDateSource();
          if (active.current && journal.isCurrentNamespace())
            setError(
              "The Settlement changed. Review its current facts and request a fresh preview.",
            );
          return;
        }
      }
      if ("correctedReceivingAccountId" in draft) {
        const candidate = SettlementCorrectionPreview.safeParse(response.data);
        if (
          candidate.success &&
          candidate.data.settlementId === source.id &&
          candidate.data.receivingAccountChange?.after.id ===
            draft.correctedReceivingAccountId &&
          candidate.data.receivingAccountId !== recordedAccountId
        ) {
          setRefreshingAccountSource(true);
          try {
            await Promise.all([
              refreshSource?.(),
              queryClient.invalidateQueries({
                queryKey: getListFinanceAccountsQueryKey(source.ledgerId),
              }),
            ]);
            if (active.current && journal.isCurrentNamespace())
              setError(
                "The receiving Account changed. Review the current Settlement and request a fresh preview.",
              );
          } finally {
            if (active.current) setRefreshingAccountSource(false);
          }
          return;
        }
      }
      const plan = parseSettlementCorrectionPreview(
        response.data,
        source,
        draft,
      );
      if (active.current && journal.isCurrentNamespace())
        setReview({ draft, plan });
    } catch (error) {
      const problem = problemFromValue(errorBody(error));
      if (
        dateOnly &&
        problem?.status === 422 &&
        active.current &&
        journal.isCurrentNamespace()
      ) {
        const current = await refreshDateSource();
        if (
          active.current &&
          journal.isCurrentNamespace() &&
          current?.transactionDate === correctedTransactionDate
        ) {
          setError("Another session already applied this Settlement date.");
          return;
        }
      }
      if (active.current && journal.isCurrentNamespace())
        setError(
          problem?.detail ??
            "Correction preview is unavailable or ineligible. Your draft is preserved.",
        );
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        className="max-h-[90vh] overflow-y-auto sm:max-w-3xl"
        initialFocus={accountOnly ? accountSelect : first}
        finalFocus={finalFocus}
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {dateOnly
              ? `Current effective date ${source.transactionDate}. Enter the corrected date and review any released Allocations.`
              : accountOnly
                ? "Select the Account that actually received the cash on the original receipt date. Enter a reason and preview the balance changes."
                : attribution
                  ? standalone
                    ? "Identify the Participant who was originally intended. Review the effect on confirmed Forgiveness."
                    : "Identify the actual payer and receipt owner. Released cash becomes their Credit on the original receipt."
                  : cashOnly
                    ? "Restate an incorrectly entered receipt amount. Review all consequences before confirming."
                    : "Restate the facts on the original date and within the confirmed selection. Record any later concession as a new forgiveness event."}
          </DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => void showPreview(e)}
          aria-busy={busy}
          className="flex min-w-0 flex-col gap-4"
        >
          <FieldSet disabled={busy}>
            <FieldGroup>
              {accountOnly && (
                <Field data-invalid={!!errors.account}>
                  <p>
                    Recorded receiving Account{" "}
                    {recordedAccount?.name ?? recordedAccountId}
                  </p>
                  <FieldLabel htmlFor="cash-correction-account">
                    Correct receiving Account
                  </FieldLabel>
                  <NativeSelect
                    ref={accountSelect}
                    id="cash-correction-account"
                    value={correctedReceivingAccountId}
                    aria-invalid={!!errors.account}
                    aria-describedby={
                      errors.account
                        ? "cash-correction-account-error"
                        : undefined
                    }
                    onChange={(e) => {
                      edit();
                      setCorrectedReceivingAccountId(e.target.value);
                    }}
                  >
                    <NativeSelectOption value="">
                      Choose Account
                    </NativeSelectOption>
                    {eligibleAccounts.map((account) => (
                      <NativeSelectOption key={account.id} value={account.id}>
                        {account.name} · {account.nature} · {account.id}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                  {errors.account && (
                    <FieldError id="cash-correction-account-error">
                      {errors.account}
                    </FieldError>
                  )}
                </Field>
              )}
              {attribution && (
                <Field data-invalid={!!errors.participant}>
                  <p>
                    Recorded {standalone ? "Participant" : "payer"}{" "}
                    {recordedParticipant
                      ? `${recordedParticipant.name} · `
                      : ""}
                    {source.participantId}
                  </p>
                  <FieldLabel htmlFor="cash-correction-participant">
                    {standalone
                      ? "Correct Participant"
                      : "Actual payer and receipt owner"}
                  </FieldLabel>
                  <NativeSelect
                    id="cash-correction-participant"
                    value={correctedParticipantId}
                    aria-invalid={!!errors.participant}
                    aria-describedby={
                      errors.participant
                        ? "cash-correction-participant-error"
                        : undefined
                    }
                    onChange={(e) => {
                      edit();
                      setCorrectedParticipantId(e.target.value);
                    }}
                  >
                    <NativeSelectOption value="">
                      Choose Participant
                    </NativeSelectOption>
                    {participants
                      .filter(
                        (p) =>
                          p.id !== source.participantId &&
                          p.ledgerId === source.ledgerId &&
                          p.status === "active",
                      )
                      .map((p) => (
                        <NativeSelectOption key={p.id} value={p.id}>
                          {p.name} · {p.id}
                        </NativeSelectOption>
                      ))}
                  </NativeSelect>
                  {errors.participant && (
                    <FieldError id="cash-correction-participant-error">
                      {errors.participant}
                    </FieldError>
                  )}
                </Field>
              )}
              <Field data-disabled={busy} data-invalid={!!errors.reason}>
                <FieldLabel htmlFor="cash-correction-reason">Reason</FieldLabel>
                <Textarea
                  ref={first}
                  id="cash-correction-reason"
                  value={reason}
                  aria-invalid={!!errors.reason}
                  aria-describedby={
                    errors.reason ? "cash-correction-reason-error" : undefined
                  }
                  onChange={(e) => {
                    edit();
                    setReason(e.target.value);
                  }}
                />
                {errors.reason ? (
                  <FieldError id="cash-correction-reason-error">
                    {errors.reason}
                  </FieldError>
                ) : null}
              </Field>
              {dateOnly && (
                <Field data-invalid={!!errors.date}>
                  <FieldLabel htmlFor="cash-correction-date">
                    Corrected Settlement date
                  </FieldLabel>
                  <Input
                    id="cash-correction-date"
                    type="date"
                    value={correctedTransactionDate}
                    aria-invalid={!!errors.date}
                    aria-describedby={
                      errors.date ? "cash-correction-date-error" : undefined
                    }
                    onChange={(event) => {
                      edit();
                      setCorrectedTransactionDate(event.target.value);
                    }}
                  />
                  {errors.date && (
                    <FieldError id="cash-correction-date-error">
                      {errors.date}
                    </FieldError>
                  )}
                </Field>
              )}
              {editFacts && !standalone ? (
                <Field data-disabled={busy} data-invalid={!!errors.amount}>
                  <FieldLabel htmlFor="cash-correction-amount">
                    Corrected cash receipt
                  </FieldLabel>
                  <Input
                    id="cash-correction-amount"
                    inputMode="decimal"
                    value={amount}
                    aria-invalid={!!errors.amount}
                    aria-describedby={
                      errors.amount ? "cash-correction-amount-error" : undefined
                    }
                    onChange={(e) => {
                      edit();
                      setAmount(e.target.value);
                    }}
                  />
                  {errors.amount ? (
                    <FieldError id="cash-correction-amount-error">
                      {errors.amount}
                    </FieldError>
                  ) : null}
                </Field>
              ) : null}
              {editFacts && !cashOnly ? (
                <Field data-disabled={busy} data-invalid={!!errors.forgiveness}>
                  <FieldLabel htmlFor="cash-correction-forgiveness">
                    Corrected forgiveness
                  </FieldLabel>
                  <Input
                    id="cash-correction-forgiveness"
                    inputMode="decimal"
                    value={forgiveness}
                    aria-invalid={!!errors.forgiveness}
                    aria-describedby={
                      errors.forgiveness
                        ? "cash-correction-forgiveness-error"
                        : undefined
                    }
                    onChange={(e) => {
                      edit();
                      setForgiveness(e.target.value);
                    }}
                  />
                  {errors.forgiveness ? (
                    <FieldError id="cash-correction-forgiveness-error">
                      {errors.forgiveness}
                    </FieldError>
                  ) : null}
                </Field>
              ) : null}
              <p>
                Currency {source.amount.currency}
                {editFacts && variant === "combined"
                  ? ". Cash is applied before forgiveness."
                  : "."}
              </p>
              {editFacts && !standalone ? (
                <Field data-disabled={busy}>
                  <FieldLabel htmlFor="cash-correction-disposition">
                    Excess disposition
                  </FieldLabel>
                  <NativeSelect
                    id="cash-correction-disposition"
                    value={disposition}
                    onChange={(e) => {
                      edit();
                      setDisposition(e.target.value as typeof disposition);
                    }}
                  >
                    <NativeSelectOption value="none">
                      No uncommitted excess
                    </NativeSelectOption>
                    <NativeSelectOption value="retainCredit">
                      Retain excess as Participant credit
                    </NativeSelectOption>
                    <NativeSelectOption value="acceptIncome">
                      Explicitly accept excess as Income
                    </NativeSelectOption>
                  </NativeSelect>
                </Field>
              ) : null}
              {editFacts && disposition === "acceptIncome" ? (
                <Field data-disabled={busy} data-invalid={!!errors.category}>
                  <FieldLabel htmlFor="cash-correction-category">
                    Income Category
                  </FieldLabel>
                  <NativeSelect
                    id="cash-correction-category"
                    value={categoryId}
                    aria-invalid={!!errors.category}
                    aria-describedby={
                      errors.category
                        ? "cash-correction-category-error"
                        : undefined
                    }
                    onChange={(e) => {
                      edit();
                      setCategoryId(e.target.value);
                    }}
                  >
                    <NativeSelectOption value="">
                      Uncategorized
                    </NativeSelectOption>
                    {categories.data?.map((c) => (
                      <NativeSelectOption
                        key={c.id}
                        value={c.id}
                        disabled={c.status !== "active"}
                      >
                        {c.name} · {c.status} · {c.id}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                  {categories.isPending ? (
                    <p role="status">Loading Categories…</p>
                  ) : null}
                  {categories.isError ? (
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => void categories.refetch()}
                    >
                      Retry Categories
                    </Button>
                  ) : null}
                  {errors.category ? (
                    <FieldError id="cash-correction-category-error">
                      {errors.category}
                    </FieldError>
                  ) : null}
                </Field>
              ) : null}
            </FieldGroup>
          </FieldSet>
          {error || create.error || dateAlreadyApplied ? (
            <Alert variant="destructive">
              <AlertTitle>
                {dateAlreadyApplied
                  ? "Another session already applied this Settlement date."
                  : error || create.error}
              </AlertTitle>
            </Alert>
          ) : null}
          {create.rejected && !dateAlreadyApplied ? (
            <p role="status">
              The original Correction was rejected. Its preview may be stale.
              Request a fresh complete preview and explicitly confirm again
              under a new submission identity.
            </p>
          ) : null}
          {create.unresolved ? (
            <p role="status">
              The original command is retained. Check outcome or retry it in
              Finance recovery. Do not submit another Correction.
            </p>
          ) : null}
          {shown ? (
            <section
              aria-label={
                dateOnly
                  ? "Settlement date Correction preview"
                  : accountOnly
                    ? "Receiving Account Correction preview"
                    : attribution
                      ? "Settlement attribution preview"
                      : cashOnly
                        ? "Cash Correction preview"
                        : "Settlement Correction preview"
              }
              className="flex flex-col gap-3"
            >
              <h3 className="font-semibold">
                {dateOnly
                  ? "Settlement date Correction preview"
                  : accountOnly
                    ? "Receiving Account Correction preview"
                    : attribution
                      ? "Settlement attribution preview"
                      : cashOnly
                        ? "Cash Correction preview"
                        : "Settlement Correction preview"}
              </h3>
              <p>Reason: {shown.plan.reason}</p>
              <SettlementCorrectionConsequences
                plan={shown.plan}
                ledgerId={source.ledgerId}
                participants={participants}
              />
            </section>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Close
            </Button>
            <Button
              type="submit"
              disabled={busy || dateAlreadyApplied || !create.ready}
            >
              Preview Correction
            </Button>
            {shown ? (
              <Button
                ref={confirm}
                type="button"
                disabled={busy || !create.ready}
                onClick={() =>
                  void create.submit({
                    operation: "createFinanceSettlementCorrection",
                    workflow: "settlementCorrection",
                    targetLedgerId: source.ledgerId,
                    body: {
                      ...shown.draft,
                      previewToken: shown.plan.previewToken,
                    },
                  })
                }
              >
                Confirm Correction
              </Button>
            ) : null}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
