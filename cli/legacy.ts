/**
 * The name an app imports Pairz by, for the code gen writes. An app made
 * before the rename depends on `copilotz` (now a re-export of `pairz`) and may
 * have no `pairz` it can import by name (pnpm, or a Deno import map), so gen
 * writes `copilotz` for it until it moves to `pairz`. Remove in 2.0.
 *
 * (scripts/rename-to-pairz.ts leaves this file as it is: it names the old
 * package on purpose.)
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

export type PackageName = "pairz" | "copilotz";

/** `copilotz` when the app names it and not `pairz` (package.json, deno.json), else `pairz`. */
export function packageName(root: string): PackageName {
  const names = new Set<string>();
  for (const file of ["package.json", "deno.json"]) {
    const path = join(root, file);
    if (!existsSync(path)) continue;
    try {
      const json = JSON.parse(readFileSync(path, "utf8"));
      for (const field of ["dependencies", "devDependencies", "peerDependencies", "imports"]) {
        for (const name of Object.keys(json[field] ?? {})) names.add(name);
      }
    } catch {
      // Not JSON we can read: the new name.
    }
  }
  return names.has("copilotz") && !names.has("pairz") ? "copilotz" : "pairz";
}
