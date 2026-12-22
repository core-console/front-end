import { useRef, useState } from "react";
import { AdvanceFormDialog } from "./advance-form-dialog";
import { AdvanceDetail } from "./advance-detail";
import { ParticipantObligations } from "./participant-obligations";
import {
  FinanceDestinationAddressedAlert,
  FinanceDestinationDependencyStatus,
  FinanceDestinationRetainedNotice,
  FinanceParticipantSelector,
} from "./finance-destination-shared";
import {
  useFinanceDestinationAddressing,
  useFinanceDestinationDependencies,
  useFinanceDestinationGuard,
} from "./use-finance-destination-dependencies";
import { Button } from "@/components/ui/button";

export function AdvancesDestination({ ledgerId }: { ledgerId: string }) {
  const [open, setOpen] = useState<"pure" | "shared" | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const sharedTrigger = useRef<HTMLButtonElement>(null);
  const { parseAddress, setParams } = useFinanceDestinationAddressing();
  const person = parseAddress("participant_id");
  const advance = parseAddress("advance_id");
  const { accounts, participants, currencies, ready, selected, refresh } =
    useFinanceDestinationDependencies(ledgerId, person.id);
  const { retained, unavailable } = useFinanceDestinationGuard(
    ledgerId,
    "createFinanceAdvance",
    ready,
  );
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <p className="text-sm text-muted-foreground">
        Record Advances or shared purchases with explicit shares, funded by an
        Asset or Liability Account. Inspect each Participant's remaining
        receivable.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          ref={trigger}
          disabled={unavailable}
          onClick={() => setOpen("pure")}
        >
          Record Advance
        </Button>
        <Button
          ref={sharedTrigger}
          disabled={unavailable}
          onClick={() => setOpen("shared")}
        >
          Record shared purchase
        </Button>
        <Button variant="outline" onClick={refresh}>
          Refresh dependencies
        </Button>
      </div>
      <FinanceDestinationDependencyStatus
        loading={
          accounts.isPending || participants.isPending || currencies.isPending
        }
        failed={accounts.isError || participants.isError || currencies.isError}
        loadingMessage="Loading Advance dependencies…"
        errorMessage="Advance dependencies could not be loaded. Refresh dependencies to try again."
      />
      <FinanceDestinationRetainedNotice retained={retained} entity="Advance" />
      {participants.data ? (
        <FinanceParticipantSelector
          id="receivable-participant"
          label="Inspect Participant receivables"
          ledgerId={ledgerId}
          participants={participants.data}
          selectedId={selected?.id}
          setSearchParams={setParams}
        />
      ) : null}
      <FinanceDestinationAddressedAlert
        invalid={
          !person.valid ||
          !advance.valid ||
          !!(person.id && participants.isSuccess && !selected)
        }
        entity="Advance"
      />
      {person.valid && selected ? (
        <ParticipantObligations
          key={selected.id}
          ledgerId={ledgerId}
          participantId={selected.id}
        />
      ) : null}
      {advance.valid && advance.id ? (
        <AdvanceDetail
          ledgerId={ledgerId}
          advanceId={advance.id}
          accounts={accounts.data ?? []}
          participants={participants.data ?? []}
          dependenciesReady={ready}
          refreshDependencies={refresh}
        />
      ) : null}
      {open && accounts.data && participants.data && currencies.data ? (
        <AdvanceFormDialog
          shared={open === "shared"}
          ledgerId={ledgerId}
          accounts={accounts.data}
          participants={participants.data}
          currencies={currencies.data}
          onClose={() => setOpen(null)}
          onConfirmed={(id, participantId) => {
            setOpen(null);
            setParams({
              ledger: ledgerId,
              participant_id: participantId,
              advance_id: id,
            });
          }}
          finalFocus={open === "shared" ? sharedTrigger : trigger}
          refreshDependencies={refresh}
        />
      ) : null}
    </div>
  );
}
