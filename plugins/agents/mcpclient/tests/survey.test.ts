/**
 * The shapes real hosted servers have (mcp-lab/survey.mjs, running): no
 * protected resource metadata (Atlassian), and a client registered by hand at
 * an authorization server with a path in its issuer (GitHub). Skipped unless
 * MCP_LAB=1.
 */
import { assert, assertEquals, assertRejects, assertStringIncludes } from "@std/assert";
import process from "node:process";
import { type Actor, createRuntime, definePlugin } from "../../../../runtime/mod.ts";
import { memoryStore } from "../../../../stores/memory/mod.ts";
import models from "../../../models/mod.ts";
import { chat } from "../../chat/mod.ts";
import { access } from "../../../access/mod.ts";
import { accounts } from "../../../access/accounts/mod.ts";
import { webTools } from "../../webtools/mod.ts";
import { test } from "../../../../testing/mod.ts";
import { mcpClient, type McpClientSettings, type McpConnected } from "../mod.ts";

const ana: Actor = { kind: "person", id: "ana" };
const APP = "http://localhost:9100";
const control = (path: string) =>
  fetch(`http://localhost:9019${path}`, { method: path === "/log" ? "GET" : "POST" })
    .then((r) => r.json());
const serverLog = async () => (await control("/log") as string[]).join("\n");

async function browse(address: string) {
  const response = await fetch(address, { redirect: "manual" });
  await response.body?.cancel();
  assertEquals(response.status, 302, `authorize answered ${response.status}`);
  const back = new URL(response.headers.get("location")!);
  return Object.fromEntries(back.searchParams) as Record<string, string>;
}

async function start(settings: Partial<McpClientSettings> = {}) {
  const app = definePlugin({
    name: "app",
    resources: {
      shared: { thread: {}, message: {} },
      agents: { north: { instructions: "Lead.", model: "fake/echo", default: true } },
      mcpClient: { url: APP, key: "a-test-key", loopback: true, ...settings },
    },
  });
  const rt = await createRuntime({
    store: memoryStore(),
    plugins: [models, chat, ...access, accounts, webTools, mcpClient, app],
  });
  const { space } = await rt.call<{ space: string }>("space.personal", {}, { actor: ana });
  const connect = (url: string, name: string) =>
    rt.call<McpConnected>("mcp.connect", { url, name, space }, { actor: ana });
  const call = (connection: string) =>
    rt.call<string>("mcp.call", { connection, tool: "whoami" }, { actor: ana });
  return { rt, connect, call };
}

/** Connect, sign in, call, lose the access token, call again. */
async function roundTrip(
  k: Awaited<ReturnType<typeof start>>,
  url: string,
  expected: { registration: string; version: string; says: string },
) {
  const started = await k.connect(url, "notes");
  const authorize = new URL(started.authorize!);
  console.log("client id obtained by:", started.registration);
  console.log("authorize URL:", authorize.toString());
  assertEquals(started.registration, expected.registration);
  assertEquals(authorize.searchParams.get("resource"), url);
  const back = await browse(authorize.toString());
  console.log("callback with:", Object.keys(back).join(", "));
  const connected = await k.rt.call<McpConnected>("mcp.callback", back, { actor: ana });
  console.log("connected:", JSON.stringify(connected));
  assertEquals(connected.version, expected.version);
  assertStringIncludes(await k.call(connected.connection), expected.says);
  await control("/revoke-access");
  assertStringIncludes(await k.call(connected.connection), expected.says);
  const log = await serverLog();
  console.log(log);
  assertStringIncludes(log, "grant=refresh_token");
  return { authorize, back, log };
}

test({
  name: "no protected resource metadata: the server's own origin signs in; no iss, no offline",
  ignore: !process.env.MCP_LAB,
  fn: async () => {
    await serverLog();
    const k = await start();
    try {
      const done = await roundTrip(k, "http://localhost:9006/v1/mcp", {
        registration: "dynamic",
        version: "2025-11-25",
        says: "without resource metadata",
      });
      assertEquals(done.back.iss, undefined);
      assert(!done.authorize.searchParams.get("scope")?.includes("offline_access"));
      assertStringIncludes(done.log, "oauth-protected-resource/v1/mcp -> 404");
    } finally {
      await k.rt.close();
    }
  },
});

test({
  name: "a client registered by hand: used first, its secret from settings, refreshed",
  ignore: !process.env.MCP_LAB,
  fn: async () => {
    await serverLog();
    const k = await start({
      clients: {
        "http://localhost:9007/login/oauth": {
          clientId: "pairz-by-hand",
          clientSecret: "by-hand-secret",
          servers: ["http://localhost:9008"],
        },
      },
    });
    try {
      const done = await roundTrip(k, "http://localhost:9008/mcp", {
        registration: "preregistered",
        version: "2026-07-28",
        says: "registered by hand",
      });
      assertStringIncludes(done.authorize.searchParams.get("scope")!, "offline_access");
      assertStringIncludes(done.log, "grant=refresh_token client=pairz-by-hand secret=checked");
    } finally {
      await k.rt.close();
    }
  },
});

test({
  name: "a client registered by hand isn't lent to a server it wasn't registered for",
  ignore: !process.env.MCP_LAB,
  fn: async () => {
    const k = await start({
      clients: {
        "http://localhost:9007/login/oauth": {
          clientId: "pairz-by-hand",
          servers: ["https://api.example.com"],
        },
      },
    });
    try {
      await assertRejects(
        () => k.connect("http://localhost:9008/mcp", "notes"),
        Error,
        "isn't for this server",
      );
    } finally {
      await k.rt.close();
    }
  },
});
