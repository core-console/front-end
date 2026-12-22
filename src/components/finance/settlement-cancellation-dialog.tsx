import {
  useEffect,
  useRef,
  useState,
  type ComponentProps,
  type FormEvent,
} from "react";
import { useQueryClient } from "@tanstack/react-query";

import { usePreviewFinanceSettlementCorrection } from "@/api/generated/core-console";
import {
  type AccountResponse,
  type SettlementCorrectionPreview,
} from "@/api/generated/schemas";
import { env } from "@/config/env";
import { problemFromValue } from "@/lib/problem-details";
import { Alert, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";

import { errorBody } from "./submission-evidence";
import {
  parseSettlementCancellationPreview,
  settlementCancellationDraft,
} from "./settlement-correction";
import { SettlementCancellationConsequences } from "./settlement-cancellation-consequences";
import type { SettlementSource } from "./settlement-source";
import { useFinanceCreate } from "./use-finance-create";

export function SettlementCancellationDialog({
  source,
  accounts,
  onClose,
  onConfirmed,
  finalFocus,
}: {
  source: SettlementSource;
  accounts: AccountResponse[];
  onClose: () => void;
  onConfirmed: () => void;
  finalFocus: ComponentProps<typeof DialogContent>["finalFocus"];
}) {
  const [reason, setReason] = useState("");
  const [cashDidNotOccur, setCashDidNotOccur] = useState(false);
  const [plan, setPlan] = useState<SettlementCorrectionPreview | null>(null);
  const [error, setError] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const restoreDraftFocus = useRef(false);
  const queryClient = useQueryClient();
  const creditReturn = "payingAccountId" in source;
  const showCashAttestation = creditReturn || "receivingAccountId" in source;
  const preview = usePreviewFinanceSettlementCorrection({
    mutation: { retry: false },
  });

  async function refreshAffectedResources() {
    restoreDraftFocus.current = true;
    setRefreshing(true);
    try {
      const prefix = `${env.VITE_API_BASE_URL}/finance/ledgers/${source.ledgerId}/`;
      await queryClient.invalidateQueries({
        predicate: ({ queryKey }) =>
          queryKey.some(
            (key) => typeof key === "string" && key.startsWith(prefix),
          ),
      });
    } finally {
      setRefreshing(false);
    }
  }

  const create = useFinanceCreate(
    onConfirmed,
    `${source.ledgerId}|${source.id}|cancel`,
    true,
    {
      operation: "createFinanceSettlementCorrection",
      onRejected: async () => {
        setPlan(null);
        setError(
          "Cancellation was rejected. Review the updated facts and request a fresh preview.",
        );
        await refreshAffectedResources();
      },
    },
  );
  const busy =
    Boolean(source.cancelled) ||
    preview.isPending ||
    create.pending ||
    create.unresolved ||
    refreshing;
  useEffect(() => {
    if (plan) heading.current?.focus();
  }, [plan]);
  useEffect(() => {
    if (!busy && restoreDraftFocus.current) {
      restoreDraftFocus.current = false;
      input.current?.focus();
    }
  }, [busy]);

  function edit() {
    create.edited();
    setPlan(null);
    setError("");
  }

  async function showPreview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPlan(null);
    setError("");
    const draft = settlementCancellationDraft.safeParse({
      settlementId: source.id,
      kind: "cancel",
      reason,
      cashDidNotOccur,
    });
    if (!draft.success) {
      setError("Enter a cancellation reason of 1 to 500 characters.");
      input.current?.focus();
      return;
    }
    try {
      const response = await preview.mutateAsync({
        ledgerId: source.ledgerId,
        data: draft.data,
      });
      setPlan(
        parseSettlementCancellationPreview(response.data, source, draft.data),
      );
    } catch (failure) {
      const problem = problemFromValue(errorBody(failure));
      setError(
        problem?.detail ??
          "The cancellation preview could not be read. Your draft is preserved.",
      );
      await refreshAffectedResources();
    }
  }

  const cancellation = plan?.cancellation;
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        initialFocus={input}
        finalFocus={finalFocus}
        className="max-h-[85dvh] overflow-y-auto sm:max-w-3xl"
      >
        <DialogHeader>
          <DialogTitle>Cancel incorrect Settlement</DialogTitle>
          <DialogDescription>
            Enter the reason and review the changes to the Settlement, its
            linked records, and Account balances.
          </DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => void showPreview(event)}
        >
          <label className="flex flex-col gap-2 font-medium">
            Cancellation reason
            <Textarea
              ref={input}
              value={reason}
              required
              disabled={busy}
              onChange={(event) => {
                edit();
                setReason(event.currentTarget.value);
              }}
            />
          </label>
          {showCashAttestation && (
            <label className="flex items-start gap-2">
              <input
                type="checkbox"
                className="mt-1"
                checked={cashDidNotOccur}
                disabled={busy}
                onChange={(event) => {
                  edit();
                  setCashDidNotOccur(event.currentTarget.checked);
                }}
              />
              {creditReturn
                ? "I verified that the recorded cash outflow did not occur."
                : "I verified that the recorded cash receipt did not occur."}
            </label>
          )}
          {(error || create.error) && (
            <Alert variant="destructive">
              <AlertTitle>{error || create.error}</AlertTitle>
            </Alert>
          )}
          {create.unresolved && !create.succeeded && !create.pending && (
            <p role="status">
              Resolve the original cancellation in Finance recovery before
              submitting another action.
            </p>
          )}
          {plan && cancellation && (
            <section
              className="flex flex-col gap-3"
              aria-label="Settlement cancellation preview"
            >
              <h3 ref={heading} tabIndex={-1} className="font-semibold">
                Settlement cancellation preview
              </h3>
              <SettlementCancellationConsequences
                plan={plan}
                cancellation={cancellation}
                accounts={accounts}
              />
            </section>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Close
            </Button>
            <Button type="submit" disabled={busy || !create.ready}>
              Preview cancellation
            </Button>
            {plan &&
              cancellation &&
              cancellation.blockedReasons.length === 0 && (
                <Button
                  type="button"
                  variant="destructive"
                  disabled={busy || !create.ready}
                  onClick={() => {
                    void create.submit({
                      operation: "createFinanceSettlementCorrection",
                      workflow: "settlementCorrection",
                      targetLedgerId: source.ledgerId,
                      body: {
                        kind: "cancel",
                        settlementId: source.id,
                        reason,
                        cashDidNotOccur,
                        previewToken: plan.previewToken,
                      },
                    });
                  }}
                >
                  Confirm Settlement cancellation
                </Button>
              )}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
