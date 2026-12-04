/**
 * Environment variables by their Pairz names, `PAIRZ_*`, read before the name
 * they had in Copilotz, `COPILOTZ_*`, which still works through 1.x. Reading
 * an old name says so once per variable, naming the new one. Remove in 2.0.
 *
 * (scripts/rename-to-pairz.ts leaves this file as it is: it names the old
 * variables on purpose.)
 */

type Env = Record<string, string | undefined>;
/** Where variables are read: an environment's record, or a function that reads one by name. */
export type EnvSource = Env | ((name: string) => string | undefined);

const NEW = "PAIRZ_";
const OLD = "COPILOTZ_";
const said = new Set<string>();

const processEnv = (): Env => (globalThis as { process?: { env?: Env } }).process?.env ?? {};

/** The name a variable had before the rename: `PAIRZ_X` was `COPILOTZ_X`. */
export const legacyName = (name: string): string =>
  name.startsWith(NEW) ? OLD + name.slice(NEW.length) : name;

/**
 * `PAIRZ_<x>`, or else what `COPILOTZ_<x>` says, warning the first time an old
 * name is read (`quiet` for a variable only the program sets for itself).
 */
export function envVar(
  name: `PAIRZ_${string}`,
  from: EnvSource = processEnv(),
  options: { quiet?: boolean } = {},
): string | undefined {
  const read = typeof from === "function" ? from : (key: string) => from[key];
  const value = read(name);
  if (value !== undefined) return value;
  const old = legacyName(name);
  const before = read(old);
  if (before !== undefined && !options.quiet && !said.has(old)) {
    said.add(old);
    console.warn(`pairz: ${old} is now ${name}. Set ${name}; ${old} works until 2.0.`);
  }
  return before;
}

/** Whether a variable is the program's own, under either name: children don't inherit those. */
export const ownVariable = (name: string): boolean => name.startsWith(NEW) || name.startsWith(OLD);

/** Each name, and after it the name it had before (what a service's environment carries). */
export const withLegacyNames = (names: string[]): string[] =>
  names.flatMap((name) => name.startsWith(NEW) ? [name, legacyName(name)] : [name]);
