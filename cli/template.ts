const json = (value: unknown) => JSON.stringify(value, null, 2) + "\n";

/** The files of a new app, pinned to the version of Pairz that made it. */
export function template(version: string): Record<string, string> {
  return {
    "package.json": json({
      name: "orders-app",
      private: true,
      type: "module",
      imports: { "#copilotz/*": "./.copilotz/build/*" },
      scripts: {
        dev: "pairz gen && node dev.ts",
        start: "pairz gen && node --import ./tsx.ts server.ts",
        build: "pairz gen && tsc --noEmit",
        test: 'node --import ./tsx.ts --test "tests/*.test.ts"',
        check: "pairz gen --check && tsc --noEmit && eslint . && prettier --check . && npm test",
      },
      dependencies: { pairz: version, react: "^19.3.1", "react-dom": "^19.3.1" },
      devDependencies: {
        "@types/node": "^24.0.0",
        "@types/react": "^19.3.0",
        "@types/react-dom": "^19.3.0",
        esbuild: "^0.28.2",
        eslint: "^9.0.0",
        prettier: "^3.0.0",
        typescript: "~6.0.3",
        "typescript-eslint": "^8.0.0",
      },
    }),
    "tsconfig.json": `{
  "compilerOptions": {
    "target": "ES2024",
    "module": "NodeNext",
    "jsx": "react-jsx",
    "strict": true,
    "noEmit": true,
    "noUnusedLocals": true,
    "noUnusedParameters": true,
    "allowImportingTsExtensions": true,
    "verbatimModuleSyntax": true,
    "erasableSyntaxOnly": true,
    "skipLibCheck": true,
    "types": ["node", "react"]
  },
  "include": ["**/*.ts", "**/*.tsx", ".copilotz/build/**/*.ts"]
}
`,
    "eslint.config.js": `import tseslint from "typescript-eslint";

export default [
  { ignores: [".copilotz/**", "copilotz-env.d.ts"] },
  ...tseslint.configs.recommended,
  { rules: { "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_" }] } },
];
`,
    ".prettierrc.json": json({ printWidth: 100 }),
    ".prettierignore": ".copilotz/\ncopilotz-env.d.ts\npackage-lock.json\n",
    ".gitignore": "node_modules/\n.copilotz/build/\n.env\n",
    "app.ts": `import { identity } from "pairz/plugins/access/identity";
import { devSignIn } from "pairz/plugins/access/dev";
import orders from "#copilotz/plugins/orders/mod.ts";

export function plugins() {
  return [identity, devSignIn, orders];
}
`,
    "plugins/orders/plugin.ts": `import { people, type Plugin } from "pairz";

export default { defaults: { allow: people } } satisfies Partial<Plugin>;
`,
    "plugins/orders/collections/order.ts": `import { defineCollection } from "pairz";

type Order = { shipped: boolean };

export default defineCollection<Order>({
  queries: {
    pending: (orders) => orders.countDocuments({ shipped: false }),
  },
});
`,
    "plugins/orders/actions/order.ship.ts": `import { defineAction, failure } from "pairz";

export default defineAction({
  description: "Ship a pending order",
  run: async (ctx, { id }: { id: string }) => {
    const orders = ctx.db.collection("order");
    const result = await orders.updateOne({ _id: id, shipped: false }, { $set: { shipped: true } });
    if (!result.matchedCount) throw failure("invalid", "No pending order here.", { public: true });
    return { shipped: id };
  },
});
`,
    "plugins/orders/views/web/web.shell.tsx": `import type { ViewContext } from "pairz";
import { Page, Text } from "pairz/web";

export default function orders(_: unknown, ctx: ViewContext) {
  const pending = ctx.db.collection("order").query<number>("pending");
  return (
    <Page title="Orders">
      <Text>{pending.status === "ready" ? \`Pending orders: \${pending.value}\` : "Loading…"}</Text>
    </Page>
  );
}
`,
    "front.ts": `import orders from "#copilotz/plugins/orders/web.ts";

export const plugins = [orders];
`,
    "browser.tsx": `import { web } from "pairz/web";
import { plugins } from "./front.ts";

await web({ root: document.getElementById("app")!, plugins });
`,
    "server.ts": `import { createRuntime, definePlugin } from "pairz";
import { memoryStore } from "pairz/stores/memory";
import { bundle, listen } from "pairz/web/node";
import { webPage } from "pairz/web/server";
import { plugins } from "./app.ts";

const page = definePlugin({
  name: "page",
  resources: {
    page: { title: "Orders", code: () => bundle(new URL("./browser.tsx", import.meta.url)) },
  },
});
const runtime = await createRuntime({
  store: memoryStore(),
  plugins: [...plugins(), webPage, page],
});
const server = await listen(runtime.fetch, { port: 8080 });
console.log(server.url);
`,
    "tsx.ts": `import { register } from "node:module";

register("./tsx-hooks.ts", import.meta.url);
`,
    "tsx-hooks.ts": `import { readFile } from "node:fs/promises";
import type { LoadHook } from "node:module";
import { transform } from "esbuild";

export const load: LoadHook = async (url, context, next) => {
  if (!url.startsWith("file:") || !url.endsWith(".tsx")) return next(url, context);
  const source = await readFile(new URL(url), "utf8");
  const { code } = await transform(source, { loader: "tsx", jsx: "automatic", format: "esm" });
  return { format: "module", source: code, shortCircuit: true };
};
`,
    "dev.ts": `import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const children = [
  spawn(process.execPath, [fileURLToPath(import.meta.resolve("pairz/gen")), "gen", "--watch"], {
    stdio: "inherit",
  }),
  spawn(
    process.execPath,
    ["--import", "./tsx.ts", "--import", "./front.ts", "--watch", "server.ts"],
    {
      stdio: "inherit",
    },
  ),
];
function stop() {
  for (const child of children) child.kill();
}
process.once("SIGINT", stop);
process.once("SIGTERM", stop);
for (const child of children) {
  child.once("exit", (code) => {
    if (code) process.exitCode = code;
    stop();
  });
}
`,
    "tests/orders.test.ts": `import assert from "node:assert/strict";
import { test } from "node:test";
import { describe } from "pairz/describe";
import orders from "#copilotz/plugins/orders/mod.ts";

test("orders describes itself without problems", async () => {
  assert.deepEqual((await describe(orders)).listing.problems, []);
});
`,
  };
}
