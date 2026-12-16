import { test } from "node:test";
import assert from "node:assert/strict";
import { JsoncError, parse, tokenize } from "../scripts/lib/jsonc.mjs";

test("parses comments, trailing commas, a BOM and awkward strings", () => {
  const text =
    '\uFEFF// head\n{ /* c */ "a": 1, "s": "x//y /*z*/ \\"q\\"", "arr": [1, 2,], "t": true, "n": null, "neg": -1.5e3, "}": "brace key", // tail\n}';
  assert.deepEqual(parse(text), {
    a: 1,
    s: 'x//y /*z*/ "q"',
    arr: [1, 2],
    t: true,
    n: null,
    neg: -1500,
    "}": "brace key",
  });
  assert.deepEqual(parse("[]"), []);
  assert.deepEqual(parse("{}"), {});
  assert.deepEqual(parse(JSON.stringify({ a: [{ b: 2 }] }, null, 2)), { a: [{ b: 2 }] });
});

test("rejects malformed input with an offset", () => {
  for (const bad of ["", "{", '{"a"', '"unterminated', "/* no end", '{ "a": 1 } extra', "tru", "{ 'a': 1 }", '{"a": "\\x"}']) {
    assert.throws(() => parse(bad), JsoncError, bad);
  }
  try {
    parse('{\n  "a": tru\n}');
    assert.fail("expected a throw");
  } catch (error) {
    assert.ok(error instanceof JsoncError);
    assert.match(error.message, /offset 9/);
  }
});

test("tokens carry offsets and values", () => {
  const tokens = tokenize('{ "k": "v" // c\n}').filter((t) => t.type !== "ws");
  assert.deepEqual(
    tokens.map((t) => [t.type, t.value]),
    [["punct", "{"], ["string", "k"], ["punct", ":"], ["string", "v"], ["comment", undefined], ["punct", "}"]],
  );
  assert.equal('{ "k": "v" // c\n}'.slice(tokens[3].start, tokens[3].end), '"v"');
});