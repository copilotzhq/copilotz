/**
 * The app's OAuth addresses as an MCP client: its client metadata document
 * (`/oauth/mcp-client.json`, whose address is its client id), and the
 * callback every authorization server sends people back to.
 */
import type { Route } from "../../../../runtime/mod.ts";
import type { McpConnected } from "../contract.ts";
import { appAddress, CALLBACK_PATH, METADATA_PATH, settingsOf } from "../shared/settings.ts";

export const metadataRoute: Route = (request, { runtime }) => {
  if (request.method !== "GET") return new Response("Only GET", { status: 405 });
  const settings = settingsOf({ resources: runtime.describe().resources });
  const id = appAddress(settings, METADATA_PATH);
  if (!id) return new Response("Not found", { status: 404 });
  return Response.json({
    client_id: id,
    client_name: settings.clientName,
    client_uri: new URL(id).origin,
    redirect_uris: [appAddress(settings, CALLBACK_PATH)],
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    token_endpoint_auth_method: "none",
    application_type: "web",
  });
};

const back = (said: Record<string, string>) =>
  new Response(null, {
    status: 302,
    headers: {
      location: `/?${new URLSearchParams(said)}`,
      "cache-control": "no-store",
      "referrer-policy": "no-referrer",
    },
  });

export const callbackRoute: Route = async (request, { runtime, actor }) => {
  if (request.method !== "GET") return new Response("Only GET", { status: 405 });
  if (actor.kind !== "person") return back({ mcp_failed: "signed_out" });
  const query = new URL(request.url).searchParams;
  const asked = Object.fromEntries(
    ["state", "code", "iss", "error"].flatMap((name) => {
      const value = query.get(name);
      return value === null ? [] : [[name, value.slice(0, name === "error" ? 200 : 2000)]];
    }),
  );
  try {
    const done = await runtime.call<McpConnected>("mcp.callback", asked, { actor });
    return back({ mcp_connected: done.connection });
  } catch (error) {
    return back({ mcp_failed: String((error as { code?: unknown }).code ?? "failed") });
  }
};
