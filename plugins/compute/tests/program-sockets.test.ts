/**
 * A preview's WebSocket on the computer (`computer.ws`): the program opens
 * one with the port, with the browser's handshake but for the socket's own
 * headers, and offers its protocols; text, bytes and pings go both ways, and
 * a close either way reaches the other end. A port nothing takes a socket on,
 * or a head it can't take, answers its failure.
 */
import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { createServer } from "node:http";
import { test } from "../../../testing/mod.ts";
import { byteReader, type Frame, outbox, readFrame } from "../computers/shared/sockets.ts";
import {
  type Failed,
  type HttpRequestHead,
  WORK,
  type WsOpened,
} from "../computers/shared/workloads.ts";
import { type Asked, echoServer } from "./echo-socket.ts";
import { type Setup, setup, until } from "./program-setup.ts";

const encoder = new TextEncoder();

const handshake = (port: number, more: Partial<HttpRequestHead> = {}): HttpRequestHead => ({
  scope: { space: "s", folder: "alpha", who: "agent:a" },
  port,
  method: "GET",
  path: "/",
  headers: [],
  ...more,
});

/** A socket on computer c1, as the app opens one: its head, frames to send, and frames to take. */
async function open(rt: Setup["rt"], head: HttpRequestHead) {
  const out = outbox(encoder.encode(`${JSON.stringify(head)}\n`));
  const job = await rt.workers.dispatch("computer", "c1", WORK.ws, out.stream);
  job.done.catch(() => {});
  const read = byteReader(job.output);
  const said = JSON.parse(await read.line(1 << 20) ?? "null") as Partial<WsOpened & Failed>;
  return {
    said,
    send: (frame: Frame) => out.push(frame),
    end: () => out.end(),
    next: () => readFrame(read),
  };
}

/** A port nothing listens on. */
async function freePort() {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as { port: number };
  await new Promise((resolve) => server.close(resolve));
  return port;
}

test("a socket opens with the browser's handshake, and carries text, bytes, pings and the server's close", async () => {
  const echo = await echoServer();
  try {
    await setup(async ({ rt }) => {
      const socket = await open(
        rt,
        handshake(echo.port, {
          path: "/hmr?token=1",
          headers: [
            ["cookie", "c=1"],
            ["origin", "https://abc-preview.example"],
            ["x-custom", "a"],
            ["x-forwarded-host", "abc-preview.example"],
            ["sec-websocket-protocol", "vite-hmr, other"],
            ["sec-websocket-key", "dGhlIHNhbXBsZSBub25jZQ=="],
            ["sec-websocket-version", "13"],
            ["host", "abc-preview.example"],
            ["connection", "Upgrade"],
            ["upgrade", "websocket"],
          ],
        }),
      );
      assertEquals(socket.said, { protocol: "vite-hmr" });
      const hello = await socket.next();
      assert(hello?.type === "text");
      const asked = JSON.parse(hello.data) as Asked;
      assertEquals({ ...asked, key: undefined }, {
        path: "/hmr?token=1",
        host: `127.0.0.1:${echo.port}`,
        cookie: "c=1",
        origin: "https://abc-preview.example",
        custom: "a",
        forwarded: "abc-preview.example",
        protocols: ["vite-hmr", "other"],
        key: undefined,
      });
      // The socket's own key is its client's, not the browser's.
      assert(asked.key && asked.key !== "dGhlIHNhbXBsZSBub25jZQ==");

      socket.send({ type: "text", data: "hi" });
      assertEquals(await socket.next(), { type: "text", data: "echo: hi" });
      socket.send({ type: "binary", data: new Uint8Array([1, 2, 3]) });
      assertEquals(await socket.next(), { type: "binary", data: new Uint8Array([1, 2, 3]) });
      socket.send({ type: "ping", data: new Uint8Array([7]) });
      assertEquals(await socket.next(), { type: "pong", data: new Uint8Array([7]) });

      // The server closes: its code and reason come back, then the stream ends.
      socket.send({ type: "text", data: "close:4001:done" });
      assertEquals(await socket.next(), { type: "close", code: 4001, reason: "done" });
      assertEquals(await socket.next(), undefined);
      socket.send({ type: "close", code: 4001, reason: "done" });
      socket.end();
    });
  } finally {
    await echo.close();
  }
});

test("the app's close reaches the server; nothing on a port, or a head it can't take, fails", async () => {
  const echo = await echoServer();
  const nothing = await freePort();
  try {
    await setup(async ({ rt }) => {
      const socket = await open(rt, handshake(echo.port));
      assertEquals(socket.said, { protocol: "" });
      assertEquals((await socket.next())?.type, "text");
      // Going away (1001), a code Deno's and Node's clients can't send: there it closes with 1000.
      socket.send({ type: "close", code: 1001, reason: "gone" });
      socket.end();
      const closed = await socket.next();
      assert(
        closed?.type === "close" && [1000, 1001].includes(closed.code),
        JSON.stringify(closed),
      );
      assertEquals(closed.reason, "gone");
      assertEquals(await socket.next(), undefined);
      await until(() => echo.closes.length > 0, "the server saw it close");
      assertEquals(echo.closes, [{ code: closed.code, reason: "gone" }]);

      const refused = await open(rt, handshake(nothing, { path: "/hmr" }));
      assertEquals(refused.said.error?.code, "failed");
      assertStringIncludes(refused.said.error!.message, `port ${nothing}`);
      for (
        const bad of [
          { ...handshake(echo.port), scope: { space: "s", folder: "../x", who: "agent:a" } },
          handshake(echo.port, { method: "POST" }),
          handshake(echo.port, { path: "http://example.com/" }),
          handshake(70000),
        ]
      ) {
        assertEquals((await open(rt, bad)).said.error?.code, "invalid", JSON.stringify(bad));
      }
    });
  } finally {
    await echo.close();
  }
});
