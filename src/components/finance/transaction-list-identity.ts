import type { TransactionHistoryPageResponseOutput } from "@/api/generated/schemas";
import { formatFinanceMoney } from "@/components/finance/finance-money";

type Transaction = TransactionHistoryPageResponseOutput["items"][number];
type Reference = { id: string; name: string; status: string };
type TransactionListIdentityOptions = {
  /** Localized suffixes; English defaults serve non-localized callers. */
  activeSuffix?: string;
  archivedSuffix?: string;
  identitySuffix?: (resource: "Account" | "Category", id: string) => string;
  unavailableSuffix?: string;
  /** User Category names that collide with the unclassified filter label. */
  unclassifiedLabels?: readonly string[];
};
export type TransactionReferenceParts = {
  activeStatusCollision: boolean;
  archived: boolean;
  fallback: boolean;
  identityId: string | undefined;
  name: string;
  resource: "Account" | "Category";
};
const defaultUnclassifiedLabels = ["uncategorized", "未分类"];

export function buildResourceReferenceLabels(
  references: readonly Reference[],
  resource: "Account" | "Category",
  options?: TransactionListIdentityOptions,
) {
  const archivedSuffix = options?.archivedSuffix ?? " (archived)";
  const activeSuffix = options?.activeSuffix ?? " (active)";
  const identitySuffix =
    options?.identitySuffix ??
    ((kind: "Account" | "Category", id: string) => ` (${kind} ID ${id})`);
  const unavailableSuffix = options?.unavailableSuffix ?? " (unavailable)";
  const unclassifiedLabels = new Set(
    (options?.unclassifiedLabels ?? defaultUnclassifiedLabels).map((label) =>
      label.trim().toLowerCase(),
    ),
  );
  const nameWithStatus = (reference: Reference) =>
    `${reference.name.trim() || resource}${reference.status === "archived" ? archivedSuffix : ""}`;
  const identitiesByName = new Map<string, Set<string>>();
  for (const reference of references) {
    for (const name of [reference.name.trim(), nameWithStatus(reference)]) {
      const key = name.toLowerCase();
      const identities = identitiesByName.get(key) ?? new Set<string>();
      identities.add(reference.id);
      identitiesByName.set(key, identities);
    }
  }
  const parts = (reference: Reference): TransactionReferenceParts => {
    const name = reference.name.trim();
    const ambiguous =
      !name ||
      (resource === "Category" && unclassifiedLabels.has(name.toLowerCase())) ||
      (identitiesByName.get(name.toLowerCase())?.size ?? 0) > 1 ||
      (identitiesByName.get(nameWithStatus(reference).toLowerCase())?.size ??
        0) > 1;
    return {
      activeStatusCollision:
        reference.status === "active" && name.endsWith(archivedSuffix),
      archived: reference.status === "archived",
      fallback: !name,
      identityId: ambiguous ? reference.id : undefined,
      name: name || resource,
      resource,
    };
  };
  const describe = (reference: Reference) => {
    const label = parts(reference);
    const statusSuffix =
      label.archived && !label.name.endsWith(archivedSuffix)
        ? archivedSuffix
        : label.activeStatusCollision
          ? activeSuffix
          : "";
    return {
      base: `${label.name}${statusSuffix}`,
      identityId: label.identityId,
    };
  };
  return {
    parts,
    text: (reference: Reference) => {
      const label = describe(reference);
      return `${label.base}${
        label.identityId ? identitySuffix(resource, label.identityId) : ""
      }`;
    },
    unavailableText: (reference: Reference) => {
      const label = describe(reference);
      // An unavailable selected reference always carries its exact ID so it
      // remains distinguishable even when the fresh list no longer includes it.
      return `${label.base}${identitySuffix(resource, reference.id)}${unavailableSuffix}`;
    },
  };
}

function financialContext(transaction: Transaction) {
  const context = [transaction.transactionDate, transaction.kind];
  if (transaction.kind === "internalTransfer") {
    context.push(
      transaction.sourceAccount.id,
      transaction.destinationAccount.id,
      formatFinanceMoney(transaction.sourceAmount),
      formatFinanceMoney(transaction.destinationAmount),
    );
  } else if (transaction.kind === "balanceAdjustment") {
    context.push(
      transaction.account.id,
      formatFinanceMoney(transaction.correctionDelta),
    );
  } else {
    context.push(
      transaction.account.id,
      formatFinanceMoney(transaction.economicAmount),
      ...transaction.categoryAllocations.map((allocation) =>
        JSON.stringify([
          allocation.category?.id ?? null,
          formatFinanceMoney(allocation.amount),
        ]),
      ),
    );
  }
  // Notes may be clipped in history, so they cannot safely distinguish similar records.
  return JSON.stringify(context);
}

export function buildTransactionListIdentity(
  transactions: readonly Transaction[],
  accounts: readonly Reference[] = [],
  categories: readonly Reference[] = [],
  options?: TransactionListIdentityOptions,
) {
  const accountReferences = [...accounts];
  const categoryReferences = [...categories];
  const contexts = new Map<string, string[]>();
  for (const transaction of transactions) {
    if (transaction.kind === "internalTransfer") {
      accountReferences.push(
        transaction.sourceAccount,
        transaction.destinationAccount,
      );
    } else {
      accountReferences.push(transaction.account);
      if (transaction.kind === "income" || transaction.kind === "expense") {
        for (const allocation of transaction.categoryAllocations) {
          if (allocation.category) categoryReferences.push(allocation.category);
        }
      }
    }
    const context = financialContext(transaction);
    const ids = contexts.get(context) ?? [];
    ids.push(transaction.id);
    contexts.set(context, ids);
  }
  const accountLabels = buildResourceReferenceLabels(
    accountReferences,
    "Account",
    options,
  );
  const categoryLabels = buildResourceReferenceLabels(
    categoryReferences,
    "Category",
    options,
  );
  return {
    account: accountLabels.text,
    accountParts: accountLabels.parts,
    category: categoryLabels.text,
    categoryParts: categoryLabels.parts,
    ambiguousTransactions: new Set(
      [...contexts.values()].filter((ids) => ids.length > 1).flat(),
    ),
  };
}

export type TransactionListIdentity = ReturnType<
  typeof buildTransactionListIdentity
>;
