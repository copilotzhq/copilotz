/**
 * Agents as chat's web front end shows them: each by what it's shown as
 * (the name people gave it, "Maya"; one of the app's, by what it's called,
 * `researcher`) with its emoji, as `thread.agents` says; the `@name` being
 * typed at the caret, the agents it could be, and putting one there; and
 * which names a message mentioned that don't answer where it went.
 */
import type { Agent } from "../../shared/types.ts";

/** How an agent shows: its name, and its emoji if it has one. */
export type Shown = { name: string; icon?: string };

/** How agent `id` shows: by its name, or its id when it has none (the app's). */
export const shownAs = (id: string, agent?: Pick<Agent, "name" | "icon">): Shown => ({
  name: agent?.name || id,
  ...(agent?.icon ? { icon: agent.icon } : {}),
});

/** Each of `ids` that's an agent in `agents`, as it shows. */
export const shownAll = (
  ids: Iterable<string>,
  agents: Record<string, Agent>,
): Record<string, Shown> =>
  Object.fromEntries(
    [...new Set(ids)].filter((id) => agents[id]).map((id) => [id, shownAs(id, agents[id])]),
  );

/** An agent `@` lists: its id (what's typed), how it shows, and what it does. */
export type Mentionable = { id: string; name: string; icon?: string; description?: string };

/**
 * The agents answering where `team` says (`thread.agents`), as `@` lists
 * them: who answers new chats first, each with how it shows and what it does.
 */
export const mentionable = (
  team: { here: string[]; default: string[]; agents: Record<string, Agent> },
): Mentionable[] =>
  [
    ...team.default.filter((id) => team.here.includes(id)),
    ...team.here.filter((id) => !team.default.includes(id)),
  ].map((id) => ({
    id,
    ...shownAs(id, team.agents[id]),
    ...(team.agents[id]?.description ? { description: team.agents[id].description } : {}),
  }));

/** An agent's page (the address is `/agent/<id>`, whichever front end shows it). */
export const agentPath = (id: string) => `/agent/${encodeURIComponent(id)}`;

/** Text as it's matched: any case, any accents. */
const fold = (text: string) => text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** `@name` mentions in a message, in order, once each, as `chat.send` reads them. */
export const mentions = (text: string): string[] => [
  ...new Set([...text.matchAll(/(?:^|\s)@([\w.-]*\w)/g)].map((m) => m[1])),
];

/** The names `text` mentions (`@maya`) that aren't among the agents answering `here`. */
export const unanswered = (text: string, here: string[]): string[] =>
  mentions(text).filter((name) => !here.includes(name));

/** An `@name` being typed: what's typed after the `@`, and where it starts and ends. */
export type Typing = { query: string; start: number; end: number };

/** The `@name` the caret is in, if it's in one: from its `@` to the end of the word. */
export function typingAt(text: string, caret: number): Typing | undefined {
  const typed = /(?:^|\s)@([\w.-]*)$/.exec(text.slice(0, caret));
  if (!typed) return undefined;
  const rest = /^[\w.-]*/.exec(text.slice(caret))![0];
  return { query: typed[1], start: caret - typed[1].length - 1, end: caret + rest.length };
}

/** `text` with the `@name` typed at `at` made `@id`, a space after it, and the caret there. */
export function mention(text: string, at: Typing, id: string): { text: string; caret: number } {
  const after = text.slice(at.end);
  const put = `@${id} `;
  const rest = after.startsWith(" ") ? after.slice(1) : after;
  return { text: text.slice(0, at.start) + put + rest, caret: at.start + put.length };
}

/**
 * The agents `query` could be (what's typed after `@`): those whose id or
 * name starts with it first, then those with a word that does, each in the
 * order given; all of them for nothing typed.
 */
export function matching<A extends { id: string; name: string }>(agents: A[], query: string): A[] {
  const q = fold(query);
  if (!q) return agents;
  const rank = (a: A) => {
    const id = fold(a.id);
    const name = fold(a.name);
    if (id.startsWith(q) || name.startsWith(q)) return 0;
    const words = [...id.split(/[._-]+/), ...name.split(/[\s._-]+/)];
    return words.some((w) => w.startsWith(q)) ? 1 : 2;
  };
  return agents.map((a) => ({ a, r: rank(a) })).filter(({ r }) => r < 2)
    .sort((x, y) => x.r - y.r).map(({ a }) => a);
}

/**
 * Who what's typed goes to, as `chat.send` reads it, for the box to show:
 * the agents here it mentions (`named`); else the agent waiting on an
 * answer from you (`asked`); else the chat's own, a new chat's being who
 * answers new chats (`usual`).
 */
export function addressed(
  text: string,
  o: { here: string[]; asking?: string; usual: string[] },
): { to: string[]; why: "named" | "asked" | "usual" } {
  const named = mentions(text).filter((name) => o.here.includes(name));
  if (named.length) return { to: named, why: "named" };
  if (o.asking) return { to: [o.asking], why: "asked" };
  return { to: o.usual, why: "usual" };
}

/** `text` in pieces, each `@name` naming an agent `here` a piece of its own, marked. */
export function marked(text: string, here: string[]): { text: string; mention?: true }[] {
  const pieces: { text: string; mention?: true }[] = [];
  let from = 0;
  for (const m of text.matchAll(/(?:^|\s)(@([\w.-]*\w))/g)) {
    if (!here.includes(m[2])) continue;
    const at = m.index! + m[0].length - m[1].length;
    if (at > from) pieces.push({ text: text.slice(from, at) });
    pieces.push({ text: m[1], mention: true });
    from = at + m[1].length;
  }
  if (from < text.length || !pieces.length) pieces.push({ text: text.slice(from) });
  return pieces;
}

/**
 * Backspace right after a whole `@name` naming an agent `here`: the text
 * without it, and the caret where it began (as a mention goes in Slack);
 * anywhere else, nothing.
 */
export function unmention(
  text: string,
  caret: number,
  here: string[],
): { text: string; caret: number } | undefined {
  const m = /(?:^|\s)@([\w.-]*\w)$/.exec(text.slice(0, caret));
  if (!m || !here.includes(m[1]) || /^[\w.-]/.test(text.slice(caret))) return undefined;
  const start = caret - m[1].length - 1;
  return { text: text.slice(0, start) + text.slice(caret), caret: start };
}
