/**
 * What a database kept under the names it had before 1.0 (Copilotz's): moved
 * off once where that's safe, on the first start of a process of 1.0 or
 * later, else used where it is. Remove in 2.0.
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
 * - **The default schema** is `app`. A store a release before 1.0 left in
 *   `copilotz`, the default then, is used where it is (a store may open
 *   before the lease is taken, beside an older process still writing:
 *   renaming it under that one is the owner's to do, the app stopped). A
 *   schema named in options is only ever that one.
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
 * The default schema on `pool`: `app`, but where only `copilotz` (the default
 * before 1.0) holds a store, that one, said once.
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
  const { rows: [found] } = await pool.writes.query(
    "SELECT to_regclass($1) IS NOT NULL AS before, to_regclass($2) IS NOT NULL AS made",
    [`${ident(OLD_SCHEMA)}.meta`, `${ident(DEFAULT_SCHEMA)}.meta`],
  );
  const { before, made } = found as { before: boolean; made: boolean };
  if (!before) return DEFAULT_SCHEMA;
  if (!warned) {
    warned = true;
    console.warn(
      made
        ? `Schema "${OLD_SCHEMA}" holds a store from before 1.0 (its default schema then), and ` +
          `"${DEFAULT_SCHEMA}" holds one too: "${DEFAULT_SCHEMA}" is used. To use the other, ` +
          `name it: postgresStore({ schema: "${OLD_SCHEMA}" }).`
        : `This store is in schema "${OLD_SCHEMA}", the default before 1.0, and it's used ` +
          `there. To have it in "${DEFAULT_SCHEMA}", the default now: stop the app, then ` +
          `ALTER SCHEMA ${OLD_SCHEMA} RENAME TO ${DEFAULT_SCHEMA}. Or name it: ` +
          `postgresStore({ schema: "${OLD_SCHEMA}" }).`,
    );
  }
  return made ? DEFAULT_SCHEMA : OLD_SCHEMA;
}
