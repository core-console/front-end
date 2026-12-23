import type { AccountResponse } from "@/api/generated/schemas";
import { locale, localizeTermsText, messages } from "@/lib/i18n";

type NamedAccount = Pick<AccountResponse, "id" | "name">;

export type AccountIdentity = {
  /** Stable ambiguity flag; never derived from list position. */
  ambiguous: boolean;
  id: string;
  /** Contextual label: name, plus the full Account ID when the name is ambiguous. */
  label: string;
  /** Stable short Account ID suffix for visible row metadata. */
  shortId: string;
};

const shortIdLength = 8;

/** Last 8 characters of the Account UUID, used only as a visible secondary cue. */
export function shortAccountId(accountId: string) {
  return accountId.slice(-shortIdLength);
}

/** Full accessible label; ambiguous names carry the complete Account UUID. */
export function accountIdentityLabel(
  account: NamedAccount,
  ambiguous: boolean,
  language?: typeof locale,
) {
  if (!ambiguous) return account.name;
  return language === locale
    ? localizeTermsText(
        messages.finance.accounts.identity(account.name, account.id),
      )
    : `${account.name} (Account ID ${account.id})`;
}

function makeAccountIdentity(
  account: NamedAccount,
  ambiguous: boolean,
  language?: typeof locale,
): AccountIdentity {
  return {
    ambiguous,
    id: account.id,
    label: accountIdentityLabel(account, ambiguous, language),
    shortId: shortAccountId(account.id),
  };
}

export function accountIdentityFor(
  accounts: ReadonlyArray<NamedAccount>,
  account: NamedAccount,
  language?: typeof locale,
): AccountIdentity {
  const ambiguous = accounts.some(
    (candidate) =>
      candidate.id !== account.id && candidate.name === account.name,
  );
  return makeAccountIdentity(account, ambiguous, language);
}

export function buildAccountIdentities(
  accounts: ReadonlyArray<NamedAccount>,
  language?: typeof locale,
) {
  const nameCounts = new Map<string, number>();
  for (const account of accounts) {
    nameCounts.set(account.name, (nameCounts.get(account.name) ?? 0) + 1);
  }
  const identities = new Map<string, AccountIdentity>();
  for (const account of accounts) {
    identities.set(
      account.id,
      makeAccountIdentity(
        account,
        (nameCounts.get(account.name) ?? 0) > 1,
        language,
      ),
    );
  }
  return identities;
}

/**
 * Workflow option/context labels keyed by Account ID for callers that only
 * need plain strings (dialogs, native options, Quick Entry).
 */
export function buildAccountWorkflowLabels(
  accounts: ReadonlyArray<AccountResponse>,
  language?: typeof locale,
) {
  return new Map(
    [...buildAccountIdentities(accounts, language)].map(
      ([id, identity]) => [id, identity.label] as const,
    ),
  );
}
