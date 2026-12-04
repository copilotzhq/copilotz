/**
 * Choosing tiers, and the org's own: all in person.
 *
 * - `tiers.choose` `{ tier, space?, thread?, mine? }`: the tier for the org
 *   (its owners and admins), a space (its managers), a conversation (anyone
 *   in it) or the person's own default for new chats (`mine`); null: the one
 *   above. Those who don't run the org can't choose a tier over its `cap`;
 *   where the org uses only its default (`fixed`), nobody chooses below it.
 * - `tiers.cap` `{ tier?, fixed? }`: what the org's members may use, by its
 *   owners and admins: every tier (`tier: null`), tiers up to one (`tier`),
 *   or only the org's default (`fixed: true`).
 * - `tiers.plansFirst` `{ on }`: whether members' subscriptions are used
 *   whenever possible, by the org's owners and admins. Off (the default), a
 *   turn runs the tier's models in order, each on the member's plans that
 *   run it, then on credits. On, every model on their plans before any on
 *   credits, then the tier's `fallbacks` on their plans only.
 * - `tiers.order` `{ tiers }`: the org's tiers in the order it wants them,
 *   lowest first, each once: where a cap stops.
 * - `tiers.save` `{ tier, title?, description?, kinds?, fallbacks?, from? }`:
 *   an org's tier, by its owners and admins: its version of one of the
 *   app's, or a new one (`title`, its chains copied from `from`, else the
 *   tier in force). `kinds`: chains by kind of work (a list of models, tried
 *   in order; null: back to the app's there), each checked as an agent's
 *   model is, and each given the `maxTokens` and `effort` of the chain it
 *   replaces, where it takes it. `fallbacks`: the models tried on members'
 *   plans after any chain (null: back to the app's), each one a plan of the
 *   app's runs; one it had keeps its settings.
 * - `tiers.remove` `{ tier }`: takes one of the app's away, or deletes one
 *   the org made; not the last. Wherever it was chosen, what's above applies.
 * - `tiers.restore` `{ tier }`: one of the app's back as the app has it.
 * - `tiers.kind` `{ kind?, title, base }`: a kind of work of the org's own,
 *   starting from one of the app's (its chain in every tier, until changed).
 *
 * A change applies from each conversation's next reply.
 */
import { type Context, defineAction, failure, inPerson, invalid, type Resources } from "pairz";
import { must, ORG } from "pairz/plugins/access/contract";
import { type ModelRef, plansInOrder } from "pairz/plugins/models/contract";
import type { ModelChoice } from "../collections/choice.ts";
import { harnessesOf } from "../shared/plans.ts";
import { orgTiersOf } from "../shared/shown.ts";
import {
  aboveCap,
  appKindsOf,
  appTiersOf,
  entryOf,
  ORG_CHOICE,
  personChoice,
  primaryOf,
  settled,
  spaceChoice,
  type Template,
  threadChoice,
} from "../shared/tiers.ts";

/** Throws unless the caller runs the org. */
const runsOrg = (ctx: Context, what: string) =>
  must(ctx, "manage", ORG, `Only the org's owners and admins ${what}.`);

/** Whether the caller runs the org, without throwing. */
const running = (ctx: Context) => runsOrg(ctx, "do that").then(() => true, () => false);

const choices = (ctx: Context) => ctx.as().db.collection<ModelChoice>("modelChoice");
const templates = (ctx: Context) => ctx.as().db.collection<Template>("tierTemplate");

/** Keeps a level's choice, or deletes it once it holds nothing (no tier, nor what members use). */
async function keep(ctx: Context, had: ModelChoice | null, next: ModelChoice) {
  if (!next.tier && !next.cap && !next.fixed && !next.plansFirst) {
    if (had) await choices(ctx).deleteOne({ _id: next._id });
    return;
  }
  await choices(ctx).replaceOne({ _id: next._id }, next, { upsert: true });
}

/** A level's choice as it's kept now: a person's old order of their plans goes. */
async function choiceOf(ctx: Context, id: string): Promise<ModelChoice | null> {
  const found = await choices(ctx).findOne({ _id: id });
  if (!found) return null;
  const { harnesses: _, ...kept } = found as ModelChoice & { harnesses?: unknown };
  return kept;
}

/** Sets or clears one level's tier, keeping what else it holds (the org's cap). */
async function setTier(ctx: Context, id: string, tier: string | null, more: Partial<ModelChoice>) {
  const before = await choiceOf(ctx, id);
  const next = { ...before, ...more, _id: id, at: new Date().toISOString() } as ModelChoice;
  if (tier) next.tier = tier;
  else delete next.tier;
  await keep(ctx, before, next);
}

export const chooseAction = defineAction({
  description: "Chooses the tier for the org, a space, a conversation or your new chats",
  input: {
    type: "object",
    properties: {
      tier: { type: ["string", "null"] },
      space: { type: "string" },
      thread: { type: "string" },
      mine: { type: "boolean" },
    },
    required: ["tier"],
    additionalProperties: false,
  },
  allow: inPerson,
  run: async (ctx, input) => {
    const { tiers } = await orgTiersOf(ctx.as());
    if (input.tier !== null && !tiers[input.tier]) {
      throw invalid(`There's no tier "${input.tier}".`);
    }
    const where = [input.space, input.thread, input.mine].filter(Boolean).length;
    if (where > 1) throw invalid("Choose for one place at a time.");
    if (input.tier) {
      const org = await choices(ctx).findOne({ _id: ORG_CHOICE });
      const cap = org?.cap;
      // Only the default: nobody chooses another below the org.
      if (org?.fixed && where) {
        throw failure(
          "forbidden",
          "Every chat uses your org's default tier: its owners and admins chose so.",
          { public: true },
        );
      }
      // Over the cap: only who runs the org.
      if (aboveCap(tiers, input.tier, cap) && !await running(ctx)) {
        throw failure(
          "forbidden",
          `Your org's owners and admins let members use tiers up to ${tiers[cap!].title}.`,
          { public: true },
        );
      }
    }
    if (input.thread) {
      if (!await ctx.db.collection("thread").findOne({ _id: input.thread })) {
        throw failure("forbidden", "You can't change that conversation.", { public: true });
      }
      await setTier(ctx, threadChoice(input.thread), input.tier, { thread: input.thread });
    } else if (input.mine) {
      const person = ctx.actor!.id;
      await setTier(ctx, personChoice(person), input.tier, { person });
    } else if (input.space) {
      await must(ctx, "manage", input.space, "Only this space's managers choose its tier.");
      await setTier(ctx, spaceChoice(input.space), input.tier, { space: input.space });
    } else {
      await runsOrg(ctx, "choose its default tier");
      await setTier(ctx, ORG_CHOICE, input.tier, {});
    }
    return { tier: input.tier };
  },
});

export const capAction = defineAction({
  description:
    "Sets what the org's members may use: every tier, tiers up to one, or only the default",
  input: {
    type: "object",
    properties: {
      /** The highest tier they may choose; null: any. */
      tier: { type: ["string", "null"] },
      /** Only the org's default: no space, conversation or person chooses another. */
      fixed: { type: "boolean" },
    },
    additionalProperties: false,
  },
  allow: inPerson,
  run: async (ctx, input) => {
    await runsOrg(ctx, "set what members may use");
    const { tiers } = await orgTiersOf(ctx.as());
    const cap = input.fixed ? null : input.tier ?? null;
    if (cap !== null && !tiers[cap]) throw invalid(`There's no tier "${cap}".`);
    const before = await choiceOf(ctx, ORG_CHOICE);
    const next = { ...before, _id: ORG_CHOICE, at: new Date().toISOString() } as ModelChoice;
    delete next.cap;
    delete next.fixed;
    if (input.fixed) next.fixed = true;
    else if (cap) next.cap = cap;
    await keep(ctx, before, next);
    return { cap, fixed: !!input.fixed };
  },
});

export const plansFirstAction = defineAction({
  description: "Sets whether members' subscriptions are used whenever possible",
  input: {
    type: "object",
    properties: {
      /** Every model on a member's plans before any on credits, then the tier's fallbacks. */
      on: { type: "boolean" },
    },
    required: ["on"],
    additionalProperties: false,
  },
  allow: inPerson,
  run: async (ctx, input) => {
    await runsOrg(ctx, "choose how members' subscriptions are used");
    const before = await choiceOf(ctx, ORG_CHOICE);
    const next = { ...before, _id: ORG_CHOICE, at: new Date().toISOString() } as ModelChoice;
    if (input.on) next.plansFirst = true;
    else delete next.plansFirst;
    await keep(ctx, before, next);
    return { on: input.on };
  },
});

/**
 * Throws unless a plan of the app's runs `fallback` (a tier's fallbacks run
 * on members' plans only), at the settings it's given. An app without plans
 * never runs one: nothing to check.
 */
export async function checkFallback(
  ctx: { resources: Resources; call<R>(action: string, input?: unknown): Promise<R> },
  fallback: ModelRef,
): Promise<void> {
  const harnesses = plansInOrder(harnessesOf(ctx));
  if (!harnesses.length) return;
  await ctx.call("models.check", {
    model: { model: [], harnesses, planFallbacks: [fallback] },
    port: "llm",
  }).catch((error) => {
    const named = primaryOf(ctx, fallback)?.id ?? JSON.stringify(fallback);
    throw invalid(
      /No model chosen/.test((error as Error).message)
        ? `No plan of the app's runs ${named}: a tier's fallbacks run on members' plans only.`
        : (error as Error).message,
    );
  });
}

export const orderAction = defineAction({
  description: "Puts the org's tiers in order, lowest first",
  transaction: true,
  input: {
    type: "object",
    properties: { tiers: { type: "array", items: { type: "string" }, maxItems: 64 } },
    required: ["tiers"],
    additionalProperties: false,
  },
  allow: inPerson,
  run: async (ctx, input) => {
    await runsOrg(ctx, "change its tiers");
    const { tiers } = await orgTiersOf(ctx.as());
    const names = Object.keys(tiers);
    if (
      input.tiers.length !== names.length || names.some((name) => !input.tiers.includes(name))
    ) throw invalid("Put each of the org's tiers in the order, once.");
    const at = new Date().toISOString();
    for (const [i, name] of input.tiers.entries()) {
      await templates(ctx).updateOne(
        { _id: name },
        { $set: { order: i + 1, at } },
        { upsert: true },
      );
    }
    return { tiers: input.tiers };
  },
});

/** A name for a new tier from its title: `balanced`, `balanced-2`. */
function nameFor(title: string, taken: (name: string) => boolean): string {
  const base = title.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 32) || "tier";
  for (let n = 1;; n++) {
    const name = n === 1 ? base : `${base}-${n}`;
    if (!taken(name)) return name;
  }
}

export const saveAction = defineAction({
  description: "Saves one of the org's tiers: its version of the app's, or a new one",
  input: {
    type: "object",
    properties: {
      tier: { type: "string" },
      title: { type: "string", minLength: 1, maxLength: 40 },
      description: { type: "string", maxLength: 200 },
      /** Chains by kind of work: models in order; null, back to the app's. */
      kinds: { type: "object", additionalProperties: { type: ["array", "null"], maxItems: 8 } },
      /** Models tried on members' plans after any chain, in order; null, back to the app's. */
      fallbacks: { type: ["array", "null"], maxItems: 8 },
      /** A new tier's chains, copied from this one. */
      from: { type: "string" },
    },
    additionalProperties: false,
  },
  allow: inPerson,
  run: async (ctx, input) => {
    await runsOrg(ctx, "change its tiers");
    const { tiers, kinds, templates: kept } = await orgTiersOf(ctx.as());
    const app = appTiersOf(ctx);
    const known = (name: string) =>
      !!tiers[name] || !!app[name] || kept.some((t) => t._id === name);
    // A new one: named from its title, its chains from another.
    const making = !input.tier || (!tiers[input.tier] && !app[input.tier]);
    if (making && !input.title) throw invalid("Give the new tier a name.");
    const name = input.tier && !known(input.tier)
      ? input.tier
      : making
      ? nameFor(input.title!, known)
      : input.tier!;
    const had = kept.find((t) => t._id === name);
    const source = input.from ? tiers[input.from] : undefined;
    if (input.from && !source) throw invalid(`There's no tier "${input.from}".`);
    const base = tiers[name] ?? source ?? Object.values(tiers)[0];
    const chains: Record<string, ModelRef> = making ? { ...base?.agents } : { ...had?.agents };
    for (const [kind, chain] of Object.entries(input.kinds ?? {})) {
      if (!kinds[kind]) throw invalid(`There's no kind of work "${kind}".`);
      if (chain === null) {
        delete chains[kind];
        continue;
      }
      const list = chain as ModelRef[];
      if (!list.length) throw invalid("A kind of work needs at least one model.");
      for (const model of list) await ctx.call("models.check", { model, port: "llm" });
      chains[kind] = await settled(ctx, list, entryOf(base, kind, kinds) ?? undefined);
    }
    let fallbacks = making ? base?.fallbacks : had?.fallbacks;
    if (input.fallbacks !== undefined) {
      // One it had keeps its settings (its effort); a new one is as given.
      const kept = new Map((tiers[name]?.fallbacks ?? []).map((f) => [primaryOf(ctx, f)?.id, f]));
      fallbacks = input.fallbacks === null
        ? undefined
        : (input.fallbacks as ModelRef[]).map((f) => typeof f === "string" ? kept.get(f) ?? f : f);
      for (const fallback of fallbacks ?? []) await checkFallback(ctx, fallback);
    }
    const order = making
      ? Math.max(0, ...Object.values(tiers).map((t) => t.order ?? 0)) + 1
      : had?.order;
    await templates(ctx).replaceOne({ _id: name }, {
      _id: name,
      ...(input.title ?? had?.title ? { title: input.title ?? had?.title } : {}),
      ...(input.description ?? had?.description
        ? { description: input.description ?? had?.description }
        : {}),
      ...(order !== undefined ? { order } : {}),
      ...(Object.keys(chains).length ? { agents: chains } : {}),
      ...(fallbacks ? { fallbacks } : {}),
      ...(making || had?.made ? { made: true } : {}),
      at: new Date().toISOString(),
    }, { upsert: true });
    return { tier: name };
  },
});

export const removeAction = defineAction({
  description: "Takes one of the app's tiers away from the org, or deletes one it made",
  input: {
    type: "object",
    properties: { tier: { type: "string" } },
    required: ["tier"],
    additionalProperties: false,
  },
  allow: inPerson,
  run: async (ctx, input) => {
    await runsOrg(ctx, "change its tiers");
    const { tiers } = await orgTiersOf(ctx.as());
    if (!tiers[input.tier]) throw invalid(`There's no tier "${input.tier}".`);
    if (Object.keys(tiers).length === 1) throw invalid("Keep at least one tier.");
    if (tiers[input.tier].made) await templates(ctx).deleteOne({ _id: input.tier });
    else {
      await templates(ctx).updateOne(
        { _id: input.tier },
        { $set: { off: true, at: new Date().toISOString() } },
        { upsert: true },
      );
    }
    return { removed: input.tier };
  },
});

export const restoreAction = defineAction({
  description: "Puts one of the app's tiers back as the app has it",
  input: {
    type: "object",
    properties: { tier: { type: "string" } },
    required: ["tier"],
    additionalProperties: false,
  },
  allow: inPerson,
  run: async (ctx, input) => {
    await runsOrg(ctx, "change its tiers");
    if (!appTiersOf(ctx)[input.tier]) {
      throw invalid(`"${input.tier}" isn't one of the app's tiers.`);
    }
    // As the app has it, in the place the org gave it.
    const order = (await templates(ctx).findOne({ _id: input.tier }))?.order;
    if (order === undefined) await templates(ctx).deleteOne({ _id: input.tier });
    else {
      await templates(ctx).replaceOne({ _id: input.tier }, {
        _id: input.tier,
        order,
        at: new Date().toISOString(),
      });
    }
    return { tier: input.tier };
  },
});

export const kindAction = defineAction({
  description: "Adds or renames a kind of work of the org's own",
  input: {
    type: "object",
    properties: {
      kind: { type: "string" },
      title: { type: "string", minLength: 1, maxLength: 40 },
      description: { type: "string", maxLength: 200 },
      base: { type: "string" },
    },
    required: ["title", "base"],
    additionalProperties: false,
  },
  allow: inPerson,
  run: async (ctx, input) => {
    await runsOrg(ctx, "change its kinds of work");
    const app = appKindsOf(ctx);
    if (!app[input.base]) throw invalid(`"${input.base}" isn't one of the app's kinds of work.`);
    const { kinds } = await orgTiersOf(ctx.as());
    const kind = input.kind && !app[input.kind]
      ? input.kind
      : nameFor(input.title, (name) => !!kinds[name]);
    await ctx.as().db.collection("tierKind").replaceOne({ _id: kind }, {
      _id: kind,
      title: input.title,
      ...(input.description ? { description: input.description } : {}),
      base: input.base,
      at: new Date().toISOString(),
    }, { upsert: true });
    return { kind };
  },
});
