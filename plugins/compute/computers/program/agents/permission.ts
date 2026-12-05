/**
 * Whose a tool is, when an engine asks before using one: the agent's (the
 * session's MCP server's, `pairz`), or the engine's own. There's one
 * approval system, the app's: an agent's tool that needs a person's yes
 * asks them in the conversation, as it does on any model. So an engine
 * never asks about the agent's tools: each one is set up to run them
 * without asking (engines.ts and the adapters), and its own tools are off.
 * What still comes is answered by whose the tool is, never by what it says
 * it does: the agent's, allowed; anything else, refused and told
 * (`refused`: the app says so in the conversation), with what was asked on
 * the logs (`logged`).
 *
 * Each engine names a server's tool its own way, and only that way is
 * taken: Claude Code `mcp__pairz__terminal` and Grok Build
 * `pairz__terminal` (`ours`), Antigravity `mcp_pairz_terminal`
 * (`agentTool`). A name without the server (`terminal`) could be the
 * engine's own, and is refused.
 */
import { MCP_NAME } from "./mcp.ts";

// deno-lint-ignore no-explicit-any
type Json = any;

/**
 * A tool named with the session's server, as Claude Code names it in its
 * `tool_name` (`mcp__pairz__terminal`) and Grok Build in its output
 * (`pairz__terminal`).
 */
const OURS = new RegExp(`^(?:mcp__)?${MCP_NAME}__\\S+$`, "i");

/** Whether a tool, as Claude Code or Grok Build names it, is one of the agent's (the session's server's). */
export const ours = (name: unknown): boolean => typeof name === "string" && OURS.test(name.trim());

/**
 * How Antigravity names one of the agent's tools: an MCP server's tool,
 * loaded eagerly, is `mcp_<server>_<tool>`
 * (https://antigravity.google/docs/mcp#tool-loading-lazy-vs-eager), and the
 * servers a client gives in `session/new` are loaded eagerly
 * (https://github.com/google-antigravity/antigravity-cli/issues/1530).
 */
export const ANTIGRAVITY_PREFIX = `mcp_${MCP_NAME}_`;

/** Whether `name` is exactly one of the session's `tools` as Antigravity names it: `mcp_pairz_<tool>`. */
export const agentTool = (name: unknown, tools: ReadonlySet<string>): boolean =>
  typeof name === "string" && name.startsWith(ANTIGRAVITY_PREFIX) &&
  tools.has(name.slice(ANTIGRAVITY_PREFIX.length));

/** A tool as a log line or a person reads it: its name, short. */
export const shown = (name: unknown): string =>
  typeof name === "string" && name.trim() ? name.trim().slice(0, 80) : "a tool";

/** What a call was announced as (a `tool_call` update), before a request named it by its id. */
export type Announced = { name?: unknown; kind?: unknown; title?: unknown };

/** Who hears a refusal: the tool, as a person reads it, and the request that asked for it. */
export type Refused = (tool: string, request?: unknown) => void;

/**
 * The answer to ACP's `session/request_permission`, which only Antigravity
 * (`agy acp`) asks: the adapters answer their CLIs themselves, and Cursor's
 * runner never asks. Allowed once for one of the session's `tools`; else
 * refused, and `refused` hears which, with the request.
 *
 * A call is the agent's by what it is, never by its title. Over ACP,
 * Antigravity loads no permission rules from its settings, allow, ask or
 * deny (https://github.com/google-antigravity/antigravity-cli/issues/1966,
 * /1781, /1785), so it asks about the agent's tools too, and its own tools
 * come here unless its hooks deny them first (engines.ts). ACP has no field
 * for a tool's server (https://agentclientprotocol.com/protocol/schema).
 * Antigravity adds the tool's own `name` (`mcp_pairz_read_file`,
 * `run_command`), kinds an MCP tool `other` and titles it "Run <name>"
 * (/1897, /2079); its own `run_command` is kind `execute`, titled with the
 * raw command line (/2079), so a title can say anything ("Run
 * mcp_pairz_terminal" too). So it's the agent's only when its `name` is
 * exactly `mcp_pairz_<tool>` for one of the session's tools, and its kind
 * is unsaid or `other`. A request with no name of its own takes the one
 * Antigravity announced for that call (`announced`), whose kind must pass
 * too. It offers `allow_once` and `reject_once` only (/1897).
 */
export function permit(
  params: Json,
  tools: ReadonlySet<string>,
  refused: Refused,
  announced?: Announced,
): { outcome: { outcome: "selected"; optionId: string } | { outcome: "cancelled" } } {
  const call = params?.toolCall;
  const own = call?.name != null;
  const name = own ? call.name : announced?.name;
  const said = own ? [call?.kind] : [call?.kind, announced?.kind];
  const allowed = agentTool(name, tools) && said.every((kind) => kind == null || kind === "other");
  if (!allowed) {
    const tool = call?.title ?? call?.name ?? announced?.title ?? announced?.name;
    refused(shown(tool ?? call?.toolCallId), params);
  }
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
 * update: its name, kind and title) is remembered, the last few, and
 * stands in only for a request that has no name of its own.
 */
export function permits(tools: ReadonlySet<string>, refused: Refused) {
  const announced = new Map<string, Announced>();
  return {
    /** A `session/update`'s update, as the engine sent it. */
    heard(update: Json) {
      if (update?.sessionUpdate !== "tool_call" || typeof update.toolCallId !== "string") return;
      announced.set(update.toolCallId, {
        name: update.name,
        kind: update.kind,
        title: update.title,
      });
      if (announced.size > 64) announced.delete(announced.keys().next().value!);
    },
    answer(params: Json) {
      const call = params?.toolCall;
      const before = call?.name == null ? announced.get(call?.toolCallId) : undefined;
      return permit(params, tools, refused, before);
    },
  };
}

/** The most of a refused request the logs keep, in characters. */
const LOGGED = 2048;

/** A field whose value is a secret by its name: replaced whole. */
const SECRET_FIELD =
  /token|secret|passw|pwd|api.?key|private.?key|access.?key|^key$|auth|cookie|credential|signature/i;

/** Values in text that look like secrets (a header's, an assignment's, a flag's, a known token's). */
const SECRETS: [RegExp, string][] = [
  [/\b(bearer|basic)(\s+)[\w.~+/=-]{8,}/gi, "$1$2[redacted]"],
  [
    /\b([\w-]*(?:token|secret|passw(?:or)?d|pwd|api[_-]?key|access[_-]?key|private[_-]?key)[\w-]*["']?\s*[=:]\s*["']?)[^\s"'&;,]+/gi,
    "$1[redacted]",
  ],
  [/(--?[\w-]*(?:token|secret|password|key)[\w-]*\s+["']?)[^\s"'-][^\s"']*/gi, "$1[redacted]"],
  [/(\/\/[^/\s:@]+:)[^@\s/]+@/g, "$1[redacted]@"],
  [/\beyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]{8,}/g, "[redacted]"],
  [
    /\b(?:(?:sk|pk|rk)-[\w-]{16,}|gh[pousr]_\w{20,}|github_pat_\w{20,}|AIza[\w-]{30,}|ya29\.[\w.-]{10,}|xox[abprs]-[\w-]{10,}|AKIA[0-9A-Z]{16}|glpat-[\w-]{20,}|npm_\w{30,})/g,
    "[redacted]",
  ],
];

/** `value`, with what looks like a secret in it replaced. */
const scrub = (value: unknown, depth = 0): unknown => {
  if (typeof value === "string") {
    return SECRETS.reduce((text, [secret, kept]) => text.replace(secret, kept), value);
  }
  if (!value || typeof value !== "object") return value;
  if (depth > 16) return "[…]";
  if (Array.isArray(value)) return value.map((item) => scrub(item, depth + 1));
  return Object.fromEntries(
    Object.entries(value).map((
      [key, field],
    ) => [key, SECRET_FIELD.test(key) && field != null ? "[redacted]" : scrub(field, depth + 1)]),
  );
};

/**
 * A refused request as the logs keep it, so a change in how an engine asks
 * shows the next time: its JSON, what looks like a secret replaced
 * (`[redacted]`: a field named like a token or key, a bearer, a known
 * token's shape), at most 2 KB.
 */
export function logged(request: unknown): string {
  let text: string;
  try {
    text = JSON.stringify(scrub(request)) ?? String(request);
  } catch {
    text = String(request);
  }
  return text.length > LOGGED ? `${text.slice(0, LOGGED - 1)}…` : text;
}
