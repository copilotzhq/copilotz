/**
 * `models.offered`: what a person can choose an agent's model from.
 *
 * - `{}`: every provider, those ready first: its id and name, how many models,
 *   whether it can be used now (`ready`), and whether a key can be brought for
 *   it, with the end of the org's if it has one (`hint`). `set`: whether the
 *   person asking may change keys.
 * - `{ provider }`: that provider's models an agent can work with, newest first.
 * - `{ search }`: providers and models whose words match.
 * - `{ model }`: one model, `"provider/model"`, to show what's chosen.
 *
 * With `plans: true`, as a model people's turns run on their plans first (a
 * tier's): each maker's model says which of the app's plans run it (`plans`,
 * as people know them: "Claude", "Cursor"), and the first of the asker's
 * connected plans that does (`yours`: it costs them nothing). A plan isn't a
 * provider of its own there, since its models are their makers'; a plan's
 * own models are (Cursor's Composer: its `serves` map's `<plan>/<name>`
 * entries, and what the asker's plan lists that's no maker's model).
 *
 * A model's `price` is what this org would be charged (`usage.quotes`, when
 * there's a ledger). One that runs on the org's own key (`ownKey`) is its
 * provider's to charge, so it shows the catalog's.
 *
 * Only what an agent can use is offered: it answers in text, calls tools, and
 * isn't deprecated. Nothing secret is in it. `models.keyable`: whether a key
 * can be brought for a provider.
 */
import { type Context, defineAction, people } from "../../../runtime/mod.ts";
import {
  catalog,
  keyable,
  loadCatalog,
  type ModelInfo,
  type ModelKeys,
  type Provider,
} from "../shared/choice.ts";
import { connectedOf, plansInOrder, servedAs } from "../shared/plans.ts";
import { EFFORTS } from "../shared/types.ts";

/** Most models a search answers. */
const FOUND = 50;

export type OfferedProvider = {
  id: string;
  name: string;
  models: number;
  ready: boolean;
  /** A key can be brought for it. */
  keyed: boolean;
  /** The end of the org's key, when it has one. */
  hint?: string;
  /** What to know before choosing it. */
  note?: string;
  /** With `plans`: the app's plans that run its models, as people know them ("Claude"). */
  plans?: string[];
  /** With `plans`: those of them the asker has connected. */
  yours?: string[];
};

export type OfferedModel = {
  id: string;
  provider: string;
  /** Its provider's name. */
  from: string;
  name: string;
  context?: number;
  output?: number;
  input?: string[];
  reasons?: boolean;
  /** USD per million tokens. */
  price?: { input?: number; output?: number };
  /** It runs on a key of the org's own: its provider charges for it, not the app. */
  ownKey?: boolean;
  released?: string;
  /** A key covers it: the app's, or the org's own. */
  ready: boolean;
  /** With `plans`: the app's plans that run it, as people know them ("Claude", "Cursor"). */
  plans?: string[];
  /** With `plans`: the asker's connected plan that runs it first, at no cost to them. */
  yours?: string;
};

const fold = (text: string) => text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const usable = (info: ModelInfo) => info.chat !== false && info.tools !== false && !info.deprecated;
const has = (words: string[], text: string) => words.every((word) => fold(text).includes(word));

const titled = (id: string, declared?: Provider) =>
  declared?.title ?? catalog.providers[id]?.name ?? id;

/** Where a provider's models are in the catalog: itself, or what it declares (`chatgpt`: openai's). */
const listedIn = (id: string, declared?: Provider) =>
  declared?.catalog === false ? undefined : catalog.providers[
    typeof declared?.catalog === "string" ? declared.catalog : id
  ];

const shownModel = (
  provider: string,
  from: string,
  name: string,
  info: ModelInfo,
  ready: boolean,
) => ({
  id: `${provider}/${name}`,
  provider,
  from,
  name: info.name ?? name,
  ...(info.context ? { context: info.context } : {}),
  ...(info.output ? { output: info.output } : {}),
  ...(info.input?.length ? { input: info.input } : {}),
  ...(info.reasoning ? { reasons: true } : {}),
  ...(info.cost ? { price: { input: info.cost.input, output: info.cost.output } } : {}),
  ...(info.released ? { released: info.released } : {}),
  ready,
});

const newest = (a: OfferedModel, b: OfferedModel) =>
  (b.released ?? "").localeCompare(a.released ?? "") || a.name.localeCompare(b.name);

/** A plan's own name, as people would say it: `composer-2.5` is "Composer 2.5". */
const said = (name: string) =>
  name.split("-").map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(" ");

/** A plan's own model (no maker's), which only its plan runs and nothing prices. */
const ownModel = (plan: string, name: string, declared: Record<string, Provider>) => ({
  id: `${plan}/${name}`,
  provider: plan,
  from: titled(plan, declared[plan]),
  name: said(name),
  ready: false,
});

/** The app's plans and the asker's, as `plans: true` labels models with them. */
type Plans = {
  /** Each plan's provider, in their order. */
  names: string[];
  declared: Record<string, Provider>;
  /** The asker's connected plans, each with the models its list stands for (none: by its map). */
  theirs: Map<string, Set<string> | undefined>;
};

/**
 * The model a plan's own name stands for: the one its map names so (Cursor's
 * table), else one of a maker's it serves by that name, with an effort after
 * it or not (`gemini-4-hydrogen-high`), else the plan's own
 * (`cursor-plan/composer-2.5`).
 */
function standsFor(plan: string, declared: Record<string, Provider>, name: string): string {
  const serves = Object.entries(declared[plan]?.harness?.serves ?? {});
  const named = serves.find(([model, as]) => !model.endsWith("/*") && as === name);
  if (named) return named[0];
  const effort = EFFORTS.find((level) => name.endsWith(`-${level}`));
  const names = [name, ...(effort ? [name.slice(0, -effort.length - 1)] : [])];
  for (const [model] of serves.filter(([model]) => model.endsWith("/*"))) {
    const maker = model.slice(0, -2);
    const models = listedIn(maker, declared[maker])?.models ?? {};
    const found = names.find((n) => Object.hasOwn(models, n));
    if (found) return `${maker}/${found}`;
  }
  return `${plan}/${name}`;
}

/** The app's plans, and those the asker has connected now (asked as them). */
async function plansNow(ctx: Context, declared: Record<string, Provider>): Promise<Plans> {
  const names = plansInOrder(declared);
  const connected = names.length ? await connectedOf(ctx) : new Map<string, string[]>();
  return {
    names,
    declared,
    theirs: new Map(
      names.filter((name) => connected.has(name)).map((name) => {
        const list = connected.get(name);
        return [name, list && new Set(list.map((own) => standsFor(name, declared, own)))];
      }),
    ),
  };
}

/** Whether a plan runs a model: by the asker's list of it, where they have one, else its map. */
const runsOn = (plans: Plans, plan: string, model: string) =>
  model.startsWith(`${plan}/`) ||
  (plans.theirs.get(plan)?.has(model) ??
    servedAs(plan, plans.declared[plan], model, undefined) !== undefined);

/** The plans people know plan providers as, each once: "Claude", "ChatGPT". */
const knownAs = (plans: Plans, names: string[]) => [
  ...new Set(names.map((name) => plans.declared[name].harness!.plan)),
];

/** A model with the plans that run it, and the asker's that runs it first. */
function labelled(plans: Plans, model: OfferedModel): OfferedModel {
  const runs = plans.names.filter((plan) => runsOn(plans, plan, model.id));
  const yours = runs.find((plan) => plans.theirs.has(plan));
  return runs.length
    ? {
      ...model,
      plans: knownAs(plans, runs),
      ...(yours ? { yours: knownAs(plans, [yours])[0] } : {}),
    }
    : model;
}

/** A plan's own models (no maker's): its map's `<plan>/<name>` entries, and the asker's list's. */
const ownOf = (plans: Plans, plan: string): string[] =>
  [
    ...new Set([
      ...Object.keys(plans.declared[plan].harness?.serves ?? {}),
      ...(plans.theirs.get(plan) ?? []),
    ]),
  ].filter((model) => model.startsWith(`${plan}/`)).map((model) => model.slice(plan.length + 1));

/**
 * The providers to offer for a model people's turns run on plans first: the
 * makers (no plan), each with the plans that run its models, and the asker's
 * of them; then each plan with models of its own, as one.
 */
function withPlans(plans: Plans, providers: OfferedProvider[]): OfferedProvider[] {
  /** A provider with the plans in `runs`, and those of them the asker has. */
  const marked = <P extends OfferedProvider>(p: P, runs: string[]): P => {
    const mine = runs.filter((plan) => plans.theirs.has(plan));
    return runs.length
      ? {
        ...p,
        plans: knownAs(plans, runs),
        ...(mine.length ? { yours: knownAs(plans, mine) } : {}),
      }
      : p;
  };
  const makers = providers.filter((p) => !plans.declared[p.id]?.harness).map((p) =>
    marked(
      p,
      plans.names.filter((plan) =>
        Object.keys(plans.declared[plan].harness?.serves ?? {}).some((model) =>
          model.startsWith(`${p.id}/`)
        )
      ),
    )
  );
  const own = plans.names.filter((plan) => ownOf(plans, plan).length).map((plan) =>
    marked({
      id: plan,
      name: titled(plan, plans.declared[plan]),
      models: ownOf(plans, plan).length,
      ready: false,
      keyed: false,
    }, [plan])
  );
  return [...makers, ...own];
}

const SAMPLE = 1000;

/**
 * Models at what the org is charged for them: those on the app's keys as the
 * ledger would rate them, those on the org's own at their provider's prices.
 */
async function atPrices(
  ctx: Context,
  known: Map<string, OfferedProvider>,
  models: OfferedModel[],
): Promise<OfferedModel[]> {
  const declared = (ctx.resources.provider ?? {}) as Record<string, Provider>;
  const own = (m: OfferedModel) => {
    const app = declared[m.provider];
    return !!known.get(m.provider)?.hint || !(app?.apiKey || app?.headers);
  };
  // A plan's own models: its person's plan pays, and nothing prices them here.
  const priced = models.filter((m) => !(declared[m.provider]?.harness && !m.price));
  const charged = ctx.resources.usage ? priced.filter((m) => !own(m) && m.price) : [];
  const quoted = charged.length
    ? await ctx.call<(number | null)[]>("usage.quotes", {
      uses: charged.flatMap((m) => {
        const from = declared[m.provider]?.catalog;
        const entry = `${typeof from === "string" ? from : m.provider}/${
          m.id.slice(m.provider.length + 1)
        }`;
        // A short prompt's price: a million tokens at once would be charged at a long prompt's.
        return [{ input: SAMPLE }, { output: SAMPLE }].map((quantities) => ({
          meter: "llm",
          subject: m.id,
          catalog: entry,
          quantities,
        }));
      }),
    })
    : [];
  const prices = new Map(charged.map((m, i) => [m.id, [quoted[2 * i], quoted[2 * i + 1]]]));
  return models.map((m) => {
    const price = prices.get(m.id);
    if (!priced.includes(m)) return m;
    if (!price) return own(m) ? { ...m, ownKey: true } : m;
    const { price: _list, ...rest } = m;
    return price[0] === null || price[1] === null ? rest : {
      ...rest,
      price: {
        input: price[0] * (1_000_000 / SAMPLE),
        output: price[1] * (1_000_000 / SAMPLE),
      },
    };
  });
}

/** Every provider there is to offer, in the order to show them. */
async function providersOf(ctx: Context): Promise<OfferedProvider[]> {
  const declared = (ctx.resources.provider ?? {}) as Record<string, Provider>;
  const keys = ctx.resources.modelKeys as ModelKeys | undefined;
  const kept = keys
    ? await ctx.as().call<{ provider: string; hint?: string }[]>(keys.list, {})
    : [];
  const hints = new Map(kept.map((k) => [k.provider, k.hint ?? "••••"]));
  const ids = new Set([
    ...Object.keys(declared),
    ...(keys ? Object.keys(catalog.providers).filter(keyable) : []),
  ]);
  const shown: OfferedProvider[] = [];
  for (const id of ids) {
    const own = declared[id];
    const listed = listedIn(id, own);
    if (!listed) continue;
    const count = Object.values(listed.models).filter(usable).length;
    if (!count) continue;
    const keyed = !!keys && keyable(id);
    const hint = hints.get(id);
    shown.push({
      id,
      name: titled(id, own),
      models: count,
      ready: !!(hint || own?.apiKey || own?.headers),
      keyed,
      ...(hint ? { hint } : {}),
      ...(own?.note ? { note: own.note } : {}),
    });
  }
  return shown.sort((a, b) =>
    Number(b.ready) - Number(a.ready) || a.name.localeCompare(b.name, "en")
  );
}

export const offered = defineAction({
  description: "The providers and models an agent can be given",
  record: false,
  input: {
    type: "object",
    properties: {
      provider: { type: "string" },
      search: { type: "string", maxLength: 100 },
      model: { type: "string" },
      /** As a model people's turns run on their plans first: each with the plans that run it. */
      plans: { type: "boolean" },
    },
    additionalProperties: false,
  },
  allow: people,
  run: async (ctx, input) => {
    await loadCatalog();
    const declared = (ctx.resources.provider ?? {}) as Record<string, Provider>;
    const plans = input.plans ? await plansNow(ctx, declared) : undefined;
    const all = await providersOf(ctx);
    const providers = plans ? withPlans(plans, all) : all;
    const known = new Map(providers.map((p) => [p.id, p]));
    const label = (models: OfferedModel[]) =>
      plans ? models.map((m) => labelled(plans, m)) : models;
    const modelsOf = (id: string): OfferedModel[] =>
      plans && declared[id]?.harness
        ? ownOf(plans, id).map((name) => ownModel(id, name, declared))
        : Object.entries(listedIn(id, declared[id])?.models ?? {})
          .filter(([, info]) => usable(info))
          .map(([name, info]) =>
            shownModel(id, titled(id, declared[id]), name, info, !!known.get(id)?.ready)
          );

    if (input.model) {
      const slash = input.model.indexOf("/");
      const id = input.model.slice(0, slash);
      const name = input.model.slice(slash + 1);
      const info = listedIn(id, declared[id])?.models[name];
      const shown = info
        ? shownModel(id, titled(id, declared[id]), name, info, !!known.get(id)?.ready)
        : declared[id]?.harness
        ? ownModel(id, name, declared)
        : null;
      return {
        provider: known.get(id) ?? null,
        model: shown && label(await atPrices(ctx, known, [shown]))[0],
      };
    }
    if (input.provider) {
      return {
        provider: known.get(input.provider) ?? null,
        models: label(await atPrices(ctx, known, modelsOf(input.provider).sort(newest))),
      };
    }
    const words = fold(input.search ?? "").split(/\s+/).filter(Boolean);
    if (words.length) {
      const models = label(
        providers.flatMap((p) =>
          modelsOf(p.id).filter((m) => has(words, `${p.name} ${p.id} ${m.name} ${m.id}`))
        ),
      );
      // Those that can be used first (a key, or the asker's plan), then the newest.
      const now = (m: OfferedModel) => Number(m.ready || !!m.yours);
      return {
        providers: providers.filter((p) => has(words, `${p.name} ${p.id}`)),
        models: await atPrices(
          ctx,
          known,
          models.sort((a, b) => now(b) - now(a) || newest(a, b)).slice(0, FOUND),
        ),
      };
    }
    const keys = ctx.resources.modelKeys as ModelKeys | undefined;
    const may = keys
      ? await ctx.call<{ set: boolean }>(keys.may, {}).catch(() => ({ set: false }))
      : { set: false };
    return { providers, set: may.set };
  },
});

export const keyableAction = defineAction({
  description: "Whether a key can be brought for a provider",
  record: false,
  input: {
    type: "object",
    properties: { provider: { type: "string" } },
    required: ["provider"],
    additionalProperties: false,
  },
  run: async (_ctx, input) => {
    await loadCatalog();
    return keyable(input.provider);
  },
});
