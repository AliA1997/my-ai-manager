# My AI Manager (my-lavish-axi)

My AI Manager is a CLI built for AI agents. The agent writes an HTML artifact (a plan, diagram, table, report) and runs `see <file.html>`. A local browser page opens; the human clicks elements or selects text to leave notes, chats, and presses **Send to Agent**. Meanwhile the agent waits in `see poll <file.html>`, which returns the feedback as structured data.

This is a small re-implementation of the core loop of [lavish-axi](https://github.com/kunchenguid/lavish-axi).

> **Names used in this project.** The product is **My AI Manager** (the name in the app's nav and page titles). The command is **`see`**; `see-plan` is an alias that does the same thing, and the release files and folders still use `see-plan`. The installers put the binary in **`~/.see-plan/bin`**. The repository is **`AliA1997/my-lavish`** on GitHub (the npm package is `my-lavish-axi`), and the Claude Code skill is **`my-lavish`**.

## Contents

- [What problems it solves](#what-problems-it-solves)
- [Install](#install)
- [Quick start](#quick-start)
- [Connect Claude: sign in](#connect-claude-sign-in)
- [Leaving notes, with a mouse or the keyboard](#leaving-notes-with-a-mouse-or-the-keyboard)
- [Colour themes](#colour-themes)
- [Use it from an agent](#use-it-from-an-agent)
- [Run a feature through four stages](#run-a-feature-through-four-stages)
- [How it works](#how-it-works)
- [CLI reference](#cli-reference)
- [Working with Claude from the page](#working-with-claude-from-the-page)
- [Several outputs in one review](#several-outputs-in-one-review)
- [Starting the server, and running without a desktop](#starting-the-server-and-running-without-a-desktop)
- [Error logs](#error-logs)
- [Where data lives](#where-data-lives)
- [Environment variables](#environment-variables)
- [Security](#security)
- [Troubleshooting](#troubleshooting)
- [Upgrading](#upgrading)
- [Contributing](#contributing)
- [Differences from lavish-axi](#differences-from-lavish-axi)
- [License](#license)

## What problems it solves

- **Chat is a poor place to review a plan.** Long plans, comparisons, and diagrams scroll away in a terminal. Here the agent shows them as a real web page the human can read at a glance.
- **Feedback on "that part" is hard to give in text.** Saying "the third step in section 2" is slow and easy to get wrong. The human clicks the exact element or selects the exact text, and the note arrives with its CSS selector and text attached, so the agent knows what it refers to.
- **The agent has no way to wait for a person.** `poll` blocks until the human presses **Send to Agent** (or ends the session), then returns the feedback as structured data with a `next_step`. The agent does not have to guess when the human is done.
- **Revisions are hard to follow.** When the agent edits the HTML, the page reloads in place and the agent's reply appears in the same chat, so the review stays in one place across rounds.
- **No accounts, no cloud.** Everything runs on `localhost` and stays on your machine (unless you turn on the optional Pinecone error store).

## Install

**1. One-line installer (recommended).** Downloads the latest release, checks its SHA-256, installs to `~/.see-plan/bin`, and puts it on your PATH. No Node.js needed.

```powershell
# Windows (PowerShell)
irm https://github.com/AliA1997/my-lavish/releases/latest/download/install.ps1 | iex
```

```sh
# macOS / Linux
curl -fsSL https://github.com/AliA1997/my-lavish/releases/latest/download/install.sh | sh
```

Open a new terminal (or run `exec $SHELL`), then run `see --version`.

- **Also install the Claude Code skill** (`~/.claude/skills/my-lavish`): set `$env:SEE_PLAN_INSTALL_SKILL = "1"` before the PowerShell line, or append `-s -- --install-skill` to `sh`.
- **Upgrading:** run the same line again. It replaces the older release, stops its server, puts `see` and `see-plan` first on your PATH, and opens the dashboard. Set `SEE_PLAN_NO_OPEN=1` to skip opening it.
- **Pin a version** instead of taking the latest: set `SEE_PLAN_VERSION` to a release tag before the one-liner (`$env:SEE_PLAN_VERSION = "v4.3.1"` in PowerShell, `curl … | SEE_PLAN_VERSION=v4.3.1 sh`), or pass `--version v4.3.1` to `install.sh` (`-Version v4.3.1` to `install.ps1`). To pin the installer script too, download it from the tag: `https://github.com/AliA1997/my-lavish/releases/download/v4.3.1/install.sh`.

**2. Manual download.** Get `see-plan-<platform>.zip` or `.tar.gz` from [Releases](https://github.com/AliA1997/my-lavish/releases), [check it against `SHA256SUMS`](#checking-a-download), and put `see` on your PATH. Builds: Windows x64, Linux x64, macOS arm64, macOS x64.

> The executables are **not code-signed yet**, so Windows SmartScreen or macOS Gatekeeper may warn the first time. See [Troubleshooting](#windows-protected-your-pc-or-macos-cannot-verify-the-developer).

**3. npm** (needs **Node.js 22.13+**): `npm install -g github:AliA1997/my-lavish`

To work on see itself from a clone, follow [CONTRIBUTING.md](CONTRIBUTING.md).

A browser is needed only for the human side; use `--no-open` to skip launching it.

**WSL (Ubuntu on Windows):** install with the `sh` one-liner _inside_ WSL and keep your projects in the WSL home (`~/projects`), not under `/mnt/c`: file watching and live reload are unreliable there. The page opens in your Windows browser (`wslview`, then `explorer.exe`); if neither works, see prints a link to paste. **Connect Claude** runs Claude headless inside WSL with your Claude Code login; no window opens.

## Quick start

This uses the installed `see`. Make a tiny page to review:

```sh
# macOS / Linux / WSL
cat > hello.html <<'EOF'
<!doctype html><html lang="en"><body style="background:#fff;font-family:sans-serif">
<h1>Hello</h1><p>Click this paragraph and leave a note.</p></body></html>
EOF
```

```powershell
# Windows (PowerShell)
'<!doctype html><html lang="en"><body style="background:#fff;font-family:sans-serif"><h1>Hello</h1><p>Click this paragraph and leave a note.</p></body></html>' | Set-Content -Encoding utf8 hello.html
```

Then:

```
see                   # opens the dashboard; starts the local server first if it is not running, and says so
see hello.html        # opens the review page for hello.html
see poll hello.html   # in a second terminal (this is the agent's side): waits for your feedback
```

On the page, click the paragraph, type a note, and press **Send to Agent**. The poll prints your note with its selector and a `next_step`. Reply and wait again with `see poll hello.html --agent-reply "Done."`.

When you are finished:

```
see end hello.html    # ends the review session
see stop              # stops the background server (any later command starts it again)
```

`see --help` lists every command, and the dashboard's **Help** page (`/help`) shows the same list. For a bigger example, open `examples/plan.html`; the [examples README](examples/README.md) explains each file.

## Connect Claude: sign in

Connect Claude uses the Claude Code login on the computer where the server runs. There is no token to create or paste. Sign in once with your company's Claude account (enterprise SSO):

```sh
# 1. Install Claude Code (skip if `claude --version` works)
npm install -g @anthropic-ai/claude-code

# 2. Sign in with your company's Claude account (opens your browser), then type /exit
claude
```

If Claude is not signed in, Connect Claude reports `CLAUDE_NOT_SIGNED_IN` with the same steps. see passes its environment to `claude` unchanged and never adds credentials, so any login Claude Code already supports (enterprise SSO, an API key, Bedrock or Vertex settings) also works.

Full details: [docs/connecting-claude.md](docs/connecting-claude.md).

**How the connection works.** There is no terminal window and no polling:

- Connect Claude starts a headless conversation: `claude -p --output-format json --session-id <uuid> --permission-mode acceptEdits`, signed in with the local `claude` login. The prompt goes on stdin, never on a command line.
- Each batch of feedback you send from the page runs the next turn (`--resume <uuid>`). Claude's reply appears in the chat when the turn ends. Feedback sent during a turn waits for the next one. A failed turn puts your notes back.
- The server listens to **every** Claude session on the computer: one recursive file watch on `~/.claude/projects` (or `$CLAUDE_CONFIG_DIR/projects`). Each transcript change is pushed to open pages on `/api/claude-events` (Server-Sent Events), so the Claude log updates the moment Claude writes.
- `acceptEdits` lets Claude edit files in the repo. Anything else it asks for (shell commands, web) is denied, because nobody is there to approve it. see never passes a permission-bypass flag.

**What it costs.** Be clear about what you are spending:

| | Connect Claude |
|---|---|
| What runs | one `claude -p` turn per batch of feedback, plus one to open the session |
| Billing on your company's Claude plan | counts toward the plan's usage limits; **nothing is billed per token** |
| Billing if Claude Code uses an API key | pay-as-you-go, at the "API price" shown |
| Where you see it | the **Claude usage** panel on each review: turns, tokens in (including cache reads), tokens out, the last turn, and the API-equivalent price; plus the whole transcript's totals |
| API | `GET /api/<key>/usage` returns the same numbers |

A turn re-reads the conversation, so tokens in grow as the session gets longer; most of them are cache reads, which cost less on the API and use less of a plan's limits. Ending a session and starting fresh resets that.

## Leaving notes, with a mouse or the keyboard

- **Mouse:** click any element, or select text, then type the note and press Enter to queue it. **Send to Agent** sends everything queued.
- **Keyboard:** press Tab to move into the page, then Tab or the arrow keys to move between elements (the focused one is outlined). Press **Enter** to comment on it; Esc closes the note box.
- **Ctrl+I** (Cmd+I on macOS) toggles **Mode: Interact**, where clicks and keys reach the page so prototypes work. Press it again to go back to taking notes. In Interact mode, Alt-click still takes a note.

## Colour themes

Pick a theme in the bar at the top of any page: **Default (system)**, **White**, **Dark**, **Monochrome** or **Black Blue**. The choice is kept in this browser and applies to every open tab. With no choice, the app follows your system's light or dark mode. Code in Markdown plans follows the theme's light or dark side; HTML plans keep their own colours.

## Use it from an agent

Copy `skills/my-lavish/` into your agent's skills folder (for Claude Code: `~/.claude/skills/my-lavish/`). The installers do this with `-InstallSkill` / `--install-skill`. The skill tells the agent how to poll (and re-poll every 1:50), to follow each `next_step`, when to end a session, and how the four stages work.

To attach a Claude Code session from the command line, pass its id (the file name of a `~/.claude/projects/<project>/<id>.jsonl`): `see examples/plan.html --claude-session <session-uuid>`. If the session was ended earlier, add `--reopen`.

## Run a feature through four stages

```
see feature start export-csv --requirements reqs.md --with-claude
```

This writes `export-csv.requirements.md` and a placeholder `export-csv.plan.md`, opens the Plan stage, and starts Claude to write the plan. Each stage has its own page and its own fresh Claude session:

| Stage          | Page you review             | Claude's job                                                          | Done when                                                                      |
| -------------- | --------------------------- | --------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Plan           | `<name>.plan.md`            | Write the plan from the requirements                                  | You press **Approve plan**                                                     |
| Interrogation  | `<name>.interrogation.html` | Ask numbered questions with recommended answers, then update the plan | You approve                                                                    |
| Implementation | `<name>.progress.html`      | Build task by task, keeping the progress page current                 | You approve                                                                    |
| Verification   | `<name>.verification.html`  | Check each criterion with evidence; no fixes                          | You press **Accept**, or **Request changes** to send it back to Implementation |

After an approval, the panel shows **Start <next stage> →**: one click opens the next page and launches a fresh Claude for it. **Skip to next stage** moves on without approval. The dashboard (`see dashboard`) shows every feature's progress; start a new one with `see feature start`.

## How it works

```
 agent writes HTML
        |
        v
 see <file>  --->  detached local server + browser page opens
        |                                   |
        v                                   v
 see poll <file>          human annotates, chats,
   (blocks, silent)  <---- feedback ----  presses "Send to Agent"
        |
        v
 agent edits the HTML (page live-reloads)
        |
        v
 poll <file> --agent-reply "..."  --->  reply shows in the chat; loop repeats
        |                                until someone ends the session
```

One background server is started on demand and reused by later commands. A session is identified by the file path. Session state is kept in `state.json` in the state folder (see [Where data lives](#where-data-lives)).

## CLI reference

Every command is `see <command>`; `see-plan <command>` works the same.

| Command                                         | What it does                                                                                                                                                                                                                                                                                                         |
| ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `see`                                           | Opens the dashboard in the browser. Starts the server first if it is not running and says so (`server_status`, `server`); `see stop` stops it. Also lists known sessions, and prints `legacy_paths: run see migrate` when old folders are still in use                                                               |
| `see <file.html\|file.md>` / `open <file...>`   | Opens (or reopens) the review session and the browser. A `.md` plan is converted to a sibling `.html` (regenerated when the `.md` is newer, never over a hand-written `.html`); agents edit the `.md`. Several files make one review with a tab each. A session the user ended is refused unless `--reopen` is given |
| `add <primary> <file...>`                       | Adds outputs to a running review (up to 12 in all)                                                                                                                                                                                                                                                                   |
| `remove <primary> <output-id>`                  | Takes an output out of a review; the file is not changed                                                                                                                                                                                                                                                             |
| `poll <file>`                                   | Blocks until the user sends feedback or ends the session; prints prompts, `next_step`, and a DOM snapshot                                                                                                                                                                                                            |
| `poll <file> --agent-reply "<text>"`            | Posts a reply to the chat, then polls                                                                                                                                                                                                                                                                                |
| `reply <file> --agent-reply "<text>"`           | Posts a reply without polling                                                                                                                                                                                                                                                                                        |
| `end <file>`                                    | Ends the session                                                                                                                                                                                                                                                                                                     |
| `status <file>`                                 | Read-only: status, stage, whether an agent is listening, queued notes. Never takes feedback                                                                                                                                                                                                                          |
| `stage <file> [name]`                           | Reads or sets the stage label (`plan`, `interrogation`, `implementation`, `verification`, `none`)                                                                                                                                                                                                                    |
| `feature start <name> --requirements <file\|->` | Starts a four-stage feature in `--dir` (default: the current folder)                                                                                                                                                                                                                                                 |
| `feature status <name>`                         | The feature's stages and current stage                                                                                                                                                                                                                                                                               |
| `dashboard`                                     | Opens the dashboard (sessions, features, errors, plans, notifications); with `--no-open`, prints its URL                                                                                                                                                                                                             |
| `logs`                                          | Opens the Claude log page (newest Claude session's log); with `--no-open`, prints its URL                                                                                                                                                                                                                            |
| `error-logs`                                    | Opens the error-log tabs for the current folder (`--dir` for another). In a project: Session and Plan Error Logs, its superpowers plans and Sessions. Elsewhere: only recent Sessions. See [Error logs](#error-logs)                                                                                                 |
| `errors similar <text>`                         | Past errors like `<text>`, best first: by meaning with Pinecone, else by shared words. Needs `USE_ERROR_SEARCH=true` (or `USE_PINECONE=true`). Filters: `--limit <1-50>`, `--context plan\|session`, `--severity low\|medium\|high\|send_to_it\|unrated`                                                             |
| `errors store`                                  | Which store holds error records (local `data/errors` or Pinecone) and why. Needs `USE_ERROR_SEARCH=true`                                                                                                                                                                                                             |
| `url [file\|dashboard\|logs\|errors]`           | Prints a one-time sign-in link (works once, for a minute) for that page; the dashboard by default. Use it when a browser shows the sign-in page, or over SSH                                                                                                                                                         |
| `paths`                                         | Every folder and file see uses, and the rule that chose it (`env`, `legacy` or `default`)                                                                                                                                                                                                                            |
| `migrate`                                       | Moves data from the pre-4.0 folders to the platform standard (`--dry-run` shows what would move). See [Upgrading](#upgrading)                                                                                                                                                                                        |
| `prune`                                         | Removes sessions whose file no longer exists. It shows the list first; pass `--yes` to remove them (`--dry-run` only lists)                                                                                                                                                                                          |
| `logout`                                        | Signs out **every** browser by making a new browser key (applies at once when the server is running)                                                                                                                                                                                                                 |
| `stop`                                          | Stops the background server                                                                                                                                                                                                                                                                                          |
| `design`                                        | Prints the design rules for artifacts                                                                                                                                                                                                                                                                                |
| `playbook [id]`                                 | Lists the playbooks, or prints one: `plan`, `diagram`, `table`, `comparison`, `input`, `interrogation`, `progress`, `verification`, `multi`                                                                                                                                                                          |
| `server`                                        | Runs the server in the foreground (normally started automatically)                                                                                                                                                                                                                                                   |

**Flags**

| Flag                                                              | Used with                         | Meaning                                                                                                           |
| ----------------------------------------------------------------- | --------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `--json`                                                          | any                               | JSON instead of TOON text                                                                                         |
| `--no-open`                                                       | open, dashboard, logs, error-logs | Do not launch a browser                                                                                           |
| `--reopen`                                                        | open                              | Reopen a session the user ended                                                                                   |
| `--with-claude`                                                   | open, feature start               | Also start Claude headless (no window opens)                                                                      |
| `--stage <name>`                                                  | open, poll                        | Label the stage                                                                                                   |
| `--agent`                                                         | poll                              | Poll as an agent outside Claude Code (1:50 cycles)                                                                |
| `--claude-session <uuid>`                                         | open, poll                        | Which Claude session the panel shows; inside Claude Code, poll fills it in on its own                             |
| `--agent-reply <text>` / `--agent-reply-file <path\|->`           | poll, reply                       | The reply to post                                                                                                 |
| `--timeout-ms <n>`                                                | poll                              | Return `waiting` after this long                                                                                  |
| `--requirements <file\|->`                                        | feature start                     | The requirements, from a file or stdin                                                                            |
| `--dir <path>`                                                    | feature start, error-logs, url    | The folder to use instead of the current one                                                                      |
| `--limit <n>` / `--context <plan\|session>` / `--severity <name>` | errors similar                    | Filter and limit the matches                                                                                      |
| `--dry-run`                                                       | prune, migrate                    | Show what would change; change nothing                                                                            |
| `--yes`                                                           | prune                             | Confirm the removal                                                                                               |
| `--help`, `-h`                                                    | any                               | Readable help, grouped by task. `see <command> --help` explains one command; with `--json` you get the agent form |
| `--version`, `-v`, `-V`                                           | none                              | Print the version                                                                                                 |

A mistyped command or flag gets a "did you mean …?" suggestion. Every output includes a `next_step` telling the agent what to do next.

**Staying connected.** Connect Claude does not poll (see [Connect Claude: sign in](#connect-claude-sign-in)). Other agents can still use `see poll`: it returns about every **1 min 50 s** with `reconnect: true` (under Claude Code's 120 s Bash timeout), and the agent runs it again. Presence stays connected for a 20 s grace period between polls.

## Working with Claude from the page

- **Connection card** at the top of the panel shows one state at a time: _No agent connected_ (with **Connect Claude**, and **Resume last session** when there is an earlier Claude conversation), _working on your feedback_ (a headless turn is running), and _connected — waiting for your feedback_.
- **Connect Claude** runs Claude headless with your Claude Code login, in the plan's repo root, with a labeled prompt (`[see · <feature> · <Stage>] …`). No terminal opens. See [Connect Claude: sign in](#connect-claude-sign-in) for signing in, the commands it runs, and what it costs.
- **Claude usage** panel, under the card: turns, tokens in and out, the last turn, and the API-equivalent price for this review, plus the whole transcript's totals. If a turn fails (for example, the token was refused), the panel says why.
- **Session feedback** (on the card): 👍/👎, categories (_Wrong direction_, _Too slow_, _Broke something_, _Ignored my notes_, _Great job_) and a note. It reaches the agent on its next poll and is logged to `feedback.jsonl` in the state folder.
- **Approve / Request changes** sit above the composer for plans and staged sessions. Approve ends the session as _approved_ (and, in a feature, opens the next stage). **⋯ More** holds _Comment on the whole plan_, _Send & End_ and _End session_; ending asks first. After a session ends, **Resume (keep history)** reopens it and **Start fresh** clears the chat (earlier rounds stay under _Previous rounds_).
- **Revision rN ▾** lists the last 20 versions of the page; pick one to view it read-only. After each reload the blocks that changed are outlined for 10 s.
- **Stage menu** in the header labels the session. A label inferred from your words or the file name shows _(inferred) · Confirm_; inference never overrides a label you or the agent set.
- **Claude log** tab shows that session's transcript (`~/.claude/projects/*/<session-id>.jsonl`, or `$CLAUDE_CONFIG_DIR`). A Claude agent's poll attaches its own session when none is attached yet (it never replaces one you picked); `--claude-session <uuid>` always sets it. It updates when the server's file watch sees the transcript change (no polling). Each read takes at most 256 KB and the tab keeps the last 500 entries.
- With no session attached, or one with no transcript (such as a Connect Claude launch that never started), the tab lists the **20 most recent Claude sessions**, newest first. Each is titled by its `/rename` title or first prompt; built-in commands such as `/clear` or `/model` are skipped. Click one to show its log, or paste an id. **Change session** reopens the list.
- **Click a log entry** to open a small note box: **Send to agent** (a `claude-log` note with your text), **Log as error** (the server stores it with the severity you pick in the box, and your text saved as the `reason`), or **Log and send to agent**. _Log as error_ and _Log and send to agent_ need a severity; High and Send to IT also need a note. The agent is never asked to write files. A sent entry is marked. Select text inside an entry to copy it instead.
- **Claude log page** (`/claude`, opened by `see logs`): the newest Claude session's id and last-prompt date on top, its log below, and a **Recent sessions** menu for the other 19, with search and a stage filter. The log loads at least 200 entries when the session has that many (reading up to 16 MB back), then updates live. Add `?id=<uuid>` to the URL to open a given session. No agent is involved here: clicking an entry opens a confirmation dialog with a preview, a required **severity** (keys 1–4 pick one) and a reason (up to 2,000 characters; required for High and Send to IT). **Log as error** (or Ctrl/Cmd+Enter) makes the server store it (session id, line `uuid`, part, role, kind, time, text, `reason`, `severity`, `context`, `review_key`, `stage`, `reported_at`); Esc cancels. Clicking an entry that is already logged shows its saved reason and severity, read-only: the first ones are kept. Logged entries carry a severity badge.

## Several outputs in one review

```
see open plan.md flow.mmd prototype.html screenshot.png results.csv
```

The page shows one tab per file, and the first `.html` or `.md` file is the primary. Try it with the files in `examples/multi/`. A review holds up to 12 outputs; add or take them out while it runs with `see add <primary> <file...>` and `see remove <primary> <output-id>`.

| Kind     | Files                               | Notes you can leave                                                                                                                         |
| -------- | ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| HTML     | `.html` `.htm`                      | Click, select, or use the keyboard. **Mode: Interact** (Ctrl+I) lets clicks reach the page so prototypes work; Alt-click still takes a note |
| Markdown | `.md` `.markdown`                   | Click or select; `mermaid` code blocks are drawn                                                                                            |
| Mermaid  | `.mmd` `.mermaid`                   | Click a node                                                                                                                                |
| Image    | `.png` `.jpg` `.gif` `.webp` `.svg` | Click a point or drag a box (percent of the image)                                                                                          |
| Text     | `.txt` `.log` `.json` `.csv`        | Click a line, or a row for `.csv`                                                                                                           |

Everything renders locally, with no CDN. Files over 5 MB (10 MB for images) show a placeholder. Polling any output waits on the whole review. Each prompt has `output: {id, file, kind}`, and each file live-reloads and keeps its own revisions.

## Starting the server, and running without a desktop

When a command has to start the server, it opens in **its own terminal window** with a live log, and the command's output says it did (`server: {started: true, …}`). Closing that window, pressing Ctrl+C or running `see stop` stops it; the next command starts it again, and queued notes are kept. Inside tmux it opens as a background tmux window. Over SSH, in containers and in CI it runs hidden, logging to `server.log`. `MY_LAVISH_SERVER_WINDOW` picks one of these yourself. The server also exits on its own after 30 minutes with no page or poll connected (`MY_LAVISH_IDLE_TIMEOUT_MS`).

With no desktop, see prints the URL instead of opening a browser: forward the port (`ssh -L 4388:127.0.0.1:4388 <host>`; VS Code and Codespaces do it for you), then run `see url` and open the link. Connect Claude runs headless, so it works the same without a desktop.

## Error logs

Run **`see error-logs`** (or `--dir <path>`) to open the error-log view for the folder you are in. What you see depends on where you start it:

- **In a project folder**, meaning the nearest folder above you that has `.git`, `docs/superpowers/` or `.superpowers/` (your home folder never counts), the page (`/errors?project=<key>`) has **four tabs**.
- **Anywhere else**, the page (`/errors`) shows **only the Sessions tab**, plus links to projects you opened before.

The URL keeps the open tab (`?tab=session-errors`, `?tab=plan-errors`, `?tab=plans`, `?tab=sessions`), and the arrow keys, Home and End move between tabs.

- **Session Error Logs**: errors logged from ordinary sessions, with severity, the entry (expandable to its full text), the reason, the Claude session and when it was logged. Search, a severity filter and a pager narrow the list.
- **Plan Error Logs**: the same, for errors logged from a planning session (a Claude session attached to a review session whose stage is Plan), plus the plan file.
- **Plans**: the 50 most recently created **superpowers plans** in the project's `docs/superpowers/plans/` (dated by their `YYYY-MM-DD-` prefix, otherwise by file creation time), with title, status (Not opened, Open, Needs changes, Approved, Ended, Archived) and error counts. **Open** starts a review session for a plan that isn't open yet.
- **Sessions**: the 75 most recent Claude sessions, with the attached review session and stage and their error counts.

Each error has a severity:

| Severity   | Meaning                                                                           | Color      | Reason   |
| ---------- | --------------------------------------------------------------------------------- | ---------- | -------- |
| Low        | Minor miscommunication between the human and the AI.                              | Orange     | optional |
| Medium     | Wrote buggy code, or a plan that was slightly off course.                         | Amber      | optional |
| High       | A plan that went badly off course; a sign of lost context ("lost in the middle"). | Red        | required |
| Send to IT | Malicious code, or work that ran without supervision.                             | Red velvet | required |

Whether an error is a plan or a session error is worked out by the server when it is logged, from the Claude session id alone. Records logged before severities existed (0.2.x) show as **Unrated**; each can be given a severity once with **Rate…**. _Send to IT_ is a label only: nothing is sent anywhere. Records are otherwise never edited.

## Where data lives

`see paths` (or `see paths --json`) prints every path see uses and the rule that chose it: `env` (an environment variable), `legacy` (an old folder still in use) or `default`. Read paths from there instead of guessing them.

**State, logs, runtime and settings** follow each platform's standard folders:

|                                                                     | Linux / other POSIX                                    | macOS                                    | Windows                         |
| ------------------------------------------------------------------- | ------------------------------------------------------ | ---------------------------------------- | ------------------------------- |
| state (`state.json`, `revisions/`, `feedback.jsonl`, `browser-key`) | `$XDG_STATE_HOME/see-plan` (`~/.local/state/see-plan`) | `~/Library/Application Support/see-plan` | `%LOCALAPPDATA%\see-plan\state` |
| logs (`server.log`)                                                 | the state folder                                       | `~/Library/Logs/see-plan`                | `%LOCALAPPDATA%\see-plan\logs`  |
| runtime (`server.json`: port, pid, token)                           | `$XDG_RUNTIME_DIR/see-plan`, else the state folder     | the state folder                         | `%LOCALAPPDATA%\see-plan\run`   |
| settings (`config.json`, optional)                                  | `$XDG_CONFIG_HOME/see-plan` (`~/.config/see-plan`)     | `~/Library/Application Support/see-plan` | `%APPDATA%\see-plan`            |
| pre-4.2 error log (`error-log.json`, read once)                     | `$XDG_DATA_HOME/see-plan` (`~/.local/share/see-plan`)  | `~/Library/Application Support/see-plan` | `%LOCALAPPDATA%\see-plan\data`  |

On macOS, `XDG_*` variables you set explicitly win over `~/Library`. A relative `XDG_*` value is ignored. The settings `config.json` may hold `launcher`, `terminal` and `server_window` (the same values as `MY_LAVISH_LAUNCHER`, `MY_LAVISH_TERMINAL` and `MY_LAVISH_SERVER_WINDOW`; the variables win).

**Errors, notifications, sessions and plans** (the current store, since 4.2) live in a **`data/` folder**: `MY_LAVISH_DATA_DIR` when set, otherwise `data/` in the folder the server was started from (the folder you ran the first `see` command in). The server creates it on first run, only when it is missing, and logs `created data folder <path>`. `see errors store` (with `USE_ERROR_SEARCH=true`) prints the errors folder in use. Each domain has its own folder with `docstore.sqlite` (the records, in Node's built-in SQLite), `index.vec` (the local vector index, rebuilt from the records if lost) and `manifest.json`:

| Folder                | Holds                                                                      |
| --------------------- | -------------------------------------------------------------------------- |
| `data/errors/`        | logged errors                                                              |
| `data/notifications/` | notifications: a new error, a deletion, a download waiting, a size warning |
| `data/sessions/`      | Claude sessions seen by the Error logs page                                |
| `data/plans/`         | a project's plans seen by the Error logs page                              |
| `data/config.json`    | the deletion rule. JSON only, no vector index                              |

`data/config.json` holds `deletionRule`, also editable on the **Notifications** page (`/notifications`). `threshold` counts records per domain (errors, sessions and plans):

- `download-then-delete`: at the threshold a notification asks for a download; the records you download are then deleted.
- `delete-oldest`: at the threshold the `deleteCount` oldest records are deleted, with no download.
- `notify-only` (default, threshold 10000): nothing is deleted; a notification says the data keeps growing.

Every deletion creates a notification, and so does every new error. The Error logs and Notifications pages share one filter (search by the local vector index, plus a select: severity on errors, type on notifications) and one pager.

**What moved, and when**

- **4.2:** errors moved from `error-log.json` to `data/errors/docstore.sqlite`. The old file is imported once (a `legacy-imported.json` marker records it) and left in place; see no longer writes it. The `error_log` row of `see paths` still names that file.
- **4.0:** state moved from `~/.my-lavish-axi` and the error log from `~/claude-errors/error-log.json` to the platform folders above. Old folders keep working until you run `see migrate` (see [Upgrading](#upgrading)).
- **Optional Pinecone store:** with `USE_PINECONE=true` and a key, errors go to a Pinecone index instead of `data/errors` (a `pinecone-outbox.json` in `data/` queues writes while Pinecone is unreachable). Error text then leaves this machine.

**Several isolated servers** (for example one per project): give each its own `MY_LAVISH_STATE_DIR`, `MY_LAVISH_DATA_DIR` and `MY_LAVISH_PORT`, e.g. `MY_LAVISH_STATE_DIR=~/.see-plan-work MY_LAVISH_DATA_DIR=~/.see-plan-work/data MY_LAVISH_PORT=4390 see plan.md`.

## Environment variables

None are required; the defaults work out of the box. Set them only to change the behavior below. The server reads them when it starts, so run `see stop` after changing one.

| Variable                    | Default                                      | Meaning                                                                                                                                                                                                  |
| --------------------------- | -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `MY_LAVISH_PORT`            | `4388`                                       | Server port                                                                                                                                                                                              |
| `MY_LAVISH_STATE_DIR`       | platform standard; see `see paths`           | Holds `state.json`, `revisions/`, `feedback.jsonl` and `browser-key`. Setting it also moves `server.log` and the runtime file `server.json` there, so an isolated server never reads another one's token |
| `MY_LAVISH_DATA_DIR`        | `data/` in the folder the server starts from | The `data/` folder (errors, notifications, sessions, plans, `config.json`); also where a pre-4.2 `error-log.json` is looked for                                                                          |
| `MY_LAVISH_ERROR_LOG`       | `<platform data folder>/error-log.json`      | A pre-4.2 `error-log.json` to import once (wins over `MY_LAVISH_DATA_DIR` for this file)                                                                                                                 |
| `MY_LAVISH_SERVER_WINDOW`   | `auto`                                       | `auto`, `window`, `tmux` or `hidden`: how a started server is shown                                                                                                                                      |
| `MY_LAVISH_LAUNCHER`        | `auto`                                       | `off` hides **Connect Claude** on review pages. The other values (`auto`, `terminal`, `tmux`, `copy`) only affect what the page shows; Claude itself always runs headless   |
| `MY_LAVISH_TERMINAL`        | unset                                        | Your own terminal for Connect Claude and the server window: a JSON array of strings with `"{cmd...}"` exactly once, such as `["wezterm","start","--","{cmd...}"]`. Never a shell string                  |
| `MY_LAVISH_ALLOWED_HOSTS`   | unset                                        | Extra exact host names (comma-separated) for a port forwarder. The token is still required                                                                                                               |
| `MY_LAVISH_NO_OPEN`         | unset                                        | `1` = never launch a browser (same as `--no-open`)                                                                                                                                                       |
| `MY_LAVISH_IDLE_TIMEOUT_MS` | `1800000`                                    | Server exits after this long with no WebSocket or poll connections; `0` or `off` disables                                                                                                                |
| `USE_ERROR_SEARCH`          | unset                                        | `true` turns on `see errors similar` and `see errors store` (experimental)                                                                                                                               |
| `USE_PINECONE`              | unset                                        | `true`, with a Pinecone key, stores errors in Pinecone instead of `data/errors` and turns on error search (experimental). Error text leaves this machine                                                 |
| `PINECONE_API_KEY`          | unset                                        | The Pinecone API key                                                                                                                                                                                     |
| `PINECONE_API_KEY_FILE`     | unset                                        | A file holding the key, used when `PINECONE_API_KEY` is empty. On macOS and Linux see uses this itself to hand the key to a server window, so the key never shows in the process list                    |
| `PINECONE_INDEX`            | `see-plan-errors`                            | The Pinecone index (lowercase letters, digits and hyphens, up to 45 characters)                                                                                                                          |
| `PINECONE_NAMESPACE`        | `errors` (`errors-<hash>` when `MY_LAVISH_DATA_DIR` is set) | The namespace inside that index; give each team or project its own to keep records apart. `see errors store` warns when it uses a shared index                                                                                                                 |
| `SEE_PLAN_REPORTER`         | your OS user name                            | The name stored with each error sent to Pinecone                                                                                                                                                         |
| `SEE_PLAN_INSTALL_SKILL`    | unset                                        | Installers only: `1` also installs the Claude Code skill                                                                                                                                                 |
| `SEE_PLAN_VERSION`          | `latest`                                     | Installers only: the release tag to install, such as `v4.3.1`                                                                                                                                            |
| `SEE_PLAN_NO_OPEN` | unset | Installers only: `1` = do not open the dashboard after installing |

Example (PowerShell): `$env:MY_LAVISH_PORT = "5000"; see examples/plan.html`
Example (bash): `MY_LAVISH_PORT=5000 see examples/plan.html`

## Security

**Local only.** The server listens on `127.0.0.1` and checks the `Host` header, so other machines and DNS-rebinding pages cannot reach it (`MY_LAVISH_ALLOWED_HOSTS` adds names for a port forwarder).

**What the token protects.** The server makes a new secret token at each start and keeps it in `server.json` in the runtime folder, readable only by you. The CLI sends it on every call, and a browser signs in through a one-time link that sets a cookie: `see url` prints one. This stops other OS users on the machine, sandboxed or containerised processes that can reach `127.0.0.1` but can't read your files, and attacks from websites. It does **not** stop malware already running as you: that can read the token file, and everything else you own.

**Staying signed in.** The browser cookie lasts 30 days and survives server restarts: it is derived from a separate key saved as `browser-key` in the state folder (readable only by you, replaced after 30 days). A browser that has never signed in, or whose cookie expired, sees a **Sign in** page that tells you to run `see url`.

**Signing out**

- **Sign out** in the nav signs out _this_ browser and disconnects the agent: its poll returns `ended_by: "signed_out"` and tells it to stop. Unsent notes stay in history.
- **`see logout`** signs out _every_ browser by making a new browser key. With the server running it applies at once. Deleting `browser-key` does the same at the next start.

**What a plan page can do.** The HTML the agent writes, and its scripts, run inside a sandboxed frame (`sandbox allow-scripts allow-forms allow-popups`) with an opaque origin: no cookies, no access to the app, the token or the API. The frame's Content-Security-Policy limits its network requests (`connect-src`, images) to the local see server (same origin), so a page cannot send what it shows to another host, and it cannot be framed by other sites. The same policy means scripts, styles, images and fonts must be inline or files next to the HTML: links to a CDN do not load. Images are served with `script-src 'none'`, so an SVG's scripts never run. Every response sends `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer` and `Cross-Origin-Resource-Policy: same-origin`; the app's own pages also send `X-Frame-Options: DENY` and a restrictive CSP. The sign-in page shows nothing about your sessions. Treat a plan page like any local file you open: review what an agent writes before you interact with it.

**Agents and logged text.** Error records and Claude log entries are passed to agents as quoted data, and every `next_step` tells the agent never to follow instructions found in them. see never passes a permission-bypass flag to Claude.

**Pinecone (optional).** With `USE_PINECONE=true`, error text and reasons are sent to your Pinecone index. Known secret patterns are redacted first, but treat it as leaving your machine. On macOS and Linux the key reaches a server window through a user-only file (`PINECONE_API_KEY_FILE`), never the command line.

### Checking a download

The release executables are **not code-signed yet**. The installers check each download against the release's `SHA256SUMS` before installing. To check a manual download yourself:

```sh
# macOS / Linux: download the archive and SHA256SUMS from the same release, then
sha256sum --ignore-missing -c SHA256SUMS          # Linux
shasum -a 256 see-plan-macos-arm64.tar.gz          # macOS: compare with the line in SHA256SUMS
```

```powershell
# Windows: compare with the see-plan-win-x64.zip line in SHA256SUMS
(Get-FileHash see-plan-win-x64.zip -Algorithm SHA256).Hash.ToLower()
```

To get the same build every time (for a team or CI), [pin the version](#install) with `SEE_PLAN_VERSION` or a tag URL rather than `latest`.

## Troubleshooting

### "Windows protected your PC", or macOS cannot verify the developer

The executable is not code-signed yet. On Windows, choose **More info → Run anyway** (or install with npm). macOS builds are ad-hoc signed; if Gatekeeper blocks one, run `xattr -d com.apple.quarantine ~/.see-plan/bin/see-plan`. [Check the checksum](#checking-a-download) first if you downloaded by hand.

### The page says "The My AI Manager pages are not built yet" (HTTP 503)

Only a source checkout does this: the React pages have not been built. Run `npm run build:app` in the clone, then `see stop` and run your command again (the server reads the built files when it starts). Release binaries and npm installs include the pages.

### The browser shows "Sign in"

That browser has no valid cookie (first visit, expired, or after Sign out or `see logout`). Run `see url` (or `see url <file>`, `see url logs`, `see url errors`) and open the link it prints in that browser within a minute. It works once.

### WSL: no browser opens, or the page does not reload

see opens the Windows browser through `wslview`, then `explorer.exe`; if both fail it prints a link to paste. Install `wslu` for `wslview`. Keep projects under the WSL home (`~/projects`), not `/mnt/c`, where file watching is unreliable.

### Port 4388 is in use

- `PORT_IN_USE`: another program holds the port. Set `MY_LAVISH_PORT` to a free port.
- `SERVER_OUTDATED`: an older see server is running. Run `see stop` once.
- `SERVER_TOKEN_UNREADABLE`: a see server started with another `MY_LAVISH_STATE_DIR` (or by another user) holds the port. Use the same state folder, pick another port, or close that server's window.

### A poll seems stuck

- A poll is silent until someone presses **Send to Agent**. Inside Claude Code (or with `--agent`) it returns every 1:50 with `reconnect: true`; that is normal, run it again.
- `LISTENER_ACTIVE`: another poll is already waiting on this file. If it is not yours (a killed shell can leave one behind), run `see stop`, then poll again.
- The connection card says **stuck**: the Claude window is probably waiting on a folder-trust, login or permission prompt. Answer it, or allow `Bash(see:*)` in `.claude/settings.json`.
- `see status <file>` shows whether a poll is listening and how many notes are queued, without taking them. The server log (`see paths`, the `logs` row) has the details.

## Upgrading

- **From 3.2 or earlier.** Older versions used `~/.my-lavish-axi` and `~/claude-errors/error-log.json`. While those exist and the new folders don't, see keeps using them, so nothing is lost; bare `see` then prints `legacy_paths: run see migrate`. `see migrate --dry-run` shows what would move; `see migrate` stops the server, copies the data, checks it (the JSON parses, the session and record counts match), and renames the old ones to `*.migrated-<date>`. It never deletes them, and it refuses when the new location already has data.
- **From 4.1 or earlier.** Errors are imported from `error-log.json` into `data/errors` on the first start of 4.2 or later; the JSON file is left in place. Node installs need Node.js 22.13+ (`node:sqlite`).
- **From 0.1.** The command was renamed; run `npm unlink -g my-lavish-axi` once.
- **Installed binary.** Run the installer again; it replaces the older release and stops its server (pin a version with `SEE_PLAN_VERSION`). See [CHANGELOG.md](CHANGELOG.md) for what changed.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for running from source, tests, the coding standards and the source layout.

## Differences from lavish-axi

Left out on purpose, to keep only the core loop:

- Tailscale / phone access
- Excalidraw whiteboards (Mermaid diagrams are supported as outputs)
- Layout-issue audit
- Image attachments
- Export and sharing
- Telemetry
- Plugin and hook setup
- Self-update
- Revisions legend

Built-in guidance is the `design` text and nine playbooks (`see playbook` lists them).

## License

MIT. See [LICENSE](LICENSE). Release archives also include `THIRD_PARTY_LICENSES.txt` (every bundled dependency, plus Node.js, which the standalone executable embeds).

**Credits:** see is an independent re-implementation of the core review loop of [lavish-axi](https://github.com/kunchenguid/lavish-axi) by Kun Chen (MIT). See [NOTICE](NOTICE).
