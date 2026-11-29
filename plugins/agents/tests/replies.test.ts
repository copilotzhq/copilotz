/**
 * Replying under a message (`chat.send`'s `under`), on every store: the
 * first reply makes the thread hanging from it (`<message>:sub`, a fork of
 * its thread at it, in its space), with the agent who wrote it, else its
 * thread's agents; the message says it has one. `also` says the reply in the
 * message's thread too, to nobody there, so no agent answers it twice. Who
 * may is who writes in the space; a contact replies under nothing.
 */
import { assert, assertEquals } from "@std/assert";
import type { Store } from "../../../runtime/mod.ts";
import { memoryStore } from "../../../stores/memory/mod.ts";
import { sqliteStore } from "../../../stores/sql/sqlite/mod.ts";
import { postgresStore } from "../../../stores/sql/postgres/mod.ts";
import { tempFile, test } from "../../../testing/mod.ts";
import type { Message } from "../chat/mod.ts";
import { subthreadOf } from "../chat/shared/chat-of.ts";
import { ana, archiveKit, bob, carla, eve } from "./archive-kit.ts";

const stores: Record<string, () => Store | Promise<Store>> = {
  memory: memoryStore,
  sqlite: () => sqliteStore({ path: tempFile(".sqlite") }),
  pglite: () => postgresStore({ url: ":memory:" }),
};

const code = (p: Promise<unknown>) =>
  p.then(() => "done", (e) => (e as { code?: string }).code ?? String(e));

for (const [store, make] of Object.entries(stores)) {
  test(`${store}: a reply under an agent's message makes its thread, and that agent answers there`, async () => {
    await archiveKit(async (k) => {
      const channel = await k.send({ in: k.shop, text: "hello" }, bob);
      const [, answer] = await k.messages(channel);
      assertEquals([answer.from, answer.text], ["lead", "lead heard: hello"]);
      const sub = await k.send({ under: answer._id, text: "more?" }, bob);
      assertEquals(sub, subthreadOf(answer._id));
      const thread = await k.thread(sub);
      assertEquals(thread?.parent, { thread: channel, message: answer._id });
      assertEquals([thread?.fork, thread?.in, thread?.agents], [true, k.shop, ["lead"]]);
      assertEquals(
        (await k.messages(sub)).map((m) => [m.from, m.text]),
        [[bob.id, "more?"], ["lead", "lead heard: more?"]],
      );
      // The message says it has a thread; the channel didn't grow.
      const kept = await k.messages(channel);
      assertEquals(kept.find((m) => m._id === answer._id)?.subthread, sub);
      assertEquals(kept.length, 2);
      assertEquals((await k.thread(sub))?.messages, 2);
      // A second reply goes to the same thread, named either way.
      assertEquals(await k.send({ under: answer._id, thread: sub, text: "and?" }, ana), sub);
      assertEquals((await k.messages(sub)).length, 4);
    }, { store: make });
  });

  test(`${store}: under a person's message, the thread's agents answer; with also, the channel reads it`, async () => {
    await archiveKit(async (k) => {
      const channel = await k.send({ in: k.shop, text: "plan" }, bob);
      const [said] = await k.messages(channel);
      const sub = await k.send({ under: said._id, text: "for all", also: true }, ana);
      assertEquals((await k.thread(sub))?.agents, ["lead"]);
      const here = await k.messages(channel);
      const copy = here.find((m) => m.also === sub)!;
      assertEquals([copy.from, copy.to, copy.text], [ana.id, [], "for all"]);
      // Said to nobody in the channel: no agent answers it there, once in the thread.
      assertEquals(here.length, 3);
      assertEquals((await k.messages(sub)).filter((m) => m.from === "lead").length, 1);
      assertEquals((await k.thread(channel))?.messages, 3);
    }, { store: make });
  });

  test(`${store}: a thread an agent opens with a person: their reply there, it answers; read once`, async () => {
    await archiveKit(async (k) => {
      const channel = await k.send({ in: k.shop, text: "aside ana" }, ana);
      const asked = (await k.messages(channel)).find((m) => m.text === "Can you check?")!;
      const sub = asked.subthread!;
      assertEquals((await k.thread(sub))?.agents, ["lead"]);
      await k.send({ thread: sub, text: "Hey" }, ana);
      const there = await k.messages(sub);
      assertEquals(there.map((m) => [m.from, m.text]), [[ana.id, "Hey"], [
        "lead",
        "lead heard: Hey",
      ]]);
      // Opened on its own, each message shows once.
      const read = await k.runtime.query<Message[]>("message.conversation", { thread: sub }, {
        actor: ana,
      });
      const ids = read.map((m) => m._id);
      assertEquals(ids.length, new Set(ids).size);
      assert(ids.includes(asked._id) && there.every((m) => ids.includes(m._id)));
    }, { store: make });
  });

  test(`${store}: who may reply under a message is who writes in its space`, async () => {
    await archiveKit(async (k) => {
      const channel = await k.send({ in: k.shop, text: "hi" }, bob);
      const [said] = await k.messages(channel);
      assertEquals(await code(k.send({ under: "nope", text: "x" }, bob)), "not_found");
      assertEquals(
        await code(k.send({ under: said._id, thread: "elsewhere", text: "x" }, bob)),
        "invalid",
      );
      assert((await code(k.send({ under: said._id, text: "x" }, eve))) !== "done");
      assert((await code(k.send({ under: said._id, text: "x" }, carla))) !== "done");
      assertEquals(await k.thread(subthreadOf(said._id)), null);
    }, { store: make });
  });
}
