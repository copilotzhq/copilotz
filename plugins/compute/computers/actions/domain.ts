/**
 * Custom domains for published names (see shared/domains.ts):
 *
 * - `domain.claim` `{ host, name }`: the host is to answer for the published
 *   name: the DNS records to make (`records`: the TXT record that proves
 *   it's yours, and where its CNAME points when the app says), and the
 *   domain, waiting to be verified.
 * - `domain.verify` `{ host }`: looks for its TXT record; found, it's
 *   served from then on (`verified`).
 * - `domain.remove` `{ host }`: no longer served, nor the org's.
 * - `domain.list` `{ in? }`: the domains of a space's published names, or
 *   of every space the asker reaches.
 *
 * For those who may change the published preview: who made it, or who
 * manages its space; never platform staff on a computer that isn't theirs.
 * People only: agents don't add domains. Only where the app says where a
 * domain points (`publish.cname`): without it, `claim` refuses and the page
 * doesn't offer them.
 */
import { type Context, defineAction, people, personOf } from "../../../../runtime/mod.ts";
import type { Domain } from "../collections/domain.ts";
import type { Preview } from "../collections/preview.ts";
import { fail } from "../shared/claims.ts";
import { claimDomain, recordName, removeDomain, verifyDomain } from "../shared/domains.ts";
import { plainHost } from "../shared/hosts.ts";
import { notStaffOn, previewToChange } from "../shared/publish.ts";
import { settingsOf } from "../shared/settings.ts";

const host = { type: "string", minLength: 4, maxLength: 253 } as const;

/** Agents don't add or change domains: people do. */
function inPeople(ctx: Context) {
  if (ctx.actor?.kind === "agent") throw fail("Custom domains are people's to add.", "forbidden");
}

/** The DNS records a domain needs: its TXT record, and its CNAME where the app says. */
const recordsOf = (ctx: Context, domain: Domain) => {
  const cname = settingsOf(ctx).publish?.cname;
  return [
    ...(cname ? [{ type: "CNAME", name: domain._id, value: cname }] : []),
    { type: "TXT", name: recordName(domain._id), value: domain.token },
  ];
};

/** The published preview a name is, that the caller may change. */
async function publishedAs(ctx: Context, name: string): Promise<Preview> {
  const found = await ctx.db.collection<Preview>("preview").findOne({ name });
  if (!found) throw fail(`Nothing here is published as ${name}.`, "not_found");
  const preview = await previewToChange(ctx, found._id);
  await notStaffOn(ctx, preview.computer);
  return preview;
}

/** A domain the caller reaches, and its published preview, which they may change. */
async function domainToChange(ctx: Context, given: string) {
  const domain = await ctx.db.collection<Domain>("domain").findOne({ _id: plainHost(given) });
  if (!domain) throw fail("No such domain here.", "not_found");
  return { domain, preview: await publishedAs(ctx, domain.name) };
}

export const domainClaimAction = defineAction({
  description: "Claims a domain of yours for a published name: the DNS records that prove it",
  input: {
    type: "object",
    properties: { host, name: { type: "string" } },
    required: ["host", "name"],
    additionalProperties: false,
  },
  allow: people,
  run: async (ctx, input) => {
    inPeople(ctx);
    // Where a domain points is the app's to say: without it, there are no custom domains.
    if (!settingsOf(ctx).publish?.cname) {
      throw fail("Custom domains aren't offered here.", "unavailable");
    }
    const preview = await publishedAs(ctx, input.name.toLowerCase());
    const domain = await claimDomain(ctx, preview, input.host, personOf(ctx.actor)!);
    return { domain, records: recordsOf(ctx, domain) };
  },
});

export const domainVerifyAction = defineAction({
  description: "Looks for a domain's TXT record: found, the domain is served from then on",
  input: {
    type: "object",
    properties: { host },
    required: ["host"],
    additionalProperties: false,
  },
  allow: people,
  run: async (ctx, input) => {
    inPeople(ctx);
    const { domain, preview } = await domainToChange(ctx, input.host);
    const checked = await verifyDomain(ctx, domain, preview);
    return {
      ...checked,
      records: recordsOf(ctx, checked.domain),
      ...(checked.found ? {} : {
        why: `There's no TXT record ${recordName(domain._id)} saying ${domain.token} yet. ` +
          "DNS can take a while: try again in a few minutes.",
      }),
    };
  },
});

export const domainRemoveAction = defineAction({
  description: "Takes a custom domain away: it's no longer served",
  input: {
    type: "object",
    properties: { host },
    required: ["host"],
    additionalProperties: false,
  },
  allow: people,
  run: async (ctx, input) => {
    inPeople(ctx);
    const { domain } = await domainToChange(ctx, input.host);
    await removeDomain(ctx, domain._id);
    return { removed: domain._id };
  },
});

export const domainListAction = defineAction({
  description: "The custom domains of a space's published names, or of every space you reach",
  input: { type: "object", properties: { in: { type: "string" } }, additionalProperties: false },
  allow: people,
  run: async (ctx, input) => {
    // As the asker: the rules keep to the spaces they reach.
    const domains = await ctx.db.collection<Domain>("domain").find(
      input.in ? { space: input.in } : {},
      { sort: { at: 1 } },
    );
    return { domains: domains.map((d) => ({ ...d, records: recordsOf(ctx, d) })) };
  },
});
