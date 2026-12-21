# Repository modernization baseline

Reviewed on December 21, 2026. Version targets below describe this candidate;
recheck publisher metadata and compatibility before future upgrades.

## Toolchain ownership

- `.node-version` pins Node.js 26.15.1 for local development and both CI jobs.
  Node 26 (Lithium) is the active LTS line; Node 24 (Krypton) remains a
  maintenance LTS line.
- `package.json` owns the exact pnpm 12.30.1 pin through `packageManager`.
  CI reads that field without a second version declaration.
- `engines.node` records the supported Node 26 range (`>=26.15.1 <27`).
  `pnpm toolchain:check` verifies the actual runtime and pnpm against their
  authoritative pins, and runs first in the complete validation pipeline.
- pnpm 12.30.1 keeps lockfile format version 9 and records the managed pnpm
  release alongside the application graph. Those generated resolutions follow
  the manifest pin. The reviewed `allowBuilds` policy remains in place;
  dependency scripts remain denied except for esbuild, and `msw: false` keeps
  the worker refresh explicit.
- `minimumReleaseAgeExclude` records the reviewed same-day stable releases
  `msw@3.0.13` and `vite@8.4.5` under the package supply-chain age policy; keep
  fresh-release exceptions version-specific.
- CI action pins were refreshed to `actions/checkout` v7.0.1,
  `actions/setup-node` v7.2.0, `pnpm/action-setup` v6.1.1, and
  `actions/upload-artifact` v7.0.2; both jobs still read `.node-version` and
  `packageManager` directly.

## Dependency refresh and review

Direct runtime dependencies were refreshed to their current stable releases:
`@base-ui/react` 1.8.0 to 1.10.0, `@fontsource-variable/inter` 5.3.0 to 5.3.2,
`@tanstack/react-query` 5.104.0 to 5.108.9, `cn` 0.4.0 to 0.5.2,
`lucide-react` 1.49.0 to 1.94.0, `react` and `react-dom` 19.3.0 to 19.3.1,
`react-router` 8.4.0 to 8.5.5, `tw-animate-css` 1.4.0 to 1.5.0, and `zod`
4.6.6 to 4.6.7. `class-variance-authority` 0.7.1 was already current.

Direct development dependencies were refreshed to their current stable
releases: `@axe-core/playwright` 4.13.0 to 4.14.1, `@playwright/test` 1.63.0
to 1.66.1, `@redocly/cli` 2.57.0 to 2.97.0, `@tailwindcss/vite` and
`tailwindcss` 4.3.3 to 4.3.5, `@tanstack/react-query-devtools` 5.104.0 to
5.108.9, `@testing-library/jest-dom` 7.0.1 to 8.0.0,
`@testing-library/user-event` 14.6.7 to 14.6.15, `@types/node` 24.19.1 to
26.6.12, `@types/react` 19.3.0 to 19.3.4, `@typescript/native` (TypeScript)
7.0.2 to 7.1.2, `@vitejs/plugin-react` 6.1.1 to 6.3.1, `fake-indexeddb` 6.2.5
to 6.2.9, `jsdom` 30.1.1 to 31.3.0, `msw` 2.15.0 to 3.0.13, `orval` 8.39.0 to
8.54.0, `oxlint` 1.86.0 to 1.98.0, `prettier` 3.9.9 to 3.10.3, `shadcn`
4.23.0 to 4.24.1, `vite` 8.3.7 range to 8.4.5, and `vitest` 5.0.5 to 5.1.2.
`@faker-js/faker` 10.6.0, `@testing-library/dom` 10.4.2,
`@testing-library/react` 16.3.3, `@types/react-dom` 19.3.0,
`prettier-plugin-tailwindcss` 0.8.1, and the intentional
`@typescript/typescript6` 6.0.2 API alias were already current. Transitive
dependencies were refreshed within their parents' declared ranges; the
refreshed graph resolves patched `cross-spawn` 7.1.2 and `semver` 7.8.6/6.3.2.
No new override is needed for those packages.

Major-version and generator review:

- **MSW 3.0.13** is adopted. Vitest 5.1.2's `@vitest/mocker` accepts
  `msw: ^2.4.9 || ^3.0.0`. MSW 3 is ESM-only and requires Node.js 22.12 or
  newer, both satisfied here. Browser and Node setup now use
  `onUnhandledFrame`; handwritten browser and test modules use the documented
  `msw/http`, `msw/utils/delay`, `msw/utils/is-common-asset-request`, and
  `msw/experimental` entrypoints. The tracked worker was refreshed explicitly
  with `pnpm exec msw init public --save` to the 3.0.13 worker.
- **jsdom 31.3.0** requires Node.js `^22.22.2 || ^24.15.0 || >=26.0.0` and
  updates DOM/XPath behavior; the existing jsdom suite passes on Node 26.15.1.
- **@testing-library/jest-dom 8.0.0** requires Vitest 5 and Node.js 22 or
  newer; the project is on Vitest 5.1.2 and Node 26.15.1.
- **cn 0.5.2** requires Node.js 22 or newer and updates class-merging tables;
  the existing class-composition regressions pass.
- **Orval 8.54.0** regenerated the Fetch, Query, Zod, MSW, and Faker files with
  `pnpm api:generate`; the OpenAPI snapshot was not edited. Generated output
  now includes typed TanStack Query key tags, typed response envelopes, a
  built-in case-insensitive header helper, error-body parse causes, min/max
  schema constants, and mock `overrideResponse` parameters. Handwritten types
  were narrowed to the generated response envelopes where needed, and the
  request-header regression matrix remains the authority for the retained
  Orval Fetch patch.
- **Scalar Undici override retired.** Orval 8.54.0 depends on
  `@scalar/json-magic` `^0.24.3`, which resolves `undici` `^8.14.1`; the old
  `@scalar/json-magic@0.15.3>undici` override was removed and `pnpm audit`
  reports no known vulnerabilities after the transitive refresh.
- **Retained Orval Fetch patch** was carried to
  `patches/@orval__fetch@8.54.0.patch`. The new upstream `getHeaders` helper
  deduplicates across sources but still keeps repeated case-insensitive names
  within one `HeadersInit` source (for example a tuple or object containing
  `Content-Type` and `content-type`), which `Headers` then combines into a
  comma-separated value. The patch keeps the last value per case-insensitive
  name within each layer so the request-header regressions continue to pass.

The synchronized backend OpenAPI snapshot is unchanged. Normal development
and builds still use checked-in generated files; the drift gate generates only
into a temporary directory.

## Compatibility decisions and removal criteria

| Boundary                                      | Decision and condition for revisiting                                                                                                                                                                                                                                                                                    |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| MSW 3.0.13                                    | Adopt. Keep the tracked worker refreshed with `pnpm exec msw init public --save` and keep the install script denied. Revisit on the next MSW major after verifying Vitest mocker peers and browser/Node interception.                                                                                                    |
| TypeScript aliases                            | Retain TypeScript 7.1.2 for the CLI/compiler path and the TS6-compatible programming API alias (`@typescript/typescript6@6.0.2`). Current generator/tooling packages still consume the TS6 API; remove the compatibility alias only when their published versions support the TS7 API and generation/type-checking pass. |
| Orval Fetch patch                             | Carry the per-layer case-insensitive header merge fix to 8.54.0. Retire the patch when upstream keeps the last value per case-insensitive name within `Headers`, tuples, and records and the request-header regressions pass.                                                                                            |
| Required-only `anyOf` transformer             | Retain the backend-contract compatibility transformation. Orval 8.54's unrelated `anyOf` fixes do not establish equivalent handling of these schemas. Retire only after untransformed generation passes the existing contract regressions.                                                                               |
| Generated response parsing and mock overrides | Retain generated Zod parsing and deterministic Money/currency/month fixtures. No equivalent generator change has been established for the complete contract.                                                                                                                                                             |
| Test isolation and production guards          | Retain the two-worker limit, explicit test cleanup, strict unhandled frames, production worker removal, and artifact inspection. They enforce observed reliability and build requirements.                                                                                                                               |
| Finance lifecycle and focus mechanisms        | Retain cache freshness authority, replacement ownership, terminal deletion, focus handling, and Unicode ordering. These implement application behavior and accessibility.                                                                                                                                                |

No direct runtime or development dependency upgrade is deferred: all direct
dependencies are on their latest stable compatible releases at this review
date. The TypeScript API alias migration, Orval Fetch patch, and required-only
`anyOf` transformer remain explicitly retained compatibility boundaries with
the removal criteria above.

The synchronized backend OpenAPI snapshot and generated Fetch, Query, Zod,
MSW, and Faker files are reproducible from the checked-in snapshot with the
updated generator and formatter. Normal development and builds use checked-in
generated files; the drift gate generates only into a temporary directory.

## Verification gates

Run the pinned toolchain's frozen install, `pnpm peers check`, `pnpm dedupe
--check`, and `pnpm audit` to check installation and graph consistency.
`pnpm check` covers toolchain identity, API lint and deterministic generation,
formatting, linting, type-checking, all unit/integration tests, and production
build/artifact validation. `pnpm e2e` independently builds and exercises the
production preview, including keyboard/focus behavior and axe checks.

Results for this commit (verified locally from a clean checkout and in CI):

- Clean-checkout `pnpm install --frozen-lockfile`: succeeded with Node.js 26.15.1 and pnpm 12.30.1; the lockfile stayed unchanged.
- `pnpm check`: passed toolchain check, OpenAPI lint (7 existing warnings) and generated-client drift, Prettier, Oxlint (existing warnings only), TypeScript, 44 Vitest files / 1399 tests, production build, and the 42-file production artifact check.
- `pnpm peers check`, `pnpm dedupe --check`, `pnpm audit`: no peer dependency issues, dedupe check passed, and the audit reported no known vulnerabilities.
- Clean-checkout `pnpm e2e:install` and `pnpm e2e`: Playwright 1.66.1 Chromium installed; the full suite passed 268 tests with the 51 pre-existing skipped tests and 0 failures, including the 1024×900 expanded-sidebar stress matrix for long Money amounts and Category priority, Finance Overview at 1024px, and automated axe WCAG A/AA checks.
- `git diff --check` and clean-checkout generated/lockfile reproducibility: clean; regenerated client/schema/MSW/Faker output and the lockfile stayed unchanged after validation.
- No application business logic or backend-contract source changed; the only UI-related source edits adapt hand-written types and test synchronization to the regenerated Orval types and updated test tooling.

## Official references

- [Node release status](https://nodejs.org/en/about/previous-releases)
- [Node.js v26.15.1 release](https://nodejs.org/dist/v26.15.1/)
- [pnpm 12.30.1 release](https://github.com/pnpm/pnpm/releases/tag/v12.30.1)
- [Vitest 5 migration guide](https://vitest.dev/guide/migration/)
- [Vitest 5.1.2 mocker peer declaration](https://github.com/vitest-dev/vitest/blob/v5.1.2/packages/mocker/package.json)
- [MSW 2.x to 3.x migration guide](https://mswjs.io/docs/migrations/2.x-to-3.x)
- [MSW 3.0.0 release](https://github.com/mswjs/msw/releases/tag/v3.0.0)
- [Orval 8.54.0 release](https://github.com/orval-labs/orval/releases/tag/v8.54.0)
- [jsdom 31.3.0 release](https://github.com/jsdom/jsdom/releases/tag/31.3.0)
- [jest-dom 8.0.0 release](https://github.com/testing-library/jest-dom/releases/tag/v8.0.0)
- [Vite TypeScript path resolution](https://vite.dev/config/shared-options.html#resolve-tsconfigpaths)
