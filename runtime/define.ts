/**
 * What a plugin declares. Everything here is plain data; the runtime gives it
 * meaning only as primitives. It never knows what a plugin is for.
 */
import type { AppDocument, AppName, LocalQuery, ViewName } from "./names.ts";
import type { FromSchema, JSONSchema } from "json-schema-to-ts";
import { emptyInput } from "./action-input.ts";
import { missingCollectionSchema } from "./collection.ts";
import type { Pipeline } from "./aggregate.ts";
import type { Metrics } from "./metrics.ts";
import type { Scheduled, ScheduleDef, ScheduleOptions, SchedulePatch } from "./schedules.ts";
import type {
  Collection,
  DeleteResult,
  NearestOptions,
  UpdateResult,
  WithId,
} from "./collection.ts";
import type { Actor, Edge, Event, Filter, FindOptions, Update } from "./store.ts";
import type { Owner } from "./owner.ts";

/** The TypeScript type a JSON Schema describes. Deferred so generics stay cheap. */
export type Infer<S> = S extends JSONSchema ? FromSchema<S> : never;
export type { JSONSchema };

/**
 * A named kind of declaration (agents, tools, …) mapped by name. Opaque to the
 * runtime. A later plugin patches an earlier one's entries: objects merge field
 * by field, `null` removes, anything else replaces.
 */
export type Resources = Record<string, Record<string, unknown>>;
/** Implementations of a port (llm, …) mapped by name; a later plugin's replaces. Opaque to the runtime. */
export type Adapters = Record<string, Record<string, unknown>>;

export type Graph = {
  link(from: string, type: string, to: string, data?: Record<string, unknown>): Promise<void>;
  unlink(from: string, type: string, to: string): Promise<void>;
  edges(query: { from?: string; type?: string; to?: string }): Promise<Edge[]>;
};

/**
 * Multi-operation atomic work, like MongoDB's `session.withTransaction`.
 * Inserts, links, unlinks, emits and writes with `{ writeConcern: { w: 0 } }`
 * are sent with the next op or the commit, so an error from one surfaces
 * there (it still aborts the whole transaction). Work made only of them is
 * one call, which a store may run as a single statement.
 *
 * An op that fails, a write the rules refuse included, ends the transaction:
 * it rolls back, and its later ops fail ("The transaction is closed."), even
 * when the error is caught. It holds the store's writer, so keep slow work out
 * of it: one whose code sends no op for 5 seconds after its last answer rolls
 * back too. An op that is slow itself, or waits for the writer, doesn't count.
 *
 * Another plugin's Action joins it through `call`, when it's `atomic`.
 */
export type TransactionScope = {
  db: {
    collection<
      T = unknown,
      C extends AppName<"collections"> = AppName<"collections">,
    >(name: C): Collection<AppDocument<C, T>, C>;
  };
  graph: Omit<Graph, "edges">;
  emit(type: string, data?: Record<string, unknown>, options?: { id?: string }): void;
  /** Sets a timer with the transaction's writes, and returns its id (see `Context.schedule`). */
  schedule(action: string, input: unknown, when: ScheduleOptions): string;
  /** Removes a timer with the transaction's writes. */
  unschedule(id: string): void;
  /**
   * Calls an atomic Action (`atomic: true` or `transaction: true`), this plugin's or another's, in
   * this transaction: its reads see the transaction's writes, and what it
   * writes, emits and schedules commits with them, or rolls back with them.
   * Checked as `ctx.call` is, as this code's actor: its `allow` and its
   * input; one that isn't atomic, or isn't there, is refused before any of
   * it runs, and that ends nothing. Once it runs, its failure ends the
   * transaction, as a failed op does. A recorded one's `action.started` and
   * `action.completed` commit with it too, so a retry after a rollback runs
   * it again, and one after a commit answers from the record. Its id is named
   * as `ctx.call`'s is. Calls run one at a time, in the order they're made.
   */
  call<R = unknown>(action: AppName<"actions">, input?: unknown): Promise<R>;
};

export type Context = {
  /** MongoDB-style collections. Each write commits on its own. */
  db: {
    collection<
      T = unknown,
      C extends AppName<"collections"> = AppName<"collections">,
    >(name: C): Collection<AppDocument<C, T>, C>;
  };
  graph: Graph;
  /** Commits an event. Inside `transaction`, events commit with the writes. */
  emit(type: string, data?: Record<string, unknown>, options?: { id?: string }): Promise<void>;
  transaction<R>(work: (tx: TransactionScope) => Promise<R>): Promise<R>;
  /** Live, non-durable frames for subscribers (for example tokens being generated). */
  stream(channel: string): { write(data: unknown): void };
  /**
   * Calls an Action, this plugin's or another's, as this code's actor: checked
   * as an outside call is (its `allow`, its input). A recorded call is kept
   * under an id naming its caller (this call, or this Processor and its
   * event), the Action, how many calls of it with the same input the caller
   * made before, and the input's hash: `<caller>.<action>#<n>.<inputHash>`.
   * On a retry (`retry`), one that completed answers its recorded result
   * without running again, and one that didn't runs. Calls of other Actions
   * or inputs don't move it; identical ones are matched in the order they're
   * made, so the same call made twice is two calls. One a synchronous `allow`
   * refuses takes no number; one an asynchronous `allow` refuses keeps the
   * number it took before waiting.
   */
  call<R = unknown>(action: AppName<"actions">, input?: unknown): Promise<R>;
  /**
   * This context, with the calls and timers it starts named apart, under
   * `key`. A retry finds a call by what it is, not where it's made, so a
   * branch is needed only to keep identical calls apart when concurrent work
   * may make them in another order (each of a step's tool calls). Writes
   * still answer to the same cause.
   */
  branch(key: string): Context;
  /**
   * Has time call an Action with `input`: once (`at`), by a cron expression
   * (`cron`, in a `timezone`), or every so long (`every`: "15m", 60000…).
   * Returns the timer's id; scheduling an id again replaces its timer. Each
   * time it comes due, the call has an id of its own (`<timer>@<time>`), and a
   * failed one is tried again (`retries`, 2) after 10 s, 30 s, 90 s…
   */
  schedule(action: string, input: unknown, when: ScheduleOptions): Promise<string>;
  /** Removes a timer; false when there was none. */
  unschedule(id: string): Promise<boolean>;
  /**
   * Stops work that's running: an Action call by id (one a client or a timer
   * started), or what a Processor is doing for a key. It ends as failed with
   * code `cancelled`, and a stopped delivery isn't retried. False when nothing
   * was running.
   */
  cancel(target: { call: string } | { processor: string; key: string }): Promise<boolean>;
  /**
   * Ends an actor's browsers, when who they were ends (signed out, erased):
   * each connection closes, and comes back only with a new ticket. How many
   * it ended. A key of a person's (`actor.key`) is ended apart from them.
   *
   * Like `cancel`, it checks nothing of who asks: plugins are trusted code,
   * and it's theirs to call only once who the actor was has ended (a sign-out,
   * an erasure the rules allowed). It reaches only this runtime's browsers:
   * with many orgs behind a directory, each org's runtime has its own owner, so one org's
   * code never ends another org's browsers.
   */
  disconnect(actor: Actor): Promise<number>;
  /** Renders `item` through the View registered under a name (see Views). */
  render: Render;
  /** What `work` works out from reads (see `ReadContext.kept`): here, worked out each time. */
  kept: ReadContext["kept"];
  /**
   * Appends a document to a records collection, and returns its `_id`. It
   * goes with this job's next write, or when the job ends (even failing), so
   * it costs no round trip of its own and is kept whatever the job does next.
   */
  record(collection: string, doc: Record<string, unknown>): string;
  /** Counters, histograms and gauges (see runtime/metrics.ts); they do nothing unless configured. */
  metrics: Metrics;
  /**
   * Calls to outside services (Meta, Stripe, Google…): the platform's `fetch`
   * unless `createRuntime({ fetch })` replaced it, as tests do with a fake.
   */
  fetch: typeof fetch;
  resources: Resources;
  adapters: Adapters;
  /**
   * What the app's plugins declare, as `runtime.describe()` says it: its
   * collections (with their schemas), Actions and Views, by name, and its
   * resources. Whether another plugin's Action is there before an optional
   * call, which a plugin that doesn't `require` it can't know:
   * `if (ctx.describe().actions["register.clear"]) await ctx.call("register.clear", {})`.
   */
  describe(): Description;
  /** Workers of the kinds plugins declare (a computer…), sent jobs by kind and id. */
  workers: Workers;
  /**
   * Who this runs for: the actor of the outside call, the event or the timer
   * that started it, carried into everything it causes. None: the system.
   */
  actor?: Actor;
  /**
   * Where this work is: its actor's `in` (a space, to the access plugin), as
   * the way in said it, carried into everything it causes. None: nowhere in
   * particular (the system's work, an app without spaces).
   */
  in?: string;
  /**
   * This context acting as someone else: a person (a webhook mapping a number
   * to its person), the system (no argument), which no rule restricts, or a
   * named grant of the system's (`grant("hand-over")`). Trusted code only;
   * what it does records the actor it acts as, `via` its own, and stays where
   * the work is (`in`) unless `actor` says where (`in`, or `in: undefined` for
   * nowhere).
   */
  as(actor?: Actor): Context;
  /** The event a Processor is handling. */
  event?: Event;
  /**
   * When time called this Action (see `schedule`): its timer, and the time
   * this occurrence was due, which a retry keeps. Absent for other callers.
   */
  scheduled?: Scheduled;
  /** This call or delivery ran before: some of its work may already be committed. */
  retry: boolean;
  signal: AbortSignal;
};

/** What a query (and, read-only, anything rendering) can reach: reads, never writes. */
export type ReadContext = {
  db: {
    collection<
      T = unknown,
      C extends AppName<"collections"> = AppName<"collections">,
    >(name: C): ReadCollection<AppDocument<C, T>, C>;
  };
  /** What the app's plugins declare (as `Context.describe`): its Actions' inputs, its Views. */
  describe(): Description;
  graph: Pick<Graph, "edges">;
  render: Render;
  /** Records what a read used (an embedding's tokens…): the only write a read makes. */
  record: Context["record"];
  metrics: Metrics;
  /** Calls to outside services: the platform's `fetch`, or the one `createRuntime({ fetch })` gave. */
  fetch: typeof fetch;
  resources: Resources;
  /** Ports a read may use, such as an embedder; the store stays read-only. */
  adapters: Adapters;
  /** Who is reading; what they don't reach, the rules keep out already. */
  actor?: Actor;
  /** Where the reading is: its actor's `in`. */
  in?: string;
  /**
   * What `work` works out from reads, kept until a commit changes something
   * it read: asked again by `key` meanwhile, it answers at once. For what a
   * rule works out on every op from data that changes rarely (who reaches
   * what). Only the owner keeps it, for its rules (`guard`, `labels`); work
   * that reads through any other context just runs. `key` names everything
   * the result depends on besides what it reads.
   */
  kept<T>(key: string, work: (ctx: ReadContext) => Promise<T>): Promise<T>;
  /**
   * Calls an unrecorded Action (`record: false`), another plugin's or this
   * one's, with a read-only context: it reads, and records what it used,
   * but anything it writes fails. How a query or View uses what another
   * plugin does (an embedding) without importing its code.
   */
  call<R = unknown>(action: AppName<"actions">, input?: unknown): Promise<R>;
};

/**
 * What a runtime's plugins declare: for hosts (help, forms, defaults), and
 * for plugin code asking whether another plugin's Action or collection is
 * there (`ctx.describe()`).
 */
export type Description = {
  /** Every collection, by name, with its schema (the runtime's own `sys.` ones aside). */
  collections: Record<string, { schema: unknown }>;
  /** `record: false`: unrecorded, so nothing of its calls is in the log (a sign-in's). */
  actions: Record<string, { description?: string; input?: unknown; record?: false }>;
  /** The names of the Views plugins register. */
  views: string[];
  resources: Resources;
};

/** What a plugin's startup check reaches: the merged configuration, and unrecorded Actions to ask. */
export type Merged = {
  resources: Resources;
  adapters: Adapters;
  /** The names of every plugin's Views: whether one a declaration needs is there. */
  views: readonly string[];
  /** Every plugin's Actions, by name: whether one a declaration names is there. */
  actions: Readonly<Record<string, ActionDef>>;
  /** Calls an unrecorded Action, as a read does (another plugin's check: `models.check`). */
  call<R = unknown>(action: AppName<"actions">, input?: unknown): Promise<R>;
};

/**
 * Views present data. A plugin registers each under a name, which says what
 * it shows: a collection's name, `tool:<name>`, a named datum; a place
 * prefixes it where the same thing is shown in several (`llm.message`,
 * `web.message`). The runtime gives names no meaning; for a name, the last
 * plugin's View wins.
 */
export type Views = Record<string, ViewDef>;

/** A View: an item in, what it presents out. Its context says what showing another View returns. */
// deno-lint-ignore no-explicit-any
export type ViewDef = (item: any, ctx: ViewContext<any>) => unknown;

/**
 * Who looks: a View renders relative to it (your own messages, your bubbles).
 * `name` is who they are (a person's id); `label` what they're shown as, when
 * it isn't that (a person's own name); `email`, where the host knows it, the
 * address they signed in with (what shows them when they have no name).
 */
export type Viewer = { name: string; kind?: string; label?: string; email?: string };

export type RenderOptions = { viewer?: Viewer; hints?: Record<string, unknown> };

/** Renders through the View with this name; undefined when there is none. */
export type Render = (
  name: string,
  item: unknown,
  options?: RenderOptions,
) => Promise<unknown>;

/**
 * A read inside a View: it returns at once. While `loading`, the runtime
 * waits for it and runs the View again, until a pass reads nothing new.
 */
export type Read<T> =
  | { status: "loading"; value?: undefined }
  | { status: "ready"; value: T };

/** A collection's reads inside a View: the same reads, answered as `Read`s. */
export type ViewCollection<T, C extends string = AppName<"collections">> = {
  find(filter?: Filter, options?: FindOptions): Read<WithId<T>[]>;
  findOne(filter?: Filter, options?: FindOptions): Read<WithId<T> | null>;
  countDocuments(filter?: Filter): Read<number>;
  aggregate<R = Record<string, unknown>>(pipeline: Pipeline): Read<R[]>;
  nearest(vector: number[], options?: NearestOptions): Read<(WithId<T> & { _score: number })[]>;
  query<R = unknown>(name: LocalQuery<C>, params?: unknown): Read<R>;
  /**
   * From a handler (a click, a form's submit), a write of the viewer's own,
   * as REST and the socket write: under the rules (a rule must speak for the
   * collection's writes), checked against its schema, recorded as theirs.
   * `update` is an update document (`$set`, `$inc`…), or the fields to set.
   * A View never writes while it renders, nor when it's rendered once.
   */
  insertOne(doc: T & { _id?: string }): Promise<{ acknowledged: true; insertedId: string }>;
  updateOne(
    filter: Filter,
    update: Update | Partial<T>,
    options?: { upsert?: boolean },
  ): Promise<UpdateResult>;
  replaceOne(filter: Filter, doc: T, options?: { upsert?: boolean }): Promise<UpdateResult>;
  deleteOne(filter: Filter): Promise<DeleteResult>;
};

/** What a View gets. `Shown` is what showing another View returns (text, an element). */
export type ViewContext<Shown = unknown> = {
  db: {
    collection<
      T = unknown,
      C extends AppName<"collections"> = AppName<"collections">,
    >(name: C): ViewCollection<AppDocument<C, T>, C>;
  };
  resources: Resources;
  /** What the app's plugins declare (as `Context.describe`); a View the runtime runs has it. */
  describe?(): Description;
  /** The name of the View being rendered. */
  name: string;
  viewer?: Viewer;
  /** Who it renders as; what they don't reach, the rules keep out already. */
  actor?: Actor;
  /** Where it's shown: its actor's `in`. */
  in?: string;
  /** What the caller asked for (`mode`: a density, …). Open-ended. */
  hints: Record<string, unknown>;
  /**
   * Renders `item` through the View named `name`, and exactly that one;
   * undefined when there is none. Observed, the shown View is a part of its own: it runs
   * again on its own when what it read changes (see `Owner.observe`).
   */
  show(name: ViewName, item: unknown, hints?: Record<string, unknown>): Shown;
  /**
   * Calls an Action, from a handler in what the View returns (a key, a
   * click). A View being observed can; one rendered once has no handlers.
   */
  call<R = unknown>(action: AppName<"actions">, input?: unknown): Promise<R>;
  /** Commits an event, from a handler, as `call` does: for Processors to react to. */
  emit(type: string, data?: Record<string, unknown>): Promise<void>;
};

/** A collection's reads, with its named queries. */
export type ReadCollection<T, C extends string = AppName<"collections">> = Pick<
  Collection<T, C>,
  "find" | "findOne" | "countDocuments" | "aggregate" | "nearest" | "query"
>;

/** A named read: its collection, its params, and other reads. */
// deno-lint-ignore no-explicit-any
export type QueryFn<T = any> = (
  collection: ReadCollection<T>,
  // deno-lint-ignore no-explicit-any
  params: any,
  ctx: ReadContext,
) => unknown;

/**
 * A named read declared on a collection. Plugin code runs any of them (as
 * whom it acts for, under the rules). From outside (a host acting for a
 * person, a browser), an actor runs only one that lets them (`allow`), as
 * with Actions. A bare function uses the plugin's default allow, or is internal.
 */
// deno-lint-ignore no-explicit-any
export type QueryDef<T = any> = QueryFn<T> | {
  // deno-lint-ignore no-explicit-any
  allow?(actor: Actor, params: any, ctx: AllowContext): boolean | Promise<boolean>;
  /** What it answers, in a line: `GET /api/` and `describe()` list it. */
  description?: string;
  /** Its params' JSON Schema: checked for callers from outside, and listed with it. */
  input?: JSONSchema;
  run: QueryFn<T>;
};

export type CollectionDef = {
  /**
   * What every document keeps to: inserts and replaces are checked against it, and so are
   * updates, as MongoDB's `$jsonSchema` validator checks them (`validationLevel: "strict"`):
   * what they set, unset, count and add, and the documents they leave.
   */
  schema: JSONSchema;
  /** Record `<name>.created/updated/deleted` events for its writes (default true). */
  events?: boolean;
  /**
   * A ledger: documents are appended (`ctx.record`, or inserts), never
   * changed or deleted, and are their own record (no lifecycle events). An
   * `_id` sent again is the record already kept, so sending twice is safe.
   */
  records?: boolean;
  /**
   * `false`: kept in the owner's memory, never in the store. Its writes record
   * no events and are gone when the owner restarts: for state that is only
   * live, like a reply being written. In a transaction its writes apply when
   * the transaction commits, after its other writes, and answer nothing.
   */
  durable?: false;
  /**
   * Indexes, each a list of fields (`[["at"], ["tags.tenant", "at"]]`), for
   * the stores to serve filters on them without reading every document. A
   * field must be a scalar its schema types (string, number, integer or
   * boolean): every write, an update's result too, is checked against it, so
   * it never holds an array.
   */
  indexes?: string[][];
  /**
   * Fields only trusted code reads (tokens, keys, passwords), as dot paths:
   * where secrets go. No event holds them, so the log never does; what an
   * actor's queries and Views read comes without them; and outsiders (REST,
   * the socket) never read, filter by or write them. Actions and Processors
   * acting for them still read them; what they return is theirs to decide.
   * A path names the same field in every document: settings kept as key and
   * value documents keep their secrets in a collection of their own, with
   * `private: ["value"]`.
   */
  private?: string[];
  /** Named reads: `runtime.query("<collection>.<name>", params)`, or `collection.query(name, params)`. */
  queries?: Record<string, QueryDef>;
  /**
   * Fields holding vectors (embeddings). Written like any field, kept as the
   * store's vectors rather than in the document, and searched with
   * `collection.nearest(vector, …)`. A deleted document takes its vectors.
   */
  vectors?: string[];
};

/** The caller and its guarded collection reads, for a permission check before an Action or query. */
export type AllowContext = Pick<ReadContext, "db" | "actor" | "in">;

/** A named operation, its admission rule and the code every caller runs. */
export type ActionDef = {
  /**
   * Who may call it: an actor's call runs only if this says yes, from
   * outside and from code acting for them (`ctx.call` in a tool, a
   * Processor, another Action) alike; for an agent, it must say yes for whom
   * it works for too (`for`). Without it, it's internal: actors can't call
   * it from outside, and code may, as whoever it acts for. Code that goes on
   * where the actor couldn't acts as a grant of the system's (`ctx.as`).
   * A plugin's defaults.allow supplies a missing rule. The check may await
   * reads in the caller's reach before the Action takes its grant.
   */
  allow?(actor: Actor, input: unknown, ctx: AllowContext): boolean | Promise<boolean>;
  /** What it does, for people and tools that list Actions. */
  description?: string;
  input?: JSONSchema;
  /**
   * Record `action.started/completed/failed` events for its calls (default
   * true). An unrecorded one runs inline in its caller's job: no events, no
   * commit of its own, and it may hand back anything (a stream) to a caller
   * in the same process; queries, Views and startup checks may call it too,
   * read-only.
   */
  record?: boolean;
  /**
   * Fields its calls are recorded without, as dot paths (as a collection's
   * `private`), in its input and its result alike: personal data
   * (`["buyer", "passengers"]`) stays out of the log. A call's id still
   * hashes the whole input, so a retry with the same input finds the call,
   * and a changed one is a new call. A result that had any is kept whole
   * apart (`sys.results`, no events), so a retry answers with all of it.
   */
  private?: string[];
  /**
   * Safe inside another's transaction: it does only what commits with it
   * (`db`, `graph`, `emit`, `schedule`, `unschedule`, its own `transaction`,
   * and calls of other atomic Actions), so a transaction's `tx.call` runs it
   * there (see `TransactionScope.call`). Called so, its `ctx.transaction`
   * joins the one it's in, and `ctx.stream`, `ctx.fetch`, `ctx.workers`,
   * `ctx.cancel` and `ctx.disconnect` throw. Called any other way, it runs as
   * any Action does.
   */
  atomic?: boolean;
  /** Run as this named system grant after checking the caller. Writes record the grant via the caller. */
  as?: string;
  /** Run in one transaction, joining the caller's when it already holds one. */
  transaction?: boolean;
  // deno-lint-ignore no-explicit-any
  run(ctx: Context, input: any): unknown;
};

export type ProcessorDef = {
  /** Event types handled, or "*". */
  on: string | string[];
  /** Only events whose data matches this MongoDB filter. The owner skips the rest. */
  where?: Filter;
  /** Events with the same key run in order; different keys run concurrently. */
  key?(event: Event): string;
  /**
   * Run as this named system grant (`{ kind: "system", id }`), on its own
   * authority, rather than as the event's actor: with no `via`, where the
   * event was (`in`). Its writes record the grant, caused by the event. It
   * reads as the grant too; `ctx.as(event.actor)` reads as whoever acted.
   */
  as?: string;
  /**
   * Where it starts when it has no saved position: the log's first event
   * (the default), or `"now"`, its end, saved before anything is delivered.
   * A saved position is never moved: after downtime it gets what it missed.
   */
  start?: "now";
  run(ctx: Context, event: Event): unknown;
};

/**
 * An event a plugin emits, beyond the runtime's own (a collection's changes,
 * an Action's lifecycle): what its data holds. Emitting a type nobody
 * declared fails, so every event is in some plugin's contract. Every event
 * is durable: written in the emitting job's commit, then handled by
 * Processors in jobs of their own.
 */
export type EventDef = {
  description?: string;
  schema: JSONSchema;
  /** Who may emit it from outside (a host, a View's handler); nobody but the system without it. */
  allow?(actor: Actor): boolean;
};

/**
 * A later plugin's addition to a collection another declared: more indexes,
 * for what it reads that collection by (`{ usage: { indexes: [["tags.tenant", "at"]] } }`).
 */
export type CollectionPatch = { indexes: string[][] };

/**
 * A kind of worker a plugin declares: a program that isn't plugin code but
 * does its work (a computer running commands), connecting to the owner over
 * Oxian as executors do. It presents `<kind>:<secret>`. `admit` is an Action
 * (run as the system) that says who it is, `{ id }`, or refuses it (null);
 * `ready` and `gone`, Actions too, hear it connect and leave (`{ id }`).
 * Plugin code sends it jobs by kind and id (`ctx.workers`); it's sent only
 * its `workloads`, and asks the owner for nothing.
 */
export type WorkerKind = {
  admit: string;
  ready?: string;
  gone?: string;
  workloads: string[];
};

/** A job a worker is doing: its output as it comes, and when it's done. */
export type WorkerJob = { output: ReadableStream<Uint8Array>; done: Promise<void> };

/** Workers of the kinds plugins declare, by kind and id (see `WorkerKind`). */
export type Workers = {
  /**
   * Sends one a job: `workload`, with `input` (JSON). Fails with code
   * `offline` when none with that id is connected; the job stops with
   * `signal`, or the work that sent it.
   */
  dispatch(
    kind: string,
    id: string,
    workload: string,
    input?: unknown,
    options?: { signal?: AbortSignal },
  ): Promise<WorkerJob>;
  /** A job whose output is one JSON value: that value. */
  call<R = unknown>(
    kind: string,
    id: string,
    workload: string,
    input?: unknown,
    options?: { signal?: AbortSignal },
  ): Promise<R>;
};

export type Plugin = {
  name: string;
  /** Who may call this plugin's Actions and named queries unless they declare their own allow. */
  defaults?: { allow?: ActionDef["allow"] };
  /**
   * The plugins it builds on, by name: their contracts are what it imports,
   * their Actions, collections and events what it uses. The runtime doesn't
   * start without them.
   */
  requires?: string[];
  /** Its own collections, and indexes it adds to others' (a patch: no schema). */
  collections?: Record<string, CollectionDef | CollectionPatch>;
  actions?: Record<string, ActionDef>;
  /** The events it emits, beyond its collections' changes and its Actions' lifecycle. */
  events?: Record<string, EventDef>;
  processors?: Record<string, ProcessorDef>;
  /** `null` removes an earlier plugin's View. */
  views?: Record<string, ViewDef | null>;
  resources?: Resources;
  adapters?: Adapters;
  /**
   * Actions time calls, by name: by a cron expression (in a timezone) or
   * every so long. Like resources, a later plugin patches an entry (or
   * removes it with `null`), and the owner keeps the timers as declared.
   */
  schedules?: Record<string, ScheduleDef | SchedulePatch | null>;
  /**
   * Checks the configuration it understands once every plugin is merged (an
   * agent's model, a context's View…) and throws what's wrong, so a mistake
   * stops the runtime from starting rather than failing its first call. It
   * may ask other plugins, through their unrecorded Actions (`merged.call`).
   */
  check?(merged: Merged): void | Promise<void>;
  /**
   * Who reaches what (see `Guard`). One plugin, the access plugin, usually
   * declares it; several restrict together.
   */
  guard?: Guard;
  /** What reads reveal, carried to what the same job writes (see `Labels`). */
  labels?: Labels;
  /** Kinds of worker it declares, by name (see `WorkerKind`). */
  workers?: Record<string, WorkerKind>;
  /**
   * Its HTTP, by `URLPattern` pathname (`/hooks/whatsapp/:name`, `/app/*`):
   * what `runtime.fetch` answers with (see `Route`). A later plugin's route
   * replaces an earlier one's of the same pattern; `null` removes it. A key
   * that's a whole `URLPattern` (`https://*-preview.example.com/:path*`) takes every request to
   * the hosts it matches, whatever the path (see runtime/routes.ts).
   */
  routes?: Record<string, Route | null>;
  /**
   * Who a request is, by a credential this plugin knows (see `Who`). The
   * runtime asks each plugin's, in plugin order; the first that answers wins.
   */
  who?: Who;
};

/**
 * A cookie, as `runtime.fetch` keeps it for a plugin (see runtime/cookies.ts):
 * by its plain name, which the runtime turns into the one it goes by
 * (`__Host-<name>` wherever it's Secure, renamed as `resources.cookies` says).
 */
export type Cookies = {
  /** The secret the request carries under this name; undefined for none, or one unfit for a cookie. */
  get(name: string): string | undefined;
  /**
   * Sets it on the route's response: `secret` is 1 to 512 cookie-safe
   * characters (a credential's, long: the plugin's to make so), kept `days`
   * (30 unless said), `SameSite=Lax` unless `strict`.
   */
  set(name: string, secret: string, options?: { days?: number; sameSite?: "lax" | "strict" }): void;
  /** Clears it on the route's response, as it was set (`sameSite` as it was, `lax` unless said). */
  clear(name: string, options?: { sameSite?: "lax" | "strict" }): void;
};

/**
 * A route's WebSocket (`ctx.upgrade`): a browser's `WebSocket`, as far as
 * these go. It opens once the route's response is sent. `bufferedAmount` is
 * what it has still to send: a route relaying from something faster waits
 * for it to fall before sending more.
 */
export type RouteSocket = {
  /** The subprotocol the route chose (`upgrade({ protocol })`), or `""`. */
  readonly protocol: string;
  readonly readyState: number;
  readonly bufferedAmount: number;
  binaryType: "arraybuffer" | "blob";
  onopen: ((event: globalThis.Event) => void) | null;
  onmessage: ((event: MessageEvent) => void) | null;
  onclose: ((event: CloseEvent) => void) | null;
  onerror: ((event: globalThis.Event) => void) | null;
  addEventListener: EventTarget["addEventListener"];
  removeEventListener: EventTarget["removeEventListener"];
  send(data: string | ArrayBuffer | ArrayBufferView): void;
  close(code?: number, reason?: string): void;
};

/** What a route is given beside its request. */
export type RouteContext = {
  /** The runtime, as trusted code: what a route calls runs as the actor it names, or the system. */
  runtime: Owner;
  /** Who the request is, as plugins' `who` say: `{ kind: "anonymous", id: "" }` when none does. */
  actor: Actor;
  /** The pattern's named groups (`:name`) and wildcards (`0`…), as the URL has them (still encoded). */
  params: Record<string, string>;
  /** The request's cookies, and this route's to set and clear on its response. */
  cookies: Cookies;
  /**
   * Takes the request's WebSocket upgrade (a GET with `upgrade: websocket`):
   * its socket, and the response the route answers with, as it is.
   * `protocol` is the one the route speaks of those the request offers
   * (`sec-websocket-protocol`). Whatever listens completes it:
   * `Deno.serve(runtime.fetch)`, or `listen` from `pairz/web/node` (on Node,
   * Bun and Deno). It throws `invalid` (400) for a request that isn't an
   * upgrade, or doesn't offer `protocol`. A route that refuses a socket
   * answers before calling it.
   */
  upgrade(options?: { protocol?: string }): { socket: RouteSocket; response: Response };
};

/**
 * A plugin's HTTP: a plain function from a `Request` to a `Response`. Routes
 * deal with HTTP; the work is an Action's, called with plain data. The
 * request is as the browser sent it, on the site it asked for (the front's
 * host) and under the app's base (`/o/<org>/x` is `/x`). What it throws is
 * answered as an error (`failure`'s code: 400, 401, 403, 404, 429, else 500).
 * A route takes a WebSocket with `ctx.upgrade()`.
 *
 * A route with `crossOrigin: true` checks `Origin` itself and reads no
 * session cookie (`actor` is anonymous, `cookies.get` returns nothing): the
 * runtime's cross-site refusal (`crossSite`) doesn't stand before it, so a
 * protocol route with no cookies (such as MCP's) can answer `Origin`s of its
 * own choice.
 */
export type Route =
  & ((request: Request, ctx: RouteContext) => Response | Promise<Response>)
  & { crossOrigin?: boolean };

/** What `who` is given beside the request. */
export type WhoContext = {
  resources: Resources;
  /** Runs a named query as the system, kept a few seconds per query and params. */
  query<R = unknown>(name: AppName<"queries">, params?: unknown): Promise<R>;
  /** Calls an Action as the system: what a credential's use changes (a key's last use). */
  call<R = unknown>(action: AppName<"actions">, input?: unknown): Promise<R>;
  /** The request's cookies, by their plain names (see `Cookies`). */
  cookies: Pick<Cookies, "get">;
};

/**
 * Who a request is, by a credential its plugin knows (a session's cookie, a
 * key in `Authorization`): the actor it proves, or nothing, for the next
 * plugin's to say. A request with no credential of its own costs nothing
 * here: each plugin reads its credential first, and asks only when there is one.
 */
export type Who = (
  request: Request,
  ctx: WhoContext,
) => Actor | null | undefined | Promise<Actor | null | undefined>;

/**
 * Labels: the owner keeps, for each job an actor's work runs, the labels of
 * what it read (`read`: where a document lives), and hands them to each
 * document the job then inserts or replaces (`write`), which returns it as
 * written (saying what it drew on, say) or refuses it (somewhere not everyone
 * may see what the work could read). Trusted code in an Action going beyond
 * whom it acts for asks too (`elevate`, with the actor it went beyond and
 * that Action's `allow`): true lets it go on; false refuses it, as going
 * beyond what the actor it acts for may do, and a string refuses it as going
 * beyond what the string says, for the refusal's words (`"<action>" goes
 * beyond <it>`). One plugin, the access plugin, declares them.
 */
export type Labels = {
  read(collection: string, docs: Record<string, unknown>[], ctx: ReadContext): string[];
  write(
    actor: Actor,
    collection: string,
    doc: Record<string, unknown>,
    labels: string[],
    ctx: ReadContext,
  ): Record<string, unknown> | Promise<Record<string, unknown>>;
  elevate?(
    actor: Actor,
    allow: ((actor: Actor, input: unknown) => boolean | Promise<boolean>) | undefined,
    ctx: ReadContext,
  ): boolean | string | Promise<boolean | string>;
};

/**
 * A rule: for an actor and an operation on a collection, the filter its
 * documents must match. Reads match it; inserts, and what an update or a
 * replace leaves, must match it; deletes only reach what matches it.
 * `true`: nothing to restrict here (the operation's own filter already keeps
 * to what the actor reaches). `undefined`: the collection has no rule, so code
 * acting for the actor reads and writes it unchecked. Runs in the owner, on
 * every operation an actor's work makes, with read access to everything.
 *
 * Asked about an outsider's own read or write (`direct`: REST, the socket)
 * before it runs, a rule speaks for it (any answer but `undefined`) or not:
 * a collection no rule speaks for never reaches outsiders. A rule may refuse
 * it there (throwing, `forbidden`): a read it won't watch as asked (a
 * contact's that doesn't name what of its own it reads would run again on
 * every change to the collection), or a write that only an Action's logic
 * may make (who's in a space, a session, a key).
 */
/** A write, as a guard is told it. */
export type WriteKind = "insert" | "update" | "replace" | "delete";

export type Guard = (
  actor: Actor,
  operation: {
    collection: string;
    /** Reads, or writes (inserts, updates, replaces and deletes). */
    access: "read" | "write";
    /**
     * For a write, which it is: a rule can let someone create but not delete
     * (`write === "delete" ? refuse : …`).
     */
    write?: WriteKind;
    filter?: Filter;
    /** An outsider's own read or write (REST, the socket), asked before it runs. */
    direct?: true;
  },
  ctx: ReadContext,
) => Filter | true | undefined | Promise<Filter | true | undefined>;

/** Plugins, in order; a theme's bundle is a list of its own, so lists may nest. */
export type Plugins = (Plugin | Plugins)[];

export const definePlugin = (plugin: Plugin): Plugin => plugin;

/**
 * A plugin's guard, by collection: each collection's rule (`{ sale: … }`), and no
 * rule (`undefined`) for any other collection, so other plugins' rules decide
 * those. A large rule goes in a file of its own (`lib/guards/sale.ts`).
 */
export const byCollection = (rules: Record<string, Guard>): Guard => (actor, operation, ctx) =>
  Object.hasOwn(rules, operation.collection)
    ? rules[operation.collection](actor, operation, ctx)
    : undefined;

/** The document type of a type-first collection declaration, for the app's generated names. */
export type DocumentOf<D> = D extends CollectionOptions<infer T> ? DocumentFields<T> : never;

// _id belongs to the runtime. Reads add it, inserts may supply it, even when a
// shared document type includes it. Distribute over unions to keep variant fields.
type DocumentFields<T> = T extends unknown ? "_id" extends keyof T ? Omit<T, "_id"> : T : never;

type CollectionOptions<T> = Omit<CollectionDef, "schema" | "queries"> & {
  queries?: Record<string, QueryDef<T>>;
};

/** A collection whose query documents are typed from its JSON Schema. */
export function defineCollection<const S extends JSONSchema>(
  def: CollectionOptions<WithId<Infer<S>>> & { schema: S },
): CollectionOptions<WithId<Infer<S>>> & { schema: S };
/** Declare a document type for pairz gen to turn into the collection's schema. */
export function defineCollection<T extends object>(
  def: CollectionOptions<T> & { schema?: JSONSchema },
): CollectionOptions<T> & { schema: JSONSchema };
export function defineCollection(def: Omit<CollectionDef, "schema"> & { schema?: JSONSchema }) {
  return def.schema === undefined ? { ...def, schema: missingCollectionSchema } : def;
}

type ActionOptions<I, R> = Omit<ActionDef, "input" | "run" | "allow"> & {
  allow?(actor: Actor, input: NoInfer<I>, ctx: AllowContext): boolean | Promise<boolean>;
  run(ctx: Context, input: I): R | Promise<R>;
};

/** Declare an Action whose JSON Schema types its run and permission check. */
export function defineAction<const S extends JSONSchema, R = unknown>(
  def: ActionOptions<Infer<S>, R> & { input: S },
): ActionDef;
/** Omit input for a parameterless Action, or type run's second parameter for pairz gen. */
export function defineAction<I = Record<string, never>, R = unknown>(
  def: ActionOptions<I, R> & { input?: never },
): ActionDef;
export function defineAction(def: ActionDef): ActionDef {
  return def.input === undefined ? { ...def, input: emptyInput } : def;
}

export const defineProcessor = (def: ProcessorDef): ProcessorDef => def;

export type { Filter, FindOptions };
