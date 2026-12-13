import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { localizeTerms } from "./i18n";

describe("localizeTerms", () => {
  it("returns a message without placeholders unchanged", () => {
    expect(localizeTerms("已记录支出。")).toBe("已记录支出。");
  });

  it("keeps an unknown placeholder literal instead of dropping it", () => {
    expect(
      renderToStaticMarkup(<>{localizeTerms("已记录 {transactionn}。")}</>),
    ).toBe("已记录 {transactionn}。");
  });

  it("marks a glossary placeholder as an English term inside Chinese text", () => {
    expect(
      renderToStaticMarkup(<>{localizeTerms("已记录 {internalTransfer}。")}</>),
    ).toBe('已记录 <span lang="en">Internal Transfer</span>。');
  });
});
