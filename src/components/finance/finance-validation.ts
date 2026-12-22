export const DURABLE_INTEGER_DIGITS_MAX = 131_072;

export const signedDecimalPattern = /^-?\d+(?:\.\d+)?$/;
export const unsignedDecimalPattern = /^\d+(?:\.\d+)?$/;

export function isStrictlyPositiveDecimal(value: string) {
  return unsignedDecimalPattern.test(value) && /[1-9]/.test(value);
}

export function normalizedIntegerDigitCount(value: string) {
  return value.replace(/^-/, "").split(".", 1)[0]!.replace(/^0+/, "").length;
}

export function exceedsDurableIntegerDigits(value: string) {
  return normalizedIntegerDigitCount(value) > DURABLE_INTEGER_DIGITS_MAX;
}

export function isValidAmountForCurrency(
  amount: string,
  minorUnit: number | undefined,
) {
  return (
    isStrictlyPositiveDecimal(amount) &&
    (amount.split(".")[1]?.length ?? 0) <= (minorUnit ?? 0) &&
    !exceedsDurableIntegerDigits(amount)
  );
}

// P validates after Python str.strip(): Unicode White_Space plus U+001C–001F,
// excluding JS trim's U+FEFF. Keep this validation copy out of the command.
export function exceedsFinanceNoteLimit(note: string) {
  const normalized = note.replace(
    /^[\p{White_Space}\u001c-\u001f]+|[\p{White_Space}\u001c-\u001f]+$/gu,
    "",
  );
  return [...normalized].length > 500;
}
