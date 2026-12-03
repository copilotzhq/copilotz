/**
 * The name an app imports Pairz by, for the code gen writes, and where gen
 * writes it. An app made before the rename depends on `copilotz` (now a
 * re-export of `pairz`) and may have no `pairz` it can import by name (pnpm,
 * or a Deno import map), so gen writes `copilotz` for it until it moves to
 * `pairz`. And it maps `#copilotz/*` to `.copilotz/build`, with its names in
 * `copilotz-env.d.ts`, so gen writes there until it maps `#pairz/*`. Remove
 * in 2.0.
 *
 * (scripts/rename-to-pairz.ts leaves this file as it is: it names the old
 * package on purpose.)
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

export type PackageName = "pairz" | "copilotz";

/** The names an app's package.json and deno.json give, in `fields`. */
function named(root: string, fields: string[]): Set<string> {
  const names = new Set<string>();
  for (const file of ["package.json", "deno.json"]) {
    const path = join(root, file);
    if (!existsSync(path)) continue;
    try {
      const json = JSON.parse(readFileSync(path, "utf8"));
      for (const field of fields) {
        for (const name of Object.keys(json[field] ?? {})) names.add(name);
      }
    } catch {
      // Not JSON we can read: the new name.
    }
  }
  return names;
}

/** `copilotz` when the app names it and not `pairz` (package.json, deno.json), else `pairz`. */
export function packageName(root: string): PackageName {
  const names = named(root, ["dependencies", "devDependencies", "peerDependencies", "imports"]);
  return names.has("copilotz") && !names.has("pairz") ? "copilotz" : "pairz";
}

/**
 * Where gen writes an app's assembly (`build`, under the app), the import
 * alias that reaches it (`alias`), and the file of its names (`names`):
 * `.pairz/build`, `#pairz`, `pairz-env.d.ts`; or, for an app that maps
 * `#copilotz/*` and not `#pairz/*`, the names it had.
 */
export function appLayout(root: string): { build: string; alias: string; names: string } {
  const imports = named(root, ["imports"]);
  const has = (alias: string) => [...imports].some((key) => key.startsWith(`${alias}/`));
  return has("#copilotz") && !has("#pairz")
    ? { build: ".copilotz/build", alias: "#copilotz", names: "copilotz-env.d.ts" }
    : { build: ".pairz/build", alias: "#pairz", names: "pairz-env.d.ts" };
}
