/**
 * Hosts orgs claimed (`shop.example.com`, an app's own): the directory
 * hands a request to one to that org's routes by host (see
 * routes/forward.ts), and the app's front sends it straight to `target`
 * when there's one (an app running elsewhere: its Cloud Run URL). A host is
 * one org's at a time.
 *
 * A name (`<name>.*`, its `_id`) is a host's first label on whichever
 * domain: `shop` claims `shop.pairz.app` and `shop.copilotz.app` at once
 * (a name published on every publish domain, a preview's label on every
 * preview domain), so the domains can change without claiming again. A
 * host's own claim comes first; the org's runtime checks the domain.
 */
import { defineCollection, type Infer } from "pairz";

const orgHostSchema = {
  type: "object",
  properties: {
    /** The org whose it is. */
    org: { type: "string" },
    /** Where the front sends its requests, rather than to the app. */
    target: { type: "string" },
    /** What it serves in the org (a preview's label), for whoever reads the claims. */
    preview: { type: "string" },
    at: { type: "string" },
  },
  required: ["org", "at"],
} as const;

export const orgHost = defineCollection({
  schema: orgHostSchema,
  indexes: [["org"]],
  queries: {
    /**
     * Whose a host is, and where its requests go: `{ org, target? }`, or
     * null. Its own claim, else its first label's name. The system's.
     */
    resolve: async (hosts, params: { host: string }) => {
      const host = String(params.host ?? "").toLowerCase();
      const found = await hosts.findOne({ _id: host }) ??
        (/^[^.*]+\.[^*]/.test(host) ? await hosts.findOne({ _id: nameOf(host) }) : null);
      return found ? { org: found.org, ...(found.target ? { target: found.target } : {}) } : null;
    },
  },
});

export type OrgHost = Infer<typeof orgHostSchema> & { _id: string };

/** A host's first label, as a name's claim keeps it: `shop.pairz.app` is `shop.*`. */
export const nameOf = (host: string): string => `${host.split(".")[0]}.*`;
