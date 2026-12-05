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
 * What Antigravity (`agy acp`) offers in a `session/request_permission`:
 * allow or deny, once, for an MCP tool and its own alike
 * (https://github.com/google-antigravity/antigravity-cli/issues/1897).
 */
export const ANTIGRAVITY_OPTIONS = [
  { optionId: "allow", name: "Allow", kind: "allow_once" },
  { optionId: "deny", name: "Deny", kind: "reject_once" },
];

/**
 * Antigravity's (`agy acp`) ACP requests, and the updates before them: the
 * shapes are ACP's (https://agentclientprotocol.com/protocol/tool-calls,
 * https://agentclientprotocol.com/protocol/schema), with what Antigravity
 * adds: the tool's own `name` (`mcp_<server>_<tool>` for an MCP server's,
 * https://antigravity.google/docs/mcp#tool-loading-lazy-vs-eager), kind
 * `other` and the title "Run <name>" for an MCP tool, and its own command
 * titled with the command line. Over ACP it loads no permission rules from
 * its settings (issues #1966, #1781, #1785), so it asks about the agent's
 * tools too. The session's tools here are `read_file`, `terminal`,
 * `start_job` and `preview`.
 */
export const ANTIGRAVITY: (Recorded & { before?: Json[] })[] = [
  {
    source: "inferred",
    from: 'observed in production 2026-12-05 (its title, "Run mcp_pairz_read_file", on the ' +
      "computer's log); its name and kind per the captures in " +
      "https://github.com/google-antigravity/antigravity-cli/issues/1897 and /2079",
    about: "one of the agent's tools, by its name, kind other",
    message: {
      sessionId: "s1",
      toolCall: {
        toolCallId: "call_1",
        title: "Run mcp_pairz_read_file",
        kind: "other",
        name: "mcp_pairz_read_file",
      },
      options: ANTIGRAVITY_OPTIONS,
    },
    expect: { allowed: true },
  },
  {
    source: "inferred",
    from: "https://github.com/google-antigravity/antigravity-cli/issues/2079 (agy 1.5.20's " +
      "request for a subagent's run_command, as captured there)",
    about: "its own command: kind execute, titled with the raw command line",
    message: {
      sessionId: "s1",
      toolCall: {
        toolCallId: "04136236-eab8-4fff-9acc-1f395286a95e:call_10060986781752592626",
        name: "run_command",
        status: "pending",
        kind: "execute",
        title: "cat /etc/hostname",
      },
      options: ANTIGRAVITY_OPTIONS,
    },
    expect: { allowed: false, tool: "cat /etc/hostname" },
  },
  {
    source: "inferred",
    from: "https://github.com/google-antigravity/antigravity-cli/issues/2079 (invoke_subagent's " +
      "tool_call, as captured there), asked as its MCP tools are",
    about: "a tool of its own kinded other, as an MCP tool is",
    message: {
      sessionId: "s1",
      toolCall: {
        toolCallId: "call_3929725127026590111",
        name: "invoke_subagent",
        status: "pending",
        kind: "other",
        title: "Run invoke_subagent",
      },
      options: ANTIGRAVITY_OPTIONS,
    },
    expect: { allowed: false, tool: "Run invoke_subagent" },
  },
  {
    source: "documented",
    from: "https://agentclientprotocol.com/protocol/tool-calls (a request naming its call by " +
      "id), with the tool_call update #2079 captured",
    about: "one of the agent's tools, named only in the tool_call update before",
    before: [{
      sessionUpdate: "tool_call",
      toolCallId: "call_2",
      name: "mcp_pairz_start_job",
      status: "pending",
      kind: "other",
      title: "Run mcp_pairz_start_job",
    }],
    message: { sessionId: "s1", toolCall: { toolCallId: "call_2" }, options: ANTIGRAVITY_OPTIONS },
    expect: { allowed: true },
  },
  {
    source: "inferred",
    from: "https://github.com/google-antigravity/antigravity-cli/issues/1897 (an MCP tool's " +
      "request, as captured there)",
    about: "another server's tool",
    message: {
      sessionId: "s1",
      toolCall: {
        toolCallId: "call_6",
        title: "Run mcp_github_create_issue",
        kind: "other",
        name: "mcp_github_create_issue",
      },
      options: ANTIGRAVITY_OPTIONS,
    },
    expect: { allowed: false, tool: "Run mcp_github_create_issue" },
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
