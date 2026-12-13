import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { localizeTerms, localizeTermsText } from "./i18n";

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

describe("localizeTermsText", () => {
  it("replaces glossary placeholders with plain text for native options", () => {
    expect(localizeTermsText("全部 {account}")).toBe("全部 Account");
    expect(localizeTermsText("所选 {category} 不可用")).toBe(
      "所选 Category 不可用",
    );
  });

  it("keeps unknown placeholders and plain text unchanged", () => {
    expect(localizeTermsText("已记录 {transactionn}。")).toBe(
      "已记录 {transactionn}。",
    );
    expect(localizeTermsText("未分类")).toBe("未分类");
  });
});
