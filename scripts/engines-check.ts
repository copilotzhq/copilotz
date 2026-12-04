/**
 * The plans' CLIs (engines) checked live, by hand before tagging a release:
 * not CI's, it needs real plans. For each engine installed here and signed
 * in at a computer's root (`--from`: where Your AI signed it in), it starts
 * the engine as the computer program does, in a scratch copy of that
 * engine's home (its sign-in and settings, none of its sessions), and has it
 * call one of the agent's tools, `terminal`, with `echo ok`, end to end
 * through the program's MCP server. It passes when the call came with no
 * permission prompt and nothing refused, and the answer says `ok`. Nothing
 * runs: the check answers the call itself.
 *
 * It touches nothing real: the copy is in a new folder under the system's
 * temp, the engines run there (`HOME`, `CLAUDE_CONFIG_DIR`, `CODEX_HOME`
 * pointed at it, as the program points them), and it goes after (`--keep`
 * keeps it). A sign-in a system keeps by the folder it was made in (Claude
 * Code's in the macOS keychain) doesn't come with a copy: that engine is
 * skipped, saying so.
 *
 *   node scripts/engines-check.ts --from ~/Computer/<app> [--only claude,codex]
 *     [--model codex=<model>] [--keep]
 */
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { cp, mkdir, mkdtemp, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import process from "node:process";
import { parseArgs } from "node:util";
import { createSessions, type Sessions } from "../plugins/compute/computers/program/agents/acp.ts";
import { createEngines, ENGINES } from "../plugins/compute/computers/program/agents/engines.ts";
import { ownDir } from "../plugins/compute/computers/program/legacy-paths.ts";
import type { PromptEvent, PromptInput } from "../plugins/compute/computers/shared/workloads.ts";

const { values } = parseArgs({
  options: {
    from: { type: "string" },
    only: { type: "string" },
    model: { type: "string", multiple: true },
    keep: { type: "boolean" },
  },
});
if (!values.from) {
  console.error(
    "engines-check: say which computer's engines (--from <root>, e.g. ~/Computer/<app>)",
  );
  process.exit(2);
}
const from = join(ownDir(resolve(values.from)), "engines");
const names = values.only?.split(",").filter(Boolean) ?? Object.keys(ENGINES);
const given = Object.fromEntries((values.model ?? []).map((m) => m.split("=", 2)));

/** The model an engine runs when its status lists none and none is given. */
const MODELS: Record<string, string> = { claude: "sonnet" };

/** What a home keeps besides its sign-in and settings: not copied. Cursor's SDK is linked. */
const LEFT = new Set([
  "work",
  "run",
  "projects",
  "sessions",
  "archived_sessions",
  "log",
  "logs",
  "cache",
  ".cache",
  "node_modules",
]);

/** The agent's tool the check calls: the computer's, as an agent has it. */
const TERMINAL = {
  name: "terminal",
  description: "Runs a command on the person's computer and answers its output.",
  inputSchema: {
    type: "object",
    properties: { command: { type: "string", description: "The command to run" } },
    required: ["command"],
  },
};

const INSTRUCTIONS = "You check a computer for a release. Do exactly what you're asked, with " +
  "your terminal tool, then answer in one line with what it returned.";

type Result = { engine: string; outcome: "pass" | "fail" | "skip"; why?: string; ms?: number };

/** A step's events, as its stream says them. */
async function read(stream: ReadableStream<Uint8Array>): Promise<PromptEvent[]> {
  const text = await new Response(stream).text();
  return text.split("\n").filter(Boolean).map((line) => JSON.parse(line) as PromptEvent);
}

/** What the model wrote, in a step's events. */
const said = (events: PromptEvent[]) =>
  events.map((e) => {
    const update = e.type === "update"
      ? e.update as { sessionUpdate?: string; content?: { text?: string } }
      : undefined;
    return update?.sessionUpdate === "agent_message_chunk" ? update.content?.text ?? "" : "";
  }).join("");

/**
 * One engine, end to end: it calls `terminal` with `echo ok`, each call is
 * answered `ok` (a step or a few), and its answer says so.
 */
async function check(sessions: Sessions, engine: string, model: string): Promise<string | true> {
  const signal = AbortSignal.timeout(3 * 60_000);
  const base = { engine, model, instructions: INSTRUCTIONS, tools: [TERMINAL], id: randomUUID() };
  let input: PromptInput = {
    ...base,
    prompt: [{ type: "text", text: "Run `echo ok` with your terminal tool." }],
  };
  const all: PromptEvent[] = [];
  for (let steps = 0; steps < 4; steps++) {
    const events = await read(sessions.prompt(input, signal));
    all.push(...events);
    const calls = events.flatMap((e) => e.type === "call" ? [e.call] : []);
    if (!calls.length) break;
    const session = all.find((e) => e.type === "session");
    input = {
      ...base,
      ...(session?.type === "session" ? { session: session.session } : {}),
      prompt: [],
      from: events.at(-1)!.i + 1,
      results: calls.map((call) => ({ id: call.id, content: "ok" })),
    };
  }
  const refused = all.flatMap((e) => e.type === "refused" ? [e.tool] : []);
  if (refused.length) return `it asked for tools of its own, refused: ${refused.join(", ")}`;
  const end = all.at(-1);
  if (end?.type === "failed") return `${end.code}: ${end.message}`;
  const calls = all.flatMap((e) => e.type === "call" ? [e.call] : []);
  if (
    !calls.some((c) => c.name === "terminal" && JSON.stringify(c.arguments).includes("echo ok"))
  ) {
    const made = calls.map((c) => `${c.name} ${JSON.stringify(c.arguments)}`).join(", ");
    return `it didn't call terminal with echo ok (${
      made || `it said: ${said(all).slice(0, 200)}`
    })`;
  }
  if (end?.type !== "done") return "its answer didn't end";
  const answer = said(all.slice(all.findIndex((e) => e.type === "call")));
  return /\bok\b/i.test(answer) || `its answer didn't say ok: ${answer.slice(0, 200)}`;
}

const scratch = await mkdtemp(join(tmpdir(), "pairz-engines-check-"));
const logged: string[] = [];
const engines = createEngines({ root: scratch, log: (line) => void logged.push(line) });
const sessions = createSessions({ engines, log: (line) => void logged.push(line) });
const results: Result[] = [];
try {
  for (const engine of names) {
    const source = join(from, engine);
    if (!Object.hasOwn(ENGINES, engine)) {
      results.push({ engine, outcome: "skip", why: "no such engine" });
      continue;
    }
    if (!existsSync(source)) {
      results.push({ engine, outcome: "skip", why: `not set up at ${values.from}` });
      continue;
    }
    // Its sign-in and settings, copied; its SDK, where it has one, linked.
    const home = join(ownDir(scratch), "engines", engine);
    await mkdir(home, { recursive: true, mode: 0o700 });
    await cp(source, home, {
      recursive: true,
      filter: (path) => path === source || !LEFT.has(basename(path)),
    });
    if (existsSync(join(source, "node_modules"))) {
      await symlink(join(source, "node_modules"), join(home, "node_modules"), "dir");
    }
    const [status] = await engines.status([engine]);
    if (!status.installed) {
      results.push({ engine, outcome: "skip", why: "not installed here" });
      continue;
    }
    if (!status.signedIn) {
      results.push({
        engine,
        outcome: "skip",
        why: "not signed in in a copy of its home (a sign-in kept by its folder doesn't copy)",
      });
      continue;
    }
    const model = given[engine] ?? status.models?.[0] ?? MODELS[engine];
    if (!model) {
      results.push({ engine, outcome: "skip", why: `say its model: --model ${engine}=<model>` });
      continue;
    }
    const began = Date.now();
    const checked = await check(sessions, engine, model)
      .catch((error) => (error as Error)?.message ?? String(error));
    results.push({
      engine,
      outcome: checked === true ? "pass" : "fail",
      ...(checked === true ? {} : { why: checked }),
      ms: Date.now() - began,
    });
  }
} finally {
  await sessions.stop();
  await engines.stop();
  if (!values.keep) await rm(scratch, { recursive: true, force: true });
}

for (const r of results) {
  const time = r.ms === undefined ? "" : ` (${(r.ms / 1000).toFixed(1)} s)`;
  console.log(`${r.engine.padEnd(12)} ${r.outcome}${time}${r.why ? `  ${r.why}` : ""}`);
}
if (results.some((r) => r.outcome === "fail")) {
  console.log(`\nWhat the computer logged:\n${logged.join("\n")}`);
  process.exit(1);
}
if (values.keep) console.log(`\nKept: ${scratch}`);
