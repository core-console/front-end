import type { UseQueryResult } from "@tanstack/react-query";
import { useEffect, useId, useRef, useState } from "react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { glossary, locale, localizeTerms, messages } from "@/lib/i18n";

export type TransactionDependencyQuery<TData = unknown> = Pick<
  UseQueryResult<TData, Error>,
  | "data"
  | "dataUpdatedAt"
  | "isError"
  | "isFetchedAfterMount"
  | "isFetching"
  | "isPending"
  | "isPlaceholderData"
  | "isRefetchError"
  | "isSuccess"
  | "refetch"
>;

export function TransactionDependencyStatus<TData = unknown>({
  focusRetryRequest,
  label,
  query,
  retry,
}: {
  focusRetryRequest?: number;
  label: string;
  query: TransactionDependencyQuery<TData>;
  retry?: () => Promise<unknown> | void;
}) {
  // Retain the retry control after recovery so keyboard focus stays in place.
  const [retainRetryControl, setRetainRetryControl] = useState(false);
  const [manualRetryActive, setManualRetryActive] = useState(false);
  const retryRef = useRef<HTMLButtonElement>(null);
  const focusedRetryRequestRef = useRef(0);
  const descriptionId = useId();
  const copy = messages.finance.transactionDependencies;
  const queryFailed = query.isError && !query.isFetching;
  const failed = queryFailed && !manualRetryActive;
  const dependencyLabel =
    label === glossary.account
      ? "{account}"
      : label === glossary.category
        ? "{category}"
        : label;
  const message =
    query.isFetching || manualRetryActive
      ? manualRetryActive
        ? copy.retrying(dependencyLabel)
        : copy.loading(dependencyLabel)
      : failed
        ? copy.failed(dependencyLabel)
        : query.isPending
          ? copy.loading(dependencyLabel)
          : copy.recovered(dependencyLabel);
  useEffect(() => {
    if (
      !focusRetryRequest ||
      focusedRetryRequestRef.current === focusRetryRequest ||
      !failed
    )
      return;
    const button = retryRef.current;
    if (!button) return;
    focusedRetryRequestRef.current = focusRetryRequest;
    button.focus();
  }, [failed, focusRetryRequest]);
  if (!query.isPending && !query.isError && !retainRetryControl) return null;

  return (
    <Alert lang={locale} role={failed ? "alert" : "status"}>
      <AlertDescription className="flex flex-col items-start gap-2">
        <p id={descriptionId}>{localizeTerms(message)}</p>
        {query.isError || retainRetryControl ? (
          <Button
            aria-describedby={descriptionId}
            disabled={!failed}
            focusableWhenDisabled
            onClick={() => {
              if (!failed) return;
              setRetainRetryControl(true);
              setManualRetryActive(true);
              const action =
                retry ?? (() => query.refetch({ cancelRefetch: false }));
              void Promise.resolve(action()).finally(() =>
                setManualRetryActive(false),
              );
            }}
            onFocus={() => setRetainRetryControl(true)}
            ref={retryRef}
            size="sm"
            type="button"
            variant="outline"
          >
            {localizeTerms(copy.retry(dependencyLabel))}
          </Button>
        ) : null}
      </AlertDescription>
    </Alert>
  );
}
