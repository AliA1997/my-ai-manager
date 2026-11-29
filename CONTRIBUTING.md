# Contributing to My AI Manager

Thanks for helping. This file covers running see from a clone, the checks to run before a pull request, and where the code lives. For using the installed `see`, read the [README](README.md).

## Contents

- [Set up](#set-up)
- [Run it](#run-it)
- [Working on the pages](#working-on-the-pages)
- [Tests and checks](#tests-and-checks)
- [Coding standards and UX rubric](#coding-standards-and-ux-rubric)
- [Changelog](#changelog)
- [Pull requests and issues](#pull-requests-and-issues)
- [Source layout](#source-layout)

## Set up

You need **Node.js 22.13+** (see uses the built-in `node:sqlite`) and npm. `npm run test:ux` also needs Google Chrome installed; it never downloads a browser.

```
git clone https://github.com/AliA1997/my-lavish.git
cd my-lavish
npm install
npm run build:app   # builds the React pages into public/app (needed once, and after changing src/)
npm link            # puts `see` (and `see-plan`) on your PATH, pointing at this clone
```

Without `npm link`, run `node bin/see-plan.js <args>` instead of `see <args>`.

Until `npm run build:app` has run, the server answers every page with `503` and the hint "The My AI Manager pages are not built yet". `npm test` and `npm pack` run the build for you.

## Run it

```
npm start
```

`npm start` builds the pages, runs `npm link` if `see` is not on your PATH yet, opens the dashboard, and keeps the server running in this terminal. Press `q` or Ctrl+C to stop it. If another `see` server (from a different state folder) holds the port, it asks before stopping it; `npm start -- --force` skips the question, or set `MY_LAVISH_PORT` to use another port.

To try the review loop by hand:

```
node bin/see-plan.js examples/plan.html          # opens the review page (or `see examples/plan.html` after npm link)
node bin/see-plan.js poll examples/plan.html     # in a second terminal: waits for your feedback
node bin/see-plan.js end examples/plan.html
node bin/see-plan.js stop
```

[examples/README.md](examples/README.md) describes every example file.

## Working on the pages

The pages (dashboard, review, Claude logs, errors, notifications, help) are a React app in `src/`. After editing it:

1. Run `npm run build:app`.
2. **Restart the server:** `see stop`, then open the page again. The server lists the built files when it starts, so a rebuild is not picked up by a running server.

The same applies to server code (`src/server.js` and friends): the running server keeps the old code until `see stop`.

To keep your work away from your everyday sessions, run with your own folders and port, for example `MY_LAVISH_STATE_DIR=/tmp/see-dev MY_LAVISH_DATA_DIR=/tmp/see-dev/data MY_LAVISH_PORT=4390 see examples/plan.html`.

## Tests and checks

| Command                  | What it does                                                                                                                                                        |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm test`               | Unit tests (`test/` and `src/tests/`), after building the pages                                                                                                     |
| `npm run smoke`          | The full loop against a throwaway server; prints `SMOKE OK`                                                                                                         |
| `npm run smoke:workflow` | All four stages with a fake Claude; prints `WORKFLOW SMOKE OK`                                                                                                      |
| `npm run test:ux`        | The [UX rubric](docs/conventions/UX-RUBRIC.md) browser checks in your installed Chrome, at 1440 and 390 px, light and dark, with axe. Run `npm run build:app` first |
| `npm run build:sea`      | Builds `dist/see-plan[.exe]`, the standalone executable                                                                                                             |
| `npm run smoke:bin`      | The full loop against that executable                                                                                                                               |

**Before every commit**, run:

```
npm run typecheck && npm run lint && npm run format:check
```

`npm run format` fixes formatting. Prettier checks `src/**/*.{ts,tsx,css}` and JSON files (see `.prettierignore`); ESLint runs on `src` with no warnings allowed. CI runs the tests, both smokes, `test:ux` and the executable smoke, but not typecheck, lint or format, so run those yourself.

## Coding standards and UX rubric

- [docs/conventions/STANDARDS.md](docs/conventions/STANDARDS.md): the coding rules (frontend, backend, security, performance, accessibility, developer experience). Every rule has an ID such as `FE-3` or `SEC-7`.
- [docs/conventions/UX-RUBRIC.md](docs/conventions/UX-RUBRIC.md): 30 pass/fail checks; a change passes at 28 or more, with three gates.

Cite the rule and indicator IDs in reviews and commit notes.

## Changelog

Every user-visible change gets a line in [CHANGELOG.md](CHANGELOG.md), under `## [Unreleased]` until it ships. Releases look like this:

```
## [4.3.1] - 2026-11-26

One or two sentences on what the release is about. Say whether it is breaking.

### Added
- **The new thing, in bold.** What it does, in plain words.

### Changed
### Fixed
### Removed
```

Use only the headings you need, newest release first. Write for someone using see, not for someone reading the diff.

## Pull requests and issues

- Branch from `main`; open the pull request against `main`. The [pull request template](.github/pull_request_template.md) lists what to check.
- Report a bug with the [bug report template](.github/ISSUE_TEMPLATE/bug_report.md). Include `see --version` and the output of `see paths`, and never paste a sign-in link or `server.json`.

## Source layout

The code is grouped by context. Server-side files are plain ES modules (`.js`); the React pages are TypeScript (`.ts`, `.tsx`).

| Context                                                  | Files                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Review session**: open, annotate, poll, reply, end     | `src/session-store.js` (`state.json`), `src/server.js` (HTTP and WebSocket routes), `src/outputs.js`, `src/artifact-path.js`, `src/artifact-watcher.js`, `src/revisions.js`, `src/html-transform.js`, `src/plan-markdown.js`, `src/markdown.js`, `src/feedback-log.js`, `src/chrome-page.js`; `public/sdk.js` (annotation inside the page), `public/output-render.js`; `src/routes/session.tsx`, `src/components/session/`, `src/lib/session*.ts`, `src/lib/agent-html.ts`, `src/lib/snapshot.ts` |
| **Feature workflow**: the four stages                    | `src/workflow-store.js`, `src/stages.js`, `src/claude-launcher.js` (Connect Claude); `src/components/session/WorkflowBar.tsx`, `src/components/home/` (features, New feature)                                                                                                                                                                                                                                                                                                                     |
| **Error log**: logged errors, Claude logs, notifications | `src/error-store.js` (local or Pinecone), `src/error-log.js`, `src/vector-cache.js`, `src/severity.js`, `src/redact.js`, `src/claude-log.js`, `src/project.js`, `src/project-store.js`, `src/data-routes.js`; `helpers/` (the `data/` folder: `data-hub.js`, `domain-store.js`, `data-config.js`, `data-dir.js`, `pagination.js`, `session-filter.js`); `src/routes/{errors,logs,notifications}.tsx`, `src/components/{errors,logs,notifications}/`                                               |
| **Identity and access**: token, cookie, sign-in          | `src/auth.js` (token, browser key, runtime file), the auth and Host checks in `src/server.js`                                                                                                                                                                                                                                                                                                                                                                                                     |
| **CLI**                                                  | `bin/see-plan.js`, `src/cli.js` (commands and output), `src/guidance.js` (help text, `design`, playbooks), `src/toon.js` (TOON output), `src/version.js`                                                                                                                                                                                                                                                                                                                                          |
| **Platform shell**: folders, windows, browser, build     | `src/paths.js`, `src/environment.js`, `src/open-url.js`, `src/server-launcher.js`, `src/console-log.js`, `src/async-mutex.js`, `src/app-shell.js`, `src/assets.js`, `src/sea-main.js`; `src/main.tsx`, `src/router.tsx`, `src/routes/__root.tsx`, `src/components/shared/`, `src/styles.css`; `scripts/` (build, smoke, UX check)                                                                                                                                                                 |

Tests live in `test/` (server and CLI, `*.test.js`) and `src/tests/` (the React pages). Plans and specs live in `docs/superpowers/`.
