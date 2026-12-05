/**
 * Using a connection: its token (refreshed when it's about to run out, or when
 * the server refuses it, one refresh at a time, never over a newer one) and a
 * session with its server.
 */
import { type Context, failure } from "../../../../runtime/mod.ts";
import {
  type AccountProvider,
  expiresOf,
  seal,
  SKEW,
  tokens,
  unseal,
} from "../../../access/accounts/contract.ts";
import type { Connection } from "../collections/connection.ts";
import { guarded } from "./http.ts";
import { open, type Session, type Unauthorized } from "./rpc.ts";
import { settingsOf } from "./settings.ts";
import { snapshot } from "./snapshot.ts";

export const connections = (ctx: Context) => ctx.as().db.collection<Connection>("mcpConnection");

export const signInAgain = (name: string) =>
  failure("mcp_signin", `The "${name}" connection needs signing in again`, { public: true });

/** What accounts' token endpoint calls need of a provider. */
export const provider = (
  title: string,
  token: string,
  clientId: string,
  clientSecret?: string,
) => ({ title, oauth: { token, clientId, clientSecret } }) as unknown as AccountProvider;

export async function clientSecretOf(ctx: Context, id: string, kept: unknown) {
  if (!kept) return undefined;
  return (await unseal(settingsOf(ctx).key, `${id}:client`, kept)).access;
}

/** The client secret a connection (or its sign-in) uses at the token endpoint, if any. */
export async function secretOf(
  ctx: Context,
  id: string,
  doc: { registration?: string; issuer?: string; secret?: unknown },
) {
  if (doc.registration === "preregistered") {
    return settingsOf(ctx).clients?.[doc.issuer!]?.clientSecret;
  }
  return await clientSecretOf(ctx, id, doc.secret);
}

const refreshing = new Map<string, Promise<string>>();

function refresh(ctx: Context, id: string): Promise<string> {
  const running = refreshing.get(id);
  if (running) return running;
  const work = once(ctx, id).finally(() => refreshing.delete(id));
  refreshing.set(id, work);
  return work;
}

async function once(ctx: Context, id: string): Promise<string> {
  const settings = settingsOf(ctx);
  const doc = await connections(ctx).findOne({ _id: id });
  if (!doc?.tokens) throw signInAgain(doc?.name ?? id);
  const held = await unseal(settings.key, id, doc.tokens);
  const lose = async () => {
    await connections(ctx).updateOne({ _id: id, rev: doc.rev }, {
      $set: { status: "needs_reconnect" },
      $unset: { tokens: "" },
    });
    return signInAgain(doc.name);
  };
  if (!held.refresh || !doc.tokenEndpoint || !doc.clientId) throw await lose();
  let answer;
  try {
    answer = await tokens(
      guarded(ctx, settings),
      provider(
        doc.name,
        doc.tokenEndpoint,
        doc.clientId,
        await secretOf(ctx, id, doc),
      ),
      { grant_type: "refresh_token", refresh_token: held.refresh, resource: doc.resource! },
    );
  } catch (error) {
    if ((error as { code?: string }).code !== "account_refused") throw error;
    throw await lose();
  }
  const at = Date.now();
  const next = await seal(settings.key, id, {
    access: answer.access_token,
    refresh: answer.refresh_token ?? held.refresh,
    account: held.account,
  });
  const written = await connections(ctx).updateOne({ _id: id, rev: doc.rev }, {
    $set: {
      tokens: next,
      status: "connected",
      expires: new Date(expiresOf(answer, at)).toISOString(),
      refreshed: new Date(at).toISOString(),
    },
    $inc: { rev: 1 },
  });
  if (written.matchedCount) return answer.access_token;
  const now = await connections(ctx).findOne({ _id: id });
  if (!now?.tokens) throw signInAgain(doc.name);
  return (await unseal(settings.key, id, now.tokens)).access;
}

async function tokenOf(ctx: Context, doc: Connection): Promise<string | undefined> {
  if (!doc.tokens) return undefined;
  const held = await unseal(settingsOf(ctx).key, doc._id, doc.tokens);
  const ending = !!doc.expires && Date.parse(doc.expires) - SKEW < Date.now();
  return ending && held.refresh ? await refresh(ctx, doc._id) : held.access;
}

/**
 * Runs `use` in a session with the connection's server. A refused token is
 * refreshed and `use` tried once more: the server refused it before doing
 * anything.
 */
export async function using<T>(
  ctx: Context,
  doc: Connection,
  use: (session: Session) => Promise<T>,
): Promise<T> {
  const settings = settingsOf(ctx);
  if (doc.status === "needs_reconnect") throw signInAgain(doc.name);
  let token = await tokenOf(ctx, doc);
  for (let attempt = 0;; attempt++) {
    let session: Session | undefined;
    try {
      session = await open(
        { url: doc.url, fetch: guarded(ctx, settings), token, maxBytes: settings.maxBytes },
        doc.era,
      );
      return await use(session);
    } catch (error) {
      const code = (error as Unauthorized).code;
      if (code === "mcp_unauthorized" && attempt === 0 && token) {
        token = await refresh(ctx, doc._id);
        continue;
      }
      if (code === "mcp_unauthorized") throw signInAgain(doc.name);
      if (code === "mcp_scope") {
        const scope = /scope="([^"]*)"/.exec((error as Unauthorized).challenge)?.[1];
        await connections(ctx).updateOne({ _id: doc._id }, {
          $set: { wanted: scope?.split(/\s+/).filter(Boolean) ?? [] },
        });
      }
      throw error;
    } finally {
      await session?.close();
    }
  }
}

/** What a snapshot of a session's tools writes on its connection. */
export async function listed(ctx: Context, name: string, session: Session) {
  const { tools, ttlMs } = await session.tools();
  const at = Date.now();
  return {
    status: "connected" as const,
    tools: await snapshot(name, tools, settingsOf(ctx).maxTools),
    era: session.era,
    version: session.version,
    checked: new Date(at).toISOString(),
    ...(ttlMs !== undefined ? { staleAt: new Date(at + ttlMs).toISOString() } : {}),
  };
}
