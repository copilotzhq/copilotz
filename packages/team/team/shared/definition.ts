/**
 * An agent someone made, as chat uses it (and shows it: its name and emoji,
 * where it belongs). The org's version of one of the app's (`base`, the
 * app's) says only what the org changed, over the app's: no model of its own,
 * so the app's, and its tiers, choose it; and of its tools, only those it
 * added to the app's and took away (`ToolChanges`), so tools the app adds
 * later reach it.
 */
import type { Effort } from "pairz/plugins/models/contract";
import type { Agent } from "pairz/plugins/agents/contract";
import type { AgentDoc } from "../collections/agent.ts";

/** What the org's version of one of the app's agents changed of its tools: added, taken away. */
export type ToolChanges = { add?: string[]; remove?: string[] };

/**
 * The tools an agent has: the app's (`defaults`, for the org's version of
 * one of its agents) without those taken away, then those added. A whole
 * list kept as it was before rc.83 reads as the app's plus what the list
 * has beyond them: nothing's taken away, since which were on purpose can't
 * be told. One people made keeps its own list (no defaults).
 */
export function toolsOf(saved: string[] | ToolChanges, defaults: string[] = []): string[] {
  const { add = [], remove = [] } = Array.isArray(saved) ? { add: saved } : saved;
  return [...new Set([...defaults.filter((tool) => !remove.includes(tool)), ...add])];
}

/** What `tools` changes of the app's (`defaults`): as the org's version of an agent keeps it. */
export const toolChanges = (tools: string[], defaults: string[] = []): ToolChanges => ({
  add: tools.filter((tool) => !defaults.includes(tool)),
  remove: defaults.filter((tool) => !tools.includes(tool)),
});

export const definitionOf = (doc: AgentDoc, base?: Agent): Agent =>
  ({
    instructions: doc.instructions,
    ...(base ? {} : { model: doc.model ?? "" }),
    ...(doc.effort && !base ? { effort: doc.effort as Effort } : {}),
    ...(doc.tools ? { tools: toolsOf(doc.tools, base?.tools) } : {}),
    ...(doc.description ? { description: doc.description } : {}),
    ...(doc.name !== doc._id || base ? { name: doc.name } : {}),
    ...(doc.icon ? { icon: doc.icon } : {}),
    ...(doc.in ? { in: doc.in } : {}),
    ...(doc.like ? { like: doc.like } : {}),
  }) as Agent;
