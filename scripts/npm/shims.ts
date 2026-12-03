#!/usr/bin/env node
/**
 * The old names, kept working: `copilotz` re-exports `pairz` and each
 * `@copilotz/<name>` re-exports `@pairz/<name>`, at the same version, on npm
 * and on JSR. Each entry point of the new package is one of the old one's,
 * as deno.json exports them, so an app that imports `copilotz/web` or
 * `@copilotz/work` keeps working as it is. `copilotz`'s bin runs pairz's CLI
 * (which writes `copilotz` in an app that depends on it: cli/legacy.ts). A
 * name the rename changed is there under its old name too (ALIASES). Each
 * shim's README and description say it's deprecated; npm's deprecation is set
 * when it's published. Remove in 2.0.
 *
 *   node scripts/npm/shims.ts               # into dist/shims/npm/<name> and dist/shims/jsr/<name>
 *   node scripts/npm/shims.ts --out=<dir>   # elsewhere: JSR publishes from a folder outside this
 *                                           #    workspace ($RUNNER_TEMP in CI)
 *   node scripts/npm/shims.ts --smoke       # and then (after npm run build): packs them with
 *                                           #    pairz's packages, installs them in an app that
 *                                           #    only says copilotz, and uses them, gen included
 *
 * (scripts/rename-to-pairz.ts leaves this file as it is: it names the old
 * packages on purpose.)
 */
import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const arg = (name: string) =>
  process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const OUT = resolve(arg("out") ?? join(ROOT, "dist", "shims"));
const windows = process.platform === "win32";

/** Names the rename changed, by entry point: the old name, and the one it re-exports. */
const ALIASES: Record<string, Record<string, string>> = {
  "./web": { COPILOTZ_ABOUT: "PAIRZ_ABOUT" },
};

type Deno = { name: string; version: string; exports: Record<string, string> };
const json = <T>(path: string) => JSON.parse(readFileSync(path, "utf8")) as T;
const root = json<Deno>(join(ROOT, "deno.json"));
const npm = json<{ engines: Record<string, string>; devDependencies: Record<string, string> }>(
  join(ROOT, "package.json"),
);
const version = root.version;

type Shim = {
  /** The folder the new package's sources are in. */
  home: string;
  old: string;
  now: string;
  /** Its JSR name, when the npm one isn't (pairz is @pairz/pairz there). */
  nowJsr: string;
  oldJsr: string;
  exports: Record<string, string>;
};
const shims: Shim[] = [
  {
    home: ROOT,
    old: "copilotz",
    now: "pairz",
    nowJsr: root.name,
    oldJsr: "@copilotz/copilotz",
    exports: root.exports,
  },
  ...readdirSync(join(ROOT, "packages")).sort()
    .filter((dir) => existsSync(join(ROOT, "packages", dir, "deno.json")))
    .map((dir) => {
      const own = json<Deno>(join(ROOT, "packages", dir, "deno.json"));
      if (own.version !== version) throw new Error(`packages/${dir} is ${own.version}: ${version}`);
      const old = own.name.replace(/^@pairz\//, "@copilotz/");
      return {
        home: join(ROOT, "packages", dir),
        old,
        now: own.name,
        nowJsr: own.name,
        oldJsr: old,
        exports: own.exports,
      };
    }),
];

/** A module's file in a shim: `.` is `mod`, `./web/node` is `web/node`. */
const fileOf = (entry: string) => entry === "." ? "mod" : entry.slice(2);
/** Whether a source module has a default export, which `export *` leaves out. */
const hasDefault = (path: string) =>
  /^export default\b|^export\s*\{[^}]*\bdefault\b[^}]*\}/m.test(readFileSync(path, "utf8"));

/** What one of a shim's modules says: everything of the new entry point, under both names. */
function reexport(shim: Shim, entry: string): string {
  const spec = shim.now + entry.slice(1);
  const lines = [`export * from "${spec}";`];
  if (hasDefault(join(shim.home, shim.exports[entry]))) {
    lines.push(`export { default } from "${spec}";`);
  }
  const aliases = shim.home === ROOT ? ALIASES[entry] ?? {} : {};
  for (const [before, after] of Object.entries(aliases)) {
    if (!readFileSync(join(shim.home, shim.exports[entry]), "utf8").includes(after)) {
      throw new Error(`${spec} no longer exports ${after}: change ALIASES`);
    }
    lines.push(`/** @deprecated Renamed ${after}. */`);
    lines.push(`export { ${after} as ${before} } from "${spec}";`);
  }
  return lines.join("\n") + "\n";
}

const readme = (shim: Shim, on: "npm" | "jsr") => {
  const [old, now] = on === "npm" ? [shim.old, shim.now] : [shim.oldJsr, shim.nowJsr];
  const install = on === "npm" ? `npm install ${now}` : `deno add jsr:${now}`;
  return `# ${old} (deprecated: now ${now})

Copilotz is now **Pairz**. This package re-exports [\`${now}\`](https://pairz.ai) at the same
version (${version}), so code that imports \`${old}\` keeps working. It gets no features of its own
and goes away in 2.0.

Move to the new name when you can:

1. \`${install}\`, and remove \`${old}\`.
2. Replace \`${shim.old}\` with \`${shim.now}\` in your imports.${
    shim.home === ROOT
      ? `
3. Rename the environment variables you set from \`COPILOTZ_*\` to \`PAIRZ_*\` (the old names still
   work through 1.x, with a warning). Run \`pairz gen\` once and commit what it changes.`
      : ""
  }

Your data, sign-ins and the installed computer program are untouched. See the changelog:
https://github.com/copilotzhq/copilotz/blob/main/CHANGELOG.md
`;
};

/** The npm bin of the old package: pairz's CLI, with the same arguments. */
const NPM_BIN = `#!/usr/bin/env node
// copilotz is now pairz: this runs pairz's CLI with the same arguments.
import { spawnSync } from "node:child_process";
import { existsSync, realpathSync } from "node:fs";
import process from "node:process";
import { fileURLToPath, pathToFileURL } from "node:url";

const entry = process.argv[1];
if (
  import.meta.main ??
    (entry && existsSync(entry) && pathToFileURL(realpathSync(entry)).href === import.meta.url)
) {
  const cli = fileURLToPath(import.meta.resolve("pairz/gen"));
  const args = [...process.execArgv, cli, ...process.argv.slice(2)];
  const { status, error } = spawnSync(process.execPath, args, { stdio: "inherit" });
  if (error) throw error;
  process.exit(status ?? 1);
}
`;

/** The same on JSR, for \`deno run -A jsr:@copilotz/copilotz/gen\`. */
const JSR_BIN = `// copilotz is now pairz: this runs pairz's CLI with the same arguments.
if (import.meta.main) {
  const { code } = await new Deno.Command(Deno.execPath(), {
    args: ["run", "-A", import.meta.resolve("pairz/gen"), ...Deno.args],
    stdin: "inherit",
    stdout: "inherit",
    stderr: "inherit",
  }).output();
  Deno.exit(code);
}
`;

const write = (path: string, text: string) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
};

/** Every shim, into `out`: `npm/<folder>` and `jsr/<folder>`. Their folders, by old npm name. */
function build(out: string): Map<string, string> {
  rmSync(join(out, "npm"), { recursive: true, force: true });
  rmSync(join(out, "jsr"), { recursive: true, force: true });
  const built = new Map<string, string>();
  for (const shim of shims) {
    const folder = shim.old.replace(/^@copilotz\//, "");
    const npmDir = join(out, "npm", folder);
    const jsrDir = join(out, "jsr", folder);
    const exports: Record<string, { types: string; default: string } | string> = {};
    const jsrExports: Record<string, string> = {};
    for (const entry of Object.keys(shim.exports)) {
      const file = fileOf(entry);
      const gen = shim.home === ROOT && entry === "./gen";
      write(join(npmDir, `${file}.js`), gen ? NPM_BIN : reexport(shim, entry));
      write(join(npmDir, `${file}.d.ts`), gen ? "export {};\n" : reexport(shim, entry));
      write(join(jsrDir, `${file}.ts`), gen ? JSR_BIN : reexport(shim, entry));
      exports[entry] = { types: `./${file}.d.ts`, default: `./${file}.js` };
      jsrExports[entry] = `./${file}.ts`;
    }
    exports["./package.json"] = "./package.json";
    const description =
      `Deprecated: Copilotz is now Pairz. This package re-exports ${shim.now}@${version}; ` +
      `install ${shim.now} instead.`;
    write(
      join(npmDir, "package.json"),
      JSON.stringify(
        {
          name: shim.old,
          version,
          description,
          keywords: ["copilotz", "pairz", "deprecated"],
          homepage: "https://pairz.ai",
          bugs: "https://github.com/copilotzhq/copilotz/issues",
          repository: { type: "git", url: "git+https://github.com/copilotzhq/copilotz.git" },
          license: "MIT",
          type: "module",
          engines: npm.engines,
          sideEffects: false,
          ...(shim.home === ROOT ? { bin: { copilotz: "./gen.js" } } : {}),
          types: "./mod.d.ts",
          exports,
          dependencies: { [shim.now]: version },
        },
        null,
        2,
      ) + "\n",
    );
    write(
      join(jsrDir, "deno.json"),
      JSON.stringify(
        {
          name: shim.oldJsr,
          version,
          license: "MIT",
          exports: jsrExports,
          imports: { [shim.now]: `jsr:${shim.nowJsr}@${version}` },
        },
        null,
        2,
      ) + "\n",
    );
    write(join(npmDir, "README.md"), readme(shim, "npm"));
    write(join(jsrDir, "README.md"), readme(shim, "jsr"));
    copyFileSync(join(ROOT, "LICENSE"), join(npmDir, "LICENSE"));
    copyFileSync(join(ROOT, "LICENSE"), join(jsrDir, "LICENSE"));
    built.set(shim.old, npmDir);
  }
  return built;
}

const built = build(OUT);
console.log(`shims: ${[...built.keys()].join(", ")} @ ${version}, in ${OUT}`);

if (process.argv.includes("--smoke")) await smoke(built);

/**
 * An app made before the rename, which only says copilotz: installed with the
 * shims and pairz's own packages (dist/, from npm run build), it runs, its
 * types check, and gen writes what it wrote before.
 */
async function smoke(built: Map<string, string>) {
  const step = (what: string) => console.log(`shims: ${what}`);
  const run = (command: string, args: string[], cwd: string) =>
    execFileSync(command, args, { cwd, stdio: ["ignore", "pipe", "inherit"], shell: windows })
      .toString();
  const core = join(ROOT, "dist", "npm");
  if (!existsSync(join(core, "package.json"))) throw new Error("npm run build first");
  const dir = mkdtempSync(join(tmpdir(), "pairz-shims-"));
  try {
    const pack = (from: string) => {
      const said = run(
        "npm",
        ["pack", from, "--pack-destination", dir, "--json", "--silent"],
        ROOT,
      );
      return (JSON.parse(said) as { filename: string }[])[0].filename;
    };
    const now: Record<string, string> = { pairz: `file:./${pack(core)}` };
    for (const name of readdirSync(join(ROOT, "dist", "packages")).sort()) {
      const manifest = json<{ name: string }>(join(ROOT, "dist", "packages", name, "package.json"));
      now[manifest.name] = `file:./${pack(join(ROOT, "dist", "packages", name))}`;
    }
    const old = Object.fromEntries(
      [...built].map(([name, from]) => [name, `file:./${pack(from)}`]),
    );
    // Ominipg from JSR's npm registry until it's on npm, as smoke.ts does.
    const ominipg = json<{ dependencies?: Record<string, string> }>(join(core, "package.json"))
      .dependencies?.ominipg;
    let jsrOminipg: string | undefined;
    if (ominipg) {
      try {
        execFileSync("npm", ["view", `ominipg@${ominipg}`, "version"], {
          stdio: "ignore",
          shell: windows,
        });
      } catch {
        jsrOminipg = `npm:@jsr/oxian__ominipg@${ominipg}`;
        writeFileSync(join(dir, ".npmrc"), "@jsr:registry=https://npm.jsr.io\n");
      }
    }
    const pick = ["typescript", "esbuild", "@types/node", "@types/react"];
    write(
      join(dir, "package.json"),
      JSON.stringify(
        {
          name: "shims-smoke",
          private: true,
          type: "module",
          // The app says copilotz alone; pairz's packages are here because npm doesn't have them yet.
          dependencies: old,
          devDependencies: Object.fromEntries(pick.map((n) => [n, npm.devDependencies[n]])),
          overrides: { ...now, ...(jsrOminipg ? { ominipg: jsrOminipg } : {}) },
        },
        null,
        2,
      ),
    );
    const names = [...built.keys()].flatMap((name) =>
      Object.keys(
        json<{ exports: Record<string, unknown> }>(join(built.get(name)!, "package.json")).exports,
      )
        .filter((entry) => entry !== "./package.json" && entry !== "./gen")
        .map((entry) => name + entry.slice(1))
    );
    write(
      join(dir, "app.ts"),
      `import { createRuntime, definePlugin } from "copilotz";
import * as pairz from "pairz";
import { memoryStore } from "copilotz/stores/memory";
import models from "copilotz/plugins/models";
import { chat, type Message } from "copilotz/plugins/agents";
import { COPILOTZ_ABOUT } from "copilotz/web";
import { boards } from "@copilotz/work";
${names.map((name, i) => `import * as e${i} from "${name}";`).join("\n")}

if (createRuntime !== pairz.createRuntime) throw new Error("copilotz isn't pairz");
if (!COPILOTZ_ABOUT.headline || typeof boards !== "object") throw new Error("an old name is missing");
const app = definePlugin({
  name: "app",
  resources: { agents: { assistant: { default: true, instructions: "Be brief.", model: "fake/echo" } } },
});
const runtime = await createRuntime({ store: memoryStore(), plugins: [models, chat, app] });
const { thread } = await runtime.call<{ thread: string }>("chat.send", { text: "hello", from: "ana" });
await runtime.idle();
const messages = await runtime.query<Message[]>("message.history", { thread });
await runtime.close();
if (!messages.some((m) => m.from === "assistant" && m.text?.includes("hello"))) {
  throw new Error(\`no reply: \${JSON.stringify(messages)}\`);
}
console.log(\`  \${[${
        names.map((_, i) => `e${i}`).join(", ")
      }].length} entry points by their old names, and a reply\`);
`,
    );
    write(
      join(dir, "tsconfig.json"),
      JSON.stringify({
        compilerOptions: {
          target: "ES2022",
          module: "NodeNext",
          moduleResolution: "NodeNext",
          lib: ["ES2024", "DOM", "DOM.Iterable"],
          types: ["node"],
          jsx: "react-jsx",
          strict: true,
          noEmit: true,
        },
        include: ["*.ts"],
      }),
    );
    step("installing copilotz and @copilotz/* in an app that names nothing else");
    run("npm", ["install", "--no-audit", "--no-fund", "--loglevel=error"], dir);
    step("the app, by the old names");
    process.stdout.write(run("node", ["app.ts"], dir));
    step("its types");
    run("npx", ["tsc", "-p", "."], dir);

    step("copilotz gen in an app made before the rename writes copilotz, where it did");
    const starter = join(dir, "starter");
    mkdirSync(starter);
    symlinkSync(join(dir, "node_modules"), join(starter, "node_modules"), "junction");
    run("npx", ["--no-install", "copilotz", "init", "starter"], dir);
    // The new app, as one made before: it says copilotz where it says pairz, imports #copilotz/*
    // from .copilotz/build, and has its names in copilotz-env.d.ts.
    const files = (at: string): string[] =>
      readdirSync(at, { withFileTypes: true }).flatMap((e) =>
        e.name === "node_modules" || e.name.startsWith(".")
          ? []
          : e.isDirectory()
          ? files(join(at, e.name))
          : [join(at, e.name)]
      );
    for (const file of files(starter)) {
      const text = readFileSync(file, "utf8");
      writeFileSync(
        file,
        text.replace(/(["'])pairz(?=["'/])/g, "$1copilotz").replace(/#pairz\b/g, "#copilotz")
          .replace(/\.pairz\//g, ".copilotz/").replace(/pairz-env\.d\.ts/g, "copilotz-env.d.ts"),
      );
    }
    rmSync(join(starter, "pairz-env.d.ts"), { force: true });
    rmSync(join(starter, ".pairz"), { recursive: true, force: true });
    run("npx", ["--no-install", "copilotz", "gen"], starter);
    const env = readFileSync(join(starter, "copilotz-env.d.ts"), "utf8");
    const mod = readFileSync(
      join(starter, ".copilotz", "build", "plugins", "orders", "mod.ts"),
      "utf8",
    );
    if (!env.includes('declare module "copilotz"') || !mod.includes('from "copilotz"')) {
      throw new Error(`gen didn't write copilotz:\n${env}\n${mod}`);
    }
    write(
      join(starter, "names.ts"),
      `import type { Runtime } from "copilotz";
export function names(runtime: Runtime) {
  runtime.call("order.ship");
  // @ts-expect-error Only the app's Actions can be called.
  runtime.call("order.sihp");
}
`,
    );
    run("npx", ["--no-install", "copilotz", "gen", "--check"], starter);
    run("npx", ["--no-install", "tsc", "--noEmit"], starter);
    console.log("shims: ok");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
