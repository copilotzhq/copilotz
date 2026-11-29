/**
 * Channels, server side, on every store: a channel is a thread named as one
 * (`chat.open` with `channel`, a name a must; or a chat renamed with
 * `channel`); a space's starter is made once, whoever opens it first, at its
 * fixed id, and stays (never archived, never moved). `thread.recent` lists
 * channels, or every other thread, or both, as asked. Who may do each is who
 * may write in the space, as for any chat: a reader adds none, a contact
 * none, and nobody outside sees them.
 */
import { assert, assertEquals } from "@std/assert";
import type { Store } from "../../../runtime/mod.ts";
import { memoryStore } from "../../../stores/memory/mod.ts";
import { sqliteStore } from "../../../stores/sql/sqlite/mod.ts";
import { postgresStore } from "../../../stores/sql/postgres/mod.ts";
import { tempFile, test } from "../../../testing/mod.ts";
import { starterOf } from "../chat/shared/threads.ts";
import { ana, archiveKit, bob, carla, eve } from "./archive-kit.ts";

const stores: Record<string, () => Store | Promise<Store>> = {
  memory: memoryStore,
  sqlite: () => sqliteStore({ path: tempFile(".sqlite") }),
  pglite: () => postgresStore({ url: ":memory:" }),
};

const code = (p: Promise<unknown>) =>
  p.then(() => "done", (e) => (e as { code?: string }).code ?? String(e));

for (const [store, make] of Object.entries(stores)) {
  test(`${store}: a space's starter is made once, at its id, by whoever opens it first, and stays`, async () => {
    await archiveKit(async (k) => {
      const open = (actor = bob) =>
        k.runtime.call<{ thread: string }>("chat.open", {
          in: k.shop,
          title: "general",
          channel: true,
          starter: true,
        }, { actor });
      // Two at once: one thread.
      const [a, b] = await Promise.all([open(bob), open(ana)]);
      assertEquals(a.thread, starterOf(k.shop));
      assertEquals(b.thread, starterOf(k.shop));
      const general = await k.thread(starterOf(k.shop));
      assertEquals([general?.title, general?.channel, general?.starter], ["general", true, true]);
      // Opened again: the same, nothing changed.
      assertEquals((await open()).thread, starterOf(k.shop));
      // A starter elsewhere than its id, or nameless, isn't one.
      assertEquals(
        await code(k.runtime.call("chat.open", {
          in: k.shop,
          thread: "mine",
          title: "general",
          starter: true,
        }, { actor: bob })),
        "invalid",
      );
      // It stays where it is: never archived, never moved.
      assertEquals(
        await code(k.runtime.call("chat.archive", {
          thread: starterOf(k.shop),
          archived: true,
        }, { actor: ana })),
        "invalid",
      );
      assertEquals(
        await code(k.runtime.call("chat.move", {
          thread: starterOf(k.shop),
          to: k.personal,
        }, { actor: ana })),
        "invalid",
      );
      assertEquals((await k.thread(starterOf(k.shop)))?.in, k.shop);
      assertEquals((await k.thread(starterOf(k.shop)))?.archived, undefined);
    }, { store: make });
  });

  test(`${store}: channels are named; listed apart from every other thread, as asked`, async () => {
    await archiveKit(async (k) => {
      assertEquals(
        await code(k.runtime.call("chat.open", { in: k.shop, channel: true }, { actor: bob })),
        "invalid",
      );
      const { thread: launch } = await k.runtime.call<{ thread: string }>("chat.open", {
        in: k.shop,
        title: "  launch   plan ",
        channel: true,
      }, { actor: bob });
      assertEquals((await k.thread(launch))?.title, "launch plan");
      // A chat as before: said in, titled by what's said, not a channel.
      const chat = await k.send({ in: k.shop, text: "hello there" }, bob);
      const ids = async (params: Record<string, unknown>) =>
        (await k.recent(bob, { in: k.shop, ...params })).map((t) => t._id).sort();
      assertEquals(await ids({ channel: true }), [launch]);
      assert((await ids({ channel: false })).includes(chat));
      assert(!(await ids({ channel: false })).includes(launch));
      assertEquals((await ids({})).filter((id) => id === launch || id === chat).length, 2);
      // Renamed as a channel, it's one.
      await k.runtime.call("chat.rename", { thread: chat, title: "hello", channel: true }, {
        actor: bob,
      });
      assertEquals(await ids({ channel: true }), [chat, launch].sort());
      // Renamed without, a channel stays one.
      await k.runtime.call("chat.rename", { thread: launch, title: "launch" }, { actor: bob });
      assertEquals((await k.thread(launch))?.channel, true);
    }, { store: make });
  });

  test(`${store}: who adds or renames a channel is who writes in its space`, async () => {
    await archiveKit(async (k) => {
      // Eve only reads in the shop; Carla is a contact.
      for (const actor of [eve, carla]) {
        assert(
          (await code(k.runtime.call("chat.open", {
            in: k.shop,
            title: "mine",
            channel: true,
          }, { actor }))) !== "done",
        );
      }
      const { thread } = await k.runtime.call<{ thread: string }>("chat.open", {
        in: k.shop,
        title: "support",
        channel: true,
      }, { actor: bob });
      assert(
        (await code(k.runtime.call("chat.rename", { thread, title: "x", channel: true }, {
          actor: eve,
        }))) !== "done",
      );
      // Carla, outside, doesn't see the shop's channels.
      assertEquals(await code(k.recent(carla, { in: k.shop, channel: true })), "forbidden");
      assertEquals((await k.recent(eve, { in: k.shop, channel: true })).map((t) => t._id), [
        thread,
      ]);
    }, { store: make });
  });
}
