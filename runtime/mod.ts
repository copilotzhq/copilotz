/** Registry names for this app. `pairz gen` augments this interface in pairz-env.d.ts. */
export interface AppNames {}
/** Document types by plugin and collection, contributed by generated assemblies. */
export interface AppDocuments {}
export type { AppName, LocalQuery, ViewName } from "./names.ts";
export * from "./define.ts";
export { createRuntime, type Runtime } from "./runtime.ts";
export { type Runtimes, runtimes } from "./runtimes.ts";
export {
  type Bytes,
  createOwner,
  type Feed,
  type Lost,
  type Owner,
  type Stats,
  type Transport,
} from "./owner.ts";
export { createExecutor, type Executor } from "./executor.ts";
export {
  type Client,
  type ClientCollection,
  type ClientLink,
  type ClientOptions,
  connect,
  type Known,
  type RemoteOptions,
  type Watcher,
} from "./client.ts";
export {
  type BrowserLimits,
  CONTACT_READ,
  type ContactsPool,
  contactsPool,
  LISTENER,
} from "./browsers.ts";
export type { Observation, Observed, ObserveOptions, Output } from "./observe.ts";
export type {
  Collection,
  Cursor,
  DeleteResult,
  Unacknowledged,
  UpdateResult,
  WithId,
  WriteOptions,
} from "./collection.ts";
export type {
  Actor,
  Doc,
  Edge,
  Event,
  Executed,
  Inspected,
  Projection,
  Row,
  Store,
} from "./store.ts";
export { type Maintenance, MAINTENANCE_SQL, redacted, type Written } from "./maintain.ts";
export {
  allows,
  grant,
  inScope,
  onBehalf,
  personOf,
  principalOf,
  type Scope,
  whereOf,
} from "./actor.ts";
export { clientAddress, loopbackAddress, setClientAddress } from "./address.ts";
export { bodyOf, jsonOf } from "./body.ts";
export { cookieSafe, type CookieSettings } from "./cookies.ts";
export {
  FRONTS,
  hostMatches,
  type HostsSettings,
  loopback,
  nearby,
  ownHost,
  vouched,
} from "./site.ts";
export { keyOf, linksOf, type LinksSettings, secretsOf, signLink, verifyLink } from "./links.ts";
export {
  type Caller,
  callerFrom,
  callerOf,
  callerProblem,
  type CallerSettings,
  countedOf,
  exemptProblem,
  type Network,
  networksOf,
  privateAddress,
  SCALE,
  scaleOf,
  UNVOUCHED,
} from "./caller.ts";
export {
  contacts,
  failure,
  type FailureOptions,
  forbidden,
  inPerson,
  invalid,
  isPublic,
  people,
  peopleOrContacts,
  publicCallers,
} from "./errors.ts";
export type { Accumulator, Expr, Pipeline, Stage } from "./aggregate.ts";
export {
  type Attributes,
  BUCKETS,
  type Counter,
  createMetrics,
  type Exporter,
  type Gauge,
  type Histogram,
  type Metric,
  type Metrics,
  noMetrics,
  type Point,
  type Snapshot,
} from "./metrics.ts";
export {
  type Clock,
  manualClock,
  type Scheduled,
  type ScheduleDef,
  type ScheduleOptions,
  type SchedulePatch,
  systemClock,
  type Timer,
  TIMERS,
  type When,
} from "./schedules.ts";
export { type BlobRef, type Blobs, checkBlobId } from "./blobs.ts";
/** A JSON Schema check, as the runtime runs them: throws `invalid` with where it failed. */
export { compile as validator } from "./registry.ts";
