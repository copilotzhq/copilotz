/**
 * A person's Actions over their connections: `mcp.connect` (a server by its
 * address, at runtime), `mcp.authorize` (sign in again, or for more),
 * `mcp.callback` (the authorization server sent them back), `mcp.refresh`,
 * `mcp.set` (off for some agents, shared with the space) and
 * `mcp.disconnect`. Unrecorded where a token, a code or a state goes through.
 */
import {
  type Context,
  defineAction,
  failure,
  inPerson,
  personOf,
} from "../../../../runtime/mod.ts";
import { digest, seal } from "../../../access/accounts/contract.ts";
import { must } from "../../../access/spaces/contract.ts";
import type { McpConnected } from "../contract.ts";
import type { Connection } from "../collections/connection.ts";
import { guarded, reachable } from "../shared/http.ts";
import { open, type Unauthorized } from "../shared/rpc.ts";
import { connections, listed } from "../shared/session.ts";
import { settingsOf } from "../shared/settings.ts";
import { begin, check, finish, type Returned } from "../shared/signin.ts";

const text = (maxLength: number) => ({ type: "string", maxLength }) as const;

async function own(ctx: Context, id: string): Promise<Connection> {
  const doc = await connections(ctx).findOne({ _id: id });
  if (!doc || doc.person !== personOf(ctx.actor)) {
    throw failure("not_found", "No such connection of yours", { public: true });
  }
  return doc;
}

export const connectAction = defineAction({
  description: "Connects an MCP server, so agents in a space can use its tools",
  record: false,
  input: {
    type: "object",
    properties: {
      url: text(2000),
      name: { type: "string", pattern: "^[a-z][a-z0-9-]{0,23}$" },
      space: text(200),
      shared: { type: "boolean" },
      /** For a server without OAuth: a token pasted in. */
      token: text(8000),
      /** For an authorization server that registers no clients by itself. */
      clientId: text(500),
      clientSecret: text(2000),
    },
    required: ["url", "name", "space"],
    additionalProperties: false,
  },
  allow: inPerson,
  run: async (ctx, input): Promise<McpConnected> => {
    const { url, name, space, shared, token, clientId, clientSecret } = input;
    const person = ctx.actor!.id;
    await must(ctx, shared ? "manage" : "write", space, "You can't connect servers there.");
    const settings = settingsOf(ctx);
    if (!URL.canParse(url)) throw failure("invalid", "That isn't an address", { public: true });
    const address = new URL(url);
    address.hash = "";
    await reachable(address, settings);
    const _id = (await digest(`${person}\n${space}\n${name}`)).slice(0, 32);
    const doc: Connection = {
      _id,
      person,
      in: space,
      name,
      url: address.toString(),
      status: "signing_in",
      ...(shared ? { shared: true } : {}),
      off: [],
      rev: 0,
      ...(token
        ? { tokens: await seal(settings.key, _id, { access: token, account: "pasted" }) }
        : {}),
    };
    try {
      const session = await open({
        url: doc.url,
        fetch: guarded(ctx, settings),
        token,
        maxBytes: settings.maxBytes,
      });
      const found = await listed(ctx, name, session).finally(() => session.close());
      await connections(ctx).replaceOne({ _id }, { ...doc, ...found }, { upsert: true });
      return {
        connection: _id,
        status: "connected",
        version: found.version,
        tools: found.tools.map((t) => t.as),
      };
    } catch (error) {
      if ((error as Unauthorized).code !== "mcp_unauthorized") throw error;
      if (token) throw failure("mcp_auth", "The server refused that token", { public: true });
      const started = await begin(ctx, doc, { clientId, clientSecret });
      await connections(ctx).replaceOne({ _id }, doc, { upsert: true });
      return started;
    }
  },
});

export const authorizeAction = defineAction({
  description: "Starts signing in to a connection's server again, or for more access",
  record: false,
  input: {
    type: "object",
    properties: { connection: text(64) },
    required: ["connection"],
    additionalProperties: false,
  },
  // The person, or an agent working for them, which only gets the link to hand them.
  allow: (actor) => !!personOf(actor),
  run: async (ctx, input): Promise<McpConnected> => begin(ctx, await own(ctx, input.connection)),
});

export const callbackAction = defineAction({
  description: "Finishes signing in to an MCP server, once its authorization server answered",
  record: false,
  input: {
    type: "object",
    properties: { state: text(500), code: text(4096), iss: text(2000), error: text(200) },
    additionalProperties: false,
  },
  allow: inPerson,
  run: (ctx, input): Promise<McpConnected> => finish(ctx, input as Returned),
});

export const refreshAction = defineAction({
  description: "Asks a connection's server for its tools again",
  record: false,
  input: {
    type: "object",
    properties: { connection: text(64) },
    required: ["connection"],
    additionalProperties: false,
  },
  allow: inPerson,
  run: async (ctx, input) => check(ctx, (await own(ctx, input.connection))._id),
});

export const setAction = defineAction({
  description: "Switches a connection off for some agents, or shares it with its space",
  input: {
    type: "object",
    properties: {
      connection: text(64),
      off: { type: "array", items: text(100), maxItems: 100 },
      shared: { type: "boolean" },
    },
    required: ["connection"],
    additionalProperties: false,
  },
  allow: inPerson,
  run: async (ctx, input) => {
    const doc = await own(ctx, input.connection);
    if (input.shared) await must(ctx, "manage", doc.in, "Only who manages the space shares there.");
    const { off, shared } = input;
    await connections(ctx).updateOne({ _id: doc._id }, {
      $set: { ...(off ? { off: [...off] } : {}), ...(shared !== undefined ? { shared } : {}) },
    });
    return {};
  },
});

export const disconnectAction = defineAction({
  description: "Removes a connection and its tokens",
  input: {
    type: "object",
    properties: { connection: text(64) },
    required: ["connection"],
    additionalProperties: false,
  },
  allow: inPerson,
  run: async (ctx, input) => {
    const doc = await own(ctx, input.connection);
    await connections(ctx).deleteOne({ _id: doc._id });
    return {};
  },
});
