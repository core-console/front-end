import { createElement, type ReactNode } from "react";

export const locale = "zh-CN";

// Fixed product and domain labels stay English in localized copy.
export const glossary = {
  coreConsole: "Core Console",
  home: "Home",
  users: "Users",
  finance: "Finance",
  settings: "Settings",
  overview: "Overview",
  transactions: "Transactions",
  accounts: "Accounts",
  categories: "Categories",
  ledger: "Ledger",
  account: "Account",
  category: "Category",
  transaction: "Transaction",
  balanceAdjustment: "Balance Adjustment",
  internalTransfer: "Internal Transfer",
} as const;

export type LocalizedMessage =
  | string
  | {
      template: string;
      values: Readonly<Record<string, string>>;
    };

function localizedValue(
  template: string,
  values: Readonly<Record<string, string>>,
): LocalizedMessage {
  return { template, values };
}

/**
 * Render a localized catalog message, marking each {glossaryKey} placeholder as
 * an English glossary term so language boundaries survive translation. Dynamic
 * values use {{name}} placeholders and are inserted literally without being
 * parsed as catalog templates.
 */
export function localizeTerms(message: LocalizedMessage): ReactNode {
  const template = typeof message === "string" ? message : message.template;
  const values = typeof message === "string" ? undefined : message.values;
  if (!template.includes("{")) return template;
  return template
    .split(/(\{\{[a-zA-Z]+\}\}|\{[a-zA-Z]+\})/)
    .map((part, index) => {
      const valueName = /^\{\{([a-zA-Z]+)\}\}$/.exec(part)?.[1];
      if (valueName !== undefined && values && valueName in values)
        return values[valueName];
      const term = /^\{([a-zA-Z]+)\}$/.exec(part)?.[1];
      if (term === undefined || !(term in glossary)) return part;
      return createElement(
        "span",
        { key: index, lang: "en" },
        glossary[term as keyof typeof glossary],
      );
    });
}

/**
 * Render a catalog message as plain text for native option elements, where
 * markup cannot carry per-term language boundaries.
 */
export function localizeTermsText(message: LocalizedMessage): string {
  const template = typeof message === "string" ? message : message.template;
  const values = typeof message === "string" ? undefined : message.values;
  return template.replace(
    /\{\{([a-zA-Z]+)\}\}|\{([a-zA-Z]+)\}/g,
    (part, valueName: string | undefined, term: string | undefined) => {
      if (valueName !== undefined) {
        const value = values?.[valueName];
        return value !== undefined ? value : part;
      }
      if (term !== undefined && term in glossary)
        return glossary[term as keyof typeof glossary];
      return part;
    },
  );
}

export type AccountProblemAction =
  "archive" | "unarchive" | "update" | "correct";

function accountFeedbackMessage(
  prefix: string,
  name: string,
  id?: string,
): LocalizedMessage {
  return id
    ? localizedValue(`${prefix} {{name}}（{account} ID {{id}}）。`, {
        id,
        name,
      })
    : localizedValue(`${prefix} {{name}}。`, { name });
}

function accountScopedMessage(
  before: string,
  after: string,
  name: string,
  id?: string,
): LocalizedMessage {
  return id
    ? localizedValue(`${before}{{name}}（{account} ID {{id}}）${after}`, {
        id,
        name,
      })
    : localizedValue(`${before}{{name}}${after}`, { name });
}

const accountProblemVerbs: Record<AccountProblemAction, string> = {
  archive: "归档",
  correct: "更正",
  unarchive: "取消归档",
  update: "更新",
};

function accountProblemMessage(
  action: AccountProblemAction,
  after: string,
  name: string,
  id?: string,
): LocalizedMessage {
  return accountScopedMessage(
    `无法${accountProblemVerbs[action]} `,
    after,
    name,
    id,
  );
}

// The first locale is a typed catalog; no provider or locale state is needed.
export const messages = {
  app: {
    loading: "正在加载应用…",
    startupFailed: "应用无法启动，请刷新页面重试。",
  },
  common: {
    returnHome: "返回 Home",
  },
  finance: {
    transactionDependencies: {
      currency: "币种",
      loading: (label: string) => `正在加载${label}…`,
      retrying: (label: string) => `正在重试加载${label}…`,
      failed: (label: string) =>
        `无法加载${label}。当前 {ledger}、筛选条件和草稿已保留，请重试。`,
      recovered: (label: string) => `${label}数据已恢复。`,
      retry: (label: string) => `重试加载${label}`,
    },
    viewMonthTransactions: "查看本月流水",
    overview: {
      currentPosition: {
        title: "当前资产与负债",
        description: "含已录入的未来 Transaction。",
        caption: "当前资产与负债，按币种",
        emptyTitle: "尚无 Account 余额",
        emptyDescription: "创建 Account 后可查看当前资产与负债。",
        goToAccounts: "前往 Accounts",
        unavailable: "当前资产与负债暂时不可用。",
      },
      monthActivity: {
        title: "月度收支",
        hint: "仅含收入与支出",
        description:
          "所选月份的收入、支出与结余；Internal Transfer 和 Balance Adjustment 不计入。",
        caption: (month: string) => `月度收支，${month}，按币种`,
        empty: "此 Ledger 尚无 Account 币种。",
        unavailable: "月度收支暂时不可用。",
      },
      columns: {
        currency: "币种",
        assets: "资产",
        liabilities: "负债",
        netPosition: "净资产",
        income: "收入",
        expense: "支出",
        net: "结余",
      },
      navigation: {
        label: "Overview 月份导航",
        previousMonth: "上个月",
        nextMonth: "下个月",
        selectedMonth: (month: string) => `所选月份 ${month}`,
      },
      calendar: {
        title: "记账日历",
        gridLabel: (month: string) => `${month}记账日历`,
        weekdays: ["周日", "周一", "周二", "周三", "周四", "周五", "周六"],
        selected: (date: string) => `已选 ${date}`,
        today: "今天",
        selectedBadge: "已选",
        count: (count: number) => `${count} 笔`,
        noTransactions: "无",
        updating: "正在更新活动",
        unavailable: "活动计数不可用",
        updatingStatus: "正在更新日历活动。",
        unavailableStatusBefore: "日历活动计数不可用。请重试 ",
        unavailableStatusAfter: "。",
        instructions:
          "使用方向键在本月内移动焦点，Home 和 End 在本周内移动，按 Enter 或空格选择日期。",
        net: (amount: string) => `净额 ${amount}`,
        currencyCount: (count: number) => `${count} 种币种`,
        shortcut: "记一笔",
        shortcutDescription: "聚焦快速记账金额，不改变所选日期和草稿。",
      },
      selectedDay: {
        title: "当日明细",
        countPrefix: (count: number) => `${count} 笔`,
        updating: "正在更新当日 Transaction 计数…",
        unavailable: "当日 Transaction 计数不可用。",
        loadingLabel: "正在加载当日 Transaction",
        errorLabel: "当日明细错误",
        error: "无法加载当日明细。请重试。",
        retry: "重试当日明细",
        emptyTitlePrefix: "此日期没有",
        emptyDescription: "可选择其他日期，或为此日期记录一笔支出或收入。",
        record: "为此日期记账",
        refreshError: "无法刷新当日明细，仍显示上次加载的结果。",
        nextPageError: "无法加载更多 Transaction。",
        loadingMore: "正在加载更多…",
        loadMore: "加载更多",
        retryMore: "重试加载更多",
        view: "查看",
        edit: "编辑",
        delete: "删除",
        viewLabel: (kind: string, id: string) =>
          `查看明细：${kind}，Transaction ID ${id}`,
        transactionId: (id: string) => `Transaction ID ${id}`,
        editLabel: (kind: string, id: string) =>
          `编辑：${kind}，Transaction ID ${id}`,
        deleteLabel: (kind: string, id: string) =>
          `删除：${kind}，Transaction ID ${id}`,
        incomeMeaning: (amount: string, account: string) =>
          `${amount} 计入 ${account}`,
        expenseMeaning: (amount: string, account: string) =>
          `${amount} 自 ${account} 支出`,
        transferMeaning: (
          sourceAmount: string,
          sourceAccount: string,
          destinationAccount: string,
          destinationAmount: string,
        ) =>
          `${sourceAmount} 从 ${sourceAccount} 转入 ${destinationAccount}（到账 ${destinationAmount}）`,
        adjustmentMeaning: (delta: string, account: string) =>
          `调整金额 ${delta}，${account}`,
        categoryAllocation: (category: string, amount: string) =>
          `Category ${category}：${amount}`,
        uncategorizedAllocation: (amount: string) => `未分类：${amount}`,
        archivedSuffix: "（已归档）",
        identitySuffix: (resource: "Account" | "Category", id: string) =>
          `（${resource} ID ${id}）`,
      },
      accountSummary: {
        titleSuffix: "余额",
        currentBalance: "当前余额",
        managePrefix: "管理",
        emptyTitle: "此 Ledger 尚无 Account",
        emptyDescription: "创建 Account 后可查看各 Account 的当前余额。",
        goToAccounts: "前往 Accounts",
        archivedOnly:
          "此 Ledger 只有已归档的 Account。余额仍会显示；新建 Account 或取消归档后可记录新 Transaction。",
        nature: {
          asset: "资产",
          liability: "负债",
        },
        status: {
          active: "启用",
          archived: "已归档",
        },
        duplicateId: (id: string) => `Account ID ${id}`,
      },
      loading: {
        label: "正在加载 Finance Overview",
        initial: "正在加载 Overview…",
        refreshing: "正在刷新 Overview…",
        errorLabel: "Finance Overview 错误",
        error: (month: string) => `无法加载 ${month} 的 Overview。请重试。`,
        errorWithCachedData: (month: string) =>
          `无法加载 ${month} 的 Overview。仍显示上次加载的数据。请重试。`,
        retry: "重试 Overview",
      },
      announcements: {
        // Product names stay unmarked in aria-labels, like other catalog labels.
        label: "Finance Overview 状态通知",
        selectedDayDeleted: "已删除 {transaction}。",
        selectedDayUpdated: "已更新 {transaction}。",
        adjustmentUpdated: "已更新 {balanceAdjustment}。",
        adjustmentRemoved: "已移除 {balanceAdjustment}。",
        transactionUnavailable: "此 {transaction} 不可用，可能已被移除。",
        internalTransferRecorded: "已记录 {internalTransfer}。",
        balanceAdjustmentRecorded: "已记录 {balanceAdjustment}。",
        balanceAdjustmentNoChange:
          "余额已与目标一致，未创建 {balanceAdjustment}。",
      },
    },
    transactions: {
      formReference: {
        unavailableSuffix: "（不可用）",
      },
      formValidation: {
        positiveAmount: "请输入大于零的普通十进制金额。",
        integerDigits: "金额的整数位数过多。",
        currencyUnavailable: "此 {account} 的金额币种不可用。",
        fractionDigits: (currency: string, minorUnit: number) =>
          minorUnit === 0
            ? `${currency} 金额不能包含小数。`
            : `${currency} 金额最多支持 ${minorUnit} 位小数。`,
        activeAccount: "请选择启用的 {account}。",
        activeCategory: "请选择启用的 {category} 或未分类。",
        validDate: "请输入有效的 {transaction} 日期。",
        trackingDate:
          "请选择不早于 {account} 跟踪起始日期的 {transaction} 日期。",
        noteLength: "备注不能超过 500 个字符。",
        fields: "请检查 {transaction} 字段后重试。",
        failed: "无法记录此 {transaction}，请重试。",
        unavailable: "{transactions} 暂时不可用，请稍后重试。",
        accountArchived: (label?: string): LocalizedMessage =>
          label
            ? localizedValue(
                "所选 {account} {{label}} 已归档。请选择其他启用的 {account}；其他输入已保留。",
                { label },
              )
            : "此 {account} 已归档。请选择其他启用的 {account}；其他输入已保留。",
        accountMissing: (label?: string): LocalizedMessage =>
          label
            ? localizedValue(
                "所选 {account} {{label}} 已不可用。请选择其他启用的 {account}；其他输入已保留。",
                { label },
              )
            : "此 {account} 已不可用。请选择其他启用的 {account}；其他输入已保留。",
        accountProtected: (label?: string): LocalizedMessage =>
          label
            ? localizedValue(
                "所选 {account} {{label}} 受关联记录保护，不能用于普通 {transaction}。请选择其他启用的 {account}；其他输入已保留。",
                { label },
              )
            : "此 {account} 受关联记录保护，不能用于普通 {transaction}。请选择其他启用的 {account}；其他输入已保留。",
        categoryArchived: (label?: string): LocalizedMessage =>
          label
            ? localizedValue(
                "所选 {category} {{label}} 已归档。请选择其他启用的 {category} 或未分类；其他输入已保留。",
                { label },
              )
            : "此 {category} 已归档。请选择其他启用的 {category} 或未分类；其他输入已保留。",
        categoryMissing: (label?: string): LocalizedMessage =>
          label
            ? localizedValue(
                "所选 {category} {{label}} 已不可用。请选择其他启用的 {category} 或未分类；其他输入已保留。",
                { label },
              )
            : "此 {category} 已不可用。请选择其他启用的 {category} 或未分类；其他输入已保留。",
      },
      internalTransfer: {
        title: "记录 {internalTransfer}",
        description:
          "在此 {ledger} 的两个不同启用 {account} 之间转移精确金额。转出 {account} 决定币种；不检查可用余额。",
        sourceAccount: "转出 {account}",
        destinationAccount: "转入 {account}",
        selectSource: "请选择转出 {account}",
        selectDestination: "请选择转入 {account}",
        selectedSource: "所选转出 {account}",
        selectedDestination: "所选转入 {account}",
        sourceDescription:
          "仅可选择有同币种转入目标的启用 {account}；转出 {account} 决定金额币种。",
        destinationDescription: (currency?: string) =>
          currency
            ? `仅列出与转出 {account} 同币种（${currency}）的其他启用 {account}。`
            : "请选择与转出 {account} 同币种的其他启用 {account}。",
        amount: "金额",
        amountCurrency: (currency?: string) =>
          currency
            ? `金额币种：${currency}，由转出 {account} 决定。`
            : "金额币种由所选转出 {account} 决定。",
        date: "{transaction} 日期",
        note: "备注",
        noteDescription: "选填，最多 500 个字符。",
        cancel: "取消",
        close: "关闭",
        record: "记录 {internalTransfer}",
        recording: "正在记录 {internalTransfer}…",
        retryAccounts: "重试 {account} 刷新",
        retryingAccounts: "正在重试 {account} 刷新…",
        refreshingAccounts: "正在刷新 {account}…",
        noPairTitle: "无法完成 {internalTransfer}",
        noPairDescription:
          "{internalTransfer} 需要两个不同的启用 {account}，且币种相同。请前往 {accounts} 新建或取消归档 {account}。",
        manageAccounts: "管理 {accounts}",
        errors: {
          sourceRequired: "请选择启用的转出 {account}。",
          destinationRequired: "请选择不同的、同币种的启用转入 {account}。",
          sourceTrackingDate:
            "请选择不早于转出 {account} 跟踪起始日期的 {transaction} 日期。",
          destinationTrackingDate:
            "请选择不早于转入 {account} 跟踪起始日期的 {transaction} 日期。",
          sourceUnavailable: (label?: string): LocalizedMessage =>
            label
              ? localizedValue(
                  "所选转出 {account} {{label}} 已不可用。请选择其他启用的转出 {account}；其他输入已保留。",
                  { label },
                )
              : "所选转出 {account} 已不可用。请选择其他启用的转出 {account}；其他输入已保留。",
          destinationUnavailable: (label?: string): LocalizedMessage =>
            label
              ? localizedValue(
                  "所选转入 {account} {{label}} 已不可用。请选择其他兼容的启用转入 {account}；其他输入已保留。",
                  { label },
                )
              : "所选转入 {account} 已不可用。请选择其他兼容的启用转入 {account}；其他输入已保留。",
          sourceCurrencyChanged: (label?: string): LocalizedMessage =>
            label
              ? localizedValue(
                  "所选转出 {account} {{label}} 的币种已改变。请重新选择有效的转出 {account}；其他输入已保留。",
                  { label },
                )
              : "所选转出 {account} 的币种已改变。请重新选择有效的转出 {account}；其他输入已保留。",
          destinationCurrencyChanged: (label?: string): LocalizedMessage =>
            label
              ? localizedValue(
                  "所选转入 {account} {{label}} 的币种已改变。请重新选择兼容的转入 {account}；其他输入已保留。",
                  { label },
                )
              : "所选转入 {account} 的币种已改变。请重新选择兼容的转入 {account}；其他输入已保留。",
          destinationIncompatible: (label?: string): LocalizedMessage =>
            label
              ? localizedValue(
                  "所选转入 {account} {{label}} 已与刷新后的转出 {account} 不兼容。请选择其他兼容的启用转入 {account}；其他输入已保留。",
                  { label },
                )
              : "所选转入 {account} 已与刷新后的转出 {account} 不兼容。请选择其他兼容的启用转入 {account}；其他输入已保留。",
          protectedAccounts:
            "所选转出或转入 {account} 受已确认的关联记录保护，无法用于 {internalTransfer}。请选择其他启用的 {account}；其他输入已保留。",
          refreshFailed:
            "无法刷新 {account}。请先重试 {account} 刷新后再提交此 {internalTransfer}。",
          refreshed:
            "{account} 数据已刷新。请检查 {internalTransfer} 内容后重试。",
          failed: "无法记录 {internalTransfer}，请重试。",
        },
      },
      balanceAdjustment: {
        shared: {
          accountNature: "{account} 性质",
          asset: "资产",
          liability: "负债",
          note: "备注",
          noteDescription: "选填，最多 500 个字符。",
          cancel: "取消",
          close: "关闭",
          retry: "重试",
          accountCurrencyDriftTitle: "{account} 币种已变化",
          accountCurrencyDriftDescription: (
            previous: string,
            current: string,
          ): LocalizedMessage =>
            localizedValue(
              "所选 {account} 的币种已从 {{previous}} 变为 {{current}}。旧目标金额已清空；请确认刷新后的币种，再重新输入目标余额。",
              { previous, current },
            ),
          confirmAccountCurrency: "确认刷新后的 {account} 币种",
          contextCurrencyMismatchTitle: "推导余额币种不一致",
          contextCurrencyMismatchDescription:
            "刷新后的推导余额币种与所选 {account} 币种不一致。旧目标金额已清空；请重新选择 {account} 或重试上下文刷新。",
        },
        create: {
          title: "记录 {balanceAdjustment}",
          description:
            "查看所选日期由后端计算的 {account} 余额与 {account} 性质，再填写该日结束时已知的实际目标余额。",
          account: "{account}",
          selectAccount: "请选择 {account}",
          selectedAccount: "所选 {account}",
          accountDescription:
            "仅可调整启用的 {account}；目标余额币种由所选 {account} 决定。",
          date: "{transaction} 日期",
          dateDescription:
            "目标余额指该日期结束时已知的实际 {account} 余额，不表示日内先后顺序。",
          loadingLabel: "正在加载 {balanceAdjustment} 上下文",
          loading: "正在加载 {account} 上下文…",
          refreshingLabel: "正在刷新 {balanceAdjustment} 上下文",
          refreshing: "正在刷新 {account} 上下文…",
          contextRefreshFailedTitle: "后端上下文刷新失败",
          contextRefreshFailedDescription:
            "无法加载刷新后的 {account} 上下文。请先重试刷新，再提交此目标余额。",
          retryContextRefresh: "重试上下文刷新",
          contextLoadFailedTitle: "无法加载调整上下文",
          contextLoadFailedDescription:
            "请先刷新后端确认的 {account} 上下文，再填写目标余额。",
          retryContext: "重试上下文",
          retryingContext: "正在重试上下文…",
          target: "目标余额",
          targetDescription: (currency?: string) =>
            currency
              ? `以 ${currency} 表示的该日结束时已知实际 {account} 余额。此目标仅用于本次调整，不会作为余额保存。`
              : "加载后端确认的上下文后可用。",
          correctionDelta: "调整金额",
          derivedBalance: "推导比较余额",
          accountRefreshFailedTitle: "无法刷新 {account}",
          accountRefreshFailedDescription:
            "请先重试 {account} 刷新，再提交此目标余额。所选 {account}、目标余额和备注已保留。",
          retryAccountRefresh: "重试 {account} 刷新",
          retryAccountRefreshText: "正在重试 {account} 刷新…",
          retainedTitle: "已保留原始调整",
          outcomeUnknownTitle: "{balanceAdjustment} 结果未知",
          submissionTitle: "{balanceAdjustment} 提交",
          outcomeConfirmed:
            "结果已确认。请关闭此对话框以刷新当前 Finance 资源；不要重试此创建。",
          outcomePending:
            "请关闭此对话框，在 Finance 恢复中查询或重试原始提交。其 {account}、日期、目标余额以及预期余额和性质均保持不变。",
          startAnother: "另行新建一笔调整",
          record: "记录 {balanceAdjustment}",
          recording: "正在记录 {balanceAdjustment}…",
        },
        edit: {
          title: "编辑 {balanceAdjustment}",
          description:
            "查看不含此 {balanceAdjustment} 的余额与 {account} 性质，再填写该日结束时已知的实际目标余额。",
          loadingDescription:
            "正在加载当前 {balanceAdjustment}，随后可进行编辑。",
          replacementPending:
            "正在替换此 {balanceAdjustment}，请等待完成后再编辑。",
          refreshing: "正在刷新替换后的 {balanceAdjustment}。",
          loadError: "无法加载此 {balanceAdjustment}，请重试。",
          mismatch: "响应与此 {balanceAdjustment} 不匹配。请重新加载其明细。",
          selectedAccount: "所选 {account}",
          accountDescription: (archived: boolean) =>
            `原有已归档的 {account} 可保留在原角色中；其他选择必须是启用的 {account}。${archived ? " 所选 {account} 已归档。" : ""}`,
          date: "{transaction} 日期",
          dateDescription:
            "目标余额指该日期结束时已知的实际 {account} 余额，不表示日内先后顺序。",
          loadingContextLabel: "正在加载 {balanceAdjustment} 上下文",
          contextLoadFailedTitle: "无法加载调整上下文",
          contextLoadFailedDescription:
            "请先重试再保存。缓存的上下文不能用于替换。",
          unavailableAccountDescription: (archived: boolean) =>
            `所选 {account} 不可用。请选择启用的 {account}${archived ? "，或保留此 {balanceAdjustment} 原有的已归档 {account}" : ""}。`,
          retryContext: "重试上下文",
          retryingContext: "正在重试上下文…",
          refreshingContext: "正在刷新 {balanceAdjustment} 上下文…",
          contextRefreshFailedTitle: "调整上下文刷新失败",
          contextRefreshFailedDescription:
            "请先重试刷新，再检查并提交此目标余额。",
          retryContextRefresh: "重试上下文刷新",
          derivedBalanceExcluding: "不含此 {balanceAdjustment} 的推导比较余额",
          target: "目标余额",
          targetDescription: (currency?: string) =>
            currency
              ? `以 ${currency} 表示的该日结束时已知实际 {account} 余额。此目标仅用于本次流程，不会作为余额保存。`
              : "加载后端确认的上下文后可用。",
          correctionDeltaPreview: "调整金额预览",
          save: "保存调整",
          saving: "正在保存调整…",
        },
        validation: {
          activeAccount: "请选择启用的 {account}。",
          anotherActiveAccount: "请选择其他启用的 {account}。",
          accountUnavailable:
            "所选 {account} 不可用。请选择其他启用的 {account}；目标余额和备注已保留。",
          accountArchived: (label?: string): LocalizedMessage =>
            label
              ? localizedValue(
                  "所选 {account} {{label}} 已归档。请选择其他启用的 {account}；目标余额和备注已保留。",
                  { label },
                )
              : "此 {account} 已归档。请选择其他启用的 {account}；目标余额和备注已保留。",
          accountMissing: (label?: string): LocalizedMessage =>
            label
              ? localizedValue(
                  "所选 {account} {{label}} 已不可用。请选择其他启用的 {account}；目标余额和备注已保留。",
                  { label },
                )
              : "此 {account} 已不可用。请选择其他启用的 {account}；目标余额和备注已保留。",
          accountCurrencyChanged: (label?: string): LocalizedMessage =>
            label
              ? localizedValue(
                  "所选 {account} {{label}} 的币种已变化。旧目标金额已清空；请确认刷新后的币种或重新选择 {account}。",
                  { label },
                )
              : "所选 {account} 的币种已变化。旧目标金额已清空；请确认刷新后的币种或重新选择 {account}。",
          validDate: "请输入有效的 {transaction} 日期。",
          trackingDate:
            "请选择不早于 {account} 跟踪起始日期的 {transaction} 日期。",
          targetFormat: "请输入带符号或不带符号的普通十进制目标余额。",
          targetIntegerDigits: "目标余额的整数位数过多。",
          targetCurrencyUnavailable:
            "此 {account} 上下文的目标余额币种不可用。",
          targetFractionDigits: (currency: string, minorUnit: number) =>
            minorUnit === 0
              ? `${currency} 余额不能包含小数位。`
              : `${currency} 余额最多支持 ${minorUnit} 位小数。`,
          noteLength: "备注不能超过 500 个字符。",
          freshContextRequired: "请先加载最新的调整上下文，再记录此目标余额。",
        },
        conflicts: {
          balanceTitle: "{account} 余额已变化",
          natureTitle: "{account} 性质已变化",
          derivedBalanceChanged: (
            previous: string,
            current: string,
          ): LocalizedMessage =>
            localizedValue("推导比较余额已从 {{previous}} 变为 {{current}}。", {
              previous,
              current,
            }),
          natureChanged: (
            previous: string,
            current: string,
          ): LocalizedMessage =>
            localizedValue("{account} 性质已从{{previous}}变为{{current}}。", {
              previous,
              current,
            }),
          reviewGuidance:
            "请检查刷新后的上下文。所选 {account}、目标余额和备注均已保留；仅当目标仍然正确时再明确提交。",
        },
        problems: {
          unavailable: "{balanceAdjustment} 暂时不可用，请稍后重试。",
          validation: "请检查 {balanceAdjustment} 字段后重试。",
          createFailed: "无法记录此 {balanceAdjustment}，请重试。",
          replaceFailed: "无法替换此 {balanceAdjustment}，请重试。",
          uncertain:
            "替换可能已成功，但无法验证结果。请先重新加载此 {transaction} 明细，再决定是否编辑。",
          accountArchived:
            "所选 {account} 已归档。只能保留原有的已归档 {account}，或选择启用的 {account}。",
          accountMissing: "所选 {account} 不可用。请选择启用的 {account}。",
        },
      },
      recording: {
        actionsLabel: "{transaction} 历史操作",
        trigger: "记录 {transaction}",
        noAccountGuidance:
          "此 {ledger} 尚无 {account}。请先新建 {account}，再记录 {transaction}。",
        archivedOnlyGuidance:
          "此 {ledger} 只有已归档的 {account}。请取消归档或新建 {account}，再记录 {transaction}。",
        transferUnavailableGuidance:
          "{internalTransfer} 需要两个不同的启用 {account}，且币种相同。",
        manageAccounts: "管理 {accounts}",
        create: {
          title: (kind: "expense" | "income") =>
            `记录${kind === "expense" ? "支出" : "收入"}`,
          description: (kind: "expense" | "income") =>
            `在此 {ledger} 中记录一笔完整的${kind === "expense" ? "支出" : "收入"}。所选 {account} 决定币种，{transaction} 日期可以晚于今天。`,
          amount: "金额",
          date: "{transaction} 日期",
          note: "备注",
          optional: "选填",
          selectAccount: "请选择 {account}",
          selectedAccount: "所选 {account}",
          selectedCategory: "所选 {category}",
          uncategorized: "未分类",
          amountCurrency: (currency: string) =>
            `金额币种：${currency}，由所选 {account} 决定。`,
          selectCurrencyAccount: "请选择 {account} 以确定币种。",
          accountDescription:
            "仅可选择启用的 {account}。所选 {account} 决定金额币种。",
          categoryDescription: "{category} 可选；未分类即可完成分配。",
          cancel: "取消",
          close: "关闭",
        },
      },
      edit: {
        loadingTitle: "编辑 {transaction}",
        title: (kind: "expense" | "income" | "internalTransfer") =>
          kind === "expense"
            ? "编辑支出"
            : kind === "income"
              ? "编辑收入"
              : "编辑 {internalTransfer}",
        description:
          "此 {transaction} 的类型固定，不能更改。请完整填写替换内容；原有已归档的引用只能保留在原角色中。",
        loadingDescription: "正在加载当前 {transaction}，随后可进行编辑。",
        replacementPending: "正在替换此 {transaction}，请等待完成后再编辑。",
        refreshing: "正在刷新此前替换后的 {transaction}。",
        loadError: "无法加载 {transaction}，请重试。",
        adjustmentWorkflow: "{balanceAdjustment} 编辑使用其专用流程。",
        retry: "重试",
        cancel: "取消",
        close: "关闭",
        save: "保存更改",
        saving: "正在保存…",
        amount: "金额",
        account: "{account}",
        sourceAccount: "转出 {account}",
        destinationAccount: "转入 {account}",
        category: "{category}",
        date: "{transaction} 日期",
        note: "备注",
        selectAccount: "请选择 {account}",
        selectedAccount: "所选 {account}",
        selectedCategory: "所选 {category}",
        uncategorized: "未分类",
        amountCurrency: (currency: string | undefined) =>
          currency ? `金额币种：${currency}。` : "金额币种：请选择 {account}。",
        accountDescription: (archived: boolean) =>
          `原有已归档的 {account} 可保留在此角色中；其他选择必须是已启用的 {account}。${archived ? " 所选 {account} 已归档。" : ""}`,
        categoryDescription: (archived: boolean) =>
          `原有已归档的 {category} 可保留；其他选择必须是已启用的 {category} 或未分类。${archived ? " 所选 {category} 已归档。" : ""}`,
        errors: {
          replacementInProgress:
            "正在替换此 {transaction}。请等待完成后再编辑。",
          referencesRefreshFailed: "无法刷新引用数据。请先重试再保存。",
          accountCurrencyChanged:
            "所选 {account} 的币种已改变。请重新选择后再保存。",
          accountNotSelectable: "请选择原有 {account} 或已启用的 {account}。",
          categoryNotSelectable:
            "请选择原有 {category}、已启用的 {category} 或未分类。",
          sourceCurrencyChanged:
            "转出 {account} 的币种已改变。请重新选择后再保存。",
          destinationCurrencyChanged:
            "转入 {account} 的币种已改变。请重新选择后再保存。",
          sourceNotSelectable:
            "请选择原有转出 {account} 或已启用的 {account}。",
          destinationNotSelectable: "请选择不同的原有或启用转入 {account}。",
          destinationCurrencyMismatch:
            "请选择与转出 {account} 币种相同的转入 {account}。",
          checkAmountCurrency: "请根据所选 {account} 的币种检查金额。",
          reviewReferences: "请检查所选引用后重试。",
          kindImmutable:
            "{transaction} 类型已改变或不能在此编辑。请重新加载 {transaction} 明细。",
          protected:
            "此 {transaction} 受已确认的关联记录保护，无法编辑。取消即可保持原记录不变。",
          accountArchived:
            "所选 {account} 已归档。请选择已启用的 {account}，或保留此 {transaction} 原有的 {account}。",
          accountMissing: "所选 {account} 已不可用。请选择其他 {account}。",
          categoryArchived:
            "所选 {category} 已归档。请选择已启用的 {category}，或保留此 {transaction} 原有的 {category}。",
          categoryMissing:
            "所选 {category} 已不可用。请选择其他 {category} 或未分类。",
          sourceAccountArchived:
            "所选转出 {account} 已归档，无法保存此替换。请重新选择原有转出 {account} 或已启用的 {account} 后重试；当前草稿已保留。",
          sourceAccountMissing:
            "所选转出 {account} 已不可用，无法保存此替换。请重新选择原有转出 {account} 或已启用的 {account} 后重试；当前草稿已保留。",
          destinationAccountArchived:
            "所选转入 {account} 已归档，无法保存此替换。请重新选择不同的原有或启用转入 {account} 后重试；当前草稿已保留。",
          destinationAccountMissing:
            "所选转入 {account} 已不可用，无法保存此替换。请重新选择不同的原有或启用转入 {account} 后重试；当前草稿已保留。",
          transferAccountArchived:
            "转出或转入 {account} 已归档，无法保存此替换。请重新选择各 {account} 后重试；当前草稿已保留。",
          transferAccountMissing:
            "转出或转入 {account} 已不可用，无法保存此替换。请重新选择各 {account} 后重试；当前草稿已保留。",
          transferProtected:
            "此 {internalTransfer} 或其转出/转入 {account} 受已确认的关联记录保护，无法替换。取消即可保持原记录不变。",
          validation: "请检查 {transaction} 字段后重试。",
          replaceFailed: "无法替换此 {transaction}，请重试。",
          uncertain:
            "替换可能已成功，但无法验证结果。请先重新加载 {transaction} 明细，再决定是否编辑。",
        },
      },
      filters: {
        formLabel: "筛选 {transaction}",
        from: "起始日期",
        to: "结束日期",
        kind: "类型",
        allAccounts: "全部 {account}",
        allKinds: "全部类型",
        allCategories: "全部 {category}",
        uncategorized: "未分类",
        apply: "应用",
        clear: "清除",
        draftHint: "筛选修改尚未应用，结果仍对应已应用的筛选。",
        invalidRange: "起始日期不能晚于结束日期。",
        appliedLabel: "已应用筛选",
        noApplied: "全部 {transaction}，按后端顺序显示。",
        rangeFrom: (date: string) => `从 ${date}`,
        rangeTo: (date: string) => `至 ${date}`,
        loadingAccount: (id: string) =>
          `正在加载所选 {account}（{account} ID ${id}）`,
        unavailableAccount: (id: string) =>
          `所选 {account} 不可用（{account} ID ${id}）`,
        loadingCategory: (id: string) =>
          `正在加载所选 {category}（{category} ID ${id}）`,
        unavailableCategory: (id: string) =>
          `所选 {category} 不可用（{category} ID ${id}）`,
      },
      history: {
        tableLabel: "{transaction} 流水",
        tableCaption: "按后端返回顺序显示。",
        columns: {
          date: "日期",
          kind: "类型",
          account: "{account}",
          category: "{category}",
          note: "备注",
          amount: "金额",
          actions: "操作",
        },
        loaded: (count: number) => `已加载 ${count} 笔`,
        loading: "正在加载 {transaction} 流水",
        initialError: "无法加载 {transaction} 流水，请重试。",
        retry: "重试",
        appendError: "无法加载更多 {transaction}。已加载的结果仍保留。",
        retryMore: "重试加载更多",
        loadingMore: "正在加载更多…",
        loadMore: "加载更多",
        appended: (added: number, loaded: number) =>
          `新增 ${added} 笔，已加载 ${loaded} 笔。`,
        emptyTitle: "尚无 {transaction}",
        emptyDescription: "此 {ledger} 记录的 {finance} 活动会显示在这里。",
        noMatchTitle: "没有匹配的 {transaction}",
        noMatchDescription: "没有 {transaction} 符合全部已应用的筛选条件。",
        clearFilters: "清除筛选",
        uncategorized: "未分类",
        notApplicable: "不适用",
        noNote: "无备注",
        notePrefix: "备注：",
        categoryPrefix: "{category}：",
        transactionIdLabel: "Transaction ID",
        view: "查看",
        viewContextPrefix: "明细：",
        more: "更多操作",
        edit: "编辑",
        delete: "删除",
        incomeAccountRole: "计入",
        expenseAccountRole: "自",
        transferSourceAccountRole: "转出",
        transferDestinationAccountRole: "转入",
        transferDestinationAmount: (amount: string) => `转入 ${amount}`,
        rowLabel: (kind: string, date: string, id: string) =>
          `${kind}，${date}，Transaction ID ${id}`,
        archivedSuffix: "（已归档）",
        activeSuffix: "（启用）",
        identitySuffix: (resource: "Account" | "Category", id: string) =>
          `（${resource} ID ${id}）`,
        updated: (kind: string) => `已更新${kind}。`,
        removed: (kind: string) => `已移除${kind}。`,
        deleted: (kind: string, spaced = false) =>
          `已删除${spaced ? " " : ""}${kind}。`,
        unavailable: "此 {transaction} 不可用，可能已被移除。",
      },
      detail: {
        title: "{transaction} 明细",
        loadingLabel: "正在加载 {transaction} 明细",
        loading: "正在加载 {transaction} 明细…",
        error: "无法加载 {transaction} 明细，请重试。",
        retry: "重试",
        unavailableTitle: "{transaction} 不可用",
        unavailableDescription:
          "此 {transaction} 在所选 {ledger} 中不可用，或已被移除。",
        replacementPending: "正在替换 {balanceAdjustment}…",
        backToOverview: "返回 {overview}",
        backToTransactions: "返回 {transactions}",
        goToTransactions: "前往 {transactions}",
        date: "日期",
        kind: "类型",
        account: "{account}",
        category: "{category}",
        note: "备注",
        noNote: "无备注",
        transactionId: "{transaction} ID",
        amount: "金额",
        sourceAmount: "转出金额",
        correctionDelta: "调整金额",
        intoAccount: "计入",
        fromAccount: "自",
        sourceAccount: "转出",
        destinationAccount: "转入",
        adjustmentSemantics:
          "此带符号的调整会改变 {account} 余额，不保存目标余额。",
        uncategorized: "未分类",
        notApplicable: "不适用",
        edit: "编辑",
        delete: "删除",
        editLabel: (kind: string, id: string) =>
          `编辑：${kind}，Transaction ID ${id}`,
        deleteLabel: (kind: string, id: string) =>
          `删除：${kind}，Transaction ID ${id}`,
        updated: (kind: string) => `已更新${kind}。`,
        removed: (kind: string) => `已移除${kind}。`,
        deleted: "已删除 {transaction}。",
        completionLabel: "删除结果",
        unavailableAnnouncement: "此 {transaction} 不可用，可能已被移除。",
      },
      delete: {
        title: "删除 {transaction}？",
        amount: "金额",
        sourceAmount: "转出金额",
        destinationAmount: "转入金额",
        correctionDelta: "调整金额",
        date: "日期",
        kind: "类型",
        account: "{account}",
        sourceAccount: "转出 {account}",
        destinationAccount: "转入 {account}",
        intoAccount: "计入",
        fromAccount: "自",
        transactionId: "{transaction} ID",
        impact: "删除会立即改变相关 {account} 余额与统计，且无法撤销或恢复。",
        cancel: "取消",
        confirm: "删除 {transaction}",
        deleting: "正在删除…",
        protected:
          "此 {transaction} 受已确认的关联记录保护，无法删除。取消即可保持原记录不变。",
        failed: "无法删除此 {transaction}，请重试。",
      },
    },
    accounts: {
      // Stable contextual identity: the full Account ID is included only when
      // the name alone is ambiguous, so labels never depend on row order.
      identity: (name: string, id: string): LocalizedMessage =>
        localizedValue("{{name}}（{account} ID {{id}}）", { id, name }),
      identityId: (id: string): LocalizedMessage =>
        localizedValue("{account} ID {{id}}", { id }),
      ledgerAccounts: (ledgerName: string): LocalizedMessage =>
        localizedValue("{{name}} {ledger} 中的 {accounts}", {
          name: ledgerName,
        }),
      create: "新建 {account}",
      loading: {
        label: "正在加载 {accounts}",
        text: "正在加载 {accounts}…",
      },
      loadError: "无法加载 {accounts}，请重试。",
      retry: "重试",
      unavailable: {
        title: "{account} 变更暂不可用",
        description: "没有可用于新建或编辑 {account} 的受支持币种。",
      },
      empty: {
        title: "尚无 {account}",
        description: "创建 {account} 后即可开始跟踪此 {ledger} 中的头寸。",
      },
      noActive: {
        title: "没有启用的 {account}",
        description: "已归档头寸仍属于此 {ledger}。",
      },
      lifecycle: {
        active: "启用的 {account}",
        archived: "已归档的 {account}",
      },
      nature: {
        asset: "资产",
        liability: "负债",
      },
      columns: {
        account: "{account}",
        currentBalance: "当前余额",
        openingBalance: "期初余额",
        trackingStart: "跟踪起始日期",
        status: "状态",
        actions: "操作",
      },
      details: {
        currentBalance: "当前余额",
        openingBalance: "期初余额",
        trackingStart: "跟踪起始日期",
        status: "状态",
        active: "启用",
        archived: "已归档",
      },
      actions: {
        edit: "编辑",
        editFor: (label: string): LocalizedMessage =>
          localizedValue("编辑 {{label}}", { label }),
        actionsFor: (label: string): LocalizedMessage =>
          localizedValue("{account} 操作：{{label}}", { label }),
        menuLabel: "{account} 操作",
        correct: "更正 {account} 性质或币种",
        correctFor: (label: string): LocalizedMessage =>
          localizedValue("更正 {account} 性质或币种：{{label}}", { label }),
        viewTransactions: "查看 {transactions}",
        viewTransactionsFor: (label: string): LocalizedMessage =>
          localizedValue("查看 {transactions}：{{label}}", { label }),
        archive: "归档 {account}",
        archiveFor: (label: string): LocalizedMessage =>
          localizedValue("归档 {account}：{{label}}", { label }),
        unarchive: "取消归档 {account}",
        unarchiveFor: (label: string): LocalizedMessage =>
          localizedValue("取消归档 {account}：{{label}}", { label }),
      },
      feedback: {
        archived: (name: string, id?: string): LocalizedMessage =>
          accountFeedbackMessage("已归档", name, id),
        unarchived: (name: string, id?: string): LocalizedMessage =>
          accountFeedbackMessage("已取消归档", name, id),
        created: (name: string, id?: string): LocalizedMessage =>
          accountFeedbackMessage("已创建", name, id),
        updated: (name: string, id?: string): LocalizedMessage =>
          accountFeedbackMessage("已更新", name, id),
        corrected: (name: string, id?: string): LocalizedMessage =>
          accountFeedbackMessage("已更正", name, id),
      },
      fields: {
        name: "{account} 名称",
        nature: "性质",
        currency: "币种",
        currentBalance: "当前余额",
        openingBalance: "期初余额",
        trackingStartDate: "跟踪起始日期",
        asset: "资产",
        liability: "负债",
        openingBalanceHint: (currency: string): LocalizedMessage =>
          localizedValue("以 {{currency}} 计的精确金额。", { currency }),
      },
      close: "关闭",
      cancel: "取消",
      validation: {
        nameRequired: "请输入 {account} 名称。",
        nameTooLong: "{account} 名称不能超过 100 个字符。",
        decimal: "请输入普通十进制金额。",
        fractionZero: (currency: string): LocalizedMessage =>
          localizedValue("{{currency}} 金额不能包含小数。", { currency }),
        fractionMax: (currency: string, digits: number): LocalizedMessage =>
          localizedValue("{{currency}} 金额最多支持 {{digits}} 位小数。", {
            currency,
            digits: String(digits),
          }),
        trackingDate: "请输入有效的跟踪起始日期。",
      },
      createDialog: {
        title: "新建 {account}",
        description: "在当前 {ledger} 中添加一个头寸。创建前可编辑所有值。",
        submit: "新建 {account}",
        submitting: "正在创建…",
        startAnother: "另建一个 {account}",
        rejected: "无法创建此 {account}：命令被拒绝。请检查草稿后再新建提交。",
        notAdmitted: "此 {account} 的创建未被接收。请修正草稿后新建提交。",
        unknown:
          "此 {account} 的创建结果未知。请检查结果或重试原始提交，不要再次提交草稿。",
        refreshFailed:
          "已确认创建此 {account}，但无法刷新 {accounts} 列表。请重试刷新，不要再次创建。",
        failed:
          "无法准备此 {account} 的创建，未发送任何请求。请重新加载恢复记录后重试。",
      },
      editDialog: {
        title: (name: string, shortId?: string): LocalizedMessage =>
          shortId
            ? localizedValue("编辑 {{name}}（{account} ID {{shortId}}）", {
                name,
                shortId,
              })
            : localizedValue("编辑 {{name}}", { name }),
        description: (name?: string, id?: string): LocalizedMessage =>
          name && id
            ? localizedValue(
                "当前 {account}：{{name}}（{account} ID {{id}}）。更改常规 {account} 信息，不改变其财务语义。",
                { id, name },
              )
            : "更改常规 {account} 信息，不改变其财务语义。",
        submit: "保存更改",
        submitting: "正在保存…",
      },
      archiveDialog: {
        title: (name: string, id?: string): LocalizedMessage =>
          accountScopedMessage("归档 ", "？", name, id),
        description: (name: string, id?: string): LocalizedMessage =>
          accountScopedMessage(
            "目标 {account}：",
            "。归档不会删除此 {account}，会保留其历史 {transactions}，仍计入当前财务状况的计算，并会将其排除在普通新建 {transaction} 的引用之外。",
            name,
            id,
          ),
        confirm: "归档 {account}",
        confirming: "正在归档…",
      },
      correctDialog: {
        title: "更正 {account} 性质或币种",
        description: (name: string, id?: string): LocalizedMessage =>
          accountScopedMessage(
            "目标 {account}：",
            "。请单独更正其语义分类，不影响常规 {account} 编辑。",
            name,
            id,
          ),
        eligibility:
          "仅当 {account} 的期初余额为零且不存在 {finance} {transaction} 历史时，才允许更正。最终是否可更正由后端决定。",
        denomination:
          "对于零头寸，币种更正只改变其计价币种；这不属于外汇兑换或换算。",
        currentNature: "当前性质",
        currentCurrency: "当前币种",
        newNature: "新性质",
        newCurrency: "新币种",
        apply: "应用更正",
        applying: "正在应用…",
        returnToAccounts: "返回 Accounts",
      },
      problems: {
        trackingStartDate: (name: string, id?: string): LocalizedMessage =>
          accountScopedMessage(
            "请为 ",
            " 选择不晚于最早 {transaction} 的跟踪起始日期。",
            name,
            id,
          ),
        failed: (
          action: AccountProblemAction,
          name: string,
          id?: string,
        ): LocalizedMessage =>
          accountProblemMessage(action, "，请重试。", name, id),
        validation: (
          action: AccountProblemAction,
          name: string,
          id?: string,
        ): LocalizedMessage =>
          accountProblemMessage(
            action,
            "：请检查 {account} 字段后重试。",
            name,
            id,
          ),
        notFound: (
          action: AccountProblemAction,
          name: string,
          id?: string,
        ): LocalizedMessage =>
          accountProblemMessage(
            action,
            "：此 {account} 已不可用。请刷新列表后重试。",
            name,
            id,
          ),
        semanticsLocked: (
          action: AccountProblemAction,
          name: string,
          id?: string,
        ): LocalizedMessage =>
          accountProblemMessage(
            action,
            "：已确立的财务头寸或 {transaction} 历史记录不允许重新解释。你尝试提交的值已保留。",
            name,
            id,
          ),
        unavailable: (
          action: AccountProblemAction,
          name: string,
          id?: string,
        ): LocalizedMessage =>
          accountProblemMessage(
            action,
            "：{accounts} 暂时不可用，请稍后重试。",
            name,
            id,
          ),
      },
    },
    quickEntry: {
      title: "快速记账",
      kind: "记账类型",
      expense: "支出",
      income: "收入",
      effectiveDate: "本次 Transaction 日期：",
      // The visible prefix stays short for the compact desktop workspace; the
      // full effectiveDate label remains associated with the controls.
      dateLabel: "日期：",
      amount: "金额",
      amountCurrency: (currency: string) =>
        `金额币种：${currency}，由所选 Account 决定。`,
      selectCurrencyAccount: "请选择 Account 以确定币种。",
      selectAccount: "请选择 Account",
      selectedAccount: "所选 Account",
      selectedCategory: "所选 Category",
      unavailable: (label: string) => `${label}（不可用）`,
      referencesGuidance: "启用 Account 提供币种；Category 可选，未分类即可。",
      uncategorized: "未分类",
      note: "备注",
      optional: "选填",
      record: (kind: "expense" | "income") =>
        kind === "expense" ? "记录支出" : "记录收入",
      recording: (kind: "expense" | "income") =>
        kind === "expense" ? "正在记录支出…" : "正在记录收入…",
      recorded: (kind: "expense" | "income") =>
        kind === "expense" ? "已记录支出。" : "已记录收入。",
      startAnother: "另建一笔 Transaction",
      otherActions: "其他 Transaction 操作",
      transferGuidance:
        "Internal Transfer 需要两个不同的启用 Account，且币种相同。",
      manageTransferAccounts: "管理用于 Internal Transfer 的 Accounts",
      needsAccount: "快速记账需要启用的 Account。",
      manageAccounts: "新建或取消归档 Account",
      noActiveAccount:
        "没有可用的启用 Account。草稿已保留，请先新建或取消归档 Account 再记录。",
      loadingReferences: "正在加载快速记账所需数据…",
      referencesFailed: "无法加载快速记账所需数据，请重试。",
      refreshingReferences: "正在刷新快速记账所需数据…",
      referenceRefreshFailed: "无法刷新快速记账所需数据。草稿已保留。",
      retryReferences: "重试加载快速记账数据",
      categoryIdentity: (name: string, id: string) =>
        `${name}，Category 标识 ${id}`,
      validation: {
        positiveAmount: "请输入大于零的普通十进制金额。",
        integerDigits: "金额的整数位数过多。",
        currencyUnavailable: "此 Account 的金额币种不可用。",
        fractionDigits: (currency: string, minorUnit: number) =>
          minorUnit === 0
            ? `${currency} 金额不能包含小数。`
            : `${currency} 金额最多支持 ${minorUnit} 位小数。`,
        activeAccount: "请选择启用的 Account。",
        activeCategory: "请选择启用的 Category 或未分类。",
        validDate: "请输入有效的 Transaction 日期。",
        trackingDate: "请选择不早于 Account 跟踪起始日期的 Transaction 日期。",
        noteLength: "备注不能超过 500 个字符。",
        fields: "请检查 Transaction 字段后重试。",
        failed: "无法记录此 Transaction，请重试。",
        unavailable: "Transactions 暂时不可用，请稍后重试。",
        accountArchived: (label?: string) =>
          `${label ? `所选 Account（${label}）` : "此 Account"}已归档。请选择其他启用的 Account；其他输入已保留。`,
        accountMissing: (label?: string) =>
          `${label ? `所选 Account（${label}）` : "此 Account"}已不可用。请选择其他启用的 Account；其他输入已保留。`,
        accountProtected: (label?: string) =>
          `${label ? `所选 Account（${label}）` : "此 Account"}受关联记录保护，不能用于普通 Transaction。请选择其他启用的 Account；其他输入已保留。`,
        categoryArchived: (label?: string) =>
          `${label ? `所选 Category（${label}）` : "此 Category"}已归档。请选择其他启用的 Category 或未分类；其他输入已保留。`,
        categoryMissing: (label?: string) =>
          `${label ? `所选 Category（${label}）` : "此 Category"}已不可用。请选择其他启用的 Category 或未分类；其他输入已保留。`,
      },
      recovery: {
        heading: "{finance} 提交记录",
        userUnavailable:
          "当前用户不可用或正在加载。{finance} 创建与恢复需要启用的用户。",
        storageTitle: "浏览器恢复不可用",
        reload: "重新加载恢复记录",
        notAdmitted: "命令未被接收",
        created: "{transaction} 已创建",
        rejected: "{transaction} 创建被拒绝",
        unknown: "{transaction} 结果未知",
        description: (
          kind: "expense" | "income",
          amount: string,
          currency: string,
          date: string,
        ) =>
          `${kind === "expense" ? "支出" : "收入"} ${amount} ${currency} · ${date}`,
        internalTransferDescription: (
          amount: string,
          currency: string,
          date: string,
        ) => `{internalTransfer} ${amount} ${currency} · ${date}`,
        balanceAdjustmentDescription: (
          amount: string,
          currency: string,
          date: string,
        ) => `目标余额 ${amount} ${currency} · ${date}`,
        adjustmentCreated: "{balanceAdjustment} 已创建",
        adjustmentNoChange: "{balanceAdjustment} 无需变更",
        adjustmentRejected: "{balanceAdjustment} 创建被拒绝",
        adjustmentUnknown: "{balanceAdjustment} 结果未知",
        adjustmentRetained:
          "原始命令已保存在此浏览器中。查询结果不会创建 {balanceAdjustment}。",
        adjustmentRejectedGuidance:
          "{balanceAdjustment} 命令被拒绝。请检查当前 {account} 上下文后再新建提交。",
        adjustmentUnknownGuidance:
          "{balanceAdjustment} 结果未知。请查询结果或重试原始提交，不要再次提交草稿。",
        adjustmentRefresh: "刷新 Finance 资源",
        adjustmentConfirmed:
          "{balanceAdjustment} 创建已确认。请在 {transactions} 查看其当前状态。",
        adjustmentUnavailable:
          "{balanceAdjustment} 创建已确认。此 {transaction} 当前不可用；不会重新创建。",
        adjustmentNoChangeConfirmed:
          "原始余额已与目标一致。未创建 {transaction}。后续余额变化不会改变此结果。",
        adjustmentRefreshFailed:
          "{balanceAdjustment} 结果已确认。当前 Finance 资源无法刷新。请重试资源刷新；不要再次提交。",
        adjustmentDetails: (
          accountId: string,
          amount: string,
          currency: string,
          nature: string,
        ): LocalizedMessage =>
          localizedValue(
            "原始 {account}：{{accountId}}；预期余额：{{amount}} {{currency}}；预期性质：{{nature}}。",
            { accountId, amount, currency, nature },
          ),
        titleDescription: (title: string, description: string) =>
          `${title}: ${description}`,
        saved: "结果已保存。确认结果后可移除此浏览器恢复记录。",
        retained:
          "原始命令已保存在此浏览器中。查询结果不会创建 {transaction}。",
        originalLedger: (name: string): LocalizedMessage =>
          localizedValue("原始 {ledger}：{{name}}", { name }),
        check: "查询结果",
        retry: "重试原始提交",
        open: "打开 {transactions}",
        refresh: "刷新 {transaction} 列表",
        acknowledge: "确认结果",
        rejectedGuidance:
          "{transaction} 命令被拒绝。请检查草稿；修改内容后需要新建提交。",
        notAdmittedGuidance: "此命令未被接收。请修正草稿后新建提交。",
        unknownGuidance:
          "{transaction} 结果未知。请查询结果或重试原始提交，不要再次提交草稿。",
        confirmed:
          "已确认 {transaction} 创建成功。可在 {transactions} 查看当前状态。",
        resourceUnavailable:
          "已确认 {transaction} 创建成功。此 {transaction} 当前不可用，不会重新创建。",
        refreshFailed:
          "已确认 {transaction} 创建成功。无法刷新 {transaction} 列表，请重试刷新，不要再次创建。",
        conflict:
          "提交标识与另一命令冲突，恢复已阻止。请勿重试或创建替代提交。",
        update: "请先更新 {coreConsole} 再恢复此提交。原始命令与版本已保留。",
        access: "当前无访问权限。请返回原始启用用户以恢复此提交。",
        unfinished: "原始提交尚未完成，请主动重试原始提交以继续。",
        failed: "无法完成恢复。请再次查询结果，原始提交已保留。",
        preparationFailed:
          "浏览器准备失败，未发送任何请求。请重新加载恢复记录后重试。",
        storageUnavailable:
          "浏览器存储不可用。请启用 IndexedDB 后再在 {finance} 中创建。",
        storageBlocked:
          "浏览器存储升级被阻止。请关闭其他 {coreConsole} 标签页后重新加载，并保留已有提交记录。",
        storageOpenFailed:
          "无法打开浏览器存储。请重新加载页面，勿清除站点数据。",
        storageIncompatible:
          "浏览器恢复存储不兼容。请更新或重新加载 {coreConsole}，勿清除站点数据。",
        storageWriteFailed:
          "浏览器存储写入失败。已提交命令仍可恢复，请重新加载页面，勿清除站点数据。",
        damaged:
          "保留的提交不兼容或已损坏，恢复已阻止。请更新或重新加载 {coreConsole}，勿清除站点数据。",
        commandChanged: "保留的命令已改变，恢复已阻止。",
        evidenceMismatch: "提交证据不匹配，恢复已阻止。",
        conflictingEvidence: "结果证据冲突，恢复已阻止。",
        unresolvedAcknowledgement: "仅可确认已持久保存结果的提交。",
        ownerChanged:
          "当前用户或 API 已改变。请返回原始用户和 API 以恢复此提交。",
        userChanged: "当前用户已改变或不可用。请重新加载，以原始用户身份恢复。",
        alreadyAcknowledged: "此提交已确认，不会重试。",
        responseMismatch: "响应证据与此提交不匹配。请查询结果，勿再次创建。",
        outcomeMismatch: "结果证据与原始命令不匹配，恢复已阻止。",
        lookupMismatch: "查询证据与原始命令不匹配，恢复已阻止。",
        userRequired: "{finance} 创建需要启用的用户及可用的浏览器存储。",
      },
    },
  },
  shell: {
    sidebarLabel: "Core Console 侧边栏",
    primaryNavigation: "主导航",
    expandSidebar: "展开侧边栏",
    collapseSidebar: "收起侧边栏",
    currentUser: "当前用户",
    loadingUser: "正在加载用户",
    pleaseWait: "请稍候",
    userUnavailable: "无法加载用户",
    retryLater: "请稍后重试",
  },
  home: {
    welcome: "欢迎使用 Core Console。",
  },
  notFound: {
    title: "页面不存在",
    description: "找不到此页面，请检查地址。",
  },
  routeError: {
    requestFailedTitle: (status: number) => `${status} 请求失败`,
    requestFailedDescription: "无法完成此操作，请稍后重试。",
    unexpectedTitle: "应用出错",
    unexpectedDescription: "应用发生意外错误，请刷新页面重试。",
    unknownTitle: "未知错误",
    unknownDescription: "应用发生未知错误，请刷新页面重试。",
  },
} as const;
