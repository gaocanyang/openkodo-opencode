import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "../scripts/lib/jsonc.mjs";

const CLI = fileURLToPath(new URL("../scripts/install.mjs", import.meta.url));
const BUNDLED = readFileSync(new URL("../openkodo.jsonc", import.meta.url), "utf8");
const run = (config, ...args) =>
  spawnSync(process.execPath, [CLI, "--config", config, ...args], { encoding: "utf8" });

function withDir(fn) {
  const dir = mkdtempSync(path.join(tmpdir(), "openkodo-opencode-test-"));
  try {
    return fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const files = (dir) => readdirSync(dir).sort();

test("creates the config, then reports nothing to do", () =>
  withDir((dir) => {
    const config = path.join(dir, "nested", "opencode.json");
    const first = run(config);
    assert.equal(first.status, 0, first.stderr);
    assert.match(first.stdout, /Created "providers\.openkodo"/);
    assert.equal(readFileSync(config, "utf8"), BUNDLED);

    const second = run(config);
    assert.equal(second.status, 0, second.stderr);
    assert.match(second.stdout, /Nothing to do/);
    assert.deepEqual(files(path.dirname(config)), ["opencode.json"]);
  }));

test("replaces an older block and writes a backup first", () =>
  withDir((dir) => {
    const config = path.join(dir, "opencode.json");
    const old = '{\n  "model": "x/y",\n  "providers": {\n    "openkodo": {\n      "name": "Old",\n      "models": {}\n    }\n  }\n}\n';
    writeFileSync(config, old);
    const result = run(config);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /Replaced "providers\.openkodo"/);
    assert.match(result.stdout, /Backup: /);
    const text = readFileSync(config, "utf8");
    assert.deepEqual(parse(text), { model: "x/y", providers: { openkodo: parse(BUNDLED).providers.openkodo } });
    assert.ok(text.startsWith('{\n  "model": "x/y",\n'));
    const backup = files(dir).find((f) => f.startsWith("opencode.json.bak-"));
    assert.equal(readFileSync(path.join(dir, backup), "utf8"), old);
  }));

test("adds the block without touching anything else", () =>
  withDir((dir) => {
    const config = path.join(dir, "opencode.jsonc");
    const before = '// my config\n{\n  "model": "x/y", // default\n  "providers": {\n    "acme": {}\n  }\n}\n';
    writeFileSync(config, before);
    const dry = run(config, "--dry-run");
    assert.equal(dry.status, 0, dry.stderr);
    assert.match(dry.stdout, /Dry run: added/);
    assert.match(dry.stdout, /^\+ /m);
    assert.match(dry.stdout, /No files were written\./);
    assert.equal(readFileSync(config, "utf8"), before);

    const result = run(config);
    assert.equal(result.status, 0, result.stderr);
    const text = readFileSync(config, "utf8");
    assert.ok(text.includes("// my config\n") && text.includes('"model": "x/y", // default'));
    assert.deepEqual(parse(text), { model: "x/y", providers: { acme: {}, openkodo: parse(BUNDLED).providers.openkodo } });
  }));

test("uninstalls, and then reports nothing to do", () =>
  withDir((dir) => {
    const config = path.join(dir, "opencode.json");
    writeFileSync(config, BUNDLED.replace('"providers": {', '"other": 1,\n  "providers": {'));
    const result = run(config, "--uninstall");
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /Removed "providers\.openkodo"/);
    assert.deepEqual(parse(readFileSync(config, "utf8")), { $schema: "https://opencode.ai/config.json", other: 1, providers: {} });

    const again = run(config, "--uninstall");
    assert.equal(again.status, 0, again.stderr);
    assert.match(again.stdout, /Nothing to do/);
  }));

test("never rewrites a file it cannot parse", () =>
  withDir((dir) => {
    const config = path.join(dir, "opencode.json");
    const broken = '{\n  "model": "x/y",\n';
    writeFileSync(config, broken);
    const result = run(config);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /not valid JSON or JSONC/);
    assert.match(result.stderr, /Nothing was written/);
    assert.equal(readFileSync(config, "utf8"), broken);
    assert.deepEqual(files(dir), ["opencode.json"]);
  }));

test("accepts the -- separator that older npm versions pass through", () =>
  withDir((dir) => {
    const config = path.join(dir, "opencode.json");
    const dry = run(config, "--", "--dry-run");
    assert.equal(dry.status, 0, dry.stderr);
    assert.match(dry.stdout, /Dry run/);
    assert.deepEqual(files(dir), []);
    const real = run(config, "--");
    assert.equal(real.status, 0, real.stderr);
    assert.deepEqual(files(dir), ["opencode.json"]);
  }));

test("prints help and the version", () => {
  const help = spawnSync(process.execPath, [CLI, "--help"], { encoding: "utf8" });
  assert.equal(help.status, 0);
  assert.match(help.stdout, /--uninstall/);
  const version = spawnSync(process.execPath, [CLI, "--version"], { encoding: "utf8" });
  assert.equal(version.stdout.trim(), "0.1.0");
  const bad = spawnSync(process.execPath, [CLI, "--nope"], { encoding: "utf8" });
  assert.equal(bad.status, 2);
});