# Issue tracker: GitHub

Issues and PRDs for this repository are tracked in GitHub Issues. Use the `gh`
CLI from inside this clone; it infers the repository from `git remote -v`.
Pull requests are review and delivery surfaces and should link relevant issues.

## Conventions

- **Create an issue**: `gh issue create --title "..." --body "..."`.
- **Read an issue**: `gh issue view <number> --comments`.
- **List issues**: `gh issue list --state open --json number,title,body,labels,comments`.
- **Comment**: `gh issue comment <number> --body "..."`.
- **Labels**: `gh issue edit <number> --add-label "..."` or `--remove-label "..."`.
- **Close**: `gh issue close <number> --comment "..."`.

PRs and issues share GitHub's number space; resolve a bare `#42` with
`gh pr view 42` and fall back to `gh issue view 42` when needed.
