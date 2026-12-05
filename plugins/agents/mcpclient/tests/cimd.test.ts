/**
 * The Client ID Metadata Document path, against oidc-provider
 * (mcp-lab/cimd.mjs), which fetches and validates the app's document itself
 * and registers nobody. Skipped unless MCP_LAB=1.
 */
import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { createServer } from "node:http";
import process from "node:process";
import { type Actor, createRuntime, definePlugin } from "../../../../runtime/mod.ts";
import { memoryStore } from "../../../../stores/memory/mod.ts";
import models from "../../../models/mod.ts";
import { chat, type Message, type Step } from "../../chat/mod.ts";
import { access } from "../../../access/mod.ts";
import { accounts } from "../../../access/accounts/mod.ts";
import { webTools } from "../../webtools/mod.ts";
import { test } from "../../../../testing/mod.ts";
import { mcpClient, type McpConnected } from "../mod.ts";
import { metadataRoute } from "../routes/oauth.ts";

const ana: Actor = { kind: "person", id: "ana" };
const APP = "https://app.pairz.test";

/** The person's browser through oidc-provider's sign-in and consent pages. */
async function browse(address: string) {
  const cookies = new Map<string, string>();
  let url = new URL(address);
  let body: URLSearchParams | undefined;
  for (let hop = 0; hop < 12; hop++) {
    const response: Response = await fetch(url, {
      method: body ? "POST" : "GET",
      body,
      redirect: "manual",
      headers: { cookie: [...cookies].map(([k, v]) => `${k}=${v}`).join("; ") },
    });
    for (const line of response.headers.getSetCookie()) {
      const [pair] = line.split(";");
      cookies.set(pair.slice(0, pair.indexOf("=")), pair.slice(pair.indexOf("=") + 1));
    }
    const text = await response.text();
    body = undefined;
    const to = response.headers.get("location");
    if (to) {
      url = new URL(to, url);
      if (url.origin === APP) return Object.fromEntries(url.searchParams);
      continue;
    }
    const prompt = /name="prompt" value="(\w+)"/.exec(text)?.[1];
    assert(prompt, `stuck at ${url} (${response.status}): ${text.slice(0, 300)}`);
    body = new URLSearchParams(
      prompt === "login" ? { prompt, login: "ana", password: "x" } : { prompt },
    );
  }
  throw new Error("too many hops");
}

test({
  name: "client id metadata document: the authorization server fetches it; no registration",
  ignore: !process.env.MCP_LAB,
  fn: async () => {
    const app = definePlugin({
      name: "app",
      resources: {
        shared: { thread: {}, message: {} },
        agents: { north: { instructions: "Lead.", model: "fake/echo", default: true } },
        mcpClient: { url: APP, key: "a-test-key", loopback: true },
      },
    });
    const rt = await createRuntime({
      store: memoryStore(),
      plugins: [models, chat, ...access, accounts, webTools, mcpClient, app],
    });
    // The app's metadata route, served for the authorization server to fetch.
    const served = createServer(async (_, res) => {
      const answer = await metadataRoute(
        new Request(`${APP}/oauth/mcp-client.json`),
        { runtime: rt } as never,
      );
      res.writeHead(answer.status, { "content-type": "application/json" });
      res.end(await answer.text());
    });
    await new Promise<void>((resolve) => served.listen(9100, "127.0.0.1", resolve));
    try {
      const { space } = await rt.call<{ space: string }>("space.personal", {}, { actor: ana });
      const started = await rt.call<McpConnected>(
        "mcp.connect",
        { url: "http://localhost:9005/mcp", name: "notes", space },
        { actor: ana },
      );
      console.log("client id obtained by:", started.registration);
      console.log("authorize URL:", started.authorize);
      assertEquals(started.registration, "metadata-document");
      const back = await browse(started.authorize!);
      console.log("came back with:", Object.keys(back).join(", "), "iss =", back.iss);
      const connected = await rt.call<McpConnected>("mcp.callback", back, { actor: ana });
      console.log("connected:", JSON.stringify(connected));
      assertEquals(connected.tools, ["notes_whoami"]);
      const called = await rt.call<string>(
        "mcp.call",
        { connection: connected.connection, tool: "whoami" },
        { actor: ana },
      );
      assertStringIncludes(called, "metadata-document client");
      assertStringIncludes(
        new URL(started.authorize!).searchParams.get("scope")!,
        "offline_access",
      );
      // The access token ends: refreshed with the same metadata-document client id.
      const ended = await fetch("http://localhost:9014/revoke-access", { method: "POST" })
        .then((r) => r.json());
      assert(ended.n > 0, "there was a token to end");
      const again = await rt.call<string>(
        "mcp.call",
        { connection: connected.connection, tool: "whoami" },
        { actor: ana },
      );
      assertStringIncludes(again, "metadata-document client");
      console.log("called again after the access token ended");
    } finally {
      served.closeAllConnections();
      served.close();
      await rt.close();
    }
  },
});

// Message and Step are the shapes the other tests read; this one calls the Action.
export type _Unused = Message | Step;
