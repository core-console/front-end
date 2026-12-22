import { describe, expect, it } from "vitest";

import {
  DURABLE_INTEGER_DIGITS_MAX,
  exceedsDurableIntegerDigits,
  exceedsFinanceNoteLimit,
  isStrictlyPositiveDecimal,
  isValidAmountForCurrency,
  normalizedIntegerDigitCount,
  signedDecimalPattern,
  unsignedDecimalPattern,
} from "@/components/finance/finance-validation";

describe("finance validation helpers", () => {
  it("keeps the durable integer digit limit at the backend Money limit", () => {
    expect(DURABLE_INTEGER_DIGITS_MAX).toBe(131_072);
    expect(exceedsDurableIntegerDigits("9".repeat(131_072))).toBe(false);
    expect(exceedsDurableIntegerDigits("9".repeat(131_073))).toBe(true);
    expect(exceedsDurableIntegerDigits(`${"0".repeat(140_000)}1`)).toBe(false);
    expect(exceedsDurableIntegerDigits(`-${"9".repeat(131_072)}`)).toBe(false);
    expect(exceedsDurableIntegerDigits(`-${"9".repeat(131_073)}`)).toBe(true);
  });

  it("counts integer digits after normalizing only sign, fraction, and leading zeros", () => {
    expect(normalizedIntegerDigitCount("000123.45")).toBe(3);
    expect(normalizedIntegerDigitCount("-000100.5")).toBe(3);
    expect(normalizedIntegerDigitCount("0.50")).toBe(0);
    expect(normalizedIntegerDigitCount("😀😀")).toBe(4);
  });

  it("preserves strict positive decimal detection", () => {
    expect(isStrictlyPositiveDecimal("0.01")).toBe(true);
    expect(isStrictlyPositiveDecimal("1")).toBe(true);
    expect(isStrictlyPositiveDecimal("0")).toBe(false);
    expect(isStrictlyPositiveDecimal("0.00")).toBe(false);
    expect(isStrictlyPositiveDecimal("-1")).toBe(false);
    expect(isStrictlyPositiveDecimal("+1")).toBe(false);
    expect(isStrictlyPositiveDecimal("1.")).toBe(false);
    expect(isStrictlyPositiveDecimal(" 1")).toBe(false);
    expect(isStrictlyPositiveDecimal("1 ")).toBe(false);
    expect(isStrictlyPositiveDecimal("١")).toBe(false);
  });

  it("keeps ASCII plain decimal patterns for signed and unsigned values", () => {
    expect(signedDecimalPattern.test("-12.50")).toBe(true);
    expect(signedDecimalPattern.test("12.50")).toBe(true);
    expect(signedDecimalPattern.test("+12.50")).toBe(false);
    expect(signedDecimalPattern.test(" 12.50")).toBe(false);
    expect(unsignedDecimalPattern.test("-12.50")).toBe(false);
    expect(unsignedDecimalPattern.test("12.50")).toBe(true);
    expect(unsignedDecimalPattern.test("１２")).toBe(false);
  });

  it("validates positive exact amounts against currency minor units and durable integer digits", () => {
    expect(isValidAmountForCurrency("25", 2)).toBe(true);
    expect(isValidAmountForCurrency("25.00", 2)).toBe(true);
    expect(isValidAmountForCurrency("25.001", 2)).toBe(false);
    expect(isValidAmountForCurrency("25", 0)).toBe(true);
    expect(isValidAmountForCurrency("25.0", 0)).toBe(false);
    expect(isValidAmountForCurrency("0", 2)).toBe(false);
    expect(isValidAmountForCurrency("-1", 2)).toBe(false);
    expect(isValidAmountForCurrency("1e1", 2)).toBe(false);
    expect(isValidAmountForCurrency("1.5", undefined)).toBe(false);
    expect(isValidAmountForCurrency("1", undefined)).toBe(true);
    expect(isValidAmountForCurrency("9".repeat(131_072), 2)).toBe(true);
    expect(isValidAmountForCurrency("9".repeat(131_073), 2)).toBe(false);
  });

  it("counts Finance note length after Python-style Unicode whitespace stripping", () => {
    expect(exceedsFinanceNoteLimit("😀".repeat(500))).toBe(false);
    expect(
      exceedsFinanceNoteLimit("\u0085" + "😀".repeat(500) + "\u0085"),
    ).toBe(false);
    expect(exceedsFinanceNoteLimit("😀".repeat(501))).toBe(true);
    expect(exceedsFinanceNoteLimit("\uFEFF" + "😀".repeat(500))).toBe(true);
    expect(exceedsFinanceNoteLimit("e\u0301".repeat(250))).toBe(false);
    expect(exceedsFinanceNoteLimit("e\u0301".repeat(251))).toBe(true);
    expect(exceedsFinanceNoteLimit("\u001c" + "a".repeat(500) + "\u001f")).toBe(
      false,
    );
    expect(exceedsFinanceNoteLimit("\u200b" + "a".repeat(500))).toBe(true);
  });
});
