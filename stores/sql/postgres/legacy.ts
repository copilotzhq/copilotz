/**
 * What a database kept under the names it had before 1.0 (Copilotz's),
 * moved off once, on the first start of a process of 1.0 or later. Remove in
 * 2.0.
 *
 * - **The lease's table**, `copilotz_lease`, becomes `runtime_lease`. A
 *   deploy runs the older process while the newer one starts, and the older
 *   one renews its lease in the old table: so the newer one takes the lease
 *   there first (asking the holder to hand over, as ever), and moves the
 *   table only once it holds it, in one transaction that locks it. Under the
 *   old name it leaves a view of the new table: a process of an older
 *   release started later (the platform restarting the old revision, a
 *   rollback) reads and writes the same row through it, waits for the
 *   holder, and never takes a lease of its own beside it. With both tables
 *   there, the old one goes (once held) and the view takes its name.
 * - **The default schema**, `copilotz`, becomes `app`, renamed whole (its
 *   tables, views, sequences and grants go with it) once, under the layout's
 *   lock: a process opens its stores after taking the lease, so the older one
 *   has stopped writing. A schema named in options is never renamed.
 *
 * (scripts/rename-to-pairz.ts leaves this file as it is: it names the old
 * names on purpose.)
 */
import { ident, remembered, type Session } from "./layout.ts";
import type { PostgresPool } from "./pool.ts";

/** The default schema. */
export const DEFAULT_SCHEMA = "app";
/** The default schema before 1.0. */
const OLD_SCHEMA = "copilotz";
/** The lease's table, and its name before 1.0. */
export const LEASE_TABLE = "runtime_lease";
const OLD_LEASE = "copilotz_lease";

/** What a relation in `schema` is: `r` a table, `v` a view, or undefined when there's none. */
const kindOf = async (db: Session, schema: string, name: string) => {
  const { rows } = await db.query(
    "SELECT c.relkind AS kind FROM pg_class c JOIN pg_namespace s ON s.oid = c.relnamespace " +
      "WHERE s.nspname = $1 AND c.relname = $2",
    [schema, name],
  );
  return rows.length ? String(rows[0].kind) : undefined;
};

/**
 * The lease's table before 1.0, when it's still a table in `schema`: where a
 * process takes the lease first (see above). Undefined once it's moved.
 */
export async function oldLeaseTable(db: Session, schema: string): Promise<string | undefined> {
  return await kindOf(db, schema, OLD_LEASE) === "r" ? `${ident(schema)}.${OLD_LEASE}` : undefined;
}

/**
 * Moves the lease's table, holding the lease in it (`name`, as `holder`):
 * renamed, or dropped when the new one is there already, and a view of the
 * new one under its old name. False when it's no longer held (it ran out
 * meanwhile): take it again first.
 */
export async function moveLeaseTable(
  db: PostgresPool["writes"],
  schema: string,
  name: string,
  holder: string,
): Promise<boolean> {
  const old = `${ident(schema)}.${OLD_LEASE}`;
  const now = `${ident(schema)}.${LEASE_TABLE}`;
  return await db.transaction(async (tx: Session) => {
    // Nobody renews, takes or moves it meanwhile (by its name: a view, if another moved it first).
    await tx.query(`LOCK TABLE ${old} IN ACCESS EXCLUSIVE MODE`);
    const { rows } = await tx.query(
      `SELECT 1 FROM ${old} WHERE name = $1 AND holder = $2 AND until > now()`,
      [name, holder],
    );
    if (!rows.length) return false;
    if (await kindOf(tx, schema, OLD_LEASE) !== "r") return true;
    if (await kindOf(tx, schema, LEASE_TABLE)) {
      // Both there: the new one's own holder, if any, is asked there next.
      await tx.query(`DROP TABLE ${old}`);
    } else {
      await tx.query(`ALTER TABLE ${old} RENAME TO ${LEASE_TABLE}`);
    }
    await tx.query(`CREATE VIEW ${old} AS SELECT * FROM ${now}`);
    return true;
  });
}

/** Said once per process, so a database with both schemas doesn't say it for every store. */
let warned = false;

/**
 * The default schema, `app`, on `pool`: a store before 1.0 left in
 * `copilotz` (the default then) is renamed to it first. With a store in both,
 * `app`'s is used (and it says so); with an `app` that isn't a store's, it
 * fails, naming the way out.
 */
export function defaultSchema(pool: PostgresPool): Promise<string> {
  const schemas = remembered(pool);
  const key = "\u0000default";
  let ready = schemas.get(key) as Promise<string> | undefined;
  if (!ready) {
    ready = adopt(pool);
    schemas.set(key, ready);
    ready.catch(() => schemas.get(key) === ready && schemas.delete(key));
  }
  return ready;
}

async function adopt(pool: PostgresPool): Promise<string> {
  const db = pool.writes;
  const state = async (session: Session) =>
    (await session.query(
      "SELECT to_regclass($1) IS NOT NULL AS before, to_regnamespace($2) IS NOT NULL AS taken, " +
        "to_regclass($3) IS NOT NULL AS made",
      [`${ident(OLD_SCHEMA)}.meta`, DEFAULT_SCHEMA, `${ident(DEFAULT_SCHEMA)}.meta`],
    )).rows[0] as { before: boolean; taken: boolean; made: boolean };
  const found = await state(db);
  if (!found.before) return DEFAULT_SCHEMA;
  if (found.made) {
    if (!warned) {
      warned = true;
      console.warn(
        `Schema "${OLD_SCHEMA}" holds a store from before 1.0 (its default schema then), and ` +
          `"${DEFAULT_SCHEMA}" holds one too: "${DEFAULT_SCHEMA}" is used. To use the other, ` +
          `name it: postgresStore({ schema: "${OLD_SCHEMA}" }).`,
      );
    }
    return DEFAULT_SCHEMA;
  }
  const refused = (why: string) =>
    new Error(
      `This store is in schema "${OLD_SCHEMA}", the default before 1.0, and it couldn't be ` +
        `renamed to "${DEFAULT_SCHEMA}", the default now: ${why}. Name the schema ` +
        `(postgresStore({ schema: "${OLD_SCHEMA}" })), or rename it as its owner ` +
        `(ALTER SCHEMA ${OLD_SCHEMA} RENAME TO ${DEFAULT_SCHEMA}).`,
    );
  if (found.taken) throw refused(`schema "${DEFAULT_SCHEMA}" exists, and isn't a store's`);
  try {
    await db.transaction(async (tx: Session) => {
      // The layout's lock on the schema it becomes: a process making it waits, then finds it.
      await tx.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`runtime:${DEFAULT_SCHEMA}`]);
      const now = await state(tx);
      if (now.before && !now.taken) {
        await tx.query(`ALTER SCHEMA ${ident(OLD_SCHEMA)} RENAME TO ${ident(DEFAULT_SCHEMA)}`);
      }
    });
  } catch (error) {
    throw refused((error as Error).message);
  }
  return DEFAULT_SCHEMA;
}
