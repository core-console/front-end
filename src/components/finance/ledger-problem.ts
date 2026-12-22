import { problemFromError } from "@/lib/problem-details";

export function getLedgerProblemMessage(error: unknown, fallback: string) {
  const problem = problemFromError(error);

  if (!problem) return fallback;

  switch (problem.code) {
    case "finance_ledger_name_conflict":
      return "A Ledger with this name already exists.";
    case "validation_error":
      return "Enter a valid Ledger name and try again.";
    case "database_unavailable":
      return "Finance is temporarily unavailable. Try again later.";
    default:
      return fallback;
  }
}
