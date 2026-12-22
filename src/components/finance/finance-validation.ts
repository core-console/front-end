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
