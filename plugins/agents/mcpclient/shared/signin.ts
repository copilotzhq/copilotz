/** Starting a sign-in at a server's authorization server, and finishing it. */
import { type Context, failure } from "../../../../runtime/mod.ts";
import {
  challenge,
  codeWord,
  digest,
  expiresOf,
  random,
  seal,
  tokens,
} from "../../../access/accounts/contract.ts";
import type { McpConnected } from "../contract.ts";
import type { Connection, Flow, Registration } from "../collections/connection.ts";
import { discover, register } from "./auth.ts";
import { guarded } from "./http.ts";
import { open, type Unauthorized } from "./rpc.ts";
import { clientSecretOf, connections, listed, provider, secretOf, using } from "./session.ts";
import { appAddress, CALLBACK_PATH, METADATA_PATH, type Settings, settingsOf } from "./settings.ts";

const FLOW_MS = 10 * 60_000;
const bad = (message: string) => failure("mcp_auth", message, { public: true });

type Typed = { clientId?: string; clientSecret?: string };

/** A client id at this authorization server, in the order the proposal gives. */
async function client(
  ctx: Context,
  settings: Settings,
  found: Awaited<ReturnType<typeof discover>>,
  redirect: string,
  address: string,
  typed: Typed,
): Promise<Typed & { clientId: string; registration: McpConnected["registration"] }> {
  const { server } = found;
  const given = settings.clients?.[server.issuer];
  if (given) {
    if (!given.servers?.includes(new URL(address).origin)) {
      throw bad(`The app's client at ${server.issuer} isn't for this server`);
    }
    const { clientId, clientSecret } = given;
    return { clientId, clientSecret, registration: "preregistered" };
  }
  const document = appAddress(settings, METADATA_PATH);
  if (server.client_id_metadata_document_supported && document?.startsWith("https:")) {
    return { clientId: document, registration: "metadata-document" };
  }
  if (server.registration_endpoint) {
    const kept = ctx.as().db.collection<Registration>("mcpRegistration");
    const _id = await digest(`${server.issuer}\n${redirect}`);
    const before = await kept.findOne({ _id });
    if (before) {
      return {
        clientId: before.clientId,
        clientSecret: await clientSecretOf(ctx, _id, before.secret),
        registration: "dynamic",
      };
    }
    const made = await register(guarded(ctx, settings), server, {
      name: settings.clientName,
      redirect,
    });
    await kept.replaceOne({ _id }, {
      _id,
      issuer: server.issuer,
      clientId: made.clientId,
      ...(made.clientSecret
        ? {
          secret: await seal(settings.key, `${_id}:client`, {
            access: made.clientSecret,
            account: server.issuer,
          }),
        }
        : {}),
    }, { upsert: true });
    return { ...made, registration: "dynamic" };
  }
  if (typed.clientId) return { ...typed, clientId: typed.clientId, registration: "typed" };
  throw bad(`${server.issuer} registers no clients by itself: give a client id registered there`);
}

/** Where the connection's person signs in. The server is asked how, each time. */
export async function begin(
  ctx: Context,
  doc: Connection,
  typed: Typed = {},
): Promise<McpConnected> {
  const settings = settingsOf(ctx);
  const redirect = appAddress(settings, CALLBACK_PATH);
  if (!redirect) throw bad("Signing in needs the app's address: set `mcpClient.url`");
  const fetch = guarded(ctx, settings);
  let header = "";
  try {
    const session = await open({ url: doc.url, fetch, maxBytes: settings.maxBytes });
    // It answers without a token but wants one for some of what it does.
    await session.close();
  } catch (error) {
    if ((error as Unauthorized).code !== "mcp_unauthorized") throw error;
    header = (error as Unauthorized).challenge;
  }
  const found = await discover(fetch, doc.url, header);
  const as = await client(ctx, settings, found, redirect, doc.url, typed);
  const offline = !!found.server.scopes_supported?.includes("offline_access");
  const scopes = [
    ...new Set([
      ...(doc.scopes ?? []),
      ...(doc.wanted ?? []),
      ...found.scopes,
      ...(offline ? ["offline_access"] : []),
    ]),
  ].filter((scope) => offline || scope !== "offline_access");
  const state = random(32);
  const verifier = random(48);
  const flows = ctx.as().db.collection<Flow>("mcpFlow");
  await flows.deleteMany({ connection: doc._id });
  const _id = await digest(state);
  await flows.insertOne({
    _id,
    connection: doc._id,
    person: doc.person,
    verifier,
    redirect,
    issuer: found.server.issuer,
    issRequired: !!found.server.authorization_response_iss_parameter_supported,
    resource: found.resource,
    tokenEndpoint: found.server.token_endpoint,
    clientId: as.clientId,
    registration: as.registration,
    scopes,
    expires: new Date(Date.now() + FLOW_MS).toISOString(),
    ...(as.clientSecret && as.registration !== "preregistered"
      ? {
        secret: await seal(settings.key, `${doc._id}:client`, {
          access: as.clientSecret,
          account: found.server.issuer,
        }),
      }
      : {}),
  });
  const url = new URL(found.server.authorization_endpoint);
  const params = {
    response_type: "code",
    client_id: as.clientId,
    redirect_uri: redirect,
    code_challenge: await challenge(verifier),
    code_challenge_method: "S256",
    resource: found.resource,
    ...(scopes.length ? { scope: scopes.join(" ") } : {}),
    state,
    // OpenID servers drop `offline_access` (and so the refresh token) without it.
    ...(scopes.includes("offline_access") ? { prompt: "consent" } : {}),
  };
  for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value);
  // The authorization endpoint is where a browser goes: it must be one we'd reach ourselves.
  if (url.protocol !== "https:" && !(settings.loopback && url.protocol === "http:")) {
    throw bad("The authorization server's sign-in page isn't https");
  }
  return {
    connection: doc._id,
    status: doc.status,
    authorize: url.toString(),
    registration: as.registration,
  };
}

export type Returned = { state?: string; code?: string; iss?: string; error?: string };

export async function finish(ctx: Context, returned: Returned): Promise<McpConnected> {
  const settings = settingsOf(ctx);
  const flows = ctx.as().db.collection<Flow>("mcpFlow");
  const flow = returned.state ? await flows.findOne({ _id: await digest(returned.state) }) : null;
  if (!flow || flow.person !== ctx.actor!.id) {
    throw bad("This sign-in isn't one you started here: start again");
  }
  await flows.deleteOne({ _id: flow._id });
  if (Date.parse(flow.expires) < Date.now()) throw bad("This sign-in took too long: start again");
  // RFC 9207: an answer from another authorization server is refused, errors included.
  if (returned.iss !== undefined ? returned.iss !== flow.issuer : flow.issRequired) {
    throw failure("mcp_issuer", "The answer isn't from the server you were sent to", {
      public: true,
    });
  }
  if (returned.error) {
    throw bad(`You weren't signed in (${codeWord(returned.error) ?? "error"})`);
  }
  if (!returned.code) throw bad("No sign-in code came back: start again");
  const doc = await connections(ctx).findOne({ _id: flow.connection });
  if (!doc) throw bad("That connection is gone");
  const secret = await secretOf(ctx, doc._id, flow);
  const answer = await tokens(
    guarded(ctx, settings),
    provider(doc.name, flow.tokenEndpoint!, flow.clientId!, secret),
    {
      grant_type: "authorization_code",
      code: returned.code,
      redirect_uri: flow.redirect,
      code_verifier: flow.verifier,
      resource: flow.resource,
    },
    ctx.signal,
  );
  const at = Date.now();
  const scope = (answer as { scope?: unknown }).scope;
  await connections(ctx).updateOne({ _id: doc._id }, {
    $set: {
      status: "connected",
      issuer: flow.issuer,
      resource: flow.resource,
      tokenEndpoint: flow.tokenEndpoint,
      clientId: flow.clientId,
      registration: flow.registration,
      scopes: typeof scope === "string" ? scope.split(/\s+/).filter(Boolean) : flow.scopes ?? [],
      wanted: [],
      expires: new Date(expiresOf(answer, at)).toISOString(),
      tokens: await seal(settings.key, doc._id, {
        access: answer.access_token,
        ...(answer.refresh_token ? { refresh: answer.refresh_token } : {}),
        account: flow.issuer,
      }),
      ...(flow.secret ? { secret: flow.secret } : {}),
    },
    $unset: { problem: "", ...(flow.secret ? {} : { secret: "" }) },
    $inc: { rev: 1 },
  });
  return await check(ctx, doc._id);
}

/** Asks the server for its tools again and keeps them. */
export async function check(ctx: Context, id: string): Promise<McpConnected> {
  const doc = (await connections(ctx).findOne({ _id: id }))!;
  const found = await using(ctx, doc, (session) => listed(ctx, doc.name, session));
  await connections(ctx).updateOne({ _id: id }, { $set: found });
  return {
    connection: id,
    status: "connected",
    version: found.version,
    ...(doc.registration ? { registration: doc.registration as McpConnected["registration"] } : {}),
    tools: found.tools.map((t) => t.as),
  };
}
