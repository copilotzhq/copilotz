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
 * Nothing keeps the old name in 1.0. What's stored or installed gets a neutral
 * name, neither the old one nor the new (the database's tables, schema,
 * setting and locks; the computer program's service, folders and binaries;
 * the labels keys are derived with), so a later rename never touches them;
 * everything else says Pairz.
 *
 * Running it again after --apply changes nothing: what's left of the old name
 * is history, the old packages' shims, and the code that reads what an older
 * release left (in the files SKIP names, or on a line that says
 * `legacy name`). On a newer main: branch from it, take this file, run it with
 * --apply, commit, then cherry-pick the hand-made commits.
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
  /** The replacement (`$1` as String.replace takes it, or a function of the match); none to keep. */
  to?: string | ((match: string) => string);
  /** Only in these files (repo-relative paths). */
  files?: RegExp;
};

/**
 * Never rewritten: history, and the hand-made code that names the old name on
 * purpose, to read what an older release left (`legacy` in its file's name).
 */
const SKIP = [
  /^CHANGELOG\.md$/, // historical entries stay as written; the rename's entry is hand-made
  /^scripts\/rename-to-pairz\.ts$/,
  /^scripts\/npm\/shims\.ts$/, // builds the copilotz and @copilotz/* shims
  // PAIRZ_* then COPILOTZ_*; gen in an old app; the database's, the computer's and the browser's
  // old names, moved off once.
  /(?:^|\/)(?:program-)?legacy(?:-[\w-]+)?(?:\.test)?\.tsx?$/,
  /\.(png|jpe?g|gif|ico|webp|woff2?|ttf|otf|pdf|zip|gz|tgz|wasm)$/,
];

/** This release: what a version pinned under the old name points at under the new one. */
const VERSION = (JSON.parse(readFileSync(join(ROOT, "deno.json"), "utf8")) as { version: string })
  .version;

/** Renamed before anything is kept: names inside a kept shape that must follow the packages. */
const FIRST: Rule[] = [
  {
    name: "version-pins",
    why:
      "a version pinned under the old name, which the new one never had: this release's (scripts/version.ts moves it on)",
    pattern:
      /(?<=(?:^|[\s`'"(:])(?:npm:|jsr:)?(?:@copilotz\/[\w-]+|copilotz)@\^?)\d+\.\d+\.\d+(?:-[0-9A-Za-z.]+)?(?=[\s`'"/)]|$)|(?<=for `copilotz` `)\d+\.\d+\.\d+(?:-[0-9A-Za-z.]+)?(?=`)/gm,
    to: VERSION,
  },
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

/** Kept as they are. */
const KEEP: Rule[] = [
  {
    name: "legacy-reads",
    why: "a line that reads what an older release left under the old name (it says `legacy name`)",
    pattern: /^.*legacy name.*$/gm,
  },
  {
    name: "other-repositories",
    why:
      "the GitHub org's other repositories (the courses): real URLs until they move too, the founder's call",
    pattern: /copilotzhq\/(?!copilotz\b)[\w.-]+/g,
  },
];

/** The computer program's files and docs: where `.copilotz` and `Copilotz` are its folders. */
const COMPUTER =
  /^plugins\/compute\/|^docs\/guides\/installing-a-computer\.md$|^docs\/build-compass\/part-12-shipping\/38-a-computer-for-your-agents\.md$|^docs\/_staging\/reference\.md$/;

/** Renamed, in this order, after the keep-list is masked. */
const RENAME: Rule[] = [
  // Stored: neutral names, so a later rename leaves the data alone.
  {
    name: "db-lease",
    why:
      "the lease's table: copilotz_lease → runtime_lease (moved under the lease, a view left: stores/sql/postgres/legacy.ts)",
    pattern: /copilotz_lease\b/g,
    to: "runtime_lease",
  },
  {
    name: "db-maintenance-role",
    why: "the maintenance role the docs make: copilotz_maintenance → runtime_maintenance",
    pattern: /copilotz_maintenance\b/g,
    to: "runtime_maintenance",
  },
  {
    name: "db-setting",
    why: "the tenant setting views read: copilotz.tenant → runtime.tenant",
    pattern: /(?<![\w-])copilotz\.tenant\b/g,
    to: "runtime.tenant",
  },
  {
    name: "db-objects",
    why:
      "the views' comment, the advisory locks, the inspect cursor, SQLite's $regex function: runtime",
    pattern: /(?<=`)copilotz(?= \$\{hash|:\$\{schema\})|copilotz(?=_(?:inspect|regex)\b)/g,
    to: "runtime",
  },
  {
    name: "db-schema",
    why:
      'the default PostgreSQL schema: "copilotz" → "app" for a new database (a store in copilotz is used there)',
    pattern:
      /(?<=schema(?:\s*\?\?\s*|:\s*|\s+|\s*=\s*)"|\(default ")copilotz(?=")|(?<=ON |, )copilotz(?=\.(?:events|meta|nodes|edges|vectors|blobs)\b)|(?<=`)copilotz(?=` unless `schema`|` schema\b|` with the store's schema)|(?<=SCHEMA |search_path TO )copilotz\b/g,
    to: "app",
  },
  {
    name: "crypto-labels",
    why:
      "what keys are derived with: the links' salt, the sealed secrets' info (read with the old one too, by hand)",
    pattern: /(?<=encode\()"copilotz"(?=\))|(?<=")copilotz (?=(?:accounts|environment) v1")/g,
    to: (match) => match === '"copilotz"' ? '"links"' : "",
  },
  // Installed: the computer program's service, folders and binaries, neutral (`computer`).
  {
    name: "computer-service",
    why: "the service: launchd local.computer, systemd computer.service, Windows task Computer",
    pattern:
      /com\\?\.copilotz\\?\.computer\b|copilotz-computer\\?\.service\b|Copilotz computer(?=["'])/g,
    to: (match) =>
      match.startsWith("com")
        ? match.replace("com", "local").replace(/\\?\.copilotz/, "")
        : match.endsWith("service")
        ? match.replace("copilotz-", "")
        : "Computer",
  },
  {
    name: "computer-binaries",
    why: "the release's binaries: copilotz-computer-<os>-<arch> → computer-<os>-<arch>",
    pattern: /copilotz-computer-(?!tab\b)/g,
    to: "computer-",
  },
  {
    name: "computer-agent",
    why: "what the computer's web search says it is: pairz-computer/<version>",
    pattern: /copilotz-computer\//g,
    to: "pairz-computer/",
  },
  {
    name: "computer-folders",
    why:
      "its folders: ~/.computer/bin, ~/.config/computer, %LOCALAPPDATA%\\Computer, ~/Library/Logs/Computer, ~/Computer/<org>, <root>/.computer (an install before 1.0 moves its state, program and service; its folders stay: program/legacy*.ts)",
    pattern:
      /(?<=~[/\\])\.copilotz\b|(?<=(?:\.config|XDG_CONFIG_HOME)\/|"\.config"\), ")copilotz\b/g,
    to: (match) => match === ".copilotz" ? ".computer" : "computer",
  },
  {
    name: "computer-folders",
    why: "its folders, in its code, tests and docs",
    pattern:
      /\.copilotz(?![\w.-])|(?<=[~/\\"'(%]|^|\s)Copilotz\b(?=[/\\"',)`\s.<]|$)|copilotz-(?=session-cookies\.json)/gm,
    to: (match) => match === ".copilotz" ? ".computer" : match === "Copilotz" ? "Computer" : "",
    files: COMPUTER,
  },
  // Everything else is Pairz.
  {
    name: "github",
    why:
      "the repository: github.com/copilotzhq/copilotz → github.com/pairzhq/pairz (real once it's transferred and renamed)",
    pattern: /copilotzhq(\\?\/)(?:copilotz|pairz)\b/g,
    to: "pairzhq$1pairz",
  },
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
      if (typeof rule.to === "function") return rule.to(m[0] as string);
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
console.log(`\nKept (${kept.reduce((n, [, c]) => n + c.matches, 0)}):`);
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
