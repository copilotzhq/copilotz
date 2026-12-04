/**
 * What a native agent may do, when it asks (`session/request_permission`):
 * call the agent's own tools (the session's MCP server's), and nothing
 * else. Its own tools (files, commands, the web) are refused: they're off
 * in its settings too, and what it asks about that isn't plainly one of the
 * agent's tools is refused as well (fail closed).
 *
 * ACP says no more of a tool call than its id, title and kind. One named
 * with the session's server (`pairz/terminal`, `mcp__pairz__terminal`,
 * `terminal (pairz MCP Server)`) is the agent's, whatever kind the native
 * agent gives it: Gemini's says a `terminal` is `execute`, and it's ours,
 * asking its own person through the app where the app says so. One named
 * alone (`lookup`, `lookup-1712…`) is the agent's only when its kind is
 * unsaid or `other` (never reading, editing, running or fetching), since
 * a native agent's own tools can go by such names.
 */
import { MCP_NAME } from "./mcp.ts";

// deno-lint-ignore no-explicit-any
type Json = any;

/** What the agent asked about, as `tools` names it, if it's one of them. */
function toolOf(call: Json, tools: Set<string>): string | undefined {
  const server = MCP_NAME;
  const names = [call?.title, call?.toolCallId].filter((n) => typeof n === "string") as string[];
  // Named with the session's server: the agent's tool, whatever its kind.
  for (const said of names) {
    const forms = [
      said.replace(new RegExp(`^(?:mcp__)?${server}(?:__|/|\\.|:)`), ""),
      said.replace(new RegExp(`\\s*\\(${server}(?: MCP Server)?\\)$`, "i"), ""),
    ];
    for (const form of forms) if (form !== said && tools.has(form)) return form;
  }
  // Named alone: only when it says it neither reads, edits, runs nor fetches.
  if (call?.kind !== undefined && call.kind !== null && call.kind !== "other") return undefined;
  for (const said of names) {
    for (const form of [said, said.replace(/-\d+$/, "")]) if (tools.has(form)) return form;
  }
}

/** The answer to a permission request: allowed once for the agent's tools, else refused. */
export function permit(
  params: Json,
  tools: Set<string>,
  log: (line: string) => void,
): { outcome: { outcome: "selected"; optionId: string } | { outcome: "cancelled" } } {
  const tool = toolOf(params?.toolCall, tools);
  const options: Json[] = Array.isArray(params?.options) ? params.options : [];
  const kinds = tool ? ["allow_once", "allow_always"] : ["reject_once", "reject_always"];
  if (!tool) log(`refused: ${String(params?.toolCall?.title ?? "a tool call").slice(0, 120)}`);
  for (const kind of kinds) {
    const option = options.find((o) => o?.kind === kind && typeof o.optionId === "string");
    if (option) return { outcome: { outcome: "selected", optionId: option.optionId } };
  }
  return { outcome: { outcome: "cancelled" } };
}
