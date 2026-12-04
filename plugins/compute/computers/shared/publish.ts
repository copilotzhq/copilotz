/**
 * Publishing: a preview made public under a name of its own (see
 * collections/preview.ts). The name is one across the whole app: where many
 * orgs are served, it's claimed for the org at the directory (its
 * `claimName`: `shop` answers `shop.pairz.app` and `shop.copilotz.app` at
 * once). A published preview is open to anyone (`link`), and its job is
 * kept running: started again when it ends on its own and when its computer
 * starts (`computer.jobs.keep`).
 *
 * Who changes a preview (who may open it, publishing it, its domains): who
 * made it, or those who manage its space. An agent does it only through
 * its tools, which ask its person first (`publish`, every time). Platform
 * staff change none of it themselves on a computer that isn't theirs
 * (`notStaffOn`): their agent can, its owner asked first (see shared/ask.ts).
 */
import type { Context } from "../../../../runtime/mod.ts";
import { mustOwnOr } from "../../../access/spaces/contract.ts";
import type { Preview } from "../collections/preview.ts";
import { fail, hostsOf } from "./claims.ts";
import { removeDomain } from "./domains.ts";
import { failed } from "./failed.ts";
import { nameProblem, publishedUrls } from "./hosts.ts";
import { settingsOf } from "./settings.ts";
import { WORK } from "./workloads.ts";
import { STAFF_LOOK, staffOn } from "./where.ts";

/** What an agent is told when it calls what opens a preview to anyone itself. */
export const AGENTS_ASK =
  "An agent opens what a computer serves to anyone only with its preview or publish tool, " +
  "which asks its person first.";

/** Refuses an agent: it opens a preview to anyone only through its tools, which ask first. */
export function notAnAgent(ctx: Pick<Context, "actor">): void {
  if (ctx.actor?.kind === "agent") throw fail(AGENTS_ASK, "forbidden");
}

/**
 * Refuses platform staff who, themselves, make, open, publish or take away
 * a preview of a computer that isn't theirs (see `staffOn`). An agent isn't
 * refused here: its tools ask the computer's owner first.
 */
export async function notStaffOn(ctx: Context, computer: string): Promise<void> {
  if (ctx.actor?.kind !== "person") return;
  const found = await ctx.as().db.collection<{ owner: string }>("computer").findOne(
    { _id: computer },
    { projection: { owner: 1 } },
  );
  if (staffOn(ctx.actor, { owner: found?.owner ?? "" })) throw fail(STAFF_LOOK, "forbidden");
}

/** A preview the caller may change: who made it, or those who manage its space. */
export async function previewToChange(ctx: Context, label: string): Promise<Preview> {
  const found = await ctx.db.collection<Preview>("preview").findOne({ _id: label });
  if (!found) throw fail("No such preview here.", "not_found");
  await mustOwnOr(
    ctx,
    found.by,
    "manage",
    found.space,
    "Only who made it, or those who manage its space, can.",
  );
  return found;
}

/** Who may open it, changed in place: its address stays. A published one stays open to anyone. */
export async function setVisibility(
  ctx: Context,
  preview: Preview,
  visibility: "members" | "link",
): Promise<void> {
  if (preview.name && visibility !== "link") {
    throw fail(`It's published as ${preview.name}, open to anyone: unpublish it first.`);
  }
  await ctx.as().db.collection<Preview>("preview").updateOne({ _id: preview._id }, {
    $set: { visibility },
  });
}

/** What a name another preview has (here, or another org) says. */
const taken = (name: string) => `"${name}" is taken.`;

/** Why `name` can't be published under here (for `label`, which may have it already), or nothing. */
export async function nameTaken(
  ctx: Context,
  name: string,
  label?: string,
): Promise<string | undefined> {
  const publish = settingsOf(ctx).publish;
  if (!publish) return "This app doesn't publish (the computers resource's publish).";
  const problem = nameProblem(name, publish.reserved);
  if (problem) return problem;
  const here = await ctx.as().db.collection<Preview>("preview").findOne({ name });
  if (here && here._id !== label) return taken(name);
  if (await hostsOf(ctx).nameFree?.(name) === false) return taken(name);
  return undefined;
}

/** What publishing says: where it is now, and what it couldn't do (keep its job running). */
export type Published = { label: string; name: string; urls: string[]; note?: string };

/**
 * Publishes `preview` under `name`: claimed (refused when taken), open to
 * anyone, its job kept running. Published again under another name, the
 * old one goes, and its custom domains follow the new one.
 */
export async function publish(ctx: Context, preview: Preview, name: string): Promise<Published> {
  const why = await nameTaken(ctx, name, preview._id);
  if (why) throw fail(why, why === taken(name) ? "conflict" : "invalid");
  const { domains } = settingsOf(ctx).publish!;
  const hosts = hostsOf(ctx);
  await hosts.claimName?.(name, { preview: preview._id });
  const system = ctx.as().db;
  if (preview.name && preview.name !== name) {
    await system.collection("domain").updateMany({ name: preview.name }, { $set: { name } });
    await hosts.releaseName?.(preview.name);
  }
  await system.collection<Preview>("preview").updateOne({ _id: preview._id }, {
    $set: { name, visibility: "link", published: new Date().toISOString() },
  });
  const note = await keepJob(ctx, preview);
  return {
    label: preview._id,
    name,
    urls: publishedUrls(name, domains),
    ...(note ? { note } : {}),
  };
}

/** No longer published: its name goes (anyone may take it), and its custom domains with it. */
export async function unpublish(ctx: Context, preview: Preview): Promise<void> {
  if (!preview.name) return;
  const domains = await ctx.as().db.collection<{ _id: string }>("domain").find({
    name: preview.name,
  });
  for (const domain of domains) await removeDomain(ctx, domain._id);
  await hostsOf(ctx).releaseName?.(preview.name);
  await ctx.as().db.collection<Preview>("preview").updateOne({ _id: preview._id }, {
    $unset: { name: "", published: "" },
  });
}

/**
 * Keeps the preview's job running (`computer.jobs.keep`): nothing when it
 * did, else what it couldn't (made from a port, not a job; its computer
 * offline, or its program older).
 */
async function keepJob(ctx: Context, preview: Preview): Promise<string | undefined> {
  if (!preview.job) {
    return "It's served from a port, not a job: whatever serves it there keeps it up.";
  }
  try {
    const answer = await ctx.workers.call("computer", preview.computer, WORK.jobsKeep, {
      scope: { space: preview.space, folder: preview.folder, who: preview.who },
      id: preview.job,
      keep: true,
    });
    const error = failed(answer);
    if (error) throw error;
    return undefined;
  } catch (error) {
    const said = error instanceof Error ? error.message : String(error);
    return `Its job couldn't be kept running (${said}): start it again with keep on.`;
  }
}
