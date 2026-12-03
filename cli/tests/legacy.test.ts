import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { modules } from "../folders.ts";
import { appLayout, asWritten, packageName } from "../legacy.ts";
import { tempDir, test } from "../../testing/mod.ts";

const app = (files: Record<string, unknown>) => {
  const dir = tempDir();
  for (const [name, json] of Object.entries(files)) {
    writeFileSync(join(dir, name), JSON.stringify(json));
  }
  return dir;
};

test("gen writes the name an app made before the rename imports: copilotz", () => {
  assert.equal(
    packageName(app({ "package.json": { dependencies: { copilotz: "1.0.0" } } })),
    "copilotz",
  );
  assert.equal(
    packageName(app({ "deno.json": { imports: { copilotz: "jsr:@copilotz/copilotz@1.0.0" } } })),
    "copilotz",
  );
});

test("gen writes pairz for an app on pairz, one on both, and one that says neither", () => {
  assert.equal(packageName(app({ "package.json": { dependencies: { pairz: "1.0.0" } } })), "pairz");
  assert.equal(
    packageName(app({ "package.json": { dependencies: { pairz: "1.0.0", copilotz: "1.0.0" } } })),
    "pairz",
  );
  assert.equal(packageName(app({})), "pairz");
});

test("an old app's generated plugins import copilotz, as they did", () => {
  const dir = tempDir();
  const folder = {
    name: "orders",
    source: dir,
    entries: { mod: [], web: [], terminal: [] },
  } as unknown as Parameters<typeof modules>[0];
  const [mod] = [...modules(folder, join(dir, "out"), new Map(), "copilotz").values()];
  assert.match(mod, /^import \{ definePlugin \} from "copilotz";/);
  const [fresh] = [...modules(folder, join(dir, "out"), new Map()).values()];
  assert.match(fresh, /^import \{ definePlugin \} from "pairz";/);
});

test("an old app's assembly goes where it maps #copilotz/*, its names in copilotz-env.d.ts", () => {
  assert.deepEqual(
    appLayout(app({ "package.json": { imports: { "#copilotz/*": "./.copilotz/build/*" } } })),
    { build: ".copilotz/build", alias: "#copilotz", names: "copilotz-env.d.ts" },
  );
  assert.deepEqual(
    appLayout(app({ "deno.json": { imports: { "#copilotz/plugins/orders/*": "./x/*" } } })),
    { build: ".copilotz/build", alias: "#copilotz", names: "copilotz-env.d.ts" },
  );
  for (const files of [{}, { "package.json": { imports: { "#pairz/*": "./.pairz/build/*" } } }]) {
    assert.deepEqual(appLayout(app(files)), {
      build: ".pairz/build",
      alias: "#pairz",
      names: "pairz-env.d.ts",
    });
  }
});

test("a Deno app's deno.jsonc counts, comments and all", () => {
  const dir = tempDir();
  writeFileSync(
    join(dir, "deno.jsonc"),
    '{\n  // the app\'s imports\n  "imports": {\n    "copilotz": "jsr:@copilotz/copilotz@1.0.0", /* old */\n    "#copilotz/*": "./.copilotz/build/*",\n  },\n}\n',
  );
  assert.equal(packageName(dir), "copilotz");
  assert.equal(appLayout(dir).build, ".copilotz/build");
});

test("an old app's embedded schema ids say copilotz, as gen wrote them", () => {
  const schema = { anyOf: [{ $id: "./pairz-embedded-1", $ref: "#/$defs/x" }] };
  assert.deepEqual(asWritten(schema, "copilotz"), {
    anyOf: [{ $id: "./copilotz-embedded-1", $ref: "#/$defs/x" }],
  });
  assert.equal(asWritten(schema, "pairz"), schema);
});
