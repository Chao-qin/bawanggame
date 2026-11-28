// Lossless gate: compares freshly built bld/j2me.js and bld/main-all.js with the hand-maintained bundles
// committed before the kernel was built from source (commit bff97c9). Both sides are tokenized with acorn;
// comments and whitespace are dropped, every other token must match exactly (type and source text).
// The only exceptions are listed in ALLOWANCES: TypeScript emit rules that the hand-edited bundle did not follow,
// each limited to one named function (see README.md for why they are equivalent).
//
// usage: node verify-lossless.mjs [--ref <git-rev>] [--built <dir>] [--only <bundle>] [--max <n>]
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import * as acorn from "acorn";

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : fallback;
};
const ref = opt("--ref", "bff97c9");
const builtDir = opt("--built", join(here, "..", "bld"));
const maxReports = Number(opt("--max", "10"));
const repoRoot = execFileSync("git", ["rev-parse", "--show-toplevel"], { cwd: here, encoding: "utf8" }).trim();
const bundles = opt("--only") ? [opt("--only")] : ["j2me.js", "main-all.js"];

function tokenize(src) {
  const tokens = [];
  const tokenizer = acorn.tokenizer(src, {
    ecmaVersion: "latest",
    sourceType: "script",
    allowHashBang: true,
    allowReturnOutsideFunction: true,
    locations: true,
    onComment: () => {},
  });
  for (const token of tokenizer) {
    if (token.type === acorn.tokTypes.eof) break;
    const text = src.slice(token.start, token.end);
    tokens.push({ key: token.type.label + "\u0000" + text, text, line: token.loc.start.line });
  }
  return tokens;
}

// Each allowance applies only inside the body of the function assigned to `fn` (e.g. "A.prototype.b = function").
const ALLOWANCES = [
  {
    bundle: "j2me.js",
    fn: "ClassInfo.prototype.buildVTable",
    what: "let/const emitted as var (TypeScript ES5 target)",
    // ref token, built token -> {skipRef, skipBuilt}
    match: (r, b) => (r?.text === "let" || r?.text === "const") && b?.text === "var" && { ref: 1, built: 1 },
  },
  {
    bundle: "j2me.js",
    fn: "Context.prototype.wait",
    what: "statement semicolon added where the bundle relied on ASI",
    match: (r, b) => b?.key === ";\u0000;" && r?.key !== ";\u0000;" && { ref: 0, built: 1 },
  },
];

// Token index range [start, end) of the body of `<fn> = function (...) { ... }`.
function functionRange(tokens, fn) {
  const pattern = fn.split(/(\.)/).filter(Boolean).concat(["=", "function"]);
  const ranges = [];
  for (let i = 0; i + pattern.length <= tokens.length; i++) {
    if (!pattern.every((t, k) => tokens[i + k].text === t)) continue;
    let k = i + pattern.length;
    while (k < tokens.length && tokens[k].text !== "{") k++;
    let depth = 0;
    const start = k;
    for (; k < tokens.length; k++) {
      if (tokens[k].text === "{" || tokens[k].text === "${") depth++;
      else if (tokens[k].text === "}" && --depth === 0) break;
    }
    ranges.push([start, k + 1]);
  }
  if (ranges.length !== 1) throw new Error(`allowance anchor ${fn} found ${ranges.length} times`);
  return ranges[0];
}

function lineOf(src, n) {
  return (src.split("\n")[n - 1] ?? "").trim().slice(0, 160);
}

// Reports up to maxReports differing regions, resynchronising on the next run of 16 equal tokens.
function compare(name, refSrc, builtSrc) {
  const a = tokenize(refSrc);
  const b = tokenize(builtSrc);
  const reports = [];
  const allowances = ALLOWANCES.filter((x) => x.bundle === name).map((x) => ({
    ...x,
    refRange: functionRange(a, x.fn),
    builtRange: functionRange(b, x.fn),
    applied: 0,
  }));
  const inside = ([s, e], n) => n >= s && n < e;
  let i = 0;
  let j = 0;
  const RUN = 16;
  const WINDOW = 4000;
  const runMatches = (x, y) => {
    for (let k = 0; k < RUN; k++) {
      if (x + k >= a.length || y + k >= b.length) return x + k >= a.length && y + k >= b.length;
      if (a[x + k].key !== b[y + k].key) return false;
    }
    return true;
  };
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i].key === b[j].key) {
      i++;
      j++;
      continue;
    }
    const allowance = allowances.find((x) => inside(x.refRange, i) && inside(x.builtRange, j) && x.match(a[i], b[j]));
    if (allowance) {
      const skip = allowance.match(a[i], b[j]);
      i += skip.ref;
      j += skip.built;
      allowance.applied++;
      continue;
    }
    const at = { refLine: a[i]?.line ?? "EOF", builtLine: b[j]?.line ?? "EOF" };
    let found = null;
    search: for (let d = 1; d <= WINDOW && !found; d++) {
      for (let x = 0; x <= d; x++) {
        const y = d - x;
        if (runMatches(i + x, j + y)) {
          found = [i + x, j + y];
          break search;
        }
      }
    }
    reports.push(at);
    if (!found || reports.length >= maxReports) break;
    [i, j] = found;
  }
  for (const x of allowances) {
    console.log(`     ${name}: allowed ${x.applied} x ${x.what} in ${x.fn}`);
  }
  if (reports.length === 0) {
    const note = allowances.some((x) => x.applied) ? ", allowances above" : "";
    console.log(`OK   ${name}: ${a.length} tokens identical (comments and whitespace ignored${note})`);
    return true;
  }
  console.log(`FAIL ${name}: ref ${a.length} tokens, built ${b.length} tokens`);
  for (const r of reports) {
    console.log(`  ref ${ref}:${r.refLine}  | ${typeof r.refLine === "number" ? lineOf(refSrc, r.refLine) : ""}`);
    console.log(`  built      :${r.builtLine}  | ${typeof r.builtLine === "number" ? lineOf(builtSrc, r.builtLine) : ""}`);
  }
  return false;
}

let ok = true;
for (const bundle of bundles) {
  const repoPath = relative(repoRoot, join(here, "..", "bld", bundle)).split("\\").join("/");
  const refSrc = execFileSync("git", ["show", `${ref}:${repoPath}`], { cwd: repoRoot, encoding: "utf8", maxBuffer: 64 << 20 });
  const builtSrc = readFileSync(join(builtDir, bundle), "utf8");
  ok = compare(bundle, refSrc, builtSrc) && ok;
}
process.exit(ok ? 0 : 1);
