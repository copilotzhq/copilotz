/**
 * Previews of what a space's computer serves (see collections/preview.ts),
 * made by a person or, through the `preview` tool, by an agent for one:
 *
 * - `computer.preview` `{ in?, desk?, computer?, job?, port?, visibility? }`:
 *   the port a job serves (`port`; else the job's, or the first it listens
 *   on), on a computer of the space (`desk`, one of the space's, or
 *   `computer`, by its name or id; else the job's, whichever runs it; else
 *   one online first, as agents pick),
 *   at `https://<label>.<domain>/` on every preview domain. Where many orgs
 *   are served, its label is claimed for the org (its `directory`
 *   resource's `claimName`), so its requests come here. Only who may work
 *   in the space makes one; an agent, only for the space's members (its
 *   `preview` tool asks its person before opening one to anyone).
 * - `computer.previews` `{ in? }`: a space's previews, as the asker sees them.
 * - `computer.preview.visibility` `{ label, visibility }`: who may open it,
 *   changed in place (its address stays).
 * - `computer.unpreview` `{ label }`: takes one away, unpublished first.
 *
 * Changing or taking one away is for whoever made it, or the space's
 * managers. Platform staff make, change or take away none on a computer
 * that isn't theirs (their agent can, its owner asked first). `in` is the
 * space; a person's own Personal space when they give none.
 */
import { type Context, defineAction, people, personOf } from "../../../../runtime/mod.ts";
import type { Desk } from "../collections/desk.ts";
import type { Preview } from "../collections/preview.ts";
import { fail, hostsOf } from "../shared/claims.ts";
import { failed } from "../shared/failed.ts";
import { previewUrl } from "../shared/preview-url.ts";
import {
  notAnAgent,
  notStaffOn,
  previewToChange,
  setVisibility,
  unpublish,
} from "../shared/publish.ts";
import { settingsOf } from "../shared/settings.ts";
import { jobOn } from "../shared/jobs.ts";
import { desksIn, named } from "../shared/where.ts";
import { type Job, WORK } from "../shared/workloads.ts";
import { must } from "../../../access/spaces/contract.ts";

/** Previews' settings, or why there are none. */
function previewsOf(ctx: Context) {
  const previews = settingsOf(ctx).previews;
  if (!previews) throw fail("This app doesn't serve previews (the computers resource's previews).");
  return previews;
}

export { previewUrl, schemeOf } from "../shared/preview-url.ts";

/** A new preview's label: ten random letters and digits, then `-preview`. */
function newLabel() {
  const letters = "abcdefghijklmnopqrstuvwxyz0123456789";
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  return `${Array.from(bytes, (b) => letters[b % letters.length]).join("")}-preview`;
}

/** The space asked for: given, else the person's own (an agent always says which). */
async function spaceOf(ctx: Context, given: string | undefined) {
  if (given) return given;
  if (ctx.actor?.kind !== "person") throw fail("Which space?");
  return (await ctx.call<{ space: string }>("space.personal", {})).space;
}

const space = { type: "string" } as const;
const visibility = { enum: ["members", "link"] } as const;

/** What a preview is made of, as `computer.preview` takes it. */
export type PreviewInput = {
  in?: string;
  desk?: string;
  computer?: string;
  job?: string;
  port?: number;
  visibility?: "members" | "link";
};

/** Makes a preview (see `computer.preview`): its address, and its label. */
export async function makePreview(
  ctx: Context,
  input: PreviewInput,
): Promise<{ url: string; label: string }> {
  const settings = previewsOf(ctx);
  const person = personOf(ctx.actor);
  if (!person) throw fail("A preview is made for a person.", "forbidden");
  const where = await spaceOf(ctx, input.in);
  await must(ctx, "write", where, "You can't work in this space.");
  // The computer named; else the job's (whichever runs it); else one online first, else the
  // space's own (asleep, it wakes when asked).
  const desks = await desksIn(ctx, where);
  let who = ctx.actor?.kind === "agent" ? `agent:${ctx.actor.id}` : `person:${person}`;
  let found: Desk | undefined;
  let located: Job | undefined;
  if (input.computer) {
    const chosen = named(desks, input.computer);
    if ("missing" in chosen) throw fail(chosen.missing, "not_found");
    found = chosen.desk;
  } else if (input.desk) {
    found = desks.find((d) => d._id === input.desk);
  } else if (input.job) {
    const on = await jobOn(ctx, desks, where, input.job, who);
    found = on?.desk;
    located = on?.job;
  }
  const desk = found ?? (input.desk ? undefined : desks.find((d) => d.online) ?? desks[0]);
  if (!desk) {
    throw fail(
      input.desk
        ? "That computer isn't in this space."
        : "There's no computer in this space to preview.",
      input.desk ? "not_found" : "invalid",
    );
  }
  await notStaffOn(ctx, desk.computer);
  let port = input.port;
  let job: Job | undefined = located;
  if (located) {
    who = located.who;
    port ??= located.port ?? located.ports?.[0];
  } else if (input.job) {
    if (!desk.online) {
      throw fail(`${desk.name ?? "This space's computer"} is offline: give the port instead.`);
    }
    const scope = { space: where, folder: desk.folder, who };
    const jobs = await ctx.workers.call<Job[]>("computer", desk.computer, WORK.jobsList, {
      scope,
      all: true,
    });
    const error = failed(jobs);
    if (error) throw error;
    job = jobs.find((j) => j.id === input.job) ?? jobs.find((j) => j.name === input.job);
    if (!job) throw fail(`There's no job "${input.job}" in this space.`, "not_found");
    who = job.who;
    port ??= job.port ?? job.ports?.[0];
  }
  if (!port) {
    throw fail(
      job
        ? `Job "${job.name}" says no port, and listens on none yet: which port does it serve?`
        : "Which port? Give the port it serves, or the job that serves it.",
    );
  }
  const label = newLabel();
  // Where many orgs are served, its label is the org's on every domain, so its requests reach
  // this runtime.
  await hostsOf(ctx).claimName?.(label, { preview: label });
  const made: Preview = {
    _id: label,
    computer: desk.computer,
    space: where,
    folder: desk.folder,
    who,
    port,
    ...(job ? { job: job.id } : {}),
    by: person,
    visibility: input.visibility ?? "members",
    at: new Date().toISOString(),
  };
  await ctx.as().db.collection<Preview>("preview").insertOne(made);
  return { url: previewUrl(settings.domain, label), label };
}

export const previewAction = defineAction({
  description: "Makes an address for what a job on a space's computer serves",
  input: {
    type: "object",
    properties: {
      in: space,
      /** The space's computer to preview from (its desk there); else one online first. */
      desk: { type: "string" },
      /** Or that computer by its name (an agent's choice), or its id. */
      computer: { type: "string" },
      /** A job's id (or name), as the computer lists them: its port, unless `port` says. */
      job: { type: "string" },
      port: { type: "integer", minimum: 1, maximum: 65535 },
      visibility,
    },
    additionalProperties: false,
  },
  allow: people,
  run: (ctx, input) => {
    if (input.visibility === "link") notAnAgent(ctx);
    return makePreview(ctx, input);
  },
});

export const previewVisibilityAction = defineAction({
  description: "Changes who may open a preview, in place: its address stays",
  input: {
    type: "object",
    properties: { label: { type: "string" }, visibility },
    required: ["label", "visibility"],
    additionalProperties: false,
  },
  allow: people,
  run: async (ctx, input) => {
    if (input.visibility === "link") notAnAgent(ctx);
    const found = await previewToChange(ctx, input.label);
    await notStaffOn(ctx, found.computer);
    await setVisibility(ctx, found, input.visibility);
    return { label: found._id, visibility: input.visibility };
  },
});

export const previewsAction = defineAction({
  description: "A space's previews: what its computers serve, at addresses of their own",
  input: { type: "object", properties: { in: space }, additionalProperties: false },
  allow: people,
  run: async (ctx, input) => {
    const { domain } = previewsOf(ctx);
    // As the asker: the rules keep to the spaces they reach.
    const previews = await ctx.db.collection<Preview>("preview").find({
      space: await spaceOf(ctx, input.in),
    }, { sort: { at: -1 } });
    return { previews: previews.map((p) => ({ ...p, url: previewUrl(domain, p._id) })) };
  },
});

export const unpreviewAction = defineAction({
  description: "Takes a preview away: its address no longer opens",
  input: {
    type: "object",
    properties: { label: { type: "string" } },
    required: ["label"],
    additionalProperties: false,
  },
  allow: people,
  run: async (ctx, input) => {
    const { domains } = previewsOf(ctx);
    const found = await previewToChange(ctx, input.label);
    await notStaffOn(ctx, found.computer);
    await unpublish(ctx, found);
    await ctx.as().db.collection("preview").deleteOne({ _id: found._id });
    const hosts = hostsOf(ctx);
    await hosts.releaseName?.(found._id);
    // Claimed by host before labels were names, on the domain of then.
    for (const domain of domains) await hosts.releaseHost?.(`${found._id}.${domain}`);
    return { removed: found._id };
  },
});
