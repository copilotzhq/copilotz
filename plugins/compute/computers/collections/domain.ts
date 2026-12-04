/**
 * Custom domains: a host of an org's own (`shop.example.com`, its `_id`)
 * that answers for a name it published, as `<name>.<publish domain>` does
 * (see shared/domains.ts). Claimed, it waits (`token`) until a DNS TXT
 * record `_pairz.<host>` says the token, which proves the org holds the
 * host; checked then (`domain.verify`), it's `verified`, claimed for the
 * org where many are served (the directory's), and served. It lives in the
 * published app's space, whose members see it, as they see its previews.
 */
import { defineCollection, type Infer } from "../../../../runtime/mod.ts";

const domainSchema = {
  type: "object",
  properties: {
    /** The published name it answers for. */
    name: { type: "string" },
    space: { type: "string" },
    /** What the TXT record `_pairz.<host>` says to prove it's the org's. */
    token: { type: "string" },
    /** Who claimed it. */
    by: { type: "string" },
    at: { type: "string" },
    /** When the TXT record was found: from then on, it's served. */
    verified: { type: "string" },
    /** What the app's TLS said of it once verified (`customHostnames`): its certificate's state. */
    certificate: { type: "string" },
  },
  required: ["name", "space", "token", "by", "at"],
} as const;

export const domain = defineCollection({
  schema: domainSchema,
  indexes: [["space"], ["name"]],
  queries: {
    /** A verified host's domain: the web host's, as the system, for each request. */
    host: async (domains, params: { host: string }) => {
      const found = await domains.findOne({ _id: String(params.host ?? "").toLowerCase() });
      return found?.verified ? found : null;
    },
  },
});

export type Domain = Infer<typeof domainSchema> & { _id: string };
