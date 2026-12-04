import assert from "node:assert/strict";
import test from "node:test";
import { createConsoleLog } from "../src/console-log.js";

function line(message) {
  const out = [];
  createConsoleLog({ write: (s) => out.push(s), now: () => new Date("2026-11-04T10:20:30Z") }).log(message);
  return out.join("").replace("2026-11-04T10:20:30.000Z ", "");
}

test("both cookie names are masked", () => {
  assert.equal(line("Cookie: see-plan=abc123; see_plan_4388=def456"), "Cookie: see-plan=[redacted]; see_plan_<port>=[redacted]\n");
});

test("control characters are escaped; stack frames keep their newlines", () => {
  assert.equal(line("a\u001b[31mb\u0007\u009bc"), "a\\u001b[31mb\\u0007\\u009bc\n");
  assert.equal(line("title\r\n2026-11-04 forged line"), "title\\r\\n2026-11-04 forged line\n");
  assert.equal(line("Error: x\n    at f (a.js:1:2)\r\n    at g (b.js:3:4)"), "Error: x\n    at f (a.js:1:2)\n    at g (b.js:3:4)\n");
});

test("normal server lines are unchanged", () => {
  for (const s of ["see server stopped.", "created data folder C:\\Users\\é\\data", "idle: the server stops in 5 minutes unless a page or poll connects"]) {
    assert.equal(line(s), `${s}\n`);
  }
});
