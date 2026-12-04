/**
 * A native agent's permission requests (`session/request_permission`): the
 * agent's own tools, the session's MCP server's, are allowed; anything else
 * is refused. Gemini's (Antigravity) names `pairz/terminal` an `execute`:
 * still ours, so allowed; its own `command` stays refused.
 */
import { assertEquals } from "@std/assert";
import { permit } from "../computers/program/agents/permission.ts";
import { test } from "../../../testing/mod.ts";

const TOOLS = new Set(["terminal", "start_job", "preview", "read_file"]);
const OPTIONS = [
  { optionId: "yes", kind: "allow_once" },
  { optionId: "always", kind: "allow_always" },
  { optionId: "no", kind: "reject_once" },
];
const asked = (toolCall: Record<string, unknown>) => {
  const refused: string[] = [];
  const { outcome } = permit({ toolCall, options: OPTIONS }, TOOLS, (line) => refused.push(line));
  return outcome.outcome === "selected" ? outcome.optionId : outcome.outcome;
};

test("the session's tools, named with its server, are allowed whatever kind the agent gives them", () => {
  assertEquals(asked({ toolCallId: "c1", title: "pairz/terminal", kind: "execute" }), "yes");
  assertEquals(asked({ toolCallId: "c2", title: "mcp__pairz__start_job", kind: "execute" }), "yes");
  assertEquals(
    asked({ toolCallId: "c3", title: "preview (pairz MCP Server)", kind: "fetch" }),
    "yes",
  );
  assertEquals(asked({ toolCallId: "c4", title: "pairz/read_file", kind: "read" }), "yes");
});

test("named alone, a tool is the session's only when it doesn't say it reads, edits, runs or fetches", () => {
  assertEquals(asked({ toolCallId: "c5", title: "terminal" }), "yes");
  assertEquals(asked({ toolCallId: "c6", title: "terminal", kind: "other" }), "yes");
  assertEquals(asked({ toolCallId: "terminal-1712", kind: null }), "yes");
  // A native agent's own tool can go by a plain name: refused once it says it runs something.
  assertEquals(asked({ toolCallId: "c7", title: "terminal", kind: "execute" }), "no");
});

test("the agent's own tools, and anything else, are refused", () => {
  assertEquals(asked({ toolCallId: "c8", title: "command", kind: "execute" }), "no");
  assertEquals(asked({ toolCallId: "c9", title: "other/terminal", kind: "execute" }), "no");
  assertEquals(asked({ toolCallId: "c10", title: "pairz/rm_everything", kind: "execute" }), "no");
  assertEquals(asked({ toolCallId: "c11", title: "read_url", kind: "fetch" }), "no");
});
