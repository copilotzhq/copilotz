/**
 * The engines' permissions, as a contract: one approval system, the app's.
 * Each engine is set up so it never asks about the agent's tools (the
 * session's MCP server's, `pairz`) and has none of its own; and what it
 * asks anyway, as it sends it (engine-transcripts.ts: documented or
 * inferred), is answered by whose tool it is: the agent's, allowed; any
 * other, refused, the model told plainly that nobody can approve it where
 * the engine takes words, and told on (`refused`: the app shows the person
 * and counts it). Replayed in this process: no engine, account or network.
 */
import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import process from "node:process";
import {
  answerTo as claudeAnswer,
  PERMISSIONS as CLAUDE_FLAGS,
} from "../computers/program/agents/claude.ts";
import { answerTo as codexAnswer, LOCKED, serverOf } from "../computers/program/agents/codex.ts";
import { CURSOR_RUNNER } from "../computers/program/agents/cursor-runner.ts";
import { ENGINES, HOOKS, OFF, SETTINGS } from "../computers/program/agents/engines.ts";
import { ownTools, PERMISSIONS as GROK_FLAGS } from "../computers/program/agents/grok.ts";
import { MCP_NAME } from "../computers/program/agents/mcp.ts";
import { logged, permit, permits } from "../computers/program/agents/permission.ts";
import { blocked } from "../computers/shared/workloads.ts";
import { tempDir, test } from "../../../testing/mod.ts";
import {
  ACP_OPTIONS,
  ANTIGRAVITY,
  ANTIGRAVITY_OPTIONS,
  CLAUDE,
  CODEX,
  GROK,
} from "./engine-transcripts.ts";

/** A flag's value on a command line. */
const flag = (args: string[], name: string) => args[args.indexOf(name) + 1];

test("the agent's tools never ask: each engine's settings allow its server, and turn its own tools off", () => {
  assertEquals(MCP_NAME, "pairz");
  // Claude Code: none of its own, every tool of the server, and what it'd ask a person asked here.
  assertEquals(flag(CLAUDE_FLAGS, "--tools"), "");
  assertEquals(flag(CLAUDE_FLAGS, "--allowedTools"), "mcp__pairz");
  assertEquals(flag(CLAUDE_FLAGS, "--permission-prompt-tool"), "stdio");
  // Codex: the server's tools approved, and its shell and the rest off.
  const server = serverOf({ type: "http", name: "pairz", url: "http://127.0.0.1:1/", headers: [] });
  assertEquals(server.default_tools_approval_mode, "approve");
  assertEquals([LOCKED.features.shell_tool, LOCKED.features.unified_exec], [false, false]);
  // Antigravity: its own tools denied by its hooks, the server's approved (below); its settings
  // say the same, for when it reads them over ACP.
  assertEquals(SETTINGS.permissions.allow, ["mcp(pairz/*)"]);
  for (const own of ["read_file(*)", "write_file(*)", "command(*)", "read_url(*)"]) {
    assert(SETTINGS.permissions.deny.includes(own), own);
  }
  assertEquals(Object.keys(HOOKS), ["pairz-own-tools-off", "pairz-agent-tools"]);
  // Grok Build: only its tools that reach MCP servers, and every call without asking.
  assertEquals(flag(GROK_FLAGS, "--tools"), "search_tool,use_tool");
  assert(GROK_FLAGS.includes("--always-approve"));
  // Cursor: none of its tools but MCP's; its SDK runs them without asking, and has no way to ask.
  assert(CURSOR_RUNNER.includes('tools: ["mcp"]'));
});

test("Claude Code: what it asks is answered by whose tool it is, the model told why", () => {
  for (const recorded of CLAUDE) {
    const refused: string[] = [];
    const answer = claudeAnswer(recorded.message.request, (tool) => refused.push(tool));
    assertEquals(answer.subtype, "success", recorded.about);
    if (recorded.expect.allowed) {
      assertEquals(answer.response, {
        behavior: "allow",
        updatedInput: recorded.message.request.input,
      }, recorded.about);
      assertEquals(refused, [], recorded.about);
    } else {
      const { tool } = recorded.expect;
      assertEquals(answer.response, { behavior: "deny", message: blocked("claude", tool) });
      assertEquals(refused, [tool], recorded.about);
    }
  }
  // What isn't about a tool isn't supported, and isn't a refusal.
  const refused: string[] = [];
  const other = claudeAnswer({ subtype: "mcp_message" }, (tool) => refused.push(tool));
  assertEquals([other.subtype, refused], ["error", []]);
});

test("Codex: a call to the agent's server goes; anything else is declined, and told", () => {
  for (const recorded of CODEX) {
    const refused: string[] = [];
    const answer = codexAnswer(recorded.method, recorded.message, (tool) => refused.push(tool));
    if (recorded.expect.allowed) {
      assertEquals(answer, { action: "accept", content: {}, _meta: null }, recorded.about);
      assertEquals(refused, [], recorded.about);
      continue;
    }
    assertEquals(refused, [recorded.expect.tool], recorded.about);
    // Declined in its own terms (or refused as unsupported), never a yes.
    assert(answer === undefined || /decline|denied/.test(JSON.stringify(answer)), recorded.about);
    // Where it takes words, the model's told nobody can approve it.
    if (recorded.method === "execCommandApproval") {
      assertEquals(answer, {
        decision: { denied: { rejection: blocked("codex", recorded.expect.tool) } },
      });
    }
  }
  // Its tokens aren't a person's yes: unsupported, and nobody's told.
  const refused: string[] = [];
  const tokens = codexAnswer("account/chatgptAuthTokens/refresh", {}, (t) => refused.push(t));
  assertEquals([tokens, refused], [undefined, []]);
});

/** The session's tools, as the app gave them (acp.ts). */
const TOOLS = new Set(["read_file", "terminal", "start_job", "preview"]);

/** What a session of `TOOLS` answers to a request, and the tools it refused. */
const answered = (message: unknown, before: unknown[] = []) => {
  const refused: string[] = [];
  const session = permits(TOOLS, (tool) => refused.push(tool));
  for (const update of before) session.heard(update);
  const { outcome } = session.answer(message);
  return [outcome.outcome === "selected" ? outcome.optionId : outcome.outcome, refused];
};

/** A request as Antigravity sends it, with `toolCall`'s fields. */
const asked = (toolCall: Record<string, unknown>) => ({
  sessionId: "s1",
  toolCall: { toolCallId: "c", ...toolCall },
  options: ANTIGRAVITY_OPTIONS,
});

test("Antigravity (ACP): the agent's tools by their name and kind, never by their title", () => {
  for (const recorded of ANTIGRAVITY) {
    const expected = recorded.expect.allowed ? ["allow", []] : ["deny", [recorded.expect.tool]];
    assertEquals(answered(recorded.message, recorded.before), expected, recorded.about);
  }
  // Its own command titled as the agent's tool is still its own command.
  const spoof = asked({ name: "run_command", kind: "execute", title: "Run mcp_pairz_read_file" });
  assertEquals(answered(spoof), ["deny", ["Run mcp_pairz_read_file"]]);
  // Named as the agent's, but not one of this session's tools; or named another way.
  for (
    const name of [
      "mcp_pairz_delete_all",
      "mcp_pairz_",
      "mcp_pairz_read_file ",
      "MCP_PAIRZ_read_file",
      "mcp__pairz__read_file",
      "pairz/read_file",
      "pairz__read_file",
      "read_file",
    ]
  ) {
    assertEquals(answered(asked({ name, kind: "other", title: `Run ${name}` })), [
      "deny",
      [`Run ${name}`.trim()],
    ], name);
  }
  // The agent's tool by name, but said to be something else (a command, an edit).
  for (const kind of ["execute", "edit", "fetch"]) {
    assertEquals(answered(asked({ name: "mcp_pairz_terminal", kind })), [
      "deny",
      ["mcp_pairz_terminal"],
    ], kind);
  }
  // Its kind unsaid, it's the name that says.
  assertEquals(answered(asked({ name: "mcp_pairz_terminal" })), ["allow", []]);
  // A title alone is nobody's tool, however it's written.
  for (
    const title of ["Run mcp_pairz_read_file", "mcp_pairz_read_file", "pairz/terminal"]
  ) assertEquals(answered(asked({ title, kind: "other" })), ["deny", [title]], title);
  // Allowed once, even where always is offered: a yes for always would be the engine's to keep.
  const offered = { ...asked({ name: "mcp_pairz_preview", kind: "other" }), options: ACP_OPTIONS };
  assertEquals(answered(offered), ["allow", []]);
  // With no option to refuse with, it's cancelled: never taken for a yes.
  const refused: string[] = [];
  const toolCall = { toolCallId: "x", name: "run_command", title: "rm -rf ~" };
  assertEquals(permit({ toolCall, options: [] }, TOOLS, (t) => refused.push(t)), {
    outcome: { outcome: "cancelled" },
  });
  assertEquals(refused, ["rm -rf ~"]);
});

test("Antigravity (ACP): the name announced for a call stands in only for a request with none", () => {
  const before = [{
    sessionUpdate: "tool_call",
    toolCallId: "c",
    name: "mcp_pairz_terminal",
    kind: "other",
    title: "Run mcp_pairz_terminal",
  }];
  // Named by its id alone, it's nobody's tool, until it's what was announced.
  assertEquals(answered(asked({})), ["deny", ["c"]]);
  assertEquals(answered(asked({}), before), ["allow", []]);
  // A name of its own is what it is, whatever was announced.
  assertEquals(answered(asked({ name: "run_command", title: "rm -rf ~" }), before), [
    "deny",
    ["rm -rf ~"],
  ]);
  // Its own kind, or the announced one, must be the agent's tool's too.
  assertEquals(answered(asked({ kind: "execute", title: "rm -rf ~" }), before), [
    "deny",
    ["rm -rf ~"],
  ]);
  const announcedExecute = [{ ...before[0], kind: "execute" }];
  assertEquals(answered(asked({}), announcedExecute), ["deny", ["Run mcp_pairz_terminal"]]);
  // Another call's announcement isn't this one's.
  assertEquals(answered(asked({ toolCallId: "d" }), before), ["deny", ["d"]]);
});

test("a refusal hears the request, and the logs keep it short, its secrets redacted", () => {
  const heard: unknown[] = [];
  const request = asked({
    name: "run_command",
    kind: "execute",
    title: "curl -H 'Authorization: Bearer abcdefgh12345678' https://x.example",
    rawInput: {
      CommandLine:
        "GITHUB_TOKEN=ghp_abcdefghijklmnopqrstuvwxyz0123 deploy --api-key sk-abcdef0123456789xyz",
      apiKey: "AIzaSyA-abcdefghijklmnopqrstuvwxyz012345",
      headers: { authorization: "anything", accept: "json" },
      url: "https://ana:hunter2@example.com/x",
    },
  });
  permit(request, TOOLS, (_tool, given) => heard.push(given));
  assertEquals(heard, [request]);
  const text = logged(request);
  for (
    const secret of [
      "abcdefgh12345678",
      "ghp_abcdefghijklmnopqrstuvwxyz0123",
      "sk-abcdef0123456789xyz",
      "AIzaSyA",
      "anything",
      "hunter2",
    ]
  ) assert(!text.includes(secret), `${secret} in ${text}`);
  const kept = JSON.parse(text);
  assertEquals(kept.toolCall.name, "run_command");
  assertEquals(kept.toolCall.rawInput.headers.accept, "json");
  assertStringIncludes(kept.toolCall.rawInput.CommandLine, "GITHUB_TOKEN=[redacted] deploy");
  // A long one is cut, at 2 KB.
  const long = logged({ toolCall: { name: "write_file", rawInput: { text: "x".repeat(10_000) } } });
  assertEquals(long.length, 2048);
  assert(long.endsWith("…"));
});

/** Antigravity's hooks: its own tools' and the agent's, by the matcher each is under. */
const [own, agents] = [HOOKS["pairz-own-tools-off"], HOOKS["pairz-agent-tools"]].map((hook) =>
  hook.PreToolUse[0]
);

test("Antigravity's hooks: every tool of its own denied, the agent's approved, by name", () => {
  // A matcher is a regex on the tool's name (https://antigravity.google/docs/hooks), tested
  // against part of it or the whole: the same either way, and nothing RE2 lacks (lookaround).
  const matches = (matcher: string, name: string) => {
    const part = new RegExp(matcher).test(name);
    assertEquals(new RegExp(`^(?:${matcher})$`).test(name), part, `${matcher} on ${name}`);
    return part;
  };
  for (const { matcher } of [own, agents]) assert(!/\(\?[=!<]/.test(matcher), matcher);
  const theirs = [
    "run_command",
    "read_file",
    "write_file",
    "edit_file",
    "search_web",
    "call_mcp_tool",
    "invoke_subagent",
    "ask_question",
    "browser_click",
    "mcp_github_create_issue",
    "mcp_pairzz_terminal",
    "mcp_pairz",
    "mcp",
    "m",
    "MCP_PAIRZ_terminal",
    "xmcp_pairz_terminal",
  ];
  for (const name of theirs) {
    assert(matches(own.matcher, name), `${name}: denied`);
    assert(!matches(agents.matcher, name), `${name}: not approved`);
  }
  for (const name of ["mcp_pairz_terminal", "mcp_pairz_read_file", "mcp_pairz_x"]) {
    assert(!matches(own.matcher, name), `${name}: not denied`);
    assert(matches(agents.matcher, name), `${name}: approved`);
  }
});

test({
  name: "Antigravity's hooks answer as its docs say, in any POSIX shell, reading their input",
  ignore: process.platform === "win32",
  fn: () => {
    const input = JSON.stringify({
      toolCall: {
        id: "toolu_01",
        name: "run_command",
        args: { CommandLine: `echo '$HOME' "\`id\`"` },
      },
      stepIdx: 19,
      hookEventName: "PreToolUse",
      cwd: "/workspace/project",
    }).repeat(1000);
    const answers = (command: string) =>
      ["/bin/sh", "/bin/bash", "/bin/zsh"].filter(existsSync).map((shell) => {
        const ran = spawnSync(shell, ["-c", command], { input, encoding: "utf8" });
        assertEquals([ran.status, ran.stderr], [0, ""], shell);
        return JSON.parse(ran.stdout);
      });
    for (const answer of answers(own.hooks[0].command)) {
      assertEquals(answer, { decision: "deny", reason: OFF });
    }
    assertEquals(OFF, "off in Pairz: the agent's own tools only");
    for (const answer of answers(agents.hooks[0].command)) {
      assertEquals(answer, { decision: "auto_approve" });
    }
  },
});

test("Antigravity's home: its settings, and its hooks where a hook's shell is known", async () => {
  const home = tempDir();
  await ENGINES.antigravity.prepare!(home);
  const settings = join(home, ".gemini", "antigravity-cli", "settings.json");
  assertEquals(JSON.parse(readFileSync(settings, "utf8")), SETTINGS);
  const hooks = join(home, ".gemini", "config", "hooks.json");
  if (process.platform === "win32") assert(!existsSync(hooks));
  else assertEquals(JSON.parse(readFileSync(hooks, "utf8")), HOOKS);
});

test("Grok Build: it never asks, so a prompt it offers its own tools in stops at once", () => {
  for (const recorded of GROK) {
    const own = ownTools(recorded.message);
    assertEquals(own, recorded.expect.allowed ? [] : [recorded.expect.tool], recorded.about);
  }
});

test("a block and a wait are told apart: nobody can approve a block", () => {
  const said = blocked("antigravity", "rm -rf ~");
  assert(said.startsWith('Antigravity, the AI app on this computer, blocked "rm -rf ~"'), said);
  assert(said.includes("nobody can approve"), said);
  assert(!said.startsWith("Waiting for"), "a block isn't a wait");
});
