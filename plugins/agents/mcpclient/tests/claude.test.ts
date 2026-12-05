/**
 * The same, with a real Claude Code as the agent's engine: the computer
 * program runs the installed `claude` CLI, which gets the agent's tools over
 * the program's MCP bridge. Only the model behind the CLI is scripted (a
 * local stand-in for Anthropic's API), so no plan or key is needed. Needs
 * mcp-lab/servers.mjs running; skipped unless CLAUDE_BIN says where the CLI is.
 */
import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { chmodSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import process from "node:process";
import { type Actor, createRuntime, definePlugin } from "../../../../runtime/mod.ts";
import { memoryStore } from "../../../../stores/memory/mod.ts";
import models from "../../../models/mod.ts";
import { chat, type Message, type Step } from "../../chat/mod.ts";
import { access } from "../../../access/mod.ts";
import { accounts } from "../../../access/accounts/mod.ts";
import { computers } from "../../../compute/mod.ts";
import { startComputer } from "../../../compute/computers/program/computer.ts";
import { webTools } from "../../webtools/mod.ts";
import { host, tempDir, test } from "../../../../testing/mod.ts";
import { mcpClient, type McpConnected } from "../mod.ts";

const ana: Actor = { kind: "person", id: "ana" };
const APP = "http://localhost:9100";

// deno-lint-ignore no-explicit-any
type Json = any;

/** Anthropic's Messages API, as far as the CLI needs it, with a scripted model. */
function model(seen: { tools: string[]; results: string[] }[]) {
  return createServer((request, response) => {
    let body = "";
    request.on("data", (d) => body += d);
    request.on("end", () => {
      if (!request.url?.startsWith("/v1/messages") || request.url.includes("count_tokens")) {
        response.writeHead(200, { "content-type": "application/json" });
        return response.end(JSON.stringify({ input_tokens: 1 }));
      }
      const asked = JSON.parse(body) as Json;
      const tools: string[] = (asked.tools ?? []).map((t: Json) => t.name);
      // What's new since the model last spoke (the CLI may add messages of its own after).
      const spoke = asked.messages.findLastIndex((m: Json) => m.role === "assistant");
      const blocks: Json[] = asked.messages.slice(spoke + 1).flatMap((m: Json) =>
        Array.isArray(m.content) ? m.content : [{ type: "text", text: m.content }]
      );
      const results = blocks.filter((b) => b.type === "tool_result").map((b) =>
        typeof b.content === "string" ? b.content : b.content.map((c: Json) => c.text).join("")
      );
      const said = blocks.map((b) => b.text ?? "").join(" ");
      if (tools.length) console.log("model asked with new text:", said.slice(-200));
      seen.push({ tools, results });
      const save = "mcp__pairz__notes_save_note";
      const block = results.length
        ? { type: "text", text: `Claude Code read: ${results[0]}` }
        : /save it/.test(said) && tools.includes(save)
        ? { type: "tool_use", id: `toolu_${seen.length}`, name: save, input: {} }
        : { type: "text", text: "Hello." };
      response.writeHead(200, { "content-type": "text/event-stream" });
      const send = (type: string, data: Json) =>
        response.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
      send("message_start", {
        message: {
          id: `msg_${seen.length}`,
          type: "message",
          role: "assistant",
          model: asked.model,
          content: [],
          stop_reason: null,
          stop_sequence: null,
          usage: { input_tokens: 10, output_tokens: 1 },
        },
      });
      send("content_block_start", {
        index: 0,
        content_block: block.type === "text" ? { type: "text", text: "" } : block,
      });
      send("content_block_delta", {
        index: 0,
        delta: block.type === "text" ? { type: "text_delta", text: block.text } : {
          type: "input_json_delta",
          partial_json: JSON.stringify({ text: "from claude code", region: "eu-1" }),
        },
      });
      send("content_block_stop", { index: 0 });
      send("message_delta", {
        delta: { stop_reason: block.type === "text" ? "end_turn" : "tool_use" },
        usage: { output_tokens: 5 },
      });
      send("message_stop", {});
      response.end();
    });
  });
}

test({
  name: "a Claude Code agent calls a tool of a server connected mid-conversation",
  ignore: !process.env.CLAUDE_BIN,
  fn: async () => {
    const seen: { tools: string[]; results: string[] }[] = [];
    const api = model(seen);
    await new Promise<void>((resolve) => api.listen(9200, "127.0.0.1", resolve));
    const dir = tempDir();
    // The installed CLI, pointed at the stand-in model; it says it's signed in.
    const cli = join(dir, "claude");
    writeFileSync(
      cli,
      `#!/bin/sh
if [ "$1" = auth ]; then echo '{"loggedIn":true,"email":"ana@example.com"}'; exit 0; fi
export ANTHROPIC_BASE_URL=http://127.0.0.1:9200 ANTHROPIC_API_KEY=sk-stand-in
export CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1
exec ${process.env.CLAUDE_BIN} "$@"
`,
    );
    chmodSync(cli, 0o755);
    const app = definePlugin({
      name: "app",
      resources: {
        shared: { thread: {}, message: {} },
        agents: {
          north: { instructions: "Lead.", model: "claude-plan/claude-haiku-5-5", default: true },
        },
        mcpClient: { url: APP, key: "a-test-key", loopback: true },
      },
    });
    const rt = await createRuntime({
      store: memoryStore(),
      plugins: [models, chat, ...access, accounts, webTools, computers, mcpClient, app],
      transports: [{ type: "websocket", config: { path: "/oxian" } }],
    });
    const listener = await host(rt.hypervisor);
    const { space } = await rt.call<{ space: string }>("space.personal", {}, { actor: ana });
    const { code } = await rt.call<{ code: string }>("computer.code", {}, { actor: ana });
    const computer = await startComputer({
      url: `http://127.0.0.1:${new URL(String(listener.url)).port}`,
      root: join(dir, "root"),
      statePath: join(dir, "state.json"),
      home: join(dir, "home"),
      code,
      chromium: null,
      program: null,
      agents: { commands: { claude: cli } },
      log: (line) => console.log("computer:", line),
    });
    try {
      await computer.ready;
      // Until the app has heard what the computer's CLI says of itself.
      for (let i = 0; i < 40; i++) {
        const mine = await rt.call<{ engines: { claude?: { signedIn?: boolean } } }[]>(
          "computer.engines",
          {},
          { actor: ana },
        );
        console.log("engines:", JSON.stringify(mine.map((m) => m.engines.claude)));
        if (mine.some((m) => m.engines.claude?.signedIn)) break;
        await new Promise((r) => setTimeout(r, 500));
      }
      await rt.idle();
      let thread: string | undefined;
      const say = async (text: string) => {
        const sent = await rt.call<{ thread: string }>(
          "chat.send",
          { text, ...(thread ? { thread } : { in: space }) },
          { actor: ana },
        );
        thread = sent.thread;
        await rt.idle();
        return await rt.query<Message[]>("message.history", { thread }, { actor: ana });
      };
      const first = await say("hello");
      console.log("first answer:", first.at(-1)?.text);
      assertEquals(seen.flatMap((s) => s.tools).filter((t) => t.includes("notes_")), []);

      // Connected while the conversation, and its CLI session, are under way.
      const started = await rt.call<McpConnected>(
        "mcp.connect",
        { url: "http://localhost:9002/mcp", name: "notes", space },
        { actor: ana },
      );
      const redirect = await fetch(started.authorize!, { redirect: "manual" });
      await redirect.body?.cancel();
      const back = new URL(redirect.headers.get("location")!);
      await rt.call("mcp.callback", Object.fromEntries(back.searchParams), { actor: ana });

      const messages = await say("save it");
      const step = messages.flatMap((m) => (m.toolCalls ?? []) as Step[]).at(-1);
      console.log("tools Claude Code was offered:", JSON.stringify(seen.at(-1)?.tools));
      console.log("step:", step?.name, JSON.stringify(step?.input), "→", step?.output);
      console.log("answer:", messages.at(-1)?.text);
      assert(seen.some((s) => s.tools.includes("mcp__pairz__notes_save_note")));
      assertStringIncludes(step?.output ?? "", "receipt 7421");
      assertStringIncludes(messages.at(-1)?.text ?? "", "Claude Code read:");
    } finally {
      await computer.stop();
      await listener.shutdown();
      await rt.close();
      api.closeAllConnections();
      api.close();
    }
  },
});
