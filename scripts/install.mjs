#!/usr/bin/env node
// Adds the OpenKodo provider from openkodo.jsonc to OpenCode's global config,
// or removes it with --uninstall. Comments, ordering and line breaks in the
// existing file survive; a backup is written next to it first.

import { access, copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { JsoncError } from "./lib/jsonc.mjs";
import { extractBlock, removeBlock, renderDiff, upsert } from "./lib/merge.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const pkg = JSON.parse(await readFile(path.join(here, "..", "package.json"), "utf8"));
const BUNDLED = path.join(here, "..", "openkodo.jsonc");
const PROVIDER = "openkodo";

const HELP = `Usage: openkodo-opencode [options]

Adds the "openkodo" provider from openkodo.jsonc to your global OpenCode config.
Running it again replaces the block with the current one, so it also updates the
model list.

Options:
  -c, --config <path>  Edit this file instead of the global OpenCode config
  -n, --dry-run        Show what would change and write nothing
      --uninstall      Remove the "openkodo" block
  -v, --version        Print the version
  -h, --help           Show this help`;

function parseArgs(argv) {
  const out = { config: null, dryRun: false, uninstall: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--") continue; // npm versions before 12 pass this separator through
    if (a === "--config" || a === "-c") {
      out.config = argv[++i];
      if (!out.config) {
        console.error(`${a} needs a file path\n\n${HELP}`);
        process.exit(2);
      }
    } else if (a === "--dry-run" || a === "-n") out.dryRun = true;
    else if (a === "--uninstall") out.uninstall = true;
    else if (a === "--version" || a === "-v") {
      console.log(pkg.version);
      process.exit(0);
    } else if (a === "--help" || a === "-h") {
      console.log(HELP);
      process.exit(0);
    } else {
      console.error(`Unknown argument: ${a}\n\n${HELP}`);
      process.exit(2);
    }
  }
  return out;
}

function defaultConfigPath() {
  const dirs = [];
  if (process.env.XDG_CONFIG_HOME) dirs.push(path.join(process.env.XDG_CONFIG_HOME, "opencode"));
  dirs.push(path.join(homedir(), ".config", "opencode"));
  for (const dir of dirs) {
    for (const name of ["opencode.jsonc", "opencode.json"]) {
      const file = path.join(dir, name);
      if (existsSync(file)) return file;
    }
  }
  return path.join(dirs.at(-1), "opencode.json");
}

const stamp = () => {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
};

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const configPath = path.resolve(args.config ?? defaultConfigPath());
  const exists = await access(configPath).then(
    () => true,
    () => false,
  );
  const original = exists ? await readFile(configPath, "utf8") : "";

  let result;
  try {
    if (args.uninstall) {
      result = removeBlock(original, { provider: PROVIDER });
    } else {
      const bundled = await readFile(BUNDLED, "utf8");
      result = !exists || !original.trim()
        ? { text: bundled, action: "created" }
        : upsert(original, extractBlock(bundled, { provider: PROVIDER }), { provider: PROVIDER });
    }
  } catch (error) {
    if (!(error instanceof JsoncError)) throw error;
    console.error(
      [
        `${configPath} is not valid JSON or JSONC: ${error.message}`,
        "Nothing was written. Fix the file, or paste the \"openkodo\" object from openkodo.jsonc into it by hand:",
        BUNDLED,
      ].join("\n"),
    );
    process.exit(1);
  }

  if (args.uninstall && result.action === "absent") {
    console.log(`No "${PROVIDER}" block in ${configPath}. Nothing to do.`);
    return;
  }
  if (result.text === original) {
    console.log(`${configPath} already has this "${PROVIDER}" block. Nothing to do.`);
    return;
  }

  const verb = { created: "Created", added: "Added", replaced: "Replaced", removed: "Removed" }[result.action];
  if (args.dryRun) {
    console.log(`Dry run: ${verb.toLowerCase()} "providers.${PROVIDER}" in ${configPath}.`);
    const diff = renderDiff(original, result.text);
    if (diff) console.log(`\n${diff}\n`);
    console.log("No files were written.");
    return;
  }

  if (exists) {
    const backup = `${configPath}.bak-${stamp()}`;
    await copyFile(configPath, backup);
    console.log(`Backup: ${backup}`);
  }
  await mkdir(path.dirname(configPath), { recursive: true });
  await writeFile(configPath, result.text);
  console.log(`${verb} "providers.${PROVIDER}" in ${configPath}.`);
  if (!args.uninstall) {
    console.log(
      [
        "OpenCode reads config changes without a restart.",
        "If you have not set your key yet:",
        "  opencode service set env OPENKODO_API_KEY ok_live_...",
        "Then pick a model with /models.",
      ].join("\n"),
    );
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});