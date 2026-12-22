# Finance v1 design authority

## Authority

Start with the
[approved Finance interaction specification](../../finance-v1-frontend-interaction-spec.md)
and the repository's [Finance visual authority](../../../DESIGN.md#finance-v1-authority).
For the current backend/OpenAPI integration status and implemented Finance
routes, read the [Finance integration status](../../../README.md#finance-integration-status).

The approved interaction specification owns Finance v1 frontend workflows,
interaction behavior, user-facing state transitions, navigation semantics,
required responsive behavior, and state presentation. `DESIGN.md`, the existing
Core Console shell, checked-in shadcn components, and semantic design tokens own
the global visual and implementation constraints within which Finance is built.

Finance v2 workflows (Participants, Advances, Repayments, corrections, and
cancellations) build on the same visual and interaction foundations. Their
current status is summarized in the
[README](../../../README.md#finance-integration-status), while the archived
Finance slice notes indexed in the [archive](../../archive/README.md) are
non-authoritative historical implementation and acceptance records rather than
current authority.

The 13 historical Finance v1 PNG mockups have been retired. They no longer
define current UI authority for information architecture, page composition,
major desktop layout relationships, or visual direction. Follow the approved
specifications and `DESIGN.md` for those requirements.

Spacing, density, borders, radii, typography, responsive behavior, and component
composition may be refined toward a neutral, restrained, data-dense enterprise
UI similar in character to PrimeVue. Continue using the existing React, shadcn,
and design-token system; do not introduce PrimeVue or another UI framework.
