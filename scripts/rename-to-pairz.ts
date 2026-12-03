#!/usr/bin/env node
/**
 * Renames Copilotz to Pairz in this repository, the same way every time, so it
 * can be run again on whatever main is when the name switches. Explicit rules,
 * in order: what's kept first (masked, so no later rule touches it), then what's
 * renamed. Run from anywhere; it works on the files git tracks.
 *
 *   node scripts/rename-to-pairz.ts                 # dry run: each rule's count, and the moves
 *   node scripts/rename-to-pairz.ts --list=<rule>   # …and each line a rule matches, to review it
 *                                                   #    (`lowercase` and `brand` catch the rest)
 *   node scripts/rename-to-pairz.ts --apply         # moves files, rewrites them, then regenerates
 *                                                   #    the docs index and llms.txt
 *                                                   #    and formats (deno fmt)
 *   node scripts/rename-to-pairz.ts --apply --no-regen   # the rewrite alone
 *
 * Running it again after --apply changes nothing: what's left of the old name
 * is what the keep-list keeps. On a newer main: branch from it, take this
 * file, run it with --apply, commit, then cherry-pick the hand-made commits
 * (the shims, the environment fallback, the changelog, the logo).
 *
 * Files it never touches (SKIP): the changelog's history, the license's
 * copyright line, and the hand-made compatibility code, which names the old
 * packages and variables on purpose.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const args = process.argv.slice(2);
const apply = args.includes("--apply");
const regen = !args.includes("--no-regen");
const listed = args.find((a) => a.startsWith("--list="))?.slice("--list=".length);

type Rule = {
  name: string;
  /** Why: printed with the counts, and the reason a name is kept. */
  why: string;
  pattern: RegExp;
  /** The replacement (`$1` as String.replace takes it); none for a keep rule. */
  to?: string;
  /** Only in these files (repo-relative paths). */
  files?: RegExp;
};

/** Never rewritten: history, legal text, and the hand-made compatibility code. */
const SKIP = [
  /^CHANGELOG\.md$/, // historical entries stay as written; the rename's entry is hand-made
  /^LICENSE$/, // "Copyright (c) 2024 Copilotz Contributors": a legal line, the founder's call
  /^scripts\/rename-to-pairz\.ts$/,
  /^scripts\/npm\/shims\.ts$/, // builds the copilotz and @copilotz/* shims
  /^runtime\/legacy-env\.ts$/, // PAIRZ_* first, then COPILOTZ_* with a warning
  /^runtime\/tests\/legacy-env\.test\.ts$/,
  /^cli\/legacy\.ts$/, // gen writes the package name an app already imports
  /^cli\/tests\/legacy\.test\.ts$/,
  /\.(png|jpe?g|gif|ico|webp|woff2?|ttf|otf|pdf|zip|gz|tgz|wasm)$/,
];

/** Renamed before anything is kept: names inside a kept shape that must follow the packages. */
const FIRST: Rule[] = [
  {
    name: "npm-tarballs",
    why: "npm pack names a tarball after its package (pairz-<v>.tgz, pairz-work-<v>.tgz)",
    pattern: /copilotz-(\$\{name#@)copilotz\//g,
    to: "pairz-$1pairz/",
    files: /^\.github\/workflows\//,
  },
  {
    name: "npm-tarballs",
    why: "npm pack names a tarball after its package",
    pattern: /`copilotz-<(version|name)>/g,
    to: "`pairz-<$1>",
    files: /^\.github\/workflows\//,
  },
];

/**
 * Kept as they are in 1.x, so nobody is signed out, loses data, or has an app,
 * a computer or a dashboard break. Each is "kept for compatibility, revisit in 2.0".
 */
const KEEP: Rule[] = [
  {
    name: "github",
    why: "the GitHub org and repository: real URLs until the repository moves to pairzhq",
    pattern: /copilotzhq(?:\/copilotz\b)?/g,
  },
  {
    name: "service-ids",
    why:
      "the computer program's installed service: launchd label, systemd unit, Windows task, the release's binary names auto-update fetches",
    pattern:
      /com\.copilotz\.computer|copilotz-computer\b[\w.$-]*|TASK = "Copilotz computer"|-TaskName 'Copilotz computer'/g,
  },
  {
    name: "program-folders",
    why:
      "where the computer program keeps itself, its state, its logs and people's files (~/.copilotz/bin, %LOCALAPPDATA%\\Copilotz, ~/.config/copilotz, ~/Copilotz/<org>, ~/Library/Logs/Copilotz)",
    pattern:
      /\\Copilotz\b|'Copilotz\\bin'|~[/\\]Copilotz\b|Logs\/Copilotz\b|(?:\.config|XDG_CONFIG_HOME)\/copilotz\b/g,
  },
  {
    name: "program-folders",
    why: "the same folders, as the computer program's code and tests build them",
    pattern:
      /\/Copilotz\b|"Logs", "Copilotz"|, "Copilotz"(?=[,)])|endsWith\("Copilotz"\)|"\.config"\), "copilotz"/g,
    files: /^plugins\/compute\//,
  },
  {
    name: "dot-folders",
    why:
      "folders on disk: an app's .copilotz/build (its package.json maps #copilotz/* there), a computer's .copilotz/ (engines, browser profiles, jobs, state)",
    pattern: /(?<=[\s"'`(/\\~=]|\\n|^)\.copilotz(?=[/"'`\\)\s,;:]|$)/gm,
  },
  {
    name: "import-alias",
    why: "apps' package.json imports map #copilotz/* to the generated plugins",
    pattern: /#copilotz\b/g,
  },
  {
    name: "generated-file",
    why: "the file gen writes in every app (copilotz-env.d.ts), which apps' configs ignore by name",
    pattern: /copilotz-env\.d\.ts/g,
  },
  {
    name: "postgres",
    why:
      "stored: the default PostgreSQL schema, its tables, the tenant setting, view comments the store compares",
    pattern:
      /schema(?:\s*\?\?\s*|:\s*|\s+|\s*=\s*)"copilotz"|\(default "copilotz"\)|SCHEMA copilotz\b|(?<![\w-])copilotz\.(?:tenant|events|meta|nodes|edges|vectors|blobs)\b|copilotz \$\{hash|`copilotz` schema|`copilotz` unless `schema`|search_path TO copilotz\b|Replace `copilotz` with the store's schema/g,
  },
  {
    name: "snake-names",
    why:
      "stored or external snake_case names: PostgreSQL roles and tables (copilotz_lease, copilotz_maintenance), SQLite's copilotz_regex, MCP's copilotz_read tool, Prometheus metrics, shell variables",
    pattern: /(?<![A-Za-z0-9])_*copilotz_\w*/g,
  },
  {
    name: "metrics",
    why: "metric names and the OTLP scope dashboards and alerts query",
    pattern:
      /(?<![\w-])copilotz\.(?:op|job|commit|transaction|events|processor|executors|cache|elevated|timer|usage|llm|memory)\b|scope: \{ name: "copilotz" \}/g,
  },
  {
    name: "sqlite-file",
    why: "the example's database file",
    pattern: /copilotz\.sqlite\b/g,
  },
  {
    name: "browser-keys",
    why:
      "browser storage keys and service-worker messages (localStorage, the worker an open tab still runs), and PostgreSQL advisory-lock keys",
    pattern: /(?<![\w-])copilotz:(?=[a-z$])|copilotz\.chat\.last\b/g,
  },
  {
    name: "css-and-dom",
    why:
      "CSS classes and variables apps target (copilotz-*, --copilotz-*), element ids, keyframes, the style precedence apps join, storage keys and cache names, the front's header, the generated copilotz-env.d.ts",
    pattern:
      /(?<![\w-])(?:--)?copilotz-[A-Za-z0-9_-]*|x-copilotz-front|precedence="copilotz"|precedence=\\"copilotz\\"/g,
  },
  {
    name: "routes-and-assets",
    why:
      "URLs apps, proxies, open tabs and installed computers call: /__copilotz/… routes, /assets/copilotz/… files",
    pattern: /__copilotz(?=\/)|assets(?:\\?\/)copilotz(?=\\?\/)/g,
  },
  {
    name: "mcp-names",
    why:
      "MCP names clients keep: the computer program's server name in engines' saved config and permissions (mcp__copilotz__…), the widget's _meta keys (copilotz/widget…)",
    pattern:
      /MCP_NAME = "copilotz"|mcp__copilotz(?:__)?|timeouts, \{ copilotz:|(?<![\w])copilotz__\w+|mcp_servers\.copilotz\b|server: "copilotz"|\(copilotz MCP Server\)|`copilotz\/lookup`|(?<![\w@/.-])copilotz\/(?:widget|reads|result|error|grant)\b/g,
  },
  {
    name: "crypto-labels",
    why:
      "HKDF salt and info strings keys are derived with: changing them voids signed links and makes sealed secrets unreadable",
    pattern: /encode\("copilotz[^"]*"\)/g,
  },
  {
    name: "crawler",
    why: "the web tools' user agent token, so sites that block CopilotzBot by name still can",
    pattern: /CopilotzBot/g,
  },
];

/** Renamed, in this order, after the keep-list is masked. */
const RENAME: Rule[] = [
  {
    name: "domain-compass",
    why: "Compass: compass.copilotz.com → compass.pairz.ai",
    pattern: /compass(\\?)\.copilotz(\\?)\.com\b/g,
    to: "compass$1.pairz$2.ai",
  },
  {
    name: "domain-previews",
    why: "previews: <id>-preview.copilotz.app → <id>-preview.pairz.dev",
    pattern: /(-preview\.)copilotz\.app\b/g,
    to: "$1pairz.dev",
  },
  {
    name: "domain-previews",
    why: "the previews' user-content domain → pairz.dev",
    pattern: /copilotz\.app\b/g,
    to: "pairz.dev",
    files:
      /^plugins\/compute\/computers\/shared\/settings\.ts$|^plugins\/compute\/tests\/previews\.test\.ts$|^packages\/directory\/collections\/org-host\.ts$/,
  },
  {
    name: "domain-site",
    why: "the website: copilotz.com → pairz.ai",
    pattern: /copilotz(\\?)\.com\b/g,
    to: "pairz$1.ai",
  },
  {
    name: "domain-apps",
    why: "published apps: copilotz.app → pairz.app",
    pattern: /copilotz(\\?)\.app\b/g,
    to: "pairz$1.app",
  },
  {
    name: "jsr-core",
    why: "JSR: @copilotz/copilotz → @pairz/pairz",
    pattern: /@copilotz\/copilotz\b/g,
    to: "@pairz/pairz",
  },
  {
    name: "jsr-scope",
    why: "JSR's API, by scope",
    pattern: /scopes\/copilotz\//g,
    to: "scopes/pairz/",
  },
  {
    name: "npm-scope",
    why: "the product packages: @copilotz/<name> → @pairz/<name> (npm and JSR)",
    pattern: /@copilotz\//g,
    to: "@pairz/",
  },
  {
    name: "exported-constants",
    why: "exported names: COPILOTZ_ABOUT, COPILOTZ_MARK, COPILOTZ_FULL → PAIRZ_*",
    pattern: /COPILOTZ_(ABOUT|MARK|FULL)\b/g,
    to: "PAIRZ_$1",
  },
  {
    name: "env-vars",
    why:
      "environment variables: COPILOTZ_* → PAIRZ_* (reads fall back to COPILOTZ_* through runtime/legacy-env.ts, by hand)",
    pattern: /COPILOTZ_(?=[A-Z0-9])/g,
    to: "PAIRZ_",
  },
  {
    name: "import-specifiers",
    why: 'imports and module names: "copilotz", "copilotz/web"… → "pairz", "pairz/web"…',
    pattern:
      /(?<=(?:\bfrom|\bimport|declare module|import\()\s*["'`])copilotz(?=["'`/])|(?<=resolve\(["'`])copilotz(?=["'`/])/g,
    to: "pairz",
  },
  {
    name: "package-name",
    why:
      "the npm package and its CLI: npm:copilotz, copilotz@<v>, node_modules/copilotz, npx copilotz, copilotz gen|init",
    pattern:
      /(?<=npm:|node_modules\/|npx (?:--no-install )?)copilotz\b|\bcopilotz(?=@[\d^~<n])|\bcopilotz(?= (?:gen|init)\b)/g,
    to: "pairz",
  },
  {
    name: "brand",
    why: "the name in prose, titles and words people see: Copilotz → Pairz",
    pattern: /Copilotz/g,
    to: "Pairz",
  },
  {
    name: "lowercase",
    why: "every other copilotz: names, paths, identifiers, JSON keys",
    pattern: /copilotz/g,
    to: "pairz",
  },
  {
    name: "uppercase",
    why: "every other COPILOTZ",
    pattern: /COPILOTZ/g,
    to: "PAIRZ",
  },
];

// ---

const git = (...a: string[]) => {
  const r = spawnSync("git", a, { cwd: ROOT, encoding: "utf8", maxBuffer: 1 << 28 });
  if (r.status !== 0) throw new Error(`git ${a.join(" ")}: ${r.stderr}`);
  return r.stdout;
};
const tracked = git("ls-files", "-z").split("\0").filter(Boolean)
  .filter((path) => existsSync(join(ROOT, path)));
const skipped = (path: string) => SKIP.some((pattern) => pattern.test(path));

type Count = { matches: number; files: Set<string> };
const counts = new Map<string, Count>();
const count = (rule: string, file: string, n: number) => {
  if (!n) return;
  const c = counts.get(rule) ?? { matches: 0, files: new Set<string>() };
  c.matches += n;
  c.files.add(file);
  counts.set(rule, c);
};
const lines: string[] = [];
const show = (rule: string, file: string, text: string, index: number) => {
  if (listed !== rule) return;
  const line = text.slice(0, index).split("\n").length;
  const start = text.lastIndexOf("\n", index - 1) + 1;
  const end = text.indexOf("\n", index);
  lines.push(
    `${file}:${line}: ${text.slice(start, end < 0 ? undefined : end).trim().slice(0, 160)}`,
  );
};

const applies = (rule: Rule, file: string) => !rule.files || rule.files.test(file);
const MASK = /\u0000(\d+)\u0001/g;

/** The text with the rules applied, counting each rule's matches. */
function rewrite(text: string, file: string): string {
  let out = text;
  const replace = (rule: Rule) => {
    if (!applies(rule, file)) return;
    rule.pattern.lastIndex = 0;
    let n = 0;
    out = out.replace(rule.pattern, (...m) => {
      n++;
      const offset = m.find((value) => typeof value === "number") as number;
      show(rule.name, file, out, offset);
      return rule.to!.replace(/\$(\d)/g, (_, i: string) => m[Number(i)] ?? "");
    });
    count(rule.name, file, n);
  };
  for (const rule of FIRST) replace(rule);
  const kept: string[] = [];
  for (const rule of KEEP) {
    if (!applies(rule, file)) continue;
    let n = 0;
    out = out.replace(rule.pattern, (match: string, ...m) => {
      n++;
      const offset = m.find((value) => typeof value === "number") as number;
      show(rule.name, file, out, offset);
      kept.push(match);
      return `\u0000${kept.length - 1}\u0001`;
    });
    count(`keep:${rule.name}`, file, n);
  }
  for (const rule of RENAME) replace(rule);
  return out.replace(MASK, (_, i: string) => kept[Number(i)]);
}

const binary = (bytes: Buffer) => bytes.subarray(0, 8000).includes(0);

// 1. Moves: a tracked path that names copilotz, to the same path with pairz.
const moves: [string, string][] = [];
for (const path of tracked) {
  if (skipped(path) || !/copilotz/.test(path)) continue;
  const to = path.replace(/copilotz/g, "pairz");
  if (!existsSync(join(ROOT, to))) moves.push([path, to]);
}

// 2. Contents.
const changes: [string, string][] = [];
for (const path of tracked) {
  if (skipped(path)) continue;
  const bytes = readFileSync(join(ROOT, path));
  if (binary(bytes)) continue;
  const text = bytes.toString("utf8");
  if (!/copilotz/i.test(text)) continue;
  const out = rewrite(text, path);
  if (out !== text) changes.push([path, out]);
}

const order = [...FIRST, ...RENAME].map((r) => r.name).concat(KEEP.map((r) => `keep:${r.name}`));
const sorted = [...counts].sort(([a], [b]) => order.indexOf(a) - order.indexOf(b));
const kept = sorted.filter(([name]) => name.startsWith("keep:"));
const renamed = sorted.filter(([name]) => !name.startsWith("keep:"));
const why = (name: string) =>
  [...FIRST, ...KEEP, ...RENAME].find((r) => r.name === name.replace(/^keep:/, ""))?.why ?? "";
const row = ([name, c]: [string, Count]) =>
  `  ${name.padEnd(26)} ${String(c.matches).padStart(6)} in ${
    String(c.files.size).padStart(4)
  } files  ${why(name)}`;

console.log(
  `${apply ? "Renaming" : "Dry run (--apply to write)"}: ${tracked.length} files tracked`,
);
console.log(`\nRenamed (${renamed.reduce((n, [, c]) => n + c.matches, 0)}):`);
for (const entry of renamed) console.log(row(entry));
console.log(`\nKept for compatibility (${kept.reduce((n, [, c]) => n + c.matches, 0)}):`);
for (const entry of kept) console.log(row(entry));
console.log(`\nFiles moved (${moves.length}):`);
for (const [from, to] of moves) console.log(`  ${from} → ${to}`);
console.log(`\nFiles rewritten: ${changes.length}`);
if (listed) console.log(`\n${listed}:\n${lines.join("\n") || "  (none)"}`);

if (apply) {
  for (const [from, to] of moves) {
    spawnSync("mkdir", ["-p", dirname(join(ROOT, to))]);
    git("mv", from, to);
  }
  const moved = new Map(moves);
  for (const [path, text] of changes) writeFileSync(join(ROOT, moved.get(path) ?? path), text);
  if (regen) {
    const run = (cmd: string, ...a: string[]) => {
      console.log(`\n$ ${cmd} ${a.join(" ")}`);
      const r = spawnSync(cmd, a, { cwd: ROOT, stdio: "inherit" });
      if (r.status !== 0) throw new Error(`${cmd} ${a.join(" ")} failed`);
    };
    // Not `scripts/describe.ts --docs`: its check fails on main as it is (plugins no layer names),
    // and the rules rewrite its pages as it would.
    run("python3", "scripts/docs-index.py");
    run("node", "scripts/llms.ts");
    run("deno", "fmt", "--quiet");
  }
  console.log("\nDone. Review with git diff, then commit.");
}
