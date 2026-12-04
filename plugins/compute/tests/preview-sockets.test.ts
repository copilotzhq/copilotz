/**
 * WebSockets through a preview, end to end: a browser's socket to a preview's
 * host reaches a server on the computer's port (the computer program's own
 * `computer.ws`, over an in-process connection) with its handshake, both
 * ways, and its close each way; the computer is kept awake while it's open.
 * Under `listen`, and under `Deno.serve`. Who may open it is asked first; a
 * computer that's offline, or runs an older program, says so.
 */
import { assertEquals, assertStringIncludes } from "@std/assert";
import {
  type Actor,
  createRuntime,
  defineAction,
  definePlugin,
  type Runtime,
} from "../../../runtime/mod.ts";
import { memoryStore } from "../../../stores/memory/mod.ts";
import { listen } from "../../../hosts/web/node/serve.ts";
import models from "../../models/mod.ts";
import { chat } from "../../agents/chat/mod.ts";
import { access } from "../../access/mod.ts";
import { type Computer, computers } from "../mod.ts";
import { createSockets } from "../computers/program/workloads/sockets.ts";
import { createSpaces } from "../computers/program/workloads/spaces.ts";
import { OUTDATED } from "../computers/resources/preview-sockets.ts";
import { WORK } from "../computers/shared/workloads.ts";
import { runtime as which, tempDir, test } from "../../../testing/mod.ts";
import { type Asked, echoServer } from "./echo-socket.ts";
import { fakeComputer } from "./fake-computer.ts";
import { until } from "./program-setup.ts";

const ana: Actor = { kind: "person", id: "ana" };
const FRONT = "front-secret";

/** A browser's WebSocket, here through the app's front (which says the preview's host). */
type Client = new (
  url: string,
  options: { protocols: string[]; headers: Record<string, string> },
) => WebSocket;

/** A socket to `host` through the app listening at `at`, once it's open, and what it's said. */
async function opened(at: string, host: string, path: string) {
  const ws = new (WebSocket as unknown as Client)(`ws://${at}${path}`, {
    protocols: ["vite-hmr"],
    headers: {
      "x-pairz-front": FRONT,
      "x-forwarded-host": host,
      origin: `https://${host}`,
      cookie: "theirs=1",
    },
  });
  ws.binaryType = "arraybuffer";
  const said: unknown[] = [];
  let heard = () => {};
  ws.onmessage = (event) => {
    said.push(typeof event.data === "string" ? event.data : [...new Uint8Array(event.data)]);
    heard();
  };
  const closed = new Promise<{ code: number; reason: string }>((resolve) =>
    ws.onclose = (event) => resolve({ code: event.code, reason: event.reason })
  );
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = () => reject(new Error(`No socket at ${host}${path}`));
  });
  /** The next thing it's said. */
  const next = async () => {
    while (!said.length) await new Promise<void>((resolve) => heard = resolve);
    return said.shift();
  };
  return { ws, next, closed };
}

/** An upgrade asked of the app directly: its answer, never a socket. */
const upgradeAt = (rt: Runtime, url: string, more: Record<string, string> = {}) =>
  rt.fetch(
    new Request(url, {
      headers: {
        ...more,
        upgrade: "websocket",
        connection: "Upgrade",
        "sec-websocket-key": "dGhlIHNhbXBsZSBub25jZQ==",
        "sec-websocket-version": "13",
      },
    }),
  );

test("a preview carries WebSockets, both ways, and keeps its computer awake meanwhile", async () => {
  const topic = `preview-sockets.${crypto.randomUUID()}`;
  const touched: string[] = [];
  const app = definePlugin({
    name: "app",
    resources: {
      shared: { thread: {}, message: {} },
      computers: { previews: { domain: "preview.test", key: "the-key", app: "https://app.test" } },
      caller: { header: "cf-connecting-ip", front: FRONT },
      computerWake: { touch: "test.touch" },
    },
    actions: {
      "test.touch": defineAction({
        input: { type: "object", properties: { computer: { type: "string" } } },
        run: (_ctx, input) => void touched.push(input.computer!),
      }),
    },
  });
  const rt = await createRuntime({
    store: memoryStore(),
    plugins: [models, chat, ...access, computers, app],
    transports: [{ type: "in-process", config: { topic } }],
  });
  const echo = await echoServer();
  // The program's own `computer.ws`, on a computer that serves nothing else of note.
  const workloads = { [WORK.ws]: createSockets(createSpaces(tempDir())) };
  const { code } = await rt.call<{ code: string }>("computer.code", {}, { actor: ana });
  let computer = fakeComputer(topic, `code:${code}`, { workloads });
  const servers: { at: string; shutdown(): Promise<void> }[] = [];
  try {
    await computer.worker.ready;
    const mine = () => rt.query<Computer[]>("computer.mine", {}, { actor: ana });
    await until(async () => (await mine())[0]?.online === true, "it came");
    const [laptop] = await mine();
    const { label } = await rt.call<{ label: string }>("computer.preview", {
      port: echo.port,
      visibility: "link",
    }, { actor: ana });
    const host = `${label}.preview.test`;

    const listener = await listen(rt.fetch);
    servers.push({ at: `127.0.0.1:${listener.port}`, shutdown: () => listener.shutdown() });
    if (which === "deno") {
      // deno-lint-ignore no-explicit-any
      const deno = (globalThis as any).Deno;
      const native = deno.serve({ port: 0, hostname: "127.0.0.1", onListen() {} }, rt.fetch);
      servers.push({ at: `127.0.0.1:${native.addr.port}`, shutdown: () => native.shutdown() });
    }
    for (const { at } of servers) {
      // The browser's handshake reaches the port's server, but for the preview's own.
      const socket = await opened(at, host, "/hmr?token=1");
      assertEquals(socket.ws.protocol, "vite-hmr");
      const asked = JSON.parse(String(await socket.next())) as Asked;
      assertEquals({ ...asked, key: undefined }, {
        path: "/hmr?token=1",
        host: `127.0.0.1:${echo.port}`,
        cookie: "theirs=1",
        origin: `https://${host}`,
        custom: null,
        forwarded: host,
        protocols: ["vite-hmr"],
        key: undefined,
      });
      await until(() => touched.includes(laptop._id), "kept awake");

      socket.ws.send("hi");
      assertEquals(await socket.next(), "echo: hi");
      socket.ws.send(new Uint8Array([1, 2, 3]));
      assertEquals(await socket.next(), [1, 2, 3]);
      // The server's close reaches the browser, its code and reason as they were.
      socket.ws.send("close:4001:done");
      assertEquals(await socket.closed, { code: 4001, reason: "done" });

      // And the browser's reaches the server.
      const second = await opened(at, host, "/");
      await second.next();
      const seen = echo.closes.length;
      second.ws.close(4000, "bye");
      await second.closed;
      await until(() => echo.closes.length > seen, "the server saw it close");
      assertEquals(echo.closes.at(-1), { code: 4000, reason: "bye" });
    }

    // Who may open it is asked first: a members' preview sends who has no cookie to the app.
    const members = await rt.call<{ url: string }>("computer.preview", { port: echo.port }, {
      actor: ana,
    });
    const refused = await upgradeAt(rt, `${members.url}hmr`);
    assertEquals(refused.status, 302);
    await refused.body?.cancel();
    // Opened from another host's page (another preview, same site: the cookie would go): refused.
    const elsewhere = await upgradeAt(rt, `${members.url}hmr`, {
      origin: "https://other1234-preview.example.test",
    });
    assertEquals(elsewhere.status, 403);
    await elsewhere.body?.cancel();

    // Offline: it says so (a socket doesn't wake it).
    await computer.worker.stop();
    await until(async () => (await mine())[0]?.online === false, "it went");
    const offline = await upgradeAt(rt, `https://${host}/hmr`);
    assertEquals([offline.status, await offline.text()], [
      503,
      "This preview's computer is offline.",
    ]);

    // Back with a program older than `computer.ws`: update it.
    computer = fakeComputer(topic, computer.credential(), {
      info: { serves: [WORK.info, WORK.http] },
    });
    await computer.worker.ready;
    await until(async () => (await mine())[0]?.online === true, "it came back");
    const outdated = await upgradeAt(rt, `https://${host}/hmr`);
    assertEquals([outdated.status, await outdated.text()], [501, OUTDATED]);
    assertStringIncludes(OUTDATED, "update the computer program");
  } finally {
    await Promise.all(servers.map((server) => server.shutdown()));
    await computer.worker.stop().catch(() => {});
    await echo.close();
    await rt.close();
  }
});
