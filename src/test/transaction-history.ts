import { screen, within } from "@testing-library/react";

const kindLabel = {
  balanceAdjustment: "Balance Adjustment",
  expense: "支出",
  income: "收入",
  internalTransfer: "Internal Transfer",
} as const;

export type TransactionKind = keyof typeof kindLabel;

export function historyRows() {
  return screen
    .getAllByRole("row")
    .filter((row) => row.hasAttribute("aria-label"));
}

export async function findHistoryRow(
  kind: TransactionKind,
  date: string,
  id?: string,
) {
  const name = id
    ? `${kindLabel[kind]}，${date}，Transaction ID ${id}`
    : new RegExp(`^${kindLabel[kind]}，${date}，Transaction ID `);
  return screen.findByRole("row", { name }, { timeout: 5_000 });
}

export function getHistoryRow(kind: TransactionKind, date: string, id: string) {
  return screen.getByRole("row", {
    name: `${kindLabel[kind]}，${date}，Transaction ID ${id}`,
  });
}

export function getHistoryRows(kind: TransactionKind, date: string) {
  return screen.getAllByRole("row", {
    name: new RegExp(`^${kindLabel[kind]}，${date}，Transaction ID `),
  });
}

export function transactionKindCell(row: HTMLElement) {
  return within(row).getAllByRole("cell")[1]!;
}
