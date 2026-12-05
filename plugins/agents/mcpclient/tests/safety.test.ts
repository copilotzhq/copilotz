/**
 * What needs no server: addresses a person gives that the app won't fetch,
 * and the app's own OAuth routes as they're served.
 */
import { assertEquals, assertRejects } from "@std/assert";
import { type Actor, createRuntime, definePlugin } from "../../../../runtime/mod.ts";
import { memoryStore } from "../../../../stores/memory/mod.ts";
import models from "../../../models/mod.ts";
import { chat } from "../../chat/mod.ts";
import { access } from "../../../access/mod.ts";
import { accounts } from "../../../access/accounts/mod.ts";
import { webTools } from "../../webtools/mod.ts";
import { test, TEST_ACTOR, testWho } from "../../../../testing/mod.ts";
import { mcpClient } from "../mod.ts";

const ana: Actor = { kind: "person", id: "ana" };

test("private and plain-http addresses are never fetched; the app's OAuth routes answer", async () => {
  const fetched: string[] = [];
  const rt = await createRuntime({
    store: memoryStore(),
    fetch: ((url: string) => {
      fetched.push(String(url));
      return Promise.resolve(new Response("no", { status: 500 }));
    }) as typeof fetch,
    plugins: [
      models,
      chat,
      ...access,
      accounts,
      webTools,
      mcpClient,
      testWho,
      definePlugin({
        name: "app",
        resources: {
          shared: { thread: {}, message: {} },
          agents: { north: { instructions: "Lead.", model: "fake/echo", default: true } },
          mcpClient: { url: "https://app.pairz.test", key: "k" },
        },
      }),
    ],
  });
  try {
    const { space } = await rt.call<{ space: string }>("space.personal", {}, { actor: ana });
    for (
      const url of [
        "http://example.com/mcp",
        "http://localhost:9002/mcp",
        "https://127.0.0.1/mcp",
        "https://169.254.169.254/latest",
        "https://10.0.0.8/mcp",
        "https://[::1]/mcp",
        "https://metadata.google.internal/",
      ]
    ) {
      await assertRejects(
        () => rt.call("mcp.connect", { url, name: "x", space }, { actor: ana }),
        Error,
      );
    }
    assertEquals(fetched, []);
    const document = await rt.fetch(new Request("https://app.pairz.test/oauth/mcp-client.json"));
    const body = await document.json();
    console.log("client metadata:", JSON.stringify(body));
    assertEquals(body.client_id, "https://app.pairz.test/oauth/mcp-client.json");
    const back = await rt.fetch(
      new Request("https://app.pairz.test/mcp-client/callback?state=nope&code=x", {
        headers: { [TEST_ACTOR]: JSON.stringify(ana) },
      }),
    );
    console.log("callback with an unknown state:", back.status, back.headers.get("location"));
    assertEquals([back.status, back.headers.get("location")], [302, "/?mcp_failed=mcp_auth"]);
  } finally {
    await rt.close();
  }
});
