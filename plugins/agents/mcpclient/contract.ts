/** The MCP client plugin's contract: its settings and what a connection looks like. */

export type PreregisteredClient = {
  clientId: string;
  clientSecret?: string;
  /**
   * The MCP servers (their origins) this client signs in to. Any server can
   * name any authorization server: without this list, a hostile one could have
   * people sign the app's client in and receive the token.
   */
  servers: string[];
};

export type McpClientSettings = {
  /**
   * The app's public address. Its client metadata document and its OAuth
   * callback live under it. Sign-in needs it.
   */
  url?: string;
  /** What connections' tokens are sealed with at rest (accounts' sealing). */
  key?: string;
  /** What authorization servers see the app called. */
  clientName?: string;
  /** Clients registered by hand, by authorization server (its issuer). */
  clients?: Record<string, PreregisteredClient>;
  /**
   * Development only: also reach MCP and authorization servers on this
   * machine (`localhost`, `127.0.0.1`), over plain http. Never in production.
   */
  loopback?: boolean;
  /** How long one request may take (30 s). */
  timeout?: number;
  /** The most one response may be (1 MB). */
  maxBytes?: number;
  /** The most of a tool's result an agent is given (100 KB). */
  maxResult?: number;
  /** The most tools one connection offers (64). */
  maxTools?: number;
};

/** A tool as a connection's server last listed it. */
export type McpTool = {
  /** What agents call it: `<connection>_<tool>`. */
  as: string;
  /** What its server calls it. */
  name: string;
  description: string;
  input: Record<string, unknown>;
  annotations?: {
    readOnly?: boolean;
    destructive?: boolean;
    idempotent?: boolean;
    openWorld?: boolean;
  };
};

export type McpStatus = "signing_in" | "connected" | "needs_reconnect";

/** What `mcp.connect` and `mcp.authorize` answer. */
export type McpConnected = {
  connection: string;
  status: McpStatus;
  /** Where the person signs in, when the server asks them to. */
  authorize?: string;
  /** The protocol version spoken with the server, once connected. */
  version?: string;
  /** How the app got its client id at the authorization server. */
  registration?: "preregistered" | "metadata-document" | "dynamic" | "typed";
  tools?: string[];
};
