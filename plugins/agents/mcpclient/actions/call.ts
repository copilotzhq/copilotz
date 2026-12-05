/**
 * `mcp.call`: one call of a connection's tool. Recorded, so a retried turn
 * that already made it gets the result back instead of calling twice. Only
 * whom the connection is for may: its person (or an agent working for them),
 * anyone in the space once shared; an agent only where it's connected, and
 * not one it's off for.
 */
import { type Context, defineAction, failure, personOf } from "../../../../runtime/mod.ts";
import { may } from "../../../access/spaces/contract.ts";
import type { Connection } from "../collections/connection.ts";
import { connections, using } from "../shared/session.ts";
import { settingsOf } from "../shared/settings.ts";

export async function usable(ctx: Context, doc: Connection): Promise<boolean> {
  const actor = ctx.actor;
  const person = personOf(actor);
  if (!actor || !person) return false;
  if (actor.kind === "agent" && (ctx.in !== doc.in || doc.off?.includes(actor.id))) return false;
  if (doc.person === person) return await may(ctx, "read", doc.in);
  return !!doc.shared && await may(ctx, "read", doc.in);
}

type Content = { type: string; text?: string };

/** A tool's result as text: its text, else its structured content. */
function textOf(result: { content?: Content[]; structuredContent?: unknown }): string {
  const said = (result.content ?? []).map((c) =>
    c.type === "text" ? c.text ?? "" : `[${c.type} content left out]`
  ).join("\n");
  return said ||
    (result.structuredContent !== undefined ? JSON.stringify(result.structuredContent) : "Done.");
}

export const callAction = defineAction({
  description: "Calls a tool of a connected MCP server",
  input: {
    type: "object",
    properties: {
      connection: { type: "string", maxLength: 64 },
      tool: { type: "string", maxLength: 500 },
      arguments: { type: "object" },
    },
    required: ["connection", "tool"],
    additionalProperties: false,
  },
  allow: (actor) => !!personOf(actor),
  run: async (ctx, input): Promise<string> => {
    const doc = await connections(ctx).findOne({ _id: input.connection });
    if (!doc || !await usable(ctx, doc)) {
      throw failure("not_found", "No such connection here", { public: true });
    }
    const tool = doc.tools?.find((t) => t.name === input.tool);
    if (!tool) throw failure("not_found", "The server lists no such tool", { public: true });
    const result = await using(
      ctx,
      doc,
      (session) => session.call(tool, (input.arguments ?? {}) as Record<string, unknown>),
    );
    const text = textOf(result);
    const { maxResult } = settingsOf(ctx);
    if (new TextEncoder().encode(text).byteLength > maxResult) {
      throw failure("too_large", "The result is too large: ask for less", { public: true });
    }
    if (result.isError) throw failure("mcp_tool", text, { public: true });
    return text;
  },
});
