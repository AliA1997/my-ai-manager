# How see connects to Claude

**Connect Claude** runs Claude Code in the background, signed in with the Claude Code login already on the computer where the see server runs. There is no token to create, paste or store.

## Before you connect

Sign in to Claude Code once, with your company's Claude account (enterprise SSO):

```sh
npm install -g @anthropic-ai/claude-code   # skip if `claude --version` works
claude                                     # sign in in the browser, then type /exit
```

see passes its environment to `claude` unchanged and never adds credentials. Any login Claude Code supports works: enterprise SSO, an `ANTHROPIC_API_KEY`, or Bedrock / Vertex settings.

## What happens when you press Connect Claude

1. The page calls `POST /api/<key>/connect-claude`.
2. The server finds `claude` on `PATH` (`CLAUDE_NOT_FOUND` if it is missing) and starts a headless conversation in the plan's repo root:

   ```
   claude -p --output-format json --session-id <uuid> --permission-mode acceptEdits
   ```

   The first prompt says which file and stage the session is for. Prompts go on **stdin**, never on the command line.
3. Each batch of feedback sent from the page runs the next turn with `--resume <uuid>`. Claude's reply appears in the chat when the turn ends. Feedback sent during a turn waits for the next one.
4. The server watches `~/.claude/projects` (or `$CLAUDE_CONFIG_DIR/projects`) and pushes transcript changes to open pages over `/api/claude-events` (Server-Sent Events), so the Claude log updates live. Nothing polls.

Code: `src/claude-headless.js` (runs one turn), `src/server.js` (`connect-claude` route and the turn loop).

## Permissions

`acceptEdits` lets Claude edit files in the repo. Anything else it asks for (shell commands, web) is denied, because nobody is there to approve it. see never passes a permission-bypass flag.

## Errors

| Code | Meaning | Fix |
|---|---|---|
| `CLAUDE_NOT_FOUND` | `claude` is not on `PATH` | Install Claude Code |
| `CLAUDE_NOT_SIGNED_IN` | Claude Code has no valid login | Run `claude` and sign in with your company account |
| `CLAUDE_FAILED` | The turn failed for another reason | See the message; the notes are put back so you can send again |
| `CLAUDE_TIMEOUT` | A turn ran longer than 30 minutes | Send again, or split the request |

If the first turn fails, the session never started and Connect Claude can be pressed again.

## Cost

Turns count toward your company's Claude plan; nothing is billed per token. If Claude Code is set up with an API key instead, turns are pay-as-you-go. The **Claude usage** panel and `GET /api/<key>/usage` show tokens in/out per turn and the API-equivalent price.
