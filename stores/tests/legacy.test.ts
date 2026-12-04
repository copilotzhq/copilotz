/**
 * What a database kept under the names it had before 1.0, moved off once
 * (stores/sql/postgres/legacy.ts). The lease: a newer process takes it
 * through the old table while an older process holds it there, moves the
 * table only once it holds it, and leaves a view under the old name, through
 * which an older process started later waits instead of taking a lease of
 * its own; with both tables there, the old one goes. The default schema: a
 * store in `copilotz` (the default then) is used where it is, never renamed;
 * a new database's is `app`.
 */
import { assert, assertEquals } from "@std/assert";
import { lease, type PostgresPool, postgresPool, postgresStore } from "../sql/postgres/mod.ts";
import { env, test } from "../../testing/mod.ts";

const POSTGRES = env("PAIRZ_TEST_POSTGRES_URL");
const databases: Record<string, string> = {
  pglite: ":memory:",
  ...(POSTGRES ? { postgres: POSTGRES } : {}),
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(done: () => boolean | Promise<boolean>, what: string) {
  for (let i = 0; i < 100 && !await done(); i++) await sleep(50);
  assert(await done(), what);
}

async function withPool(url: string, run: (pool: PostgresPool, schema: string) => Promise<void>) {
  const pool = await postgresPool({ url, writes: 3, reads: 1 });
  const schema = `legacy_${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`;
  try {
    await run(pool, schema);
  } finally {
    await pool.writes.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`).catch(() => {});
    await pool.close();
  }
}

/** What a relation is (`r` a table, `v` a view), or undefined. */
const kind = async (pool: PostgresPool, schema: string, name: string) => {
  const { rows } = await pool.writes.query(
    "SELECT c.relkind AS kind FROM pg_class c JOIN pg_namespace s ON s.oid = c.relnamespace " +
      "WHERE s.nspname = $1 AND c.relname = $2",
    [schema, name],
  );
  return rows.length ? String((rows[0] as { kind: unknown }).kind) : undefined;
};

/** A process of a release before 1.0, holding its lease as it did: rc.80's statements. */
async function older(pool: PostgresPool, schema: string, revision: number) {
  const db = pool.writes;
  const table = `"${schema}".copilotz_lease`;
  const holder = crypto.randomUUID();
  await db.query(`CREATE SCHEMA IF NOT EXISTS "${schema}"`);
  await db.query(
    `CREATE TABLE IF NOT EXISTS ${table} (name text PRIMARY KEY, holder text NOT NULL, ` +
      "until timestamptz NOT NULL, wanted timestamptz, revision bigint)",
  );
  return {
    /** Takes or renews it: whether it's held, and wanted. */
    async take() {
      const { rows } = await db.query(
        `INSERT INTO ${table} AS l (name, holder, until, revision) ` +
          "VALUES ($1, $2, now() + $3 * interval '1 millisecond', $4) " +
          "ON CONFLICT (name) DO UPDATE SET holder = EXCLUDED.holder, until = EXCLUDED.until, " +
          "revision = EXCLUDED.revision, " +
          "wanted = CASE WHEN l.holder = EXCLUDED.holder THEN l.wanted END " +
          "WHERE l.until < now() OR l.holder = EXCLUDED.holder " +
          "RETURNING coalesce(wanted > now() - $3 * interval '1 millisecond', false) AS wanted",
        ["app", holder, 600, revision],
      );
      return rows.length ? { wanted: Boolean((rows[0] as { wanted: unknown }).wanted) } : undefined;
    },
    async ask() {
      await db.query(
        `UPDATE ${table} SET wanted = now() ` +
          "WHERE name = $1 AND holder <> $2 AND coalesce(revision, 0) <= $3",
        ["app", holder, revision],
      );
    },
    async release() {
      await db.query(`DELETE FROM ${table} WHERE name = $1 AND holder = $2`, ["app", holder]);
    },
  };
}

/** Renews `old` until it's asked to hand over, then lets go: an older process handing over. */
async function handsOver(old: Awaited<ReturnType<typeof older>>) {
  for (let i = 0; i < 100; i++) {
    const held = await old.take();
    assert(held, "it holds it until it lets go");
    if (held.wanted) return await old.release();
    await sleep(100);
  }
  throw new Error("never asked");
}

const holderOf = async (pool: PostgresPool, schema: string) =>
  (await pool.writes.query(`SELECT holder, wanted FROM "${schema}".runtime_lease`)).rows;

for (const [db, url] of Object.entries(databases)) {
  test(`legacy (${db}): the lease is taken through the old table, then moved, a view keeping its name`, () =>
    withPool(url, async (pool, schema) => {
      const old = await older(pool, schema, 5);
      assert(await old.take());
      const lost: string[] = [];
      const next = lease(pool, { schema, revision: 6, ttlMs: 600, lost: (why) => lost.push(why) });
      await handsOver(old);
      const held = await next;
      assertEquals(await kind(pool, schema, "runtime_lease"), "r");
      assertEquals(await kind(pool, schema, "copilotz_lease"), "v");
      assertEquals((await holderOf(pool, schema)).length, 1);

      // The older revision started again (the platform does, mid-deploy): it makes no table of its
      // own, it waits on the same row, and doesn't ask a newer one to hand over.
      const restarted = await older(pool, schema, 5);
      assertEquals(await restarted.take(), undefined);
      await restarted.ask();
      assertEquals((await holderOf(pool, schema))[0].wanted, null);
      // The one that handed over, renewing still, finds it held: lost, as it always was.
      assertEquals(await old.take(), undefined);
      await sleep(700);
      assertEquals(lost, []);

      // Moved once: the next process finds nothing to move.
      await held.release();
      const again = await lease(pool, { schema, revision: 7, ttlMs: 600, lost: () => {} });
      assertEquals(await kind(pool, schema, "copilotz_lease"), "v");
      await again.release();
      // An older process takes it through the view once it's free; a newer one then waits for it.
      assert(await restarted.take());
      let waited = false;
      const newer = lease(pool, {
        schema,
        revision: 8,
        ttlMs: 600,
        waiting: () => waited = true,
        lost: () => {},
      });
      await until(() => waited, "the newer one waits for the older one");
      await handsOver(restarted);
      await (await newer).release();
    }));

  test(`legacy (${db}): with both tables, the old one goes once held, and the new one is taken next`, () =>
    withPool(url, async (pool, schema) => {
      let asked = 0;
      const first = await lease(pool, {
        schema,
        revision: 6,
        ttlMs: 600,
        asked: () => asked++,
        lost: () => {},
      });
      // An older process made its own table beside it, and holds its lease there.
      const old = await older(pool, schema, 5);
      assert(await old.take());
      const next = lease(pool, { schema, revision: 7, ttlMs: 600, lost: () => {} });
      await handsOver(old);
      await until(async () => await kind(pool, schema, "copilotz_lease") === "v", "moved");
      await until(() => asked > 0, "the new table's holder is asked next");
      await first.release();
      const held = await next;
      assertEquals(await kind(pool, schema, "runtime_lease"), "r");
      await held.release();
    }));
}

/** A database where the default schemas are free: PGlite, or the server when nothing uses them. */
async function withDefaults(url: string, run: (pool: PostgresPool) => Promise<void>) {
  const pool = await postgresPool({ url, writes: 2, reads: 1 });
  const { rows: [taken] } = await pool.writes.query(
    "SELECT to_regnamespace('copilotz') IS NOT NULL OR to_regnamespace('app') IS NOT NULL AS taken",
  );
  if ((taken as { taken: boolean }).taken) {
    await pool.close();
    return console.warn("skipped: schema copilotz or app exists on this server");
  }
  try {
    await run(pool);
  } finally {
    for (const schema of ["copilotz", "app"]) {
      await pool.writes.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`).catch(() => {});
    }
    await pool.close();
  }
}

for (const [db, url] of Object.entries(databases)) {
  test(`legacy (${db}): a store in the default schema before 1.0 is used where it is, untouched`, () =>
    withDefaults(url, async (pool) => {
      const before = await postgresStore({ pool, schema: "copilotz" });
      const { epoch } = await before.open();
      await before.transaction(epoch, async (tx) => {
        await tx.insert("notes", [{ _id: "n1", text: "kept" }]);
        tx.emit({ type: "note.made", data: { id: "n1" } });
      });
      await before.close();

      const store = await postgresStore({ pool });
      const opened = await store.open();
      assert(opened.epoch > epoch, "fenced the owner before");
      assertEquals(await store.findOne("notes", { _id: "n1" }), { _id: "n1", text: "kept" });
      assertEquals((await store.events(0)).map((event) => event.type), ["note.made"]);
      const { rows: [found] } = await pool.writes.query(
        "SELECT to_regnamespace('app') IS NULL AS none, to_regclass('copilotz.meta') IS NOT NULL AS kept",
      );
      assertEquals(found, { none: true, kept: true });
      await store.close();
    }));
}

test("legacy (pglite): a new database's default is app; beside one that isn't a store's, copilotz's store is used", () =>
  withDefaults(":memory:", async (pool) => {
    const fresh = await postgresStore({ pool });
    await fresh.open();
    await fresh.close();
    const { rows: [made] } = await pool.writes.query(
      "SELECT to_regclass('app.meta') IS NOT NULL AS made",
    );
    assertEquals(made, { made: true });
  }).then(() =>
    withDefaults(":memory:", async (pool) => {
      const before = await postgresStore({ pool, schema: "copilotz" });
      await before.open();
      await before.close();
      await pool.writes.query("CREATE SCHEMA app");
      await pool.writes.query("CREATE TABLE app.mine (id int)");
      const store = await postgresStore({ pool });
      await store.open();
      await store.close();
      const { rows } = await pool.writes.query("SELECT 1 FROM app.mine");
      assertEquals(rows, []);
      const { rows: [kept] } = await pool.writes.query(
        "SELECT to_regclass('app.meta') IS NULL AS untouched",
      );
      assertEquals(kept, { untouched: true });
    })
  ));
