/**
 * A WebSocket over a job's streams (shared/sockets.ts): frames survive any
 * way their bytes are cut; what isn't a frame, or is too large, is refused;
 * what goes out is queued in pieces a job carries, up to a bound; and the
 * relay sends what comes in only as fast as its socket sends it on, answers
 * pings, and carries a close each way.
 */
import { assert, assertEquals, assertRejects } from "@std/assert";
import {
  byteReader,
  encodeFrame,
  type Frame,
  HIGH,
  MOST,
  outbox,
  readFrame,
  relay,
  sendable,
  type Socket,
  WAITING,
} from "../computers/shared/sockets.ts";
import { CHUNK } from "../computers/shared/streams.ts";
import { test } from "../../../testing/mod.ts";

const encoder = new TextEncoder();

/** `bytes` as a stream, cut every `size` bytes. */
const cutEvery = (bytes: Uint8Array, size: number) =>
  new ReadableStream<Uint8Array>({
    start(controller) {
      for (let i = 0; i < bytes.length; i += size) controller.enqueue(bytes.slice(i, i + size));
      controller.close();
    },
  });

const joined = (parts: Uint8Array[]) => {
  const bytes = new Uint8Array(parts.reduce((n, part) => n + part.length, 0));
  let at = 0;
  for (const part of parts) {
    bytes.set(part, at);
    at += part.length;
  }
  return bytes;
};

/** Every frame a stream holds, after its head line when it has one. */
async function framesOf(stream: ReadableStream<Uint8Array>, headed = false) {
  const read = byteReader(stream);
  if (headed) await read.line(100);
  const frames: Frame[] = [];
  for (let frame = await readFrame(read); frame; frame = await readFrame(read)) frames.push(frame);
  return frames;
}

const FRAMES: Frame[] = [
  { type: "text", data: "héllo, ☃" },
  { type: "binary", data: new Uint8Array([0, 1, 2, 255]) },
  { type: "text", data: "" },
  { type: "ping", data: new Uint8Array([7]) },
  { type: "pong", data: new Uint8Array(0) },
  { type: "close", code: 4001, reason: "done" },
];

test("frames come back as they were, however their bytes are cut", async () => {
  const bytes = joined([encoder.encode('{"head":1}\n'), ...FRAMES.map(encodeFrame)]);
  for (const size of [1, 3, 7, bytes.length]) {
    const read = byteReader(cutEvery(bytes, size));
    assertEquals(await read.line(100), '{"head":1}');
    const frames: Frame[] = [];
    for (let frame = await readFrame(read); frame; frame = await readFrame(read)) {
      frames.push(frame);
    }
    assertEquals(frames, FRAMES, `cut every ${size}`);
  }
});

test("what isn't a frame, ends inside one, or is too large is refused", async () => {
  const refused = (bytes: Uint8Array) => readFrame(byteReader(cutEvery(bytes, 4)));
  await assertRejects(() => refused(new Uint8Array([3, 0, 0, 0, 0])), Error, "type");
  // A close without its code.
  await assertRejects(() => refused(new Uint8Array([8, 0, 0, 0, 0])), Error, "code");
  await assertRejects(() => refused(encodeFrame(FRAMES[0]).subarray(0, 8)), Error, "ended");
  const big = new Uint8Array(5);
  big[0] = 2;
  new DataView(big.buffer).setUint32(1, MOST + 1);
  const error = await assertRejects(() => refused(big));
  assertEquals((error as { code?: string }).code, "too_large");
  // A line too long, and a head line that never ends.
  await assertRejects(() => byteReader(cutEvery(encoder.encode("abcdef\n"), 2)).line(3));
  await assertRejects(() => byteReader(cutEvery(encoder.encode("abc"), 2)).line(10));
});

test("a close's code is one a socket can send, and its reason fits", async () => {
  assertEquals([1000, 1001, 1011, 4000].map(sendable), [1000, 1001, 1011, 4000]);
  // None given is a normal close; an abnormal end, or a code no one sends, an error.
  assertEquals([1005, 1006, 1015, 2000, 999].map(sendable), [1000, 1011, 1011, 1011, 1011]);
  const [close] = await framesOf(cutEvery(
    encodeFrame({ type: "close", code: 1000, reason: "é".repeat(100) }),
    1000,
  ));
  assert(close.type === "close");
  assertEquals(close.reason, "é".repeat(61)); // 122 bytes: no character cut in two.
});

test("what goes out is queued in pieces a job carries, up to a bound, then ends", async () => {
  const out = outbox(encoder.encode("head\n"));
  assert(out.push({ type: "binary", data: new Uint8Array(MOST) }));
  // Past the most a message is, or with too much waiting, it isn't queued; a close always is.
  assert(!out.push({ type: "binary", data: new Uint8Array(MOST + 1) }));
  for (let i = 0; i < 2; i++) assert(out.push({ type: "binary", data: new Uint8Array(MOST) }));
  assert(!out.push({ type: "binary", data: new Uint8Array(MOST) }), `past ${WAITING} waiting`);
  assert(out.push({ type: "close", code: 1009, reason: "too much" }));
  out.end();
  const reader = out.stream.getReader();
  const chunks: Uint8Array[] = [];
  for (let read = await reader.read(); !read.done; read = await reader.read()) {
    chunks.push(read.value);
  }
  assert(chunks.every((chunk) => chunk.length <= CHUNK));
  const read = byteReader(cutEvery(joined(chunks), CHUNK));
  assertEquals(await read.line(10), "head");
  const frames: Frame[] = [];
  for (let frame = await readFrame(read); frame; frame = await readFrame(read)) frames.push(frame);
  assertEquals(frames.map((f) => f.type), ["binary", "binary", "binary", "close"]);
});

/** A socket for the relay: what it's sent, and its events, as the test says. */
function fakeSocket(state = 1) {
  const listeners = new Map<string, ((event: unknown) => void)[]>();
  const sent: (string | Uint8Array)[] = [];
  const closes: { code?: number; reason?: string }[] = [];
  const socket = {
    readyState: state,
    bufferedAmount: 0,
    binaryType: "blob",
    addEventListener(type: string, listener: (event: unknown) => void) {
      listeners.set(type, [...listeners.get(type) ?? [], listener]);
    },
    send(data: string | Uint8Array) {
      sent.push(data);
    },
    close(code?: number, reason?: string) {
      // A client: only 1000 and 3000–4999.
      if (code !== undefined && code !== 1000 && (code < 3000 || code > 4999)) {
        throw new DOMException("Not a code it sends", "InvalidAccessError");
      }
      closes.push({ code, reason });
      if (socket.readyState >= 2) return;
      socket.readyState = 3;
      emit("close", { code: code ?? 1005, reason: reason ?? "" });
    },
  };
  const emit = (type: string, event: unknown = {}) => {
    for (const listener of listeners.get(type) ?? []) listener(event);
  };
  return { socket: socket satisfies Socket, sent, closes, emit };
}

/** A stream the test writes frames to. */
function feed() {
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const stream = new ReadableStream<Uint8Array>({ start: (c) => void (controller = c) });
  return {
    read: byteReader(stream),
    send: (frame: Frame) => controller.enqueue(encodeFrame(frame)),
    end: () => controller.close(),
  };
}

/** What comes out, frame by frame. */
function taker(stream: ReadableStream<Uint8Array>) {
  const read = byteReader(stream);
  return { head: () => read.line(100), next: () => readFrame(read) };
}

test("the relay: each way, a ping answered, and a close carried back", async () => {
  const { socket, sent, closes, emit } = fakeSocket();
  const incoming = feed();
  const out = outbox(encoder.encode("{}\n"));
  const taken = taker(out.stream);
  const relayed = relay(socket, incoming.read, out);
  assertEquals(await taken.head(), "{}");

  emit("message", { data: "hi" });
  emit("message", { data: new Uint8Array([1, 2]).buffer });
  assertEquals(await taken.next(), { type: "text", data: "hi" });
  assertEquals(await taken.next(), { type: "binary", data: new Uint8Array([1, 2]) });

  incoming.send({ type: "text", data: "there" });
  incoming.send({ type: "binary", data: new Uint8Array([3]) });
  incoming.send({ type: "ping", data: new Uint8Array([9]) });
  assertEquals(await taken.next(), { type: "pong", data: new Uint8Array([9]) });
  assertEquals(sent, ["there", new Uint8Array([3])]);
  assertEquals(socket.binaryType, "arraybuffer");

  // The other end closed with a code this socket can't send: 1000, with its reason.
  incoming.send({ type: "close", code: 1001, reason: "going" });
  assertEquals(await taken.next(), { type: "close", code: 1000, reason: "going" });
  assertEquals(await taken.next(), undefined);
  assertEquals(closes, [{ code: 1000, reason: "going" }]);
  incoming.end();
  await relayed;
});

test("the relay sends on only as fast as its socket does; too much waiting closes it", async () => {
  const { socket, sent, closes, emit } = fakeSocket();
  const incoming = feed();
  const out = outbox(encoder.encode("{}\n"));
  const relayed = relay(socket, incoming.read, out);
  socket.bufferedAmount = HIGH + 1;
  incoming.send({ type: "text", data: "one" });
  incoming.send({ type: "text", data: "two" });
  await new Promise((resolve) => setTimeout(resolve, 50));
  assertEquals(sent, [], "held while the socket has too much to send");
  socket.bufferedAmount = 0;
  for (let i = 0; i < 50 && sent.length < 2; i++) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assertEquals(sent, ["one", "two"]);

  // Nothing takes what it's sent (the job's credits): past the bound, it closes (1009, here 1000).
  const big = new Uint8Array(MOST).buffer;
  for (let i = 0; i < 5; i++) emit("message", { data: big });
  assertEquals(closes.length, 1);
  assertEquals(socket.readyState, 3);
  incoming.end();
  await relayed;
  const frames = await framesOf(out.stream, true);
  assertEquals(frames.at(-1), { type: "close", code: 1000, reason: "Too much to relay" });
  assertEquals(frames.filter((f) => f.type === "binary").length, 3);
});

test("the relay waits for its socket to open; a stream that ends or fails closes it", async () => {
  const opening = fakeSocket(0);
  const incoming = feed();
  const out = outbox(encoder.encode("{}\n"));
  const relayed = relay(opening.socket, incoming.read, out);
  incoming.send({ type: "text", data: "early" });
  await new Promise((resolve) => setTimeout(resolve, 20));
  assertEquals(opening.sent, []);
  opening.socket.readyState = 1;
  opening.emit("open");
  incoming.end();
  await relayed;
  assertEquals(opening.sent, ["early"]);
  // It ended without a close: the other end went away (1011, here 1000).
  assertEquals(opening.closes, [{ code: 1000, reason: "The other end went away" }]);

  const failing = fakeSocket();
  const broken = new ReadableStream<Uint8Array>({
    start: (controller) => controller.enqueue(new Uint8Array([42, 0, 0, 0, 0])),
  });
  await relay(failing.socket, byteReader(broken), outbox(new Uint8Array(0)));
  assertEquals(failing.closes, [{ code: 1000, reason: "The relay failed" }]);
});
