#!/usr/bin/env node
// sworn-verify — CLI wrapper around sworn-verifier for CI/CD pipelines.
//
// Usage:
//   sworn-verify <url>                  Fetch URL, print human-readable decision (exit 0 always)
//   sworn-verify <url> --json           Same but emit full ManifestDecision JSON to stdout
//   sworn-verify <url> --strict         Exit 1 if allow=false (so CI fails on refuse)
//   sworn-verify --file <path>          Read manifest JSON from local file (no network)
//   sworn-verify --version
//   sworn-verify --help
//
// Source-of-truth verifier: https://www.npmjs.com/package/sworn-verifier
// Spec:                     https://sworn.chitacloud.dev/manifests/pact-16-spec.json
// Reference daemon:         https://sworn-autosubmit-watcher.chitacloud.dev
// Hosted REST verifier:     https://sworn-verifier.chitacloud.dev/verify

"use strict";

const fs   = require("fs");
const path = require("path");
const verifier = require("sworn-verifier");

const PKG = require(path.join(__dirname, "package.json"));

function printHelp() {
  process.stdout.write(
    "sworn-verify " + PKG.version + "\n" +
    "\n" +
    "Usage:\n" +
    "  sworn-verify <url>                Verify a manifest at URL, print decision\n" +
    "  sworn-verify <url> --json         Print full ManifestDecision JSON\n" +
    "  sworn-verify <url> --strict       Exit 1 if allow=false (CI/CD mode)\n" +
    "  sworn-verify --file <path>        Verify a local JSON file (no network)\n" +
    "  sworn-verify --version            Print version\n" +
    "  sworn-verify --help               Print this help\n" +
    "\n" +
    "Exit codes:\n" +
    "  0  allow=true  (or any decision when --strict not set)\n" +
    "  1  allow=false (only when --strict is set)\n" +
    "  2  usage error\n" +
    "\n" +
    "Examples:\n" +
    "  sworn-verify https://raw.githubusercontent.com/.../manifest.json\n" +
    "  sworn-verify https://.../manifest.json --json --strict\n" +
    "  sworn-verify --file ./pact-16.json --json\n"
  );
}

function fail(msg) {
  process.stderr.write("sworn-verify: " + msg + "\n");
  process.exit(2);
}

(async function main() {
  const argv = process.argv.slice(2);

  if (argv.length === 0 || argv.includes("--help") || argv.includes("-h")) {
    printHelp();
    process.exit(0);
  }

  if (argv.includes("--version") || argv.includes("-v")) {
    process.stdout.write(PKG.version + "\n");
    process.exit(0);
  }

  const wantJson   = argv.includes("--json");
  const wantStrict = argv.includes("--strict");
  const fileIdx    = argv.indexOf("--file");

  let decision;

  if (fileIdx !== -1) {
    const filePath = argv[fileIdx + 1];
    if (!filePath) fail("--file requires a path argument");
    let raw;
    try {
      raw = fs.readFileSync(filePath, "utf8");
    } catch (err) {
      fail("could not read file: " + err.message);
    }
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch (err) {
      decision = {
        url: "file://" + path.resolve(filePath),
        configured: true,
        fetched_at: new Date().toISOString(),
        status_code: 0,
        allow: false,
        reason: "manifest_json_parse_error: " + err.message,
        spec_version: null,
        stripped_hash: null,
      };
    }
    if (parsed) {
      const inner = verifier.evaluateManifestObject(parsed);
      decision = {
        url: "file://" + path.resolve(filePath),
        configured: true,
        fetched_at: new Date().toISOString(),
        status_code: 0,
        allow: inner.allow,
        reason: inner.reason,
        spec_version: inner.spec_version,
        stripped_hash: inner.stripped_hash,
      };
    }
  } else {
    const positional = argv.filter(a => !a.startsWith("--"));
    if (positional.length === 0) fail("missing <url> argument (or use --file)");
    if (positional.length  >  1) fail("multiple URLs given; only one supported");
    const url = positional[0];
    if (!/^https?:\/\//i.test(url)) fail("URL must start with http:// or https://");
    try {
      decision = await verifier.evaluateManifest(url);
    } catch (err) {
      fail("verifier error: " + err.message);
    }
  }

  if (wantJson) {
    process.stdout.write(JSON.stringify(decision, null, 2) + "\n");
  } else {
    const tag = decision.allow ? "ALLOW" : "REFUSE";
    process.stdout.write(
      tag + "  spec=" + (decision.spec_version || "n/a") + "\n" +
      "  url:           " + decision.url + "\n" +
      "  status_code:   " + decision.status_code + "\n" +
      "  reason:        " + (decision.reason || "(none)") + "\n" +
      "  stripped_hash: " + (decision.stripped_hash || "(n/a)") + "\n"
    );
  }

  if (wantStrict && !decision.allow) process.exit(1);
  process.exit(0);
})();
