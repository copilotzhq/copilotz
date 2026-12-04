/**
 * The org's tiers, as it keeps them (`tierTemplate`, one per tier, by its
 * name): its version of one of the app's (kinds' chains changed, its
 * fallbacks on members' plans, a title, its place among them, or `off`: taken
 * away), or one it made (`made`, whole).
 * Changed only through `tiers.save`, `tiers.order`, `tiers.remove` and
 * `tiers.restore`, by the org's owners and admins; everyone in the org reads
 * them, through `modelChoice.offered`.
 */
import { defineCollection } from "pairz";

export const tierTemplate = defineCollection({
  schema: {
    type: "object",
    properties: {
      title: { type: "string" },
      description: { type: "string" },
      order: { type: "number" },
      /** Kinds of work's chains, by kind. */
      agents: { type: "object" },
      /** Models tried on members' plans after any chain, where the org says (`plansFirst`). */
      fallbacks: { type: "array" },
      off: { type: "boolean" },
      made: { type: "boolean" },
      at: { type: "string" },
    },
    required: ["at"],
  },
});

/**
 * Kinds of work an org added (`tierKind`, by name): what it's called, and
 * the app's kind it starts from, whose chain it takes in any tier that
 * doesn't name it. Through `tiers.kind`, by owners and admins.
 */
export const tierKind = defineCollection({
  schema: {
    type: "object",
    properties: {
      title: { type: "string" },
      description: { type: "string" },
      base: { type: "string" },
      at: { type: "string" },
    },
    required: ["title", "base", "at"],
  },
});
