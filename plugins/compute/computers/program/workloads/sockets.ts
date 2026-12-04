/**
 * `computer.ws`: a WebSocket with a port this computer serves (a job's, for
 * its preview), opened on its own loopback (`ws://127.0.0.1:<port><path>`)
 * and nowhere else, and relayed for as long as it's open (shared/sockets.ts).
 * Its input is the handshake's head (`HttpRequestHead`, a GET), then frames;
 * its output, once the socket's open, `WsOpened` (the protocol the port's
 * server chose, one JSON line), then frames. A socket that doesn't open, or
 * not within `OPEN_MS`, answers its failure instead (`Failed`, one JSON line).
 *
 * The handshake's headers go on as `computer.http`'s do (cookies, `origin`,
 * the forwarded host), but for the socket's own (`sec-websocket-*`), which
 * the client makes: it offers the protocols the browser offered.
 */
import type { WorkerWorkHandler } from "@oxian/oxian-js";
import { byteReader, outbox, relay, shut } from "../../shared/sockets.ts";
import type { WsOpened } from "../../shared/workloads.ts";
import { fail } from "./answer.ts";
import { checkHead, forwarded } from "./http.ts";
import type { Spaces } from "./spaces.ts";
import { CHUNK, failedLine, jsonLine } from "./streams.ts";

/** How long a socket has to open. */
const OPEN_MS = 30_000;

/** A WebSocket client given headers: Node's, Deno's and Bun's take them. */
type Client = new (
  url: string,
  options: { protocols: string[]; headers: Record<string, string> },
) => WebSocket;

/** The handshake's headers for the client (not the socket's own, nor `host`), and its protocols. */
function handshake(given: [string, string][], port: number) {
  const headers = forwarded(given, port);
  const protocols = (headers.get("sec-websocket-protocol") ?? "").split(",")
    .map((name) => name.trim()).filter(Boolean);
  const sent: Record<string, string> = {};
  for (const [name, value] of headers) {
    if (name !== "host" && !name.startsWith("sec-websocket-")) sent[name] = value;
  }
  return { headers: sent, protocols };
}

/** `computer.ws`, for the spaces of this computer. */
export function createSockets(spaces: Spaces): WorkerWorkHandler {
  return async ({ input, signal }) => {
    const read = byteReader(input);
    let url: URL;
    let client: ReturnType<typeof handshake>;
    try {
      const head = checkHead(JSON.parse(await read.line(CHUNK) ?? "null"));
      if (head.method !== "GET") fail("A WebSocket's handshake is a GET");
      // Its scope, as other work's: a space's folder, and whose.
      await spaces.folder(head.scope);
      client = handshake(head.headers, head.port);
      // Only this machine's loopback: the path is put after its port, never parsed as a URL alone.
      url = new URL(`ws://127.0.0.1:${head.port}${head.path}`);
      if (url.hostname !== "127.0.0.1" || Number(url.port || 80) !== head.port) {
        fail("Only this computer's ports");
      }
    } catch (error) {
      void read.cancel();
      return failedLine(error instanceof SyntaxError ? new Error("The head isn't JSON") : error);
    }
    try {
      return await new Promise<ReadableStream<Uint8Array>>((resolve, reject) => {
        const socket = new (WebSocket as unknown as Client)(url.href, client);
        socket.binaryType = "arraybuffer";
        let settled = false;
        const settle = () => {
          settled = true;
          clearTimeout(timer);
          signal.removeEventListener("abort", stopped);
        };
        const refused = (why: string) => {
          if (settled) return;
          settle();
          shut(socket, 1000);
          reject(new Error(why));
        };
        const timer = setTimeout(() => refused("The socket didn't open in time"), OPEN_MS);
        const stopped = () => refused("Stopped");
        signal.addEventListener("abort", stopped, { once: true });
        const nothing = () =>
          refused(`Nothing took a WebSocket on port ${url.port} at ${url.pathname}`);
        socket.addEventListener("error", nothing, { once: true });
        socket.addEventListener("close", nothing, { once: true });
        socket.addEventListener("open", () => {
          if (settled) return;
          settle();
          // Relayed from here, before anything it's sent can come.
          const out = outbox(jsonLine({ protocol: socket.protocol } satisfies WsOpened));
          void relay(socket, read, out);
          signal.addEventListener("abort", () => shut(socket, 1001, "The computer stopped"), {
            once: true,
          });
          resolve(out.stream);
        }, { once: true });
      });
    } catch (error) {
      void read.cancel();
      if (signal.aborted) throw error;
      return failedLine(error);
    }
  };
}
