import type { Resources } from "../../../../runtime/mod.ts";
import type { McpClientSettings } from "../contract.ts";

export type Settings = McpClientSettings & {
  clientName: string;
  timeout: number;
  maxBytes: number;
  maxResult: number;
  maxTools: number;
};

export const settingsOf = (ctx: { resources: Resources }): Settings => {
  const given = (ctx.resources.mcpClient ?? {}) as McpClientSettings;
  return {
    ...given,
    clientName: given.clientName ?? "Pairz",
    timeout: given.timeout ?? 30_000,
    maxBytes: given.maxBytes ?? 1_000_000,
    maxResult: given.maxResult ?? 100_000,
    maxTools: given.maxTools ?? 64,
  };
};

export const METADATA_PATH = "/oauth/mcp-client.json";
export const CALLBACK_PATH = "/mcp-client/callback";

/** The app's own address for `path`, when it has one set. */
export const appAddress = (settings: Settings, path: string) =>
  settings.url ? `${new URL(settings.url).origin}${path}` : undefined;
