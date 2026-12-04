/**
 * `computer.claimNames`: where many orgs are served, claims every preview's
 * label (and published name) as a name at the directory, once, as a deploy
 * first starts: previews made before claimed their host on one domain, and
 * now answer on every preview domain. Nobody calls it from outside: the
 * plugin's schedule does.
 */
import { defineAction } from "../../../../runtime/mod.ts";
import type { Preview } from "../collections/preview.ts";
import { hostsOf } from "../shared/claims.ts";

export const claimNamesAction = defineAction({
  description: "Claims every preview's label and published name at the directory",
  input: { type: "object", properties: {}, additionalProperties: false },
  run: async (ctx) => {
    const hosts = hostsOf(ctx);
    if (!hosts.claimName) return { claimed: 0 };
    const previews = await ctx.as().db.collection<Preview>("preview").find({});
    for (const p of previews) {
      await hosts.claimName(p._id, { preview: p._id });
      if (p.name) await hosts.claimName(p.name, { preview: p._id });
    }
    return { claimed: previews.length };
  },
});
