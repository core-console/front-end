import type { TransactionReferenceParts } from "@/components/finance/transaction-list-identity";
import { messages } from "@/lib/i18n";

const copy = messages.finance.transactions.history;

// Native option text uses the catalog's plain-text form; markup surfaces keep
// the technical identity fragment marked as English.
export function ReferenceName({
  parts,
  showIdentity = true,
}: {
  parts: TransactionReferenceParts;
  showIdentity?: boolean;
}) {
  return (
    <>
      {parts.fallback ? <span lang="en">{parts.name}</span> : parts.name}
      {parts.archived && !parts.name.endsWith(copy.archivedSuffix)
        ? copy.archivedSuffix
        : null}
      {parts.activeStatusCollision ? copy.activeSuffix : null}
      {showIdentity && parts.identityId ? (
        <>
          （<span lang="en">{parts.resource} ID</span> {parts.identityId}）
        </>
      ) : null}
    </>
  );
}
