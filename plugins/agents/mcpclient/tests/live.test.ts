/**
 * End to end against MCP and OAuth servers made with the official SDK
 * (mcp-lab/servers.mjs, running): a person connects one at runtime, signs in,
 * and an agent calls its tools. The model is scripted; everything else is real
 * HTTP. Skipped unless MCP_LAB=1.
 */
import { assert, assertEquals, assertRejects, assertStringIncludes } from "@std/assert";
import process from "node:process";
import { type Actor, createRuntime, defineAction, definePlugin } from "../../../../runtime/mod.ts";
import { memoryStore } from "../../../../stores/memory/mod.ts";
import models, { type LlmAdapter, type LlmMessage } from "../../../models/mod.ts";
import { chat, type Message, type Step } from "../../chat/mod.ts";
import { access } from "../../../access/mod.ts";
import { accounts } from "../../../access/accounts/mod.ts";
import { webTools } from "../../webtools/mod.ts";
import { test } from "../../../../testing/mod.ts";
import { mcpClient, type McpConnected } from "../mod.ts";

const ana: Actor = { kind: "person", id: "ana" };
const bo: Actor = { kind: "person", id: "bo" };
const APP = "http://localhost:9100";
const control = (path: string) =>
  fetch(`http://localhost:9009${path}`, { method: path === "/log" ? "GET" : "POST" })
    .then((r) => r.json());
const serverLog = async () => (await control("/log") as string[]).join("\n");

/** The person's browser at the authorization server: what it's sent back with. */
async function browse(address: string) {
  const response = await fetch(address, { redirect: "manual" });
  await response.body?.cancel();
  assertEquals(response.status, 302, `authorize answered ${response.status}`);
  const back = new URL(response.headers.get("location")!);
  assertEquals(back.origin + back.pathname, `${APP}/mcp-client/callback`);
  return Object.fromEntries(back.searchParams) as Record<string, string>;
}

async function start() {
  const calls: { tools: string[]; messages: LlmMessage[] }[] = [];
  let next: { name: string; input: Record<string, unknown> } | undefined;
  const scripted: LlmAdapter = {
    async *generate({ messages, tools }) {
      calls.push({ tools: (tools ?? []).map((t) => t.name), messages });
      const call = next;
      next = undefined;
      if (call) return yield { type: "tool_call", call: { id: `c${calls.length}`, ...call } };
      const last = messages.at(-1) as { text?: string };
      yield { type: "text", text: `Done: ${last.text?.slice(0, 200)}` };
    },
  };
  const app = definePlugin({
    name: "app",
    actions: {
      "test.kept": defineAction({
        input: { type: "object" },
        run: async (ctx) => await ctx.as().db.collection("mcpConnection").find({}),
      }),
    },
    resources: {
      shared: { thread: {}, message: {} },
      provider: { script: { adapter: "script" } },
      agents: { north: { instructions: "Lead.", model: "script/north", default: true } },
      mcpClient: { url: APP, key: "a-test-key", loopback: true },
    },
    adapters: { llm: { script: scripted } },
  });
  const rt = await createRuntime({
    store: memoryStore(),
    plugins: [models, chat, ...access, accounts, webTools, mcpClient, app],
  });
  const { space } = await rt.call<{ space: string }>("space.personal", {}, { actor: ana });
  let thread: string | undefined;
  /** Ana says something; the model's first move is `call`, if given. */
  const say = async (text: string, call?: typeof next) => {
    next = call;
    const sent = await rt.call<{ thread: string }>(
      "chat.send",
      { text, ...(thread ? { thread } : { in: space }) },
      { actor: ana },
    );
    thread = sent.thread;
    await rt.idle();
    const messages = await rt.query<Message[]>("message.history", { thread }, { actor: ana });
    const steps = messages.flatMap((m) => (m.toolCalls ?? []) as Step[]);
    return { messages, output: steps.at(-1)?.output ?? "" };
  };
  const kept = () => rt.call<Record<string, unknown>[]>("test.kept", {});
  return { rt, space, calls, say, kept };
}

for (
  const [era, port, version] of [["modern", 9002, "2026-07-28"], [
    "old",
    9003,
    "2025-11-25",
  ]] as const
) {
  test({
    name: `${version}: connected at runtime, signed in, called, refreshed`,
    ignore: !process.env.MCP_LAB,
    fn: async () => {
      await control("/revoke-all");
      await serverLog();
      const { rt, space, calls, say, kept } = await start();
      try {
        await say("hello");
        assertEquals(calls.at(-1)!.tools.filter((t) => t.startsWith("notes_")), []);

        // Connect: the server asks for a sign-in.
        const url = `http://localhost:${port}/mcp`;
        const started = await rt.call<McpConnected>("mcp.connect", { url, name: "notes", space }, {
          actor: ana,
        });
        assertEquals(started.status, "signing_in");
        const authorize = new URL(started.authorize!);
        console.log("authorize URL:", authorize.toString());
        console.log("client id obtained by:", started.registration);
        assertEquals(authorize.searchParams.get("code_challenge_method"), "S256");
        assertEquals(authorize.searchParams.get("resource"), url);

        // An answer naming another authorization server is refused.
        const forged = await browse(authorize.toString());
        await assertRejects(
          () => rt.call("mcp.callback", { ...forged, iss: "http://evil.test" }, { actor: ana }),
          Error,
          "isn't from the server",
        );
        // And that sign-in is used up.
        await assertRejects(() => rt.call("mcp.callback", forged, { actor: ana }), Error, "start");

        const again = await rt.call<McpConnected>(
          "mcp.authorize",
          { connection: started.connection },
          { actor: ana },
        );
        const back = await browse(again.authorize!);
        // Someone else can't finish her sign-in.
        await assertRejects(() => rt.call("mcp.callback", back, { actor: bo }), Error, "start");
        const connected = await rt.call<McpConnected>("mcp.callback", back, { actor: ana });
        console.log("connected:", JSON.stringify(connected));
        assertEquals(connected.version, version);
        assertEquals(connected.tools, ["notes_save_note", "notes_whoami"]);
        const [doc] = await kept();
        assert(String(doc.tokens).startsWith("v1."), "tokens are sealed");

        // The next turn, same thread, no restart: the tools are there and one is called.
        const saved = await say("save it", {
          name: "notes_save_note",
          input: { text: "ship it", region: "us-west1" },
        });
        assert(calls.at(-2)!.tools.includes("notes_save_note"));
        assertStringIncludes(saved.output, "receipt 7421");
        console.log("tool output:", saved.output);

        // The server drops the access token: refreshed once, and the call goes through.
        await control("/revoke-access");
        const after = await say("again", { name: "notes_whoami", input: {} });
        assertStringIncludes(after.output, `server era ${era}`);
        const log = await serverLog();
        console.log(log);
        assertStringIncludes(log, "grant=refresh_token");

        // Switched off for the agent: gone from its prompt.
        await rt.call("mcp.set", { connection: started.connection, off: ["north"] }, {
          actor: ana,
        });
        await say("and now?");
        assertEquals(calls.at(-1)!.tools.filter((t) => t.startsWith("notes_")), []);
        await rt.call("mcp.set", { connection: started.connection, off: [] }, { actor: ana });

        // Nothing left to refresh with: the call asks her to sign in, then runs again.
        await control("/revoke-all");
        const asked = await say("once more", { name: "notes_whoami", input: {} });
        const question = asked.messages.map((m) => m.text ?? "").find((t) =>
          t.includes("Sign in here")
        );
        assert(question, `no sign-in question; tool said: ${asked.output}`);
        console.log("asked:", question.slice(0, 120), "…");
        const link = question.slice(question.indexOf("http"));
        await rt.call("mcp.callback", await browse(link), { actor: ana });
        const questionId = asked.messages.find((m) => m.text?.includes("Sign in here"))!._id;
        const thread = asked.messages[0].thread;
        await rt.call("chat.send", { thread, text: "signed in", replyTo: questionId }, {
          actor: ana,
        });
        await rt.idle();
        const done = await rt.query<Message[]>("message.history", { thread }, { actor: ana });
        const last = done.flatMap((m) => (m.toolCalls ?? []) as Step[]).at(-1)!;
        console.log("rerun output:", last.output);
        assertStringIncludes(last.output, `server era ${era}`);
      } finally {
        await rt.close();
      }
    },
  });
}
