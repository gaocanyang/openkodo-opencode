#!/usr/bin/env node
// Validates openkodo.jsonc against OpenCode's published config schema, adds a
// few checks of its own, and scans the repo for anything that looks like a key.

import { readFile, readdir, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Ajv from "ajv";
import Ajv2019 from "ajv/dist/2019.js";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { parse } from "./lib/jsonc.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SCHEMA_URL = "https://opencode.ai/config.json";
const args = process.argv.slice(2);
const HELP = `Usage: node scripts/validate.mjs [--schema <file>]

  --schema <file>  Validate against a local copy of the schema instead of ${SCHEMA_URL}`;
if (args.includes("--help") || args.includes("-h")) {
  console.log(HELP);
  process.exit(0);
}
const schemaArg = args.indexOf("--schema") >= 0 ? args[args.indexOf("--schema") + 1] : null;

let schemaText;
try {
  schemaText = schemaArg
    ? await readFile(schemaArg, "utf8")
    : await (await fetch(SCHEMA_URL, { signal: AbortSignal.timeout(30_000) })).text();
} catch (error) {
  console.error(`Could not load the schema from ${schemaArg ?? SCHEMA_URL}: ${error.message}`);
  process.exit(1);
}
const schema = JSON.parse(schemaText);
const draft = schema.$schema ?? "";
const AjvForDraft = draft.includes("2020-12") ? Ajv2020 : draft.includes("2019-09") ? Ajv2019 : Ajv;
const ajv = new AjvForDraft({ strict: false, allErrors: true });
addFormats(ajv);

// The config schema refers to models.dev for the shared model definition.
// Load every schema it points at, as deep as those go.
const loaded = new Set([SCHEMA_URL]);
const externalRefs = (doc) => [...JSON.stringify(doc).matchAll(/"\$ref":\s*"(https?:\/\/[^"#]+)/g)].map((m) => m[1]);
for (const pending = [schema]; pending.length; ) {
  for (const url of externalRefs(pending.pop())) {
    if (loaded.has(url)) continue;
    loaded.add(url);
    try {
      const extra = await (await fetch(url, { signal: AbortSignal.timeout(30_000) })).json();
      ajv.addSchema(extra);
      pending.push(extra);
    } catch (error) {
      console.error(`Could not load the referenced schema ${url}: ${error.message}`);
      process.exit(1);
    }
  }
}
const validate = ajv.compile(schema);

const errors = [];
const file = path.join(root, "openkodo.jsonc");
const text = await readFile(file, "utf8");
let data;
try {
  data = parse(text);
} catch (error) {
  console.error(`openkodo.jsonc is not valid JSONC: ${error.message}`);
  process.exit(1);
}
if (!validate(data)) {
  for (const e of validate.errors) errors.push(`${e.instancePath || "/"} ${e.message}`);
}

const provider = data.providers?.openkodo;
if (!provider) {
  errors.push("providers.openkodo is missing");
} else {
  if (!provider.env?.includes("OPENKODO_API_KEY")) errors.push("providers.openkodo.env must name OPENKODO_API_KEY");
  if (!String(provider.settings?.baseURL ?? "").startsWith("https://")) errors.push("providers.openkodo.settings.baseURL must be an https URL");
  const models = Object.entries(provider.models ?? {});
  if (!models.length) errors.push("providers.openkodo.models is empty");
  for (const [id, m] of models) {
    if (!m.name) errors.push(`model ${id}: name is missing`);
    if (!(m.limit?.context > 0)) errors.push(`model ${id}: limit.context must be positive`);
    if (!(m.limit?.output > 0) || m.limit.output > m.limit.context) errors.push(`model ${id}: limit.output must be positive and no larger than limit.context`);
    if (m.cost && (m.cost.input < 0 || m.cost.output < 0)) errors.push(`model ${id}: cost must not be negative`);
    if (m.capabilities?.reasoning?.supported && !m.capabilities.reasoning.effort?.length) {
      errors.push(`model ${id}: reasoning is supported but effort is empty`);
    }
  }
}

// Nothing in the repo may contain a key. Keys start with ok_live_.
const SECRET = /ok_live_[A-Za-z0-9_-]{8,}/;
const SKIP = new Set(["node_modules", ".git", "dist"]);
const TEXT = /\.(m?js|jsonc?|md|ya?ml|txt|ps1|sh|toml|gitattributes|gitignore)$/i;
async function scan(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!SKIP.has(entry.name)) await scan(path.join(dir, entry.name));
      continue;
    }
    if (!TEXT.test(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if ((await stat(full)).size > 1_000_000) continue;
    const match = SECRET.exec(await readFile(full, "utf8"));
    if (match) errors.push(`${path.relative(root, full)} contains a string that looks like an OpenKodo API key`);
  }
}
await scan(root);

if (errors.length) {
  console.error(`openkodo.jsonc failed ${errors.length} check(s):\n\n${errors.map((e) => `  - ${e}`).join("\n")}`);
  process.exit(1);
}
console.log(`openkodo.jsonc is valid: ${Object.keys(provider.models).length} models, no keys in the repo.`);