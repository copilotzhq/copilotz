/**
 * Previews on the web (see design/cloud-computers.md, "Previews"): the
 * computers plugin's `routes` for what jobs serve, once the app says where
 * (`previews` in the computers resource).
 *
 * - Every request to `<label>.<domain>` on any preview domain (a route for
 *   every host that looks like a preview's), to `<name>.<domain>` on any
 *   publish domain and to a custom domain (a route for every host but the
 *   app's own, which it names: `hosts`; see shared/served.ts) goes to the
 *   preview's computer, over its own connection (no inbound network: a
 *   person's computer or a cloud one alike), as one HTTP exchange with the
 *   port (`computer.http`), streamed both ways. A computer that's asleep is
 *   woken, when the app has a wake hook (`computerWake`: `{ wake, touch }`,
 *   Actions called with `{ computer }`), while the visitor gets a page that
 *   reloads itself until it's up; one off that nothing wakes (a person's
 *   own) says so at once; a port nothing answers on yet says it's
 *   starting. Each request keeps it awake. A WebSocket is relayed too, for
 *   as long as it's open, keeping it awake (`computer.ws`: preview-sockets.ts).
 * - Who opens it: anyone, for `link`. For `members`, a cookie for that host
 *   (`cz_preview`: who, until when, signed with the `key`, for 12 hours).
 *   Without one, the browser goes to the app (`GET <app>/__pairz/
 *   previews/grant?host=&to=`), where a signed-in member of its space is
 *   given a short-lived grant, back on the preview's host
 *   (`/__pairz/grant?g=&to=`), which becomes the cookie. Only paths on
 *   the preview are gone back to (`to`).
 */
import type { Actor, Route, RouteContext, Runtime } from "../../../../runtime/mod.ts";
import { FRONTS, personOf } from "../../../../runtime/mod.ts";
import { schemeOf } from "../actions/preview.ts";
import type { Preview } from "../collections/preview.ts";
import { LABEL, labelUnder } from "../shared/hosts.ts";
import { previewAt, waiting } from "../shared/served.ts";
import { type Previews, type Publish, settingsOf } from "../shared/settings.ts";
import { headed } from "../shared/streams.ts";
import { previewSocket, upgrading } from "./preview-sockets.ts";
import {
  type HttpRequestHead,
  type HttpResponseHead,
  UNANSWERED,
  WORK,
} from "../shared/workloads.ts";

/** Where the app gives a member a grant for a preview. */
export const GRANT = "/__pairz/previews/grant";
/** Where a preview's host turns a grant into its cookie. */
export const LANDING = "/__pairz/grant";
/** The cookie that lets a member into a preview's host. */
export const COOKIE = "cz_preview";

/** How long the cookie lasts, and a grant on its way to becoming one (seconds). */
const COOKIE_S = 12 * 3600;
const GRANT_S = 120;
/** How often each computer is said to be in use, at most, while its previews are asked. */
const TOUCH_MS = 10_000;
/** How long a request waits on a wake before the visitor's told it's waking (a person's own says at once). */
const WAKE_WAIT_MS = 2_000;
/** How long a computer just woken has to connect before the visitor's told it's waking. */
const CONNECT_MS = 10_000;

/** Headers for one connection, not passed on (with the front's secret, and the host). */
const HOP = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "proxy-connection",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
  "host",
  // The front's secret, under either of its headers (the runtime's site.ts).
  ...FRONTS,
]);

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** An `Origin` header's host, or "" when it isn't a URL (`null`, say). */
const hostOf = (origin: string) => {
  try {
    return new URL(origin).host;
  } catch {
    return "";
  }
};

const text = (status: number, said: string, headers: Record<string, string> = {}) =>
  new Response(said, {
    status,
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "no-store",
      ...headers,
    },
  });

const redirect = (location: string) =>
  new Response(null, {
    status: 302,
    headers: { location, "cache-control": "no-store", "referrer-policy": "no-referrer" },
  });

/** The app's hook for computers that sleep (cloud ones): wake one, and say it's in use. */
type Wake = { wake?: string; touch?: string };

/** A runtime's previews' and publishing's settings, and its wake hook: read once (they don't change as it runs). */
const known = new WeakMap<Runtime, { settings?: Previews; publish?: Publish; hook: Wake }>();
const configOf = (runtime: Runtime) => {
  let config = known.get(runtime);
  if (!config) {
    const resources = runtime.describe().resources;
    const { previews, publish } = settingsOf({ resources });
    config = {
      settings: previews,
      ...(publish ? { publish } : {}),
      hook: (resources.computerWake ?? {}) as Wake,
    };
    known.set(runtime, config);
  }
  return config;
};

/** Every value of a cookie a request carries, by name (another host may have set one too). */
const cookiesOf = (request: Request, name: string) =>
  (request.headers.get("cookie") ?? "").split(/;\s*/).filter((c) => c.startsWith(`${name}=`))
    .map((c) => c.slice(name.length + 1));

/**
 * A cookie the computer's server sets, for its preview's host alone: its
 * `Domain` goes, so its headers set no cookies on the domain's other hosts
 * (other previews, apps). That doesn't stop a preview tossing cookies: its
 * page's script can still set `document.cookie` with `Domain=<parent>`. What
 * stops that is that the app's own cookies are named `__Host-` wherever
 * they're Secure (the runtime names every plugin's so, identity's session
 * among them), and no other host can set one of those.
 */
const hostOnly = (cookie: string) => cookie.replace(/;\s*domain=[^;]*/gi, "");

/**
 * `to` as a path on this host (`/a?b`), as browsers would read it; undefined
 * when it leaves it (`//elsewhere`, `/\elsewhere`, `https://…`).
 */
const pathOn = (to: string) => {
  const here = "https://preview.invalid";
  const url = to.startsWith("/") ? new URL(to, here) : undefined;
  return url?.origin === here ? url.pathname + url.search + url.hash : undefined;
};

/** A preview's label, when `host` is a preview's own on one of the preview domains (and only then). */
const labelOf = (host: string, domains: string[]) => {
  const label = labelUnder(host, domains);
  return label && LABEL.test(label) ? label : undefined;
};

/** Work sent to a computer, as it answers. */
type WorkerJob = Awaited<ReturnType<Runtime["workers"]["dispatch"]>>;

/** Wakes in flight, by computer: a page reloading while one wakes doesn't wake it again. */
const waking = new Map<string, Promise<unknown>>();
const wakeOnce = (runtime: Runtime, hook: string, computer: string) => {
  let woke = waking.get(computer);
  if (!woke) {
    woke = runtime.call(hook, { computer });
    waking.set(computer, woke);
    woke.then(() => waking.delete(computer), () => waking.delete(computer));
  }
  return woke;
};

/**
 * Its computer is off: woken, if something wakes computers and it's one
 * that sleeps; the visitor is told it's waking (or, woken at once, served).
 * One nothing wakes (a person's own) says it's offline at once.
 */
async function asleep(
  request: Request,
  runtime: Runtime,
  preview: Preview,
  shown: string,
  send: () => Promise<WorkerJob>,
): Promise<WorkerJob | Response> {
  const { hook } = configOf(runtime);
  if (!hook.wake) return waiting(request, "offline", shown);
  const woke = await Promise.race([
    wakeOnce(runtime, hook.wake, preview.computer).then(
      (said) => said ? "awake" : "offline",
      (error) => (error as { code?: string }).code === "waking" ? "waking" : error,
    ),
    new Promise<"waking">((resolve) => setTimeout(() => resolve("waking"), WAKE_WAIT_MS)),
  ]);
  if (woke === "offline") return waiting(request, "offline", shown);
  if (woke instanceof Error || (woke !== "awake" && woke !== "waking")) {
    const why = woke instanceof Error ? woke.message : String(woke);
    return waiting(request, "failed", shown, `Its computer didn't wake: ${why}`);
  }
  // Woken, it connects in a moment.
  for (const until = Date.now() + (woke === "awake" ? CONNECT_MS : 0); !request.signal.aborted;) {
    try {
      return await send();
    } catch (again) {
      if ((again as { code?: string }).code !== "offline") throw again;
      if (Date.now() > until) break;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }
  return waiting(request, "waking", shown);
}

// Grants and cookies: what they say, as base64url JSON, and its HMAC-SHA-256 with the key.
type Signed = { use: "grant" | "cookie"; host: string; person: string; exp: number };

const base64url = (bytes: Uint8Array) => {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
};
const unbase64url = (said: string) =>
  Uint8Array.from(atob(said.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));

const keys = new Map<string, Promise<CryptoKey>>();
const keyOf = (secret: string) => {
  let key = keys.get(secret);
  if (!key) {
    key = crypto.subtle.importKey(
      "raw",
      encoder.encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign", "verify"],
    );
    keys.set(secret, key);
  }
  return key;
};

async function sign(secret: string, said: Signed): Promise<string> {
  const body = base64url(encoder.encode(JSON.stringify(said)));
  const mac = await crypto.subtle.sign("HMAC", await keyOf(secret), encoder.encode(body));
  return `${body}.${base64url(new Uint8Array(mac))}`;
}

/** What a grant or cookie says, if the key signed it, it's for `use` and `host`, and it's not past. */
async function verify(
  secret: string,
  token: string | undefined | null,
  use: Signed["use"],
  host: string,
) {
  const [body, mac] = (token ?? "").split(".");
  if (!body || !mac) return undefined;
  try {
    const good = await crypto.subtle.verify(
      "HMAC",
      await keyOf(secret),
      unbase64url(mac),
      encoder.encode(body),
    );
    if (!good) return undefined;
    const said = JSON.parse(decoder.decode(unbase64url(body))) as Signed;
    return said.use === use && said.host === host && said.exp > Date.now() / 1000
      ? said
      : undefined;
  } catch {
    return undefined;
  }
}

const touched = new Map<string, number>();
/** Says a computer is in use (its previews are being asked), at most every few seconds. */
function touch(runtime: Runtime, computer: string, hook: Wake) {
  if (!hook.touch || (touched.get(computer) ?? 0) > Date.now() - TOUCH_MS) return;
  touched.set(computer, Date.now());
  runtime.call(hook.touch, { computer }).catch(() => {});
}

/** The request's headers for the computer's server: not this connection's, nor the cookie's grant. */
function headersFor(request: Request, host: string): [string, string][] {
  const named = new Set(
    (request.headers.get("connection") ?? "").split(",").map((n) => n.trim().toLowerCase()),
  );
  const out: [string, string][] = [];
  request.headers.forEach((value, name) => {
    if (HOP.has(name) || named.has(name) || /^x-forwarded-(host|proto)$/.test(name)) return;
    if (name === "cookie") {
      const kept = value.split(/;\s*/).filter((c) => c && !c.startsWith(`${COOKIE}=`)).join("; ");
      if (kept) out.push([name, kept]);
      return;
    }
    out.push([name, value]);
  });
  out.push(["x-forwarded-host", host], ["x-forwarded-proto", schemeOf(host)]);
  return out;
}

/** The computer's answer: its head (the first line), and the rest, its body, as it comes. */
async function answerOf(output: ReadableStream<Uint8Array>) {
  const reader = output.getReader();
  let held = new Uint8Array(0);
  let ended = false;
  while (held.indexOf(10) < 0 && !ended) {
    const { done, value } = await reader.read();
    if (done) ended = true;
    else {
      const more = new Uint8Array(held.length + value.length);
      more.set(held);
      more.set(value, held.length);
      held = more;
      if (held.length > 1024 * 1024) throw new Error("its answer's head is too long");
    }
  }
  // Ended with no line: a head with no body, or a failure (one JSON value, `Failed`).
  const newline = held.indexOf(10);
  const end = newline < 0 ? held.length : newline;
  const head = JSON.parse(decoder.decode(held.subarray(0, end))) as
    | HttpResponseHead
    | { error?: { message?: string } };
  const rest = held.subarray(Math.min(end + 1, held.length));
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      if (rest.length) controller.enqueue(rest);
    },
    async pull(controller) {
      const read = await reader.read();
      if (read.done) controller.close();
      else controller.enqueue(read.value);
    },
    cancel: (reason) => reader.cancel(reason),
  });
  return { head, body };
}

/** Sends the request to the preview's computer (woken first, if it sleeps and can), and answers what it does. */
async function forward(
  request: Request,
  url: URL,
  runtime: Runtime,
  preview: Preview,
  host: string,
): Promise<Response> {
  // What a waiting page calls it: its name, published; else its host.
  const shown = preview.name ?? host;
  const { hook } = configOf(runtime);
  const head: HttpRequestHead = {
    scope: { space: preview.space, folder: preview.folder, who: preview.who },
    port: preview.port,
    method: request.method,
    path: url.pathname + url.search,
    headers: headersFor(request, host),
  };
  const send = () =>
    runtime.workers.dispatch("computer", preview.computer, WORK.http, headed(head, request.body), {
      signal: request.signal,
    });
  let job;
  try {
    job = await send();
  } catch (error) {
    if ((error as { code?: string }).code !== "offline") throw error;
    const woke = await asleep(request, runtime, preview, shown, send);
    if (woke instanceof Response) return woke;
    job = woke;
  }
  touch(runtime, preview.computer, hook);
  job.done.catch(() => {});
  const { head: said, body } = await answerOf(job.output);
  if (!said || typeof said !== "object" || !("status" in said)) {
    await body.cancel().catch(() => {});
    const why = said && "error" in said ? said.error?.message : undefined;
    return text(502, `This preview's computer couldn't answer${why ? `: ${why}` : "."}`);
  }
  // Nothing answers on its port yet (its server starting, or starting again).
  if (said.headers?.some(([name]) => name.toLowerCase() === UNANSWERED)) {
    await body.cancel().catch(() => {});
    return waiting(request, "starting", shown);
  }
  const headers = new Headers();
  for (const [name, value] of said.headers ?? []) {
    const lower = name.toLowerCase();
    if (HOP.has(lower) || lower === "content-length") continue;
    headers.append(name, lower === "set-cookie" ? hostOnly(value) : value);
  }
  // Answers that have no body, by their status or the method, send none.
  const bodiless = request.method === "HEAD" || [101, 103, 204, 205, 304].includes(said.status);
  if (bodiless) await body.cancel().catch(() => {});
  const status = Number.isInteger(said.status) && said.status >= 200 && said.status <= 599
    ? said.status
    : 502;
  return new Response(bodiless ? null : body, { status, headers });
}

const reads = async (runtime: Runtime, person: string, space: string) =>
  (await runtime.call<{ can: boolean }>("space.can", { space, verb: "read" }, {
    actor: { kind: "person", id: person },
  })).can;

/** Every request to a preview's host. */
async function servePreview(request: Request, ctx: RouteContext): Promise<Response> {
  const { runtime } = ctx;
  const host = new URL(request.url).host;
  const { settings, publish } = configOf(runtime);
  const found = settings ? await previewAt(runtime, { previews: settings, publish }, host) : null;
  if (!settings || !found) return text(404, "There's no preview here.");
  const { preview } = found;
  const url = new URL(request.url);
  if (url.pathname === LANDING) return await land(url, host, settings);
  // A published name, or a custom domain for one, is open to anyone.
  if (found.own && preview.visibility !== "link") {
    // A socket has no CORS, and the cookie is sent from any page on the same site (another
    // preview, say): one opened from another host's page isn't let in.
    const origin = request.headers.get("origin");
    if (upgrading(request) && origin && hostOf(origin) !== host) {
      return text(403, "This preview's sockets open only from its own pages.");
    }
    let allowed = false;
    for (const cookie of cookiesOf(request, COOKIE)) {
      const pass = await verify(settings.key, cookie, "cookie", host);
      // Who it let in, still a member: leaving ends it at once.
      if (pass && await reads(runtime, pass.person, preview.space)) allowed = true;
    }
    if (!allowed) {
      if (!settings.app) {
        return text(500, "This app doesn't say where people sign in (previews.app).");
      }
      if (request.method !== "GET" && request.method !== "HEAD") {
        return text(401, "Open this preview in your browser first, to be let in.");
      }
      const to = url.pathname + url.search;
      return redirect(
        `${settings.app}${GRANT}?host=${encodeURIComponent(host)}&to=${encodeURIComponent(to)}`,
      );
    }
  }
  if (upgrading(request)) {
    const { hook } = configOf(runtime);
    return await previewSocket(
      request,
      ctx,
      preview,
      headersFor(request, host),
      () => touch(runtime, preview.computer, hook),
    );
  }
  return await forward(request, url, runtime, preview, host).catch((error) => {
    console.error("previews:", error instanceof Error ? error.message : error);
    return text(502, "This preview's computer couldn't answer.");
  });
}

/** On the preview's host: a grant from the app becomes the cookie, and the browser goes on. */
async function land(url: URL, host: string, settings: Previews): Promise<Response> {
  const to = pathOn(url.searchParams.get("to") ?? "/");
  if (!to) return text(400, "A preview only goes on to its own pages.");
  const grant = await verify(settings.key, url.searchParams.get("g"), "grant", host);
  if (!grant) return text(403, "This link has expired: open the preview again.");
  const cookie = await sign(settings.key, {
    use: "cookie",
    host,
    person: grant.person,
    exp: Math.floor(Date.now() / 1000) + COOKIE_S,
  });
  const response = redirect(to);
  // Host-only (no Domain): the preview's alone, never its neighbours'.
  response.headers.set(
    "set-cookie",
    `${COOKIE}=${cookie}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${COOKIE_S}`,
  );
  return response;
}

/** On the app: a signed-in member of the preview's space is sent back with a grant. */
async function grantPreview(request: Request, ctx: RouteContext): Promise<Response> {
  const { runtime } = ctx;
  const { settings } = configOf(runtime);
  if (!settings) return text(404, "This app doesn't serve previews.");
  const url = new URL(request.url);
  const host = (url.searchParams.get("host") ?? "").toLowerCase();
  const to = pathOn(url.searchParams.get("to") ?? "/");
  // Only a preview's host on a preview domain gets a grant: never one elsewhere.
  const label = labelOf(host, settings.domains);
  if (!label || !to) return text(400, "That isn't a preview's address.");
  const preview = await runtime.query<Preview | null>("preview.label", { label });
  if (!preview) return text(404, "There's no such preview.");
  const actor: Actor = ctx.actor;
  const person = actor.kind === "person" ? personOf(actor) : undefined;
  if (!person) {
    return new Response(
      `<!doctype html><meta charset="utf-8"><title>Sign in</title><p>Sign in to the app ` +
        `(<a href="/">here</a>), then open the preview's link again.</p>`,
      { status: 401, headers: { "content-type": "text/html; charset=utf-8" } },
    );
  }
  const { can } = await runtime.call<{ can: boolean }>("space.can", {
    space: preview.space,
    verb: "read",
  }, { actor });
  if (!can) return text(403, "Only this space's members can open this preview.");
  const grant = await sign(settings.key, {
    use: "grant",
    host,
    person,
    exp: Math.floor(Date.now() / 1000) + GRANT_S,
  });
  const back = new URL(LANDING, `${schemeOf(host)}://${host}/`);
  back.searchParams.set("g", grant);
  back.searchParams.set("to", to);
  return redirect(back.href);
}

/**
 * The route for every request to a preview's host, a published name's and
 * a custom domain's. Its patterns are wide (any domain, any port, any path)
 * because the domains are settings of the app, which a route's key can't
 * read: the route checks the request's host against the configured
 * domains itself (shared/served.ts), and a host that matches the pattern
 * but isn't one of this app's previews, or any host when previews aren't
 * configured, gets a plain 404.
 */
const previewHost: Route = (request, ctx) => servePreview(request, ctx);

/** The grant: GET only. */
const grant: Route = (request, ctx) =>
  request.method === "GET" ? grantPreview(request, ctx) : text(405, "Use GET.", { allow: "GET" });

/** The computers plugin's routes for previews. */
export const previewRoutes: Record<string, Route> = {
  "*://*-preview.*:*/*": previewHost,
  // Published names and custom domains: every host but the app's own (where it names them).
  "*://*:*/*": previewHost,
  [GRANT]: grant,
};
