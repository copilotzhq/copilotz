/**
 * A server's tools as a connection keeps them: names models take
 * (`<connection>_<tool>`, 64 at most), descriptions marked as the outside
 * server's, and none whose schema or `x-mcp-header` isn't usable.
 */
import type { McpTool } from "../contract.ts";
import { digest } from "../../../access/accounts/contract.ts";
import { mirrored } from "./rpc.ts";

const NAME = 64;
const DESCRIPTION = 1500;
const SCHEMA = 20_000;
const HEADER = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;

// deno-lint-ignore no-explicit-any
type Json = any;

function usableHeaders(schema: Json): boolean {
  const found = mirrored(schema);
  const names = found.map((f) => f.header.toLowerCase());
  return found.every((f) => HEADER.test(f.header)) && new Set(names).size === names.length;
}

export async function snapshot(
  connection: string,
  listed: Json[],
  max: number,
): Promise<McpTool[]> {
  const tools: McpTool[] = [];
  const taken = new Set<string>();
  for (const tool of listed) {
    if (tools.length >= max) break;
    if (typeof tool?.name !== "string" || !tool.name) continue;
    const input = tool.inputSchema;
    if (!input || input.type !== "object" || JSON.stringify(input).length > SCHEMA) continue;
    if (!usableHeaders(input)) continue;
    let as = `${connection}_${tool.name.replace(/[^A-Za-z0-9_-]/g, "_")}`;
    if (as.length > NAME || taken.has(as)) {
      as = `${as.slice(0, NAME - 9)}_${(await digest(tool.name)).slice(0, 8)}`;
    }
    if (taken.has(as)) continue;
    taken.add(as);
    const hints = tool.annotations ?? {};
    const annotations = Object.fromEntries(
      (["readOnly", "destructive", "idempotent", "openWorld"] as const).flatMap((key) =>
        typeof hints[`${key}Hint`] === "boolean" ? [[key, hints[`${key}Hint`]]] : []
      ),
    );
    tools.push({
      as,
      name: tool.name,
      description: `From "${connection}", an outside MCP server: ${
        String(tool.description ?? tool.title ?? tool.name)
      }`.slice(0, DESCRIPTION),
      input,
      ...(Object.keys(annotations).length ? { annotations } : {}),
    });
  }
  return tools.sort((a, b) => a.as < b.as ? -1 : 1);
}
