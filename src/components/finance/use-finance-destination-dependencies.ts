import { useIsMutating } from "@tanstack/react-query";
import { useSearchParams } from "react-router";
import { z } from "zod";

import {
  useListFinanceAccounts,
  useListFinanceCurrencies,
  useListFinanceParticipants,
} from "@/api/generated/core-console";
import {
  AccountResponse,
  CurrencyResponse,
  ParticipantResponse,
} from "@/api/generated/schemas";

import { useFinanceSubmissions } from "./finance-submission-context";

export function useFinanceDestinationAddressing() {
  const [params, setParams] = useSearchParams();
  const parseAddress = (name: string) => {
    const values = params.getAll(name);
    if (!values.length) return { valid: true, id: undefined };
    const result = z.uuid().safeParse(values.length === 1 ? values[0] : "");
    return {
      valid: result.success,
      id: result.success ? result.data : undefined,
    };
  };
  return { parseAddress, setParams };
}

export function useFinanceDestinationDependencies(
  ledgerId: string,
  participantId?: string | undefined,
) {
  const accounts = useListFinanceAccounts(ledgerId, {
    query: {
      select: (response) => AccountResponse.array().parse(response.data),
    },
  });
  const participants = useListFinanceParticipants(ledgerId, {
    query: {
      select: (response) =>
        ParticipantResponse.array()
          .refine((items) => items.every((item) => item.ledgerId === ledgerId))
          .parse(response.data),
    },
  });
  const currencies = useListFinanceCurrencies({
    query: {
      select: (response) => CurrencyResponse.array().parse(response.data),
    },
  });
  const ready =
    accounts.isSuccess && participants.isSuccess && currencies.isSuccess;
  const selected = participants.data?.find((item) => item.id === participantId);
  const refresh = async () => {
    await Promise.allSettled([
      accounts.refetch(),
      participants.refetch(),
      currencies.refetch(),
    ]);
  };
  return { accounts, participants, currencies, ready, selected, refresh };
}

export function useFinanceDestinationGuard(
  ledgerId: string,
  operation: "createFinanceAdvance" | "createFinanceSettlement",
  dependenciesReady: boolean,
) {
  const journal = useFinanceSubmissions();
  const pending = useIsMutating({ mutationKey: [operation] }) > 0;
  const retained = journal.records.some(
    (record) =>
      record.operation === operation &&
      record.targetLedgerId === ledgerId &&
      record.state === "unresolved",
  );
  const unavailable =
    !dependenciesReady ||
    !journal.ready ||
    !journal.recoveryLoaded ||
    pending ||
    retained;
  return { retained, unavailable };
}
