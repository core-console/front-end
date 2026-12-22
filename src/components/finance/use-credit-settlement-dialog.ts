import { useEffect, useRef, useState, type FormEvent } from "react";
import { usePreviewFinanceSettlement } from "@/api/generated/core-console";
import type {
  CreateFinanceSettlementBody,
  PreviewFinanceSettlementBody,
} from "@/api/generated/schemas";
import { useFinanceSubmissions } from "./finance-submission-context";
import { useFinanceCreate } from "./use-finance-create";

type CreditSettlementDraft = Extract<
  PreviewFinanceSettlementBody,
  { kind: "creditApplication" | "creditReturn" }
>;
type CreditSettlementBody = Extract<
  CreateFinanceSettlementBody,
  { kind: "creditApplication" | "creditReturn" }
>;

export function useCreditSettlementDialog<
  Draft extends CreditSettlementDraft,
  Preview extends { previewToken: string },
>({
  ledgerId,
  participantId,
  onConfirmed,
  idPrefix,
  validate,
  buildDraft,
  validatePreview,
  previewFailedMessage,
  refetchRelated,
  refreshDependencies,
}: {
  ledgerId: string;
  participantId: string;
  onConfirmed: (id: string, participantId: string) => void;
  idPrefix: "credit" | "return";
  validate: () => Record<string, string>;
  buildDraft: () => Draft | null;
  validatePreview: (data: unknown, draft: Draft) => Preview;
  previewFailedMessage: string;
  refetchRelated: () => Promise<unknown>[];
  refreshDependencies: () => Promise<void>;
}) {
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [storedReview, setReview] = useState<{
    draft: Draft;
    preview: Preview;
  } | null>(null);
  const first = useRef<HTMLSelectElement>(null);
  const confirm = useRef<HTMLButtonElement>(null);
  const journal = useFinanceSubmissions();
  const preview = usePreviewFinanceSettlement({ mutation: { retry: false } });
  const create = useFinanceCreate(
    (result) => {
      if (
        result.record.state === "resolved" &&
        result.record.resolution.kind === "receipt" &&
        result.record.resolution.receipt.outcome.kind === "created"
      )
        onConfirmed(
          result.record.resolution.receipt.outcome.resource.id,
          participantId,
        );
    },
    ledgerId,
    true,
    { operation: "createFinanceSettlement" },
  );
  const review = create.rejected ? null : storedReview;
  const locked = create.pending || create.unresolved;
  const busy = locked || preview.isPending || refreshing;
  useEffect(() => {
    if (review) confirm.current?.focus();
  }, [review]);
  useEffect(() => {
    if (create.rejected) first.current?.focus();
  }, [create.rejected]);
  function edit() {
    create.edited();
    setReview(null);
    setErrors({});
    setError("");
  }
  async function showPreview(event: FormEvent) {
    event.preventDefault();
    if (busy || !journal.isCurrentNamespace()) return;
    setReview(null);
    if (create.rejected) create.startAnother();
    const invalid = validate();
    setErrors(invalid);
    if (Object.keys(invalid).length) {
      document
        .getElementById(`${idPrefix}-${Object.keys(invalid)[0]}`)
        ?.focus();
      return;
    }
    const draft = buildDraft();
    if (!draft) return;
    setError("");
    try {
      const response = await preview.mutateAsync({ ledgerId, data: draft });
      const result = validatePreview(response.data, draft);
      if (journal.isCurrentNamespace()) setReview({ draft, preview: result });
    } catch {
      if (journal.isCurrentNamespace()) setError(previewFailedMessage);
    }
  }
  function refresh() {
    edit();
    setRefreshing(true);
    void Promise.allSettled([
      refreshDependencies(),
      ...refetchRelated(),
    ]).finally(() => setRefreshing(false));
  }
  function confirmReview() {
    if (!review) return;
    void create.submit({
      operation: "createFinanceSettlement",
      workflow: "settlement",
      targetLedgerId: ledgerId,
      body: {
        ...review.draft,
        previewToken: review.preview.previewToken,
      } satisfies CreditSettlementBody,
    });
  }
  return {
    errors,
    error,
    refreshing,
    first,
    confirm,
    create,
    review,
    locked,
    busy,
    previewPending: preview.isPending,
    journalReady: journal.ready,
    edit,
    showPreview,
    refresh,
    confirmReview,
  };
}
