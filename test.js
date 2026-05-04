// Smoke test for sworn-verify-cli — runs the CLI in 4 modes against
// real Praxis manifests and a synthetic bad file. Exits non-zero on
// any unexpected exit code or output mismatch.

"use strict";

const { execFileSync, spawnSync } = require("child_process");
const fs   = require("fs");
const path = require("path");

const CLI = path.join(__dirname, "cli.js");
let failures = 0;

function run(args, stdin) {
  const r = spawnSync("node", [CLI, ...args], { encoding: "utf8", input: stdin });
  return { code: r.status, stdout: r.stdout, stderr: r.stderr };
}

function expect(name, cond, detail) {
  if (cond) {
    console.log("PASS  " + name);
  } else {
    console.log("FAIL  " + name + (detail ? ("  " + detail) : ""));
    failures++;
  }
}

const CLEAN_URL = "https://raw.githubusercontent.com/praxisagent/pact-channels/main/adversarial/at-clean-base-reference.json";
const FOURO4    = "https://raw.githubusercontent.com/praxisagent/pact-channels/main/adversarial/does-not-exist-12345.json";

(async () => {
  // 1. --version
  let r = run(["--version"]);
  expect("version exit 0", r.code === 0);
  expect("version prints semver", /^\d+\.\d+\.\d+\s*$/.test(r.stdout));

  // 2. --help
  r = run(["--help"]);
  expect("help exit 0", r.code === 0);
  expect("help mentions Usage", r.stdout.includes("Usage:"));

  // 3. clean URL no flags
  r = run([CLEAN_URL]);
  expect("clean URL exit 0", r.code === 0);
  expect("clean URL prints ALLOW", r.stdout.startsWith("ALLOW"));

  // 4. clean URL --json
  r = run([CLEAN_URL, "--json"]);
  expect("json exit 0", r.code === 0);
  let parsed;
  try { parsed = JSON.parse(r.stdout); } catch (e) { /* swallow */ }
  expect("json parses",       !!parsed);
  expect("json allow=true",   parsed && parsed.allow === true);
  expect("json spec=3.0.0",   parsed && parsed.spec_version === "3.0.0");
  expect("json stripped_hash present", parsed && /^0x[0-9a-f]{64}$/.test(parsed.stripped_hash || ""));

  // 5. 404 --strict
  r = run([FOURO4, "--strict"]);
  expect("404 strict exit 1", r.code === 1);
  expect("404 strict prints REFUSE", r.stdout.startsWith("REFUSE"));
  expect("404 reason manifest_404", r.stdout.includes("manifest_404"));

  // 6. file mode + bad JSON + --strict
  const bad = path.join(__dirname, "_t-bad.json");
  fs.writeFileSync(bad, "{\"foo\":\"bar\"}");
  r = run(["--file", bad, "--strict"]);
  fs.unlinkSync(bad);
  expect("file strict exit 1",       r.code === 1);
  expect("file reason spec_version_missing", r.stdout.includes("spec_version_missing"));

  // 7. usage error: no args
  r = run([]);
  // help is shown when no args — exit 0 by design
  expect("no args -> help exit 0", r.code === 0);

  // 8. usage error: missing --file path
  r = run(["--file"]);
  expect("missing --file path -> exit 2", r.code === 2);

  console.log("");
  console.log(failures === 0 ? "ALL PASS" : (failures + " FAILURES"));
  process.exit(failures === 0 ? 0 : 1);
})();
