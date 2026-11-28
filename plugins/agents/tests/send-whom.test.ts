/**
 * Whom an agent's message is for, among the people in its chat: by their id,
 * by their name however it's spaced or capitalized, or, left out, the only
 * person there; and how they're listed to it (by name, never a bare sign-in id
 * unless that's all there is).
 */
import { assertEquals } from "@std/assert";
import type { Context } from "../../../runtime/mod.ts";
import { shownPeople, whom } from "../chat/shared/send.ts";
import { test } from "../../../testing/mod.ts";

const NAMES: Record<string, string> = {
  "google:113": "Vinicius Santos",
  "email:ana@x.com": "Ana Souza",
};

/** What `namesFor` reads: the people's source, and its `names` query. */
const ctx = {
  resources: { names: { people: { collection: "profile" } } },
  db: {
    collection: () => ({
      query: (_: string, { ids }: { ids: string[] }) =>
        Promise.resolve(
          Object.fromEntries(ids.flatMap((id) => NAMES[id] ? [[id, NAMES[id]]] : [])),
        ),
    }),
  },
} as unknown as Context;

test("a person is found by id, by name in any spacing or case, or alone when left out", async () => {
  const one = ["google:113"];
  const vini = { id: "google:113", name: "Vinicius Santos" };
  for (
    const asked of [
      "google:113",
      "person:google:113",
      "Vinicius Santos",
      " vinicius  santos ",
      "@Vinicius Santos",
      "",
    ]
  ) {
    assertEquals(await whom(ctx, one, asked), vini, asked);
  }
});

test("with two people, leaving them out asks who; an unknown name lists who's here", async () => {
  const two = ["google:113", "email:ana@x.com"];
  assertEquals(await whom(ctx, two, ""), {
    why: "say who it's for (to).",
    names: ["Vinicius Santos", "Ana Souza"],
  });
  assertEquals(await whom(ctx, two, "ANA SOUZA"), { id: "email:ana@x.com", name: "Ana Souza" });
  assertEquals(await whom(ctx, two, "Bob"), {
    why: 'nobody called "Bob" here.',
    names: ["Vinicius Santos", "Ana Souza"],
  });
});

test("someone without a name shows by id; two of one name show their ids too", () => {
  assertEquals(shownPeople(["google:999", "ana"], {}), ["google:999", "ana"]);
  assertEquals(shownPeople(["google:1", "google:2"], { "google:1": "Ana", "google:2": "Ana" }), [
    "Ana (google:1)",
    "Ana (google:2)",
  ]);
});

test("two people of one name: either is found as listed, the bare name asks which", async () => {
  const names = { "google:1": "Ana", "google:2": "Ana" };
  const twins = {
    ...ctx,
    db: { collection: () => ({ query: () => Promise.resolve(names) }) },
  } as unknown as Context;
  assertEquals(await whom(twins, ["google:1", "google:2"], "Ana (google:2)"), {
    id: "google:2",
    name: "Ana (google:2)",
  });
  assertEquals(await whom(twins, ["google:1", "google:2"], "ana"), {
    why: 'more than one person here is called "ana": say which, as listed.',
    names: ["Ana (google:1)", "Ana (google:2)"],
  });
});
