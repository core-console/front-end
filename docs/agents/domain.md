# Domain docs

This repository has no frontend-owned `CONTEXT.md`, `CONTEXT-MAP.md`, or
`docs/adr/` directory. The backend repository is authoritative for backend-owned
Core Console identity/domain vocabulary and backend-owned identity and OpenAPI
architectural decisions; do not duplicate or redefine those concepts here.

## Where domain guidance lives

- [Finance v1 frontend interaction specification](../finance-v1-frontend-interaction-spec.md)
  owns Finance interaction behavior and UI terminology.
- [Finance design-authority index](../design/finance-v1/README.md) routes the
  authoritative specifications and visual constraints.
- [DESIGN.md](../../DESIGN.md) owns the Core Console shell and visual authority.
- [Archive index](../archive/README.md) holds non-authoritative historical slice
  records and the dated modernization review.
- [README.md](../../README.md) records the current stack, localization wording
  rules, and Finance integration status.

When naming a domain concept in an issue, proposal, test, or UI copy, use the
terms and localization rules in the authoritative documents above. If a
frontend-owned term or durable decision needs recording, document it beside the
current guidance in `docs/` rather than creating parallel vocabulary.
