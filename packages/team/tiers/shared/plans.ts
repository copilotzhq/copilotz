/**
 * A person's plans, as tiers run them: the app's (providers with `harness`,
 * the models plugin's), in one order for everyone (their `order`: a maker's
 * own plan before Cursor), those they've connected now (each
 * `connectedPlans` source, asked as them on every turn, never kept here),
 * with the models those that said so run. A turn's chain goes with them
 * (`{ model, harnesses, served }`), and the models plugin runs each model on
 * them first: whichever subscription of theirs runs a model pays for it,
 * before any credits. What a chain would try, in order, is `models.check`'s
 * answer.
 */
import { personOf, type ReadContext, type Resources } from "pairz";
import { connectedOf, plansInOrder, type Provider } from "pairz/plugins/models/contract";
import { orgTiersOf } from "./shown.ts";

/** One of the app's plans, as Your AI lists them. */
export type HarnessShown = {
  /** Its provider: `claude-plan`. */
  name: string;
  /** What people call it: "Claude plan". */
  title: string;
  /** The plan it runs on ("ChatGPT"): two ways to run one plan show as one. */
  plan: string;
  /** The person has it now: their account, or signed in on a computer of theirs. */
  connected: boolean;
  /**
   * The first model, in tier order, it runs (`claude-plan/claude-haiku-5-5`):
   * what a test tries. For a connected plan that runs none of the tiers'
   * models, the first its list has; none when it said no list.
   */
  model?: string;
};

/** The app's plans, by provider name. */
export function harnessesOf(ctx: { resources: Resources }): Record<string, Provider> {
  const declared = (ctx.resources.provider ?? {}) as Record<string, Provider | null>;
  return Object.fromEntries(
    Object.entries(declared).filter((entry): entry is [string, Provider] => !!entry[1]?.harness),
  );
}

/**
 * A person's plans, as a model list goes with them (`{ model, ...plans }`):
 * those they can run now, in the plans' order, and the models those that
 * said so run (`served`, by plan), when any did.
 */
export type Plans = { harnesses: string[]; served?: Record<string, string[]> };

/** Of `connected` (`connectedOf`'s), the person's plans in the plans' order, with their lists. */
export function plansOf(
  ctx: { resources: Resources },
  connected: Map<string, string[] | undefined>,
): Plans {
  const harnesses = plansInOrder(harnessesOf(ctx)).filter((name) => connected.has(name));
  const served = Object.fromEntries(
    harnesses.flatMap((name) => connected.get(name) ? [[name, connected.get(name)!]] : []),
  );
  return { harnesses, ...(Object.keys(served).length ? { served } : {}) };
}

/**
 * The plans the person a call is for can run now, in the plans' order, with
 * the models those that said so run: what a model list goes with
 * (`{ model, ...plans }`).
 */
export async function plansFor(
  ctx: Pick<ReadContext, "resources" | "call" | "actor">,
): Promise<Plans> {
  if (!personOf(ctx.actor) || !Object.keys(harnessesOf(ctx)).length) return { harnesses: [] };
  return plansOf(ctx, await connectedOf(ctx));
}

/**
 * The app's plans, as Your AI lists them: every one, since any model can go
 * in a tier (connecting Grok's plan is what makes Grok free in the picker);
 * in the plans' order, each with whether they've connected it now, and the
 * first model, in tier order, it runs (each chain, as it would be tried on
 * every plan, by the lists of those they've connected that said one): what
 * its test tries. One that runs none of the tiers' models is tested on the
 * first its list has, or not at all.
 */
export async function harnessesShown(ctx: ReadContext): Promise<HarnessShown[]> {
  const plans = harnessesOf(ctx);
  if (!personOf(ctx.actor) || !Object.keys(plans).length) return [];
  const all = plansInOrder(plans);
  const [{ tiers }, connected] = await Promise.all([orgTiersOf(ctx), connectedOf(ctx)]);
  const chains = Object.values(tiers).flatMap((tier) => Object.values(tier.agents));
  // Every plan, those that said which models they run by their lists.
  const { served } = plansOf(ctx, connected);
  const tried = await Promise.all(
    chains.map((chain) =>
      ctx.call<string[]>("models.check", {
        model: { model: chain, harnesses: all, ...(served ? { served } : {}) },
        port: "llm",
      }).catch(() => [] as string[])
    ),
  );
  // Each plan a chain runs, with the first model it runs there.
  const first = new Map<string, string>();
  for (const id of tried.flat()) {
    const provider = id.slice(0, id.indexOf("/"));
    if (!first.has(provider)) first.set(provider, id);
  }
  return all.map((name) => {
    const listed = connected.get(name)?.[0];
    const model = first.get(name) ?? (listed ? `${name}/${listed}` : undefined);
    return {
      name,
      title: plans[name].title ?? name,
      plan: plans[name].harness!.plan,
      connected: connected.has(name),
      ...(model ? { model } : {}),
    };
  });
}
