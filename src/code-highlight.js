/**
 * A small syntax highlighter, used by the React code box and by Markdown plans. It only splits text into tokens:
 * it never makes HTML, and the tokens joined together are always the exact input. Every rule moves forward and
 * never rescans, so the time grows linearly with the text. An unknown language is one plain token.
 */

/** Longer snippets stay plain, so a huge block never makes thousands of elements. */
export const MAX_HIGHLIGHT_CHARS = 50_000;

/** @typedef {"plain" | "keyword" | "string" | "comment" | "number" | "tag"} TokenKind */
/** @typedef {{ kind: TokenKind, text: string }} Token */

const words = (s) => new Set(s.split(" "));

const JS_WORDS =
  "as async await break case catch class const continue default delete do else enum export extends false finally for from function if implements import in instanceof interface let new null of private public readonly return static super switch this throw true try type typeof undefined var void while yield";
const SYSTEM_WORDS = `${JS_WORDS} abstract base bool byte char chan decimal defer double dyn fallthrough final float fn foreach func go impl int internal long map match mod move mut namespace nil object out override package pub range record ref sealed self short string struct trait use using virtual where`;

const C_LIKE = { line: ["//"], block: [["/*", "*/"]], quotes: "\"'" };
/** quotes: one-line strings. multi: delimiters of strings that may span lines. */
const GRAMMARS = {
  js: { ...C_LIKE, multi: ["`"], words: words(JS_WORDS) },
  system: { ...C_LIKE, multi: ["`"], words: words(SYSTEM_WORDS) },
  json: { line: ["//"], block: [], quotes: '"', words: words("true false null") },
  css: { line: [], block: [["/*", "*/"]], quotes: "\"'", words: words("important media import supports keyframes var calc root") },
  python: {
    line: ["#"],
    block: [],
    quotes: "\"'",
    multi: ['"""', "'''"],
    words: words("and as assert async await break class continue def del elif else except False finally for from global if import in is lambda None nonlocal not or pass raise return True try while with yield"),
  },
  shell: {
    line: ["#"],
    block: [],
    quotes: "\"'",
    words: words("case cd do done echo elif else esac exit export fi for function git if in local node npm npx return see set sudo then while claude"),
  },
  powershell: {
    line: ["#"],
    block: [["<#", "#>"]],
    quotes: "\"'",
    noEscape: true,
    words: words("begin break catch continue else elseif end exit finally foreach function if in npm param process return see switch throw try where while claude"),
  },
  sql: {
    line: ["--"],
    block: [["/*", "*/"]],
    quotes: "\"'",
    ignoreCase: true,
    words: words("add alter and as asc by case create delete desc distinct drop else end exists from group having in index inner insert into is join key left like limit not null on or order outer primary right select set table then union update values view when where with"),
  },
  yaml: { line: ["#"], block: [], quotes: "\"'", words: words("true false null yes no") },
  html: { markup: true },
  diff: { diff: true },
};

const LANGUAGES = new Map(
  Object.entries({
    js: ["js", "JavaScript"],
    javascript: ["js", "JavaScript"],
    mjs: ["js", "JavaScript"],
    cjs: ["js", "JavaScript"],
    jsx: ["js", "JSX"],
    ts: ["js", "TypeScript"],
    typescript: ["js", "TypeScript"],
    tsx: ["js", "TSX"],
    java: ["system", "Java"],
    c: ["system", "C"],
    cpp: ["system", "C++"],
    cs: ["system", "C#"],
    csharp: ["system", "C#"],
    go: ["system", "Go"],
    rust: ["system", "Rust"],
    rs: ["system", "Rust"],
    json: ["json", "JSON"],
    jsonc: ["json", "JSON"],
    css: ["css", "CSS"],
    scss: ["css", "SCSS"],
    py: ["python", "Python"],
    python: ["python", "Python"],
    sh: ["shell", "Shell"],
    bash: ["shell", "Bash"],
    shell: ["shell", "Shell"],
    zsh: ["shell", "Shell"],
    powershell: ["powershell", "PowerShell"],
    ps1: ["powershell", "PowerShell"],
    pwsh: ["powershell", "PowerShell"],
    sql: ["sql", "SQL"],
    yaml: ["yaml", "YAML"],
    yml: ["yaml", "YAML"],
    html: ["html", "HTML"],
    xml: ["html", "XML"],
    svg: ["html", "SVG"],
    diff: ["diff", "Diff"],
    patch: ["diff", "Diff"],
  }),
);

/** Every known language name with its title, for the title bars of Markdown plans. */
export const LANGUAGE_TITLES = [...LANGUAGES].map(([name, [, title]]) => [name, title]);

/**
 * "js" → "JavaScript"; an unknown language → "Code".
 * @param {string} [language]
 */
export function languageTitle(language) {
  return LANGUAGES.get((language ?? "").toLowerCase())?.[1] ?? "Code";
}

// Sticky, with no nested repeats: each match starts where the last one ended.
const SPACE = /\s+/y;
const NUMBER = /\d[\w.]*/y;
const WORD = /[A-Za-z_$][\w$]*/y;
const MARKUP_NAME = /<[/!?]?[A-Za-z][\w:.-]*/y;

/** Where a one-line string that starts at `from` ends: its closing quote, the end of the line, or of the text. */
function stringEnd(code, from, escapes) {
  const quote = code[from];
  for (let i = from + 1; i < code.length; i++) {
    const c = code[i];
    if (c === "\n") return i;
    if (escapes && c === "\\" && code[i + 1] !== "\n") i++;
    else if (c === quote) return i + 1;
  }
  return code.length;
}

/** Where a string or comment with a closing delimiter ends. */
function closeEnd(code, from, close, escapes) {
  if (!escapes) {
    const at = code.indexOf(close, from);
    return at === -1 ? code.length : at + close.length;
  }
  for (let i = from; i < code.length; i++) {
    if (code[i] === "\\") i++;
    else if (code.startsWith(close, i)) return i + close.length;
  }
  return code.length;
}

function lineEnd(code, from) {
  const at = code.indexOf("\n", from);
  return at === -1 ? code.length : at;
}

function matchEnd(re, code, at) {
  re.lastIndex = at;
  return re.test(code) ? re.lastIndex : at;
}

function scanCode(code, g, push) {
  for (let i = 0; i < code.length; ) {
    let kind = "plain";
    let end = matchEnd(SPACE, code, i);
    if (end === i) {
      end = i + 1;
      const block = g.block.find(([open]) => code.startsWith(open, i));
      const multi = g.multi?.find((open) => code.startsWith(open, i));
      const number = matchEnd(NUMBER, code, i);
      const word = matchEnd(WORD, code, i);
      if (block) {
        kind = "comment";
        end = closeEnd(code, i + block[0].length, block[1], false);
      } else if (g.line.some((open) => code.startsWith(open, i) && (open !== "#" || i === 0 || /\s/.test(code[i - 1])))) {
        kind = "comment";
        end = lineEnd(code, i);
      } else if (multi) {
        kind = "string";
        end = closeEnd(code, i + multi.length, multi, true);
      } else if (g.quotes.includes(code[i])) {
        kind = "string";
        end = stringEnd(code, i, !g.noEscape);
      } else if (number > i) {
        kind = "number";
        end = number;
      } else if (word > i) {
        end = word;
        const text = code.slice(i, end);
        if (g.words.has(g.ignoreCase ? text.toLowerCase() : text)) kind = "keyword";
        else if (code[end] === "(") kind = "tag";
      }
    }
    push(kind, end);
    i = end;
  }
}

function scanMarkup(code, push) {
  let inTag = false;
  for (let i = 0; i < code.length; ) {
    let kind = "plain";
    let end = i + 1;
    if (code.startsWith("<!--", i)) {
      kind = "comment";
      end = closeEnd(code, i + 4, "-->", false);
    } else if (inTag && (code[i] === '"' || code[i] === "'")) {
      kind = "string";
      end = closeEnd(code, i + 1, code[i], false);
    } else if (inTag && code[i] === ">") {
      kind = "tag";
      inTag = false;
    } else {
      const name = matchEnd(MARKUP_NAME, code, i);
      if (name > i) {
        kind = "tag";
        end = name;
        inTag = true;
      }
    }
    push(kind, end);
    i = end;
  }
}

function scanDiff(code, push) {
  for (let i = 0; i < code.length; ) {
    const end = Math.min(code.length, lineEnd(code, i) + 1);
    const c = code[i];
    push(c === "+" ? "string" : c === "-" ? "keyword" : c === "@" ? "comment" : "plain", end);
    i = end;
  }
}

/**
 * The tokens of a snippet. Their texts joined are exactly `code`.
 * @param {string} code
 * @param {string} [language]
 * @returns {Token[]}
 */
export function tokenize(code, language) {
  const name = LANGUAGES.get((language ?? "").toLowerCase())?.[0];
  if (!code) return [];
  if (!name || code.length > MAX_HIGHLIGHT_CHARS) return [{ kind: "plain", text: code }];
  /** @type {Token[]} */
  const out = [];
  /** @type {TokenKind} */
  let runKind = "plain";
  let runStart = 0;
  let last = 0;
  const flush = () => {
    if (last > runStart) out.push({ kind: runKind, text: code.slice(runStart, last) });
  };
  const push = (kind, end) => {
    if (kind !== runKind) {
      flush();
      runKind = kind;
      runStart = last;
    }
    last = end;
  };
  const g = GRAMMARS[name];
  if (g.markup) scanMarkup(code, push);
  else if (g.diff) scanDiff(code, push);
  else scanCode(code, g, push);
  flush();
  return out;
}
