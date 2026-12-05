/**
 * Connections' tools, as a chat tool source: asked each turn, from what's
 * stored (never the network). A person's connections are theirs in turns that
 * work for them; a shared one is anyone's in its space. When a call needs a
 * sign-in (or more access), its person is asked to, and the call runs again.
 */
import { personOf } from "../../../../runtime/mod.ts";
import type { Tool, ToolContext, ToolSource } from "../../chat/contract.ts";
import type { McpTool } from "../contract.ts";
import type { Connection } from "../collections/connection.ts";
import { usable } from "../actions/call.ts";
import { connections } from "../shared/session.ts";

const toolOf = (doc: Connection, tool: McpTool): Tool => ({
  description: tool.description,
  input: tool.input,
  ...(tool.annotations ? { annotations: tool.annotations } : {}),
  run: async (args: Record<string, unknown>, ctx: ToolContext) => {
    const call = () =>
      ctx.call<string>("mcp.call", { connection: doc._id, tool: tool.name, arguments: args });
    try {
      return await call();
    } catch (error) {
      const code = (error as { code?: string }).code;
      const asks = code === "mcp_signin" || code === "mcp_scope";
      if (!asks || !ctx.ask || ctx.answer || personOf(ctx.actor) !== doc.person) throw error;
      const { authorize } = await ctx.call<{ authorize: string }>("mcp.authorize", {
        connection: doc._id,
      });
      ctx.ask({
        to: doc.person,
        text: `${(error as Error).message}. Sign in here, then answer: ${authorize}`,
      });
      return "Waiting for the person to sign in.";
    }
  },
});

export const connectionTools: ToolSource = {
  async tools({ agent }, ctx) {
    if (!ctx.in || !personOf(ctx.actor)) return {};
    const found = await connections(ctx).find({ in: ctx.in });
    const mine = personOf(ctx.actor);
    // Their own first: a shared one of the same name doesn't take their names.
    found.sort((a, b) =>
      Number(b.person === mine) - Number(a.person === mine) || (a._id < b._id ? -1 : 1)
    );
    const tools: Record<string, Tool> = {};
    for (const doc of found) {
      if (doc.status === "signing_in" || doc.off?.includes(agent) || !await usable(ctx, doc)) {
        continue;
      }
      for (const tool of doc.tools ?? []) tools[tool.as] ??= toolOf(doc, tool);
    }
    return tools;
  },
};
