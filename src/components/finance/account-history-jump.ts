// One-shot focus handoff for the Accounts -> Transactions history jump. Kept
// outside the URL so reload, Back/Forward, and detail-return focus behavior stay
// unchanged.
let pendingAccountId: string | null = null;

export function rememberAccountHistoryJump(accountId: string) {
  pendingAccountId = accountId;
}

export function consumeAccountHistoryJump(accountId: string | undefined) {
  if (pendingAccountId === null) return false;
  const matches = pendingAccountId === accountId;
  pendingAccountId = null;
  return matches;
}
