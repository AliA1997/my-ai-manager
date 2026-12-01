# Examples

Files to try see with. Run the commands from the repository root (or give the full path). Each opens a review page; run `see poll <file>` in a second terminal to receive your notes, and `see end <file>` when you are done.

## `plan.html`: a single-page plan

```
see examples/plan.html
```

A small plan for adding a feature: an inline SVG flow diagram (Draft → Review → Ship) and a question ("Which step should we do first?") answered with radio buttons. Its **Submit** button is marked `data-lavish-action` and calls `window.lavish.queuePrompt(...)`, so the choice is queued for the agent as a note without typing. It also follows the rules from `see design`: colours as CSS custom properties with a dark-mode override, and an explicit page background.

Use it to try clicking and selecting text, keyboard annotation (Tab or the arrow keys to an element, Enter to comment), and **Send to Agent**.

## `multi/`: one review with several outputs

```
see open examples/multi/plan.md examples/multi/flow.mmd examples/multi/prototype.html examples/multi/screenshot.svg examples/multi/results.csv
```

A checkout redesign spread over five files. The page shows one tab per file; `plan.md` is the primary (the first `.html` or `.md` file names the session). See `see playbook multi`.

| File             | Kind     | What to try                                                                                                                        |
| ---------------- | -------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `plan.md`        | Markdown | A plan in Markdown. see renders it to a sibling `plan.html`; agents edit the `.md`. Its `mermaid` code block is drawn as a diagram |
| `flow.mmd`       | Mermaid  | The checkout flow as a diagram. Click a node to comment on it                                                                      |
| `prototype.html` | HTML     | A clickable prototype. Press Ctrl+I (Cmd+I on macOS) for **Mode: Interact** so clicks reach the page; Alt-click still takes a note |
| `screenshot.svg` | Image    | A mock screenshot. Click a point or drag a box to comment on an area                                                               |
| `results.csv`    | Text     | Funnel numbers per step. Click a row to comment on it                                                                              |

Each note the agent receives carries `output.file`, so it knows which file to edit. Add or remove files while the review runs with `see add examples/multi/plan.md <file...>` and `see remove examples/multi/plan.md <output-id>`.

## Keep everything inline

Since 4.3.2, plan pages run under a sandbox Content Security Policy: they cannot load anything from a CDN or another external site (scripts, stylesheets, fonts, images, iframes), and can only make requests to the local see server. Put CSS, scripts and images inline in the file. `node scripts/check-examples.js` checks the files in this folder for external loads.

## The dashboard

Every review you open here also shows up in the dashboard, **My AI Manager** (the app's name since 4.3.1). Open it with `see dashboard` (or bare `see`).
