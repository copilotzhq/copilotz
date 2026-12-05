/**
 * A client of an MCP server's tools over Streamable HTTP. It speaks
 * 2026-07-28 (stateless: version and capabilities in every request's `_meta`,
 * `server/discover`) and falls back to the handshake versions (2025-11-25 and
 * before: `initialize`, maybe a session). Nothing is kept between uses: a
 * handshake server gets a session per use, ended after.
 */
import { failure } from "../../../../runtime/mod.ts";
import { parts, textOf } from "./http.ts";

export const MODERN = "2026-07-28";
const LEGACY = ["2025-11-25", "2025-06-18", "2025-03-26"];
/** Errors only a 2026-07-28 server answers with: no falling back on these. */
const MODERN_ERRORS = [-32020, -32021, -32022];
const CLIENT = { name: "pairz", version: "1.0.0" };
const MAX_PAGES = 20;

// deno-lint-ignore no-explicit-any
type Json = any;

export type Server = {
  url: string;
  fetch: typeof globalThis.fetch;
  token?: string;
  maxBytes: number;
};

/** The server wants a (new) sign-in: `scope` when it needs more than was granted. */
export type Unauthorized = Error & {
  code: "mcp_unauthorized" | "mcp_scope";
  challenge: string;
};

export type Session = {
  era: "modern" | "legacy";
  version: string;
  tools(): Promise<{ tools: Json[]; ttlMs?: number }>;
  call(tool: Json, args: Record<string, unknown>): Promise<Json>;
  close(): Promise<void>;
};

const unreachable = (message: string) => failure("unreachable", message, { public: true });

function refusal(response: Response): Unauthorized | undefined {
  const challenge = response.headers.get("www-authenticate") ?? "";
  const scope = response.status === 403 && /insufficient_scope/.test(challenge);
  if (response.status !== 401 && !scope) return undefined;
  return Object.assign(
    new Error(scope ? "The server needs more access" : "The server asks for a sign-in"),
    { code: scope ? "mcp_scope" as const : "mcp_unauthorized" as const, challenge, public: true },
  );
}

/** The JSON-RPC response to request `id`: a JSON body, or the one in an event stream. */
async function answerOf(response: Response, id: number, max: number): Promise<Json> {
  const type = response.headers.get("content-type") ?? "";
  if (!type.includes("text/event-stream")) {
    const text = await textOf(response, max);
    try {
      return JSON.parse(text);
    } catch {
      return undefined;
    }
  }
  let buffer = "";
  for await (const part of parts(response, max)) {
    buffer += part.replace(/\r\n?/g, "\n");
    for (let end = buffer.indexOf("\n\n"); end >= 0; end = buffer.indexOf("\n\n")) {
      const data = buffer.slice(0, end).split("\n").filter((l) => l.startsWith("data:"))
        .map((l) => l.slice(5).replace(/^ /, "")).join("\n");
      buffer = buffer.slice(end + 2);
      if (!data) continue;
      const message = JSON.parse(data);
      if (message.id === id && ("result" in message || "error" in message)) return message;
    }
  }
  return undefined;
}

const headerSafe = (value: string) =>
  /^[\x21-\x7e]([\x20-\x7e\t]*[\x21-\x7e])?$/.test(value) && !/^=\?base64\?.*\?=$/.test(value);

const encoded = (value: string) =>
  headerSafe(value)
    ? value
    : `=?base64?${btoa(String.fromCharCode(...new TextEncoder().encode(value)))}?=`;

/** The `x-mcp-header` parameters of a tool's schema (reachable by `properties` only). */
export function mirrored(schema: Json, path: string[] = []): { header: string; path: string[] }[] {
  return Object.entries<Json>(schema?.properties ?? {}).flatMap(([name, property]) => [
    ...(typeof property?.["x-mcp-header"] === "string"
      ? [{ header: property["x-mcp-header"] as string, path: [...path, name] }]
      : []),
    ...mirrored(property, [...path, name]),
  ]);
}

export async function open(server: Server, known?: "modern" | "legacy"): Promise<Session> {
  let next = 0;
  let version = MODERN;
  let session: string | undefined;

  async function post(
    method: string,
    params: Json,
    modern: boolean,
    more: [string, string][] = [],
  ) {
    const notification = method.startsWith("notifications/");
    const id = ++next;
    const headers = new Headers({
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
    });
    if (server.token) headers.set("authorization", `Bearer ${server.token}`);
    let sent = params;
    if (modern) {
      headers.set("mcp-protocol-version", version);
      headers.set("mcp-method", method);
      sent = {
        ...params,
        _meta: {
          "io.modelcontextprotocol/protocolVersion": version,
          "io.modelcontextprotocol/clientInfo": CLIENT,
          "io.modelcontextprotocol/clientCapabilities": {},
        },
      };
    } else if (method !== "initialize") {
      headers.set("mcp-protocol-version", version);
      if (session) headers.set("mcp-session-id", session);
    }
    for (const [name, value] of more) headers.set(name, value);
    let response: Response;
    try {
      response = await server.fetch(server.url, {
        method: "POST",
        headers,
        body: JSON.stringify({
          jsonrpc: "2.0",
          ...(notification ? {} : { id }),
          method,
          ...(sent ? { params: sent } : {}),
        }),
      });
    } catch (error) {
      if (typeof (error as { code?: unknown }).code === "string") throw error;
      throw unreachable(`Couldn't reach ${new URL(server.url).host}`);
    }
    const refused = refusal(response);
    if (refused) {
      await response.body?.cancel();
      throw refused;
    }
    if (response.status >= 500 || response.status === 429) {
      await response.body?.cancel();
      throw unreachable(`The server is busy or broken (HTTP ${response.status})`);
    }
    if (notification) {
      await response.body?.cancel();
      return { response, message: undefined };
    }
    return { response, message: await answerOf(response, id, server.maxBytes) };
  }

  const said = (message: Json, response: Response): Json => {
    if (message?.error) {
      throw failure(
        "mcp_error",
        `The server said: ${String(message.error.message).slice(0, 500)} (${message.error.code})`,
        { public: true },
      );
    }
    if (!response.ok || !message?.result) {
      throw unreachable(`Not an MCP answer (HTTP ${response.status})`);
    }
    return message.result;
  };

  /** Is it a 2026-07-28 server? Anything but a modern answer or error means it isn't. */
  async function discover(): Promise<boolean> {
    const { response, message } = await post("server/discover", {}, true);
    const supported: unknown = message?.result?.supportedVersions ??
      (message?.error?.code === -32022 ? message.error.data?.supported : undefined);
    if (Array.isArray(supported)) {
      if (supported.includes(MODERN)) return true;
      if (supported.some((v) => LEGACY.includes(v as string))) return false;
      throw failure("mcp_error", "The server speaks no version of MCP the app does", {
        public: true,
      });
    }
    if (MODERN_ERRORS.includes(message?.error?.code)) said(message, response);
    return false;
  }

  async function initialize() {
    version = LEGACY[0];
    const { response, message } = await post("initialize", {
      protocolVersion: version,
      capabilities: {},
      clientInfo: CLIENT,
    }, false);
    const result = said(message, response);
    if (!LEGACY.includes(result.protocolVersion)) {
      throw failure(
        "mcp_error",
        `The server answered in MCP ${result.protocolVersion}, unsupported`,
        {
          public: true,
        },
      );
    }
    version = result.protocolVersion;
    session = response.headers.get("mcp-session-id") ?? undefined;
    await post("notifications/initialized", undefined, false);
  }

  // A server's era doesn't change between uses: asked once, on connecting.
  const era = known ?? (await discover() ? "modern" : "legacy");
  if (era === "legacy") await initialize();

  const request = async (method: string, params: Json, more: [string, string][] = []) => {
    const { response, message } = await post(method, params, era === "modern", more);
    return said(message, response);
  };

  return {
    era,
    version,
    async tools() {
      const tools: Json[] = [];
      let cursor: string | undefined, ttlMs: number | undefined;
      for (let page = 0; page < MAX_PAGES; page++) {
        const result = await request("tools/list", cursor ? { cursor } : {});
        tools.push(...(result.tools ?? []));
        ttlMs = result.ttlMs ?? ttlMs;
        cursor = result.nextCursor;
        if (!cursor) break;
      }
      return { tools, ttlMs };
    },
    async call(tool, args) {
      const more: [string, string][] = [];
      if (era === "modern") {
        more.push(["mcp-name", encoded(tool.name)]);
        for (const { header, path } of mirrored(tool.input)) {
          const value = path.reduce<Json>((at, key) => at?.[key], args);
          if (value !== undefined && value !== null) {
            more.push([`mcp-param-${header}`, encoded(String(value))]);
          }
        }
      }
      const result = await request("tools/call", { name: tool.name, arguments: args }, more);
      if (result.resultType === "input_required") {
        throw failure("mcp_error", "The tool asks for more input, which the app can't give yet", {
          public: true,
        });
      }
      return result;
    },
    async close() {
      if (!session) return;
      const headers = new Headers({ "mcp-session-id": session, "mcp-protocol-version": version });
      if (server.token) headers.set("authorization", `Bearer ${server.token}`);
      await server.fetch(server.url, { method: "DELETE", headers })
        .then((r) => r.body?.cancel(), () => {});
    },
  };
}
