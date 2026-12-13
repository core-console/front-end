import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { notifyManager, useQueryClient } from "@tanstack/react-query";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { Link, useNavigate } from "react-router";

import {
  getGetFinanceOverviewQueryKey,
  useGetFinanceOverview,
} from "@/api/generated/core-console";
import {
  FinanceOverviewResponse,
  type FinanceOverviewDayResponse,
  type FinanceOverviewResponse as Overview,
  type FinanceTransactionResponseOutput,
  type MoneyResponse,
} from "@/api/generated/schemas";
import {
  formatFinanceAmount,
  formatFinanceMoney,
  formatSignedFinanceMoney,
} from "@/components/finance/finance-money";
import { OverviewEntry } from "@/components/finance/overview-entry";
import { OverviewSelectedDay } from "@/components/finance/overview-selected-day";
import {
  overviewKindLabels,
  overviewKindOrder,
} from "@/components/finance/overview-transaction-kind";
import { buildFinanceSearch } from "@/components/finance/finance-route-state";
import {
  adjacentMonth,
  dateInMonth,
  daysInMonth,
  formatOverviewDate,
  formatOverviewMonth,
  localFinanceDate,
  weekday,
} from "@/components/finance/overview-date";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { glossary, locale, localizeTerms, messages } from "@/lib/i18n";
import { cn } from "@/lib/utils";

type OverviewDestinationProps = {
  date: string;
  ledgerId: string;
  month: string;
};

const calendarCopy = messages.finance.overview.calendar;
const announcementCopy = messages.finance.overview.announcements;
const kindLabels = overviewKindOrder.map(
  (kind) => [kind, overviewKindLabels[kind]] as const,
);
function byCurrency<T extends { currency: string }>(items: T[]) {
  return [...items].sort((left, right) =>
    left.currency < right.currency
      ? -1
      : left.currency > right.currency
        ? 1
        : 0,
  );
}

function isZeroAmount(amount: string) {
  return !/[1-9]/.test(amount);
}

type DayMoney =
  | { accessible: string; visible: string }
  | { accessible: string; currency: string; net: string };

function dayMoney(day: FinanceOverviewDayResponse): DayMoney | null {
  const groups = byCurrency(day.activityByCurrency);
  if (groups.length === 0) return null;

  const currencies = groups.map((group) => group.currency);
  if (groups.length > 1) {
    return {
      accessible: currencies.join("、"),
      visible:
        groups.length <= 2
          ? currencies.join(" · ")
          : calendarCopy.currencyCount(groups.length),
    };
  }

  const group = groups[0]!;
  const hasEconomicActivity =
    !isZeroAmount(group.income.amount) || !isZeroAmount(group.expense.amount);
  if (!hasEconomicActivity) {
    return { accessible: group.currency, visible: group.currency };
  }

  const net = formatSignedFinanceMoney(group.net, { signZero: false });
  return {
    accessible: calendarCopy.net(net),
    currency: group.currency,
    net,
  };
}

function CalendarDayNet({ currency, net }: { currency: string; net: string }) {
  const rowRef = useRef<HTMLSpanElement>(null);
  const measureRef = useRef<HTMLSpanElement>(null);
  const [showNet, setShowNet] = useState(true);

  useLayoutEffect(() => {
    const row = rowRef.current;
    const measure = measureRef.current;
    if (!row || !measure) return;

    const update = () => {
      const available = row.getBoundingClientRect().width;
      const required = measure.getBoundingClientRect().width;
      // Layout-free environments (jsdom) report zero; keep the exact net then.
      setShowNet(available <= 0 || required <= available);
    };

    update();
    if (typeof ResizeObserver === "undefined") return;
    // Each active single-currency day owns one observer for its net row; a
    // month has at most 31, and each observer disconnects with its cell.
    const observer = new ResizeObserver(update);
    observer.observe(row);
    observer.observe(measure);
    return () => observer.disconnect();
  }, [net]);

  return (
    <span className="relative flex w-full min-w-0" ref={rowRef}>
      <span aria-hidden="true" className="whitespace-nowrap">
        {showNet ? net : currency}
      </span>
      {/* The hidden measurement can be wider than the cell. Clip it locally so
          it still measures accurately without expanding horizontal scrolling. */}
      <span
        aria-hidden="true"
        className="pointer-events-none invisible absolute inset-0 overflow-clip"
      >
        <span className="whitespace-nowrap" ref={measureRef}>
          {net}
        </span>
      </span>
    </span>
  );
}

type SummaryStatus = "loading" | "unavailable" | "ready";

type SummaryColumn<T> = {
  label: string;
  money: (item: T) => MoneyResponse;
};

function SummaryTable<T extends { currency: string }>({
  caption,
  columns,
  items,
}: {
  caption: string;
  columns: readonly SummaryColumn<T>[];
  items: readonly T[];
}) {
  return (
    <Table aria-label={caption} className="mt-1.5 table-fixed border-collapse">
      <TableHeader className="[&_tr]:border-b-0">
        <TableRow className="border-b-0 hover:bg-transparent">
          <TableHead
            className="h-auto w-12 pb-1 text-left text-xs leading-4 font-normal text-muted-foreground"
            scope="col"
          >
            {messages.finance.overview.columns.currency}
          </TableHead>
          {columns.map((column, index) => (
            <TableHead
              className={cn(
                "h-auto pb-1 pl-2 text-right text-xs leading-4 font-normal whitespace-normal text-muted-foreground",
                index === columns.length - 1 && "font-medium text-foreground",
              )}
              key={column.label}
              scope="col"
            >
              {column.label}
            </TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {items.map((item) => (
          <TableRow
            className="border-b-0 hover:bg-transparent"
            key={item.currency}
          >
            <TableHead
              className="h-auto border-t border-border py-0.5 pr-2 text-left align-top text-xs font-medium whitespace-normal"
              scope="row"
            >
              {item.currency}
            </TableHead>
            {columns.map((column, index) => {
              const money = column.money(item);
              return (
                <TableCell
                  className={cn(
                    "border-t border-border p-0 py-0.5 pl-2 text-right align-top [overflow-wrap:anywhere] whitespace-normal tabular-nums",
                    index === columns.length - 1 && "font-semibold",
                  )}
                  key={column.label}
                >
                  {formatFinanceAmount(money)}{" "}
                  <span className="sr-only">{money.currency}</span>
                </TableCell>
              );
            })}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

function SummaryTableSkeleton() {
  return (
    <div aria-hidden="true" className="mt-1.5 flex flex-col gap-1.5">
      <Skeleton className="h-3.5 w-full" />
      {Array.from({ length: 3 }, (_, index) => (
        <Skeleton className="h-6 w-full" key={index} />
      ))}
    </div>
  );
}

function SummaryContent({
  empty,
  status,
  table,
  unavailable,
}: {
  empty: ReactNode;
  status: SummaryStatus;
  table: ReactNode;
  unavailable: string;
}) {
  if (status === "loading") return <SummaryTableSkeleton />;
  if (status === "unavailable") {
    return <p className="mt-3 text-sm text-muted-foreground">{unavailable}</p>;
  }
  return <>{table ?? empty}</>;
}

function Position({
  data,
  status,
}: {
  data: Overview | undefined;
  status: SummaryStatus;
}) {
  const groups = data ? byCurrency(data.financialPositionByCurrency) : [];
  return (
    <section
      aria-labelledby="current-position-title"
      className="flex min-w-0 flex-col rounded-lg border border-border bg-card p-2.5"
      lang={locale}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
        <h2 className="text-base font-semibold" id="current-position-title">
          {messages.finance.overview.currentPosition.title}
        </h2>
        <p className="text-xs leading-4 text-muted-foreground">
          {messages.finance.overview.currentPosition.description}
        </p>
      </div>
      <SummaryContent
        empty={
          data ? (
            <Empty className="mt-3 border border-dashed">
              <EmptyHeader>
                <EmptyTitle>
                  {messages.finance.overview.currentPosition.emptyTitle}
                </EmptyTitle>
                <EmptyDescription>
                  {messages.finance.overview.currentPosition.emptyDescription}
                </EmptyDescription>
              </EmptyHeader>
              <Link
                className="text-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                to={`/finance/accounts${buildFinanceSearch(data.ledger.id)}`}
              >
                {messages.finance.overview.currentPosition.goToAccounts}
              </Link>
            </Empty>
          ) : null
        }
        status={status}
        table={
          groups.length > 0 ? (
            <SummaryTable
              caption={messages.finance.overview.currentPosition.caption}
              columns={[
                {
                  label: messages.finance.overview.columns.assets,
                  money: (group) => group.assetTotal,
                },
                {
                  label: messages.finance.overview.columns.liabilities,
                  money: (group) => group.liabilityTotal,
                },
                {
                  label: messages.finance.overview.columns.netPosition,
                  money: (group) => group.netPosition,
                },
              ]}
              items={groups}
            />
          ) : null
        }
        unavailable={messages.finance.overview.currentPosition.unavailable}
      />
    </section>
  );
}

function MonthSummary({
  data,
  month,
  onMoveMonth,
  status,
}: {
  data: Overview | undefined;
  month: string;
  onMoveMonth: (offset: -1 | 1) => void;
  status: SummaryStatus;
}) {
  const groups = data ? byCurrency(data.monthSummaryByCurrency) : [];
  return (
    <section
      aria-describedby="month-activity-description"
      aria-labelledby="month-activity-title"
      className="flex min-w-0 flex-col rounded-lg border border-border bg-card p-2.5"
      lang={locale}
    >
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-base font-semibold" id="month-activity-title">
          {messages.finance.overview.monthActivity.title}
        </h2>
        <p
          aria-hidden="true"
          className="text-xs leading-4 text-muted-foreground"
        >
          {messages.finance.overview.monthActivity.hint}
        </p>
        <div
          aria-label={messages.finance.overview.navigation.label}
          className="ml-auto flex shrink-0 items-center gap-1.5"
          role="group"
        >
          <Button
            aria-label={messages.finance.overview.navigation.previousMonth}
            disabled={adjacentMonth(month, -1) === null}
            onClick={() => onMoveMonth(-1)}
            size="icon-sm"
            variant="outline"
          >
            <ChevronLeftIcon />
          </Button>
          <time
            aria-label={messages.finance.overview.navigation.selectedMonth(
              month,
            )}
            aria-live="polite"
            className="min-w-24 text-center text-sm font-medium"
            dateTime={month}
          >
            {formatOverviewMonth(month, locale)}
          </time>
          <Button
            aria-label={messages.finance.overview.navigation.nextMonth}
            disabled={adjacentMonth(month, 1) === null}
            onClick={() => onMoveMonth(1)}
            size="icon-sm"
            variant="outline"
          >
            <ChevronRightIcon />
          </Button>
        </div>
      </div>
      <p className="sr-only" id="month-activity-description">
        {messages.finance.overview.monthActivity.description}
      </p>
      <SummaryContent
        empty={
          <p className="mt-3 text-sm text-muted-foreground">
            {messages.finance.overview.monthActivity.empty}
          </p>
        }
        status={status}
        table={
          groups.length > 0 ? (
            <SummaryTable
              caption={messages.finance.overview.monthActivity.caption(month)}
              columns={[
                {
                  label: messages.finance.overview.columns.income,
                  money: (group) => group.income,
                },
                {
                  label: messages.finance.overview.columns.expense,
                  money: (group) => group.expense,
                },
                {
                  label: messages.finance.overview.columns.net,
                  money: (group) => group.net,
                },
              ]}
              items={groups}
            />
          ) : null
        }
        unavailable={messages.finance.overview.monthActivity.unavailable}
      />
    </section>
  );
}

function AccountSummary({ data }: { data: Overview }) {
  const copy = messages.finance.overview.accountSummary;
  const nameCounts = new Map<string, number>();
  for (const account of data.accounts) {
    nameCounts.set(account.name, (nameCounts.get(account.name) ?? 0) + 1);
  }
  const onlyArchived =
    data.accounts.length > 0 &&
    data.accounts.every((account) => account.status === "archived");

  return (
    <section
      aria-labelledby="account-summary-title"
      className="min-w-0 rounded-lg border border-border bg-card"
      lang={locale}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border p-4">
        <h2 className="text-base font-semibold" id="account-summary-title">
          <span lang="en">{glossary.account}</span> {copy.titleSuffix}
        </h2>
        <Link
          className="text-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          to={`/finance/accounts${buildFinanceSearch(data.ledger.id)}`}
        >
          {copy.managePrefix} <span lang="en">{glossary.accounts}</span>
        </Link>
      </div>
      {data.accounts.length === 0 ? (
        <Empty className="m-4 border border-dashed">
          <EmptyHeader>
            <EmptyTitle>{copy.emptyTitle}</EmptyTitle>
            <EmptyDescription>{copy.emptyDescription}</EmptyDescription>
          </EmptyHeader>
          <Link
            className="text-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            to={`/finance/accounts${buildFinanceSearch(data.ledger.id)}`}
          >
            {copy.goToAccounts}
          </Link>
        </Empty>
      ) : (
        <>
          {onlyArchived ? (
            <p className="border-b border-border px-4 py-3 text-sm text-muted-foreground">
              {copy.archivedOnly}
            </p>
          ) : null}
          <div className="flex items-center justify-between gap-4 border-b border-border px-4 py-2 text-xs text-muted-foreground">
            <span lang="en">{glossary.account}</span>
            <span>{copy.currentBalance}</span>
          </div>
          <ul className="divide-y divide-border">
            {data.accounts.map((account) => (
              <li
                className="grid min-w-0 gap-1 px-4 py-3 text-sm @2xl/overview:grid-cols-[minmax(0,1fr)_auto] @2xl/overview:items-center @2xl/overview:gap-4"
                key={account.id}
              >
                <div className="min-w-0">
                  <p className="font-medium [overflow-wrap:anywhere]">
                    {account.name}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {copy.nature[account.nature]} ·{" "}
                    {copy.status[account.status]} · {account.currency}
                  </p>
                  {nameCounts.get(account.name)! > 1 ? (
                    <p className="text-xs [overflow-wrap:anywhere] text-muted-foreground">
                      {copy.duplicateId(account.id)}
                    </p>
                  ) : null}
                </div>
                <p className="min-w-0 font-medium [overflow-wrap:anywhere] tabular-nums @2xl/overview:text-right">
                  {formatFinanceMoney(account.currentBalance)}
                </p>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function Calendar({
  countStatus,
  data,
  date,
  focusAfterMonthChange,
  ledgerId,
  month,
  onMonthFocusRestored,
  onQuickEntry,
  onSelect,
}: {
  countStatus: "ready" | "updating" | "unavailable";
  data: Overview | undefined;
  date: string;
  focusAfterMonthChange: boolean;
  ledgerId: string;
  month: string;
  onMonthFocusRestored: () => void;
  onQuickEntry: () => void;
  onSelect: (date: string) => void;
}) {
  const [focusedDate, setFocusedDate] = useState(date);
  const dayRefs = useRef(new Map<string, HTMLButtonElement>());
  const gridRef = useRef<HTMLDivElement>(null);
  const priorSelection = useRef(date);

  useEffect(() => {
    if (priorSelection.current !== date || focusAfterMonthChange) {
      const wasInGrid = gridRef.current?.contains(document.activeElement);
      setFocusedDate(date);
      if (wasInGrid || focusAfterMonthChange) {
        dayRefs.current.get(date)?.focus();
      }
      if (focusAfterMonthChange) onMonthFocusRestored();
      priorSelection.current = date;
    }
  }, [date, focusAfterMonthChange, onMonthFocusRestored]);

  const activity = new Map(data?.days.map((day) => [day.date, day]) ?? []);
  const firstDay = weekday(`${month}-01`);
  const count = daysInMonth(month);
  const cells = Array.from(
    { length: Math.ceil((firstDay + count) / 7) * 7 },
    (_, index) => {
      const day = index - firstDay + 1;
      return day >= 1 && day <= count ? dateInMonth(month, day) : null;
    },
  );

  const moveFocus = (event: KeyboardEvent<HTMLButtonElement>, next: number) => {
    event.preventDefault();
    if (next < 1 || next > count) return;
    const nextDate = dateInMonth(month, next);
    setFocusedDate(nextDate);
    dayRefs.current.get(nextDate)?.focus();
  };

  return (
    <section
      aria-labelledby="calendar-title"
      className="rounded-lg border border-border bg-card"
      lang={locale}
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border px-4 py-3">
        <div className="min-w-0">
          <h2 className="text-base font-semibold" id="calendar-title">
            {calendarCopy.title}
          </h2>
          <p className="text-sm text-muted-foreground" id="calendar-context">
            {formatOverviewMonth(month, locale)} ·{" "}
            {calendarCopy.selected(formatOverviewDate(date, locale))}
          </p>
          <p className="sr-only" id="calendar-instructions">
            {calendarCopy.instructions}
          </p>
          {countStatus !== "ready" ? (
            <p className="text-sm text-muted-foreground" id="calendar-status">
              {countStatus === "updating" ? (
                calendarCopy.updatingStatus
              ) : (
                <>
                  {calendarCopy.unavailableStatusBefore}
                  <span lang="en">{glossary.overview}</span>
                  {calendarCopy.unavailableStatusAfter}
                </>
              )}
            </p>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            lang={locale}
            nativeButton={false}
            render={
              <Link
                to={`/finance/transactions${buildFinanceSearch(ledgerId, {
                  from: dateInMonth(month, 1),
                  to: dateInMonth(month, daysInMonth(month)),
                })}`}
              />
            }
            role="link"
            size="sm"
            variant="outline"
          >
            {messages.finance.viewMonthTransactions}
          </Button>
          <Button
            aria-controls="quick-entry"
            aria-describedby="quick-entry-shortcut-description"
            lang={locale}
            onClick={onQuickEntry}
            size="sm"
            type="button"
            variant="outline"
          >
            {calendarCopy.shortcut}
          </Button>
          <span className="sr-only" id="quick-entry-shortcut-description">
            {calendarCopy.shortcutDescription}
          </span>
        </div>
      </div>
      <div
        aria-describedby={[
          "calendar-context",
          "calendar-instructions",
          countStatus !== "ready" ? "calendar-status" : null,
        ]
          .filter(Boolean)
          .join(" ")}
        aria-label={calendarCopy.gridLabel(formatOverviewMonth(month, locale))}
        ref={gridRef}
        role="grid"
      >
        <div
          className="grid grid-cols-7 border-b border-border bg-muted/40"
          role="row"
        >
          {calendarCopy.weekdays.map((name) => (
            <div
              className="px-1 py-2 text-center text-xs font-medium text-muted-foreground"
              key={name}
              role="columnheader"
            >
              {name}
            </div>
          ))}
        </div>
        {Array.from({ length: cells.length / 7 }, (_, week) => (
          <div className="grid grid-cols-7" key={week} role="row">
            {cells.slice(week * 7, week * 7 + 7).map((cell, column) => {
              const day =
                cell && countStatus === "ready"
                  ? activity.get(cell)
                  : undefined;
              const transactionCount = day?.transactionCount ?? 0;
              const hasActivity = transactionCount > 0;
              const kinds = day
                ? kindLabels
                    .filter(([kind]) => day.transactionCountByKind[kind] > 0)
                    .map(([, kind]) => kind)
                : [];
              const money = day && hasActivity ? dayMoney(day) : null;
              const isToday = cell === localFinanceDate();
              const selected = cell === date;
              const activityStatus =
                countStatus === "updating"
                  ? calendarCopy.updating
                  : countStatus === "unavailable"
                    ? calendarCopy.unavailable
                    : null;
              return (
                <div
                  className="min-w-0 border-r border-b border-border last:border-r-0"
                  key={cell ?? `blank-${week}-${column}`}
                  role="gridcell"
                >
                  {cell ? (
                    <button
                      aria-current={isToday ? "date" : undefined}
                      aria-pressed={selected}
                      className={cn(
                        "flex min-h-20 w-full min-w-0 flex-col items-start gap-1 p-1.5 text-left text-xs outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring focus-visible:outline-dashed sm:min-h-24 sm:p-2",
                        selected && "bg-accent ring-2 ring-primary ring-inset",
                        !selected && "hover:bg-muted/40",
                      )}
                      onClick={() => {
                        setFocusedDate(cell);
                        onSelect(cell);
                      }}
                      onFocus={() => setFocusedDate(cell)}
                      onKeyDown={(event) => {
                        const current = Number(cell.slice(8, 10));
                        if (event.key === "ArrowLeft")
                          moveFocus(event, current - 1);
                        if (event.key === "ArrowRight")
                          moveFocus(event, current + 1);
                        if (event.key === "ArrowUp")
                          moveFocus(event, current - 7);
                        if (event.key === "ArrowDown")
                          moveFocus(event, current + 7);
                        if (event.key === "Home")
                          moveFocus(
                            event,
                            Math.max(1, current - weekday(cell)),
                          );
                        if (event.key === "End")
                          moveFocus(
                            event,
                            Math.min(count, current + 6 - weekday(cell)),
                          );
                      }}
                      ref={(element) => {
                        if (element) dayRefs.current.set(cell, element);
                        else dayRefs.current.delete(cell);
                      }}
                      tabIndex={cell === focusedDate ? 0 : -1}
                      type="button"
                    >
                      <span className="sr-only">
                        {`${cell}，${formatOverviewDate(cell, locale)}`}
                        {isToday ? `，${calendarCopy.today}` : null}
                        {selected ? `，${calendarCopy.selectedBadge}` : null}
                        {activityStatus ? `，${activityStatus}` : null}
                        {!activityStatus && hasActivity ? (
                          <>
                            {`，${calendarCopy.count(transactionCount)} `}
                            <span lang="en">{glossary.transaction}</span>
                          </>
                        ) : null}
                        {!activityStatus && !hasActivity ? (
                          <>
                            {`，${calendarCopy.noTransactions} `}
                            <span lang="en">{glossary.transaction}</span>
                          </>
                        ) : null}
                        {kinds.map((kind) => (
                          <span key={kind.label}>
                            {"，"}
                            <span lang={kind.lang}>{kind.label}</span>
                          </span>
                        ))}
                        {money?.accessible ? `，${money.accessible}` : null}
                      </span>
                      <span
                        aria-hidden="true"
                        className="flex w-full flex-wrap items-center gap-1 font-medium"
                      >
                        {Number(cell.slice(8, 10))}
                        {isToday ? (
                          <span className="rounded-sm bg-muted px-1 text-[11px] font-medium text-foreground">
                            {calendarCopy.today}
                          </span>
                        ) : null}
                        {selected ? (
                          <span className="rounded-sm bg-primary px-1 text-[11px] font-medium text-primary-foreground">
                            {calendarCopy.selectedBadge}
                          </span>
                        ) : null}
                      </span>
                      {day && hasActivity ? (
                        <span
                          aria-hidden="true"
                          className="flex w-full min-w-0 flex-col gap-0.5 text-xs leading-4 [overflow-wrap:anywhere] text-muted-foreground"
                        >
                          <span>
                            {calendarCopy.count(transactionCount)}{" "}
                            <span lang="en">{glossary.transaction}</span>
                          </span>
                          {kinds.length > 0 ? (
                            <span>
                              {kinds.map((kind, index) => (
                                <span key={kind.label}>
                                  {index > 0 ? " · " : null}
                                  <span lang={kind.lang}>{kind.label}</span>
                                </span>
                              ))}
                            </span>
                          ) : null}
                          {money ? (
                            "net" in money ? (
                              <span className="flex w-full min-w-0 font-medium text-foreground tabular-nums">
                                <CalendarDayNet
                                  currency={money.currency}
                                  net={money.net}
                                />
                              </span>
                            ) : (
                              <span className="font-medium text-foreground tabular-nums">
                                {money.visible}
                              </span>
                            )
                          ) : null}
                        </span>
                      ) : null}
                    </button>
                  ) : (
                    <div
                      aria-hidden="true"
                      className="min-h-20 bg-muted/30 sm:min-h-24"
                    />
                  )}
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </section>
  );
}

export function OverviewDestination({
  date,
  ledgerId,
  month,
}: OverviewDestinationProps) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [focusMonth, setFocusMonth] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState<{
    content: ReactNode;
    id: number;
  }>({ content: "", id: 0 });
  const announce = (content: ReactNode) => {
    setAnnouncement((current) => ({ content, id: current.id + 1 }));
  };
  const overviewKey = getGetFinanceOverviewQueryKey(ledgerId, { month });
  const overviewLifecycle = useSyncExternalStore(
    useCallback(
      (notify) =>
        queryClient.getQueryCache().subscribe(notifyManager.batchCalls(notify)),
      [queryClient],
    ),
    useCallback(() => {
      const state = queryClient.getQueryState(
        getGetFinanceOverviewQueryKey(ledgerId, { month }),
      );
      return state
        ? `${state.status}:${state.fetchStatus}:${state.isInvalidated}:${state.dataUpdateCount}`
        : "missing";
    }, [ledgerId, month, queryClient]),
  );
  const query = useGetFinanceOverview(
    ledgerId,
    { month },
    {
      query: {
        select: (response) => {
          const data = FinanceOverviewResponse.parse(response.data);
          if (data.ledger.id !== ledgerId || data.month !== month) {
            throw new Error(
              "Overview response does not match its requested context.",
            );
          }
          return data;
        },
      },
    },
  );
  const overviewState = queryClient.getQueryState(overviewKey);
  // The exact query's invalidation and fetch lifecycle is the count authority.
  // Reading the cache without this subscription would leave mounted counts stale.
  const countStatus =
    query.isSuccess &&
    query.data?.ledger.id === ledgerId &&
    query.data.month === month &&
    overviewState?.status === "success" &&
    overviewState.fetchStatus === "idle" &&
    !overviewState.isInvalidated &&
    overviewState.dataUpdateCount > 0
      ? "ready"
      : query.isError || overviewLifecycle === "missing"
        ? "unavailable"
        : "updating";

  const recordTransaction = async (
    transaction: FinanceTransactionResponseOutput,
  ) => {
    announce(
      transaction.kind === "internalTransfer"
        ? localizeTerms(announcementCopy.internalTransferRecorded)
        : messages.finance.quickEntry.recorded(
            transaction.kind === "income" ? "income" : "expense",
          ),
    );
  };

  const recordAdjustment = async (outcome: "created" | "noChange") => {
    announce(
      outcome === "created"
        ? localizeTerms(announcementCopy.balanceAdjustmentRecorded)
        : localizeTerms(announcementCopy.balanceAdjustmentNoChange),
    );
  };

  const navigateTo = (nextMonth: string, nextDate: string) => {
    navigate(
      `/finance/overview${buildFinanceSearch(ledgerId, {
        date: nextDate,
        month: nextMonth,
      })}`,
    );
  };

  const moveMonth = (offset: -1 | 1) => {
    const nextMonth = adjacentMonth(month, offset);
    if (!nextMonth) return;
    setFocusMonth(nextMonth);
    navigateTo(nextMonth, dateInMonth(nextMonth, Number(date.slice(8, 10))));
  };

  const focusQuickEntry = () => {
    const amount = document.getElementById("quick-entry-amount");
    if (amount && !amount.matches(":disabled")) {
      amount.focus({ preventScroll: true });
      if (typeof amount.scrollIntoView === "function") {
        amount.scrollIntoView({ block: "center" });
      }
      return;
    }

    const entry = document.getElementById("quick-entry");
    if (entry && typeof entry.scrollIntoView === "function") {
      entry.scrollIntoView({ block: "center" });
    }
    document.getElementById("quick-entry-title")?.focus();
  };

  const summaryStatus: SummaryStatus = query.data
    ? "ready"
    : query.isError
      ? "unavailable"
      : "loading";

  return (
    <div className="@container/overview flex min-w-0 flex-col gap-4">
      <p
        aria-atomic="true"
        aria-label={announcementCopy.label}
        aria-live="polite"
        className="sr-only"
        lang={locale}
        role="status"
      >
        {/* Re-keying replaces the node so a repeated confirmation still updates the live region. */}
        <span key={announcement.id}>{announcement.content}</span>
      </p>
      {summaryStatus === "loading" ? (
        <p
          aria-label={messages.finance.overview.loading.label}
          className="sr-only"
          lang={locale}
          role="status"
        >
          {messages.finance.overview.loading.initial}
        </p>
      ) : null}
      {query.isError ? (
        <div
          aria-label={messages.finance.overview.loading.errorLabel}
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card p-5"
          lang={locale}
          role="alert"
        >
          <p>
            {query.data
              ? messages.finance.overview.loading.errorWithCachedData(
                  formatOverviewMonth(month, locale),
                )
              : messages.finance.overview.loading.error(
                  formatOverviewMonth(month, locale),
                )}
          </p>
          <Button
            disabled={query.isFetching}
            onClick={() => void query.refetch()}
            size="sm"
            variant="outline"
          >
            {messages.finance.overview.loading.retry}
          </Button>
        </div>
      ) : null}
      {query.isFetching && query.data ? (
        <p
          className="text-sm text-muted-foreground"
          lang={locale}
          role="status"
        >
          {messages.finance.overview.loading.refreshing}
        </p>
      ) : null}
      <div className="grid min-w-0 gap-4 @4xl/overview:grid-cols-2">
        <Position data={query.data} status={summaryStatus} />
        <MonthSummary
          data={query.data}
          month={month}
          onMoveMonth={moveMonth}
          status={summaryStatus}
        />
      </div>
      <div
        className={cn(
          "grid min-w-0 gap-4",
          query.data &&
            "@4xl/overview:grid-cols-[minmax(0,2fr)_minmax(17rem,1fr)]",
        )}
      >
        <Calendar
          countStatus={countStatus}
          data={query.data}
          date={date}
          focusAfterMonthChange={focusMonth === month}
          ledgerId={ledgerId}
          month={month}
          onMonthFocusRestored={() => setFocusMonth(null)}
          onQuickEntry={focusQuickEntry}
          onSelect={(selectedDate) => navigateTo(month, selectedDate)}
        />
        <OverviewEntry
          date={date}
          ledgerId={ledgerId}
          onAdjusted={recordAdjustment}
          onRecorded={recordTransaction}
        />
      </div>
      <OverviewSelectedDay
        countStatus={countStatus}
        count={
          query.data?.days.find((day) => day.date === date)?.transactionCount
        }
        date={date}
        key={`${ledgerId}:${date}`}
        ledgerId={ledgerId}
        onAnnounce={announce}
        onRecord={focusQuickEntry}
      />
      {query.data ? <AccountSummary data={query.data} /> : null}
    </div>
  );
}
