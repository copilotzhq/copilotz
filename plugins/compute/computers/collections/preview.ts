/**
 * Previews: what a job on a space's computer serves (a port of its), at an
 * address of its own, `https://<_id>.<domain>/` on each preview domain (see
 * resources/previews.ts), the first's shown. Its id is its host's first
 * label: ten random letters and digits, then `-preview`. It lives in the
 * space (the `shared` resource: `space`), whose members see it, as they see
 * its computers; `link` lets anyone with the address open it, `members`
 * only the space's members, signed in. Who may open it changes in place:
 * its address stays.
 *
 * Published (`name`), it's also `https://<name>.<domain>/` on each publish
 * domain, open to anyone, and its job is kept running (see
 * shared/publish.ts); a custom domain (collections/domain.ts) may answer
 * for it too.
 */
import { defineCollection, type Infer, people, type ReadContext } from "../../../../runtime/mod.ts";
import type { Domain } from "./domain.ts";
import { publishedUrls } from "../shared/hosts.ts";
import { previewUrl } from "../shared/preview-url.ts";
import { settingsOf } from "../shared/settings.ts";

const previewSchema = {
  type: "object",
  properties: {
    computer: { type: "string" },
    space: { type: "string" },
    /** The computer's folder for the space, and whose jobs (`scope.who`) serve it. */
    folder: { type: "string" },
    who: { type: "string" },
    port: { type: "integer" },
    /** The job that serves it, when it was made from one. */
    job: { type: "string" },
    /** The person who made it (or whose agent did). */
    by: { type: "string" },
    visibility: { type: "string", enum: ["members", "link"] },
    /** The name it's published under: one across the whole app, while it's published. */
    name: { type: "string" },
    /** When it was published. */
    published: { type: "string" },
    at: { type: "string" },
  },
  required: ["computer", "space", "folder", "who", "port", "by", "visibility", "at"],
} as const;

/** It, if its computer is still in its space (a desk there), as the web host reads it. */
async function served(found: Preview | null, ctx: ReadContext): Promise<Preview | null> {
  if (!found) return null;
  const desk = await ctx.db.collection("desk").findOne({
    computer: found.computer,
    in: found.space,
  });
  return desk ? found : null;
}

export const preview = defineCollection({
  schema: previewSchema,
  indexes: [["space"], ["computer"], ["name"]],
  queries: {
    /**
     * A space's previews, the newest first, each with its address (`url`)
     * and, where the app publishes, where (`publishing`: its domains, and
     * where custom domains point); a published one with its addresses on
     * each publish domain (`urls`) and its custom domains (`domains`).
     */
    here: {
      allow: people,
      run: async (previews, params: { in: string }, ctx) => {
        const settings = settingsOf(ctx);
        const domain = settings.previews?.domain;
        const found = await previews.find({ space: params.in }, { sort: { at: -1 } });
        const custom = found.some((p) => p.name)
          ? await ctx.db.collection<Domain>("domain").find({ space: params.in }, {
            sort: { at: 1 },
          })
          : [];
        const { publish } = settings;
        const publishing = publish
          ? { domains: publish.domains, ...(publish.cname ? { cname: publish.cname } : {}) }
          : undefined;
        return found.map((p) => ({
          ...p,
          ...(domain ? { url: previewUrl(domain, p._id) } : {}),
          ...(publishing ? { publishing } : {}),
          ...(p.name
            ? {
              urls: publishedUrls(p.name, settings.publish?.domains ?? []),
              domains: custom.filter((d) => d.name === p.name),
            }
            : {}),
        }));
      },
    },
    /**
     * A preview by its label, while its computer is still in its space (a
     * desk there): the web host's, as the system, for each request.
     */
    label: async (previews, params: { label: string }, ctx) =>
      await served(await previews.findOne({ _id: String(params.label ?? "") }), ctx),
    /** The preview published under a name, on the same terms: the system's. */
    named: async (previews, params: { name: string }, ctx) =>
      params.name ? await served(await previews.findOne({ name: String(params.name) }), ctx) : null,
  },
});

export type Preview = Infer<typeof previewSchema> & {
  _id: string;
  /** Its address, as `preview.here` gives it. */
  url?: string;
  /** Where the app publishes: its domains, and where a custom domain's CNAME points. */
  publishing?: { domains: string[]; cname?: string };
  /** Published, its addresses on each publish domain, and its custom domains. */
  urls?: string[];
  domains?: Domain[];
};
