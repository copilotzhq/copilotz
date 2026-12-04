/**
 * Whether an agent may do something at a desk (a computer, in one space):
 * what neither its computer nor the settings ask about, or what the one who
 * answers there (the person it works for, or the computer's owner) let it
 * do: always, in this conversation, whenever the routine that set it going
 * runs, or this once, used up now. Otherwise they're asked, as chat asks for
 * every plugin (its `ask`: an approval, waiting), and the agent waits for
 * them. Publishing reaches outside the computer, and destroying one can't be
 * undone: they're asked every time, and only a yes to that one covers it.
 *
 * Work for platform staff on a computer that isn't theirs (see `staffOn`)
 * is asked the same way, all of it: its owner answers each piece, once or
 * no, whatever the desk asks and whatever they let before.
 */
import type { Context } from "../../../../runtime/mod.ts";
import { type Answer, ask, originOf, type ToolContext } from "../../../agents/chat/contract.ts";
import { nameOf, namesFor } from "../../../access/spaces/contract.ts";
import type { Desk } from "../collections/desk.ts";
import { type Asked, onlyOnce, settingsOf } from "./settings.ts";
import { answererOf, staffOn } from "./where.ts";

export type Ask = {
  /** The computer's desk in the space: what a yes is for, whose it is, who answers, what it asks. */
  desk: Pick<Desk, "_id" | "computer" | "owner" | "answers" | "name" | "approve">;
  /** Whom the agent works for. */
  for: string;
  agent: string;
  thread: string;
  in?: string;
  work: Asked;
  detail: string;
  /** What a write or an edit would do, shortly. */
  preview?: string;
};

/** What an agent asks to do, as its person reads it: "run ls", "start npm run dev", "write a.md". */
export const asks = (a: { work: string; detail: string }): string =>
  a.work === "terminal" ? `run ${a.detail}` : a.work === "jobs" ? `start ${a.detail}` : a.detail;

/**
 * A computer's ask in words: what it would do, as its person reads it ("run
 * ls on laptop"), and what a yes beyond this once lets ("run commands on
 * laptop").
 */
export const wordsOf = (a: { work: string; detail: string; name?: string }) => {
  const computer = a.name ?? "this computer";
  return {
    text: `${asks(a)}${a.name ? ` on ${a.name}` : ""}`,
    covers: ({
      terminal: `run commands on ${computer}`,
      jobs: `start jobs on ${computer}`,
      writes: `change files on ${computer}`,
      publish: `publish what ${computer} serves`,
      destroy: `destroy ${computer}`,
    } as Record<string, string>)[a.work] ?? `use ${a.work} on ${computer}`,
  };
};

/**
 * The answers a computer's ask takes: what's asked every time (publishing,
 * destroying; anything staff's agent does on someone else's computer), once
 * or no; else this once, this conversation, for the routine that set it
 * going (when one did), always, or no.
 */
export const answersFor = (work: string, routine: boolean, staff = false): Answer[] =>
  staff || onlyOnce(work)
    ? ["once", "deny"]
    : ["once", "thread", ...(routine ? ["origin" as const] : []), "always", "deny"];

/**
 * True: go ahead. A string: what the agent is told instead (see chat's
 * `ask`: in a turn, its person is asked and the turn waits; elsewhere, it
 * says what it waits for).
 */
export async function allowed(
  ctx: Context & Partial<Pick<ToolContext, "callId" | "ask" | "answer">>,
  a: Ask,
): Promise<true | string> {
  const { desk } = a;
  // Staff's work on someone else's computer: its owner says yes to each piece, whatever it asks.
  const staff = staffOn(ctx.actor, desk);
  const approve = desk.approve ?? settingsOf(ctx).approve;
  if (!staff && !onlyOnce(a.work) && !approve.includes(a.work)) return true;
  const answerer = answererOf(desk, a.for, staff);
  const what = {
    terminal: "run this",
    jobs: "start this job",
    writes: "change this file",
    publish: "publish this",
    destroy: "destroy",
  }[a.work];
  const names = await namesFor(ctx, [answerer]);
  const owner = nameOf(answerer, names);
  const doingOn = (whose: string) =>
    a.work === "destroy"
      ? `destroy ${whose} computer for good, with its files`
      : a.work === "publish"
      ? `publish what ${whose} computer serves, for anyone to open`
      : `${what} on ${whose} computer`;
  const mine = answerer === a.for;
  const name = desk.name;
  return await ask(ctx, {
    owner: answerer,
    for: a.for,
    agent: a.agent,
    thread: a.thread,
    ...(a.in ? { in: a.in } : {}),
    work: a.work,
    on: desk._id,
    computer: desk.computer,
    detail: a.detail,
    ...wordsOf({ work: a.work, detail: a.detail, ...(name ? { name } : {}) }),
    ...(name ? { name } : {}),
    ...(a.preview ? { preview: a.preview } : {}),
    answers: answersFor(a.work, !!originOf(ctx.actor), staff),
    doing: doingOn(mine ? "their" : `${owner}'s`),
    question: `May I ${doingOn(mine ? "your" : `${owner}'s`)}?${
      mine ? "" : ` ${owner} answers.`
    }\n${a.detail}`,
  });
}
