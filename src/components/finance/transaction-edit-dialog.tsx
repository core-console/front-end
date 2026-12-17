import {
  claimReplacement,
  releaseReplacement,
  replacementKey,
  replacementPending as isReplacementPending,
  subscribeReplacement,
} from "./ordinary-transaction-replacement";
import { type InfiniteData, useQueryClient } from "@tanstack/react-query";
import {
  type FormEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import {
  getGetFinanceOverviewQueryKey,
  getGetFinanceTransactionQueryKey,
  getListFinanceAccountsQueryKey,
  getListFinanceTransactionsQueryKey,
  useGetFinanceTransaction,
  useListFinanceAccounts,
  useListFinanceCategories,
  useListFinanceCurrencies,
  useReplaceFinanceTransaction,
} from "@/api/generated/core-console";
import {
  AccountResponse,
  CategoryResponse,
  CurrencyResponse,
  FinanceRequestDate,
  FinanceTransactionResponse,
  ProblemDetails,
  ReplaceFinanceTransactionBody,
  type FinanceTransactionResponseOutput,
  type TransactionHistoryPageResponseOutput,
} from "@/api/generated/schemas";
import {
  getTransactionDeletion,
  useTransactionDeletion,
} from "@/components/finance/transaction-deletion";
import { reconcileOrdinaryReplacementHistories } from "@/components/finance/transaction-history-cache";
import { TransactionDependencyStatus } from "@/components/finance/transaction-dependency-status";
import { buildWorkflowReferenceLabels } from "@/components/finance/transaction-form-identity";
import { transferCurrencyMismatchDetail } from "@/components/finance/transaction-problem";
import {
  glossary,
  locale,
  localizeTerms,
  localizeTermsText,
  messages,
} from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";

type Ordinary = Extract<
  FinanceTransactionResponseOutput,
  { kind: "income" | "expense" | "internalTransfer" }
>;
type FieldName =
  | "amount"
  | "accountId"
  | "sourceAccountId"
  | "destinationAccountId"
  | "categoryId"
  | "transactionDate"
  | "note";
type Reference = { id: string; name: string; status: "active" | "archived" };
type TransferAccountConflictCode =
  "finance_account_archived" | "finance_account_not_found";
type AccountConflictCheck = "idle" | "classifying" | "refreshFailed";
type AccountConflictSelection = {
  destinationId: string;
  sourceId: string;
};
const editCopy = messages.finance.transactions.edit;
const validationCopy = messages.finance.transactions.formValidation;
const decimal = /^\d+(?:\.\d+)?$/;

// A replacement owns its identity from preflight through cache reconciliation,
// even when navigation unmounts the form that started it.

function status(error: unknown) {
  return typeof error === "object" && error !== null && "status" in error
    ? error.status
    : undefined;
}

function parseProblem(error: unknown) {
  const parsed = ProblemDetails.safeParse(
    typeof error === "object" && error !== null && "info" in error
      ? error.info
      : undefined,
  );
  return parsed.success ? parsed.data : undefined;
}

type AccountRoleConflictKind = "archived" | "missing";

function classifyTransferAccountRole(
  accountId: string,
  freshAccounts: readonly AccountResponse[],
  originalId: string | undefined,
): "valid" | AccountRoleConflictKind {
  const fresh = freshAccounts.find((item) => item.id === accountId);
  if (!fresh) return "missing";
  if (fresh.status === "active") return "valid";
  return accountId === originalId ? "valid" : "archived";
}

function roleConflictMessage(
  role: "sourceAccountId" | "destinationAccountId",
  kind: AccountRoleConflictKind,
) {
  if (role === "sourceAccountId")
    return kind === "archived"
      ? editCopy.errors.sourceAccountArchived
      : editCopy.errors.sourceAccountMissing;
  return kind === "archived"
    ? editCopy.errors.destinationAccountArchived
    : editCopy.errors.destinationAccountMissing;
}

export function TransactionEditDialog({
  ledgerId,
  transactionId,
  onClose,
  onSaved,
  onUnavailable,
}: {
  ledgerId: string;
  transactionId: string;
  onClose: () => void;
  onSaved: (kind: Ordinary["kind"]) => void;
  onUnavailable: () => void;
}) {
  const pending = useRef(false);
  const unavailableCalled = useRef(false);
  const [busy, setBusy] = useState(false);
  const queryClient = useQueryClient();
  const terminalDeletion = useTransactionDeletion(ledgerId, transactionId);
  const [editTransaction, setEditTransaction] = useState<Ordinary | null>(null);
  const lockKey = replacementKey(ledgerId, transactionId);
  const replacementPending = useSyncExternalStore(subscribeReplacement, () =>
    isReplacementPending(lockKey),
  );
  const [needsFreshDetail, setNeedsFreshDetail] = useState(replacementPending);
  const [refreshFailed, setRefreshFailed] = useState(false);
  const unavailable = useCallback(async () => {
    const historyKey = getListFinanceTransactionsQueryKey(ledgerId);
    const detailKey = getGetFinanceTransactionQueryKey(ledgerId, transactionId);
    void queryClient.invalidateQueries({
      queryKey: getGetFinanceOverviewQueryKey(ledgerId),
      refetchType: "none",
    });
    await Promise.all([
      queryClient.cancelQueries({ queryKey: historyKey }),
      queryClient.cancelQueries({ queryKey: detailKey }),
    ]);
    queryClient.removeQueries({ queryKey: detailKey, exact: true });
    queryClient.setQueriesData<
      InfiniteData<TransactionHistoryPageResponseOutput>
    >({ queryKey: historyKey }, (current) =>
      current?.pages
        ? {
            ...current,
            pages: current.pages.map((page) => ({
              ...page,
              items: page.items.filter((item) => item.id !== transactionId),
            })),
          }
        : current,
    );
    void Promise.allSettled([
      queryClient.invalidateQueries({ queryKey: historyKey }),
      queryClient.invalidateQueries({
        queryKey: getListFinanceAccountsQueryKey(ledgerId),
      }),
      queryClient.invalidateQueries({
        queryKey: getGetFinanceOverviewQueryKey(ledgerId),
      }),
      queryClient.resetQueries({
        predicate: (query) =>
          String(query.queryKey[0]).includes(
            `/finance/ledgers/${ledgerId}/accounts/`,
          ) &&
          String(query.queryKey[0]).includes("/balance-adjustment-context"),
      }),
    ]);
    onUnavailable();
  }, [ledgerId, transactionId, queryClient, onUnavailable]);
  const query = useGetFinanceTransaction(ledgerId, transactionId, {
    query: {
      enabled: () =>
        !getTransactionDeletion(queryClient, ledgerId, transactionId),
      refetchOnMount: "always",
      retry: (count, error) => status(error) !== 404 && count < 3,
      select: (response) => FinanceTransactionResponse.parse(response.data),
    },
  });
  // Cached detail cannot authorize an edit after a failed or unfinished refresh.
  const ready =
    query.isFetchedAfterMount &&
    query.isSuccess &&
    !query.isFetching &&
    !query.isRefetchError;
  const refetchDetail = query.refetch;
  useEffect(() => {
    if (replacementPending && !pending.current) {
      setNeedsFreshDetail(true);
      setEditTransaction(null);
    }
  }, [replacementPending]);
  useEffect(() => {
    if (
      replacementPending ||
      !needsFreshDetail ||
      refreshFailed ||
      getTransactionDeletion(queryClient, ledgerId, transactionId)
    )
      return;
    let active = true;
    void refetchDetail().then((result) => {
      if (!active) return;
      if (result.isError && status(result.error) === 404) return;
      if (
        result.isSuccess &&
        !result.isRefetchError &&
        result.data &&
        result.data.kind !== "balanceAdjustment" &&
        result.data.id === transactionId &&
        result.data.ledgerId === ledgerId
      ) {
        setEditTransaction(result.data as Ordinary);
        setNeedsFreshDetail(false);
      } else {
        setRefreshFailed(true);
      }
    });
    return () => {
      active = false;
    };
  }, [
    replacementPending,
    needsFreshDetail,
    refreshFailed,
    refetchDetail,
    ledgerId,
    transactionId,
    queryClient,
  ]);
  useEffect(() => {
    if (
      ready &&
      !replacementPending &&
      !needsFreshDetail &&
      query.data &&
      query.data.kind !== "balanceAdjustment" &&
      query.data.id === transactionId &&
      query.data.ledgerId === ledgerId
    ) {
      setEditTransaction((current) => current ?? (query.data as Ordinary));
    }
  }, [
    ready,
    replacementPending,
    needsFreshDetail,
    query.data,
    ledgerId,
    transactionId,
  ]);
  useEffect(() => {
    if (
      query.isFetchedAfterMount &&
      query.isError &&
      status(query.error) === 404 &&
      !unavailableCalled.current
    ) {
      unavailableCalled.current = true;
      void unavailable();
    }
  }, [query.isFetchedAfterMount, query.isError, query.error, unavailable]);

  useEffect(() => {
    if (terminalDeletion && !unavailableCalled.current) {
      unavailableCalled.current = true;
      onUnavailable();
    }
  }, [terminalDeletion, onUnavailable]);
  if (terminalDeletion) return null;

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !pending.current) onClose();
      }}
    >
      <DialogContent
        finalFocus={false}
        showCloseButton={!busy}
        aria-busy={busy}
        className="max-h-[calc(100svh-2rem)] overflow-y-auto sm:max-w-md"
        closeLabel={editCopy.close}
        lang={locale}
      >
        {editTransaction && (!replacementPending || pending.current) ? (
          <EditForm
            key={`${ledgerId}:${transactionId}`}
            transaction={editTransaction}
            onClose={onClose}
            onSaved={onSaved}
            onUnavailable={() => void unavailable()}
            pending={pending}
            onBusyChange={setBusy}
          />
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>{localizeTerms(editCopy.loadingTitle)}</DialogTitle>
              <DialogDescription>
                {localizeTerms(
                  replacementPending
                    ? editCopy.replacementPending
                    : needsFreshDetail
                      ? editCopy.refreshing
                      : editCopy.loadingDescription,
                )}
              </DialogDescription>
            </DialogHeader>
            {refreshFailed || (query.isError && status(query.error) !== 404) ? (
              <p role="alert">{localizeTerms(editCopy.loadError)}</p>
            ) : null}
            {ready && query.data?.kind === "balanceAdjustment" ? (
              <p role="alert">{localizeTerms(editCopy.adjustmentWorkflow)}</p>
            ) : null}
            <DialogFooter>
              <Button onClick={onClose} type="button" variant="outline">
                {editCopy.cancel}
              </Button>
              {refreshFailed ||
              (query.isError && status(query.error) !== 404) ? (
                <Button
                  onClick={() => {
                    if (needsFreshDetail) setRefreshFailed(false);
                    else void query.refetch();
                  }}
                  type="button"
                >
                  {editCopy.retry}
                </Button>
              ) : null}
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function EditForm({
  transaction,
  onClose,
  onSaved,
  onUnavailable,
  pending,
  onBusyChange,
}: {
  transaction: Ordinary;
  onClose: () => void;
  onSaved: (kind: Ordinary["kind"]) => void;
  onUnavailable: () => void;
  pending: { current: boolean };
  onBusyChange: (busy: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const ledgerId = transaction.ledgerId;
  const accountsQuery = useListFinanceAccounts(ledgerId, {
    query: { select: (r) => AccountResponse.array().parse(r.data) },
  });
  const categoriesQuery = useListFinanceCategories(ledgerId, {
    query: { select: (r) => CategoryResponse.array().parse(r.data) },
  });
  const currenciesQuery = useListFinanceCurrencies({
    query: { select: (r) => CurrencyResponse.array().parse(r.data) },
  });
  const mutation = useReplaceFinanceTransaction();
  const mounted = useRef(true);
  const locked = useRef(false);
  const [busy, setBusy] = useState(false);
  const [amount, setAmount] = useState(
    transaction.kind === "internalTransfer"
      ? transaction.sourceAmount.amount
      : transaction.economicAmount.amount,
  );
  const [accountId, setAccountId] = useState(
    transaction.kind === "internalTransfer" ? "" : transaction.account.id,
  );
  const [sourceAccountId, setSourceAccountId] = useState(
    transaction.kind === "internalTransfer" ? transaction.sourceAccount.id : "",
  );
  const [destinationAccountId, setDestinationAccountId] = useState(
    transaction.kind === "internalTransfer"
      ? transaction.destinationAccount.id
      : "",
  );
  const [categoryId, setCategoryId] = useState(
    transaction.kind === "internalTransfer"
      ? ""
      : (transaction.categoryAllocations[0]?.category?.id ?? ""),
  );
  const originalCurrency =
    transaction.kind === "internalTransfer"
      ? transaction.sourceAmount.currency
      : transaction.economicAmount.currency;
  const [accountCurrency, setAccountCurrency] = useState<
    CurrencyResponse["code"] | undefined
  >(originalCurrency);
  const [sourceCurrency, setSourceCurrency] = useState<
    CurrencyResponse["code"] | undefined
  >(originalCurrency);
  const [destinationCurrency, setDestinationCurrency] = useState<
    CurrencyResponse["code"] | undefined
  >(originalCurrency);
  const [transactionDate, setTransactionDate] = useState(
    transaction.transactionDate,
  );
  const [note, setNote] = useState(transaction.note ?? "");
  const [rememberedReferences, setRememberedReferences] = useState<
    Partial<Record<FieldName, Reference>>
  >({});
  const [errors, setErrors] = useState<Partial<Record<FieldName, string>>>({});
  const [serverFieldToFocus, setServerFieldToFocus] =
    useState<FieldName | null>(null);
  const [serverError, setServerError] = useState("");
  const [uncertainResult, setUncertainResult] = useState(false);
  const [conflictCheck, setConflictCheck] =
    useState<AccountConflictCheck>("idle");
  const [accountConflictCode, setAccountConflictCode] =
    useState<TransferAccountConflictCode | null>(null);
  const [conflictSelection, setConflictSelection] =
    useState<AccountConflictSelection | null>(null);
  const [sourceReselectId, setSourceReselectId] = useState("");
  const [sourceReselectKind, setSourceReselectKind] =
    useState<AccountRoleConflictKind | null>(null);
  const [destinationReselectId, setDestinationReselectId] = useState("");
  const [destinationReselectKind, setDestinationReselectKind] =
    useState<AccountRoleConflictKind | null>(null);
  const [undeterminedConflict, setUndeterminedConflict] = useState(false);
  const [protectedConflict, setProtectedConflict] = useState(false);
  const [restoreSubmitFocus, setRestoreSubmitFocus] = useState(false);
  const accountRef = useRef<HTMLSelectElement>(null);
  const sourceRef = useRef<HTMLSelectElement>(null);
  const destinationRef = useRef<HTMLSelectElement>(null);
  const amountRef = useRef<HTMLInputElement>(null);
  const categoryRef = useRef<HTMLSelectElement>(null);
  const dateRef = useRef<HTMLInputElement>(null);
  const noteRef = useRef<HTMLTextAreaElement>(null);
  const submitRef = useRef<HTMLButtonElement>(null);
  const conflictTokenRef = useRef(0);
  const sourceAccountIdRef = useRef(sourceAccountId);
  const destinationAccountIdRef = useRef(destinationAccountId);
  sourceAccountIdRef.current = sourceAccountId;
  destinationAccountIdRef.current = destinationAccountId;
  const fieldRefs = () =>
    ({
      accountId: accountRef,
      sourceAccountId: sourceRef,
      destinationAccountId: destinationRef,
      amount: amountRef,
      categoryId: categoryRef,
      transactionDate: dateRef,
      note: noteRef,
    }) as const;
  useEffect(() => {
    if (busy || !serverFieldToFocus) return;
    fieldRefs()[serverFieldToFocus].current?.focus();
    setServerFieldToFocus(null);
  }, [busy, serverFieldToFocus]);
  useEffect(() => {
    if (busy || !restoreSubmitFocus) return;
    submitRef.current?.focus();
    setRestoreSubmitFocus(false);
  }, [busy, restoreSubmitFocus]);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      conflictTokenRef.current += 1;
    };
  }, []);

  const accounts = accountsQuery.data ?? [];
  const categories = categoriesQuery.data ?? [];
  const originalAccount =
    transaction.kind === "internalTransfer" ? null : transaction.account;
  const originalSource =
    transaction.kind === "internalTransfer" ? transaction.sourceAccount : null;
  const originalDestination =
    transaction.kind === "internalTransfer"
      ? transaction.destinationAccount
      : null;
  const originalCategory =
    transaction.kind === "internalTransfer"
      ? null
      : (transaction.categoryAllocations[0]?.category ?? null);
  const rememberedAccounts = [
    rememberedReferences.accountId,
    rememberedReferences.sourceAccountId,
    rememberedReferences.destinationAccountId,
  ].filter((reference): reference is Reference => reference !== undefined);
  const rememberCategoryReference = rememberedReferences.categoryId;
  const accountReferences: Reference[] = [...accounts];
  for (const reference of [
    originalAccount,
    originalSource,
    originalDestination,
    ...rememberedAccounts,
  ]) {
    if (
      reference &&
      !accountReferences.some((item) => item.id === reference.id)
    )
      accountReferences.push(reference);
  }
  const categoryReferences: Reference[] = [...categories];
  for (const reference of [originalCategory, rememberCategoryReference]) {
    if (
      reference &&
      !categoryReferences.some((item) => item.id === reference.id)
    )
      categoryReferences.push(reference);
  }
  const accountLabels = buildWorkflowReferenceLabels(
    accountReferences,
    "Account",
  );
  const categoryLabels = buildWorkflowReferenceLabels(
    categoryReferences,
    "Category",
  );
  const rememberReference = (role: FieldName, reference: Reference | null) => {
    setRememberedReferences((current) => {
      const existing = current[role];
      if (!reference)
        return existing ? { ...current, [role]: undefined } : current;
      if (
        existing &&
        existing.id === reference.id &&
        existing.name === reference.name &&
        existing.status === reference.status
      )
        return current;
      return {
        ...current,
        [role]: {
          id: reference.id,
          name: reference.name,
          status: reference.status,
        },
      };
    });
  };
  const rememberAccount = (role: FieldName, id: string) => {
    const account = accounts.find((item) => item.id === id);
    rememberReference(
      role,
      account
        ? { id: account.id, name: account.name, status: account.status }
        : null,
    );
  };
  const rememberCategory = (id: string) => {
    const category = categories.find((item) => item.id === id);
    rememberReference(
      "categoryId",
      category
        ? { id: category.id, name: category.name, status: category.status }
        : null,
    );
  };
  const originalReference = (
    original: Reference | null,
    list: ReadonlyArray<Reference>,
  ): Reference | null => {
    if (!original) return null;
    return list.find((item) => item.id === original.id) ?? original;
  };
  const currencyCode =
    transaction.kind === "internalTransfer" ? sourceCurrency : accountCurrency;
  const currency = currenciesQuery.data?.find(
    (item) => item.code === currencyCode,
  );
  const currentReferences =
    accountsQuery.isSuccess &&
    !accountsQuery.isRefetchError &&
    (transaction.kind === "internalTransfer" ||
      (categoriesQuery.isSuccess && !categoriesQuery.isRefetchError)) &&
    currenciesQuery.isSuccess &&
    !currenciesQuery.isRefetchError;
  // Only a settled fresh list can confirm that a historical Account reference
  // disappeared; loading, stale, and failed lists must not be judged as missing.
  const accountsSettled =
    accountsQuery.isSuccess &&
    !accountsQuery.isRefetchError &&
    !accountsQuery.isFetching &&
    !accountsQuery.isPlaceholderData &&
    accountsQuery.data !== undefined;
  const unavailableAccountOption = (reference: Reference) =>
    accountLabels.unavailableText(reference);
  const unavailableCategoryOption = (reference: Reference) =>
    categoryLabels.unavailableText(reference);
  const clear = (field: FieldName) => {
    setErrors((current) => ({ ...current, [field]: undefined }));
    if (!protectedConflict && !undeterminedConflict && conflictCheck === "idle")
      setServerError("");
  };
  const firstInvalidField = (
    nextErrors: Partial<Record<FieldName, string>>,
  ) => {
    const fields =
      transaction.kind === "internalTransfer"
        ? ([
            "sourceAccountId",
            "destinationAccountId",
            "amount",
            "transactionDate",
            "note",
          ] as const)
        : ([
            "accountId",
            "amount",
            "categoryId",
            "transactionDate",
            "note",
          ] as const);
    return fields.find((field) => nextErrors[field]);
  };
  const focusError = (nextErrors: Partial<Record<FieldName, string>>) => {
    const first = firstInvalidField(nextErrors);
    if (first) fieldRefs()[first].current?.focus();
  };
  const clearAccountConflict = useCallback(() => {
    conflictTokenRef.current += 1;
    setConflictCheck("idle");
    setAccountConflictCode(null);
    setConflictSelection(null);
    setSourceReselectId("");
    setSourceReselectKind(null);
    setDestinationReselectId("");
    setDestinationReselectKind(null);
    setUndeterminedConflict(false);
    setServerError("");
    setServerFieldToFocus(null);
    setRestoreSubmitFocus(false);
  }, []);

  const applyTransferAccountConflict = useCallback(
    (
      code: TransferAccountConflictCode,
      freshAccounts: AccountResponse[],
      submitted: AccountConflictSelection,
    ) => {
      if (!mounted.current) return;
      const sourceKind = classifyTransferAccountRole(
        submitted.sourceId,
        freshAccounts,
        originalSource?.id,
      );
      const destinationKind = classifyTransferAccountRole(
        submitted.destinationId,
        freshAccounts,
        originalDestination?.id,
      );
      setConflictCheck("idle");
      if (sourceKind === "valid" && destinationKind === "valid") {
        setSourceReselectId("");
        setSourceReselectKind(null);
        setDestinationReselectId("");
        setDestinationReselectKind(null);
        setUndeterminedConflict(true);
        setErrors({});
        setServerError(
          code === "finance_account_archived"
            ? editCopy.errors.transferAccountArchived
            : editCopy.errors.transferAccountMissing,
        );
        setServerFieldToFocus(null);
        setRestoreSubmitFocus(true);
        return;
      }
      const next: Partial<Record<FieldName, string>> = {};
      if (sourceKind !== "valid")
        next.sourceAccountId = roleConflictMessage(
          "sourceAccountId",
          sourceKind,
        );
      if (destinationKind !== "valid")
        next.destinationAccountId = roleConflictMessage(
          "destinationAccountId",
          destinationKind,
        );
      setSourceReselectId(sourceKind !== "valid" ? submitted.sourceId : "");
      setSourceReselectKind(sourceKind !== "valid" ? sourceKind : null);
      setDestinationReselectId(
        destinationKind !== "valid" ? submitted.destinationId : "",
      );
      setDestinationReselectKind(
        destinationKind !== "valid" ? destinationKind : null,
      );
      setUndeterminedConflict(false);
      setErrors(next);
      setServerError(editCopy.errors.reviewReferences);
      setRestoreSubmitFocus(false);
      setServerFieldToFocus(
        sourceKind !== "valid" ? "sourceAccountId" : "destinationAccountId",
      );
    },
    [originalDestination, originalSource],
  );

  async function checkTransferAccountConflict(
    code: TransferAccountConflictCode,
    submitted: AccountConflictSelection,
  ) {
    const token = ++conflictTokenRef.current;
    setConflictCheck("classifying");
    setAccountConflictCode(code);
    setConflictSelection(submitted);
    setSourceReselectId("");
    setSourceReselectKind(null);
    setDestinationReselectId("");
    setDestinationReselectKind(null);
    setUndeterminedConflict(false);
    setErrors({});
    setServerError("");
    setServerFieldToFocus(null);
    setRestoreSubmitFocus(false);
    const results = await Promise.all([
      accountsQuery.refetch(),
      currenciesQuery.refetch(),
    ]).catch(() => null);
    if (!mounted.current || token !== conflictTokenRef.current) return;
    if (!results) {
      setConflictCheck("refreshFailed");
      setServerError(editCopy.errors.referencesRefreshFailed);
      return;
    }
    const [accountResult, currencyResult] = results;
    if (
      sourceAccountIdRef.current !== submitted.sourceId ||
      destinationAccountIdRef.current !== submitted.destinationId
    ) {
      clearAccountConflict();
      return;
    }
    const freshAccounts = accountResult.data;
    if (
      !accountResult.isSuccess ||
      accountResult.isRefetchError ||
      freshAccounts === undefined ||
      !currencyResult.isSuccess ||
      currencyResult.isRefetchError
    ) {
      setConflictCheck("refreshFailed");
      setServerError(editCopy.errors.referencesRefreshFailed);
      return;
    }
    applyTransferAccountConflict(code, freshAccounts, submitted);
  }

  useEffect(() => {
    if (
      conflictCheck !== "refreshFailed" ||
      !accountConflictCode ||
      !conflictSelection
    )
      return;
    if (
      !mounted.current ||
      !accountsQuery.isSuccess ||
      accountsQuery.isRefetchError ||
      accountsQuery.isFetching ||
      accountsQuery.isPlaceholderData ||
      !accountsQuery.data ||
      !currenciesQuery.isSuccess ||
      currenciesQuery.isRefetchError ||
      currenciesQuery.isFetching ||
      currenciesQuery.isPlaceholderData
    )
      return;
    if (
      sourceAccountIdRef.current !== conflictSelection.sourceId ||
      destinationAccountIdRef.current !== conflictSelection.destinationId
    ) {
      clearAccountConflict();
      return;
    }
    conflictTokenRef.current += 1;
    applyTransferAccountConflict(
      accountConflictCode,
      accountsQuery.data,
      conflictSelection,
    );
  }, [
    accountConflictCode,
    accountsQuery.data,
    accountsQuery.isFetching,
    accountsQuery.isPlaceholderData,
    accountsQuery.isRefetchError,
    accountsQuery.isSuccess,
    applyTransferAccountConflict,
    clearAccountConflict,
    conflictCheck,
    conflictSelection,
    currenciesQuery.data,
    currenciesQuery.isFetching,
    currenciesQuery.isPlaceholderData,
    currenciesQuery.isRefetchError,
    currenciesQuery.isSuccess,
  ]);

  async function reconcile(
    confirmed: Ordinary,
    response: { data: unknown; status: number },
  ) {
    const historyKey = getListFinanceTransactionsQueryKey(ledgerId);
    const detailKey = getGetFinanceTransactionQueryKey(
      ledgerId,
      transaction.id,
    );
    void queryClient.invalidateQueries({
      queryKey: getGetFinanceOverviewQueryKey(ledgerId),
      refetchType: "none",
    });
    await Promise.all([
      queryClient.cancelQueries({ queryKey: historyKey }),
      queryClient.cancelQueries({ queryKey: detailKey }),
    ]);
    queryClient.setQueryData(detailKey, { ...response, data: confirmed });
    reconcileOrdinaryReplacementHistories(
      queryClient,
      ledgerId,
      transaction.id,
      confirmed,
    );
    // Refetch histories after removing the obsolete projection; filters, date order, and cursors may change.
    const ids =
      transaction.kind === "internalTransfer"
        ? [transaction.sourceAccount.id, transaction.destinationAccount.id]
        : [transaction.account.id];
    const nextIds =
      confirmed.kind === "internalTransfer"
        ? [confirmed.sourceAccount.id, confirmed.destinationAccount.id]
        : [confirmed.account.id];
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: historyKey }),
      queryClient.invalidateQueries({
        queryKey: getListFinanceAccountsQueryKey(ledgerId),
      }),
      queryClient.invalidateQueries({
        queryKey: getGetFinanceOverviewQueryKey(ledgerId),
      }),
      ...[...new Set([...ids, ...nextIds])].map((id) =>
        queryClient.resetQueries({
          predicate: (query) =>
            String(query.queryKey[0]).includes(
              `/finance/ledgers/${ledgerId}/accounts/${id}/balance-adjustment-context`,
            ),
        }),
      ),
    ]);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (locked.current || uncertainResult) return;
    const lockKey = replacementKey(ledgerId, transaction.id);
    if (isReplacementPending(lockKey)) {
      setServerError(editCopy.errors.replacementInProgress);
      return;
    }
    if (conflictCheck !== "idle") return;
    if (undeterminedConflict) {
      setErrors({});
      setServerError(
        accountConflictCode === "finance_account_archived"
          ? editCopy.errors.transferAccountArchived
          : editCopy.errors.transferAccountMissing,
      );
      setRestoreSubmitFocus(true);
      return;
    }
    const next: Partial<Record<FieldName, string>> = {};
    const trimmedNote = note.trim();
    if (!decimal.test(amount) || !/[1-9]/.test(amount))
      next.amount = validationCopy.positiveAmount;
    else if (amount.split(".", 1)[0]!.replace(/^0+/, "").length > 131_072)
      next.amount = validationCopy.integerDigits;
    else if (!currency) next.amount = validationCopy.currencyUnavailable;
    else if ((amount.split(".")[1]?.length ?? 0) > currency.minorUnit)
      next.amount = validationCopy.fractionDigits(
        currency.code,
        currency.minorUnit,
      );
    if (!FinanceRequestDate.safeParse(transactionDate).success)
      next.transactionDate = validationCopy.validDate;
    if ([...trimmedNote].length > 500) next.note = validationCopy.noteLength;
    if (sourceReselectId && sourceAccountId === sourceReselectId)
      next.sourceAccountId = roleConflictMessage(
        "sourceAccountId",
        sourceReselectKind ??
          (accountConflictCode === "finance_account_archived"
            ? "archived"
            : "missing"),
      );
    if (destinationReselectId && destinationAccountId === destinationReselectId)
      next.destinationAccountId = roleConflictMessage(
        "destinationAccountId",
        destinationReselectKind ??
          (accountConflictCode === "finance_account_archived"
            ? "archived"
            : "missing"),
      );
    setErrors(next);
    if (Object.keys(next).length) {
      focusError(next);
      return;
    }

    locked.current = true;
    pending.current = true;
    if (!claimReplacement(lockKey)) {
      locked.current = false;
      pending.current = false;
      setServerError(editCopy.errors.replacementInProgress);
      return;
    }
    const submittedSelection = {
      destinationId: destinationAccountId,
      sourceId: sourceAccountId,
    };
    onBusyChange(true);
    setBusy(true);
    setServerError("");
    setProtectedConflict(false);
    let responseReceived = false;
    try {
      // A cached list is presentation data. A fresh successful result authorizes replacement choices.
      const [accountResult, categoryResult, currencyResult] = await Promise.all(
        [
          accountsQuery.refetch(),
          transaction.kind === "internalTransfer"
            ? Promise.resolve(null)
            : categoriesQuery.refetch(),
          currenciesQuery.refetch(),
        ],
      );
      if (
        !accountResult.isSuccess ||
        accountResult.isRefetchError ||
        (categoryResult &&
          (!categoryResult.isSuccess || categoryResult.isRefetchError)) ||
        !currencyResult.isSuccess ||
        currencyResult.isRefetchError
      ) {
        if (mounted.current)
          setServerError(editCopy.errors.referencesRefreshFailed);
        return;
      }
      const freshAccounts = accountResult.data;
      const freshCategories = categoryResult?.data ?? [];
      const freshCurrencyCode =
        transaction.kind === "internalTransfer"
          ? sourceAccountId === originalSource?.id
            ? originalCurrency
            : freshAccounts.find((item) => item.id === sourceAccountId)
                ?.currency
          : accountId === originalAccount?.id
            ? originalCurrency
            : freshAccounts.find((item) => item.id === accountId)?.currency;
      const freshCurrency = currencyResult.data.find(
        (item) => item.code === freshCurrencyCode,
      );
      const referenceErrors: Partial<Record<FieldName, string>> = {};
      if (transaction.kind === "internalTransfer") {
        if (freshCurrencyCode !== sourceCurrency)
          referenceErrors.sourceAccountId =
            editCopy.errors.sourceCurrencyChanged;
        if (
          classifyTransferAccountRole(
            sourceAccountId,
            freshAccounts,
            originalSource?.id,
          ) !== "valid"
        )
          referenceErrors.sourceAccountId = editCopy.errors.sourceNotSelectable;
        if (
          classifyTransferAccountRole(
            destinationAccountId,
            freshAccounts,
            originalDestination?.id,
          ) !== "valid" ||
          destinationAccountId === sourceAccountId
        )
          referenceErrors.destinationAccountId =
            editCopy.errors.destinationNotSelectable;
        const freshDestinationCurrency =
          destinationAccountId === originalDestination?.id
            ? originalCurrency
            : freshAccounts.find((item) => item.id === destinationAccountId)
                ?.currency;
        if (freshDestinationCurrency !== destinationCurrency)
          referenceErrors.destinationAccountId =
            editCopy.errors.destinationCurrencyChanged;
        else if (freshDestinationCurrency !== freshCurrencyCode)
          referenceErrors.destinationAccountId =
            editCopy.errors.destinationCurrencyMismatch;
      } else {
        if (freshCurrencyCode !== accountCurrency)
          referenceErrors.accountId = editCopy.errors.accountCurrencyChanged;
        if (
          classifyTransferAccountRole(
            accountId,
            freshAccounts,
            originalAccount?.id,
          ) !== "valid"
        )
          referenceErrors.accountId = editCopy.errors.accountNotSelectable;
        if (
          categoryId &&
          categoryId !== originalCategory?.id &&
          !freshCategories.some(
            (item) => item.id === categoryId && item.status === "active",
          )
        )
          referenceErrors.categoryId = editCopy.errors.categoryNotSelectable;
      }
      if (
        !freshCurrency ||
        (amount.split(".")[1]?.length ?? 0) > freshCurrency.minorUnit
      )
        referenceErrors.amount = editCopy.errors.checkAmountCurrency;
      const relevant =
        transaction.kind === "internalTransfer"
          ? [sourceAccountId, destinationAccountId]
          : [accountId];
      if (
        relevant.some((id) => {
          const account = freshAccounts.find((item) => item.id === id);
          return account && transactionDate < account.trackingStartDate;
        })
      )
        referenceErrors.transactionDate = validationCopy.trackingDate;
      if (Object.keys(referenceErrors).length) {
        if (mounted.current) {
          setErrors(referenceErrors);
          setServerError(editCopy.errors.reviewReferences);
          const first = firstInvalidField(referenceErrors);
          if (first) setServerFieldToFocus(first);
        }
        return;
      }
      if (!freshCurrencyCode) return;
      const money = { amount, currency: freshCurrencyCode };
      const data = ReplaceFinanceTransactionBody.parse(
        transaction.kind === "internalTransfer"
          ? {
              amount: money,
              destinationAccountId,
              kind: "internalTransfer",
              note: trimmedNote || null,
              sourceAccountId,
              transactionDate,
            }
          : {
              accountId,
              categoryAllocations: [
                { amount: money, categoryId: categoryId || null },
              ],
              economicAmount: money,
              kind: transaction.kind,
              note: trimmedNote || null,
              transactionDate,
            },
      );
      const response = await mutation.mutateAsync({
        ledgerId,
        transactionId: transaction.id,
        data,
      });
      responseReceived = true;
      const confirmed = FinanceTransactionResponse.parse(response.data);
      if (
        confirmed.kind === "balanceAdjustment" ||
        confirmed.kind !== transaction.kind ||
        confirmed.id !== transaction.id ||
        confirmed.ledgerId !== ledgerId
      )
        throw new Error("Replacement response identity mismatch");
      await reconcile(confirmed, response);
      if (mounted.current) onSaved(transaction.kind);
    } catch (error) {
      if (!mounted.current) return;
      const problem = parseProblem(error);
      const code = problem?.code;
      const detail = problem?.detail;
      if (
        code === "finance_transaction_not_found" ||
        (status(error) === 404 && !code)
      ) {
        onUnavailable();
        return;
      }
      if (responseReceived) {
        setUncertainResult(true);
        setServerError(editCopy.errors.uncertain);
        return;
      }
      if (code === "finance_linked_record_protected") {
        setProtectedConflict(true);
        setServerError(
          transaction.kind === "internalTransfer"
            ? editCopy.errors.transferProtected
            : editCopy.errors.protected,
        );
        setRestoreSubmitFocus(true);
      } else if (code === "finance_transaction_kind_immutable")
        setServerError(editCopy.errors.kindImmutable);
      else if (
        transaction.kind !== "internalTransfer" &&
        (code === "finance_account_archived" ||
          code === "finance_account_not_found")
      ) {
        const next = {
          accountId:
            code === "finance_account_archived"
              ? editCopy.errors.accountArchived
              : editCopy.errors.accountMissing,
        };
        setErrors(next);
        setServerFieldToFocus("accountId");
        void accountsQuery.refetch();
      } else if (
        transaction.kind !== "internalTransfer" &&
        (code === "finance_category_archived" ||
          code === "finance_category_not_found")
      ) {
        const next = {
          categoryId:
            code === "finance_category_archived"
              ? editCopy.errors.categoryArchived
              : editCopy.errors.categoryMissing,
        };
        setErrors(next);
        setServerFieldToFocus("categoryId");
        void categoriesQuery.refetch();
      } else if (
        transaction.kind === "internalTransfer" &&
        (code === "finance_account_archived" ||
          code === "finance_account_not_found")
      ) {
        void checkTransferAccountConflict(code, submittedSelection);
      } else if (
        code === "validation_error" &&
        transaction.kind === "internalTransfer" &&
        detail === transferCurrencyMismatchDetail
      ) {
        setErrors({
          destinationAccountId: editCopy.errors.destinationCurrencyMismatch,
        });
        setServerError(editCopy.errors.validation);
        setServerFieldToFocus("destinationAccountId");
        void Promise.all([accountsQuery.refetch(), currenciesQuery.refetch()]);
      } else if (code === "validation_error")
        setServerError(editCopy.errors.validation);
      else setServerError(editCopy.errors.replaceFailed);
    } finally {
      releaseReplacement(lockKey);
      locked.current = false;
      pending.current = false;
      if (mounted.current) {
        onBusyChange(false);
        setBusy(false);
      }
    }
  }

  function accountOptions(
    role: "accountId" | "sourceAccountId" | "destinationAccountId",
    value: string,
    original: Reference | null,
    currencyFilter?: string,
  ) {
    const selected = accounts.find((item) => item.id === value);
    const originalInList = original
      ? accounts.find((item) => item.id === original.id)
      : undefined;
    const originalActiveInList = originalInList?.status === "active";
    // A historical reference stays renderable in its original role while the
    // Account exists. A missing original keeps its identity visible but never
    // becomes a selectable or submittable option.
    const originalMissing = Boolean(
      original && accountsSettled && !originalInList,
    );
    const originalCompatible =
      role !== "destinationAccountId" ||
      ((!currencyFilter || originalCurrency === currencyFilter) &&
        original?.id !== sourceAccountId);
    const remembered =
      rememberedReferences[role]?.id === value
        ? rememberedReferences[role]
        : undefined;
    const selectedReference: Reference | null =
      selected ??
      remembered ??
      (original?.id === value
        ? (originalInList ?? original)
        : value
          ? {
              id: value,
              name: localizeTermsText(editCopy.selectedAccount),
              status: "active",
            }
          : null);
    const choices = accounts.filter(
      (item) =>
        item.status === "active" &&
        (!currencyFilter || item.currency === currencyFilter) &&
        (role !== "destinationAccountId" || item.id !== sourceAccountId),
    );
    return (
      <Field data-invalid={Boolean(errors[role])} key={role}>
        <FieldLabel htmlFor={`edit-${role}`}>
          {role === "accountId"
            ? localizeTerms(editCopy.account)
            : role === "sourceAccountId"
              ? localizeTerms(editCopy.sourceAccount)
              : localizeTerms(editCopy.destinationAccount)}
        </FieldLabel>
        <NativeSelect
          id={`edit-${role}`}
          ref={
            role === "accountId"
              ? accountRef
              : role === "sourceAccountId"
                ? sourceRef
                : destinationRef
          }
          aria-describedby={`edit-${role}-description`}
          aria-invalid={Boolean(errors[role])}
          aria-errormessage={errors[role] ? `edit-${role}-error` : undefined}
          disabled={busy || !currentReferences}
          value={value}
          onChange={(event) => {
            const next = event.target.value;
            rememberAccount(role, next);
            if (role === "accountId") {
              setAccountId(next);
              setAccountCurrency(
                next === originalAccount?.id
                  ? originalCurrency
                  : accounts.find((item) => item.id === next)?.currency,
              );
            }
            if (role === "sourceAccountId") {
              setSourceAccountId(next);
              setSourceCurrency(
                next === originalSource?.id
                  ? originalCurrency
                  : accounts.find((item) => item.id === next)?.currency,
              );
              if (sourceReselectId && next && next !== sourceReselectId) {
                setSourceReselectId("");
                setSourceReselectKind(null);
              }
              if (
                (undeterminedConflict &&
                  next &&
                  conflictSelection &&
                  next !== conflictSelection.sourceId) ||
                conflictCheck === "classifying"
              )
                clearAccountConflict();
            }
            if (role === "destinationAccountId") {
              setDestinationAccountId(next);
              setDestinationCurrency(
                next === originalDestination?.id
                  ? originalCurrency
                  : accounts.find((item) => item.id === next)?.currency,
              );
              if (
                destinationReselectId &&
                next &&
                next !== destinationReselectId
              ) {
                setDestinationReselectId("");
                setDestinationReselectKind(null);
              }
              if (
                (undeterminedConflict &&
                  next &&
                  conflictSelection &&
                  next !== conflictSelection.destinationId) ||
                conflictCheck === "classifying"
              )
                clearAccountConflict();
            }
            clear(role);
            if (role === "sourceAccountId" && !destinationReselectId)
              clear("destinationAccountId");
          }}
        >
          <NativeSelectOption value="">
            {localizeTermsText(editCopy.selectAccount)}
          </NativeSelectOption>
          {original && !originalActiveInList ? (
            originalMissing ? (
              <NativeSelectOption disabled value={original.id}>
                {unavailableAccountOption(original)}
              </NativeSelectOption>
            ) : originalInList ? (
              originalCompatible ? (
                <NativeSelectOption value={originalInList.id}>
                  {accountLabels.text(originalInList)} · {originalCurrency}
                </NativeSelectOption>
              ) : (
                <NativeSelectOption disabled value={originalInList.id}>
                  {unavailableAccountOption(originalInList)}
                </NativeSelectOption>
              )
            ) : (
              <NativeSelectOption value={original.id}>
                {accountLabels.text(original)} · {originalCurrency}
              </NativeSelectOption>
            )
          ) : null}
          {value &&
          value !== (original && !originalActiveInList ? original.id : null) &&
          !choices.some((item) => item.id === value) &&
          selectedReference ? (
            <NativeSelectOption disabled value={value}>
              {unavailableAccountOption(selectedReference)}
            </NativeSelectOption>
          ) : null}
          {choices.map((item) => (
            <NativeSelectOption key={item.id} value={item.id}>
              {accountLabels.text(item)} · {item.currency}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        <FieldDescription id={`edit-${role}-description`}>
          {localizeTerms(
            editCopy.accountDescription(
              selectedReference?.status === "archived",
            ),
          )}
        </FieldDescription>
        <FieldError id={`edit-${role}-error`}>
          {localizeTerms(errors[role] ?? "")}
        </FieldError>
      </Field>
    );
  }

  const originalCategoryCurrent = originalReference(
    originalCategory,
    categories,
  );
  const originalCategoryOption =
    originalCategoryCurrent &&
    !categories.some(
      (item) =>
        item.id === originalCategoryCurrent.id && item.status === "active",
    )
      ? originalCategoryCurrent
      : null;
  const rememberedCategory =
    rememberedReferences.categoryId?.id === categoryId
      ? rememberedReferences.categoryId
      : undefined;
  const selectedCategoryReference: Reference | null = categoryId
    ? (categories.find((item) => item.id === categoryId) ??
      rememberedCategory ??
      (originalCategoryCurrent?.id === categoryId
        ? originalCategoryCurrent
        : {
            id: categoryId,
            name: localizeTermsText(editCopy.selectedCategory),
            status: "active",
          }))
    : null;

  return (
    <>
      <DialogHeader>
        <DialogTitle>
          {localizeTerms(editCopy.title(transaction.kind))}
        </DialogTitle>
        <DialogDescription>
          {localizeTerms(editCopy.description)}
        </DialogDescription>
      </DialogHeader>
      <form
        aria-label={localizeTermsText(editCopy.title(transaction.kind))}
        className="flex flex-col gap-4"
        noValidate
        onSubmit={(event) => void submit(event)}
      >
        <FieldGroup>
          {transaction.kind === "internalTransfer" ? (
            <>
              {accountOptions(
                "sourceAccountId",
                sourceAccountId,
                originalSource,
              )}
              {accountOptions(
                "destinationAccountId",
                destinationAccountId,
                originalDestination,
                currencyCode,
              )}
            </>
          ) : (
            accountOptions("accountId", accountId, originalAccount)
          )}
          <Field data-invalid={Boolean(errors.amount)}>
            <FieldLabel htmlFor="edit-amount">{editCopy.amount}</FieldLabel>
            <Input
              id="edit-amount"
              aria-describedby="edit-amount-description"
              aria-invalid={Boolean(errors.amount)}
              aria-errormessage={
                errors.amount ? "edit-amount-error" : undefined
              }
              disabled={busy}
              inputMode="decimal"
              ref={amountRef}
              value={amount}
              onChange={(event) => {
                setAmount(event.target.value);
                clear("amount");
              }}
            />
            <FieldDescription id="edit-amount-description">
              {localizeTerms(editCopy.amountCurrency(currencyCode))}
            </FieldDescription>
            <FieldError id="edit-amount-error">
              {localizeTerms(errors.amount ?? "")}
            </FieldError>
          </Field>
          {transaction.kind !== "internalTransfer" ? (
            <Field data-invalid={Boolean(errors.categoryId)}>
              <FieldLabel htmlFor="edit-category">
                {localizeTerms(editCopy.category)}
              </FieldLabel>
              <NativeSelect
                id="edit-category"
                ref={categoryRef}
                aria-describedby="edit-category-description"
                aria-invalid={Boolean(errors.categoryId)}
                aria-errormessage={
                  errors.categoryId ? "edit-category-error" : undefined
                }
                disabled={busy || !currentReferences}
                value={categoryId}
                onChange={(event) => {
                  rememberCategory(event.target.value);
                  setCategoryId(event.target.value);
                  clear("categoryId");
                }}
              >
                <NativeSelectOption value="">
                  {editCopy.uncategorized}
                </NativeSelectOption>
                {originalCategoryOption ? (
                  <NativeSelectOption value={originalCategoryOption.id}>
                    {categoryLabels.text(originalCategoryOption)}
                  </NativeSelectOption>
                ) : null}
                {categoryId &&
                categoryId !== originalCategoryOption?.id &&
                categoryId !== originalCategoryCurrent?.id &&
                !categories.some(
                  (item) => item.id === categoryId && item.status === "active",
                ) &&
                selectedCategoryReference ? (
                  <NativeSelectOption disabled value={categoryId}>
                    {unavailableCategoryOption(selectedCategoryReference)}
                  </NativeSelectOption>
                ) : null}
                {categories
                  .filter((item) => item.status === "active")
                  .map((item) => (
                    <NativeSelectOption key={item.id} value={item.id}>
                      {categoryLabels.text(item)}
                    </NativeSelectOption>
                  ))}
              </NativeSelect>
              <FieldDescription id="edit-category-description">
                {localizeTerms(
                  editCopy.categoryDescription(
                    selectedCategoryReference?.status === "archived",
                  ),
                )}
              </FieldDescription>
              <FieldError id="edit-category-error">
                {localizeTerms(errors.categoryId ?? "")}
              </FieldError>
            </Field>
          ) : null}
          <Field data-invalid={Boolean(errors.transactionDate)}>
            <FieldLabel htmlFor="edit-date">
              {localizeTerms(editCopy.date)}
            </FieldLabel>
            <Input
              id="edit-date"
              ref={dateRef}
              aria-invalid={Boolean(errors.transactionDate)}
              aria-errormessage={
                errors.transactionDate ? "edit-date-error" : undefined
              }
              disabled={busy}
              type="date"
              value={transactionDate}
              onChange={(event) => {
                setTransactionDate(event.target.value);
                clear("transactionDate");
              }}
            />
            <FieldError id="edit-date-error">
              {localizeTerms(errors.transactionDate ?? "")}
            </FieldError>
          </Field>
          <Field data-invalid={Boolean(errors.note)}>
            <FieldLabel htmlFor="edit-note">{editCopy.note}</FieldLabel>
            <Textarea
              id="edit-note"
              ref={noteRef}
              aria-invalid={Boolean(errors.note)}
              aria-errormessage={errors.note ? "edit-note-error" : undefined}
              disabled={busy}
              rows={3}
              value={note}
              onChange={(event) => {
                setNote(event.target.value);
                clear("note");
              }}
            />
            <FieldError id="edit-note-error">
              {localizeTerms(errors.note ?? "")}
            </FieldError>
          </Field>
        </FieldGroup>
        <TransactionDependencyStatus
          label={glossary.account}
          query={accountsQuery}
        />
        {transaction.kind !== "internalTransfer" ? (
          <TransactionDependencyStatus
            label={glossary.category}
            query={categoriesQuery}
          />
        ) : null}
        <TransactionDependencyStatus
          label={messages.finance.transactionDependencies.currency}
          query={currenciesQuery}
        />
        {serverError ? (
          <p role="alert" className="text-destructive">
            {localizeTerms(serverError)}
          </p>
        ) : null}
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => {
              if (!locked.current) onClose();
            }}
          >
            {editCopy.cancel}
          </Button>
          <Button
            ref={submitRef}
            type="submit"
            disabled={
              busy ||
              uncertainResult ||
              !currentReferences ||
              conflictCheck !== "idle"
            }
          >
            {busy ? editCopy.saving : editCopy.save}
          </Button>
        </DialogFooter>
      </form>
    </>
  );
}
