export type TransactionHistoryReturnIntent = {
  filterKey: string;
  ledgerId: string;
  originKey: string;
  returnKeys: string[];
  scrollY: number;
  transactionId: string;
};

// Same-session presentation state; deliberately absent from the URL and
// discarded by a reload.
let pending: TransactionHistoryReturnIntent | null = null;

export function rememberTransactionHistoryReturn(
  intent: TransactionHistoryReturnIntent,
) {
  pending = intent;
}

export function peekTransactionHistoryReturn() {
  return pending;
}

export function clearTransactionHistoryReturn() {
  pending = null;
}
