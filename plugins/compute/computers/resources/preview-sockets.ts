/**
 * A preview's WebSockets (see previews.ts): an upgrade to a preview's host,
 * once it's let in, becomes a socket with the port on its computer
 * (`computer.ws`), relayed both ways over the computer's own connection
 * (frames: shared/sockets.ts) for as long as it's open, the computer kept
 * awake meanwhile (`touch`, every minute).
 *
 * The computer opens its socket first, so what the port's server answers is
 * the browser's: the protocol it chose, or a 502 when it opened none. A
 * computer that's offline answers 503: a socket doesn't wake it (the page's
 * own requests do). One whose program is older than `computer.ws` (its
 * `info.serves` doesn't list it) answers 501: update the computer program.
 *
 * Who may open it is asked once, as it opens: someone who leaves the space
 * keeps a socket they opened until it closes.
 */
import type { RouteContext } from "../../../../runtime/mod.ts";
import type { Preview } from "../collections/preview.ts";
import { type ByteReader, byteReader, type Outbox, outbox, relay } from "../shared/sockets.ts";
import { CHUNK } from "../shared/streams.ts";
import {
  type Failed,
  type HttpRequestHead,
  type Info,
  WORK,
  type WsOpened,
} from "../shared/workloads.ts";

/** How often a computer is said to be in use while a socket of its previews is open. */
const AWAKE_MS = 60_000;

const encoder = new TextEncoder();

/** What a computer whose program doesn't carry WebSockets answers. */
export const OUTDATED: string =
  "This preview's computer runs a program too old to carry WebSockets " +
  "(live reload won't connect): update the computer program.";

const text = (status: number, said: string) =>
  new Response(said, {
    status,
    headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
  });

/** Whether a request asks for a WebSocket. */
export const upgrading = (request: Request): boolean =>
  request.method === "GET" && request.headers.get("upgrade")?.toLowerCase() === "websocket";

/** Work for the computer answered as one JSON value. */
async function asked<T>(
  ctx: RouteContext,
  computer: string,
  work: string,
  signal: AbortSignal,
): Promise<T> {
  const job = await ctx.runtime.workers.dispatch("computer", computer, work, encoder.encode("{}"), {
    signal,
  });
  const [said] = await Promise.all([new Response(job.output).text(), job.done]);
  return JSON.parse(said) as T;
}

/**
 * A WebSocket to a preview: the computer's socket with its port, opened, then
 * the browser's, relayed. `headers` are the handshake's, as the computer's
 * server gets them; `touch` says the computer is in use.
 */
export async function previewSocket(
  request: Request,
  ctx: RouteContext,
  preview: Preview,
  headers: [string, string][],
  touch: () => void,
): Promise<Response> {
  const url = new URL(request.url);
  // Until it's upgraded: after, the socket is what ends it.
  const stop = new AbortController();
  const gone = () => stop.abort();
  request.signal.addEventListener("abort", gone, { once: true });
  let opened: { said: WsOpened; input: ByteReader; out: Outbox };
  try {
    const info = await asked<Partial<Info>>(ctx, preview.computer, WORK.info, stop.signal);
    if (!info.serves?.includes(WORK.ws)) return text(501, OUTDATED);
    const head: HttpRequestHead = {
      scope: { space: preview.space, folder: preview.folder, who: preview.who },
      port: preview.port,
      method: "GET",
      path: url.pathname + url.search,
      headers,
    };
    const out = outbox(encoder.encode(`${JSON.stringify(head)}\n`));
    const job = await ctx.runtime.workers.dispatch(
      "computer",
      preview.computer,
      WORK.ws,
      out.stream,
      {
        signal: stop.signal,
      },
    );
    job.done.catch(() => {});
    const input = byteReader(job.output);
    const said = JSON.parse(await input.line(CHUNK) ?? "null") as Partial<WsOpened & Failed> | null;
    if (typeof said?.protocol !== "string") {
      stop.abort();
      const why = said?.error?.message;
      return text(502, `This preview's computer couldn't open the socket${why ? `: ${why}` : "."}`);
    }
    opened = { said: { protocol: said.protocol }, input, out };
  } catch (error) {
    stop.abort();
    if ((error as { code?: string }).code === "offline") {
      return text(503, "This preview's computer is offline.");
    }
    if (!request.signal.aborted) {
      console.error("previews:", error instanceof Error ? error.message : error);
    }
    return text(502, "This preview's computer couldn't open the socket.");
  } finally {
    request.signal.removeEventListener("abort", gone);
  }
  let upgraded: ReturnType<RouteContext["upgrade"]>;
  try {
    upgraded = ctx.upgrade(opened.said.protocol ? { protocol: opened.said.protocol } : {});
  } catch (error) {
    stop.abort();
    throw error;
  }
  touch();
  const awake = setInterval(touch, AWAKE_MS);
  void relay(upgraded.socket, opened.input, opened.out).finally(() => clearInterval(awake));
  return upgraded.response;
}
