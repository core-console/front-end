import { glossary, locale, messages } from "@/lib/i18n";

export type OverviewTransactionKind =
  "income" | "expense" | "internalTransfer" | "balanceAdjustment";

export type OverviewKindLabel = {
  label: string;
  lang: "en" | typeof locale;
};

export const overviewKindLabels: Record<
  OverviewTransactionKind,
  OverviewKindLabel
> = {
  income: { label: messages.finance.quickEntry.income, lang: locale },
  expense: { label: messages.finance.quickEntry.expense, lang: locale },
  internalTransfer: { label: glossary.internalTransfer, lang: "en" },
  balanceAdjustment: { label: glossary.balanceAdjustment, lang: "en" },
};

export const overviewKindOrder = [
  "income",
  "expense",
  "internalTransfer",
  "balanceAdjustment",
] as const;
