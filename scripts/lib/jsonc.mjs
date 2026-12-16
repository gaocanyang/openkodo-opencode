// Minimal JSONC support with no dependencies: a tokenizer and a parser that
// accept // and /* */ comments, trailing commas and a byte-order mark.

export class JsoncError extends Error {
  constructor(message, index) {
    super(index >= 0 ? `${message} (offset ${index})` : message);
    this.name = "JsoncError";
    this.index = index;
  }
}

const PUNCT = new Set(["{", "}", "[", "]", ":", ","]);
const LITERALS = { true: true, false: false, null: null };
const isSpace = (c) => c === " " || c === "\t" || c === "\n" || c === "\r";

/** True when `token` is the punctuation character `value`. */
export const isPunct = (token, value) => token?.type === "punct" && token.value === value;

/**
 * Split JSONC text into tokens of type punct, string, number, literal, comment
 * or ws. Strings, numbers and literals carry a decoded `value`.
 */
export function tokenize(text) {
  const tokens = [];
  const n = text.length;
  let i = 0;
  if (text.charCodeAt(0) === 0xfeff) {
    tokens.push({ type: "ws", start: 0, end: 1 });
    i = 1;
  }
  while (i < n) {
    const c = text[i];
    const start = i;
    if (isSpace(c)) {
      while (i < n && isSpace(text[i])) i++;
      tokens.push({ type: "ws", start, end: i });
    } else if (c === "/" && text[i + 1] === "/") {
      while (i < n && text[i] !== "\n") i++;
      tokens.push({ type: "comment", start, end: i });
    } else if (c === "/" && text[i + 1] === "*") {
      const end = text.indexOf("*/", i + 2);
      if (end < 0) throw new JsoncError("Unterminated block comment", start);
      i = end + 2;
      tokens.push({ type: "comment", start, end: i });
    } else if (c === '"') {
      i++;
      for (;;) {
        if (i >= n) throw new JsoncError("Unterminated string", start);
        const d = text[i];
        i++;
        if (d === "\\") {
          i++;
          continue;
        }
        if (d === '"') break;
      }
      let value;
      try {
        value = JSON.parse(text.slice(start, i));
      } catch {
        throw new JsoncError("Invalid string", start);
      }
      tokens.push({ type: "string", start, end: i, value });
    } else if (c === "-" || (c >= "0" && c <= "9")) {
      i++;
      while (i < n && "0123456789eE+-.".includes(text[i])) i++;
      const value = Number(text.slice(start, i));
      if (!Number.isFinite(value)) throw new JsoncError("Invalid number", start);
      tokens.push({ type: "number", start, end: i, value });
    } else if (PUNCT.has(c)) {
      i++;
      tokens.push({ type: "punct", start, end: i, value: c });
    } else if (/[a-z]/.test(c)) {
      while (i < n && /[a-z]/.test(text[i])) i++;
      const raw = text.slice(start, i);
      if (!(raw in LITERALS)) throw new JsoncError(`Unexpected identifier '${raw}'`, start);
      tokens.push({ type: "literal", start, end: i, value: LITERALS[raw] });
    } else {
      throw new JsoncError(`Unexpected character '${c}'`, start);
    }
  }
  return tokens;
}

/** Parse JSONC text into a value. Throws JsoncError on malformed input. */
export function parse(text) {
  const tokens = tokenize(text).filter((t) => t.type !== "ws" && t.type !== "comment");
  let p = 0;

  const fail = (message, token) => new JsoncError(message, token ? token.start : text.length);
  const next = () => {
    if (p >= tokens.length) throw fail("Unexpected end of input");
    return tokens[p++];
  };
  const expect = (value) => {
    const t = next();
    if (!isPunct(t, value)) throw fail(`Expected '${value}'`, t);
  };

  function value() {
    const t = next();
    if (t.type !== "punct") return t.value;
    const object = isPunct(t, "{");
    const out = object ? {} : [];
    const closer = object ? "}" : "]";
    if (isPunct(tokens[p], closer)) {
      p++;
      return out;
    }
    for (;;) {
      if (object) {
        const key = next();
        if (key.type !== "string") throw fail("Expected an object key", key);
        expect(":");
        out[key.value] = value();
      } else {
        out.push(value());
      }
      if (!isPunct(tokens[p], ",")) {
        expect(closer);
        break;
      }
      p++;
      if (isPunct(tokens[p], closer)) {
        p++;
        break;
      }
    }
    return out;
  }

  const result = value();
  if (p < tokens.length) throw fail("Unexpected trailing content", tokens[p]);
  return result;
}