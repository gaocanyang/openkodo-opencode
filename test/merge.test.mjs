import { test } from "node:test";
import assert from "node:assert/strict";
import { JsoncError, parse } from "../scripts/lib/jsonc.mjs";
import { extractBlock, removeBlock, renderDiff, upsert } from "../scripts/lib/merge.mjs";

const BLOCK = `{
  "name": "OpenKodo",
  // the key lives in the service environment
  "env": ["OPENKODO_API_KEY"],
  "models": {}
}`;
const parsed = () => ({ name: "OpenKodo", env: ["OPENKODO_API_KEY"], models: {} });

test("creates a document from an empty file", () => {
  const { text, action } = upsert("", BLOCK);
  assert.equal(action, "created");
  assert.equal(
    text,
    '{\n  "providers": {\n    "openkodo": {\n      "name": "OpenKodo",\n      // the key lives in the service environment\n      "env": ["OPENKODO_API_KEY"],\n      "models": {}\n    }\n  }\n}\n',
  );
  assert.deepEqual(parse(text), { providers: { openkodo: parsed() } });
});

test("keeps a comments-only file", () => {
  const { text, action } = upsert("// nothing here yet\n", BLOCK);
  assert.equal(action, "created");
  assert.ok(text.startsWith("// nothing here yet\n{\n"));
  assert.deepEqual(parse(text).providers.openkodo, parsed());
});

test("adds providers to a file that has none", () => {
  const before = '{\n  "$schema": "https://opencode.ai/config.json",\n  // models\n  "model": "a/b" // trailing\n}\n';
  const { text, action } = upsert(before, BLOCK);
  assert.equal(action, "added");
  assert.equal(
    text,
    '{\n  "$schema": "https://opencode.ai/config.json",\n  // models\n  "model": "a/b", // trailing\n  "providers": {\n    "openkodo": {\n      "name": "OpenKodo",\n      // the key lives in the service environment\n      "env": ["OPENKODO_API_KEY"],\n      "models": {}\n    }\n  }\n}\n',
  );
  assert.deepEqual(parse(text), { $schema: "https://opencode.ai/config.json", model: "a/b", providers: { openkodo: parsed() } });
});

test("adds the provider next to existing providers", () => {
  const before = '{\n  "providers": {\n    "acme": {\n      "name": "Acme" // last\n    }\n  },\n  "model": "acme/x"\n}\n';
  const { text, action } = upsert(before, BLOCK);
  assert.equal(action, "added");
  assert.equal(
    text,
    '{\n  "providers": {\n    "acme": {\n      "name": "Acme" // last\n    },\n    "openkodo": {\n      "name": "OpenKodo",\n      // the key lives in the service environment\n      "env": ["OPENKODO_API_KEY"],\n      "models": {}\n    }\n  },\n  "model": "acme/x"\n}\n',
  );
  assert.deepEqual(parse(text), { providers: { acme: { name: "Acme" }, openkodo: parsed() }, model: "acme/x" });
});

test("replaces an existing block and keeps the comment above it", () => {
  const before = '{\n  "providers": {\n    // added by hand\n    "openkodo": {\n      "name": "Old",\n      "models": {}\n    },\n    "acme": {}\n  }\n}\n';
  const { text, action } = upsert(before, BLOCK);
  assert.equal(action, "replaced");
  assert.equal(
    text,
    '{\n  "providers": {\n    // added by hand\n    "openkodo": {\n      "name": "OpenKodo",\n      // the key lives in the service environment\n      "env": ["OPENKODO_API_KEY"],\n      "models": {}\n    },\n    "acme": {}\n  }\n}\n',
  );
  assert.equal(upsert(text, BLOCK).action, "unchanged");
  assert.equal(upsert(text, BLOCK).text, text);
});

test("matches CRLF files and keeps a BOM", () => {
  const before = "\uFEFF{\r\n  \"providers\": {}\r\n}\r\n";
  const { text, action } = upsert(before, BLOCK);
  assert.equal(action, "added");
  assert.ok(text.startsWith("\uFEFF{"));
  assert.ok(!/(?<!\r)\n/.test(text), "every line break is CRLF");
  assert.deepEqual(parse(text).providers.openkodo, parsed());
});

test("handles trailing commas, one-line objects and tabs", () => {
  for (const before of ['{\n  "providers": {\n    "acme": {},\n  },\n}\n', '{"providers":{}}']) {
    const { text } = upsert(before, BLOCK);
    assert.deepEqual(parse(text).providers.openkodo, parsed(), before);
  }
  assert.equal(
    upsert('{\n\t"providers": {\n\t\t"acme": {}\n\t}\n}\n', BLOCK).text,
    '{\n\t"providers": {\n\t\t"acme": {},\n\t\t"openkodo": {\n\t\t\t"name": "OpenKodo",\n\t\t\t// the key lives in the service environment\n\t\t\t"env": ["OPENKODO_API_KEY"],\n\t\t\t"models": {}\n\t\t}\n\t}\n}\n',
  );
});

test("is not fooled by braces and comment markers inside strings", () => {
  const before = '{\n  "weird": "{ /* not a comment */ }", // } ]\n  "providers": {\n    "acme": {}\n  }\n}\n';
  const { text } = upsert(before, BLOCK);
  assert.deepEqual(parse(text), { weird: "{ /* not a comment */ }", providers: { acme: {}, openkodo: parsed() } });
});

test("refuses a malformed or unsuitable file", () => {
  for (const before of ["{\n", '{ "a": }', "not json", "[]"]) {
    assert.throws(() => upsert(before, BLOCK), JsoncError, before);
  }
  assert.throws(() => upsert('{"providers": []}', BLOCK), /must be an object/);
  assert.throws(() => removeBlock("{"), JsoncError);
});

test("removes the block wherever it sits", () => {
  const kept = '{\n  "providers": {\n    "acme": {}\n  }\n}\n';
  assert.deepEqual(removeBlock('{\n  "providers": {\n    "openkodo": {},\n    "acme": {}\n  }\n}\n'), { text: kept, action: "removed" });
  assert.deepEqual(removeBlock('{\n  "providers": {\n    "acme": {},\n    "openkodo": {}\n  }\n}\n'), { text: kept, action: "removed" });
  assert.equal(
    removeBlock('{\n  "providers": {\n    "openkodo": {}\n  },\n  "a": 1\n}\n').text,
    '{\n  "providers": {\n  },\n  "a": 1\n}\n',
  );
  assert.equal(removeBlock('{"providers":{"openkodo":{}}}').text, '{"providers":{}}');
  assert.deepEqual(removeBlock('{\n  "a": 1\n}\n'), { text: '{\n  "a": 1\n}\n', action: "absent" });
  assert.equal(removeBlock('{\n  "providers": {}\n}\n').action, "absent");
});

test("adding then removing leaves a clean file with the same content", () => {
  const before = '{\n  // keep me\n  "providers": {\n    "acme": {}, // x\n  }\n}\n';
  const { text } = upsert(before, BLOCK);
  const after = removeBlock(text).text;
  assert.deepEqual(parse(after), parse(before));
  assert.equal(after, '{\n  // keep me\n  "providers": {\n    "acme": {}\n  }\n}\n');
});

test("extracts the raw block with its comments", () => {
  const text = '{\n  "providers": {\n    "openkodo": {\n      // hi\n      "name": "X"\n    }\n  }\n}\n';
  assert.equal(extractBlock(text), '{\n      // hi\n      "name": "X"\n    }');
  assert.throws(() => extractBlock('{"providers":{}}'), JsoncError);
});

test("renders a short diff", () => {
  assert.equal(renderDiff("a\nb\nc\n", "a\nB\nc\n"), "  a\n- b\n+ B\n  c");
  assert.equal(renderDiff("x", "x"), "");
  assert.match(renderDiff("a\nb\nc\n", "a\nB\nc\n"), /^- b$/m);
});