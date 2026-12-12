/*
 * Lightweight, zero-dependency syntax tokenizer + API reference annotator.
 *
 * Designed to stay tiny and 100% synchronous so SSR (`renderToStaticMarkup`),
 * client hydration, and `LiveMarkdown` section splitting produce identical
 * markup with zero bundle bloat (no Shiki WASM or browser TS compiler).
 */
import { type CodeApiRef, lookupCodeApiRef } from "./code-api-reference";

export type TokenKind =
  | "plain"
  | "keyword"
  | "type"
  | "function"
  | "string"
  | "number"
  | "comment"
  | "operator"
  | "punctuation"
  | "property"
  | "variable"
  | "tag"
  | "command";

export type HighlightToken = {
  kind: TokenKind;
  text: string;
  /** When matched in `codeApiReference`, renders with an interactive hover card. */
  refKey?: string;
};

export type HighlightedCode = {
  language: string;
  label: string;
  lines: HighlightToken[][];
  hasRefs: boolean;
};

const LANGUAGE_LABELS: Record<string, string> = {
  ts: "TypeScript",
  typescript: "TypeScript",
  tsx: "TSX",
  js: "JavaScript",
  javascript: "JavaScript",
  jsx: "JSX",
  mjs: "JavaScript",
  cjs: "JavaScript",
  json: "JSON",
  jsonc: "JSON",
  bash: "Bash",
  sh: "Shell",
  shell: "Shell",
  zsh: "Shell",
  sql: "SQL",
  css: "CSS",
  html: "HTML",
  xml: "XML",
  yaml: "YAML",
  yml: "YAML",
  http: "HTTP",
  env: "Env",
  diff: "Diff",
  md: "Markdown",
  markdown: "Markdown",
  text: "Text",
  txt: "Text",
};

const TS_KEYWORDS = new Set([
  "as",
  "async",
  "await",
  "break",
  "case",
  "catch",
  "class",
  "const",
  "continue",
  "default",
  "delete",
  "do",
  "else",
  "enum",
  "export",
  "extends",
  "finally",
  "for",
  "from",
  "function",
  "if",
  "implements",
  "import",
  "in",
  "instanceof",
  "interface",
  "keyof",
  "let",
  "new",
  "of",
  "readonly",
  "return",
  "satisfies",
  "static",
  "switch",
  "throw",
  "try",
  "type",
  "typeof",
  "var",
  "void",
  "while",
  "yield",
]);

const TS_LITERALS = new Set(["true", "false", "null", "undefined"]);

const TS_BUILTIN_TYPES = new Set([
  "AbortSignal",
  "Array",
  "BigInt",
  "Boolean",
  "Date",
  "Error",
  "Map",
  "Number",
  "Object",
  "Partial",
  "Pick",
  "Promise",
  "Readonly",
  "Record",
  "Request",
  "Response",
  "Set",
  "String",
  "URL",
  "boolean",
  "never",
  "number",
  "string",
  "unknown",
]);

const SQL_KEYWORDS = new Set([
  "ADD",
  "ALTER",
  "AND",
  "AS",
  "ASC",
  "BEGIN",
  "BY",
  "CASCADE",
  "CASE",
  "COMMIT",
  "CONSTRAINT",
  "CREATE",
  "DEFAULT",
  "DELETE",
  "DESC",
  "DISTINCT",
  "DROP",
  "ELSE",
  "END",
  "EXISTS",
  "FOR",
  "FOREIGN",
  "FROM",
  "GROUP",
  "HAVING",
  "IF",
  "IN",
  "INDEX",
  "INNER",
  "INSERT",
  "INTO",
  "IS",
  "JOIN",
  "KEY",
  "LEFT",
  "LIMIT",
  "LOCKED",
  "NOT",
  "NULL",
  "OFFSET",
  "ON",
  "OR",
  "ORDER",
  "PRIMARY",
  "REFERENCES",
  "RETURNING",
  "SELECT",
  "SET",
  "SKIP",
  "TABLE",
  "THEN",
  "UNIQUE",
  "UPDATE",
  "VALUES",
  "WHEN",
  "WHERE",
  "WITH",
]);

const SHELL_KEYWORDS = new Set([
  "cd",
  "cp",
  "curl",
  "docker",
  "echo",
  "export",
  "git",
  "ls",
  "mkdir",
  "mv",
  "node",
  "npm",
  "npx",
  "pnpm",
  "psql",
  "railway",
  "rm",
  "tsx",
]);

const SHELL_CLI_PHRASES = [
  "pnpm hooks:fire",
  "pnpm jobs:run",
  "pnpm verify",
  "pnpm db:migrate",
  "pnpm db:generate",
  "pnpm starter:take",
];

const JS_LIKE = new Set([
  "ts",
  "typescript",
  "tsx",
  "js",
  "javascript",
  "jsx",
  "mjs",
  "cjs",
]);

const SHELL_LIKE = new Set(["bash", "sh", "shell", "zsh"]);

const JSON_LIKE = new Set(["json", "jsonc"]);

export function normalizeLanguage(raw?: string | null): string {
  if (!raw) return "text";
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/^language-/, "");
  return cleaned || "text";
}

export function languageLabel(lang: string): string {
  return (
    LANGUAGE_LABELS[lang] ?? (lang === "text" ? "Code" : lang.toUpperCase())
  );
}

/** Extract `title="..."` or `filename="..."` from a Markdown fence meta string. */
export function parseCodeMetaTitle(meta?: string | null): string | null {
  if (!meta) return null;
  const match =
    /(?:^|\s)(?:title|file|filename)=(?:"([^"]+)"|'([^']+)'|(\S+))/.exec(meta);
  return match?.[1] ?? match?.[2] ?? match?.[3] ?? null;
}

/**
 * Tokenizes a single line of TS/TSX/JS/JSX code while preserving multi-segment
 * dotted expressions (like `ctx.email.send` or `c.var.db`) so they can be
 * matched as one API reference hover target.
 */
function tokenizeJsLine(
  line: string,
  state: { inBlockComment: boolean },
): HighlightToken[] {
  const tokens: HighlightToken[] = [];
  let i = 0;
  const len = line.length;

  const push = (kind: TokenKind, text: string, refKey?: string) => {
    if (!text) return;
    tokens.push(refKey ? { kind, text, refKey } : { kind, text });
  };

  while (i < len) {
    if (state.inBlockComment) {
      const end = line.indexOf("*/", i);
      if (end === -1) {
        push("comment", line.slice(i));
        return tokens;
      }
      push("comment", line.slice(i, end + 2));
      i = end + 2;
      state.inBlockComment = false;
      continue;
    }

    const ch = line[i] as string;
    const next = line[i + 1];

    // Whitespace
    if (ch === " " || ch === "\t") {
      let j = i + 1;
      while (j < len && (line[j] === " " || line[j] === "\t")) j++;
      push("plain", line.slice(i, j));
      i = j;
      continue;
    }

    // Line comment
    if (ch === "/" && next === "/") {
      push("comment", line.slice(i));
      return tokens;
    }

    // Block comment
    if (ch === "/" && next === "*") {
      const end = line.indexOf("*/", i + 2);
      if (end === -1) {
        push("comment", line.slice(i));
        state.inBlockComment = true;
        return tokens;
      }
      push("comment", line.slice(i, end + 2));
      i = end + 2;
      continue;
    }

    // Quoted strings & template strings
    if (ch === '"' || ch === "'" || ch === "`") {
      let j = i + 1;
      while (j < len) {
        if (line[j] === "\\" && j + 1 < len) {
          j += 2;
          continue;
        }
        if (line[j] === ch) {
          j++;
          break;
        }
        j++;
      }
      const raw = line.slice(i, j);
      const inner = raw.length >= 2 && raw.endsWith(ch) ? raw.slice(1, -1) : "";
      const refKey = inner && lookupCodeApiRef(inner) ? inner : undefined;
      push("string", raw, refKey);
      i = j;
      continue;
    }

    // Numbers
    if (
      (ch >= "0" && ch <= "9") ||
      (ch === "." && next !== undefined && next >= "0" && next <= "9")
    ) {
      let j = i + 1;
      while (j < len && /[\da-fA-FxXoObB._n]/.test(line[j] as string)) j++;
      push("number", line.slice(i, j));
      i = j;
      continue;
    }

    // JSX closing/opening tag like `<Banner` or `</Banner>`
    if (
      ch === "<" &&
      (next === "/" || (next !== undefined && /[A-Za-z]/.test(next)))
    ) {
      const tagMatch = /^<\/?([A-Za-z][\w.-]*)/.exec(line.slice(i));
      if (tagMatch) {
        const prefix = line[i + 1] === "/" ? "</" : "<";
        const name = tagMatch[1] as string;
        push("punctuation", prefix);
        push(
          /^[A-Z]/.test(name) ? "type" : "tag",
          name,
          lookupCodeApiRef(name) ? name : undefined,
        );
        i += prefix.length + name.length;
        continue;
      }
    }

    // Identifiers and dotted chains (e.g. `ctx.email.send`, `c.var.user`)
    if (/[A-Za-z_$]/.test(ch)) {
      let j = i + 1;
      while (j < len && /[\w$]/.test(line[j] as string)) j++;
      const ident = line.slice(i, j);

      // Look ahead for dotted API ref match (longest match first, e.g. `ctx.email.send` before `ctx.email`).
      if (line[j] === ".") {
        const chainMatch = /^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*){1,3}/.exec(
          line.slice(i),
        );
        if (chainMatch) {
          const parts = chainMatch[0].split(".");
          for (let take = parts.length; take >= 2; take--) {
            const candidate = parts.slice(0, take).join(".");
            if (lookupCodeApiRef(candidate)) {
              const after = line[i + candidate.length];
              push(
                after === "(" ? "function" : "property",
                candidate,
                candidate,
              );
              i += candidate.length;
              break;
            }
          }
          if (i > j - ident.length) continue;
        }
      }

      // Determine token kind
      const prevNonSpace = findPrevNonSpace(tokens);
      const nextChar = line[j];
      const nextNonSpace = findNextNonSpaceChar(line, j);
      const refKey = lookupCodeApiRef(ident) ? ident : undefined;

      if (TS_KEYWORDS.has(ident)) {
        push("keyword", ident, refKey);
      } else if (TS_LITERALS.has(ident)) {
        push("number", ident, refKey);
      } else if (
        TS_BUILTIN_TYPES.has(ident) ||
        (/^[A-Z]/.test(ident) && nextChar !== "(")
      ) {
        push("type", ident, refKey);
      } else if (
        nextChar === "(" ||
        (nextNonSpace === "(" && prevNonSpace?.text !== ".")
      ) {
        push("function", ident, refKey);
      } else if (nextChar === ":" && prevNonSpace?.text !== "?") {
        push("property", ident, refKey);
      } else if (prevNonSpace?.text === ".") {
        push(nextChar === "(" ? "function" : "property", ident, refKey);
      } else {
        push("plain", ident, refKey);
      }

      i = j;
      continue;
    }

    // Multi-char operators
    const two = line.slice(i, i + 2);
    const three = line.slice(i, i + 3);
    if (
      three === "===" ||
      three === "!==" ||
      three === "..." ||
      three === "??="
    ) {
      push("operator", three);
      i += 3;
      continue;
    }
    if (
      two === "=>" ||
      two === "==" ||
      two === "!=" ||
      two === "<=" ||
      two === ">=" ||
      two === "&&" ||
      two === "||" ||
      two === "??" ||
      two === "?." ||
      two === "/>"
    ) {
      push("operator", two);
      i += 2;
      continue;
    }

    if ("{}[]().,;:".includes(ch)) {
      push("punctuation", ch);
    } else if ("=+-*/<>!?|&^~%".includes(ch)) {
      push("operator", ch);
    } else {
      push("plain", ch);
    }
    i++;
  }

  return tokens;
}

function findPrevNonSpace(
  tokens: HighlightToken[],
): HighlightToken | undefined {
  for (let k = tokens.length - 1; k >= 0; k--) {
    const t = tokens[k];
    if (t?.text.trim()) return t;
  }
  return undefined;
}

function findNextNonSpaceChar(line: string, start: number): string | undefined {
  for (let k = start; k < line.length; k++) {
    const c = line[k];
    if (c !== " " && c !== "\t") return c;
  }
  return undefined;
}

function tokenizeJsonLine(line: string): HighlightToken[] {
  const tokens: HighlightToken[] = [];
  let i = 0;
  const len = line.length;
  while (i < len) {
    const ch = line[i] as string;
    if (ch === "/" && line[i + 1] === "/") {
      tokens.push({ kind: "comment", text: line.slice(i) });
      break;
    }
    if (ch === '"') {
      let j = i + 1;
      while (j < len) {
        if (line[j] === "\\" && j + 1 < len) {
          j += 2;
          continue;
        }
        if (line[j] === '"') {
          j++;
          break;
        }
        j++;
      }
      const raw = line.slice(i, j);
      const isKey = findNextNonSpaceChar(line, j) === ":";
      const inner =
        raw.length >= 2 && raw.endsWith('"') ? raw.slice(1, -1) : "";
      const refKey = inner && lookupCodeApiRef(inner) ? inner : undefined;
      tokens.push({
        kind: isKey ? "property" : "string",
        text: raw,
        ...(refKey ? { refKey } : {}),
      });
      i = j;
      continue;
    }
    if (/[-\d]/.test(ch)) {
      const m = /^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/.exec(line.slice(i));
      if (m) {
        tokens.push({ kind: "number", text: m[0] });
        i += m[0].length;
        continue;
      }
    }
    const lit = /^(?:true|false|null)\b/.exec(line.slice(i));
    if (lit) {
      tokens.push({ kind: "keyword", text: lit[0] });
      i += lit[0].length;
      continue;
    }
    if ("{}[]():,".includes(ch)) {
      tokens.push({ kind: "punctuation", text: ch });
    } else {
      tokens.push({ kind: "plain", text: ch });
    }
    i++;
  }
  return tokens;
}

function tokenizeShellLine(line: string): HighlightToken[] {
  const tokens: HighlightToken[] = [];
  let i = 0;
  const len = line.length;

  // Check leading CLI phrases like `pnpm hooks:fire`
  const leadingSpaces = /^(\s*)/.exec(line)?.[1] ?? "";
  if (leadingSpaces) {
    tokens.push({ kind: "plain", text: leadingSpaces });
    i = leadingSpaces.length;
  }

  for (const phrase of SHELL_CLI_PHRASES) {
    if (
      line.startsWith(phrase, i) &&
      (i + phrase.length === len ||
        /\s/.test(line[i + phrase.length] as string))
    ) {
      tokens.push({
        kind: "command",
        text: phrase,
        refKey: lookupCodeApiRef(phrase) ? phrase : undefined,
      });
      i += phrase.length;
      break;
    }
  }

  let firstToken = i === leadingSpaces.length;

  while (i < len) {
    const ch = line[i] as string;
    if (ch === " " || ch === "\t") {
      let j = i + 1;
      while (j < len && (line[j] === " " || line[j] === "\t")) j++;
      tokens.push({ kind: "plain", text: line.slice(i, j) });
      i = j;
      continue;
    }
    if (ch === "#") {
      tokens.push({ kind: "comment", text: line.slice(i) });
      break;
    }
    if (ch === '"' || ch === "'") {
      let j = i + 1;
      while (j < len) {
        if (ch === '"' && line[j] === "\\" && j + 1 < len) {
          j += 2;
          continue;
        }
        if (line[j] === ch) {
          j++;
          break;
        }
        j++;
      }
      const raw = line.slice(i, j);
      const inner = raw.length >= 2 && raw.endsWith(ch) ? raw.slice(1, -1) : "";
      tokens.push({
        kind: "string",
        text: raw,
        ...(inner && lookupCodeApiRef(inner) ? { refKey: inner } : {}),
      });
      i = j;
      firstToken = false;
      continue;
    }
    if (ch === "$") {
      const m = /^\$(?:\{[^}]+\}|[A-Za-z_]\w*)/.exec(line.slice(i));
      if (m) {
        tokens.push({ kind: "variable", text: m[0] });
        i += m[0].length;
        firstToken = false;
        continue;
      }
    }
    // ENV=value assignment
    const envMatch = /^([A-Z][A-Z0-9_]*)(=)/.exec(line.slice(i));
    if (envMatch) {
      tokens.push({ kind: "variable", text: envMatch[1] as string });
      tokens.push({ kind: "operator", text: "=" });
      i += envMatch[0].length;
      firstToken = false;
      continue;
    }
    // Flags like --payload or -H
    const flagMatch = /^--?[A-Za-z0-9][\w-]*/.exec(line.slice(i));
    if (flagMatch) {
      tokens.push({ kind: "property", text: flagMatch[0] });
      i += flagMatch[0].length;
      firstToken = false;
      continue;
    }
    // Word / event name / command
    let j = i;
    while (j < len && !/[\s"'#]/.test(line[j] as string)) j++;
    const word = line.slice(i, j);
    const refKey = lookupCodeApiRef(word) ? word : undefined;
    if (firstToken && SHELL_KEYWORDS.has(word)) {
      tokens.push({
        kind: "command",
        text: word,
        ...(refKey ? { refKey } : {}),
      });
    } else if (refKey) {
      tokens.push({ kind: "string", text: word, refKey });
    } else if (/^https?:\/\//.test(word)) {
      tokens.push({ kind: "string", text: word });
    } else {
      tokens.push({ kind: "plain", text: word });
    }
    i = j;
    firstToken = false;
  }

  return tokens;
}

function tokenizeSqlLine(line: string): HighlightToken[] {
  const tokens: HighlightToken[] = [];
  let i = 0;
  const len = line.length;
  while (i < len) {
    const ch = line[i] as string;
    if (ch === "-" && line[i + 1] === "-") {
      tokens.push({ kind: "comment", text: line.slice(i) });
      break;
    }
    if (ch === "'") {
      let j = i + 1;
      while (j < len) {
        if (line[j] === "'" && line[j + 1] === "'") {
          j += 2;
          continue;
        }
        if (line[j] === "'") {
          j++;
          break;
        }
        j++;
      }
      tokens.push({ kind: "string", text: line.slice(i, j) });
      i = j;
      continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      let j = i + 1;
      while (j < len && /[\w]/.test(line[j] as string)) j++;
      const word = line.slice(i, j);
      tokens.push({
        kind: SQL_KEYWORDS.has(word.toUpperCase()) ? "keyword" : "plain",
        text: word,
      });
      i = j;
      continue;
    }
    if (/\d/.test(ch)) {
      let j = i + 1;
      while (j < len && /[\d.]/.test(line[j] as string)) j++;
      tokens.push({ kind: "number", text: line.slice(i, j) });
      i = j;
      continue;
    }
    tokens.push({ kind: "plain", text: ch });
    i++;
  }
  return tokens;
}

function tokenizeHttpLine(line: string): HighlightToken[] {
  const req = /^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)(\s+)(\S+)(.*)$/.exec(
    line,
  );
  if (req) {
    return [
      { kind: "keyword", text: req[1] as string },
      { kind: "plain", text: req[2] as string },
      { kind: "string", text: req[3] as string },
      ...(req[4] ? [{ kind: "comment" as const, text: req[4] }] : []),
    ];
  }
  const hdr = /^([A-Za-z0-9-]+)(:\s*)(.*)$/.exec(line);
  if (hdr) {
    return [
      { kind: "property", text: hdr[1] as string },
      { kind: "punctuation", text: hdr[2] as string },
      { kind: "string", text: hdr[3] as string },
    ];
  }
  return [{ kind: "plain", text: line }];
}

function tokenizeEnvLine(line: string): HighlightToken[] {
  const trimmed = line.trimStart();
  if (trimmed.startsWith("#")) return [{ kind: "comment", text: line }];
  const m = /^(\s*)([A-Za-z_][A-Za-z0-9_]*)(=)(.*)$/.exec(line);
  if (m) {
    return [
      ...(m[1] ? [{ kind: "plain" as const, text: m[1] }] : []),
      { kind: "variable", text: m[2] as string },
      { kind: "operator", text: "=" },
      { kind: "string", text: m[4] as string },
    ];
  }
  return [{ kind: "plain", text: line }];
}

/**
 * Highlights a code snippet into per-line typed tokens and attaches API
 * reference keys for interactive hover cards.
 */
export function highlightCode(
  source: string,
  rawLanguage?: string | null,
): HighlightedCode {
  const language = normalizeLanguage(rawLanguage);
  const label = languageLabel(language);
  const clean = source.replace(/\n$/, "");
  const rawLines = clean.split("\n");
  const jsState = { inBlockComment: false };

  const lines = rawLines.map((line) => {
    if (JS_LIKE.has(language)) return tokenizeJsLine(line, jsState);
    if (JSON_LIKE.has(language)) return tokenizeJsonLine(line);
    if (SHELL_LIKE.has(language)) return tokenizeShellLine(line);
    if (language === "sql") return tokenizeSqlLine(line);
    if (language === "http") return tokenizeHttpLine(line);
    if (language === "env") return tokenizeEnvLine(line);
    return [{ kind: "plain" as const, text: line }];
  });

  let hasRefs = false;
  outer: for (const line of lines) {
    for (const token of line) {
      if (token.refKey) {
        hasRefs = true;
        break outer;
      }
    }
  }

  return { language, label, lines, hasRefs };
}

export type { CodeApiRef };
