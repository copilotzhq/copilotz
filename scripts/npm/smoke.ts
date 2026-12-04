/**
 * The npm package as an app gets it: `dist/npm/` packed, installed from the
 * tarball into a new Node project in a temporary folder, and used there by its
 * names (`pairz`, `pairz/stores/memory`, …), never by its files.
 *
 * - **An app:** a runtime with the memory store, chat and the fake model,
 *   sends a message and reads the reply; again on PostgreSQL, in a schema of
 *   its own that it drops after, when `PAIRZ_TEST_POSTGRES_URL` is set.
 * - **The agent guide and reading list** link to pages and headings in the installed package.
 * - **Every entry point** loads on Node, and the app and all of them
 *   type-check against the package's declarations (`skipLibCheck: false`).
 * - **The browser's code** bundles from the installed package
 *   (`pairz/web/node`'s `bundle`), split as on Deno, the web host's
 *   polyfills kept (the package's `sideEffects`).
 * - **The product packages** built beside it (`dist/packages/<name>/`, by
 *   `npm run build`), when there are: packed and installed with it, together,
 *   from their tarballs; an org's runtime with a plugin of each (a board, an
 *   agent made there, the org's credits) and a directory's beside it; their
 *   entry points loaded and type-checked with Pairz's, and their front ends
 *   bundled in the same page. One `pairz` is installed, theirs and the app's.
 *
 *   npm run build && node scripts/npm/smoke.ts [--ominipg=path/to/ominipg-x.y.z.tgz]
 *
 * `--ominipg` installs Ominipg from a tarball. Without it, Ominipg comes from
 * npm, or, while the version the package names isn't there yet, from JSR's
 * npm registry (`@jsr/oxian__ominipg`, the same code), as this repo installs it.
 */
import { checkDocLinks } from "./docs.ts";
import { execFileSync } from "node:child_process";
import {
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
import { join, resolve } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { envVar } from "../../runtime/legacy-env.ts";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const DIST = join(ROOT, "dist", "npm");
const ominipg = process.argv.find((arg) => arg.startsWith("--ominipg="))?.slice(10);
const postgres = envVar("PAIRZ_TEST_POSTGRES_URL");
const windows = process.platform === "win32";

if (!existsSync(join(DIST, "package.json"))) {
  console.error("smoke: no dist/npm/ yet: npm run build first");
  process.exit(1);
}
type Manifest = { name: string; version: string; exports: Record<string, unknown> };
const manifest = JSON.parse(readFileSync(join(DIST, "package.json"), "utf8")) as Manifest;

/** The product packages built beside it, by folder (`work`: `@pairz/work`). */
const BUILT = join(ROOT, "dist", "packages");
const packages = (existsSync(BUILT) ? readdirSync(BUILT) : [])
  .filter((name) => existsSync(join(BUILT, name, "package.json"))).sort()
  .map((name) => ({
    dir: join(BUILT, name),
    manifest: JSON.parse(readFileSync(join(BUILT, name, "package.json"), "utf8")) as Manifest,
  }));
/** Those the app below uses, one plugin of each. */
const PRODUCTS = ["@pairz/billing", "@pairz/directory", "@pairz/team", "@pairz/work"];
if (packages.length) {
  const names = packages.map((p) => p.manifest.name);
  const missing = PRODUCTS.filter((name) => !names.includes(name));
  if (missing.length) {
    console.error(`smoke: dist/packages/ has no ${missing.join(", ")}: npm run build first`);
    process.exit(1);
  }
  const other = packages.find((p) => p.manifest.version !== manifest.version);
  if (other) {
    console.error(
      `smoke: ${other.manifest.name} is ${other.manifest.version}, pairz ${manifest.version}`,
    );
    process.exit(1);
  }
}
const run = (command: string, args: string[], cwd: string) =>
  execFileSync(command, args, { cwd, stdio: ["ignore", "pipe", "inherit"], shell: windows })
    .toString();
const step = (what: string) => console.log(`smoke: ${what}`);

/** The devDependencies the checks use, at the versions this repo builds with. */
const dev = (() => {
  const { devDependencies } = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
  const pick = ["typescript", "esbuild", "@types/node", "@types/react"];
  return Object.fromEntries(pick.map((name) => [name, devDependencies[name]]));
})();

const APP = `import { createRuntime, definePlugin } from "pairz";
import { memoryStore } from "pairz/stores/memory";
import { postgresStore } from "pairz/stores/postgres";
import { models } from "pairz/plugins/models";
import { chat, type Message } from "pairz/plugins/agents";

const url = process.argv[2];
const schema = \`npm_smoke_\${crypto.randomUUID().slice(0, 8)}\`;
const postgres = url ? await postgresStore({ url, schema }) : undefined;
// Closing the runtime closes its store: a Postgres one drops its schema first.
const store = postgres ? Object.assign(postgres, { close: () => postgres.drop() }) : memoryStore();
const app = definePlugin({
  name: "app",
  resources: { agents: { assistant: { default: true, instructions: "Be brief.", model: "fake/echo" } } },
});
const runtime = await createRuntime({ store, plugins: [models, chat, app] });
const { thread } = await runtime.call<{ thread: string }>("chat.send", { text: "hello", from: "ana" });
await runtime.idle();
const messages = await runtime.query<Message[]>("message.history", { thread });
await runtime.close();
const reply = messages.find((m) => m.from === "assistant");
if (!reply?.text?.includes("hello")) throw new Error(\`no reply: \${JSON.stringify(messages)}\`);
console.log(\`  \${url ? "postgres" : "memory"}: \${reply.from}: \${reply.text}\`);
`;

const BROWSER = `import { web } from "pairz/web";
import { webShell } from "pairz/plugins/interfaces/web";
import { chatWeb, memoryWeb } from "pairz/plugins/agents/web";
import { spacesWeb } from "pairz/plugins/access/web";
import { computersWeb } from "pairz/plugins/compute/web";
${
  packages.length
    ? `import { boardsWeb, documentsWeb } from "@pairz/work/web";
import { directoryWeb } from "@pairz/directory/web";
import { creditsWeb } from "@pairz/billing/web";
import { teamWeb, tiersWeb } from "@pairz/team/web";
`
    : ""
}
await web({
  root: document.getElementById("app")!,
  plugins: [webShell, chatWeb, spacesWeb, memoryWeb, computersWeb${
  packages.length ? ", boardsWeb, documentsWeb, directoryWeb, creditsWeb, teamWeb, tiersWeb" : ""
}],
});
`;

/**
 * An org's runtime with a plugin of each product package, and a directory's: a board in Ana's
 * space, an agent she makes there, her org's credits, and a team org in the directory.
 */
const PRODUCTS_APP = `import { type Actor, createRuntime, definePlugin } from "pairz";
import { memoryStore } from "pairz/stores/memory";
import { models } from "pairz/plugins/models";
import { chat } from "pairz/plugins/agents";
import { access, identity } from "pairz/plugins/access";
import { usage } from "pairz/plugins/billing";
import { boards, documents } from "@pairz/work";
import { team, tiers } from "@pairz/team";
import { credits } from "@pairz/billing";
import { directory } from "@pairz/directory";

const app = definePlugin({
  name: "app",
  resources: {
    agents: { assistant: { default: true, instructions: "Be brief.", model: "fake/echo" } },
    billing: { plans: { free: { title: "Free" } } },
  },
});
const org = await createRuntime({
  store: memoryStore(),
  plugins: [models, chat, ...access, usage, credits, team, tiers, boards, documents, app],
});
const ana: Actor = { kind: "person", id: "ana" };
const { space } = await org.call<{ space: string }>("space.personal", {}, { actor: ana });
const { board } = await org.call<{ board: string }>("board.create", { in: space, name: "Launch" }, {
  actor: ana,
});
const { agent } = await org.call<{ agent: string }>("agent.create", {
  in: space,
  name: "Maya",
  instructions: "I write.",
}, { actor: ana });
const spend = await org.call<{ ok: boolean }>("billing.check", {});
await org.close();
const dir = await createRuntime({ store: memoryStore(), plugins: [identity, directory] });
const made = await dir.call<{ org: string }>("org.create", { name: "Acme", by: "ana" });
await dir.close();
if (!board || agent !== "maya" || typeof spend.ok !== "boolean" || !made.org) {
  throw new Error(\`not as made: \${JSON.stringify({ board, agent, spend, made })}\`);
}
console.log(\`  a board, an agent (@\${agent}), the org's credits (ok: \${spend.ok}), an org (\${made.org})\`);
`;

const BUNDLE = `import { bundle } from "pairz/web/node";

const code = await bundle(new URL("./browser.tsx", import.meta.url));
const sizes = Object.entries(code.files).map(([name, text]) => \`\${name} \${Math.round(text.length / 1024)} KB\`);
if (Object.keys(code.files).length < 2) throw new Error("the browser's code wasn't split");
// The web host's polyfills are imported for their effects alone: a bundler that drops them leaves
// older browsers a blank page.
if (!/\\.withResolvers\\s*=(?!=)/.test(Object.values(code.files).join("\\n"))) {
  throw new Error("the browser's code lost the web host's polyfills (Promise.withResolvers)");
}
console.log(\`  \${code.entry}: \${sizes.join(", ")}\`);
`;

/** Every entry point, by its name, loaded: each must load on Node, and type-check. */
const names = [manifest, ...packages.map((p) => p.manifest)].flatMap((m) =>
  Object.keys(m.exports).filter((name) => name !== "./package.json")
    .map((name) => m.name + name.slice(1))
);
const SURFACE = [
  ...names.map((name, i) => `import * as e${i} from "${name}";`),
  `const loaded = [${names.map((_, i) => `e${i}`).join(", ")}];`,
  `console.log(\`  \${loaded.length} entry points loaded\`);`,
].join("\n");

const TSCONFIG = {
  compilerOptions: {
    target: "ES2022",
    module: "NodeNext",
    moduleResolution: "NodeNext",
    lib: ["ES2024", "DOM", "DOM.Iterable"],
    types: ["node"],
    jsx: "react-jsx",
    strict: true,
    noEmit: true,
    skipLibCheck: false,
  },
  include: ["*.ts", "*.tsx"],
};

/** Where Ominipg comes from: a tarball given, npm, or JSR's npm registry until it's on npm. */
const ominipgFrom = (() => {
  if (ominipg) return `file:${resolve(ominipg)}`;
  const version = (manifest as { dependencies?: Record<string, string> }).dependencies?.ominipg;
  if (!version) return undefined;
  try {
    execFileSync("npm", ["view", `ominipg@${version}`, "version"], {
      stdio: "ignore",
      shell: windows,
    });
    return undefined;
  } catch {
    console.log(`smoke: ominipg@${version} isn't on npm yet; installing it from JSR's registry`);
    return `npm:@jsr/oxian__ominipg@${version}`;
  }
})();

const dir = mkdtempSync(join(tmpdir(), "pairz-npm-"));
try {
  /** A built package, packed into the project's folder: its tarball's name. */
  const pack = (from: string, m: Manifest) => {
    step(`packing ${m.name}@${m.version}`);
    const [packed] = JSON.parse(
      run("npm", ["pack", from, "--pack-destination", dir, "--json", "--silent"], ROOT),
    ) as { filename: string }[];
    return packed.filename;
  };
  const tarball = pack(DIST, manifest);
  const products = Object.fromEntries(
    packages.map((p) => [p.manifest.name, `file:./${pack(p.dir, p.manifest)}`]),
  );
  writeFileSync(
    join(dir, "package.json"),
    JSON.stringify(
      {
        name: "pairz-npm-smoke",
        private: true,
        type: "module",
        dependencies: { [manifest.name]: `file:./${tarball}`, ...products },
        devDependencies: dev,
        ...(ominipgFrom ? { overrides: { ominipg: ominipgFrom } } : {}),
      },
      null,
      2,
    ),
  );
  if (ominipgFrom?.startsWith("npm:@jsr/")) {
    writeFileSync(join(dir, ".npmrc"), "@jsr:registry=https://npm.jsr.io\n");
  }
  writeFileSync(join(dir, "app.ts"), APP);
  if (packages.length) writeFileSync(join(dir, "products.ts"), PRODUCTS_APP);
  writeFileSync(join(dir, "browser.tsx"), BROWSER);
  writeFileSync(join(dir, "bundle.ts"), BUNDLE);
  writeFileSync(join(dir, "surface.ts"), SURFACE);
  writeFileSync(join(dir, "tsconfig.json"), JSON.stringify(TSCONFIG, null, 2));

  step(`installing ${packages.length ? "them, together," : "it"} into a new project`);
  run("npm", ["install", "--no-audit", "--no-fund", "--loglevel=error"], dir);
  step("the installed guides, reading list and their links");
  const installed = join(dir, "node_modules", ...manifest.name.split("/"));
  for (const file of ["AGENTS.md", "llms.txt"]) checkDocLinks(installed, file);
  for (
    const page of [
      "reference.md",
      "reference/plugins/email.md",
      "guides/the-compiler.md",
      "guides/the-web-toolkit.md",
    ]
  ) {
    if (!existsSync(join(installed, "docs", page))) throw new Error(`Missing docs/${page}`);
  }
  if (existsSync(join(installed, "docs/_staging"))) throw new Error("Staging docs shipped");
  if (packages.length) {
    // One Pairz, the app's: each package's is it (a peer at the same version), not a copy.
    const copies = packages.filter((p) =>
      existsSync(
        join(dir, "node_modules", ...p.manifest.name.split("/"), "node_modules", "pairz"),
      )
    );
    if (copies.length) {
      throw new Error(`a pairz of their own: ${copies.map((p) => p.manifest.name)}`);
    }
    step("the product packages: a plugin of each, in an org's runtime and a directory's");
    process.stdout.write(run("node", ["products.ts"], dir));
  }
  step("an app: chat, the fake model, the memory store");
  process.stdout.write(run("node", ["app.ts"], dir));
  if (postgres) {
    step("the same app on PostgreSQL");
    process.stdout.write(run("node", ["app.ts", postgres], dir));
  }
  step("every entry point");
  process.stdout.write(run("node", ["surface.ts"], dir));
  step("their types, with the app's");
  run("npx", ["tsc", "-p", "."], dir);
  step("the browser's code, bundled from the package");
  process.stdout.write(run("node", ["bundle.ts"], dir));
  step("the installed bin starts an app with checked registry names");
  const starter = join(dir, "starter");
  mkdirSync(starter);
  symlinkSync(join(dir, "node_modules"), join(starter, "node_modules"), "junction");
  run("npx", ["--no-install", "pairz", "init", "starter"], dir);
  run("npx", ["--no-install", "pairz", "gen", "--check"], starter);
  writeFileSync(
    join(starter, "names.ts"),
    `import type { Runtime, ViewContext } from "pairz";
export function names(runtime: Runtime, view: ViewContext) {
  runtime.call("order.ship");
  view.show("another-host:orders", {});
  // @ts-expect-error Only the app's Actions can be called.
  runtime.call("order.sihp");
}
`,
  );
  run("npx", ["--no-install", "tsc", "--noEmit"], starter);
  console.log("smoke: ok");
} finally {
  rmSync(dir, { recursive: true, force: true });
}
