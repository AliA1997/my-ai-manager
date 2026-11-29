export const DESIGN_TEXT = [
  "Write one self-contained HTML file the human reviews in the browser.",
  "- Give the page an explicit background color (the page is shown inside a frame).",
  "- Define colors as CSS custom properties on :root and add a dark-mode override with @media (prefers-color-scheme: dark).",
  "- Put sibling assets (images, CSS, JS) next to the HTML file and reference them with relative paths.",
  "- Prefer inline SVG for diagrams so they scale and follow the theme.",
  "- For decision buttons call window.lavish.queuePrompt(text) so the choice reaches the agent.",
  "- data-lavish-action marks custom (non-native) controls: clicking them runs their own handler instead of opening a note card (e.g. decision buttons that call window.lavish.queuePrompt).",
  "- Mark open questions with data-lavish-question; it is only a marker that makes them easy to find and annotate (no special UI).",
].join("\n");

export const PLAYBOOKS = [
  {
    id: "plan",
    use_when: "Presenting a plan, proposal or design for the human to approve or change",
    guidance: [
      "Start with a one-sentence goal.",
      "List the steps in order, each with a short why.",
      "Add a risks section with likelihood and mitigation.",
      "Put every open question in its own block marked data-lavish-question so it is easy to find and annotate.",
      "Keep each section short; the human annotates sections, not paragraphs.",
      "End with the decision you need from the human.",
    ].join("\n"),
  },
  {
    id: "diagram",
    use_when: "Explaining a system, flow or architecture visually",
    guidance: [
      "Draw with inline SVG, not images.",
      "Use CSS custom properties for stroke and fill so dark mode works.",
      "Label every box and arrow with plain words.",
      "Give each diagram node a unique id so notes point at it; never put data-lavish-action on things the human should annotate.",
      "Add a short legend if you use more than two colors.",
      "Keep one idea per diagram; split big systems into several.",
    ].join("\n"),
  },
  {
    id: "table",
    use_when: "Showing structured data, inventories or results in rows and columns",
    guidance: [
      "Use a real table element with a header row.",
      "Keep columns few; put long text in a notes column.",
      "Right-align numbers and keep units in the header.",
      "Make the header sticky if the table is long.",
      "Make the table scroll horizontally on narrow screens.",
      "Highlight the rows that need the human's attention.",
    ].join("\n"),
  },
  {
    id: "comparison",
    use_when: "Comparing options so the human can pick one",
    guidance: [
      "Show options side by side with the same criteria in each.",
      "Lead with your recommendation and say why in one line.",
      "List pros and cons as short bullets.",
      "Put a button under each option calling window.lavish.queuePrompt(\"Choose <option>\").",
      "Call out the trade-off that matters most.",
      "Do not hide a weak option; show it honestly.",
    ].join("\n"),
  },
  {
    id: "input",
    use_when: "Collecting answers or preferences from the human",
    guidance: [
      "Ask each question as a radio or checkbox group with clear labels.",
      "Put a free-text field for answers the options miss.",
      "Group related questions under short headings.",
      "Mark required questions visibly.",
      "End with exactly one Submit button.",
      "Submit calls window.lavish.queuePrompt(JSON.stringify(answers)) with one object of all answers.",
    ].join("\n"),
  },
  {
    id: "interrogation",
    use_when: "Interrogation stage: grilling a plan before it is built",
    guidance: [
      "Read the plan and the requirements first; find gaps, risks, contradictions and unstated assumptions.",
      "Ask each question as a numbered item in its own block marked data-lavish-question.",
      "Give every question a recommended answer and one line on why, so the human can just agree.",
      "Group questions by topic (scope, data, security, performance, UX, rollout); most important first.",
      "Use the input playbook's controls (radio for the recommendation vs. alternatives, plus a free-text field) and one Submit button.",
      "After the human answers, update the plan file itself, then poll again; never start implementing.",
    ].join("\n"),
  },
  {
    id: "progress",
    use_when: "Implementation stage: showing the plan's tasks with live status",
    guidance: [
      "List every task from the plan in order, each with a status: todo, in progress, done, or blocked.",
      "Give each task a unique id so the human can annotate it.",
      "Under each done task, link or name the files changed and the test that proves it.",
      "Put blockers at the top with what you need from the human.",
      "Update the page after each task; it live-reloads, and changed blocks are highlighted.",
      "End with a short summary line: N of M tasks done.",
    ].join("\n"),
  },
  {
    id: "multi",
    use_when: "The work is clearer as several files: a plan plus a diagram, a clickable prototype or a screenshot",
    guidance: [
      "Open them as one review: `see open plan.md flow.mmd prototype.html shot.png`. The first .html or .md file is the primary; the page shows a tab per file.",
      "Split only when each file earns its tab: one plan, then the things a reader needs to see or try. At most 12.",
      "Kinds: html (the human can switch to Interact mode and use it), markdown (mermaid code blocks are drawn), mermaid (.mmd), image, text (.txt .log .json .csv).",
      "Everything renders locally: don't load scripts or fonts from a CDN.",
      "Poll the primary. Each prompt's `output.file` says which file it is about, and its `target` can give a line, row, diagram node, or image region (x, y, w, h in percent). Edit only that file; each file live-reloads on its own.",
      "Use `see add` when a new file comes up mid-review.",
    ].join("\n"),
  },
  {
    id: "verification",
    use_when: "Verification stage: checking the build against the requirements",
    guidance: [
      "Make a table: one row per acceptance criterion from the requirements and plan.",
      "Columns: criterion, how it was checked, result (pass or fail), evidence (command output, screenshot, file:line).",
      "Run the test suite and paste the summary lines (pass and fail counts) verbatim.",
      "Mark failures clearly and say what would fix them, but do not fix code in this stage.",
      "End with an overall verdict and the decision you need: Accept, or send back to Implementation.",
      "Never claim a check passed unless you ran it in this session.",
    ].join("\n"),
  },
];

export const HOME_USAGE = [
  "see <file.html|file.md>  open the plan in the browser (--with-claude also starts Claude in a new terminal; --stage <name>)",
  "see open <file> <file...>  one review with a tab per file: .html .md .mmd, images, .txt .log .json .csv",
  "see add <primary> <file...>  add outputs to a running review; see remove <primary> <output-id> takes one out",
  "see poll <file>          wait for the human's feedback; agent polls return about every 1:50, run again (--agent-reply, --agent-reply-file, --timeout-ms, --claude-session, --agent)",
  "see reply <file>         post a chat reply without polling (--agent-reply)",
  "see end <file>           end the session",
  "see status <file>        read-only: session status, stage, listening, queued notes (never takes feedback)",
  "see stage <file> [name]  read or set the stage label: plan, interrogation, implementation, verification, none",
  "see feature start <name> --requirements <file|->  start a four-stage feature (--dir, --with-claude)",
  "see feature status <name>  stages, current stage, next_step",
  "see prune                list sessions whose file is gone; --yes removes them (--dry-run only lists)",
  "see design               page design rules",
  "see playbook [id]        page recipes: plan, diagram, table, comparison, input, interrogation, progress, verification, multi",
  "see dashboard            open the dashboard: sessions, features, errors, plans and notifications",
  "see logs                 open the newest Claude session's log in the browser",
  "see error-logs           open the error log tabs: in a project, session and plan errors, its superpowers plans and sessions; elsewhere, recent sessions only (--dir, --no-open)",
  "see errors similar <text>  past errors like <text>, best first: by meaning with Pinecone, else by shared words; needs USE_ERROR_SEARCH=true (--limit <n>, --context <plan|session>, --severity <name>)",
  "see errors store         where error records live: Pinecone when PINECONE_API_KEY is set and USE_PINECONE=true, else the local file; needs USE_ERROR_SEARCH=true",
  "see paths                every folder and file see uses (state, error log, logs, runtime) and why (--json)",
  "see migrate              move the legacy ~/.my-lavish-axi and ~/claude-errors data to the platform standard (--dry-run)",
  "see stop                 stop the local server",
  "see logout               sign out every browser (a new browser key)",
  "see claude-token set     save a claude setup-token token (stdin) for Connect Claude",
  "see url [file|dashboard|logs|errors]  print a one-time sign-in link for a page (works once, for a minute)",
  "flags: --json, --no-open, --reopen, --with-claude, --agent, --stage <name>, --claude-session <id>, --timeout-ms <ms>, --agent-reply <text>, --agent-reply-file <file|->, --requirements <file|->, --dir <dir>, --limit <n>, --context <name>, --severity <name>, --dry-run, --yes, --version (-v, -V), --help (-h)",
  "env: MY_LAVISH_PORT, MY_LAVISH_STATE_DIR, MY_LAVISH_DATA_DIR, MY_LAVISH_ERROR_LOG, MY_LAVISH_NO_OPEN, MY_LAVISH_SERVER_WINDOW, MY_LAVISH_IDLE_TIMEOUT_MS, MY_LAVISH_ALLOWED_HOSTS, MY_LAVISH_LAUNCHER, MY_LAVISH_TERMINAL, CLAUDE_CODE_OAUTH_TOKEN, USE_ERROR_SEARCH, USE_PINECONE, PINECONE_API_KEY, PINECONE_INDEX, PINECONE_NAMESPACE",
].join("\n");

/**
 * One entry per command for the human help (`see --help`) and `see <cmd> --help`. `group` orders the help;
 * `usage` is the line shown when the command is called the wrong way.
 */
export const COMMANDS = [
  { name: "<file>", group: "Core loop", usage: "see <file.html|file.md> [--with-claude] [--stage <name>] [--reopen] [--no-open]", about: "open a plan in the browser for review" },
  { name: "poll", group: "Core loop", usage: "see poll <file> [--agent-reply <text> | --agent-reply-file <file|->] [--timeout-ms <ms>] [--claude-session <id>] [--agent]", about: "wait for the human's feedback (agent polls return about every 1:50: run again)" },
  { name: "reply", group: "Core loop", usage: "see reply <file> --agent-reply <text>", about: "post a chat reply without polling" },
  { name: "end", group: "Core loop", usage: "see end <file>", about: "end the session" },
  { name: "status", group: "Core loop", usage: "see status <file>", about: "read-only: status, stage, listening, queued notes" },
  { name: "stage", group: "Core loop", usage: "see stage <file> [plan|interrogation|implementation|verification|none]", about: "read or set the stage label" },
  { name: "open", group: "Multi-file", usage: "see open <file> <file...>", about: "one review with a tab per file (.html .md .mmd, images, .txt .log .json .csv)" },
  { name: "add", group: "Multi-file", usage: "see add <primary> <file...>", about: "add outputs to a running review" },
  { name: "remove", group: "Multi-file", usage: "see remove <primary> <output-id>", about: "take an output out of a review (its file is not changed)" },
  { name: "feature", group: "Features", usage: "see feature start <name> --requirements <file|-> [--dir <dir>] [--with-claude]\nsee feature status <name>", about: "run a feature through Plan, Interrogation, Implementation, Verification" },
  { name: "design", group: "Features", usage: "see design", about: "page design rules" },
  { name: "playbook", group: "Features", usage: "see playbook [id]", about: "page recipes: plan, diagram, table, comparison, input, interrogation, progress, verification, multi" },
  { name: "logs", group: "Errors", usage: "see logs [--no-open]", about: "open the newest Claude session's log" },
  { name: "error-logs", group: "Errors", usage: "see error-logs [--dir <dir>] [--no-open]", about: "open the error log tabs for this project" },
  { name: "errors", group: "Errors", usage: "see errors similar <text> [--limit <n>] [--context plan|session] [--severity <name>]\nsee errors store", about: "past errors like <text>, or where error records live (needs USE_ERROR_SEARCH=true)" },
  { name: "paths", group: "Diagnostics", usage: "see paths", about: "every folder and file see uses, and why" },
  { name: "url", group: "Diagnostics", usage: "see url [file|dashboard|logs|errors]", about: "print a one-time sign-in link (works once, for a minute)" },
  { name: "migrate", group: "Diagnostics", usage: "see migrate [--dry-run]", about: "move legacy data folders to the platform standard" },
  { name: "prune", group: "Diagnostics", usage: "see prune [--yes]", about: "list sessions whose file is gone; --yes removes them" },
  { name: "dashboard", group: "Server", usage: "see dashboard [--no-open]", about: "open the dashboard (bare `see` does the same)" },
  { name: "stop", group: "Server", usage: "see stop", about: "stop the local server" },
  { name: "logout", group: "Server", usage: "see logout", about: "sign out every browser" },
  { name: "claude-token", group: "Server", usage: "see claude-token [status|set|clear]", about: "save a `claude setup-token` token (from stdin) for Connect Claude windows" },
  { name: "server", group: "Server", usage: "see server", about: "run the server in this terminal" },
];

export const HELP_GROUPS = ["Core loop", "Multi-file", "Features", "Errors", "Diagnostics", "Server"];

export const ENV_HELP = [
  ["MY_LAVISH_PORT", "server port (default 4388)"],
  ["MY_LAVISH_STATE_DIR", "state folder (sessions, runtime file)"],
  ["MY_LAVISH_DATA_DIR", "data folder (errors, notifications, plans)"],
  ["MY_LAVISH_ERROR_LOG", "error log file"],
  ["MY_LAVISH_NO_OPEN", "1 = never open a browser"],
  ["MY_LAVISH_SERVER_WINDOW", "auto | window | tmux | hidden"],
  ["MY_LAVISH_IDLE_TIMEOUT_MS", "idle shutdown in ms, or off"],
  ["MY_LAVISH_ALLOWED_HOSTS", "extra host names the server accepts"],
  ["MY_LAVISH_LAUNCHER", "how Connect Claude starts Claude: auto | terminal | tmux | copy | off"],
  ["MY_LAVISH_TERMINAL", "custom terminal as a JSON argv containing \"{cmd...}\""],
  ["USE_ERROR_SEARCH", "true = enable `see errors`"],
  ["USE_PINECONE, PINECONE_API_KEY", "share error records through Pinecone"],
  ["PINECONE_INDEX, PINECONE_NAMESPACE", "Pinecone index and namespace"],
];

/** The command entry for a command word, or undefined. */
export const commandInfo = (name) => COMMANDS.find((c) => c.name === name);

/** Readable multi-line help for people (`see --help`); agents get HOME_USAGE with --json or --agent. */
export function humanHelp(version) {
  const width = 36;
  const heads = { "<file>": "see <file.html|file.md>", feature: "see feature start|status", errors: "see errors similar|store" };
  const lines = [`see ${version}: review an agent's plans as live, annotatable pages.`, "", "Usage: see <command> [args] [flags]   (bare `see` opens the dashboard)"];
  for (const group of HELP_GROUPS) {
    lines.push("", group);
    for (const c of COMMANDS.filter((x) => x.group === group)) lines.push(`  ${(heads[c.name] ?? `see ${c.name}`).padEnd(width)}${c.about}`);
  }
  lines.push(
    "", "Flags",
    `  ${"--json".padEnd(width)}JSON output (--agent gives the agent form too)`,
    `  ${"--no-open".padEnd(width)}do not open a browser`,
    `  ${"--dry-run, --yes".padEnd(width)}preview, or confirm (prune, migrate)`,
    `  ${"-v, -V, --version".padEnd(width)}print the version`,
    `  ${"-h, --help".padEnd(width)}this help; \`see <command> --help\` for one command`,
    "", "Environment",
  );
  for (const [k, v] of ENV_HELP) lines.push(`  ${k.padEnd(width)}${v}`);
  lines.push("", "Commands that start the server say so; stop it with `see stop`.");
  return lines.join("\n");
}
