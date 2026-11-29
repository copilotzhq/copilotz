/**
 * `chat.open`: an empty chat in a space, before anything is said in it: a
 * chat to share on its own (a contact's, on a customer line), or one a page
 * opens. With `thread`, that's its id, and opening it again changes nothing
 * (a retry opens the same one). Its messages go to `agents`, who must answer
 * in the space (`not_here` otherwise), else to who answers new chats there.
 * With `channel`, it's named as one of the space's channels (a title, then,
 * is a must); with `starter`, it's the space's starter, its id
 * `starterOf(space)`: made once, whoever opens it first, and kept (never
 * archived nor moved).
 */
import { defineAction, failure, people } from "../../../../runtime/mod.ts";
import type { Thread } from "../collections/thread.ts";
import { agentsNamed, now, rosterOf } from "../shared/agents.ts";
import { starterOf } from "../shared/threads.ts";

export const openAction = defineAction({
  description: "Opens an empty chat in a space",
  input: {
    type: "object",
    properties: {
      thread: { type: "string", minLength: 1, maxLength: 200 },
      in: { type: "string", minLength: 1 },
      agents: { type: "array", items: { type: "string" }, maxItems: 10 },
      title: { type: "string", minLength: 1, maxLength: 120 },
      /** An agent working there may name it, as what it found. */
      renamable: { type: "boolean" },
      /** One of the space's channels: named, listed among them. */
      channel: { type: "boolean" },
      /** The space's starter: with `channel` and a title, its id `starterOf(in)`. */
      starter: { type: "boolean" },
    },
    required: ["in"],
    additionalProperties: false,
  },
  allow: people,
  run: async (ctx, input) => {
    const threads = ctx.db.collection<Thread>("thread");
    const title = input.title?.replace(/\s+/g, " ").trim();
    if ((input.channel || input.starter) && !title) {
      throw failure("invalid", "A channel has a name.", { public: true });
    }
    if (input.starter && (input.thread ?? starterOf(input.in)) !== starterOf(input.in)) {
      throw failure("invalid", `A space's starter is "${starterOf(input.in)}".`, { public: true });
    }
    const id = input.starter ? starterOf(input.in) : input.thread ?? crypto.randomUUID();
    if ((input.thread || input.starter) && await threads.findOne({ _id: id })) {
      return { thread: id };
    }
    const roster = await rosterOf(ctx, input.in);
    const asked = input.agents ?? roster.default;
    const agents = await agentsNamed(ctx, asked);
    const away = asked.filter((name) =>
      !agents[name] || (!roster.open && !roster.here.includes(name))
    );
    if (away.length) {
      throw failure(
        "not_here",
        `${away.join(", ")} ${away.length === 1 ? "doesn't" : "don't"} answer in that space.`,
      );
    }
    try {
      await threads.insertOne({
        _id: id,
        agents: asked,
        in: input.in,
        ...(title ? { title } : {}),
        ...(input.renamable ? { renamable: true } : {}),
        ...(input.channel || input.starter ? { channel: true } : {}),
        ...(input.starter ? { starter: true } : {}),
        messages: 0,
        at: now(),
      });
    } catch (error) {
      // Two people opening a space's starter at once: one makes it, the other finds it.
      if ((input.thread || input.starter) && await threads.findOne({ _id: id })) {
        return { thread: id };
      }
      throw error;
    }
    return { thread: id };
  },
});
