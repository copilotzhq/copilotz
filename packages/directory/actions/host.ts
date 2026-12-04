/**
 * Hosts orgs claim (see collections/org-host.ts), as an org's runtime asks
 * (its `directory` resource's `claimHost`, `releaseHost`: see
 * shared/member.ts). The system's: `member` has checked the host isn't the
 * app's own.
 *
 * - `host.claim` `{ org, host, target?, preview? }`: the host is the org's
 *   (again: its target changes); refused when it's another org's. A name,
 *   `<name>.*`, claims that first label on every domain (see
 *   collections/org-host.ts);
 * - `host.release` `{ org, host }`: it's no longer the org's (if it was);
 * - `host.free` `{ org, host }`: whether the org may claim it (nobody's, or
 *   its own already).
 */
import { defineAction, forbidden } from "pairz";
import type { OrgHost } from "../collections/org-host.ts";

/**
 * A host, as claims keep it: lowercase letters, digits, dots and hyphens,
 * and a port maybe; or a name, `<label>.*`.
 */
const host = {
  type: "string",
  pattern: "^([a-z0-9.-]+(:[0-9]{1,5})?|[a-z0-9-]+\\.\\*)$",
  maxLength: 253,
} as const;

export const claimHostAction = defineAction({
  description: "Makes a host an org's (its requests go to the org's routes, or to a target)",
  input: {
    type: "object",
    properties: {
      org: { type: "string" },
      host,
      target: { type: "string" },
      preview: { type: "string" },
    },
    required: ["org", "host"],
    additionalProperties: false,
  },
  run: async (ctx, input) => {
    const hosts = ctx.db.collection<OrgHost>("orgHost");
    const had = await hosts.findOne({ _id: input.host });
    if (had && had.org !== input.org) throw forbidden(`${input.host} is another org's.`);
    const kept = {
      ...(input.target ? { target: input.target } : {}),
      ...(input.preview ? { preview: input.preview } : {}),
    };
    if (had) {
      const gone = Object.fromEntries(
        (["target", "preview"] as const).filter((k) => !(k in kept)).map((k) => [k, ""]),
      );
      await hosts.updateOne({ _id: input.host }, {
        ...(Object.keys(kept).length ? { $set: kept } : {}),
        ...(Object.keys(gone).length ? { $unset: gone } : {}),
      });
    } else {
      await hosts.insertOne({
        _id: input.host,
        org: input.org,
        ...kept,
        at: new Date().toISOString(),
      });
    }
    return { host: input.host, org: input.org, ...(input.target ? { target: input.target } : {}) };
  },
});

export const releaseHostAction = defineAction({
  description: "A host is no longer an org's",
  input: {
    type: "object",
    properties: { org: { type: "string" }, host },
    required: ["org", "host"],
    additionalProperties: false,
  },
  run: async (ctx, input) => {
    const gone = await ctx.db.collection("orgHost").deleteOne({ _id: input.host, org: input.org });
    return { released: gone.deletedCount > 0 };
  },
});

export const freeHostAction = defineAction({
  description: "Whether an org may claim a host: nobody's, or its own already",
  input: {
    type: "object",
    properties: { org: { type: "string" }, host },
    required: ["org", "host"],
    additionalProperties: false,
  },
  run: async (ctx, input) => {
    const had = await ctx.db.collection<OrgHost>("orgHost").findOne({ _id: input.host });
    return { free: !had || had.org === input.org };
  },
});
