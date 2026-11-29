#!/usr/bin/env node
// Drives one feature through Plan → Interrogation → Implementation → Verification against a throwaway
// in-process server, with a fake token and fake headless Claude turns (no real Claude). Prints WORKFLOW SMOKE OK.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createServer } from "../src/server.js";
import { SessionStore } from "../src/session-store.js";

function assert(cond, msg) {
  if (!cond) throw new Error(`Assertion failed: ${msg}`);
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "see-plan-wf-smoke-"));
const stateDir = path.join(tmp, "state");
const dir = path.join(tmp, "feature");
fs.mkdirSync(dir);
const launches = [];
const srv = createServer({
  store: new SessionStore(stateDir),
  stateDir,
  port: 0,
  version: "smoke",
  presenceGraceMs: 0,
  // Connect Claude now requires a saved token; a fake one keeps the smoke off any real Claude.
  claudeTokenEnv: { CLAUDE_CODE_OAUTH_TOKEN: "smoke-token" },
  findClaudePath: async () => "claude",
  // The fake headless turn: records the message and replies, as `claude -p` would.
  runTurn: async (args) => {
    launches.push(args);
    return { text: `Done (turn ${launches.length}).`, usage: { input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, api_equivalent_usd: null } };
  },
});

let failure = null;
try {
  const { baseUrl } = await srv.listen();
  const post = async (p, body, page = false) => {
    const res = await fetch(baseUrl + p, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${srv.token}`, ...(page ? { Origin: baseUrl } : {}) },
      body: JSON.stringify(body),
    });
    const json = await res.json();
    assert(res.ok, `POST ${p} answered ${res.status}: ${JSON.stringify(json)}`);
    return json;
  };
  const get = (p) => fetch(baseUrl + p, { headers: { authorization: `Bearer ${srv.token}` } });

  const created = await post("/api/workflows", { name: "export-csv", dir, requirements: "Users can export reports as CSV." });
  const wfId = created.workflow.id;
  let key = created.key;
  const order = ["plan", "interrogation", "implementation", "verification"];
  // Turns run in the background after the request answers; wait for the next one to land.
  const nextTurn = async (n) => {
    for (let i = 0; i < 200 && launches.length < n; i++) await new Promise((r) => setTimeout(r, 10));
    assert(launches.length >= n, `headless turn ${n} ran`);
    return launches[n - 1];
  };
  for (const [i, stage] of order.entries()) {
    const opening = launches.length + 1;
    await post(`/api/${key}/connect-claude`, {});
    const { prompt } = await nextTurn(opening);
    assert(prompt.includes(`· export-csv · ${stage[0].toUpperCase()}${stage.slice(1)}]`), `launch prompt labels ${stage}: ${prompt.slice(0, 60)}`);
    // One note from the human reaches the next headless turn, which replies; then the human approves.
    const turns = launches.length;
    await post(`/api/${key}/prompts`, { prompts: [{ prompt_id: `${stage}-1`, prompt: `Note for ${stage}`, tag: "chat", selector: "", text: "" }] }, true);
    const fed = await nextTurn(turns + 1);
    assert(fed.prompt.includes(`Note for ${stage}`), `${stage} turn got the note`);
    const decided = await post(`/api/${key}/decision`, { decision: "approve" }, true);
    if (i < order.length - 1) {
      assert(decided.next === order[i + 1], `approving ${stage} opens ${order[i + 1]}`);
      key = decided.next_key;
    } else {
      assert(decided.next === null && decided.workflow.current === null, "the workflow finishes");
    }
  }
  const wf = (await (await get(`/api/workflows/${wfId}`)).json()).workflow;
  assert(order.every((s) => wf.stages[s].status === "done" && wf.stages[s].claude_session_id), "every stage done, each with its own Claude session");
  assert(new Set(order.map((s) => wf.stages[s].claude_session_id)).size === 4, "four distinct Claude sessions");
  for (const f of ["export-csv.requirements.md", "export-csv.plan.md", "export-csv.interrogation.html", "export-csv.progress.html", "export-csv.verification.html"]) {
    assert(fs.existsSync(path.join(fs.realpathSync(dir), f)), `${f} exists`);
  }
} catch (e) {
  failure = e;
} finally {
  await srv.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}

if (failure) {
  console.error(failure.stack ?? String(failure));
  process.exit(1);
}
console.log("WORKFLOW SMOKE OK");
