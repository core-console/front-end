import { describe, expect, it } from "vitest";

import {
  DURABLE_INTEGER_DIGITS_MAX,
  exceedsDurableIntegerDigits,
  isStrictlyPositiveDecimal,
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
});
