/**
 * What a browser kept under the name before 1.0 is moved, once, as the page
 * starts (`moveKept`): read under the name now, never over what's kept there.
 *
 * (scripts/rename-to-pairz.ts leaves this file as it is: it names the old
 * names on purpose.)
 */
import { assertEquals } from "@std/assert";
import { moveKept } from "../toolkit/kept.ts";
import { test } from "../../../testing/mod.ts";

/** A browser's local storage, in memory. */
function storage(kept: Record<string, string>): Storage {
  const items = new Map(Object.entries(kept));
  return {
    get length() {
      return items.size;
    },
    key: (i: number) => [...items.keys()][i] ?? null,
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
    clear: () => items.clear(),
  };
}

const all = (s: Storage) =>
  Object.fromEntries(Array.from({ length: s.length }, (_, i) => [s.key(i)!, s.getItem(s.key(i)!)]));

test("what a browser kept before 1.0 is kept under the name now, once", () => {
  const kept = storage({
    "copilotz-document-draft:ana:d1": '{"text":"unsent"}',
    "copilotz:archived": "1",
    "copilotz.chat.last": '{"s1":"t1"}',
    "copilotz-panel:ana": "closed",
    "pairz-panel:ana": "open",
    "billing-note-away:o1": "1",
    copilotzish: "theirs",
  });
  moveKept(kept);
  assertEquals(all(kept), {
    "pairz-panel:ana": "open",
    "billing-note-away:o1": "1",
    copilotzish: "theirs",
    "pairz-document-draft:ana:d1": '{"text":"unsent"}',
    "pairz:archived": "1",
    "pairz.chat.last": '{"s1":"t1"}',
  });
  moveKept(kept);
  assertEquals(Object.keys(all(kept)).length, 6);
  // No storage (a private window): nothing to move, nothing thrown.
  moveKept(undefined);
});
