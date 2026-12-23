# Testing guide

This repository uses two independent test layers: Vitest unit/integration tests
for browser-side behavior and Playwright Chromium end-to-end tests for the
production preview. `pnpm check` runs the Vitest layer and all static/build
checks; `pnpm e2e` runs the browser layer. CI runs both as separate jobs.

## Unit and integration tests

Vitest 5 (`jsdom`, React Testing Library, `user-event`, and `fake-indexeddb`)
runs files colocated beside their source as `*.test.ts(x)`. Shared setup lives in
`src/test/`, and generated MSW handlers are reused with unhandled frames rejected.
The tree currently contains 67 test files under `src`: 10 `.test.ts` files and
57 `.test.tsx` files, plus the script transformer test under `scripts/`, for 68
Vitest files.

- `pnpm test` starts watch mode; `pnpm test:run` runs once.
- `pnpm exec vitest run <path>` runs a focused file or directory.
- `pnpm typecheck`, `pnpm lint`, and `pnpm format:check` cover the static checks.
- `pnpm check` runs toolchain, API, formatting, lint, typecheck, Vitest, build,
  and production-artifact checks in order.

Tests must query accessible roles and names rather than implementation details.
There is no coverage threshold; add regressions for new behavior.

## End-to-end tests

Playwright 1.66.1 runs two projects from `e2e/` against a production build
served by Vite preview on `http://127.0.0.1:4173`. `playwright.config.ts`
builds and previews the app for the run, reuses an existing local server outside
CI, and uses two workers and one retry in CI. Unexpected `pageerror` or
`console.error` fails tests, and fixed sleeps are not used for stability.

- `chromium` is the default project selected by `pnpm e2e`. It runs the
  route-mocked specs only and ignores `*-integrated.spec.ts`.
- `real-backend` is the opt-in manual gate selected by
  `pnpm e2e:real-backend`. It collects only the 12 `*-integrated.spec.ts`
  specs, which stay in `e2e/` and run with one worker because they may share a
  guarded backend database.

```sh
pnpm e2e:install
pnpm e2e
pnpm e2e:real-backend
pnpm exec playwright test e2e/<spec>.spec.ts --project=chromium --workers=1
```

The default `pnpm e2e` run exercises the non-opt-in specs only: smoke, Finance
workflow, keyboard/focus, and automated axe WCAG A/AA checks. It reports 121
passed and 0 skipped across 28 spec files; the 12 opt-in real-backend specs are
not collected at all. Those 12 opt-in specs guard their tests with
`test.skip(!process.env.<VAR>, ...)` and are therefore skipped whenever their
environment variable is unset (including in `pnpm e2e:real-backend` without
configured backends). In source they declare 39 `test(...)` definitions, which
Playwright expands to 51 test cases through parameterized loops.
`pnpm e2e:real-backend --list` discovers all 51 cases without starting the
preview server. CI runs only `pnpm e2e` and does not configure an external
backend.

### Opt-in real-backend matrix

All opt-in specs require a separately running guarded backend and, where noted,
`TEST_DATABASE_URL` on that backend. Ports listed as asserted are enforced by
the spec or helper; "not asserted" means the spec accepts the URL from its
environment variable.

| Spec (`e2e/`)                                           | Environment variable                           | Backend URL / port                 | Helper server                                                                      | Previously documented |
| ------------------------------------------------------- | ---------------------------------------------- | ---------------------------------- | ---------------------------------------------------------------------------------- | --------------------- |
| `ledger-submissions-integrated.spec.ts`                 | `FINANCE_SUBMISSION_TEST_BACKEND`              | `http://127.0.0.1:8290` (asserted) | `e2e/support/ledger-submission-backend.py`                                         | Yes                   |
| `selected-settlements-integrated.spec.ts`               | `FINANCE_T07_TEST_BACKEND`                     | `http://127.0.0.1:8297` (asserted) | `e2e/support/selected-settlement-backend.py`                                       | Yes                   |
| `credit-return-integrated.spec.ts`                      | `FINANCE_T11_TEST_BACKEND`                     | `http://127.0.0.1:8298` (asserted) | `e2e/support/credit-return-backend.py`                                             | Yes                   |
| `advance-corrections-integrated.spec.ts`                | `FINANCE_T12_TEST_BACKEND`                     | `http://127.0.0.1:8299` (asserted) | `e2e/support/advance-correction-backend.py`                                        | Yes                   |
| `settlement-corrections-integrated.spec.ts`             | `FINANCE_T13_TEST_BACKEND`                     | `http://127.0.0.1:8301` (asserted) | `e2e/support/settlement-correction-backend.py`                                     | Yes                   |
| `advance-cash-corrections-integrated.spec.ts`           | `FINANCE_T14_TEST_BACKEND`                     | External URL; port not asserted    | None                                                                               | No                    |
| `forgiveness-settlement-corrections-integrated.spec.ts` | `FINANCE_T15B_TEST_BACKEND`                    | `http://127.0.0.1:8301` (asserted) | `e2e/support/forgiveness-settlement-correction-backend.py` (present, unreferenced) | No                    |
| `receipt-credit-corrections-integrated.spec.ts`         | `FINANCE_T16B_TEST_BACKEND`                    | External URL; port not asserted    | None                                                                               | No                    |
| `attribution-corrections-integrated.spec.ts`            | `FINANCE_ATTRIBUTION_TEST_BACKEND`             | External URL; port not asserted    | None                                                                               | No                    |
| `date-corrections-integrated.spec.ts`                   | `FINANCE_DATE_CORRECTION_TEST_BACKEND`         | `http://127.0.0.1:8301` (asserted) | None (real backend)                                                                | No                    |
| `advance-cancellation-integrated.spec.ts`               | `FINANCE_ADVANCE_CANCELLATION_TEST_BACKEND`    | `http://127.0.0.1:8301` (asserted) | None (real backend)                                                                | No                    |
| `settlement-cancellation-integrated.spec.ts`            | `FINANCE_SETTLEMENT_CANCELLATION_TEST_BACKEND` | `http://127.0.0.1:8301` (asserted) | None (real backend)                                                                | No                    |

The 12 environment variables are:

- `FINANCE_SUBMISSION_TEST_BACKEND`
- `FINANCE_T07_TEST_BACKEND`
- `FINANCE_T11_TEST_BACKEND`
- `FINANCE_T12_TEST_BACKEND` (with optional `FINANCE_T12_TEST_PRODUCER` to
  override the default expected producer commit
  `d87550d839d2b45a9bb8d5c804016e0936e20163`)
- `FINANCE_T13_TEST_BACKEND`
- `FINANCE_T14_TEST_BACKEND`
- `FINANCE_T15B_TEST_BACKEND`
- `FINANCE_T16B_TEST_BACKEND`
- `FINANCE_ATTRIBUTION_TEST_BACKEND`
- `FINANCE_DATE_CORRECTION_TEST_BACKEND`
- `FINANCE_ADVANCE_CANCELLATION_TEST_BACKEND`
- `FINANCE_SETTLEMENT_CANCELLATION_TEST_BACKEND`

The last seven (`FINANCE_T14_TEST_BACKEND`, `FINANCE_T15B_TEST_BACKEND`,
`FINANCE_T16B_TEST_BACKEND`, `FINANCE_ADVANCE_CANCELLATION_TEST_BACKEND`,
`FINANCE_ATTRIBUTION_TEST_BACKEND`, `FINANCE_DATE_CORRECTION_TEST_BACKEND`, and
`FINANCE_SETTLEMENT_CANCELLATION_TEST_BACKEND`) were previously undocumented;
this guide is their first repository documentation.

### Python fixture servers

Six frontend-owned Python helpers live under `e2e/support/`. They import the
backend application and protected fixtures, so they are launched from the
backend repository root with its pinned Python environment and guarded
`TEST_DATABASE_URL`. Never point them at a development or production database;
stop other suites sharing that database and run schema-resetting helpers serially.

| Helper server (`e2e/support/`)                 | Port   | Producer/behavior                                                                                                         | Used by                                                                                     |
| ---------------------------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `ledger-submission-backend.py`                 | `8290` | Requires exact T02 producer `64667936120d47c6c7635812628f5c4667834ade`; resets/upgrades only guarded test DB              | `ledger-submissions-integrated.spec.ts`                                                     |
| `selected-settlement-backend.py`               | `8297` | Serves the T07 selected-settlement candidate using the guarded test database                                              | `selected-settlements-integrated.spec.ts`                                                   |
| `credit-return-backend.py`                     | `8298` | Serves the T11 credit-return candidate using the guarded test database                                                    | `credit-return-integrated.spec.ts`                                                          |
| `advance-correction-backend.py`                | `8299` | Requires exact T12 producer `d87550d839d2b45a9bb8d5c804016e0936e20163` (overridable through `FINANCE_T12_TEST_PRODUCER`)  | `advance-corrections-integrated.spec.ts`                                                    |
| `settlement-correction-backend.py`             | `8301` | Requires exact T13 producer `26290aeb2fbc125896c3687e284e8f055330f15f`; compatible with the committed correction workflow | `settlement-corrections-integrated.spec.ts`                                                 |
| `forgiveness-settlement-correction-backend.py` | `8301` | Serves a T15B browser identity through the backend's guarded test database via `prepare_postgres`                         | Unreferenced by any spec or other helper; the T15B spec expects a real backend on port 8301 |

The remaining opt-in specs have no frontend Python helper and expect an external
guarded backend: the T14, T16B, and attribution specs read their base URL from
the environment (no port assertion), while the forgiveness T15B, date-correction,
advance-cancellation, and settlement-cancellation specs assert port `8301`.
