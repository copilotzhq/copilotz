/**
 * React's DOM client judges what the environment supports once, as it loads (whether input events
 * fire, among others). So no module imports it as it's itself imported: the host and the widget
 * load it as they draw, in the page. Imported where there's no DOM yet (a server, a test before its
 * page), it would leave every text field's typing unseen for the rest of the process.
 */
import { assertEquals } from "@std/assert";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "../../../testing/mod.ts";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));

/** The TypeScript files under `dir`, but tests and installed packages. */
function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      return ["node_modules", "tests", "dist"].includes(entry.name) ? [] : sources(path);
    }
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

test("nothing imports React's DOM client as it's imported: the host and the widget load it to draw", () => {
  const eager = ["hosts", "plugins", "packages", "runtime"].flatMap((dir) =>
    sources(join(ROOT, dir))
  )
    .filter((file) =>
      /^\s*import\s[^;]*from\s+["']react-dom\/client["']/m.test(readFileSync(file, "utf8"))
    )
    .map((file) => relative(ROOT, file));
  assertEquals(eager, []);
});
