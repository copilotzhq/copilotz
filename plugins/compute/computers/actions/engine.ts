/**
 * A model call on a plan's CLI (see shared/engines.ts), for the `engine`
 * model adapter (adapters/engine.ts): one step of an agent's turn, run on a
 * computer of the person it works for, its events as they come
 * (`computer.agents.prompt`, see shared/workloads.ts). Called inline, from
 * the turn's job: the stream is handed back as it is.
 *
 * Only while someone's there: a turn a routine set going (no one present)
 * fails, and its model list moves on (to an API key). The first event says
 * which computer it ran on, for the adapter to come back to it.
 *
 * A computer that sleeps (one the app keeps) is woken first, saying so
 * (`waking`, with how long the app estimates). Check, don't remember: once
 * it's awake, it's asked what its plan's CLI is now (`engineStatus`, kept on
 * it), and one that isn't signed in any more is passed over for the next at
 * once. While the step runs, the computer is touched every minute, and once
 * more when it ends: a running step is use, and it stays warm after it.
 *
 * A tool of its own the CLI asked to use, refused on the computer
 * (`refused`), is counted (`pairz.engine.refused`, by engine) and logged,
 * with the request the computer sends (redacted, at most 2 KB).
 */
import { defineAction, failure, people, personOf } from "../../../../runtime/mod.ts";
import { originOf } from "../../../agents/chat/contract.ts";
import type { Computer } from "../collections/computer.ts";
import {
  engineComputer,
  engineFailure,
  type EngineName,
  ENGINES,
  type EngineSeen,
  engineStatus,
  limitOf,
  signedOut,
} from "../shared/engines.ts";
import { failed } from "../shared/failed.ts";
import { keepTouching, wake, wakeEstimate } from "../shared/wake.ts";
import { type PromptEvent, WORK } from "../shared/workloads.ts";

/** One step's events, which computer they come from, and its waking first when it slept. */
export type EngineEvent =
  | PromptEvent
  | { type: "computer"; computer: string }
  | { type: "waking"; seconds?: number; slower?: true };

const decoder = new TextDecoder();

/** What a computer sent, as one line of the log, no longer than the program keeps it (2 KB). */
const oneLine = (text: string) =>
  // deno-lint-ignore no-control-regex
  text.slice(0, 2048).replace(/[\x00-\x1f\u2028\u2029]/g, " ");

/** JSON lines from a job's output, one value each. */
async function* lines(output: ReadableStream<Uint8Array>): AsyncGenerator<PromptEvent> {
  let buffer = "";
  for await (const chunk of output) {
    buffer += decoder.decode(chunk, { stream: true });
    for (let at = buffer.indexOf("\n"); at >= 0; at = buffer.indexOf("\n")) {
      const line = buffer.slice(0, at).trim();
      buffer = buffer.slice(at + 1);
      if (line) yield JSON.parse(line) as PromptEvent;
    }
  }
  if (buffer.trim()) yield JSON.parse(buffer) as PromptEvent;
}

export const engineAction = defineAction({
  description: "Runs one step of an agent's model call on its person's plan, on their computer",
  // What goes through is the conversation and the agent's instructions: never recorded.
  record: false,
  input: {
    type: "object",
    properties: {
      engine: { enum: [...ENGINES] },
      model: { type: "string" },
      /** The computer an earlier step ran on, to come back to (its session lives there). */
      computer: { type: "string" },
      session: { type: "string" },
      instructions: { type: "string" },
      tools: { type: "array" },
      prompt: { type: "array" },
      id: { type: "string" },
      from: { type: "integer", minimum: 0 },
      results: { type: "array" },
    },
    required: ["engine", "model", "instructions", "tools", "prompt", "id"],
    additionalProperties: false,
  },
  allow: people,
  run: async function* (ctx, input): AsyncGenerator<EngineEvent> {
    const person = personOf(ctx.actor);
    if (!person) throw failure("forbidden", "A plan runs only for a person.", { public: true });
    if (originOf(ctx.actor)) {
      throw engineFailure(
        "engine_unattended",
        "A plan's CLI runs only while its person is there: this runs on its own.",
      );
    }
    const engine = input.engine as EngineName;
    let computer: Computer;
    for (;;) {
      computer = await engineComputer(ctx, person, engine, input.computer);
      if (computer.online) break;
      // One the app keeps wakes, saying so; a laptop that's off isn't one to wait for.
      if (computer.status) yield { type: "waking", ...await wakeEstimate(ctx, computer._id) };
      const woke = await wake(ctx, computer._id);
      if (woke !== true) {
        throw engineFailure(
          "engine_offline",
          typeof woke === "string"
            ? woke
            : `${computer.name ?? "Your computer"} is offline: your plan runs there.`,
        );
      }
      // What it says now, not before it slept: signed out, it's kept so, and the next is asked.
      const now = (await engineStatus(ctx, computer._id, [engine]))?.[engine];
      if (!now || now.signedIn) break;
    }
    // A session lives on the computer that started it: another computer starts afresh.
    const same = computer._id === input.computer;
    const touching = keepTouching(ctx, computer._id);
    try {
      yield { type: "computer", computer: computer._id };
      // Its session, or the answer it was in, is on another computer: a fresh one, given it all.
      if (!same && (input.session || input.from !== undefined || input.results)) {
        yield {
          i: 0,
          type: "failed",
          code: "stale",
          message: "The session is on another computer: start afresh here",
        };
        return;
      }
      const job = await ctx.workers.dispatch("computer", computer._id, WORK.agentsPrompt, {
        engine: input.engine,
        model: input.model,
        ...(same && input.session ? { session: input.session } : {}),
        instructions: input.instructions,
        tools: input.tools,
        prompt: input.prompt,
        id: input.id,
        ...(same && input.from !== undefined ? { from: input.from } : {}),
        ...(same && input.results ? { results: input.results } : {}),
      }, { signal: ctx.signal }).catch((error) => {
        throw (error as { code?: string }).code === "offline"
          ? engineFailure("engine_offline", `${computer.name ?? "Your computer"} went offline.`)
          : error;
      });
      const limited = (computer.engines as Record<string, EngineSeen> | undefined)?.[engine]
        ?.limited;
      const refusals = ctx.metrics.counter("pairz.engine.refused", {
        description: "Tools of its own a plan's CLI asked to use, refused on the person's computer",
      });
      for await (const event of lines(job.output)) {
        // Signed out there: calls stop going to it until it's signed in again.
        if (event.type === "failed" && event.code === "signed_out") {
          await signedOut(ctx, computer._id, engine);
        }
        // At its limit, since now; answering again, no longer (written only when that changes).
        if (event.type === "failed" && event.code === "limit" && !limited) {
          await limitOf(ctx, computer._id, engine, new Date().toISOString());
        }
        if (event.type === "done" && limited) await limitOf(ctx, computer._id, engine);
        // A tool of its own it asked for, refused there: counted, and on the log with the request
        // as the computer kept it (redacted, short), so a change in how it asks shows (the answer
        // says it to the person).
        if (event.type === "refused") {
          refusals.add(1, { engine });
          const asked = typeof event.request === "string"
            ? `, asked as ${oneLine(event.request)}`
            : "";
          console.warn(
            `computers: ${engine} on ${computer._id} asked for ${JSON.stringify(event.tool)}: ` +
              `refused${asked}`,
          );
        }
        yield event;
      }
      await job.done;
    } finally {
      await touching.stop();
    }
  },
});

export const engineCancelAction = defineAction({
  description: "Stops what an agent's model call is doing on its person's plan",
  input: {
    type: "object",
    properties: { computer: { type: "string" }, session: { type: "string" } },
    required: ["computer", "session"],
    additionalProperties: false,
  },
  allow: people,
  run: async (ctx, input) => {
    const person = personOf(ctx.actor);
    const computer = person
      ? await ctx.as().db.collection("computer").findOne({ _id: input.computer, owner: person })
      : null;
    if (!computer?.online) return { ok: false };
    const answer = await ctx.workers.call("computer", input.computer, WORK.agentsCancel, {
      session: input.session,
    });
    const error = failed(answer);
    if (error) throw error;
    return { ok: true };
  },
});
