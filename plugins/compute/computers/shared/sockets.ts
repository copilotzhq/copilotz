/**
 * A WebSocket carried over a job's two streams (`computer.ws`): the app's end
 * is the browser's socket (a preview's route), the computer's a socket it
 * opened with the port. Each stream is a head (one JSON line), then frames.
 * A frame is its type (1 byte: WebSocket's opcode, 1 text, 2 binary, 8 close,
 * 9 ping, 10 pong), its payload's length (4 bytes, big-endian) and its
 * payload: a close's is its code (2 bytes) then its reason (UTF-8).
 *
 * `relay` joins a socket to the streams, the same at both ends:
 *
 * - **What the socket is sent** goes out as frames, queued for the job to take
 *   as its credits allow. Past `WAITING` bytes queued (the other end can't
 *   keep up), or a message past `MOST`, the socket closes with 1009.
 * - **The frames that come in** are sent on the socket in order, each once it
 *   has less than `HIGH` bytes still to send, so a slow socket holds back
 *   the job (and, through its credits, the other end) rather than filling
 *   memory. A ping is answered with a pong. WebSocket's own pings aren't
 *   carried: each end's socket answers those itself.
 * - **A close**, either way, closes the other: its code and reason as they
 *   were, where the socket can send them (a client sends only 1000 and
 *   3000–4999; else 1000). A stream that ends without one, or fails,
 *   closes it with 1011.
 */
import { CHUNK } from "./streams.ts";

/** The most a message is, either way (bytes). */
export const MOST = 1024 * 1024;
/** The most queued to go out, before the socket is closed for it (bytes). */
export const WAITING = 4 * MOST;
/** A socket holding more than this to send is given nothing more until it has sent it. */
export const HIGH = 256 * 1024;
/** How long a closed socket waits for the rest of what comes in (its other end's close). */
const CLOSING_MS = 10_000;
/** How often a socket that has too much to send is asked again. */
const POLL_MS = 10;
/** A socket's `readyState` while it's open. */
const OPEN = 1;

/** A frame, as `relay` reads and sends it. */
export type Frame =
  | { type: "text"; data: string }
  | { type: "binary"; data: Uint8Array<ArrayBuffer> }
  | { type: "close"; code: number; reason: string }
  | { type: "ping"; data: Uint8Array<ArrayBuffer> }
  | { type: "pong"; data: Uint8Array<ArrayBuffer> };

const OPCODE = { text: 1, binary: 2, close: 8, ping: 9, pong: 10 } as const;
const TYPE: Record<number, Frame["type"]> = {
  1: "text",
  2: "binary",
  8: "close",
  9: "ping",
  10: "pong",
};

const encoder = new TextEncoder();
const decoder = new TextDecoder();

const failed = (message: string, code = "invalid") => Object.assign(new Error(message), { code });

/** A close's code a socket may send: none given (1005) is 1000, one only said of an end (1006) 1011. */
export function sendable(code: number): number {
  if (code === 1005) return 1000;
  const valid = (code >= 1000 && code <= 1014 && ![1004, 1005, 1006].includes(code)) ||
    (code >= 3000 && code <= 4999);
  return valid ? code : 1011;
}

/** `reason`, cut to the 123 bytes a close carries (and no character cut in two). */
function cut(reason: string): string {
  const bytes = encoder.encode(reason);
  return bytes.length <= 123
    ? reason
    : decoder.decode(bytes.subarray(0, 123)).replace(/\uFFFD+$/, "");
}

/** A frame as bytes. */
export function encodeFrame(frame: Frame): Uint8Array {
  let payload: Uint8Array;
  if (frame.type === "text") payload = encoder.encode(frame.data);
  else if (frame.type === "close") {
    const reason = encoder.encode(cut(frame.reason));
    payload = new Uint8Array(2 + reason.length);
    new DataView(payload.buffer).setUint16(0, frame.code);
    payload.set(reason, 2);
  } else payload = frame.data;
  const bytes = new Uint8Array(5 + payload.length);
  bytes[0] = OPCODE[frame.type];
  new DataView(bytes.buffer).setUint32(1, payload.length);
  bytes.set(payload, 5);
  return bytes;
}

/** A stream's bytes, read as lines and as so many bytes at a time, however its chunks fall. */
export type ByteReader = {
  /** The next line, without its newline; undefined at the end. Past `most` bytes, it fails. */
  line(most: number): Promise<string | undefined>;
  /** The next `n` bytes; undefined at the end. It ending midway fails. */
  take(n: number): Promise<Uint8Array<ArrayBuffer> | undefined>;
  cancel(reason?: unknown): Promise<void>;
};

export function byteReader(stream: ReadableStream<Uint8Array>): ByteReader {
  const reader = stream.getReader();
  let chunk: Uint8Array = new Uint8Array(0);
  let at = 0;
  /** The next chunk with anything in it: false at the end. */
  const more = async () => {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return false;
      if (value.length) {
        chunk = value;
        at = 0;
        return true;
      }
    }
  };
  return {
    async line(most) {
      const parts: Uint8Array[] = [];
      let size = 0;
      for (;;) {
        if (at === chunk.length && !await more()) {
          if (!size) return undefined;
          throw failed("It ended inside a line");
        }
        const newline = chunk.indexOf(10, at);
        const end = newline < 0 ? chunk.length : newline;
        parts.push(chunk.subarray(at, end));
        size += end - at;
        if (size > most) throw failed("The line is too long");
        at = newline < 0 ? end : newline + 1;
        if (newline >= 0) {
          const line = new Uint8Array(size);
          let offset = 0;
          for (const part of parts) {
            line.set(part, offset);
            offset += part.length;
          }
          return decoder.decode(line);
        }
      }
    },
    async take(n) {
      const bytes = new Uint8Array(n);
      for (let copied = 0; copied < n;) {
        if (at === chunk.length && !await more()) {
          if (!copied) return undefined;
          throw failed("It ended inside a frame");
        }
        const size = Math.min(n - copied, chunk.length - at);
        bytes.set(chunk.subarray(at, at + size), copied);
        copied += size;
        at += size;
      }
      return bytes;
    },
    cancel: (reason) => reader.cancel(reason).catch(() => {}),
  };
}

/** The next frame; undefined at the end. A frame that isn't one, or past `MOST`, fails. */
export async function readFrame(read: ByteReader): Promise<Frame | undefined> {
  const head = await read.take(5);
  if (!head) return undefined;
  const type = TYPE[head[0]];
  const length = new DataView(head.buffer).getUint32(1);
  if (!type) throw failed(`Not a frame's type: ${head[0]}`);
  if (length > MOST) throw failed("A message is too large to relay", "too_large");
  if (type === "close" && length < 2) throw failed("A close says its code");
  const payload = length ? await read.take(length) : new Uint8Array(0);
  if (!payload) throw failed("It ended inside a frame");
  if (type === "text") return { type, data: decoder.decode(payload) };
  if (type === "close") {
    return {
      type,
      code: new DataView(payload.buffer).getUint16(0),
      reason: decoder.decode(payload.subarray(2)),
    };
  }
  return { type, data: payload };
}

/** Frames on their way out: a stream the job takes as it can, after its `head`. */
export type Outbox = {
  stream: ReadableStream<Uint8Array>;
  /** Queues a frame: false when it's past `MOST`, or too much waits (`WAITING`). A close always goes. */
  push(frame: Frame): boolean;
  /** Ends the stream, once what's queued has gone. */
  end(): void;
};

export function outbox(head: Uint8Array): Outbox {
  const queue: Uint8Array[] = [head];
  let waiting = 0;
  let ended = false;
  let wake: (() => void) | undefined;
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      while (!queue.length && !ended) await new Promise<void>((resolve) => wake = resolve);
      const next = queue.shift();
      if (!next) return controller.close();
      waiting = Math.max(0, waiting - next.length);
      controller.enqueue(next);
    },
    cancel() {
      ended = true;
      queue.length = 0;
    },
  }, { highWaterMark: 0 });
  return {
    stream,
    push(frame) {
      if (ended) return true;
      const bytes = encodeFrame(frame);
      if (frame.type !== "close" && (bytes.length - 5 > MOST || waiting + bytes.length > WAITING)) {
        return false;
      }
      // In pieces a job carries (Oxian's data frames).
      for (let i = 0; i < bytes.length; i += CHUNK) queue.push(bytes.subarray(i, i + CHUNK));
      waiting += bytes.length;
      wake?.();
      return true;
    },
    end() {
      ended = true;
      wake?.();
    },
  };
}

/** A socket as `relay` uses one: a browser's `WebSocket`, or a route's (`ctx.upgrade`). */
export type Socket = {
  readonly readyState: number;
  readonly bufferedAmount: number;
  binaryType: string;
  addEventListener(
    type: string,
    // deno-lint-ignore no-explicit-any
    listener: (event: any) => void,
    options?: { once?: boolean },
  ): void;
  send(data: string | Uint8Array<ArrayBuffer>): void;
  close(code?: number, reason?: string): void;
};

/** Closes a socket with `code` and `reason`, or with 1000 where it can't send that code. */
export function shut(socket: Socket, code: number, reason = ""): void {
  const said = cut(reason);
  try {
    socket.close(code, said);
  } catch {
    try {
      socket.close(1000, said);
    } catch {
      // Closed already.
    }
  }
}

/** Until the socket has less than `HIGH` bytes still to send, or isn't open. */
async function drained(socket: Socket) {
  while (socket.bufferedAmount > HIGH && socket.readyState === OPEN) {
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
}

/**
 * Relays `socket` over a job's streams until it's closed and what comes in
 * (`input`, after its head) has ended: what it's sent goes out (`out`), what
 * comes in is sent on it (see above). It never fails.
 */
export async function relay(socket: Socket, input: ByteReader, out: Outbox): Promise<void> {
  socket.binaryType = "arraybuffer";
  let closed = false;
  let done = false;
  let late: ReturnType<typeof setTimeout> | undefined;
  const ended = new Promise<false>((resolve) => {
    socket.addEventListener("close", (event: { code: number; reason?: string }) => {
      closed = true;
      out.push({ type: "close", code: sendable(event.code), reason: event.reason ?? "" });
      out.end();
      // What's left coming in is the other end's close: waited on a while.
      if (!done) late = setTimeout(() => void input.cancel(), CLOSING_MS);
      resolve(false);
    }, { once: true });
  });
  socket.addEventListener("message", (event: { data: string | ArrayBuffer }) => {
    if (closed) return;
    const { data } = event;
    const frame: Frame = typeof data === "string"
      ? { type: "text", data }
      : { type: "binary", data: new Uint8Array(data) };
    if (!out.push(frame)) shut(socket, 1009, "Too much to relay");
  });
  const open = socket.readyState === OPEN || await Promise.race([
    new Promise<true>((resolve) =>
      socket.addEventListener("open", () => resolve(true), { once: true })
    ),
    ended,
  ]);
  try {
    for (let frame = await readFrame(input); frame; frame = await readFrame(input)) {
      if (frame.type === "close") shut(socket, frame.code, frame.reason);
      else if (closed || !open || frame.type === "pong") continue;
      else if (frame.type === "ping") out.push({ type: "pong", data: frame.data });
      else {
        await drained(socket);
        if (socket.readyState === OPEN) socket.send(frame.data);
      }
    }
    if (!closed) shut(socket, 1011, "The other end went away");
  } catch (error) {
    const big = (error as { code?: string }).code === "too_large";
    shut(socket, big ? 1009 : 1011, big ? "A message too large to relay" : "The relay failed");
    void input.cancel();
  } finally {
    done = true;
    clearTimeout(late);
  }
}
