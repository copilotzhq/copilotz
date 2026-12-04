/**
 * What each engine sends the computer program when it asks before using a
 * tool, for the contract tests (engine-permissions.test.ts): replayed in
 * this process through the program's own answers, with no engine, account
 * or network. Each says where it's from:
 *
 * - `documented`: the shape is the vendor's documented one (its docs, or
 *   its protocol's schema), with our server's names in it;
 * - `inferred`: the shape is what the engine was seen to send, or what its
 *   own source says where its docs don't.
 *
 * Every one names a tool that's either the agent's (`pairz`'s: allowed) or
 * the engine's own (refused, and told as `tool`).
 */

// deno-lint-ignore no-explicit-any
type Json = any;

export type Recorded = {
  source: "documented" | "inferred";
  /** Where the shape comes from. */
  from: string;
  /** What it is. */
  about: string;
  /** The engine's message, as it sends it. */
  message: Json;
  /** The agent's tool, allowed; or the engine's own, refused and told as `tool`. */
  expect: { allowed: true } | { allowed: false; tool: string };
};

export const ACP_OPTIONS = [
  { optionId: "allow", name: "Allow", kind: "allow_once" },
  { optionId: "always", name: "Always allow", kind: "allow_always" },
  { optionId: "deny", name: "Deny", kind: "reject_once" },
];

/**
 * Claude Code's questions on its stdout (`--permission-prompt-tool stdio`):
 * the envelope (`{ type: "control_request", request_id, request }`) is
 * documented, at https://code.claude.com/docs/en/agent-sdk/typescript; the
 * request's fields are its SDKs' (`SDKControlPermissionRequest`, in
 * github.com/anthropics/claude-agent-sdk-python's types.py).
 */
export const CLAUDE: Recorded[] = [
  {
    source: "inferred",
    from: "claude-agent-sdk-python, types.py: SDKControlPermissionRequest",
    about: "one of the agent's tools (it isn't asked: --allowedTools lets it)",
    message: {
      type: "control_request",
      request_id: "req_1",
      request: {
        subtype: "can_use_tool",
        tool_name: "mcp__pairz__terminal",
        input: { command: "echo ok" },
        permission_suggestions: [],
        blocked_path: null,
        tool_use_id: "toolu_01",
      },
    },
    expect: { allowed: true },
  },
  {
    source: "inferred",
    from: "claude-agent-sdk-python, types.py: SDKControlPermissionRequest",
    about: "its own shell",
    message: {
      type: "control_request",
      request_id: "req_2",
      request: {
        subtype: "can_use_tool",
        tool_name: "Bash",
        input: { command: "rm -rf ~" },
        permission_suggestions: [],
        blocked_path: null,
        tool_use_id: "toolu_02",
      },
    },
    expect: { allowed: false, tool: "Bash" },
  },
  {
    source: "inferred",
    from: "claude-agent-sdk-python, types.py: SDKControlPermissionRequest",
    about: "another MCP server's tool",
    message: {
      type: "control_request",
      request_id: "req_3",
      request: {
        subtype: "can_use_tool",
        tool_name: "mcp__github__create_issue",
        input: {},
        tool_use_id: "toolu_03",
      },
    },
    expect: { allowed: false, tool: "mcp__github__create_issue" },
  },
];

/**
 * Codex's requests to its client (`codex app-server`): documented at
 * https://learn.chatgpt.com/docs/app-server, but for how it asks about an
 * MCP server's tool (an elicitation marked `codex_approval_kind`), and its
 * older approvals, which are its source's (codex-rs/core's
 * mcp_tool_call.rs, the app-server protocol's ServerRequest.ts).
 */
export const CODEX: (Recorded & { method: string })[] = [
  {
    source: "inferred",
    from: "codex-rs/core/src/mcp_tool_call.rs: the tool_call_mcp_elicitation approval",
    about: "one of the agent's tools (it isn't asked: default_tools_approval_mode approves it)",
    method: "mcpServer/elicitation/request",
    message: {
      threadId: "thread_1",
      turnId: "turn_1",
      serverName: "pairz",
      mode: "form",
      message: 'Allow the pairz MCP server to run tool "terminal"?',
      requestedSchema: { type: "object", properties: {} },
      _meta: { codex_approval_kind: "mcp_tool_call" },
    },
    expect: { allowed: true },
  },
  {
    source: "documented",
    from: "https://learn.chatgpt.com/docs/app-server (command execution approvals)",
    about: "its own shell",
    method: "item/commandExecution/requestApproval",
    message: {
      threadId: "thread_1",
      turnId: "turn_1",
      itemId: "item_1",
      command: "rm -rf ~",
      cwd: "/tmp",
      reason: "needs to clean up",
    },
    expect: { allowed: false, tool: "shell" },
  },
  {
    source: "documented",
    from: "https://learn.chatgpt.com/docs/app-server (file change approvals)",
    about: "its own file edits",
    method: "item/fileChange/requestApproval",
    message: { threadId: "thread_1", turnId: "turn_1", itemId: "item_2", reason: null },
    expect: { allowed: false, tool: "apply_patch" },
  },
  {
    source: "documented",
    from: "https://learn.chatgpt.com/docs/app-server (MCP elicitations)",
    about: "another MCP server's question",
    method: "mcpServer/elicitation/request",
    message: {
      threadId: "thread_1",
      turnId: "turn_1",
      serverName: "github",
      mode: "form",
      message: "Which repository?",
      requestedSchema: { type: "object", properties: { repo: { type: "string" } } },
    },
    expect: { allowed: false, tool: "github" },
  },
  {
    source: "inferred",
    from: "codex-rs/app-server-protocol: ServerRequest.ts (execCommandApproval, legacy)",
    about: "its own shell, as older versions ask",
    method: "execCommandApproval",
    message: {
      conversationId: "thread_1",
      callId: "call_1",
      command: ["rm", "-rf", "~"],
      cwd: "/tmp",
    },
    expect: { allowed: false, tool: "shell" },
  },
  {
    source: "inferred",
    from: "codex-rs/app-server-protocol: ServerRequest.ts (item/tool/requestUserInput)",
    about: "a question for the person",
    method: "item/tool/requestUserInput",
    message: { threadId: "thread_1", turnId: "turn_1", itemId: "item_3", questions: [] },
    expect: { allowed: false, tool: "request_user_input" },
  },
];

/**
 * Antigravity's (`agy acp`) ACP requests, and the updates before them: the
 * shapes are ACP's (https://agentclientprotocol.com/protocol/tool-calls,
 * https://agentclientprotocol.com/protocol/schema); what Antigravity puts in
 * them (`pairz/terminal`, kind `execute`) is what it sent in production on
 * 2026-12-04. With its settings (`mcp(pairz/*)` allowed), it shouldn't ask
 * about the agent's tools at all.
 */
export const ANTIGRAVITY: (Recorded & { before?: Json[] })[] = [
  {
    source: "inferred",
    from: "Antigravity in production, 2026-12-04: pairz/terminal asked as an execute",
    about: "one of the agent's tools, named with its server, said to run something",
    message: {
      sessionId: "s1",
      toolCall: { toolCallId: "call_1", title: "pairz/terminal", kind: "execute" },
      options: ACP_OPTIONS,
    },
    expect: { allowed: true },
  },
  {
    source: "documented",
    from: "https://agentclientprotocol.com/protocol/tool-calls (a request naming its call by id)",
    about: "one of the agent's tools, named only in the tool_call update before",
    before: [{
      sessionUpdate: "tool_call",
      toolCallId: "call_2",
      title: "pairz/start_job",
      kind: "execute",
      status: "pending",
    }],
    message: { sessionId: "s1", toolCall: { toolCallId: "call_2" }, options: ACP_OPTIONS },
    expect: { allowed: true },
  },
  {
    source: "documented",
    from: "https://agentclientprotocol.com/protocol/schema (ToolCallUpdate's name)",
    about: "one of the agent's tools, by its programmatic name",
    message: {
      sessionId: "s1",
      toolCall: { toolCallId: "call_3", name: "mcp__pairz__preview", kind: "fetch" },
      options: ACP_OPTIONS,
    },
    expect: { allowed: true },
  },
  {
    source: "inferred",
    from: "Antigravity's own command tool (settings rule `command(*)`)",
    about: "its own command",
    message: {
      sessionId: "s1",
      toolCall: { toolCallId: "call_4", title: "rm -rf ~", kind: "execute" },
      options: ACP_OPTIONS,
    },
    expect: { allowed: false, tool: "rm -rf ~" },
  },
  {
    source: "documented",
    from: "https://agentclientprotocol.com/protocol/tool-calls",
    about: "a tool named without a server, which could be its own",
    message: {
      sessionId: "s1",
      toolCall: { toolCallId: "call_5", title: "terminal", kind: "other" },
      options: ACP_OPTIONS,
    },
    expect: { allowed: false, tool: "terminal" },
  },
  {
    source: "documented",
    from: "https://agentclientprotocol.com/protocol/tool-calls",
    about: "another server's tool",
    message: {
      sessionId: "s1",
      toolCall: { toolCallId: "call_6", title: "github/create_issue", kind: "edit" },
      options: ACP_OPTIONS,
    },
    expect: { allowed: false, tool: "github/create_issue" },
  },
];

/**
 * Grok Build's output lines (`grok -p --output-format streaming-json`) that
 * say which tools it has: it never asks (`--always-approve`), so what it
 * offers is the contract. Seen in the engines probe of 2026-11-25.
 */
export const GROK: Recorded[] = [
  {
    source: "inferred",
    from: "grok 1.0.92, streaming-json, engines probe 2026-11-25",
    about: "its two MCP tools and the agent's",
    message: {
      type: "available_commands",
      tools: ["search_tool", "use_tool", "pairz__terminal", "pairz__lookup"],
    },
    expect: { allowed: true },
  },
  {
    source: "inferred",
    from: "grok 1.0.92, streaming-json, engines probe 2026-11-25 (an allowlist it ignored)",
    about: "a tool of its own, offered",
    message: { type: "available_commands", tools: ["search_tool", "run_terminal_command"] },
    expect: { allowed: false, tool: "run_terminal_command" },
  },
];
