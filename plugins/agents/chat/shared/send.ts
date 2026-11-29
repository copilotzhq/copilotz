/** `send_message`: checking a call, building what it writes, and the tool as agents see it. */
import { type Context, principalOf } from "../../../../runtime/mod.ts";
import type { LlmTool } from "../../../models/contract.ts";
import type { Message } from "../collections/message.ts";
import type { Thread } from "../collections/thread.ts";
import { beyond, nameOf, namesFor } from "../../../access/spaces/contract.ts";
import { agentsNamed, now, rosterOf, SEND, type Team } from "./agents.ts";
import { chatOf, subthreadOf } from "./chat-of.ts";
import { starts } from "./delivery.ts";
import { previewOf, type Refused } from "./share.ts";
import { type Agent, DELEGATED, settingsOf, type Turn } from "./types.ts";

/**
 * Whether a message waits for its reply, as the agent asked (`waitForReply`;
 * `expectReply`, its old name, still works). Stored as `expectReply: false`.
 */
const waitOf = (input: Record<string, unknown>): boolean | undefined =>
  (input.waitForReply ?? input.expectReply) as boolean | undefined;

export type Send = {
  output: string;
  message?: Message & { hops: number };
  thread?: Thread;
  /**
   * The chat it's said in, when that's another conversation than the turn's
   * (`chatOf`): archived, it comes back with it.
   */
  chat?: string;
  /** It goes to another space: trusted code writes it, once its person may. */
  across?: true;
  /**
   * Not sent: it would go where not everyone reaches what this work may read
   * (a share, see share.ts), until the person it's done for says yes to there.
   */
  share?: Refused;
};

/**
 * Whether what's sent elsewhere goes beyond this work's bound, there (`to`:
 * a space, or a chat, `thread:<id>`), and isn't approved yet: the share it
 * waits on, with what it says. Trusted code writes it there, so the rules
 * don't ask: this does, as they would of the agent's own write.
 */
async function beyondHere(
  ctx: Context,
  to: string,
  text: string,
  approved: string[],
): Promise<Send | undefined> {
  const wider = await beyond(ctx, to);
  if (!wider || approved.includes(wider.to)) return undefined;
  const preview = previewOf({ text });
  return {
    output: `Not sent: that would show ${wider.named} what this conversation may draw on, and ` +
      "the person you work for has to say yes first.",
    share: { to: wider.to, named: wider.named, ...(preview ? { preview } : {}) },
  };
}

/**
 * Hands work to an agent of another space, in a new chat there that its members
 * see, for the same person, who must be able to write there. The sender need
 * not work there; and it may be who answers there, which is other work than
 * this, in another chat. The answer comes back to the chat it was sent from
 * (`back`).
 */
async function handOver(
  ctx: Context,
  t: Turn,
  step: string,
  id: string,
  input: Record<string, unknown>,
  space: string,
  where: string | undefined,
  approved: string[],
): Promise<Send> {
  const fail = (why: string) => ({ output: `Not sent: ${why}` });
  const principal = principalOf(ctx.actor);
  if (!principal) return fail("you aren't working for anyone who could send this there.");
  // Whether its person may write there, wherever they are: the agent itself works here only.
  const as = ctx.as({ ...principal, in: undefined });
  const can = await as.call<{ can: boolean }>("space.can", { space, verb: "write" })
    .then((r) => r.can, () => false);
  if (!can) return fail(`the person you work for can't write in the space "${space}".`);
  const roster = await rosterOf(as, space);
  const to = String(input.to ?? "") || roster.default[0] || roster.here[0];
  if (!to) return fail("no agent answers in that space.");
  if (!roster.here.includes(to)) {
    return fail(`nobody called "${to}" answers there. You can message: ${roster.here.join(", ")}.`);
  }
  if (!starts(ctx, t.hops + 1)) {
    return fail(
      `this conversation reached its limit of ${settingsOf(ctx).maxHops} agent messages in a row.`,
    );
  }
  const text = String(input.text ?? "");
  if (!text) return fail("the message is empty.");
  // Its members would read it: what this work may read beyond them, its person says yes to first.
  const waits = await beyondHere(ctx, space, text, approved);
  if (waits) return waits;
  const at = now();
  const fresh = `${id}:thread`;
  const chat = `/thread/${encodeURIComponent(fresh)}?in=${encodeURIComponent(space)}`;
  // Each end says which space the other is.
  const { called, from } = ends(as, t, where);
  return {
    output: `Sent to ${to} in a new chat in that space (${chat})${
      waitOf(input) === false ? "." : "; you'll have the reply before you continue."
    }`,
    across: true,
    message: {
      _id: id,
      thread: fresh,
      in: space,
      from: t.agent,
      to: [to],
      text,
      hops: t.hops + 1,
      via: { kind: DELEGATED, name: (await called(where)).slice(0, 120), path: from },
      back: { thread: t.thread, ...(where ? { in: where } : {}), from: await called(space) },
      ...(waitOf(input) === false ? { expectReply: false } : {}),
      at,
    },
    thread: {
      _id: fresh,
      title: text.length > 80 ? `${text.slice(0, 80).replace(/\s+\S*$/, "")}…` : text,
      parent: { thread: t.thread, message: step },
      agents: [to],
      in: space,
      at,
    },
  };
}

/**
 * Sends to a chat that's there already (`thread`): another of this space's, or
 * one in another space, for the same person, who must be able to write there.
 * Who answers is the agent named, if it answers there, else the chat's own;
 * the answer comes back to the chat it was sent from (`back`), as a hand-over's
 * does, and the message there says where it came from.
 */
async function toChat(
  ctx: Context,
  t: Turn,
  id: string,
  input: Record<string, unknown>,
  thread: string,
  where: string | undefined,
  approved: string[],
): Promise<Send> {
  const fail = (why: string) => ({ output: `Not sent: ${why}` });
  const principal = principalOf(ctx.actor);
  if (!principal) return fail("you aren't working for anyone who could write there.");
  // The chat as its person reaches it, wherever they are: the agent may work here only.
  const as = ctx.as({ ...principal, in: undefined });
  const chat = await as.db.collection<Thread>("thread").findOne({ _id: thread });
  if (!chat) return fail(`there's no chat "${thread}" the person you work for can read.`);
  const space = typeof input.space === "string" ? input.space : undefined;
  if (space && chat.in && space !== chat.in) {
    return fail(`that chat is in another space ("${chat.in}"), not "${space}".`);
  }
  if (chat.in) {
    const can = await as.call<{ can: boolean }>("space.can", { space: chat.in, verb: "write" })
      .then((r) => r.can, () => false);
    if (!can) return fail("the person you work for can't write in that chat's space.");
  }
  const roster = await rosterOf(as, chat.in);
  const own = (chat.agents ?? []).filter((name) => roster.open || roster.here.includes(name));
  const to = String(input.to ?? "") || own[0] || roster.default[0] || roster.here[0];
  if (!to) return fail("no agent answers in that chat.");
  if (to === t.agent && chat.in === where) return fail("you can't message yourself here.");
  if (!roster.open && !roster.here.includes(to)) {
    return fail(`nobody called "${to}" answers there. You can message: ${roster.here.join(", ")}.`);
  }
  if (!starts(ctx, t.hops + 1)) {
    return fail(
      `this conversation reached its limit of ${settingsOf(ctx).maxHops} agent messages in a row.`,
    );
  }
  const text = String(input.text ?? "");
  if (!text) return fail("the message is empty.");
  // Whoever reads that chat would read it: beyond what they reach, its person says yes first.
  const waits = await beyondHere(ctx, `thread:${thread}`, text, approved);
  if (waits) return waits;
  const { called, from } = ends(as, t, where);
  const title = chat.title ? `"${chat.title.slice(0, 80)}"` : "that chat";
  return {
    output: `Sent to ${to} in ${title} (/thread/${encodeURIComponent(thread)}${
      chat.in ? `?in=${encodeURIComponent(chat.in)}` : ""
    })${waitOf(input) === false ? "." : "; you'll have the reply before you continue."}`,
    across: true,
    chat: await chatOf(ctx.as().db, chat),
    message: {
      _id: id,
      thread,
      ...(chat.in ? { in: chat.in } : {}),
      from: t.agent,
      to: [to],
      text,
      hops: t.hops + 1,
      via: { kind: DELEGATED, name: (await called(where)).slice(0, 120), path: from },
      back: { thread: t.thread, ...(where ? { in: where } : {}), from: await called(chat.in) },
      ...(waitOf(input) === false ? { expectReply: false } : {}),
      at: now(),
    },
  };
}

/** What each end of a message sent elsewhere calls the other: a space's name, and the chat's path. */
function ends(as: Context, t: Turn, where?: string) {
  const spaces = as.db.collection<{ name?: string; kind?: string }>("space");
  const called = async (id?: string) => {
    const found = id ? await spaces.findOne({ _id: id }) : null;
    return found?.kind === "personal" ? "Personal" : found?.name ?? "another space";
  };
  const from = `/thread/${encodeURIComponent(t.thread)}${
    where ? `?in=${encodeURIComponent(where)}` : ""
  }`;
  return { called, from };
}

/** Checks a `send_message` call and builds what it writes; nothing is written yet. */
export const prepare = async (
  ctx: Context,
  t: Turn,
  step: string,
  id: string,
  input: Record<string, unknown>,
  /** Who answers where the thread is: only they are messaged as agents (any, when it's open). */
  here: () => Promise<Team>,
  known: () => Promise<Set<string>>,
  /** The space the turn's thread is in: what it writes goes there too. */
  where?: string,
  /** Where its person said yes to this call going, beyond what this work's bound shows. */
  approved: string[] = [],
): Promise<Send> => {
  // A chat that's there already, other than this one: wherever it is.
  const chat = typeof input.thread === "string" && input.thread.trim() ? input.thread : undefined;
  if (chat && chat !== t.thread) return await toChat(ctx, t, id, input, chat, where, approved);
  const space = typeof input.space === "string" ? input.space : undefined;
  if (space && space !== where) {
    return await handOver(ctx, t, step, id, input, space, where, approved);
  }
  if (space && !input.to) return { output: "Not sent: you're working in that space already." };
  const team = await here();
  const asked = String(input.to ?? "").trim();
  const agents = team.open && asked && !team.agents[asked]
    ? { ...team.agents, ...await agentsNamed(ctx, [asked]) }
    : team.agents;
  const text = String(input.text ?? "");
  const place = (input.in ?? "thread") as "thread" | "subthread" | "new_thread";
  const fail = (why: string) => ({ output: `Not sent: ${why}` });
  if (!text) return fail("the message is empty.");
  if (asked === t.agent) return fail("you can't message yourself.");
  // A person goes by their name or their id; left out, it's the one person in this chat.
  let to = asked;
  let called = asked;
  if (!agents[asked]) {
    const found = await whom(ctx, [...await known()], asked);
    if ("why" in found) {
      const names = [...Object.keys(agents).filter((n) => n !== t.agent), ...found.names];
      return fail(`${found.why} You can message: ${names.join(", ")}.`);
    }
    to = found.id;
    called = found.name;
  }
  if (agents[to] && !starts(ctx, t.hops + 1)) {
    return fail(
      `this conversation reached its limit of ${settingsOf(ctx).maxHops} agent messages in a row.`,
    );
  }
  const at = now();
  const inSpace = where ? { in: where } : {};
  // A person in this chat answers here, when they're back: what they say starts the agent's next
  // turn, with this chat before it.
  const inChat = !agents[to] && place === "thread";
  // Word to a person here goes on unless the agent asks to wait (waitForReply true): then it stops
  // until they answer, as anywhere else. Elsewhere, it waits unless told not to.
  const waiting = inChat ? waitOf(input) === true : waitOf(input) !== false;
  const base = {
    _id: id,
    ...inSpace,
    from: t.agent,
    to: [to],
    text,
    hops: t.hops + 1,
    ...(waiting ? {} : { expectReply: false }),
    at,
  };
  const waits = waiting ? "; you'll have the reply before you continue." : ".";
  if (inChat && !waiting) {
    return {
      output: `Sent to ${called}; your turn goes on. If you need their answer, ask in your ` +
        "answer: what they say then starts your next turn.",
      message: { ...base, thread: t.thread },
    };
  }
  if (place === "subthread") {
    const sub = subthreadOf(id);
    return {
      output: `Sent to ${called} in a subthread${waits}`,
      message: { ...base, thread: t.thread, subthread: sub },
      // A fork: whoever is messaged there sees this conversation up to the message.
      thread: {
        _id: sub,
        parent: { thread: t.thread, message: id },
        fork: true,
        // With a person, the agent who asked is there: what they reply there, it answers.
        agents: agents[to] ? [to] : [t.agent],
        ...inSpace,
        at,
      },
    };
  }
  if (place === "new_thread") {
    const fresh = `${id}:thread`;
    return {
      output: `Sent to ${called} in a new thread${waits}`,
      message: { ...base, thread: fresh },
      // Starts from the message alone, and records the step that started it.
      thread: {
        _id: fresh,
        title: text.slice(0, 80),
        parent: { thread: t.thread, message: step },
        agents: agents[to] ? [to] : [],
        ...inSpace,
        at,
      },
    };
  }
  return { output: `Sent to ${called}${waits}`, message: { ...base, thread: t.thread } };
};

/** A name or an id, the same however it's spaced or capitalized (and without a leading `@`). */
const plain = (s: string) =>
  s.normalize("NFKC").trim().replace(/^@/, "").replace(/\s+/g, " ").toLowerCase();

/**
 * How people show to an agent: by name; by id when they have none, or when
 * another here has the same one.
 */
export function shownPeople(ids: string[], names: Record<string, string>): string[] {
  const named = ids.map((id) => {
    const name = nameOf(id, names);
    return name === "someone" ? id : name;
  });
  return named.map((name, i) =>
    name !== ids[i] && named.filter((n) => plain(n) === plain(name)).length > 1
      ? `${name} (${ids[i]})`
      : name
  );
}

/**
 * The person a message is for, among the chat's (`people`, their ids): by id,
 * by name, or `Name (id)` as they're listed; left out, the only person here.
 */
export async function whom(
  ctx: Context,
  people: string[],
  asked: string,
): Promise<{ id: string; name: string } | { why: string; names: string[] }> {
  const names = people.length ? await namesFor(ctx, people).catch(() => ({})) : {};
  const shown = shownPeople(people, names);
  const at = (i: number) => ({ id: people[i], name: shown[i] });
  if (!asked) {
    return people.length === 1 ? at(0) : { why: "say who it's for (to).", names: shown };
  }
  const want = plain(asked);
  const bare = (id: string) => plain(id).replace(/^person:/, "");
  const byId = people.findIndex((id) => bare(id) === bare(asked));
  if (byId >= 0) return at(byId);
  const byName = people.flatMap((id, i) =>
    plain(shown[i]) === want || plain(nameOf(id, names)) === want ? [i] : []
  );
  if (byName.length === 1) return at(byName[0]);
  if (byName.length > 1) {
    return {
      why: `more than one person here is called "${asked}": say which, as listed.`,
      names: shown,
    };
  }
  return { why: `nobody called "${asked}" here.`, names: shown };
}

/** The `send_message` tool as an agent sees it: whom it can reach and how. */
export function sendTool(
  others: [string, Agent][],
  people: string[],
  /** The app shows threads as channels: a new one is a new channel, made when asked. */
  channels = false,
): LlmTool {
  const agents = others.map(([name, a]) => `- ${name}${a.description ? `: ${a.description}` : ""}`);
  return {
    name: SEND,
    description: [
      "Send a message to another agent or a person.",
      "To a person in this chat, it's said at once and your turn goes on: for word while you " +
      "work. To ask them something and stop until they answer, set waitForReply true (or ask " +
      "in your answer, which ends your turn). To an agent, or elsewhere " +
      "(a subthread, a new thread, another chat or space), unless waitForReply is false, your " +
      "turn pauses once this step's tools run, and resumes when every message you sent in it " +
      "has a reply: send several in one step to work in parallel. With waitForReply false, " +
      "your turn goes on, and their answer starts your next turn when it comes. Replies come " +
      "back to you wherever they were written.",
      "in: thread (here, for everyone), subthread (a side conversation hanging from your " +
      "message, where the recipient also sees this conversation so far), new_thread (a " +
      "separate conversation that starts from your message alone)." +
      (channels
        ? " Here, conversations are a space's channels, few and long-lived: keep side " +
          "work in a subthread, and start a new_thread only when someone asks for one."
        : ""),
      "thread: a conversation that's there already, by its id (list_conversations lists them): another of " +
      "this space's, or one in another space where the person you work for can write. Who " +
      "answers there gets it (to, or the chat's own agent), it says where it came from, and " +
      "the answer comes back here. Say everything needed: this conversation doesn't go along.",
      "space: to hand work that belongs to another space to who answers there, the id of one " +
      "your context lists: a new chat opens there, which its members see. to is optional, and " +
      "that may be you: you then work there as anyone there would, with that space's memories " +
      "and tools. Either way, say everything needed: this conversation doesn't go along, and " +
      "whoever is there can read it. Don't hand work back where it came from: answer it.",
      ...(agents.length ? ["Agents:", ...agents] : []),
      ...(people.length ? [`People: ${people.join(", ")}`] : []),
    ].join("\n"),
    input: {
      type: "object",
      properties: {
        to: {
          type: "string",
          description: "One agent or person, by name as listed (a person's id works too). " +
            "Left out, the one person in this chat.",
        },
        text: { type: "string" },
        in: { type: "string", enum: ["thread", "subthread", "new_thread"] },
        thread: { type: "string", description: "A chat that's there already, by its id." },
        space: { type: "string", description: "Another space's id, to hand work to its agents." },
        waitForReply: {
          type: "boolean",
          description: "Whether your turn stops until they answer. To a person in this chat, " +
            "false unless you say true; to anyone else, true unless you say false.",
        },
      },
      required: ["text"],
    },
  };
}
