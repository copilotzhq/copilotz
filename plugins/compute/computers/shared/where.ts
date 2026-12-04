/**
 * Where an agent's work goes: a computer in the conversation's space (its
 * desk there: the one the agent names, else the space's default, else one
 * online), its folder, and who answers what it asks (the person it works
 * for, unless the computer's owner keeps that to themselves, or the work is
 * platform staff's on a computer that isn't theirs: see `staffOn`). Agents
 * use a space's computers only in its conversations, and none when it has
 * none.
 */
import type { Actor, Context } from "../../../../runtime/mod.ts";
import { personOf, principalOf } from "../../../../runtime/mod.ts";
import type { Desk } from "../collections/desk.ts";
import type { Scope } from "./workloads.ts";
import { nameOf, namesFor } from "../../../access/spaces/contract.ts";

/** Where work goes: the desk, whom it's for, its scope, and how many computers the space has. */
export type Where = {
  desk: Desk;
  person: string;
  scope: Scope;
  computers?: number;
};

/** The desks a space's agents may use, the one they use first. */
export async function desksIn(ctx: Context, space: string): Promise<Desk[]> {
  const desks = await ctx.as().db.collection<Desk>("desk").find({ in: space }, {
    sort: { seen: -1 },
  });
  return desks.sort((a, b) => Number(!!b.default) - Number(!!a.default));
}

/** How a computer is now, as an agent reads it: a cloud computer that isn't on wakes when used. */
export function stateOf(desk: Desk): "online" | "asleep" | "waking" | "offline" {
  if (desk.online) return "online";
  if (desk.status?.kind !== "cloud") return "offline";
  return desk.status.state === "waking" ? "waking" : "asleep";
}

/** One computer, for a list to choose from: `Laptop (online)`, `Cloud (asleep: wakes when used)`. */
const choiceOf = (desk: Desk) => {
  const state = stateOf(desk);
  return `${desk.name ?? desk.computer} (${
    state === "asleep" ? "asleep: using it wakes it" : state
  })`;
};

/** The space's computers to choose from. */
export const choices = (desks: Desk[]): string => desks.map(choiceOf).join(", ");

/**
 * A computer an agent names, among a space's: its desk's id, its computer's
 * id, or its name (any case; else the one whose name has it, when only one
 * does). Unknown or ambiguous, what the agent is told, with the names to
 * choose from.
 */
export function named(desks: Desk[], name: string): { desk: Desk } | { missing: string } {
  const exact = desks.find((d) => d._id === name || d.computer === name);
  if (exact) return { desk: exact };
  const key = name.trim().toLowerCase();
  const called = (d: Desk) => (d.name ?? "").trim().toLowerCase();
  const same = desks.filter((d) => called(d) === key);
  const like = same.length ? same : desks.filter((d) => key && called(d).includes(key));
  if (like.length === 1) return { desk: like[0] };
  if (like.length > 1) {
    return {
      missing: `More than one of this space's computers is called "${name}": ${
        like.map((d) => `${choiceOf(d)}, whose id is ${d._id}`).join("; ")
      }. Give the id of the one you mean.`,
    };
  }
  return {
    missing: desks.length
      ? `There's no computer called "${name}" in this space. Its computers: ${choices(desks)}.`
      : "There's no computer in this space.",
  };
}

/**
 * Where an agent works (`ctx.in`, its conversation's space): on the computer
 * it names (`computer`), else the space's default, else one online; or why it
 * can't (no person, no computer here, that one offline).
 */
export async function whereFor(
  ctx: Context,
  who: string,
  computer?: string,
  /** What's being done doesn't need the computer running (asking to destroy it). */
  options: { asleep?: boolean } = {},
): Promise<Where | { missing: string }> {
  const person = personOf(ctx.actor);
  if (!person) return { missing: "There's no person this work is for, so no computer to use." };
  const space = ctx.in;
  if (!space) {
    return { missing: "This conversation isn't in a space, so there's no computer here." };
  }
  // Read as whoever acts: work somewhere its person doesn't reach has no computer there.
  if (!await ctx.db.collection("space").findOne({ _id: space }, { projection: { _id: 1 } })) {
    return { missing: "There's no computer for this conversation: it isn't one of yours." };
  }
  const desks = await desksIn(ctx, space);
  if (computer) {
    const found = named(desks, computer);
    if ("missing" in found) return found;
    const chosen = found.desk;
    if (!chosen.online && !options.asleep) {
      const others = desks.filter((d) => d !== chosen && stateOf(d) !== "offline");
      return {
        missing: `${chosen.name ?? "That computer"} is ${
          stateOf(chosen) === "offline"
            ? `offline: ${
              nameOf(chosen.owner, await namesFor(ctx, [chosen.owner]))
            } can start it again`
            : "still waking: try again in a moment"
        }.${others.length ? ` Use another: ${choices(others)}.` : ""}`,
      };
    }
    return { ...placed(chosen, person, space, who), computers: desks.length };
  }
  const desk = desks.find((d) => d.online);
  if (!desk) {
    // People by name.
    const names = await namesFor(ctx, [person, ...(desks[0] ? [desks[0].owner] : [])]);
    return {
      missing: desks.length
        ? `This space's computer, ${desks[0].name ?? "theirs"}, is offline: ${
          nameOf(desks[0].owner, names)
        } can start it again (on it: deno task computer).`
        : `There's no computer in this space: ${
          nameOf(person, names)
        } can connect one, or add one of ` +
          "theirs, from the space (in the terminal: /computer connect or /computer share).",
    };
  }
  return { ...placed(desk, person, space, who), computers: desks.length };
}

/**
 * Whether work at this desk is platform staff's on someone else's computer:
 * whom it's for (the actor, or the person an agent works for) is in the org
 * as staff (the app's support access, marked `staff` on them by the access
 * plugin), and the computer isn't theirs. Its owner then says yes to every
 * piece of it, each on its own, whatever the desk asks (see shared/ask.ts).
 */
export function staffOn(actor: Actor | undefined, desk: Pick<Desk, "owner">): boolean {
  const principal = principalOf(actor);
  return principal?.kind === "person" && principal.staff === true && principal.id !== desk.owner;
}

/** What staff are told when they change something themselves on a computer that isn't theirs. */
export const STAFF_LOOK = "This computer isn't yours: as staff, you can't change anything on it " +
  "yourself. An agent here can, once its owner says yes to each step.";

/**
 * Who answers what an agent working for `person` asks at this desk: the
 * owner, where they keep that to themselves or the work is staff's on their
 * computer (`staff`, see `staffOn`); else `person`.
 */
export const answererOf = (
  desk: Pick<Desk, "answers" | "owner">,
  person: string,
  staff = false,
): string => desk.answers === "owner" || staff ? desk.owner : person;

/** Work on this desk: its folder in the space. */
const placed = (desk: Desk, person: string, space: string, who: string): Where => ({
  desk,
  person,
  scope: { space, folder: desk.folder, who },
});
