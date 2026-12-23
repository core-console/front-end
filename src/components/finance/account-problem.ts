import type { AccountIdentity } from "@/components/finance/account-identity";
import {
  messages,
  type AccountProblemAction,
  type LocalizedMessage,
} from "@/lib/i18n";
import { problemFromError } from "@/lib/problem-details";

export type AccountProblemSubject = {
  /** Full Account ID included only when the display name is ambiguous. */
  id?: string | undefined;
  name: string;
};

export type AccountProblemFeedback = {
  field?: "trackingStartDate";
  kind?: "accountNotFound" | "semanticsLocked";
  message: LocalizedMessage;
};

const trackingStartHistoryDetail =
  "Tracking Start Date cannot be later than associated Transaction history.";

const problemCopy = messages.finance.accounts.problems;

/** Full Account ID is attached only for ambiguous names. */
export function accountProblemSubject(
  account: { id: string; name: string },
  identity: Pick<AccountIdentity, "ambiguous">,
): AccountProblemSubject {
  return {
    id: identity.ambiguous ? account.id : undefined,
    name: account.name,
  };
}

export function getAccountProblemFeedback(
  error: unknown,
  action: AccountProblemAction,
  subject: AccountProblemSubject,
): AccountProblemFeedback {
  const problem = problemFromError(error);
  const fallback = problemCopy.failed(action, subject.name, subject.id);

  if (!problem) return { message: fallback };

  if (
    problem.code === "validation_error" &&
    problem.detail === trackingStartHistoryDetail
  ) {
    return {
      field: "trackingStartDate",
      message: problemCopy.trackingStartDate(subject.name, subject.id),
    };
  }

  switch (problem.code) {
    case "validation_error":
      return {
        message: problemCopy.validation(action, subject.name, subject.id),
      };
    case "finance_account_not_found":
      return {
        kind: "accountNotFound",
        message: problemCopy.notFound(action, subject.name, subject.id),
      };
    case "finance_account_semantics_locked":
      return {
        kind: "semanticsLocked",
        message: problemCopy.semanticsLocked(action, subject.name, subject.id),
      };
    case "database_unavailable":
      return {
        message: problemCopy.unavailable(action, subject.name, subject.id),
      };
    default:
      return { message: fallback };
  }
}
