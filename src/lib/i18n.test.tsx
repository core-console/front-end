import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { localizeTerms, localizeTermsText, messages } from "./i18n";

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

describe("Accounts messages", () => {
  it("keeps glossary terms marked and user values literal", () => {
    expect(
      renderToStaticMarkup(
        <>{localizeTerms(messages.finance.accounts.lifecycle.active)}</>,
      ),
    ).toBe('启用的 <span lang="en">Account</span>');
    expect(
      renderToStaticMarkup(
        <>
          {localizeTerms(
            messages.finance.accounts.identity(
              "现金{account}",
              "20000000-0000-4000-8000-000000000001",
            ),
          )}
        </>,
      ),
    ).toBe(
      '现金{account}（<span lang="en">Account</span> ID 20000000-0000-4000-8000-000000000001）',
    );
    expect(
      localizeTermsText(messages.finance.accounts.ledgerAccounts("Personal")),
    ).toBe("Personal Ledger 中的 Accounts");
    expect(
      localizeTermsText(messages.finance.accounts.actions.archiveFor("Shared")),
    ).toBe("归档 Account：Shared");
    const id = "20000000-0000-4000-8000-000000000001";
    for (const [kind, prefix] of [
      ["archived", "已归档"],
      ["unarchived", "已取消归档"],
      ["created", "已创建"],
      ["updated", "已更新"],
      ["corrected", "已更正"],
    ] as const) {
      expect(
        renderToStaticMarkup(
          <>
            {localizeTerms(
              messages.finance.accounts.feedback[kind]("Shared", id),
            )}
          </>,
        ),
      ).toBe(`${prefix} Shared（<span lang="en">Account</span> ID ${id}）。`);
      expect(
        localizeTermsText(messages.finance.accounts.feedback[kind]("Shared")),
      ).toBe(`${prefix} Shared。`);
    }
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
