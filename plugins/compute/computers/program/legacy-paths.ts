/**
 * Where a computer program before 1.0 kept itself and its state, and its own
 * folder in each app's folder, under the names it had then (Copilotz's).
 * What can move safely does, once (legacy.ts: its state, the program, its
 * service). What may hold absolute paths or sign-ins stays where it is and is
 * used there: the spaces' folders (`~/Copilotz/<org>`, which the state names
 * whole) and each one's own folder (`.copilotz`: engines' homes, whose
 * sign-ins are keyed by their path, browsers' profiles, jobs, uploads; a
 * cloud computer's state on its disk). New ones get the new names. Remove in
 * 2.0.
 *
 * (scripts/rename-to-pairz.ts leaves this file as it is: it names the old
 * names on purpose.)
 */
import { existsSync } from "node:fs";
import { join } from "node:path";

/** Where the program runs: its person's home, the platform, the environment. */
export type Where = { home: string; platform: string; env: Record<string, string | undefined> };

/** The program's own folder before 1.0: its state (on Windows, its binary and log too). */
export const folderBefore = ({ home, platform, env }: Where): string =>
  platform === "win32"
    ? join(env.LOCALAPPDATA || join(home, "AppData", "Local"), "Copilotz")
    : join(env.XDG_CONFIG_HOME || join(home, ".config"), "copilotz");

/** Where it kept its binary before 1.0. */
export const binBefore = (where: Where): string =>
  where.platform === "win32"
    ? join(folderBefore(where), "bin")
    : join(where.home, ".copilotz", "bin");

/**
 * A computer's own folder in its root (its engines' homes, browsers'
 * profiles, jobs, uploads; a cloud computer's state on its disk):
 * `.computer`, or `.copilotz` where a program before 1.0 made it.
 */
export const ownDir = (root: string): string => {
  const before = join(root, ".copilotz");
  return existsSync(before) ? before : join(root, ".computer");
};
