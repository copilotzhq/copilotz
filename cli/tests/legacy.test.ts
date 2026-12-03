import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { modules } from "../folders.ts";
import { packageName } from "../legacy.ts";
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
