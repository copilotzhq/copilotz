# Stores

Where the runtime keeps what it keeps, and reads back: the implementations of its two persistence
ports. The host picks them; plugins never see them (they use the MongoDB-style collection API, and
the owner turns each call into an op).

- **The store** (`Store`, `runtime/store.ts`): the log and the data (events, documents, edges,
  vectors), transactional, one per runtime. Every deployment has one: they sit at the top of this
  folder.
- **Blobs** (`Blobs`, `runtime/blobs.ts`): large values, kept once by the hash of their content; a
  document holds a reference in their place, and the owner moves them out on write and back in on
  read. Optional: without one, the store keeps them itself. They sit in `blobs/` (`files`: a
  directory; `http`: a bucket over HTTP; `gcs`: a Google Cloud Storage bucket, see
  [Blobs in GCS](#blobs-in-gcs)). Every one of them, and every store's own blobs, takes only a
  blob's id (`sha256-` and 64 hex digits, `checkBlobId`): never a path or another object's name.

What the runtime sends out and never reads back (metrics) isn't kept here: that's `exporters/`.

| Store      | Where           | What it is                                                                                                                                                                                                  |
| ---------- | --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `memory`   | `memory/`       | The reference: runs the MongoDB API in JavaScript (`runtime/mongo.ts`). Nothing survives the process. The runtime's own (`runtime/memory.ts`, what `durable: false` collections live in); picked from here. |
| `sqlite`   | `sql/sqlite/`   | The runtime's SQLite (`node:sqlite` on Node and Deno, `bun:sqlite` on Bun, or a database passed in), one file, WAL.                                                                                         |
| `postgres` | `sql/postgres/` | Ominipg: a PostgreSQL server for a `postgres://` URL, or PGlite in this process for `:memory:` and files. Tenant-scoped: many orgs share a schema, each reaching only its own rows ([Tenants](#tenants)).   |
| `latency`  | `latency/`      | Wraps any store and adds a delay per database round trip, to see what a turn costs at production latency (`--rtt`).                                                                                         |

The SQL stores share one MongoDB-to-SQL translation (`sql/shared/filter.ts`); each brings its
dialect. Both keep five tables (`events`, `nodes` with documents as JSON, `edges`, `vectors`,
`blobs`) plus `meta` for the fencing epoch, and show every collection as a SQL view
(`SELECT * FROM message`). Read them with any client while the runtime runs
(`sqlite3 -box
.data/pairz.sqlite`, `psql`), or with `/sql <query>` in the chat. Maintenance SQL
runs one statement as it is, where it can reach nothing but this store's data: `inspect` reads (read
only, always rolled back, up to a limit, its bytes and a timeout), and a maintenance transaction's
`execute` writes (alone among the store's writes, fenced, refused if it changes `meta` or makes a
trigger). On a PostgreSQL server only as a role of its own
(`postgresStore({ maintenance: { url }
})`), checked against an allowlist before each statement, or,
told so (`maintenance: { storeRole: true }`), as the store's own role, never one that could run
server commands or reach its files; either on a connection of its own over the extended protocol,
closed after; PGlite discards what it left on its one session; a SQLite read runs in a process of
its own on a read-only connection, killed at its timeout, and a SQLite write is refused if it leaves
a temporary object (the store names its tables in `main`). See the README's Maintenance.

## Tenants

An org is a tenant. The Postgres store is bound to `(schema, tenant)`
(`postgresStore({ url | pool, schema, tenant })`), and every statement it makes names its tenant, so
isolation never depends on rules elsewhere being right. Without `tenant`, a store is its schema's
only tenant (`""`), in the same tables.

- **Every row carries `tenant`, and every key and index leads with it:** documents are keyed
  `(tenant, collection, id)`, and so on for edges, vectors and declared indexes.
  `meta (tenant, key)` holds each tenant's fencing epoch and Processor positions. Blobs are keyed
  `(tenant, id)`: content dedupes within an org, never across.
- **Events are numbered per tenant,** `(tenant, seq)`. The owner is its tenant's only writer, so the
  store numbers them itself. It loads the highest number when it opens, and each write takes a range
  before it is sent, so an owner's writes still run together. A recorded update or delete of many,
  whose events can't be counted first, runs alone. A number a write doesn't use stays a gap, as a
  sequence's would.
- **Placement is the host's choice:** small orgs share a few schemas; a big one gets a schema, or a
  database, of its own. `sql/postgres/tenants.ts` moves them:
  - `copyTenant({ from, to, tenant })` copies a tenant's rows unchanged, from one consistent
    snapshot: in one transaction within a database, streamed in batches between two;
  - `dropTenant` deletes them in batches, its epoch first, which fences its owner;
  - `exportTenant` streams them as a script of one COPY per table, which `psql` restores.
- **Connections:** `postgresPool({ url })` is shared by every store a process opens on a database.
  Commits go through its write lane and reads through its read lane, taking a connection per
  statement or open transaction: idle and closed stores hold none. A store given a `url` makes a
  pool of its own.
- **Views:** one per collection for the schema, showing the tenant a session names
  (`SET runtime.tenant = 'org_1'`; else `""`, a schema's only tenant). Not a view per tenant: that
  grows the catalog with sign-ups, with DDL on every open. They're for reading: SQL can reach the
  tables beside them, so `inspect` and `execute` (`/sql` in the chat, the maintenance endpoints) run
  only in a schema of its own, where their role reaches no other schema.
- **The layout before tenants** (no `tenant` column) migrates in place when a store opens it, in one
  transaction under a lock: its rows become the tenant `""`, keys are rebuilt to lead with it, and
  nothing is renumbered.
- **SQLite and memory stay one tenant per store,** a file per org: a file already moves and deletes
  whole, and has a single writer, the org's.

## One process at a time

A store's epoch fences an owner another has opened the store over: its writes are refused. A deploy
runs two processes for a while, though: the new one starts while the old one still serves its
browsers' sockets (Cloud Run keeps a retired revision running while a socket stays open), and every
write those browsers send is refused. `lease(pool, options)` (`sql/postgres/lease.ts`) keeps them
apart: a row in `runtime_lease`, renewed every third of its time (15 s by default), taken before a
process opens its stores and let go when it stops.

- **The next process waits,** and marks the lease wanted. The holder hears it as it renews (`asked`)
  and hands over: it stops listening (its sockets close; browsers reconnect, to the new process),
  lets running work finish, and lets go. `serve` (`pairz/web/node`) does all of it.
- **Only a deploy at least as new asks** (`revision`, a number each deploy raises: Cloud Run's
  `app-00015-8bs` is 15). The platform may restart the old revision's process while traffic moves;
  that one waits without asking for it back.
- **A script that writes while the app runs** (a data load) takes it with a revision above any
  deploy's (`Number.MAX_SAFE_INTEGER`): the app hands over, waits, and takes it back after.
- **A holder that can't renew in time has lost it** (`lost`), and stops rather than write beside
  another.
- **A database a release before 1.0 used** keeps the lease under the table's old name, renewed there
  by the old process during the deploy: the new one takes it there first, then moves the table, once
  held, leaving a view under the old name for older processes (`sql/postgres/legacy.ts`).

## Blobs in GCS

`gcsBlobs({ bucket, prefix?, token?, timeout?, fetch? })` (`pairz/blobs/gcs`) keeps each blob as the
object `<prefix>/<id>` in a Google Cloud Storage bucket, with its content type, through GCS's JSON
API (fetch alone, no SDK).

- **Written once:** an upload asks GCS to create the object only if it isn't there
  (`ifGenerationMatch=0`). An id is its content's hash, so when GCS answers 412 the content is there
  already, and the put succeeds. Nothing is ever overwritten or deleted.
- **Read:** a blob that isn't there is `null` (404); any other refusal throws, with its `status`.
- **Signed in** as the service account of the instance it runs on (Cloud Run, Compute Engine): the
  metadata server's token, kept until a minute before it expires, one request for a new one at a
  time however many wait. The account needs `storage.objects.create` and `storage.objects.get` on
  the bucket (Storage Object Creator and Viewer). Elsewhere, `token()` gives a token per request:
  `googleToken()` from `pairz/plugins/compute` reads Application Default Credentials.
- **When it breaks:** each try may take `timeout` ms (default 30 s); the network, a timeout, 429 or
  a 5xx is tried twice more, about 200 then 400 ms apart. Other 4xx fail at once.
- **Prefix:** one bucket can hold many runtimes' blobs (`prefix: "org_1/blobs"`). Content dedupes
  within a prefix: give each org its own to keep them apart, as the Postgres store does.

```ts
import { gcsBlobs } from "pairz/blobs/gcs";

const runtime = await createRuntime({
  store,
  plugins,
  blobs: gcsBlobs({ bucket: "acme-pairz", prefix: `orgs/${org}/blobs` }),
});
```

## MongoDB compatibility

The semantics are MongoDB's, and the same in every store. `stores/tests/store.test.ts` holds each
store to them two ways: "answers like MongoDB" checks MongoDB's own answers for the cases below, and
the conformance tests check every store against the reference on a wider set of queries, pages and
updates.

Processor `where` filters follow the same semantics. The owner evaluates them in JavaScript with the
reference (`runtime/mongo.ts`) on each event's `data` as it commits, with no query to any store, and
refuses at start a filter it can't evaluate.

### Collection methods

All stores support:

- **Writes:** `insertOne`, `insertMany`, `updateOne` and `updateMany` (with `upsert`), `replaceOne`
  (with `upsert`), `deleteOne`, `deleteMany`.
- **Reads:** `find` with filter, `sort`, `limit` and `skip` (also as cursor methods, and `toArray`),
  `findOne`, `countDocuments`.
- **`aggregate`** with a pipeline of `$match`, one `$group`, then `$sort`, `$skip`, `$limit`. A
  group key (`_id`) is null, a field (`"$tags.agent"`), `$substr` of one (`["$at", 0, 10]`: the
  day), or an object of them; accumulators are `$sum` (of a field's numbers, or a number per
  document), `$count`, `$avg`, `$min` and `$max` (numbers below strings, as MongoDB orders them).
  SQL stores run the match and the group as one `GROUP BY`: only the groups come back.
- **Indexes** declared on a collection (`indexes: [["at"], ["tags.tenant", "at"]]`), on fields its
  schema types as scalars (strings, numbers, booleans), so they never hold arrays: filters on them
  (equality, `$in`, comparisons with a value of the field's type) use the index, in reads, updates
  and deletes alike, and so do sorts on them (missing first, as MongoDB orders them). An array field
  (`to: ["ana"]`) can't be indexed: find by a scalar beside it. SQL stores make them as partial
  indexes, one collection each, as the store opens: a release that declares one makes it over the
  documents already there on its first start, reading the table once (Postgres holds its writes
  meanwhile). They drop ones no longer declared (Postgres: from a schema of its own; tenants sharing
  one may run another version of the app). SQLite keeps the statistics its planner needs to prefer
  them to the primary key: gathered at open when missing, and again each time the table about
  doubles; Postgres gathers its own. Until it has (a new table, or a tenant that grew fast since),
  its planner may read and sort more rows than an index would.
- **`writeConcern: { w: 0 }`** on updates, replaces and deletes: in a transaction the write goes
  with the commit, unacknowledged.

Not supported: projection, other `aggregate` stages and operators, `distinct`, `findOneAnd…`,
`bulkWrite`, `estimatedDocumentCount`, `watch` (Processors and the event feed do this job).

### Filters

All stores support:

- **Operators:** `$eq` (or a plain value), `$ne`, `$gt`, `$gte`, `$lt`, `$lte`, `$in`, `$nin`,
  `$exists`, `$not`, `$and`, `$or`, `$nor`, and `$regex` with `$options` (see
  [Text patterns](#text-patterns)).
- **Paths:** dot paths into objects and arrays (`"o.k"`, `"tags.0"`).
- **`_id`** equal to a string, or `$in` strings, looks up the primary key wherever it is in the
  filter: beside a rule's (a person's reads come as `{ $and: [filter, rule] }`), or in an `$or`.
- **`$in` lists** of one scalar type go to SQL as one parameter (a JSON array: SQLite `json_each`,
  Postgres `jsonb_array_elements`), so a statement is the same whatever their length; `null` and
  objects in them go one by one. On an indexed field the index serves them.

With MongoDB's semantics:

- **Equality** is type-strict (`1` isn't `"1"`), and also matches an element of an array.
- **null** matches null and a missing field; `$ne: null` means "present and not null".
- **Comparisons** only match values of the operand's type: numbers with numbers, strings with
  strings. Null and missing fields never compare with them.
- **Arrays** match a comparison when one of their elements does. Each condition may be met by a
  different element: `{ scores: { $gt: 4, $lt: 5 } }` matches `[3, 9]`, as in MongoDB.
- **`$gte: null`** and **`$lte: null`** match null and missing; `$gt: null` and `$lt: null` match
  nothing.

Not supported: `$elemMatch` (but with one of `$in`, `$nin`, `$eq` or `$ne`, on scalars), `$all`,
`$size`, `$type`, `$mod`, `$expr`, `$text`, `$where`, geospatial and bitwise operators. A filter
using one fails in every store.

### Text patterns

`{ name: { $regex: "^jo", $options: "i" } }` matches a string with the pattern somewhere in it (`^`
and `$` anchor it), and an array when one of its strings does. Numbers, objects, null and missing
fields don't match; `$not` turns it around, so they do. The pattern is a string: a `RegExp` object
doesn't survive the trip as JSON, and is refused.

Every store answers alike, because a pattern is the part of JavaScript's regular expressions they
all read the same way, with JavaScript's `u` flag (by code point):

- characters and escapes (`\.`, `\t`, `\n`, `\x41`, `\u00e9`, `\u{1F600}`), `.`, classes (`[a-z]`,
  `[^0-9]`, `\d`, `\w`, `\s` and `\D`, `\W`, `\S`, with JavaScript's meanings: `\d` is `[0-9]`, `\w`
  is ASCII), `^` and `$`, groups (`(…)`, `(?:…)`), `|`, and the quantifiers `*`, `+`, `?`, `{n}`,
  `{n,}`, `{n,m}` (lazy or not);
- options: `i` ignores case as JavaScript's `ui` flags fold it (`joão` matches `JOÃO`; `ß` isn't
  `ss`); `s` lets `.` match line breaks (`\n`, `\r`, U+2028, U+2029), which it doesn't otherwise.

Refused, as `invalid`, with a message that says why: backreferences, lookarounds, named groups, word
boundaries (`\b`), Unicode property escapes, an empty class (`[]`, `[^]`), any other escape or
option, a pattern over 512 characters, a quantifier over 255, and one that makes over 2,000 states.

A pattern is parsed once into the code points each part stands for, with case folded there. The
memory store, the owner's cache and Processor filters match it with a small automaton that reads
each character once, never backtracking (`runtime/pattern.ts`): a value takes at most its length
times the pattern's states. SQLite calls the same matcher, a function each connection registers
(`node:sqlite` can). PostgreSQL gets the pattern written in its own syntax, every class spelled out
as code points, and matches it with `~` on the text in the `C` collation: what the database's locale
says about case or letters never comes into it, so PGlite and a server answer alike.

- **No index serves a pattern:** it's matched on every document the rest of the filter leaves. On a
  large collection, narrow it first with an indexed field (`{ in: space, name: { $regex } }`).
- **`bun:sqlite` registers no functions,** nor may a database given with `open`. There the SQL reads
  with the rest of the filter, sorted, and the store matches the pattern and pages in JavaScript:
  the same answers, more rows read. Counts and groups do the same.
- **A value kept as a blob** (a string over 16 KiB) is a reference in the document, not text:
  patterns don't match it.
- **Who may send one:** whoever may send a filter. Plugin code, rules and Processor `where`; and
  from outside, REST filters and the browser's direct reads, within what the rules let them read.
  Matching is linear, so no pattern makes a value cost more than its length times 2,000 steps
  (PostgreSQL's engine backtracks only for backreferences, which are refused). Text meant literally,
  such as what someone typed in a search box, is escaped first: `RegExp.escape(text)` where the
  runtime has it (Node 24, Deno 2.9), else `text.replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&")`.
- **Accents:** a pattern ignores case, never accents (`joao` doesn't match `João`). For a search
  that ignores both, as MySQL's `LIKE` does under a `_ci` collation, keep a folded copy of the field
  beside it, written by the Action that writes the field, and search that:

  ```ts
  const fold = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

  await items.insertOne({ name, folded: fold(name) }); // and $set both when it changes
  const found = await items.find({ folded: { $regex: RegExp.escape(fold(query)) } });
  ```

  Index the folded copy to find exact names by it (`{ folded: fold(name) }`), and sort by it for an
  order that ignores case and accents.

### Sorting

- **Order across types** is MongoDB's: null and missing first (as equals), then numbers, strings,
  objects, arrays, booleans.
- **Within a type:** numbers by value, strings by code point, `false` before `true`.
- **Ties** keep insertion order in every store. MongoDB leaves ties unordered, so this only makes
  results deterministic.

### Updates

All stores support:

- `$set`, `$unset`, `$inc`, `$mul`, `$min`, `$max`, `$push` and `$addToSet` (each with `$each`),
  `$pull` (with a value or a condition);
- `$setOnInsert`, applied only when an upsert makes the document;
- replacement documents;
- upserts, which start from the filter's equality fields.

`$min` and `$max` compare as sorting does (numbers with numbers, strings by their order, across
types by type). `$mul` turns a missing field into 0, and refuses one that isn't a number.

How each store runs them:

|                                                                                                                       | memory     | sqlite                                               | postgres                                             |
| --------------------------------------------------------------------------------------------------------------------- | ---------- | ---------------------------------------------------- | ---------------------------------------------------- |
| Top-level fields: `$set`, `$unset`, `$inc`, `$push`; `$addToSet` and `$pull` with a plain value                       | JavaScript | Read, apply in JavaScript, write, in its transaction | One SQL statement                                    |
| Nested paths; `$pull` with a condition; `$addToSet` with an object or `$each`; `$mul`, `$min`, `$max`, `$setOnInsert` | JavaScript | Same                                                 | Read, apply in JavaScript, write, in its transaction |

Not supported, and refused: `$rename`, `$currentDate`, `$pop`, `$pullAll`, the `$push` modifiers
other than `$each`, the positional `$`, `arrayFilters`.

### Known differences

- **Equality with a whole embedded document:** key order matters in memory and SQLite, as in
  MongoDB. It doesn't in PostgreSQL, whose `jsonb` doesn't keep key order. The owner doesn't cache
  these queries.
- **Sorting by objects or arrays:** they keep insertion order among themselves. MongoDB compares
  objects field by field, and sorts arrays by their smallest element (largest, descending).
- **Comparison operands** are numbers, strings or null. Dates are ISO strings, so they compare as
  strings. Booleans, objects and arrays as operands fail.
- **Values are JSON:** numbers are doubles, with no int, long or decimal; `_id` is always a string.
- **Strings beyond U+FFFF** sort by UTF-16 code unit in memory and by code point in SQL. The orders
  differ only against characters from U+E000 to U+FFFF.

## Vectors

A collection declares its vector fields: `defineCollection({ schema, vectors: ["embedding"] })`.
They are written like any field (`insertOne({ text, embedding })`, `$set`, `$unset`, a replacement)
and kept as the store's vectors, never in the document, so reads, the owner's cache and prompts
don't carry them. A deleted document takes its vectors with it.

`collection.nearest(vector, { filter, limit, field })` returns the documents matching `filter` whose
vector is nearest, best first, each with its cosine similarity as `_score`; ties keep insertion
order, and vectors of another length don't take part.

|           | memory            | sqlite                            | postgres                                                                             |
| --------- | ----------------- | --------------------------------- | ------------------------------------------------------------------------------------ |
| Stored as | JavaScript arrays | JSON text                         | pgvector's `vector` (PGlite loads it; a server needs it installed), else `jsonb`     |
| `nearest` | JavaScript        | filter in SQL, rank in JavaScript | filter and rank in one SQL statement (`<=>`), or rank in JavaScript without pgvector |

## Commits

Each owner commit is one store transaction. Some go in as one statement:

- **Postgres:** writes and events go in as one fenced statement when no write depends on another's
  effect. Each collection must get either inserts, or one update, replace or delete; each edge, one
  link or unlink.
- **In a transaction:** inserts are held back and go in with the transaction's next statement, or
  with its commit.

A chat turn is three statements; an agent asking another agent, six (`deno task bench`).
