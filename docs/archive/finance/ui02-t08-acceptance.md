# UI-02 T08 desktop reconciliation integration acceptance

> **Archived non-authoritative history.** This note preserves the UI-02 T08 validation evidence captured before issue #85. The #85 follow-up later changed exceptional Transaction history rendering: Money wraps at grouping boundaries where possible while preserving exact digits, sign, decimal fraction, currency, and right alignment, and Category takes priority over the note excerpt when space is tight. Current rules are in the [interaction specification](../../finance-v1-frontend-interaction-spec.md) sections 10.1 and 15.3; see the [Finance integration status](../../../README.md#finance-integration-status) for current repository guidance.

This note records the integrated verification for frontend issue #75 under the
parent [UI-02 reconciliation issue #67](https://github.com/core-console/front-end/issues/67).
The approved
[interaction specification](../../finance-v1-frontend-interaction-spec.md), the
[Finance design authority](../../design/finance-v1/README.md), and the existing shell,
localization, exact Money, identity, generated contract, and submission
safeguards remain authoritative. This is frontend-only verification; no live
financial writes, backend changes, generated-contract edits, or durable-storage
changes were made.

## Boundary fix: T05 follow-up

`transaction-edit-dialog.tsx` previously computed a missing original Account
only while the Accounts query was settled (`isSuccess`, not fetching, not
refetch-error). During a background Accounts refetch, `accountsSettled` became
false and the already confirmed missing original fell back to a selectable
option until the refetch completed. The save preflight still rejected the
missing ID before a PUT, but the option visually and interactively became
available in the meantime.

The edit dialog now keeps the original unavailable whenever the last successful
Accounts list does not contain it. A pending or failed background refresh keeps
that unavailable state, and only a fresh successful response that includes the
Account restores the option. Active/archived original-role rules, fresh
submission preflight, draft/focus preservation, and exact IDs are unchanged.

Evidence:

- Regression test:
  `src/routes/finance-transaction-detail.test.tsx` —
  "keeps a confirmed-missing original transfer destination unavailable through
  pending and failed refreshes until a fresh success restores it". It holds an
  in-flight Accounts refetch, verifies the disabled unavailable option,
  preserved replacement value/note/focus, verifies a failed refresh keeps the
  select and save disabled, verifies a fresh successful refresh still missing
  keeps the option disabled and blocks PUT with the localized error, and then
  verifies a fresh successful response containing the Account enables it and
  saves the exact replacement body.
- Browser evidence:
  `e2e/ui-02-integration.spec.ts` integrated journey holds a background Accounts
  refetch after selecting a valid replacement, confirms the missing original
  option stays disabled, keeps the draft/note focus, saves only the legal
  replacement body, and restores edit-trigger focus.
- Before/after option state and screenshots are listed below.

## Acceptance matrix — 900px height with visible filters

Conditions for every row: viewport height `900` CSS px, default zoom, loaded
Inter fonts, Transactions route with the filter form visible at rest and scroll
position `0`, no alerts. Both sidebar states were measured: expanded `240px`
and collapsed `56px`.

### Ordinary fixture

Fixture: short Ledger name `个人收支`; 24 records in backend order; four
recurring five-row groups of Expense, Income, Internal Transfer, archived USD
Expense, and Balance Adjustment, plus four JPY Expenses; compact distinct
Account/Category names and short notes; CNY, JPY, and USD represented.

| Width | Sidebar | Complete visible rows | Loaded rows | Filters visible | Horizontal overflow |
| ----- | ------- | --------------------- | ----------- | --------------- | ------------------- |
| 1024  | 240px   | 7                     | 24          | yes             | none                |
| 1024  | 56px    | 8                     | 24          | yes             | none                |
| 1280  | 240px   | 10                    | 24          | yes             | none                |
| 1280  | 56px    | 10                    | 24          | yes             | none                |
| 1440  | 240px   | 10                    | 24          | yes             | none                |
| 1440  | 56px    | 10                    | 24          | yes             | none                |
| 1920  | 240px   | 10                    | 24          | yes             | none                |
| 1920  | 56px    | 10                    | 24          | yes             | none                |

This meets the parent minimum of 5 complete ordinary rows at 1024px expanded
and 8 at 1280/1440/1920px, plus the collapsed-sidebar observations. Automated
axe WCAG A/AA checks passed at every condition.

### Stress fixture

Fixture: 6 exceptional records including a 30-integer-digit CNY Money value, long
reference names, a long note excerpt, duplicate Account names, a real Category
named `未分类`, an active name colliding with the archived label, an archived USD
Expense, and multiple currencies. Density is deliberately not enforced on
exceptional records; the row still grows rather than clipping facts.

| Width | Sidebar | Complete visible rows | Loaded rows | Filters visible | Table/cell/row/page overflow |
| ----- | ------- | --------------------- | ----------- | --------------- | ---------------------------- |
| 1024  | 240px   | 1                     | 6           | yes             | none                         |
| 1024  | 56px    | 4                     | 6           | yes             | none                         |
| 1280  | 240px   | 5                     | 6           | yes             | none                         |
| 1280  | 56px    | 6                     | 6           | yes             | none                         |
| 1440  | 240px   | 6                     | 6           | yes             | none                         |
| 1440  | 56px    | 6                     | 6           | yes             | none                         |
| 1920  | 240px   | 6                     | 6           | yes             | none                         |
| 1920  | 56px    | 6                     | 6           | yes             | none                         |

Exact stress assertions also confirmed the full
`123,456,789,012,345,678,901,234,567,890.01 CNY` value and both Category
identity disambiguations (`未分类` real Category vs unclassified allocation).
Automated axe WCAG A/AA checks passed at every condition.

Raw matrix records and screenshots are produced by the two `acceptance matrix`
tests in `e2e/ui-02-integration.spec.ts` at
`.agent/t08/acceptance-matrix-ordinary.json`,
`.agent/t08/acceptance-matrix-stress.json`, and
`.agent/t08/screenshots/matrix-{ordinary,stress}-{width}-{240,56}.png`.

## Integrated reviewer journey

`e2e/ui-02-integration.spec.ts` runs one continuous Chromium journey at
1280×900 through the combined Transactions and Overview shell:

1. Confirms the expanded shell, Finance navigation current destination,
   Ledger context, visible filters, and 8 loaded rows.
2. Selects two same-name Accounts and confirms distinct applied summaries with
   exact Account IDs and distinct result sets (8 vs 1 rows); keeps drafts local
   until Apply.
3. Rejects a reversed date range inline, focuses the first invalid date, keeps
   the URL/results unchanged, then clears filters.
4. Fails an append with a synthetic 503, keeps the 8 loaded rows, retries the
   same cursor, appends 4 rows, and announces unique additions.
5. Verifies cross-page ambiguity: two identical financial-context Transactions
   across pages both gain Transaction ID disambiguation after append, and the
   duplicate-name Account cell keeps its exact ID.
6. Opens detail by keyboard on a later-page row, verifies the full note and
   Transaction ID, returns with browser Back to the preserved 12 rows, scroll
   position, and focused row link, then uses browser Forward and the stable
   `返回 Transactions` link.
7. Holds a background Accounts refetch while editing an Internal Transfer whose
   original destination is confirmed missing: the unavailable option stays
   disabled, the replacement selection, note, and focus stay intact, no invalid
   PUT is sent, saving the legal replacement sends the exact body, history
   updates, and focus returns to the row menu trigger.
8. Cancels the independent Delete confirmation with Escape and restores the
   row-menu trigger, then confirms deletion; the row disappears and the DELETE
   request is observed.
9. Navigates through the Finance navigation to Overview, keeps a Quick Entry
   draft, opens the shared Balance Adjustment edit dialog, receives a synthetic
   `account_balance_changed` conflict, refreshes authoritative context from
   `20.00 CNY` to `24.00 CNY`, preserves target/note, focuses the target for
   explicit review, and submits a second reviewed PUT using the fresh expected
   balance. The dialog closes, the selected-day item updates, and the selected
   date, Quick Entry draft, and submit availability remain intact.

A second synthetic-response test in the same spec distinguishes an uncertain
Transaction creation (`结果未知`, unresolved journal, explicit retry replays
exactly the original idempotency key and body) from a confirmed creation whose
resource refresh fails (`已确认 Transaction 创建成功。无法刷新 Transaction
列表...`, no second POST, separate recovery refresh action that later confirms
the resource). All deliberate 503/409 failures are matched by exact status,
status text, and request URL; no unexpected `pageerror` or `console.error`
occurred.

## Localized portal and recovery checks

- Transaction history, filter form/status, row menus, edit/create/delete
  dialogs, alerts, and recovery surfaces assert `lang="zh-CN"` or localized
  accessible names while fixed English glossary terms and currency codes are
  marked `lang="en"`.
- Existing focused route and browser suites verify localized validation and
  recovery for filters, detail unavailable/retry, ordinary create/edit/delete,
  Internal Transfer conflicts and missing Accounts, Balance Adjustment context
  conflict/failure/noChange, and shared Overview dialogs.
- Portal language and focus containment/restoration are exercised by the
  integrated journey (edit dialog, delete alert dialog, Balance Adjustment
  dialog) and by the existing deletion, dialog, transfer, and adjustment specs.
- Recovery labels verified include `Finance 提交记录`, `重试原始提交`,
  `确认结果`, `刷新 Transaction 列表`, localized unknown/confirmed copy, and
  native dialog/menu labels.

## Manual accessibility observations

Observed interactively through the Chromium journey and focused specs:

- Keyboard Tab order reaches the Finance navigation, filters, applied summary,
  record menu, table links/overflow menus, and dialog controls in logical order;
  Enter/Space activates native controls; Escape closes menus/dialogs without
  submitting.
- Delete confirmation places initial focus on Cancel, returns focus to the
  invoking row menu trigger on cancel, and the edit dialog restores the invoking
  control after save/cancel. The missing-Account background refresh does not
  steal focus from the edited note.
- Accessible names include kind, date, and Transaction ID for row actions;
  duplicate resources expose exact Account/Category IDs; dialogs expose names
  and descriptions; busy and error states are exposed via `aria-busy`,
  `aria-invalid`, `aria-errormessage`, and status/alert roles.
- Automated axe WCAG 2 A/AA, 2.1 A/AA, and 2.2 AA checks reported zero
  violations on the measured matrix and journey states.
- Not verified: a live screen-reader walkthrough (NVDA/JAWS/VoiceOver) and
  browser zoom/text-spacing beyond the tested default zoom.

## Screenshots and artifacts

Local, gitignored evidence lives under `.agent/t08/`:

- `.agent/t08/screenshots/before-t05-missing-account-in-flight.png` and
  `after-t05-missing-account-in-flight.png` — 1280×900, expanded sidebar,
  Internal Transfer edit dialog while the Accounts background refetch is held.
- `.agent/t08/before-t05-option-state.json` records the pre-fix option state:
  `disabled: false`, text `备用账户 · CNY`.
- `.agent/t08/after-t05-option-state.json` records the post-fix option state:
  `disabled: true`, text `备用账户（Account ID 22222222-2222-4222-8222-222222222299）（不可用）`.
- `.agent/t08/screenshots/matrix-ordinary-*.png` and
  `matrix-stress-*.png` — 16 acceptance matrix captures at 900px height.
- `.agent/t08/screenshots/journey-*.png` — history appended, in-flight missing
  Account edit, delete confirmation, Overview conflict review, Quick Entry
  intact, uncertain submission, and confirmed refresh-failed recovery.
- `.agent/t08/acceptance-matrix-ordinary.json` and
  `acceptance-matrix-stress.json` — condition-by-condition row counts and
  fixture descriptions.

The before capture was produced by temporarily restoring the prior
`accountsSettled` check, building, running the same deterministic fixture, and
then restoring the fix; source at the published commit contains only the fix.

## Validation

Run against the final source content:

- `pnpm check`: passed — toolchain check, OpenAPI lint/drift (7 existing
  warnings), Prettier, Oxlint (existing warnings only), TypeScript, **44 Vitest
  files / 1398 tests passed**, production build and production build check.
- `pnpm exec vitest run src/routes/finance-transaction-detail.test.tsx
--testTimeout=15000`: **1 file / 140 tests passed** (includes the held-refresh,
  failed-refresh, and fresh-restore regression).
- `pnpm exec playwright test e2e/ui-02-integration.spec.ts --reporter=line`:
  **4 passed** (ordinary matrix, stress matrix, integrated journey, uncertain
  vs failed-refresh synthetic responses), including all axe checks.
- `pnpm e2e --reporter=line`: **268 passed, 51 skipped, 0 failed** across the
  full Chromium suite, including all existing UI-02 history/filter/detail/
  dialog/transfer/adjustment/deletion/submission specs. The 51 skipped are the
  pre-existing conditional/real-backend integration scenarios.
- `git diff --check`: clean.

No live financial writes were performed; all API state is deterministic
synthetic routing in Vitest/MSW and Playwright. The changes are frontend-only
and do not touch Backend, Database, OpenAPI, generated API code, durable
submission storage, CI rules, or validation infrastructure, so no protected
validation process was triggered.

## Remaining gaps

- No real backend/PostgreSQL commit, delivered producer/consumer acceptance, or
  production activation was qualified; synthetic fixtures prove browser
  behavior only.
- Chromium only; Firefox/WebKit and physical mobile widths below 1024px are
  outside Finance v1 scope and unverified.
- Manual screen-reader/AT walkthrough is still unverified beyond accessible
  name/role/focus assertions and automated axe checks.
- Real authenticated Keycloak/APISIX deployment behavior remains deferred.
- The stress fixture intentionally shows fewer complete rows; no density
  guarantee is made for exceptional content.
