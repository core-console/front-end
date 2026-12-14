import { ChevronDownIcon } from "lucide-react";
import { lazy, Suspense, useEffect, useState } from "react";
import {
  Link,
  Navigate,
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router";

import { useListFinanceLedgers } from "@/api/generated/core-console";
import { LedgerResponse } from "@/api/generated/schemas";
import { LedgerNameDialog } from "@/components/finance/ledger-name-dialog";
import { LedgerOnboarding } from "@/components/finance/ledger-onboarding";
import { FinanceSubmissionsProvider } from "@/components/finance/finance-submissions";
import { FinanceSubmissionRecovery } from "@/components/finance/finance-submission-recovery";
import { resolveOverviewDate } from "@/components/finance/overview-date";
import {
  addressedLedgerValue,
  buildFinanceSearch,
  normalizeTransactionFilterState,
  parseDeletedTransactionLedgerId,
  parseFinanceRouteState,
  parseRememberedLedgerId,
} from "@/components/finance/finance-route-state";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { locale, localizeTerms, localizeTermsText, messages } from "@/lib/i18n";
import { cn } from "@/lib/utils";

const detailCopy = messages.finance.transactions.detail;
const destinations = [
  { label: "Overview", slug: "overview" },
  { label: "Transactions", slug: "transactions" },
  { label: "Accounts", slug: "accounts" },
  { label: "Categories", slug: "categories" },
  { label: "Participants", slug: "participants" },
  { label: "Advances", slug: "advances" },
  { label: "Repayments", slug: "repayments" },
] as const;

const rememberedLedgerKey = "core-console.finance.last-ledger-id";

const AdvancesDestination = lazy(() =>
  import("@/components/finance/advances-destination").then((module) => ({
    default: module.AdvancesDestination,
  })),
);
const RepaymentsDestination = lazy(() =>
  import("@/components/finance/repayments-destination").then((module) => ({
    default: module.RepaymentsDestination,
  })),
);

const AccountsDestination = lazy(() =>
  import("@/components/finance/accounts-destination").then((module) => ({
    default: module.AccountsDestination,
  })),
);

const CategoriesDestination = lazy(() =>
  import("@/components/finance/categories-destination").then((module) => ({
    default: module.CategoriesDestination,
  })),
);

const ParticipantsDestination = lazy(() =>
  import("@/components/finance/participants-destination").then((module) => ({
    default: module.ParticipantsDestination,
  })),
);

const TransactionsDestination = lazy(() =>
  import("@/components/finance/transactions-destination").then((module) => ({
    default: module.TransactionsDestination,
  })),
);
const OverviewDestination = lazy(() =>
  import("@/components/finance/overview-destination").then((module) => ({
    default: module.OverviewDestination,
  })),
);
const TransactionDetail = lazy(() =>
  import("@/components/finance/transaction-detail").then((module) => ({
    default: module.TransactionDetail,
  })),
);

type Destination = (typeof destinations)[number];
type LedgerDialogState =
  | { mode: "create"; locationKey: string }
  | { ledger: LedgerResponse; mode: "rename" }
  | null;

const findDestination = (section: string | undefined) =>
  destinations.find((destination) => destination.slug === section);

function destinationHref(
  destination: Destination,
  ledgerId?: string,
  portable?: Parameters<typeof buildFinanceSearch>[1],
) {
  return `/finance/${destination.slug}${buildFinanceSearch(ledgerId, portable)}`;
}

function currentOverviewHref(ledgerId: string) {
  const now = new Date();
  const date = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, "0"),
    String(now.getDate()).padStart(2, "0"),
  ].join("-");
  return `/finance/overview${buildFinanceSearch(ledgerId, {
    date,
    month: date.slice(0, 7),
  })}`;
}

function LedgerMenu({
  ledgers,
  onCreate,
  onRename,
  onSwitch,
  selectedLedger,
}: {
  ledgers: LedgerResponse[];
  onCreate: () => void;
  onRename: () => void;
  onSwitch: (ledger: LedgerResponse) => void;
  selectedLedger: LedgerResponse | undefined;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            className="mb-3 h-auto min-h-7 max-w-full py-1 whitespace-normal"
            size="sm"
            variant="outline"
          />
        }
      >
        <span className="min-w-0 text-left [overflow-wrap:anywhere]">
          {selectedLedger?.name ?? "Choose a Ledger"}
        </span>
        <ChevronDownIcon data-icon="inline-end" />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="max-w-(--available-width) min-w-48"
      >
        <DropdownMenuGroup>
          {ledgers.map((ledger) => (
            <DropdownMenuItem key={ledger.id} onClick={() => onSwitch(ledger)}>
              <span className="min-w-0 [overflow-wrap:anywhere]">
                {ledger.name}
              </span>
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={onCreate}>Create Ledger</DropdownMenuItem>
          {selectedLedger ? (
            <DropdownMenuItem
              aria-label={`Rename ${selectedLedger.name} Ledger`}
              onClick={onRename}
            >
              Rename Ledger
            </DropdownMenuItem>
          ) : null}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function Component() {
  return (
    <FinanceSubmissionsProvider>
      <FinanceContent />
    </FinanceSubmissionsProvider>
  );
}

function FinanceContent() {
  const { section, transactionId } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const [dialog, setDialog] = useState<LedgerDialogState>(null);
  const destination = transactionId
    ? destinations[1]
    : findDestination(section);
  const routeState = parseFinanceRouteState(searchParams, transactionId);
  const normalizedTransactionFilters =
    normalizeTransactionFilterState(routeState);
  const returnToOverview =
    searchParams.getAll("return").length === 1 &&
    searchParams.get("return") === "overview" &&
    Boolean(
      routeState.portable.month &&
      routeState.portable.date?.startsWith(`${routeState.portable.month}-`),
    );
  const ledgerId =
    routeState.ledger.status === "valid" ? routeState.ledger.value : undefined;
  const ledgerAddress = addressedLedgerValue(routeState.ledger);
  const ledgersQuery = useListFinanceLedgers({
    query: {
      select: (response) => LedgerResponse.array().parse(response.data),
    },
  });
  const rememberedLedgerId = parseRememberedLedgerId(
    localStorage.getItem(rememberedLedgerKey),
  );
  const selectedLedger =
    routeState.ledger.status !== "absent"
      ? ledgersQuery.data?.find((ledger) => ledger.id === ledgerId)
      : (ledgersQuery.data?.find(
          (ledger) =>
            rememberedLedgerId !== undefined &&
            ledger.id === rememberedLedgerId,
        ) ?? ledgersQuery.data?.[0]);
  const overviewDate = resolveOverviewDate(
    routeState.portable.month,
    routeState.portable.date,
  );
  const deletionCompleted =
    selectedLedger !== undefined &&
    !transactionId &&
    (destination?.slug === "overview" ||
      destination?.slug === "transactions") &&
    parseDeletedTransactionLedgerId(location.state) === selectedLedger.id;

  useEffect(() => {
    if (deletionCompleted) document.getElementById("finance-title")?.focus();
  }, [deletionCompleted, location.key]);

  const switchLedger = (ledger: LedgerResponse) => {
    if (selectedLedger?.id === ledger.id) return;

    const nextDestination =
      routeState.transaction.status === "valid"
        ? destinations[1]!
        : destination!;
    navigate(
      `/finance/${nextDestination.slug}${buildFinanceSearch(
        ledger.id,
        routeState.portable,
      )}`,
    );
  };

  useEffect(() => {
    if (selectedLedger) {
      localStorage.setItem(rememberedLedgerKey, selectedLedger.id);
    }
  }, [selectedLedger]);

  useEffect(() => {
    if (
      dialog?.mode === "rename" &&
      (ledgerId !== dialog.ledger.id || selectedLedger?.id !== dialog.ledger.id)
    ) {
      setDialog(null);
    }
  }, [dialog, ledgerId, selectedLedger]);

  if (!destination) {
    return (
      <Navigate replace to={destinationHref(destinations[0], ledgerAddress)} />
    );
  }

  if (routeState.transaction.status === "invalid") {
    return (
      <Navigate
        replace
        to={`/finance/transactions${buildFinanceSearch(
          ledgerAddress,
          routeState.portable,
          routeState.resource,
        )}`}
      />
    );
  }

  const normalizedTransactionSearch = buildFinanceSearch(
    ledgerAddress,
    normalizedTransactionFilters.portable,
    normalizedTransactionFilters.resource,
  );
  const currentSearch = searchParams.size > 0 ? `?${searchParams}` : "";
  const normalizedDetailSearch = `${normalizedTransactionSearch}${
    returnToOverview
      ? `${normalizedTransactionSearch ? "&" : "?"}return=overview`
      : ""
  }`;

  if (
    routeState.transaction.status === "valid" &&
    currentSearch !== normalizedDetailSearch
  ) {
    return (
      <Navigate
        replace
        to={`/finance/transactions/${routeState.transaction.value}${normalizedDetailSearch}`}
      />
    );
  }

  if (
    destination.slug === "transactions" &&
    routeState.transaction.status === "absent" &&
    currentSearch !== normalizedTransactionSearch
  ) {
    return (
      <Navigate
        replace
        to={`/finance/transactions${normalizedTransactionSearch}`}
      />
    );
  }

  if (
    ledgersQuery.isSuccess &&
    routeState.ledger.status === "absent" &&
    selectedLedger
  ) {
    return (
      <Navigate
        replace
        to={
          routeState.transaction.status === "valid"
            ? `/finance/transactions/${routeState.transaction.value}${buildFinanceSearch(selectedLedger.id, normalizedTransactionFilters.portable, normalizedTransactionFilters.resource)}${returnToOverview ? "&return=overview" : ""}`
            : destinationHref(
                destination,
                selectedLedger.id,
                routeState.portable,
              )
        }
      />
    );
  }

  if (
    destination.slug === "overview" &&
    selectedLedger &&
    (routeState.portable.month !== overviewDate.month ||
      routeState.portable.date !== overviewDate.date)
  ) {
    return (
      <Navigate
        replace
        to={`/finance/overview${buildFinanceSearch(selectedLedger.id, {
          date: overviewDate.date,
          month: overviewDate.month,
        })}`}
      />
    );
  }

  return (
    <section
      aria-labelledby="finance-title"
      className="flex min-w-0 flex-col gap-6 pb-8"
    >
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border">
        <div className="flex flex-col gap-3">
          <h1
            aria-describedby={
              deletionCompleted ? "finance-completion" : undefined
            }
            className="text-2xl leading-8 font-semibold tracking-tight"
            id="finance-title"
            tabIndex={-1}
          >
            {destination.label}
          </h1>
          <nav
            aria-label="Finance navigation"
            className="flex flex-wrap gap-x-6 gap-y-2"
          >
            {destinations.map((item) => {
              const active = item.slug === destination.slug;
              return (
                <Link
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "border-b-2 px-0.5 pb-3 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                    active
                      ? "border-primary text-foreground"
                      : "border-transparent text-muted-foreground hover:text-foreground",
                  )}
                  key={item.slug}
                  to={destinationHref(
                    item,
                    selectedLedger?.id ?? ledgerAddress,
                  )}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </div>

        {ledgersQuery.isSuccess && ledgersQuery.data.length > 0 ? (
          <LedgerMenu
            ledgers={ledgersQuery.data}
            onCreate={() =>
              setDialog({ mode: "create", locationKey: location.key })
            }
            onRename={() => {
              if (selectedLedger) {
                setDialog({ ledger: selectedLedger, mode: "rename" });
              }
            }}
            onSwitch={switchLedger}
            selectedLedger={selectedLedger}
          />
        ) : null}
      </div>

      <p
        aria-label={
          deletionCompleted
            ? localizeTermsText(detailCopy.completionLabel)
            : undefined
        }
        aria-live="polite"
        role={deletionCompleted ? "status" : undefined}
        className="sr-only"
        lang={locale}
      >
        <span id="finance-completion">
          {deletionCompleted ? localizeTerms(detailCopy.deleted) : ""}
        </span>
      </p>

      <FinanceSubmissionRecovery ledgers={ledgersQuery.data ?? []} />

      {ledgersQuery.isPending ? (
        <p
          aria-label="Loading Finance Ledgers"
          className="text-sm text-muted-foreground"
          role="status"
        >
          Loading Ledgers…
        </p>
      ) : null}
      {ledgersQuery.isError ? (
        <div
          className="flex max-w-2xl items-center justify-between gap-4 rounded-lg border border-border bg-card p-6"
          role="alert"
        >
          <p className="text-sm">
            Finance could not load your Ledgers. Try again.
          </p>
          <Button
            disabled={ledgersQuery.isFetching}
            onClick={() => void ledgersQuery.refetch()}
            size="sm"
            variant="outline"
          >
            Retry
          </Button>
        </div>
      ) : null}
      {ledgersQuery.isSuccess &&
      routeState.ledger.status !== "absent" &&
      !selectedLedger ? (
        <div className="flex max-w-2xl flex-col gap-2 rounded-lg border border-border bg-card p-6">
          <h2 className="text-lg font-semibold">Ledger unavailable</h2>
          <p className="text-sm text-muted-foreground">
            The requested Ledger is not available. Select another Ledger to
            continue.
          </p>
        </div>
      ) : null}
      {ledgersQuery.isSuccess && ledgersQuery.data.length === 0 ? (
        <LedgerOnboarding
          key={location.key}
          onCreated={(ledger) =>
            navigate(currentOverviewHref(ledger.id), { flushSync: true })
          }
        />
      ) : null}
      {selectedLedger && destination.slug === "overview" ? (
        <Suspense fallback={<p role="status">Loading Finance Overview…</p>}>
          <OverviewDestination
            date={overviewDate.date}
            key={selectedLedger.id}
            ledgerId={selectedLedger.id}
            month={overviewDate.month}
          />
        </Suspense>
      ) : selectedLedger &&
        destination.slug === "transactions" &&
        routeState.transaction.status === "absent" ? (
        <Suspense
          fallback={
            <p className="text-sm text-muted-foreground" role="status">
              Loading Transactions…
            </p>
          }
        >
          <TransactionsDestination
            key={selectedLedger.id}
            ledgerId={selectedLedger.id}
            portable={normalizedTransactionFilters.portable}
            resource={normalizedTransactionFilters.resource}
          />
        </Suspense>
      ) : selectedLedger && routeState.transaction.status === "valid" ? (
        <Suspense
          fallback={
            <p lang={locale} role="status">
              {localizeTerms(detailCopy.loading)}
            </p>
          }
        >
          <TransactionDetail
            key={`${selectedLedger.id}:${routeState.transaction.value}`}
            ledgerId={selectedLedger.id}
            resource={normalizedTransactionFilters.resource}
            routeState={routeState}
            returnToOverview={returnToOverview}
            transactionId={routeState.transaction.value}
          />
        </Suspense>
      ) : selectedLedger && destination.slug === "accounts" ? (
        <Suspense
          fallback={
            <p className="text-sm text-muted-foreground" role="status">
              Loading Accounts…
            </p>
          }
        >
          <AccountsDestination
            key={selectedLedger.id}
            ledgerId={selectedLedger.id}
            ledgerName={selectedLedger.name}
          />
        </Suspense>
      ) : selectedLedger && destination.slug === "categories" ? (
        <Suspense
          fallback={
            <p className="text-sm text-muted-foreground" role="status">
              Loading Categories…
            </p>
          }
        >
          <CategoriesDestination
            key={selectedLedger.id}
            ledgerId={selectedLedger.id}
            ledgerName={selectedLedger.name}
          />
        </Suspense>
      ) : selectedLedger && destination.slug === "participants" ? (
        <Suspense fallback={<p role="status">Loading Participants…</p>}>
          <ParticipantsDestination
            key={selectedLedger.id}
            ledgerId={selectedLedger.id}
            ledgerName={selectedLedger.name}
          />
        </Suspense>
      ) : selectedLedger && destination.slug === "repayments" ? (
        <Suspense fallback={<p role="status">Loading Repayments…</p>}>
          <RepaymentsDestination
            key={selectedLedger.id}
            ledgerId={selectedLedger.id}
          />
        </Suspense>
      ) : selectedLedger && destination.slug === "advances" ? (
        <Suspense fallback={<p role="status">Loading Advances…</p>}>
          <AdvancesDestination
            key={selectedLedger.id}
            ledgerId={selectedLedger.id}
          />
        </Suspense>
      ) : selectedLedger ? (
        <div
          className="rounded-lg border border-border bg-card p-6"
          key={selectedLedger.id}
        >
          <p className="text-sm text-muted-foreground">
            {destination.label} for {selectedLedger.name}
          </p>
        </div>
      ) : null}
      <LedgerNameDialog
        mode="create"
        onComplete={switchLedger}
        onOpenChange={(open) => {
          if (!open) setDialog(null);
        }}
        open={dialog?.mode === "create" && dialog.locationKey === location.key}
      />
      {dialog?.mode === "rename" ? (
        <LedgerNameDialog
          ledger={dialog.ledger}
          mode="rename"
          onComplete={() => undefined}
          onOpenChange={(open) => {
            if (!open) setDialog(null);
          }}
          open
        />
      ) : null}
    </section>
  );
}
