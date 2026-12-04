/**
 * A model list on a person's plans. A plan is a provider with `harness`
 * (Claude Code's `claude-plan`, ChatGPT's `chatgpt`). Given the person's
 * plans in order (the `harnesses` setting: by their `order`, a maker's own
 * plan before Cursor), and the models those that said so run (`served`:
 * each plan's own list, by its own names), a list becomes:
 *
 * - each model it names, once, in its order: an API entry is its own model;
 *   one naming a plan (`claude-plan/…`) stands for the model that plan serves,
 *   on plans only;
 * - for each model, every plan of theirs that runs it, in their order, with
 *   the entry's settings (not its `options`, another protocol's) and the
 *   model's catalog entry;
 * - by default, in the list's order, model by model: a model on their plans,
 *   then its API entry, then the next model. With `plansFirst`, every model
 *   on their plans before any API entry, so a subscription pays for every
 *   model it runs before credits do;
 * - after the list, its `fallbacks` (`planFallbacks`), on their plans only,
 *   never on an API: with `plansFirst`, before the list's API entries.
 *
 * A plan with a list runs a model its list has by the model's API name
 * (`gemini-4-neon`), or by that name and the entry's `effort`
 * (`gemini-4-hydrogen-high`), which is then the name it's asked by, and
 * that one first; or by the name its `serves` map gives that model, where
 * the plan names it its own way (Cursor's `gemini-3.1-pro`). A plan without
 * one runs what its `serves` map says.
 *
 * Left with nothing (it named only plans they don't have), it's the list as
 * written, whose plans say what to do.
 */
import type { ReadContext } from "../../../runtime/mod.ts";
import type { Provider } from "./choice.ts";

/** One model of a list, with its settings. */
type Choice = { id: string; settings: Record<string, unknown> };

const providerOf = (id: string) => id.slice(0, id.indexOf("/"));
const nameOf = (id: string) => id.slice(id.indexOf("/") + 1);

/**
 * A plan's own name for a model (`"anthropic/claude-opus-5-5"`) at an
 * `effort`, by its list (`served`) when it said one, else its `serves` map;
 * undefined when it doesn't run it. A list has it by the API's name, or by
 * the name its map gives the model (Cursor's table), each with the effort
 * first.
 */
export function servedAs(
  plan: string,
  provider: Provider | undefined,
  model: string,
  effort: unknown,
  served?: string[],
): string | undefined {
  if (providerOf(model) === plan) return nameOf(model);
  const serves = provider?.harness?.serves ?? {};
  if (Array.isArray(served)) {
    const own = serves[model] && serves[model] !== "*" ? [serves[model]] : [];
    const names = [nameOf(model), ...own].flatMap((name) => [
      ...(typeof effort === "string" ? [`${name}-${effort}`] : []),
      name,
    ]);
    return names.find((name) => served.includes(name));
  }
  const named = serves[model] ?? serves[`${providerOf(model)}/*`];
  return named === undefined ? undefined : named === "*" ? nameOf(model) : named;
}

/**
 * The model a plan's entry stands for, by its API id: its own when its plan
 * names it nowhere, or serves several makers' every model (Cursor's).
 */
function modelOf(plan: string, provider: Provider, id: string) {
  const name = nameOf(id);
  const serves = Object.entries(provider.harness?.serves ?? {});
  const named = serves.find(([model, as]) =>
    !model.endsWith("/*") && (as === name || (as === "*" && nameOf(model) === name))
  );
  if (named) return named[0];
  const all = serves.filter(([model]) => model.endsWith("/*"));
  return all.length === 1 ? `${providerOf(all[0][0])}/${name}` : `${plan}/${name}`;
}

/**
 * A person's plans, as a list goes with them: those they have, in the
 * plans' order (`harnesses`), the models those that said so run (`served`),
 * whether every plan goes before any API (`plansFirst`), and models tried
 * after the list on plans only (`fallbacks`). See above.
 */
type Theirs = {
  harnesses: string[];
  served?: Record<string, string[]>;
  plansFirst?: boolean;
  fallbacks?: Choice[];
};

/** `found` (a list's models, in order) on the person's plans: see above. */
export function withPlans(
  providers: Record<string, Provider | undefined>,
  found: Choice[],
  { harnesses, served = {}, plansFirst, fallbacks = [] }: Theirs,
): Choice[] {
  const plans = harnesses.filter((name) => providers[name]?.harness);
  const seen = new Set<string>();
  // Each entry, in order: its model on their plans (where the model first comes), then itself
  // when it's an API's. A fallback is on plans only.
  const steps = [
    ...found.map((choice) => ({ choice, api: true })),
    ...fallbacks.map((choice) => ({ choice, api: false })),
  ].map(({ choice, api }) => {
    const plan = providers[providerOf(choice.id)]?.harness ? providerOf(choice.id) : undefined;
    const model = plan ? modelOf(plan, providers[plan]!, choice.id) : choice.id;
    const first = !seen.has(model);
    seen.add(model);
    const { options: _, catalog: __, ...kept } = choice.settings;
    // The model's catalog entry, when it's an API's: its efforts, limits and prices.
    const known = providers[providerOf(model)]?.harness ? {} : { catalog: model };
    const onPlans = first
      ? plans.flatMap((name) => {
        const as = servedAs(name, providers[name], model, kept.effort, served[name]);
        return as === undefined ? [] : [{ id: `${name}/${as}`, settings: { ...kept, ...known } }];
      })
      : [];
    return { onPlans, api: api && !plan ? [{ id: choice.id, settings: choice.settings }] : [] };
  });
  const out = plansFirst
    ? [...steps.flatMap((step) => step.onPlans), ...steps.flatMap((step) => step.api)]
    : steps.flatMap((step) => [...step.onPlans, ...step.api]);
  return out.length ? out : found;
}

/**
 * A `connectedPlans` resource: the Action saying which plans (providers with
 * `harness`) the person a call is for has connected now: `{}` in, called as
 * them or an agent working for them; `PlansConnected` out. The accounts
 * plugin says for the accounts people connect, the computers plugin for the
 * plans signed in on their computers.
 */
export type ConnectedPlans = { action: string };

/**
 * What a `connectedPlans` Action answers: each plan by its provider's name
 * (`"chatgpt"`), or, when it said which models it runs, with them, by its
 * own names (`{ plan: "gemini-plan", models: ["gemini-4-hydrogen-high"] }`:
 * a model list's `served`).
 */
export type PlansConnected = (string | { plan: string; models: string[] })[];

/**
 * The plans the person a call is for has connected now, as each
 * `connectedPlans` source says (asked as them, never kept), each with the
 * models it said it runs, when it said.
 */
export async function connectedOf(
  ctx: Pick<ReadContext, "resources" | "call">,
): Promise<Map<string, string[] | undefined>> {
  const sources = Object.values(
    (ctx.resources.connectedPlans ?? {}) as Record<string, ConnectedPlans | null>,
  ).filter((source): source is ConnectedPlans => !!source?.action);
  const said = await Promise.all(
    sources.map((source) =>
      ctx.call<PlansConnected>(source.action, {}).catch(() => [] as PlansConnected)
    ),
  );
  return new Map(
    said.flat().map((plan) =>
      typeof plan === "string" ? [plan, undefined] : [plan.plan, plan.models]
    ),
  );
}

/** The app's plans (providers with `harness`), by name, in their order: lowest `order` first. */
export function plansInOrder(providers: Record<string, Provider | null | undefined>): string[] {
  return Object.keys(providers).filter((name) => providers[name]?.harness).sort((a, b) =>
    providers[a]!.harness!.order - providers[b]!.harness!.order || a.localeCompare(b)
  );
}
