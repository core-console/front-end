import type { ParticipantResponse } from "@/api/generated/schemas";

import { Alert, AlertTitle } from "@/components/ui/alert";
import { Field, FieldLabel } from "@/components/ui/field";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";

export function FinanceDestinationDependencyStatus({
  errorMessage,
  failed,
  loading,
  loadingMessage,
}: {
  errorMessage: string;
  failed: boolean;
  loading: boolean;
  loadingMessage: string;
}) {
  return (
    <>
      {loading ? <p role="status">{loadingMessage}</p> : null}
      {failed ? (
        <Alert variant="destructive">
          <AlertTitle>{errorMessage}</AlertTitle>
        </Alert>
      ) : null}
    </>
  );
}

export function FinanceDestinationRetainedNotice({
  entity,
  retained,
}: {
  entity: "Advance" | "Settlement";
  retained: boolean;
}) {
  if (!retained) return null;
  return (
    <p role="status">
      {`Resolve the retained ${entity} in Finance recovery before recording another ${entity} in this Ledger.`}
    </p>
  );
}

export function FinanceDestinationAddressedAlert({
  entity,
  invalid,
}: {
  entity: "Advance" | "Settlement";
  invalid: boolean;
}) {
  if (!invalid) return null;
  return (
    <Alert variant="destructive">
      <AlertTitle>
        {`The addressed Participant or ${entity} is unavailable in this Ledger. Choose a valid Participant to continue.`}
      </AlertTitle>
    </Alert>
  );
}

export function FinanceParticipantSelector({
  id,
  label,
  ledgerId,
  participants,
  selectedId,
  setSearchParams,
}: {
  id: string;
  label: string;
  ledgerId: string;
  participants: ParticipantResponse[];
  selectedId?: string | undefined;
  setSearchParams: (next: URLSearchParams) => void;
}) {
  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <NativeSelect
        id={id}
        value={selectedId ?? ""}
        onChange={(event) => {
          const next = new URLSearchParams({ ledger: ledgerId });
          if (event.target.value)
            next.set("participant_id", event.target.value);
          setSearchParams(next);
        }}
      >
        <NativeSelectOption value="">Choose Participant</NativeSelectOption>
        {participants.map((item) => (
          <NativeSelectOption key={item.id} value={item.id}>
            {item.name} ({item.status}) · {item.id}
          </NativeSelectOption>
        ))}
      </NativeSelect>
    </Field>
  );
}
