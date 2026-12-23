import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { localizeTerms, localizeTermsText } from "@/lib/i18n";

import { getAccountProblemFeedback } from "./account-problem";

const accountId = "20000000-0000-4000-8000-000000000002";
const trackingStartHistoryDetail =
  "Tracking Start Date cannot be later than associated Transaction history.";

const problemError = (code: string, detail: string, status = 422) => ({
  info: {
    code,
    detail,
    status,
    title: "Problem",
    type: "about:blank",
  },
});

const renderMessage = (
  feedback: ReturnType<typeof getAccountProblemFeedback>,
) => renderToStaticMarkup(<>{localizeTerms(feedback.message)}</>);

describe("Account problem feedback", () => {
  it("maps every Account problem code to localized copy with affected identity", () => {
    const ambiguous = { id: accountId, name: "Shared" };

    const notFound = getAccountProblemFeedback(
      problemError("finance_account_not_found", "internal account secret", 404),
      "unarchive",
      { name: "Cash reserve" },
    );
    expect(notFound).toMatchObject({ kind: "accountNotFound" });
    expect(notFound.field).toBeUndefined();
    expect(localizeTermsText(notFound.message)).toBe(
      "无法取消归档 Cash reserve：此 Account 已不可用。请刷新列表后重试。",
    );
    expect(renderMessage(notFound)).toContain('<span lang="en">Account</span>');
    expect(renderMessage(notFound)).not.toContain("internal account secret");

    const ambiguousNotFound = getAccountProblemFeedback(
      problemError("finance_account_not_found", "secret", 404),
      "correct",
      ambiguous,
    );
    expect(localizeTermsText(ambiguousNotFound.message)).toBe(
      `无法更正 Shared（Account ID ${accountId}）：此 Account 已不可用。请刷新列表后重试。`,
    );

    const locked = getAccountProblemFeedback(
      problemError("finance_account_semantics_locked", "movement row 42", 409),
      "correct",
      { name: "Travel fund" },
    );
    expect(locked).toMatchObject({ kind: "semanticsLocked" });
    expect(locked.field).toBeUndefined();
    expect(localizeTermsText(locked.message)).toBe(
      "无法更正 Travel fund：已确立的财务头寸或 Transaction 历史记录不允许重新解释。你尝试提交的值已保留。",
    );
    expect(renderMessage(locked)).toContain(
      '<span lang="en">Transaction</span>',
    );
    expect(renderMessage(locked)).not.toContain("movement row 42");

    const unavailable = getAccountProblemFeedback(
      problemError("database_unavailable", "postgres.internal", 503),
      "archive",
      { name: "Operating cash" },
    );
    expect(unavailable).toEqual({
      message: expect.anything(),
    });
    expect(Object.keys(unavailable)).toEqual(["message"]);
    expect(localizeTermsText(unavailable.message)).toBe(
      "无法归档 Operating cash：Accounts 暂时不可用，请稍后重试。",
    );
    expect(renderMessage(unavailable)).toContain(
      '<span lang="en">Accounts</span>',
    );
    expect(renderMessage(unavailable)).not.toContain("postgres.internal");

    const validation = getAccountProblemFeedback(
      problemError("validation_error", "field rejected"),
      "update",
      ambiguous,
    );
    expect(localizeTermsText(validation.message)).toBe(
      `无法更新 Shared（Account ID ${accountId}）：请检查 Account 字段后重试。`,
    );
    expect(renderMessage(validation)).toContain(
      '<span lang="en">Account</span>',
    );
  });

  it("prioritizes Tracking Start Date history validation and keeps its field association", () => {
    const trackingStart = getAccountProblemFeedback(
      problemError("validation_error", trackingStartHistoryDetail),
      "update",
      { name: "Operating cash" },
    );
    expect(trackingStart).toEqual({
      field: "trackingStartDate",
      message: expect.anything(),
    });
    expect(Object.keys(trackingStart).sort()).toEqual(["field", "message"]);
    expect(trackingStart.kind).toBeUndefined();
    expect(localizeTermsText(trackingStart.message)).toBe(
      "请为 Operating cash 选择不晚于最早 Transaction 的跟踪起始日期。",
    );
    const rendered = renderMessage(trackingStart);
    expect(rendered).not.toContain('<span lang="en">Account</span>');
    expect(rendered).toContain('<span lang="en">Transaction</span>');

    const ambiguousTracking = getAccountProblemFeedback(
      problemError("validation_error", trackingStartHistoryDetail),
      "update",
      { id: accountId, name: "Shared" },
    );
    expect(localizeTermsText(ambiguousTracking.message)).toBe(
      `请为 Shared（Account ID ${accountId}） 选择不晚于最早 Transaction 的跟踪起始日期。`,
    );
    expect(renderMessage(ambiguousTracking)).toContain(
      '<span lang="en">Account</span>',
    );

    const otherValidation = getAccountProblemFeedback(
      problemError("validation_error", trackingStartHistoryDetail, 400),
      "correct",
      { name: "Travel fund" },
    );
    expect(otherValidation.field).toBe("trackingStartDate");
  });

  it("falls back to action-specific localized copy for unknown or missing problems without leaking details", () => {
    const unknown = getAccountProblemFeedback(
      problemError("some_internal_code", "sensitive database detail"),
      "archive",
      { name: "Operating cash" },
    );
    expect(unknown).toEqual({ message: expect.anything() });
    expect(Object.keys(unknown)).toEqual(["message"]);
    expect(localizeTermsText(unknown.message)).toBe(
      "无法归档 Operating cash，请重试。",
    );
    expect(renderMessage(unknown)).not.toContain("sensitive database detail");

    const missing = getAccountProblemFeedback(
      new Error("network secret"),
      "unarchive",
      {
        name: "Cash reserve",
      },
    );
    expect(Object.keys(missing)).toEqual(["message"]);
    expect(localizeTermsText(missing.message)).toBe(
      "无法取消归档 Cash reserve，请重试。",
    );
    expect(renderMessage(missing)).not.toContain("network secret");

    const ambiguousFallback = getAccountProblemFeedback(undefined, "correct", {
      id: accountId,
      name: "现金{account}",
    });
    expect(renderMessage(ambiguousFallback)).toContain("现金{account}");
    expect(renderMessage(ambiguousFallback)).toContain(accountId);
    expect(renderMessage(ambiguousFallback)).toContain(
      '<span lang="en">Account</span>',
    );
  });
});
