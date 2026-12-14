import {
  overviewKindLabels,
  type OverviewTransactionKind,
} from "@/components/finance/overview-transaction-kind";

export function TransactionKindName({
  kind,
}: {
  kind: OverviewTransactionKind;
}) {
  const label = overviewKindLabels[kind];
  return <span lang={label.lang}>{label.label}</span>;
}
