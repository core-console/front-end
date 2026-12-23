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

  it("localizes Account dialogs, validation, and problems with glossary boundaries", () => {
    const id = "20000000-0000-4000-8000-000000000001";
    const accounts = messages.finance.accounts;
    expect(
      renderToStaticMarkup(
        <>{localizeTerms(accounts.editDialog.title("Shared", "00000001"))}</>,
      ),
    ).toBe('编辑 Shared（<span lang="en">Account</span> ID 00000001）');
    expect(localizeTermsText(accounts.editDialog.title("Operating cash"))).toBe(
      "编辑 Operating cash",
    );
    expect(
      renderToStaticMarkup(
        <>{localizeTerms(accounts.editDialog.description("Shared", id))}</>,
      ),
    ).toBe(
      `当前 <span lang="en">Account</span>：Shared（<span lang="en">Account</span> ID ${id}）。更改常规 <span lang="en">Account</span> 信息，不改变其财务语义。`,
    );
    expect(localizeTermsText(accounts.editDialog.description())).toBe(
      "更改常规 Account 信息，不改变其财务语义。",
    );
    expect(localizeTermsText(accounts.archiveDialog.title("Shared", id))).toBe(
      `归档 Shared（Account ID ${id}）？`,
    );
    expect(
      renderToStaticMarkup(
        <>{localizeTerms(accounts.archiveDialog.description("Shared", id))}</>,
      ),
    ).toBe(
      `目标 <span lang="en">Account</span>：Shared（<span lang="en">Account</span> ID ${id}）。归档不会删除此 <span lang="en">Account</span>，会保留其历史 <span lang="en">Transactions</span>，仍计入当前财务状况的计算，并会将其排除在普通新建 <span lang="en">Transaction</span> 的引用之外。`,
    );
    expect(
      localizeTermsText(
        accounts.correctDialog.description("现金{account}", id),
      ),
    ).toBe(
      `目标 Account：现金{account}（Account ID ${id}）。请单独更正其语义分类，不影响常规 Account 编辑。`,
    );
    expect(localizeTermsText(accounts.validation.fractionZero("JPY"))).toBe(
      "JPY 金额不能包含小数。",
    );
    expect(localizeTermsText(accounts.validation.fractionMax("USD", 2))).toBe(
      "USD 金额最多支持 2 位小数。",
    );
    expect(
      localizeTermsText(accounts.problems.notFound("archive", "Shared", id)),
    ).toBe(
      `无法归档 Shared（Account ID ${id}）：此 Account 已不可用。请刷新列表后重试。`,
    );
    expect(
      localizeTermsText(accounts.problems.trackingStartDate("Shared", id)),
    ).toBe(
      `请为 Shared（Account ID ${id}） 选择不晚于最早 Transaction 的跟踪起始日期。`,
    );
    expect(
      renderToStaticMarkup(
        <>
          {localizeTerms(
            accounts.problems.semanticsLocked("correct", "Travel fund"),
          )}
        </>,
      ),
    ).toBe(
      '无法更正 Travel fund：已确立的财务头寸或 <span lang="en">Transaction</span> 历史记录不允许重新解释。你尝试提交的值已保留。',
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
