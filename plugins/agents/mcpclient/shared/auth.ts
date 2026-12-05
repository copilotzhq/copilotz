/**
 * Finding out how to sign in to an MCP server, per spec 2026-07-28: its
 * protected resource metadata (RFC 9728), its authorization server's metadata
 * (RFC 8414, then OpenID discovery), PKCE required, and a client id.
 */
import { failure } from "../../../../runtime/mod.ts";
import { textOf } from "./http.ts";

export type AuthServer = {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  registration_endpoint?: string;
  scopes_supported?: string[];
  code_challenge_methods_supported?: string[];
  client_id_metadata_document_supported?: boolean;
  authorization_response_iss_parameter_supported?: boolean;
};

export type Found = { resource: string; server: AuthServer; scopes: string[] };

const cant = (message: string) => failure("mcp_auth", message, { public: true });

/** The parameters of a `WWW-Authenticate: Bearer …` challenge. */
export function challengeOf(header: string): Record<string, string> {
  return Object.fromEntries(
    [...header.matchAll(/([a-z_]+)=(?:"([^"]*)"|([^\s,]+))/gi)]
      .map((m) => [m[1].toLowerCase(), m[2] ?? m[3]]),
  );
}

/** The JSON at `url`: nothing when it isn't there; a broken server is said, not read as absence. */
async function json(fetch: typeof globalThis.fetch, url: string) {
  const response = await fetch(url, { headers: { accept: "application/json" } });
  if (!response.ok) {
    await response.body?.cancel();
    if (response.status >= 500 || response.status === 429) {
      throw failure("unreachable", `${new URL(url).host} is busy or broken: try again`, {
        public: true,
      });
    }
    return undefined;
  }
  try {
    return JSON.parse(await textOf(response, 200_000));
  } catch {
    return undefined;
  }
}

/** Whether metadata naming `resource` is about the server at `url`: same origin, a path above. */
function covers(resource: string, url: URL): boolean {
  if (!URL.canParse(resource)) return false;
  const named = new URL(resource);
  const slash = (path: string) => path.endsWith("/") ? path : `${path}/`;
  return named.origin === url.origin && slash(url.pathname).startsWith(slash(named.pathname));
}

function metadataAddresses(issuer: URL): string[] {
  const path = issuer.pathname.replace(/\/$/, "");
  return [
    `${issuer.origin}/.well-known/oauth-authorization-server${path}`,
    `${issuer.origin}/.well-known/openid-configuration${path}`,
    ...(path ? [`${issuer.origin}${path}/.well-known/openid-configuration`] : []),
  ];
}

/** The authorization server's metadata, from the first address that has it. */
async function metadataOf(
  fetch: typeof globalThis.fetch,
  issuer: string,
  places = metadataAddresses(new URL(issuer)),
): Promise<AuthServer | undefined> {
  for (const place of places) {
    const found = await json(fetch, place);
    if (!found) continue;
    // Metadata that names another issuer isn't this one's.
    if (found.issuer !== issuer) throw cant("The authorization server's metadata names another");
    return found;
  }
}

export async function discover(
  fetch: typeof globalThis.fetch,
  address: string,
  header: string,
): Promise<Found> {
  const url = new URL(address);
  const challenge = challengeOf(header);
  const path = url.pathname.replace(/\/$/, "");
  const places = challenge.resource_metadata ? [challenge.resource_metadata] : [
    ...(path ? [`${url.origin}/.well-known/oauth-protected-resource${path}`] : []),
    `${url.origin}/.well-known/oauth-protected-resource`,
  ];
  let resource;
  for (const place of places) {
    resource = await json(fetch, place);
    if (resource) break;
  }
  let server: AuthServer | undefined;
  if (resource) {
    if (typeof resource.resource !== "string" || !covers(resource.resource, url)) {
      throw cant("The server's sign-in metadata is about another address");
    }
    const issuer: unknown = resource.authorization_servers?.[0];
    if (typeof issuer !== "string" || !URL.canParse(issuer)) {
      throw cant("The server names no authorization server");
    }
    server = await metadataOf(fetch, issuer);
  } else if (!challenge.resource_metadata) {
    // Servers from before protected resource metadata (2025-03-26; Atlassian
    // still): the authorization server is the MCP server's own origin.
    server = await metadataOf(fetch, url.origin, [
      `${url.origin}/.well-known/oauth-authorization-server`,
    ]);
    if (!server) throw cant("The server asks for a sign-in but doesn't say how (no metadata)");
  } else {
    throw cant("The server's sign-in metadata can't be read");
  }
  if (!server?.authorization_endpoint || !server.token_endpoint) {
    throw cant("The authorization server's metadata can't be read");
  }
  if (!server.code_challenge_methods_supported?.includes("S256")) {
    throw cant("The authorization server doesn't say it supports PKCE (S256)");
  }
  const scopes = challenge.scope?.split(/\s+/).filter(Boolean) ?? resource?.scopes_supported ?? [];
  return { resource: resource?.resource ?? url.href, server, scopes };
}

/** Dynamic Client Registration (RFC 7591): deprecated, for servers with nothing better. */
export async function register(
  fetch: typeof globalThis.fetch,
  server: AuthServer,
  client: { name: string; redirect: string },
): Promise<{ clientId: string; clientSecret?: string }> {
  const response = await fetch(server.registration_endpoint!, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({
      client_name: client.name,
      redirect_uris: [client.redirect],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
      // An app on localhost registers as native (the spec): web ones are refused its redirect.
      application_type:
        ["localhost", "127.0.0.1", "[::1]"].includes(new URL(client.redirect).hostname)
          ? "native"
          : "web",
    }),
  });
  const body = await textOf(response, 100_000).then((t) => JSON.parse(t)).catch(() => undefined);
  if (!response.ok || typeof body?.client_id !== "string") {
    throw cant(`The authorization server wouldn't register the app (HTTP ${response.status})`);
  }
  return {
    clientId: body.client_id,
    ...(typeof body.client_secret === "string" ? { clientSecret: body.client_secret } : {}),
  };
}
