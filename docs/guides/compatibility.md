# Compatibility boundaries

This guide owns the repository's durable compatibility boundaries and their
removal criteria. The dated December 2026 dependency refresh and its verification
counts are preserved in the
[modernization archive](../archive/modernization-2026-12.md) as non-authoritative
history. Version targets describe the current candidate; recheck publisher
metadata and compatibility before future upgrades.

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

## Retained Orval Fetch patch

**Retained Orval Fetch patch** was carried to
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
