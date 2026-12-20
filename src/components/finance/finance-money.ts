import type { MoneyResponse } from "@/api/generated/schemas";

const decimalPattern = /^(-?)(\d+)(?:\.(\d+))?$/;

function groupIntegerDigits(value: string) {
  // Producer-valid Money can contain 131,072 digits; avoid quadratic lookahead.
  const groups = [value.slice(0, value.length % 3 || 3)];
  for (let index = groups[0]!.length; index < value.length; index += 3)
    groups.push(value.slice(index, index + 3));
  return groups.join(",");
}

export function formatFinanceAmount(money: MoneyResponse) {
  const match = decimalPattern.exec(money.amount);

  if (!match) {
    return money.amount;
  }

  const [, sign, integer, fraction = ""] = match;
  const formattedFraction = fraction ? `.${fraction}` : "";

  return `${sign}${groupIntegerDigits(integer!)}${formattedFraction}`;
}

export function formatFinanceMoney(money: MoneyResponse) {
  return `${formatFinanceAmount(money)} ${money.currency}`;
}

export function formatSignedFinanceAmount(
  money: MoneyResponse,
  { signZero = true }: { signZero?: boolean } = {},
) {
  const formatted = formatFinanceAmount(money);
  if (money.amount.startsWith("-")) return formatted;
  if (!signZero && !/[1-9]/.test(money.amount)) return formatted;
  return `+${formatted}`;
}

export function formatSignedFinanceMoney(
  money: MoneyResponse,
  { signZero = true }: { signZero?: boolean } = {},
) {
  return `${formatSignedFinanceAmount(money, { signZero })} ${money.currency}`;
}
