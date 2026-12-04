/**
 * Whose a tool is, when an engine asks before using one: the agent's (the
 * session's MCP server's, `pairz`), or the engine's own. There's one
 * approval system, the app's: an agent's tool that needs a person's yes
 * asks them in the conversation, as it does on any model. So an engine
 * never asks about the agent's tools: each one's settings allow them by the
 * server's name (engines.ts and the adapters), and its own tools are off.
 * What still comes is answered by whose the tool says it is, never by what
 * it says it does: the agent's, allowed; anything else, refused and told
 * (`refused`: the app says so in the conversation).
 *
 * An engine names a server's tool with the server (`pairz/terminal`,
 * `mcp__pairz__terminal`, `pairz__terminal`, `terminal (pairz MCP Server)`);
 * a name without it (`terminal`) could be the engine's own, and is refused.
 * Where the name is free text (ACP's `title`: Antigravity titles its own
 * command with the command), it must be exactly one of the session's tools
 * so named: `pairz/../x` or `pairz:;curl …` names none.
 */
import { MCP_NAME } from "./mcp.ts";

// deno-lint-ignore no-explicit-any
type Json = any;

/** A tool named with the session's server: the tool's own name, captured. */
const OURS = new RegExp(
  `^(?:mcp__)?${MCP_NAME}(?:__|/|\\.|:)(\\S+)$|^(\\S+) \\(${MCP_NAME}(?: MCP Server)?\\)$`,
  "i",
);

/**
 * Whether a tool, as an engine names it, is one of the agent's (the
 * session's server's); given the session's `tools`, exactly one of them.
 */
export const ours = (name: unknown, tools?: ReadonlySet<string>): boolean => {
  const named = typeof name === "string" ? OURS.exec(name.trim()) : null;
  return !!named && (!tools || tools.has(named[1] ?? named[2]));
};

/** A tool as a log line or a person reads it: its name, short. */
export const shown = (name: unknown): string =>
  typeof name === "string" && name.trim() ? name.trim().slice(0, 80) : "a tool";

/**
 * The answer to ACP's `session/request_permission`: allowed once for the
 * session's `tools`, else refused, and `refused` hears which. ACP has no
 * field for a tool's server (https://agentclientprotocol.com/protocol/schema),
 * so it's the names the call has, its title or its `name`: exactly one of
 * the session's tools, named with the server. The engine's own tools don't
 * come here by any name: its settings deny them.
 */
export function permit(
  params: Json,
  tools: ReadonlySet<string>,
  refused: (tool: string) => void,
): { outcome: { outcome: "selected"; optionId: string } | { outcome: "cancelled" } } {
  const call = params?.toolCall;
  const allowed = [call?.title, call?.name].some((name) => ours(name, tools));
  if (!allowed) refused(shown(call?.title ?? call?.name ?? call?.toolCallId));
  const options: Json[] = Array.isArray(params?.options) ? params.options : [];
  const kinds = allowed ? ["allow_once", "allow_always"] : ["reject_once", "reject_always"];
  for (const kind of kinds) {
    const option = options.find((o) => o?.kind === kind && typeof o.optionId === "string");
    if (option) return { outcome: { outcome: "selected", optionId: option.optionId } };
  }
  return { outcome: { outcome: "cancelled" } };
}

/**
 * A session's answers to its engine's `session/request_permission`s, for
 * its `tools`. A request may name a call by its id alone (as ACP's own
 * example does): what the engine announced of each call (a `tool_call`
 * update: its title, its name) is remembered, the last few, and stands in
 * only for a request that names it no other way.
 */
export function permits(tools: ReadonlySet<string>, refused: (tool: string) => void) {
  const announced = new Map<string, Json>();
  return {
    /** A `session/update`'s update, as the engine sent it. */
    heard(update: Json) {
      if (update?.sessionUpdate !== "tool_call" || typeof update.toolCallId !== "string") return;
      announced.set(update.toolCallId, { title: update.title, name: update.name });
      if (announced.size > 64) announced.delete(announced.keys().next().value!);
    },
    answer(params: Json) {
      const call = params?.toolCall;
      if (call?.title != null || call?.name != null) return permit(params, tools, refused);
      const known = announced.get(call?.toolCallId);
      return permit({ ...params, toolCall: { ...call, ...known } }, tools, refused);
    },
  };
}
