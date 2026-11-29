/**
 * Two answers to one wait, checked off at the same moment (`$pull`, as
 * plugins/agents/chat/shared/delivery.ts does): the wait must end empty.
 * Lost updates leave one id in `waitingFor`, and its asker never resumes.
 */
import { assertEquals } from "@std/assert";
import type { Store } from "../../runtime/store.ts";
import { memoryStore } from "../memory/mod.ts";
import { sqliteStore } from "../sql/sqlite/mod.ts";
import { postgresStore } from "../sql/postgres/mod.ts";
import { env, tempFile, temporary, test } from "../../testing/mod.ts";

const POSTGRES = env("COPILOTZ_TEST_POSTGRES_URL");
const schema = () => `t_${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`;
const ROUNDS = Number(env("PULL_RACE_ROUNDS") ?? 40);

const adapters: Record<string, () => Store | Promise<Store>> = {
  memory: () => memoryStore(),
  sqlite: () => sqliteStore({ path: tempFile(".sqlite") }),
  pglite: () => postgresStore({ url: ":memory:" }),
  ...(POSTGRES
    ? { postgres: () => temporary(postgresStore({ url: POSTGRES, schema: schema() })) }
    : {}),
};

for (const [name, make] of Object.entries(adapters)) {
  for (const delay of [0, 20]) {
    test(`${name}: concurrent $pull on one wait loses nothing (delay ${delay}ms)`, async () => {
      const store = await make();
      try {
        const { epoch } = await store.open();
        const stuck: string[] = [];
        for (let r = 0; r < ROUNDS; r++) {
          const id = `w${r}`;
          await store.transaction(
            epoch,
            (tx) => tx.insert("wait", [{ _id: id, waitingFor: ["a", "b"], received: [] }]),
          );
          const answer = (x: string) =>
            store.transaction(epoch, async (tx) => {
              await tx.update("wait", { _id: id, waitingFor: x }, {
                $pull: { waitingFor: x },
                $push: { received: x },
              });
              // The rest of a delivery's transaction (its message, its step) takes time.
              if (delay) await new Promise((r) => setTimeout(r, delay));
            });
          await Promise.allSettled([answer("a"), answer("b")]);
          const [doc] = await store.find("wait", { _id: id });
          if ((doc?.waitingFor as string[]).length) {
            stuck.push(`${id}: waitingFor ${JSON.stringify(doc.waitingFor)}`);
          }
        }
        console.log(`${name} delay ${delay}: ${stuck.length}/${ROUNDS} stuck`);
        assertEquals(stuck, []);
      } finally {
        await store.close?.();
      }
    });
  }
}
