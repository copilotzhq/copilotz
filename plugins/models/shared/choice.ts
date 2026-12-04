/**
 * Choosing a model, for every port (llm, embeddings, transcription).
 *
 * - A `provider` resource says where and how to reach a provider: an account
 *   or an endpoint. Its name is the provider's id: `openai`, `deepseek`, or a
 *   name of your own (`chatgpt`, `work-azure`).
 * - A model is `"provider/model"`, with the settings to call it with next to
 *   it (`effort`, `maxTokens`, … by port). A list is tried in order. A name
 *   without a slash is an alias from `resources.model`.
 * - Given a person's plans (`harnesses`, and the models some said they run:
 *   `served`), each model of a list runs on them before its API, model by
 *   model, or on every plan before any API (`plansFirst`): see plans.ts.
 * - The catalog (models.dev, snapshotted in `catalog.json`) fills in what a
 *   provider resource leaves out: its protocol and URL, and per model its
 *   cost, how its reasoning is controlled and its limits. It's loaded the
 *   first time it's needed (`loadCatalog`), not with the plugin.
 */
import { invalid } from "../../../runtime/mod.ts";
import { withPlans } from "./plans.ts";
import type { Endpoint } from "./provider.ts";

/** USD per million tokens, by what `Usage` counts; `tiers` apply past a prompt size. */
export type Prices = {
  input?: number;
  output?: number;
  cached?: number;
  cacheWrite?: number;
  reasoning?: number;
  audioInput?: number;
  audioOutput?: number;
};
export type Cost = Prices & { tiers?: (Prices & { above: number })[] };

/** What the catalog knows about a model. */
export type ModelInfo = {
  /** What people call it, and when it came out (`2026-09-22`). */
  name?: string;
  released?: string;
  /** False: it can't call tools. */
  tools?: false;
  /** False: it answers in something other than text (an embedder, an image model). */
  chat?: false;
  deprecated?: true;
  /** Its protocol and URL, where they differ from its provider's. */
  protocol?: string;
  api?: string;
  cost?: Cost;
  /** How reasoning is controlled: effort levels, a token budget, on/off. False: it doesn't reason. */
  reasoning?: false | {
    effort?: string[];
    budget?: { min?: number; max?: number };
    toggle?: true;
  };
  /** What it reads besides text (models.dev's input modalities); none: text only. */
  input?: Media[];
  /** Most tokens it writes, and reads plus writes. */
  output?: number;
  context?: number;
};

/** Media a model may read besides text. */
export type Media = "image" | "pdf" | "audio" | "video";

export type Catalog = {
  source: string;
  fetched: string;
  etag: string;
  providers: Record<
    string,
    { name?: string; protocol?: string; api?: string; models: Record<string, ModelInfo> }
  >;
};

let loaded: Catalog | undefined;
let loading: Promise<Catalog> | undefined;

/**
 * Loads the catalog, once: 2 MiB of JSON, some 5 MiB of heap once parsed, so
 * an app that never resolves a model never pays for it. Whatever resolves a
 * model (each Action here, `generate`, `embed`…) waits for it first; after
 * that, `resolve`, `lookup`, `keyable` and `catalog` read it synchronously.
 */
export function loadCatalog(): Promise<Catalog> {
  loading ??= import("./catalog.json", { with: { type: "json" } }).then(
    (module) => (loaded = module.default as unknown as Catalog),
    (error) => {
      loading = undefined;
      throw error;
    },
  );
  return loading;
}

const now = (): Catalog => {
  if (!loaded) throw new Error("The models catalog isn't loaded yet: await loadCatalog() first");
  return loaded;
};

/** The catalog, read once it's loaded (`loadCatalog`). */
export const catalog: Catalog = {
  get source() {
    return now().source;
  },
  get fetched() {
    return now().fetched;
  },
  get etag() {
    return now().etag;
  },
  get providers() {
    return now().providers;
  },
};

/**
 * A `provider` resource. Everything is optional for a provider the catalog
 * knows: `deepseek: { apiKey }` is enough.
 */
export type Provider = Endpoint & {
  /** What people call it, where the catalog doesn't say; what to know before choosing it. */
  title?: string;
  note?: string;
  /** The protocol it speaks, which names each port's adapter: `openai`, `openai-compatible`, `anthropic`, `gemini`, or a plugin's own. */
  adapter?: string;
  /** The catalog provider its models are looked up in (default: its own name); false for none. */
  catalog?: string | false;
  /** What every request to it sends, under a model's own `options` (`{ store: false }`). */
  options?: Record<string, unknown>;
  /** What every use of it is tagged with, for whoever hears `modelUse` (`{ paid: "subscription" }`). */
  tags?: Record<string, string>;
  /** How long (ms) a model may send nothing before its connection counts as dropped (2 minutes). */
  silence?: number;
  /**
   * How long (ms) a call that broke (the network, a silent stream, the
   * provider timing out or busy) is tried again, waiting longer each time
   * (2 minutes; 0: never).
   */
  retry?: number;
  /** A person's plan that runs other providers' models (a harness): see `Harness`. */
  harness?: Harness;
};

/**
 * A person's plan that runs other providers' models: Claude Code's
 * `claude-plan`, ChatGPT's `chatgpt`. A model list given a person's plans
 * (the `harnesses` setting) runs each model on theirs first (see plans.ts).
 */
export type Harness = {
  /**
   * Where it goes among a person's plans, lowest first, the same for everyone:
   * a maker's own plan before one that runs every maker's (Cursor's).
   */
  order: number;
  /**
   * The models it runs, by their API id (`"anthropic/claude-opus-5-5"`) or a
   * provider's every one (`"anthropic/*"`), each by its own name for it
   * (`"*"`: the same). An id wins over its provider's `"*"`, and names a
   * model the plan calls its own way (Cursor's table), or the plan's own
   * (`"cursor-plan/composer-2.5"`). Only until the plan says which models it
   * runs (`served`, on a model list): its list wins then, by the API's names
   * and those this map gives.
   */
  serves: Record<string, string>;
  /**
   * The plan it runs on, as people know it ("ChatGPT"): plans run two ways
   * (ChatGPT on the server, and through Codex) are one plan to them.
   */
  plan: string;
};

/** A model to call: `"provider/model"`, an alias, settings around one, or a list tried in order. */
export type ModelRef = string | ModelSettings | ModelRef[];

/** Settings next to a model. Each port reads its own (llm: `effort`, `maxTokens`, …). */
export type ModelSettings = {
  model: ModelRef;
  /** The catalog entry (`"provider/model"`) when the name differs there, as an Azure deployment's does. */
  catalog?: string;
  /** Anything else for the request, as it is. */
  options?: Record<string, unknown>;
  /** What it reads besides text, where the catalog doesn't know it (or is wrong): `["image"]`. */
  input?: Media[];
  /**
   * A person's plans (providers with `harness`), in the plans' order: each
   * model of the list runs on those that serve it, then on its own provider,
   * model by model in the list's order. An entry naming one of them stands
   * for its model, on plans only. Left with nothing, the list is tried as
   * written.
   */
  harnesses?: string[];
  /**
   * The models some of those plans said they run, by plan, each by the
   * plan's own name (`{ "gemini-plan": ["gemini-4-hydrogen-high", …] }`): a
   * plan here runs a model by its list, not its `serves` map (see plans.ts).
   */
  served?: Record<string, string[]>;
  /** With `harnesses`: every model on their plans first, then the list's own providers. */
  plansFirst?: boolean;
  /**
   * With `harnesses`: models tried after the list on their plans only, never
   * on an API (one per maker, so whichever plans they have runs one); with
   * `plansFirst`, before the list's own providers.
   */
  planFallbacks?: ModelRef;
  [setting: string]: unknown;
};

/** One model, ready to call. */
export type Resolved = {
  /** `"provider/model"`, as chosen. */
  id: string;
  provider: string;
  /** The model's name at the provider. */
  model: string;
  adapter: string;
  endpoint: Endpoint;
  /** Its catalog entry's id and what it knows, when there is one. */
  catalog?: string;
  info?: ModelInfo;
  settings: Record<string, unknown>;
  /** What its uses are tagged with: its provider's `tags`. */
  tags?: Record<string, string>;
};

type Resources = Record<string, Record<string, unknown> | undefined>;

/**
 * Where an org's own keys for providers are kept (the `modelKeys` resource:
 * Actions of another plugin). With it, every provider someone can bring a key
 * for can be chosen, declared or not, and its key is used on each call.
 */
export type ModelKeys = {
  /**
   * `{ provider, person? }` → the person's own key, else the org's, or null.
   * Trusted code only.
   */
  open: string;
  /** `{}` → `{ provider, hint }[]`, what's kept, nothing secret. Trusted code only. */
  list: string;
  /** `{}` → `{ set }`: whether the person asking may change them. */
  may: string;
};

/** The protocols a key can be brought for: those of the adapters every app has. */
const KEYED = ["openai", "openai-compatible", "anthropic", "gemini"];
/** Providers whose adapter has their address built in. */
const BUILT_IN = ["openai", "anthropic", "google"];

/**
 * Whether someone can bring a key for this catalog provider. It needs a
 * protocol we speak, and an address of its own: without one, its adapter's
 * default would send the key to someone else.
 */
export function keyable(provider: string): boolean {
  if (!Object.hasOwn(catalog.providers, provider)) return false;
  const { protocol, api } = catalog.providers[provider];
  return !!protocol && KEYED.includes(protocol) && (!!api || BUILT_IN.includes(provider));
}

/** Inner settings over outer ones; `options` merge. */
const over = (outer: Record<string, unknown>, inner: Record<string, unknown>) => {
  const merged = { ...outer, ...inner };
  if (outer.options || inner.options) {
    merged.options = { ...outer.options as object, ...inner.options as object };
  }
  return merged;
};

const defined = (settings: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(settings).filter(([, v]) => v !== undefined));

/** The models a ref names, in order, each with its settings. */
function choices(
  resources: Resources,
  ref: ModelRef,
  inherited: Record<string, unknown>,
  aliases: string[],
): { id: string; settings: Record<string, unknown> }[] {
  if (Array.isArray(ref)) return ref.flatMap((r) => choices(resources, r, inherited, aliases));
  if (typeof ref === "string") {
    if (ref.includes("/")) return [{ id: ref, settings: inherited }];
    const alias = resources.model?.[ref] as ModelRef | undefined;
    if (alias === undefined) {
      throw invalid(`No model "${ref}": use "provider/model", or name one in resources.model`);
    }
    if (aliases.includes(ref)) throw invalid(`Model alias "${ref}" names itself`);
    // An alias holds defaults: what is set where it is used wins.
    return choices(resources, alias, {}, [...aliases, ref])
      .map((c) => ({ id: c.id, settings: over(c.settings, inherited) }));
  }
  const { model, harnesses, served, plansFirst, planFallbacks, ...settings } = ref;
  if (model === undefined) throw invalid("Model settings without a `model`");
  const outer = over(inherited, defined(settings));
  const found = choices(resources, model, outer, aliases);
  if (!Array.isArray(harnesses)) return found;
  return withPlans((resources.provider ?? {}) as Record<string, Provider>, found, {
    harnesses,
    served,
    plansFirst,
    fallbacks: planFallbacks === undefined ? [] : choices(resources, planFallbacks, outer, aliases),
  });
}

/** Looks a model up in the catalog: `"provider/model"`. */
export function lookup(id: string): ModelInfo | undefined {
  const slash = id.indexOf("/");
  return catalog.providers[id.slice(0, slash)]?.models[id.slice(slash + 1)];
}

/**
 * The models a ref names, in the order to try them, each with where to send
 * it and what's known about it. Throws when one can't be called.
 */
export function resolve(resources: Resources, ref: ModelRef): Resolved[] {
  const found = choices(resources, ref, {}, []);
  if (!found.length) throw invalid("No model chosen");
  return found.map(({ id, settings }) => {
    const slash = id.indexOf("/");
    const provider = id.slice(0, slash);
    const model = id.slice(slash + 1);
    const declared = (resources.provider?.[provider] as Provider | undefined) ??
      (resources.modelKeys && keyable(provider) ? {} : undefined);
    if (!declared) {
      throw invalid(
        `No provider "${provider}" for "${id}": declare resources.provider.${provider}`,
      );
    }
    const { adapter, catalog: from, options, tags, title: _t, note: _n, harness: _h, ...endpoint } =
      declared;
    const listed = from === false ? undefined : catalog.providers[from ?? provider];
    const entry = typeof settings.catalog === "string"
      ? settings.catalog
      : listed && model in listed.models
      ? `${from ?? provider}/${model}`
      : undefined;
    const info = entry ? lookup(entry) : undefined;
    const speaks = adapter ?? info?.protocol ?? listed?.protocol;
    if (!speaks) {
      throw invalid(`Provider "${provider}" needs an \`adapter\`: the protocol it speaks`);
    }
    const { catalog: _, ...rest } = settings;
    return {
      id,
      provider,
      model,
      adapter: speaks,
      endpoint: {
        ...endpoint,
        ...(endpoint.baseURL ? {} : { baseURL: info?.api ?? listed?.api }),
      },
      ...(entry ? { catalog: entry } : {}),
      ...(info ? { info } : {}),
      // The provider's options go under the model's own.
      settings: options ? over({ options }, rest) : rest,
      ...(tags ? { tags } : {}),
    };
  });
}

/** A port's adapter for a resolved model. */
export function adapterFor<A>(
  adapters: Record<string, Record<string, unknown> | undefined>,
  port: string,
  model: Resolved,
): A {
  const adapter = adapters[port]?.[model.adapter] as A | undefined;
  if (!adapter) {
    throw invalid(
      `No ${port} adapter "${model.adapter}" for "${model.id}"` +
        ` (${port} adapters: ${Object.keys(adapters[port] ?? {}).join(", ") || "none"})`,
    );
  }
  return adapter;
}
