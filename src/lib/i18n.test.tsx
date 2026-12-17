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

  it("keeps dynamic user values literal while localizing only the controlled template", () => {
    const message = {
      template: "所选 {account} {{label}} 已归档。",
      values: { label: "现金{account}" },
    };
    expect(renderToStaticMarkup(<>{localizeTerms(message)}</>)).toBe(
      '所选 <span lang="en">Account</span> 现金{account} 已归档。',
    );
    expect(localizeTermsText(message)).toBe(
      "所选 Account 现金{account} 已归档。",
    );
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
