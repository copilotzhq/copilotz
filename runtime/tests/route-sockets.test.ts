/**
 * A route's own WebSocket (`ctx.upgrade`): taken under `listen` (on Node,
 * Bun and Deno) and under `Deno.serve(runtime.fetch)`, speaking the protocol
 * the route chose of those offered, text and binary both ways, and its close;
 * a request that isn't an upgrade, or doesn't offer that protocol, is a 400.
 */
import { assertEquals } from "@std/assert";
import { createRuntime, definePlugin, type Route } from "../mod.ts";
import { memoryStore } from "../../stores/memory/mod.ts";
import { listen } from "../../hosts/web/node/serve.ts";
import { runtime as which, test } from "../../testing/mod.ts";

/** Says back what it's sent; `bye` closes it, with a code of its own. */
const echo: Route = (request, { upgrade }) => {
  const offered = (request.headers.get("sec-websocket-protocol") ?? "").split(",")
    .map((name) => name.trim());
  const { socket, response } = upgrade(offered.includes("echo.v2") ? { protocol: "echo.v2" } : {});
  socket.onmessage = (event) => {
    if (event.data === "bye") return socket.close(4001, "bye");
    socket.send(typeof event.data === "string" ? `echo: ${event.data}` : event.data);
  };
  return response;
};

/** Speaks a protocol nobody offers. */
const picky: Route = (_request, { upgrade }) => upgrade({ protocol: "nope" }).response;

const sockets = definePlugin({ name: "sockets", routes: { "/echo": echo, "/picky": picky } });

/** What a socket at `url` says: its protocol, its answers to text and bytes, and its close. */
async function talk(url: string) {
  const ws = new WebSocket(url, ["echo.v1", "echo.v2"]);
  ws.binaryType = "arraybuffer";
  const said: unknown[] = [];
  const closed = new Promise<{ code: number; reason: string }>((resolve) =>
    ws.onclose = (event) => resolve({ code: event.code, reason: event.reason })
  );
  ws.onmessage = (event) =>
    said.push(typeof event.data === "string" ? event.data : [...new Uint8Array(event.data)]);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = () => reject(new Error(`No socket at ${url}`));
  });
  ws.send("hi");
  ws.send(new Uint8Array([1, 2, 3]));
  ws.send("bye");
  const close = await closed;
  return { protocol: ws.protocol, said, close };
}

const TALKED = {
  protocol: "echo.v2",
  said: ["echo: hi", [1, 2, 3]],
  close: { code: 4001, reason: "bye" },
};

test("a route takes a socket of its own under listen; not a request that isn't one", async () => {
  const rt = await createRuntime({ store: memoryStore(), plugins: [sockets] });
  const server = await listen(rt.fetch);
  try {
    assertEquals(await talk(`ws://127.0.0.1:${server.port}/echo`), TALKED);
    const plain = await fetch(`http://127.0.0.1:${server.port}/echo`);
    assertEquals([plain.status, await plain.json()], [400, { error: "Not a WebSocket upgrade" }]);
    const picked = await rt.fetch(
      new Request("http://localhost/picky", {
        headers: { upgrade: "websocket", connection: "Upgrade", "sec-websocket-protocol": "a, b" },
      }),
    );
    assertEquals([picked.status, await picked.json()], [400, {
      error: 'The socket doesn\'t offer the protocol "nope"',
    }]);
  } finally {
    await server.shutdown();
    await rt.close();
  }
});

test({
  name: "under Deno.serve(runtime.fetch), Deno takes a route's socket itself",
  ignore: which !== "deno",
  fn: async () => {
    const rt = await createRuntime({ store: memoryStore(), plugins: [sockets] });
    // deno-lint-ignore no-explicit-any
    const deno = (globalThis as any).Deno;
    const server = deno.serve({ port: 0, hostname: "127.0.0.1", onListen() {} }, rt.fetch);
    try {
      assertEquals(await talk(`ws://127.0.0.1:${server.addr.port}/echo`), TALKED);
    } finally {
      await server.shutdown();
      await rt.close();
    }
  },
});
