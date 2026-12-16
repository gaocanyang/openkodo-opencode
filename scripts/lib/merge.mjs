// Comment-preserving edits of an OpenCode config file (JSON or JSONC).
// Every function parses the file first, so a malformed config is never rewritten.

import { JsoncError, isPunct, parse, tokenize } from "./jsonc.mjs";

const DEFAULTS = { key: "providers", provider: "openkodo" };
const significant = (text) => tokenize(text).filter((t) => t.type !== "ws" && t.type !== "comment");

/** Index in `sig` just past the value that starts at `sig[i]`. */
function skipValue(sig, i) {
  let depth = 0;
  for (let j = i; j < sig.length; j++) {
    if (isPunct(sig[j], "{") || isPunct(sig[j], "[")) depth++;
    else if (isPunct(sig[j], "}") || isPunct(sig[j], "]")) depth--;
    else if (depth === 0) return j + 1;
    if (depth === 0) return j + 1;
  }
  throw new JsoncError("Unexpected end of input", -1);
}

/** Members of the object whose `{` is `sig[open]`, in file order. */
function objectMembers(sig, open) {
  const out = [];
  let i = open + 1;
  if (isPunct(sig[i], "}")) return out;
  for (;;) {
    const key = sig[i];
    if (!key || key.type !== "string") throw new JsoncError("Expected an object key", key ? key.start : -1);
    if (!isPunct(sig[i + 1], ":")) throw new JsoncError("Expected ':' after an object key", sig[i + 1]?.start ?? -1);
    const valueStart = i + 2;
    const valueEnd = skipValue(sig, valueStart);
    out.push({ key: key.value, keyToken: key, valueStart, valueEnd });
    if (isPunct(sig[valueEnd], ",")) {
      i = valueEnd + 1;
      if (isPunct(sig[i], "}")) return out;
      continue;
    }
    return out;
  }
}

function locate(text, opts) {
  const sig = significant(text);
  if (!isPunct(sig[0], "{")) throw new JsoncError("The config file must contain a JSON object", sig[0]?.start ?? 0);
  const root = { open: 0, close: sig.length - 1 };
  const container = objectMembers(sig, root.open).findLast((m) => m.key === opts.key);
  return { sig, root, container };
}

/** Indentation of the line that contains `offset`, or "" when the prefix is not blank. */
function lineIndentAt(text, offset) {
  const lineStart = text.lastIndexOf("\n", offset - 1) + 1;
  const prefix = text.slice(lineStart, offset);
  return /^[\t ]*$/.test(prefix) ? prefix : "";
}

/** Indentation of the first indented line, which is usually one level. */
function detectIndentUnit(text) {
  for (const line of text.split(/\r?\n/)) {
    const lead = line.match(/^[\t ]+/);
    if (lead && line.trim()) return lead[0];
  }
  return "  ";
}

/** Re-indent a `{ ... }` block so its closing brace sits at `keyIndent` and its children one `unit` deeper. */
function reindent(block, keyIndent, unit, eol) {
  const lines = block.replace(/\r\n?/g, "\n").split("\n");
  const width = (line) => line.match(/^\s*/)[0].length;
  const closeWidth = lines.length > 1 ? width(lines[lines.length - 1]) : 0;
  let childWidth = closeWidth;
  for (let i = 1; i < lines.length - 1; i++) {
    if (lines[i].trim()) {
      childWidth = width(lines[i]);
      break;
    }
  }
  const sourceUnit = Math.max(1, childWidth - closeWidth);
  return lines
    .map((line, i) => {
      if (i === 0) return line;
      if (!line.trim()) return "";
      const levels = Math.max(0, Math.floor((width(line) - closeWidth) / sourceUnit));
      return keyIndent + unit.repeat(levels) + line.trimStart();
    })
    .join(eol);
}

function freshDocument(key, provider, block) {
  return `{\n  ${JSON.stringify(key)}: {\n    ${JSON.stringify(provider)}: ${reindent(block, "    ", "  ", "\n")}\n  }\n}\n`;
}

/** Append `"name": valueText` as the last member of the object that spans `sig[open]` to `sig[close]`. */
function appendMember(text, sig, open, close, name, valueText, eol, memberIndent, closeIndent) {
  const prefix = `${memberIndent}${JSON.stringify(name)}: ${valueText}`;
  const members = objectMembers(sig, open);
  if (members.length === 0) {
    const gap = text.slice(sig[open].end, close.start);
    const lastNl = gap.lastIndexOf("\n");
    const lead = lastNl >= 0 ? gap.slice(0, lastNl + 1) : gap + eol;
    const trail = lastNl >= 0 ? gap.slice(lastNl + 1) : closeIndent;
    return text.slice(0, sig[open].end) + lead + prefix + eol + trail + text.slice(close.start);
  }
  const last = members[members.length - 1];
  const lastToken = sig[last.valueEnd - 1];
  const comma = isPunct(sig[last.valueEnd], ",") ? "" : ",";
  const gap = text.slice(lastToken.end, close.start);
  const split = /^([\s\S]*\n)([\t ]*)$/.exec(gap);
  if (split) {
    return text.slice(0, lastToken.end) + comma + split[1] + prefix + eol + split[2] + text.slice(close.start);
  }
  return text.slice(0, lastToken.end) + comma + gap + prefix + eol + text.slice(close.start);
}

/**
 * Put `block` (the raw text of a `{ ... }` value) at `providers.<provider>`.
 * Returns the new text and one of "created", "added", "replaced" or "unchanged".
 */
export function upsert(text, block, opts = {}) {
  const options = { ...DEFAULTS, ...opts };
  const { key, provider } = options;
  if (!significant(text).length) {
    const head = text.trim() ? text.trimEnd() + "\n" : "";
    return { text: head + freshDocument(key, provider, block), action: "created" };
  }
  parse(text);
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  let state = locate(text, options);
  if (!state.container) {
    const unit = detectIndentUnit(text);
    const rootMembers = objectMembers(state.sig, state.root.open);
    const memberIndent = rootMembers.length
      ? lineIndentAt(text, rootMembers[0].keyToken.start)
      : lineIndentAt(text, state.root.close.start) + unit;
    const rootIndent = lineIndentAt(text, state.root.close.start);
    text = appendMember(
      text,
      state.sig,
      state.root.open,
      state.sig[state.root.close],
      key,
      "{}",
      eol,
      rootMembers.length ? memberIndent : rootIndent + unit,
      rootIndent,
    );
    state = locate(text, options);
  }
  const { sig, container } = state;
  if (!isPunct(sig[container.valueStart], "{")) {
    throw new JsoncError(`'${key}' must be an object`, sig[container.valueStart].start);
  }
  const members = objectMembers(sig, container.valueStart);
  const existing = members.findLast((m) => m.key === provider);
  const unit = detectIndentUnit(text);
  if (existing) {
    const keyIndent = lineIndentAt(text, existing.keyToken.start);
    const start = sig[existing.valueStart].start;
    const end = sig[existing.valueEnd - 1].end;
    const next = text.slice(0, start) + reindent(block, keyIndent, unit, eol) + text.slice(end);
    return { text: next, action: next === text ? "unchanged" : "replaced" };
  }
  const containerIndent = lineIndentAt(text, container.keyToken.start);
  const memberIndent = members.length ? lineIndentAt(text, members[0].keyToken.start) : containerIndent + unit;
  const close = sig[container.valueEnd - 1];
  const next = appendMember(
    text,
    sig,
    container.valueStart,
    close,
    provider,
    reindent(block, memberIndent, unit, eol),
    eol,
    memberIndent,
    containerIndent,
  );
  return { text: next, action: "added" };
}

/**
 * Remove `providers.<provider>`. Returns the new text and "removed" or "absent".
 * The surrounding `providers` object stays, even when it ends up empty.
 */
export function removeBlock(text, opts = {}) {
  const options = { ...DEFAULTS, ...opts };
  const { provider } = options;
  if (!significant(text).length) return { text, action: "absent" };
  parse(text);
  const { sig, container } = locate(text, options);
  if (!container) return { text, action: "absent" };
  const target = objectMembers(sig, container.valueStart).findLast((m) => m.key === provider);
  if (!target) return { text, action: "absent" };

  const backToLineStart = (offset) => {
    let i = offset;
    while (i > 0 && (text[i - 1] === " " || text[i - 1] === "\t")) i--;
    return i > 0 && text[i - 1] === "\n" ? i : offset;
  };
  let start = target.keyToken.start;
  let end = sig[target.valueEnd - 1].end;
  const after = sig[target.valueEnd];
  const before = sig[sig.indexOf(target.keyToken) - 1];
  const swallowLineBreak = () => {
    const newline = /^\r?\n/.exec(text.slice(end));
    if (newline) end += newline[0].length;
  };
  if (isPunct(after, ",")) {
    end = after.end;
    swallowLineBreak();
    start = backToLineStart(start);
  } else if (isPunct(before, ",")) {
    start = before.start;
  } else {
    start = backToLineStart(start);
    swallowLineBreak();
  }
  return { text: text.slice(0, start) + text.slice(end), action: "removed" };
}

/** Raw text of the `{ ... }` value at `providers.<provider>`, comments included. */
export function extractBlock(text, opts = {}) {
  const options = { ...DEFAULTS, ...opts };
  parse(text);
  const { sig, container } = locate(text, options);
  const member = container && objectMembers(sig, container.valueStart).findLast((m) => m.key === options.provider);
  if (!member) throw new JsoncError(`'${options.key}.${options.provider}' not found`, 0);
  return text.slice(sig[member.valueStart].start, sig[member.valueEnd - 1].end);
}

/** Short line diff of the one region that differs between `before` and `after`. */
export function renderDiff(before, after, context = 3, maxChanged = 400) {
  if (before === after) return "";
  const lines = (text) => {
    const out = text.split(/\r?\n/);
    if (out.at(-1) === "") out.pop();
    return out;
  };
  const a = lines(before);
  const b = lines(after);
  let prefix = 0;
  while (prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) prefix++;
  let suffix = 0;
  while (
    suffix < a.length - prefix &&
    suffix < b.length - prefix &&
    a[a.length - 1 - suffix] === b[b.length - 1 - suffix]
  ) {
    suffix++;
  }
  const removed = a.length - prefix - suffix;
  const added = b.length - prefix - suffix;
  const elided = removed + added > maxChanged;
  const shown = (n) => (elided ? Math.floor(maxChanged / 2) : n);
  const out = [];
  const push = (mark, lines, from, to) => {
    for (let i = from; i < to; i++) out.push(mark + lines[i]);
  };
  push("  ", a, Math.max(0, prefix - context), prefix);
  push("- ", a, prefix, prefix + shown(removed));
  push("+ ", b, prefix, prefix + shown(added));
  if (elided) out.push(`  ... (${removed + added - maxChanged} more changed lines)`);
  push("  ", b, b.length - suffix, Math.min(b.length, b.length - suffix + context));
  return out.join("\n");
}