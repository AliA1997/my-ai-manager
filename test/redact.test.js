import assert from "node:assert/strict";
import test from "node:test";
import { redactSecrets } from "../src/redact.js";

const A = "a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8";

test("named secrets are masked and the name stays", () => {
  for (const [input, want] of [
    ['{"password": "x"}', '{"password": "[REDACTED]"}'],
    ['{"user":"bob","password":"my, pass; phrase","n":1}', '{"user":"bob","password":"[REDACTED]","n":1}'],
    ['{"password":"a\\"bcd","n":1}', '{"password":"[REDACTED]","n":1}'],
    ['"{\\"password\\":\\"hunter2\\",\\"n\\":1}"', '"{\\"password\\":\\"[REDACTED]\\",\\"n\\":1}"'],
    ["DB_PASSWORD=hunter22", "DB_PASSWORD=[REDACTED]"],
    ["AWS_SECRET_ACCESS_KEY=abc/def+123", "AWS_SECRET_ACCESS_KEY=[REDACTED]"],
    ["GITHUB_TOKEN=abcd1234", "GITHUB_TOKEN=[REDACTED]"],
    ["password='hunter2'", "password='[REDACTED]'"],
    ["api-key: abcd1234", "api-key: [REDACTED]"],
    ['password="unclosed', 'password="unclosed'],
    ["postgres://bob:s3cr@t@db.local:5432/x", "postgres://bob:[REDACTED]@db.local:5432/x"],
    ["redis://:pw@host", "redis://:[REDACTED]@host"],
    ["Cookie: see-plan=abc.def; other=1", "Cookie: see-plan=[REDACTED]; other=1"],
    ["Cookie: see_plan_4388=abc", "Cookie: see_plan_4388=[REDACTED]"],
  ]) assert.equal(redactSecrets(input), want);
});

test("token shapes are masked", () => {
  for (const s of [`npm_${A}`, `glpat-${A}`, `AIza${A}`]) {
    const out = redactSecrets(`key ${s} end`);
    assert.match(out, /^key \[REDACTED [a-z ]+\] end$/, s);
  }
});

test("ordinary text is left alone", () => {
  for (const s of [
    "token count: 5",
    "password reset page",
    "the secret is that tokens: 1200 were used",
    "npm_config_registry is set",
    "http://127.0.0.1:4388/session/abc",
    "see http://localhost:4388/?mail=a@b.c and mail bob@example.com",
    "https://user@example.com:443/x",
    "run see-plan open plan.html",
  ]) assert.equal(redactSecrets(s), s);
});

test("redaction is idempotent and fast on hostile input", () => {
  const once = redactSecrets('{"password": "x"} DB_PASSWORD=hunter22 a://b:c@d');
  assert.equal(redactSecrets(once), once);
  for (const part of ['password="', "a_", "://a:", "password ", 'token\\"=\\"', "password='\\", "see-plan", "a.a-", "glpat-"]) {
    const text = part.repeat(Math.ceil(200_000 / part.length));
    const start = performance.now();
    redactSecrets(text);
    assert.ok(performance.now() - start < 2000, `slow on ${part}`);
  }
});
