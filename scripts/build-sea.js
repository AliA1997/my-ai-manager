#!/usr/bin/env node
// Builds dist/see-plan[.exe]: a Node single executable application (SEA) with every public/ file as an asset.
//   0. build the React app (public/app)   1. write src/version.js   2. bundle to dist/see-plan.cjs (esbuild, CJS)   3. write sea-config.json
//   4. node --experimental-sea-config   5. copy this node binary   6. inject the blob (postject)
//   7. write dist/THIRD_PARTY_LICENSES.txt (dependencies + Node.js)
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { inject } from "postject";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DIST = path.join(ROOT, "dist");
const FUSE = "NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2";
const exeName = process.platform === "win32" ? "see-plan.exe" : "see-plan";
const exe = path.join(DIST, exeName);
const bundle = path.join(DIST, "see-plan.cjs");
const blob = path.join(DIST, "sea-prep.blob");
const configFile = path.join(DIST, "sea-config.json");

function step(msg) {
  console.log(`build-sea: ${msg}`);
}

/**
 * Optional release signing, only when the secrets are in the environment (the release workflow passes them);
 * without them it says so and skips. Windows: Authenticode with signtool (WINDOWS_CERT_PFX_BASE64,
 * WINDOWS_CERT_PASSWORD). macOS: codesign with a Developer ID (APPLE_CERT_P12_BASE64, APPLE_CERT_PASSWORD,
 * APPLE_SIGN_IDENTITY), then notarize when APPLE_ID, APPLE_TEAM_ID and APPLE_APP_PASSWORD are set too.
 */
function signRelease() {
  const env = process.env;
  const tmp = fs.mkdtempSync(path.join(DIST, ".sign-"));
  try {
    if (process.platform === "win32") {
      if (!env.WINDOWS_CERT_PFX_BASE64 || !env.WINDOWS_CERT_PASSWORD) return step("authenticode: skipped (no WINDOWS_CERT_PFX_BASE64 / WINDOWS_CERT_PASSWORD)");
      const pfx = path.join(tmp, "cert.pfx");
      fs.writeFileSync(pfx, Buffer.from(env.WINDOWS_CERT_PFX_BASE64, "base64"));
      step("authenticode: signing");
      execFileSync("signtool", ["sign", "/fd", "SHA256", "/tr", "http://timestamp.digicert.com", "/td", "SHA256", "/f", pfx, "/p", env.WINDOWS_CERT_PASSWORD, exe], { stdio: "inherit" });
    } else if (process.platform === "darwin") {
      if (!env.APPLE_CERT_P12_BASE64 || !env.APPLE_CERT_PASSWORD || !env.APPLE_SIGN_IDENTITY) return step("codesign: Developer ID skipped (no APPLE_CERT_P12_BASE64 / APPLE_CERT_PASSWORD / APPLE_SIGN_IDENTITY); ad-hoc signature kept");
      const p12 = path.join(tmp, "cert.p12");
      const keychain = path.join(tmp, "sign.keychain-db");
      fs.writeFileSync(p12, Buffer.from(env.APPLE_CERT_P12_BASE64, "base64"));
      execFileSync("security", ["create-keychain", "-p", "see-sign", keychain]);
      execFileSync("security", ["unlock-keychain", "-p", "see-sign", keychain]);
      execFileSync("security", ["import", p12, "-k", keychain, "-P", env.APPLE_CERT_PASSWORD, "-T", "/usr/bin/codesign"]);
      execFileSync("security", ["set-key-partition-list", "-S", "apple-tool:,apple:", "-s", "-k", "see-sign", keychain]);
      execFileSync("security", ["list-keychains", "-d", "user", "-s", keychain]);
      step("codesign: Developer ID");
      execFileSync("codesign", ["--force", "--options", "runtime", "--timestamp", "--keychain", keychain, "--sign", env.APPLE_SIGN_IDENTITY, exe], { stdio: "inherit" });
      if (!env.APPLE_ID || !env.APPLE_TEAM_ID || !env.APPLE_APP_PASSWORD) return step("notarize: skipped (no APPLE_ID / APPLE_TEAM_ID / APPLE_APP_PASSWORD)");
      const zip = path.join(tmp, "see-plan.zip");
      execFileSync("ditto", ["-c", "-k", "--keepParent", exe, zip]);
      step("notarize: submitting (waits for Apple)");
      execFileSync("xcrun", ["notarytool", "submit", zip, "--apple-id", env.APPLE_ID, "--team-id", env.APPLE_TEAM_ID, "--password", env.APPLE_APP_PASSWORD, "--wait"], { stdio: "inherit" });
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

fs.rmSync(DIST, { recursive: true, force: true });
fs.mkdirSync(DIST, { recursive: true });

step("react app");
execFileSync(process.execPath, [path.join(ROOT, "scripts", "build-app.js")], { stdio: "inherit" });

step("version");
execFileSync(process.execPath, [path.join(ROOT, "scripts", "write-version.js")], { stdio: "inherit" });

step("bundle");
await build({
  entryPoints: [path.join(ROOT, "src", "sea-main.js")],
  outfile: bundle,
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node22",
  // ws loads these optional native helpers inside try/catch; a SEA can only require built-ins.
  external: ["bufferutil", "utf-8-validate"],
  // import.meta does not exist in CJS. Paths built from it are only used outside a SEA.
  define: { "import.meta.url": "__seePlanModuleUrl" },
  banner: {
    js: 'var __seePlanModuleUrl = require("node:url").pathToFileURL(typeof __filename === "string" ? __filename : process.execPath).href;',
  },
  legalComments: "eof",
  logLevel: "warning",
});

step("sea-config.json");
// Imported only now: PUBLIC_ASSETS reads the manifest that build-app.js just wrote.
const { PUBLIC_ASSETS } = await import("../src/assets.js");
const assets = Object.fromEntries(PUBLIC_ASSETS.map((name) => [name, path.join(ROOT, "public", name)]));
fs.writeFileSync(configFile, JSON.stringify({
  main: bundle,
  output: blob,
  disableExperimentalSEAWarning: true,
  useSnapshot: false,
  useCodeCache: false,
  assets,
}, null, 2));

step("blob");
execFileSync(process.execPath, ["--experimental-sea-config", configFile], { stdio: "inherit", cwd: ROOT });

step(`copy ${process.execPath}`);
fs.copyFileSync(process.execPath, exe);
fs.chmodSync(exe, 0o755);
if (process.platform === "darwin") execFileSync("codesign", ["--remove-signature", exe], { stdio: "inherit" });

step("inject");
await inject(exe, "NODE_SEA_BLOB", fs.readFileSync(blob), {
  sentinelFuse: FUSE,
  ...(process.platform === "darwin" ? { machoSegmentName: "NODE_SEA" } : {}),
});
if (process.platform === "darwin") execFileSync("codesign", ["--sign", "-", exe], { stdio: "inherit" });

signRelease();

step("third-party licenses");
execFileSync(process.execPath, [path.join(ROOT, "scripts", "third-party-licenses.js"), "--out", path.join(DIST, "THIRD_PARTY_LICENSES.txt"), "--node"], { stdio: "inherit", cwd: ROOT });

for (const f of [blob, configFile]) fs.rmSync(f, { force: true });
const size = (fs.statSync(exe).size / 1024 / 1024).toFixed(1);
step(`done: ${path.relative(ROOT, exe)} (${size} MB, Node ${process.version})`);
