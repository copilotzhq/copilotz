/**
 * Publishing a preview under a name (see shared/publish.ts):
 *
 * - `computer.publish` `{ label, name }`: the preview answers at
 *   `https://<name>.<domain>/` on every publish domain too, open to anyone,
 *   its job kept running. Published again under another name, it moves.
 *   It answers its addresses (`urls`), and what it couldn't do (`note`:
 *   keep its job running).
 * - `computer.unpublish` `{ label }`: the name goes, with its custom
 *   domains; the preview stays, open to anyone with its link.
 * - `computer.publish.check` `{ name, label? }`: whether the name is free
 *   (for that preview), why not, and where it would be: `{ free, why?, urls }`.
 *
 * For whoever made the preview, or those who manage its space; never
 * platform staff on a computer that isn't theirs. An agent publishes with
 * its `publish` tool, which asks its person (or that computer's owner) first.
 */
import { defineAction, people } from "../../../../runtime/mod.ts";
import { fail } from "../shared/claims.ts";
import { publishedUrls } from "../shared/hosts.ts";
import {
  nameTaken,
  notAnAgent,
  notStaffOn,
  previewToChange,
  publish,
  unpublish,
} from "../shared/publish.ts";
import { settingsOf } from "../shared/settings.ts";

const label = { type: "string" } as const;
const name = { type: "string", maxLength: 63 } as const;

export const publishAction = defineAction({
  description: "Publishes a preview under a name, open to anyone, its job kept running",
  input: {
    type: "object",
    properties: { label, name },
    required: ["label", "name"],
    additionalProperties: false,
  },
  allow: people,
  run: async (ctx, input) => {
    notAnAgent(ctx);
    if (!settingsOf(ctx).publish) {
      throw fail("This app doesn't publish (the computers resource's publish).");
    }
    const found = await previewToChange(ctx, input.label);
    await notStaffOn(ctx, found.computer);
    return await publish(ctx, found, input.name.toLowerCase());
  },
});

export const unpublishAction = defineAction({
  description: "Unpublishes a preview: its name goes, with its custom domains",
  input: {
    type: "object",
    properties: { label },
    required: ["label"],
    additionalProperties: false,
  },
  allow: people,
  run: async (ctx, input) => {
    const found = await previewToChange(ctx, input.label);
    await notStaffOn(ctx, found.computer);
    await unpublish(ctx, found);
    return { label: found._id, ...(found.name ? { unpublished: found.name } : {}) };
  },
});

export const publishCheckAction = defineAction({
  description: "Whether a name is free to publish under, and where it would be",
  input: {
    type: "object",
    properties: { name, label },
    required: ["name"],
    additionalProperties: false,
  },
  allow: people,
  run: async (ctx, input) => {
    const wanted = input.name.toLowerCase();
    const why = await nameTaken(ctx, wanted, input.label);
    const urls = publishedUrls(wanted, settingsOf(ctx).publish?.domains ?? []);
    return why ? { free: false, why, urls } : { free: true, urls };
  },
});
