/**
 * What this browser keeps for a front end between pages and visits (a panel
 * left open, a list folded, the tab last used): strings by key, in its local
 * storage, when it lets us (a private window may not; then it's kept for the
 * page only). Key it by the person (`pairz-panel:ana`) when two may share a
 * browser.
 *
 * ```ts
 * const open = kept("pairz-panel:ana") === "open";
 * keep("pairz-panel:ana", "closed");
 * ```
 */

/** What was kept under `key`, or null. */
export function kept(key: string): string | null {
  try {
    return globalThis.localStorage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

/** Keeps `value` under `key` for next time. */
export function keep(key: string, value: string): void {
  try {
    globalThis.localStorage?.setItem(key, value);
  } catch { /* Kept for this page only. */ }
}

/** The prefix keys had before 1.0, before `-`, `:` or `.`. */
const BEFORE = /^copilotz(?=[-:.])/; // legacy name: what a browser kept before 1.0

/**
 * Moves what this browser kept under the name before 1.0 (`BEFORE`'s prefix)
 * to the name now (`pairz-panel:ana`), unless that's kept already; the page
 * does it once as it starts. Remove in 2.0.
 */
export function moveKept(storage: Storage | undefined = globalThis.localStorage): void {
  try {
    if (!storage) return;
    const keys = Array.from({ length: storage.length }, (_, i) => storage.key(i))
      .filter((key): key is string => key !== null && BEFORE.test(key));
    for (const key of keys) {
      const now = key.replace(BEFORE, "pairz");
      if (storage.getItem(now) === null) storage.setItem(now, storage.getItem(key) ?? "");
      storage.removeItem(key);
    }
  } catch { /* Kept for this page only: nothing to move. */ }
}
