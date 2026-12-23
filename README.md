# front-end

Core Console frontend built with Vite, React 19, TypeScript, Tailwind CSS, and shadcn/ui. React Router owns navigation and route errors, TanStack Query owns server state, and Zod validates external data at runtime. Implemented surfaces include the Core Console shell, Home, Users, and the Finance destinations Overview, Transactions, Accounts, Categories, Participants, Advances, and Repayments.

## Requirements

Use `.node-version` (Node.js 26.15.1, Active LTS; `engines.node` declares
`>=26.15.1 <27`) and pnpm 12.30.1 from `package.json` `packageManager`. CI reads
both sources directly, and `pnpm toolchain:check` verifies the effective versions
at the start of `pnpm check`.

## Getting Started

```sh
pnpm install --frozen-lockfile
cp .env.example .env.local
pnpm dev
```

`VITE_API_BASE_URL` defaults to same-origin `/api`. During `pnpm dev`, Vite
forwards `/api` unchanged to `http://127.0.0.1:8000`; this proxy is not in the
production bundle. `pnpm preview` and production must route `/api` through
APISIX; all `VITE_*` values are embedded in the browser build, never secrets.

## Commands

| Command                    | Purpose                                                                                             |
| -------------------------- | --------------------------------------------------------------------------------------------------- |
| `pnpm toolchain:check`     | Verify Node and pnpm against `.node-version` and `packageManager`.                                  |
| `pnpm dev`                 | Start the Vite development server with the `/api` proxy.                                            |
| `pnpm build`               | Build `dist/` and remove the development MSW worker.                                                |
| `pnpm build:check`         | Validate the emitted artifact and scan for development-only markers.                                |
| `pnpm api:sync`            | Sync and format the backend OpenAPI snapshot into `openapi/openapi.json`.                           |
| `pnpm api:update`          | Run `api:sync`, `api:lint`, then `api:generate`.                                                    |
| `pnpm api:lint`            | Lint `openapi/openapi.json` with Redocly.                                                           |
| `pnpm api:generate`        | Regenerate Orval Fetch, Query, Zod, MSW, and Faker output.                                          |
| `pnpm api:check-generated` | Verify generated output is reproducible without modifying tracked files.                            |
| `pnpm api:check`           | Run `api:lint` and `api:check-generated` without the backend repository.                            |
| `pnpm lint`                | Run Oxlint.                                                                                         |
| `pnpm format`              | Format with Prettier.                                                                               |
| `pnpm format:check`        | Check formatting with Prettier.                                                                     |
| `pnpm typecheck`           | Type-check the TypeScript project references.                                                       |
| `pnpm test`                | Run Vitest in watch mode.                                                                           |
| `pnpm test:run`            | Run Vitest once.                                                                                    |
| `pnpm check`               | Run toolchain, API, format, lint, typecheck, tests, build, and build checks.                        |
| `pnpm e2e`                 | Run the default Playwright Chromium route-mocked suite; does not collect opt-in real-backend specs. |
| `pnpm e2e:real-backend`    | Run the opt-in real-backend Playwright manual gate; tests skip when backend env vars are unset.     |
| `pnpm e2e:install`         | Install Playwright Chromium.                                                                        |
| `pnpm preview`             | Serve the production build locally.                                                                 |

## Validation

`pnpm check` runs toolchain identity, OpenAPI lint and generated-client drift,
Prettier, Oxlint, TypeScript, Vitest, the production bundle, and artifact checks;
each is also an independent script, and CI runs `pnpm check` on PRs and main.

```sh
pnpm e2e:install
pnpm e2e
```

`pnpm e2e` runs the route-mocked Playwright Chromium smoke, Finance workflow,
keyboard/focus, and automated axe WCAG A/AA checks; it does not collect the 12
opt-in `*-integrated.spec.ts` real-backend specs (0 skipped). The
`pnpm e2e:real-backend` manual gate collects those 12 specs (39 declared tests,
51 Playwright cases); their tests skip when their environment variables
are unset, and they need an external guarded backend and `TEST_DATABASE_URL`.
See the [testing guide](docs/guides/testing.md) for the opt-in matrix,
variables, ports, and fixture servers. Authentication remains intentionally
deferred.

The backend-owned OpenAPI document is checked in at `openapi/openapi.json` and
drives generated Fetch, Query, Zod, MSW, and Faker output under
`src/api/generated/`. Run `pnpm api:update` after generating the backend contract
to sync `../back-end/openapi/openapi.json`, lint it, and regenerate the client;
use `pnpm api:sync -- <path>` for another source, or `pnpm api:check` to verify
snapshot and output without the backend repository. Exercise new command
variants with producer-valid boundary values through form validation, preview,
and durable preparation/reopening, including non-BMP text; preserve generated
constraints and keep required compatibility adjustments handwritten.

Browser API mocking uses MSW 3. Refresh the tracked worker explicitly with
`pnpm exec msw init public --save` after upgrades; the install script stays
denied in `pnpm-workspace.yaml`. TypeScript 7 (`@typescript/native` 7.1.2) drives
the CLI/compiler path while `typescript` intentionally resolves to the TS6-
compatible alias `@typescript/typescript6@6.0.2`; see the
[compatibility guide](docs/guides/compatibility.md).

## Directory structure

- `src/app/` owns providers, the Query client, router, and bootstrap;
  `src/routes/` holds six non-test route modules (`finance.tsx`, `home.tsx`,
  `users.tsx`, `root.tsx`, `not-found.tsx`, `route-error.tsx`);
  `src/components/finance/` owns Finance screens and workflows;
  `src/components/app-shell/`, `src/components/users/`, and `src/components/ui/`
  own the shell, Users workflows, and checked-in shadcn/ui primitives.
- `src/api/generated/` is Orval-owned; `src/config/`, `src/mocks/`, and
  `src/lib/` own validated environment config, MSW setup, shared utilities,
  `cn()`, and the localization catalog; `e2e/` holds Playwright specs and
  helpers; unit tests are colocated as `*.test.ts(x)` with shared setup in
  `src/test/`.
- `docs/` holds specs, guides, archive, and agent notes; `openapi/`, `scripts/`,
  `patches/`, and `public/` hold the snapshot, checks, dependency patches, and
  static assets. `dist/` is generated and never committed.

Generated boundaries: never hand-edit `openapi/openapi.json` or anything under
`src/api/generated/`. Keep handwritten code out of generated directories, parse
untrusted responses with generated schemas, and use generated Fetch/Query
clients instead of a parallel Finance client. Development, tests, and builds
remain offline and never regenerate API code implicitly.

## Localization

The default UI language is Simplified Chinese (`zh-CN`). The catalog covers the
shell, navigation, Home, route-error feedback, Finance Overview/Transactions
(Quick Entry, filters, detail, ordinary dialogs, Internal Transfer, Balance
Adjustment, dependencies, and localized recovered submission feedback), and the
Accounts destination (lifecycle/Nature groups, row details, menu actions,
empty/loading/error states, zh-CN dates, create/Edit/Correct/Archive dialogs,
visible lifecycle feedback, and localized problem feedback). The shared Finance
submission recovery panel still renders Account create records in English with
the other unlocalized Finance submissions; Users, Categories, Participants,
Advances, and Repayments remain English.

Use the typed `messages` catalog in `src/lib/i18n.ts` for copy, accessible names,
and tooltips; keep complete sentences and parameterized messages in the catalog.
Localized surfaces declare `locale`; fixed English labels declare `lang="en"`.
The closed `glossary` preserves Core Console; Home, Users, Finance, Settings;
Overview, Transactions, Accounts, Categories; Ledger, Account, Category,
Transaction; Balance Adjustment, Internal Transfer; and Participants, Advances,
Repayments. Actions use Chinese verbs with fixed glossary objects (新建 Ledger,
删除 Transaction), never bilingual labels like `Ledger / 账本`. Income, Expense,
Asset, and Liability are 收入, 支出, 资产, and 负债; Quick Entry is 快速记账. These
are UI wording rules, not backend-owned domain meanings.

## Finance integration status

`openapi/openapi.json` contains 45 paths and 54 operations: 47 Finance v1/v2
operations plus 7 core operations (current user, Users, hello-world). Generated
Fetch, Query, Zod, MSW, and Faker output lives under `src/api/generated/`, and
`pnpm api:check` verifies snapshot and output reproducibility.

The Accounts destination renders complete Account names across viewports, keeps
each amount and currency together on one line, identifies duplicate names with a
stable Account ID (short ID as the visible secondary cue in rows and the Edit
dialog title, full UUID in accessible names, titles, the Actions menu header,
the Edit dialog description, archive/correction confirmations, and feedback)
instead of order-based numbering, and localizes its list, create/Edit/Correct/
Archive dialogs, lifecycle feedback, and problem feedback to `zh-CN`. Lifecycle
success feedback appears in a visible `Alert` above the list without
auto-dismiss; page-level archive/unarchive errors appear in a contextual region
near the list with the affected Account identity and deterministic focus
recovery, while generic archive failures remain retryable in the dialog and
semantics-lock conflicts keep attempted values. Shared `Dialog` and
`AlertDialog` primitives wrap long unbroken names within a viewport-height
scroll area. `View transactions` keeps the exact `account_id` filter
addressable, focuses the Transactions heading after the jump, and preserves the
existing detail-return focus convention.

All eight Finance routes are implemented: `/finance/overview`,
`/finance/transactions`, `/finance/transactions/:transactionId`,
`/finance/accounts`, `/finance/categories`, `/finance/participants`,
`/finance/advances`, and `/finance/repayments`; Finance-local navigation lists
all seven destinations. Users is implemented; Settings is a visual-only placeholder.

Implemented workflows include durable-journal creates for Ledger, Account,
Category, Transaction/Internal Transfer, and Balance Adjustment; Account/Category
lifecycle; Users; Participants metadata; Advances (pure, shared purchase,
corrections, cancellation); Repayments (cash, surplus Income, retained credit,
selected Obligations, forgiveness, combined settlement, credit application,
credit return, receipt/date/attribution corrections); and Settlement
cancellation. Workflows use Web Locks, correlated evidence, owner isolation,
read-only lookup, original-command retry, and stale-preview reconfirmation;
refresh failure preserves confirmed outcomes. See the [interaction specification](docs/finance-v1-frontend-interaction-spec.md),
[design-authority index](docs/design/finance-v1/README.md), and [Finance visual authority](DESIGN.md#finance-v1-authority).
Historical records live in the [docs archive](docs/archive/README.md).

## Docs index

- [Finance v1 frontend interaction specification](docs/finance-v1-frontend-interaction-spec.md) — authoritative interaction rules.
- [Finance v1 design authority](docs/design/finance-v1/README.md) — authoritative design routing.
- [DESIGN.md](DESIGN.md) — Core Console shell and visual authority.
- [Testing guide](docs/guides/testing.md) — test layout, commands, and opt-in real-backend matrix.
- [Compatibility guide](docs/guides/compatibility.md) — retained compatibility boundaries and removal criteria.
- [Archive index](docs/archive/README.md) — non-authoritative historical Finance and modernization records.
- [Repository guidelines](AGENTS.md), [issue tracker](docs/agents/issue-tracker.md), and [domain notes](docs/agents/domain.md) — contributor conventions.
