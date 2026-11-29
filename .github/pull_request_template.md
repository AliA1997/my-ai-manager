## What and why

<!-- What does this change do for someone using see, and why? Link the issue or plan (docs/superpowers/plans/...). -->

## How I checked it

<!-- Commands you ran and what you saw. For UI changes, add a screenshot at 1440 and 390 px. -->

## Checklist

- [ ] `npm run typecheck && npm run lint && npm run format:check` pass
- [ ] `npm test` passes
- [ ] `npm run smoke` passes (and `npm run smoke:workflow` if stages changed)
- [ ] UI change: `npm run build:app && npm run test:ux` passes, and the [UX rubric](../docs/conventions/UX-RUBRIC.md) scores 28/30 or more with no failed gate
- [ ] Follows [STANDARDS.md](../docs/conventions/STANDARDS.md); rule IDs cited where relevant
- [ ] CHANGELOG.md has a line under `## [Unreleased]` for any user-visible change
- [ ] README or `see --help` updated if a command, flag or environment variable changed
- [ ] No tokens, sign-in links, `server.json` or personal paths in code, tests or screenshots
