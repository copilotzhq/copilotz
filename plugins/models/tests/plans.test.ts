/**
 * A model list given a person's plans (`harnesses`, in order) runs each
 * model on the plans that serve it, then on its own provider, model by model
 * in the list's order; with `plansFirst`, every model on their plans before
 * any API, a maker's own plan before Cursor; and `planFallbacks` after the
 * list, on plans only, never on an API. A plan that said which models it
 * runs (`served`) runs one by its list: by the API's name, or with the
 * entry's effort; one without a list, by its `serves` map. An entry naming a
 * plan stands for its model, on plans only; a list left empty is tried as
 * written. `models.check` answers what a list would try, in order, and
 * `models.offered` with `plans` which plans run each model.
 */
import { assertEquals, assertRejects } from "@std/assert";
import { createRuntime, defineAction, definePlugin } from "../../../runtime/mod.ts";
import { memoryStore } from "../../../stores/memory/mod.ts";
import models, {
  type ModelRef,
  type OfferedModel,
  type OfferedProvider,
  type Provider,
} from "../mod.ts";
import { loadCatalog, resolve } from "../shared/choice.ts";
import { test } from "../../../testing/mod.ts";

await loadCatalog();

/** A plan of the person's: what it serves, where it goes by default, which plan it is. */
const plan = (
  order: number,
  serves: Record<string, string>,
  name: string,
  catalog: string | false,
): Provider => ({ adapter: "openai", catalog, harness: { order, serves, plan: name } });

const provider: Record<string, Provider> = {
  anthropic: { apiKey: "a" },
  openai: { apiKey: "o" },
  google: { apiKey: "g" },
  xai: { apiKey: "x" },
  "claude-plan": plan(10, { "anthropic/*": "*" }, "Claude", "anthropic"),
  chatgpt: plan(20, { "openai/*": "*" }, "ChatGPT", "openai"),
  "codex-plan": plan(30, { "openai/*": "*" }, "ChatGPT", "openai"),
  "grok-plan": plan(40, { "xai/*": "*" }, "Grok", "xai"),
  // A plan with names of its own for some models, and every one of a provider's by the same.
  "gemini-plan": plan(
    50,
    { "google/*": "*", "anthropic/claude-sonnet-5-5": "sonnet-thinking" },
    "Google AI",
    false,
  ),
  // Every maker's models, by the same names, until it says its list.
  "cursor-plan": plan(
    60,
    { "anthropic/*": "*", "openai/*": "*", "google/*": "*", "xai/*": "*" },
    "Cursor",
    false,
  ),
};
const resources = { provider, model: { deep: { model: "anthropic/claude-opus-5-5" } } };

const OPUS = { model: "anthropic/claude-opus-5-5", effort: "medium", maxTokens: 30_000 };
const SOL = { model: "openai/gpt-6.2-sol", effort: "medium", maxTokens: 30_000 };
const NEON = { model: "google/gemini-4-neon", effort: "high" };
const LUNA = "openai/gpt-6-luna";
const HAIKU = "anthropic/claude-haiku-5-5";

/** What a list tries for someone with these plans: each model, as `"provider/model"`. */
const tried = (ref: ModelRef, harnesses: string[], more: Record<string, unknown> = {}) =>
  resolve(resources, { model: ref, harnesses, ...more }).map((m) => m.id);

/** The same, every model on their plans first (`plansFirst`). */
const plansFirst = (ref: ModelRef, harnesses: string[]) =>
  tried(ref, harnesses, { plansFirst: true });

test("by default, the list's order: each model on the person's plans that run it, then its API", () => {
  const north = [OPUS, SOL];
  // Someone with only ChatGPT: Opus, first in the list, on Anthropic's API; then Sol on ChatGPT.
  assertEquals(tried(north, ["chatgpt"]), [
    "anthropic/claude-opus-5-5",
    "chatgpt/gpt-6.2-sol",
    "openai/gpt-6.2-sol",
  ]);
  // Every plan of theirs that runs a model, in the plans' order, before that model's API.
  const all = ["claude-plan", "chatgpt", "codex-plan", "grok-plan"];
  assertEquals(tried([OPUS, SOL, "xai/grok-4.7"], all), [
    "claude-plan/claude-opus-5-5",
    "anthropic/claude-opus-5-5",
    "chatgpt/gpt-6.2-sol",
    "codex-plan/gpt-6.2-sol",
    "openai/gpt-6.2-sol",
    "grok-plan/grok-4.7",
    "xai/grok-4.7",
  ]);
  // Cursor runs every maker's: after the maker's own plan, before the API, model by model.
  assertEquals(tried([NEON, OPUS], ["claude-plan", "cursor-plan"]), [
    "cursor-plan/gemini-4-neon",
    "google/gemini-4-neon",
    "claude-plan/claude-opus-5-5",
    "cursor-plan/claude-opus-5-5",
    "anthropic/claude-opus-5-5",
  ]);
  // A model only plans run (no API entry: the app has no key for it) is passed over by
  // whoever hasn't the plan, and runs in its place for whoever has.
  const planOnly = ["claude-plan/claude-opus-5-5", SOL];
  assertEquals(tried(planOnly, ["chatgpt"]), ["chatgpt/gpt-6.2-sol", "openai/gpt-6.2-sol"]);
  assertEquals(tried(planOnly, ["claude-plan", "chatgpt"]), [
    "claude-plan/claude-opus-5-5",
    "chatgpt/gpt-6.2-sol",
    "openai/gpt-6.2-sol",
  ]);
  // Nobody's plans: the list as written.
  assertEquals(tried(north, []), ["anthropic/claude-opus-5-5", "openai/gpt-6.2-sol"]);
});

test("plans first (`plansFirst`): every model on the person's plans that serve it, then the APIs", () => {
  const north = [OPUS, SOL];
  assertEquals(plansFirst(north, []), ["anthropic/claude-opus-5-5", "openai/gpt-6.2-sol"]);
  // Someone with only ChatGPT runs on it before Anthropic's API.
  assertEquals(plansFirst(north, ["chatgpt"]), [
    "chatgpt/gpt-6.2-sol",
    "anthropic/claude-opus-5-5",
    "openai/gpt-6.2-sol",
  ]);
  assertEquals(plansFirst(north, ["claude-plan"]), [
    "claude-plan/claude-opus-5-5",
    "anthropic/claude-opus-5-5",
    "openai/gpt-6.2-sol",
  ]);
  // The list's model order wins; the plans' order, as given, ranks those serving one model.
  const all = ["claude-plan", "chatgpt", "codex-plan", "grok-plan"];
  assertEquals(plansFirst(north, all), [
    "claude-plan/claude-opus-5-5",
    "chatgpt/gpt-6.2-sol",
    "codex-plan/gpt-6.2-sol",
    "anthropic/claude-opus-5-5",
    "openai/gpt-6.2-sol",
  ]);
  assertEquals(plansFirst(north, ["codex-plan", "chatgpt", "claude-plan"]), [
    "claude-plan/claude-opus-5-5",
    "codex-plan/gpt-6.2-sol",
    "chatgpt/gpt-6.2-sol",
    "anthropic/claude-opus-5-5",
    "openai/gpt-6.2-sol",
  ]);
  // Grok, last in the list, runs before any API, never before an earlier model's plan.
  assertEquals(plansFirst([OPUS, SOL, "xai/grok-4.7"], all), [
    "claude-plan/claude-opus-5-5",
    "chatgpt/gpt-6.2-sol",
    "codex-plan/gpt-6.2-sol",
    "grok-plan/grok-4.7",
    "anthropic/claude-opus-5-5",
    "openai/gpt-6.2-sol",
    "xai/grok-4.7",
  ]);
  // Everyday's builder: Luna first, on ChatGPT; Haiku next, on Claude.
  assertEquals(plansFirst([LUNA, HAIKU], ["claude-plan", "chatgpt"]), [
    "chatgpt/gpt-6-luna",
    "claude-plan/claude-haiku-5-5",
    "openai/gpt-6-luna",
    "anthropic/claude-haiku-5-5",
  ]);
  // A checker on Gemini: Antigravity serves it by the same name.
  assertEquals(plansFirst([NEON, OPUS], ["gemini-plan"]), [
    "gemini-plan/gemini-4-neon",
    "google/gemini-4-neon",
    "anthropic/claude-opus-5-5",
  ]);
  assertEquals(plansFirst([NEON, OPUS], ["claude-plan"]), [
    "claude-plan/claude-opus-5-5",
    "google/gemini-4-neon",
    "anthropic/claude-opus-5-5",
  ]);
});

test("a plan that said which models it runs: by the API's name, or with the entry's effort", () => {
  // Antigravity's names have the effort in them, and it has no Gemini 4 Neon; Cursor's are the API's.
  const agy = ["gemini-4-hydrogen-high", "gemini-4-hydrogen-low", "claude-opus-4-6-thinking"];
  const cursor = ["gemini-4-neon", "claude-opus-5-5"];
  const harnesses = ["gemini-plan", "cursor-plan"];
  const on = (ref: ModelRef, served: Record<string, string[]>) =>
    resolve(resources, { model: ref, harnesses, served }).map((m) => [m.id, m.catalog]);
  // A plan whose list lacks the model is passed over: the next plan runs it first.
  assertEquals(on([NEON, OPUS], { "gemini-plan": agy, "cursor-plan": cursor }), [
    ["cursor-plan/gemini-4-neon", "google/gemini-4-neon"],
    ["google/gemini-4-neon", "google/gemini-4-neon"],
    ["cursor-plan/claude-opus-5-5", "anthropic/claude-opus-5-5"],
    ["anthropic/claude-opus-5-5", "anthropic/claude-opus-5-5"],
  ]);
  // Its name with the entry's effort: asked by that name, priced as the API's model.
  const hydrogen = (effort: string) => ({ model: "google/gemini-4-hydrogen", effort });
  assertEquals(on(hydrogen("high"), { "gemini-plan": agy, "cursor-plan": cursor }), [
    ["gemini-plan/gemini-4-hydrogen-high", "google/gemini-4-hydrogen"],
    ["google/gemini-4-hydrogen", "google/gemini-4-hydrogen"],
  ]);
  // No list has it at that effort: the API.
  assertEquals(on(hydrogen("medium"), { "gemini-plan": agy, "cursor-plan": cursor }), [
    ["google/gemini-4-hydrogen", "google/gemini-4-hydrogen"],
  ]);
  // A plan without a list runs what its map says, beside one that said its own.
  assertEquals(on(NEON, { "cursor-plan": ["gemini-4-neon-high"] }), [
    ["gemini-plan/gemini-4-neon", "google/gemini-4-neon"],
    ["cursor-plan/gemini-4-neon-high", "google/gemini-4-neon"],
    ["google/gemini-4-neon", "google/gemini-4-neon"],
  ]);
  // Its list has the model by the name its map gives it (a table of the plan's own names).
  const sonnet = { model: "anthropic/claude-sonnet-5-5", effort: "high" };
  assertEquals(on(sonnet, { "gemini-plan": ["sonnet-thinking"], "cursor-plan": [] }), [
    ["gemini-plan/sonnet-thinking", "anthropic/claude-sonnet-5-5"],
    ["anthropic/claude-sonnet-5-5", "anthropic/claude-sonnet-5-5"],
  ]);
  // The API's name comes first, the effort before each.
  assertEquals(
    on(sonnet, { "gemini-plan": ["sonnet-thinking", "claude-sonnet-5-5-high"], "cursor-plan": [] })
      .map(([id]) => id),
    ["gemini-plan/claude-sonnet-5-5-high", "anthropic/claude-sonnet-5-5"],
  );
});

test("a plan's entry keeps the model's settings and its catalog entry, under its own name", () => {
  const [onPlan, , next] = resolve(resources, {
    model: [OPUS, { model: "anthropic/claude-sonnet-5-5", options: { beta: true } }],
    harnesses: ["claude-plan", "gemini-plan"],
  });
  assertEquals([onPlan.id, onPlan.catalog, onPlan.settings], [
    "claude-plan/claude-opus-5-5",
    "anthropic/claude-opus-5-5",
    { effort: "medium", maxTokens: 30_000 },
  ]);
  // Its own name for the model; the model's catalog entry; another protocol's options left out.
  const sonnet = resolve(resources, {
    model: { model: "anthropic/claude-sonnet-5-5", options: { beta: true } },
    harnesses: ["gemini-plan"],
  });
  assertEquals(sonnet.map((m) => [m.id, m.catalog, m.settings]), [
    ["gemini-plan/sonnet-thinking", "anthropic/claude-sonnet-5-5", {}],
    ["anthropic/claude-sonnet-5-5", "anthropic/claude-sonnet-5-5", { options: { beta: true } }],
  ]);
  assertEquals(next.id, "claude-plan/claude-sonnet-5-5");
  // Aliases and settings around the list are followed as always.
  assertEquals(tried(["deep", { model: SOL, effort: "high" }], ["chatgpt"]), [
    "anthropic/claude-opus-5-5",
    "chatgpt/gpt-6.2-sol",
    "openai/gpt-6.2-sol",
  ]);
});

test("a list that names plans: each stands for its model, on the person's plans only", () => {
  // As rc.65 lists were written, by hand: plans and APIs, vendor by vendor.
  const written = [
    { ...OPUS, model: "claude-plan/claude-opus-5-5" },
    OPUS,
    { ...SOL, model: "chatgpt/gpt-6.2-sol" },
    { ...SOL, model: "codex-plan/gpt-6.2-sol" },
    SOL,
  ];
  assertEquals(tried(written, ["chatgpt"]), [
    "anthropic/claude-opus-5-5",
    "chatgpt/gpt-6.2-sol",
    "openai/gpt-6.2-sol",
  ]);
  assertEquals(plansFirst(written, ["chatgpt"]), [
    "chatgpt/gpt-6.2-sol",
    "anthropic/claude-opus-5-5",
    "openai/gpt-6.2-sol",
  ]);
  assertEquals(tried(written, []), ["anthropic/claude-opus-5-5", "openai/gpt-6.2-sol"]);
  // A model with no API in the list (the app has no key for it) runs on plans only.
  const planOnly = ["claude-plan/claude-opus-5-5", SOL];
  assertEquals(tried(planOnly, ["codex-plan"]), ["codex-plan/gpt-6.2-sol", "openai/gpt-6.2-sol"]);
  assertEquals(tried(planOnly, ["claude-plan"]), [
    "claude-plan/claude-opus-5-5",
    "openai/gpt-6.2-sol",
  ]);
  // Nothing left for them: the list as written, whose plan says what to do.
  assertEquals(tried("claude-plan/claude-opus-5-5", ["chatgpt"]), [
    "claude-plan/claude-opus-5-5",
  ]);
  // A plan serves its own entries, even a model its map doesn't name.
  assertEquals(tried(["gemini-plan/agy-only", NEON], ["gemini-plan"]), [
    "gemini-plan/agy-only",
    "gemini-plan/gemini-4-neon",
    "google/gemini-4-neon",
  ]);
  // One serving several makers' every model (Cursor) stands for its own model: no maker's.
  assertEquals(tried(["cursor-plan/composer-2.5", OPUS], ["claude-plan", "cursor-plan"]), [
    "cursor-plan/composer-2.5",
    "claude-plan/claude-opus-5-5",
    "cursor-plan/claude-opus-5-5",
    "anthropic/claude-opus-5-5",
  ]);
  // A model no plan serves stays on its API; a name that isn't a plan is passed over.
  assertEquals(tried(["google/gemini-4-neon", LUNA], ["claude-plan", "nobody"]), [
    "google/gemini-4-neon",
    "openai/gpt-6-luna",
  ]);
  // Without `harnesses`, a list is what it says, as before.
  assertEquals(resolve(resources, written).map((m) => m.id), [
    "claude-plan/claude-opus-5-5",
    "anthropic/claude-opus-5-5",
    "chatgpt/gpt-6.2-sol",
    "codex-plan/gpt-6.2-sol",
    "openai/gpt-6.2-sol",
  ]);
});

test("fallbacks on plans: after the list, on the person's plans only, never on an API", () => {
  // One model per maker; the checker's own is Gemini.
  const planFallbacks = [OPUS, { ...SOL, effort: "high" }, NEON, "xai/grok-4.7"];
  const checker = (harnesses: string[], more: Record<string, unknown> = { plansFirst: true }) =>
    resolve(resources, { model: NEON, harnesses, planFallbacks, ...more })
      .map((m) => [m.id, m.settings.effort ?? null]);
  // Only ChatGPT: Sol on it before Gemini's API, at its own effort; no fallback on an API.
  assertEquals(checker(["chatgpt"]), [
    ["chatgpt/gpt-6.2-sol", "high"],
    ["google/gemini-4-neon", "high"],
  ]);
  // A fallback the list already has isn't tried twice; each plan runs its maker's.
  assertEquals(checker(["claude-plan", "gemini-plan", "grok-plan"]).map(([id]) => id), [
    "gemini-plan/gemini-4-neon",
    "claude-plan/claude-opus-5-5",
    "grok-plan/grok-4.7",
    "google/gemini-4-neon",
  ]);
  // Cursor runs every maker's: each fallback on it, then the list's API.
  assertEquals(checker(["cursor-plan"]).map(([id]) => id), [
    "cursor-plan/gemini-4-neon",
    "cursor-plan/claude-opus-5-5",
    "cursor-plan/gpt-6.2-sol",
    "cursor-plan/grok-4.7",
    "google/gemini-4-neon",
  ]);
  // No plans: the list alone.
  assertEquals(checker([]), [["google/gemini-4-neon", "high"]]);
  // In the list's order, they come after its last API.
  assertEquals(checker(["chatgpt"], {}).map(([id]) => id), [
    "google/gemini-4-neon",
    "chatgpt/gpt-6.2-sol",
  ]);
});

test("models.check answers what a list would try, in order", async () => {
  const rt = await createRuntime({
    store: memoryStore(),
    plugins: [models, definePlugin({ name: "app", resources: { provider } })],
  });
  try {
    assertEquals(
      await rt.call("models.check", {
        model: { model: [OPUS, SOL], harnesses: ["chatgpt"] },
        port: "llm",
      }),
      ["anthropic/claude-opus-5-5", "chatgpt/gpt-6.2-sol", "openai/gpt-6.2-sol"],
    );
    assertEquals(
      await rt.call("models.check", {
        model: { model: [OPUS, SOL], harnesses: ["chatgpt"], plansFirst: true },
        port: "llm",
      }),
      ["chatgpt/gpt-6.2-sol", "anthropic/claude-opus-5-5", "openai/gpt-6.2-sol"],
    );
    // A fallback no plan of theirs runs leaves nothing: what a tier's fallbacks are checked by.
    await assertRejects(
      () =>
        rt.call("models.check", {
          model: { model: [], harnesses: ["claude-plan"], planFallbacks: [SOL] },
          port: "llm",
        }),
      Error,
      "No model chosen",
    );
    // And by the lists of the plans that said theirs.
    assertEquals(
      await rt.call("models.check", {
        model: {
          model: NEON,
          harnesses: ["gemini-plan", "cursor-plan"],
          served: { "gemini-plan": ["gemini-4-hydrogen-high"] },
        },
        port: "llm",
      }),
      ["cursor-plan/gemini-4-neon", "google/gemini-4-neon"],
    );
  } finally {
    await rt.close();
  }
});

test("models.offered with plans: each model says the plans that run it, and the asker's", async () => {
  // Cursor names one of Google's models its own way, and has a model of its own.
  const cursor = plan(
    60,
    {
      "anthropic/*": "*",
      "google/*": "*",
      "google/gemini-3.1-pro-preview": "gemini-3.1-pro",
      "cursor-plan/composer-2.5": "composer-2.5",
    },
    "Cursor",
    false,
  );
  const connected: Record<string, unknown[]> = {
    ana: ["claude-plan", { plan: "cursor-plan", models: ["gemini-3.1-pro", "grok-4.7-fast"] }],
  };
  const rt = await createRuntime({
    store: memoryStore(),
    plugins: [
      models,
      definePlugin({
        name: "app",
        actions: {
          "test.plans": defineAction({
            record: false,
            run: (ctx) => connected[ctx.actor?.id ?? ""] ?? [],
          }),
        },
        resources: {
          // Anthropic on a key; Google without one, only on plans.
          provider: {
            anthropic: { apiKey: "a" },
            google: {},
            "claude-plan": provider["claude-plan"],
            "cursor-plan": cursor,
          },
          connectedPlans: { test: { action: "test.plans" } },
        },
      }),
    ],
  });
  type Listing = { providers: OfferedProvider[] };
  type Models = { models: OfferedModel[] };
  const as = (id: string) => ({ actor: { kind: "person" as const, id } });
  try {
    // The makers, with the plans that run their models; a plan is no provider, but for its own.
    const listed = await rt.call<Listing>("models.offered", { plans: true }, as("ana"));
    assertEquals(listed.providers.map((p) => [p.id, p.ready, p.plans, p.yours]), [
      ["anthropic", true, ["Claude", "Cursor"], ["Claude", "Cursor"]],
      ["google", false, ["Cursor"], ["Cursor"]],
      ["cursor-plan", false, ["Cursor"], ["Cursor"]],
    ]);
    const opus = (await rt.call<Models>("models.offered", {
      provider: "anthropic",
      plans: true,
    }, as("ana"))).models.find((m) => m.id === "anthropic/claude-opus-5-5")!;
    // Her Cursor's list hasn't Opus: by her list, only Claude runs it.
    assertEquals([opus.ready, opus.plans, opus.yours], [true, ["Claude"], "Claude"]);
    // Her Cursor runs Gemini 3.1 Pro by its own name; Google's other models, not on her list.
    const google = (await rt.call<Models>("models.offered", {
      provider: "google",
      plans: true,
    }, as("ana"))).models;
    const pro = google.find((m) => m.id === "google/gemini-3.1-pro-preview")!;
    const neon = google.find((m) => m.id === "google/gemini-4-neon")!;
    assertEquals([pro.ready, pro.plans, pro.yours], [false, ["Cursor"], "Cursor"]);
    assertEquals([neon.plans, neon.yours], [undefined, undefined]);
    // Cursor's own: the table's, and what her list has that's no maker's model.
    const own = (who: string) =>
      rt.call<Models>("models.offered", { provider: "cursor-plan", plans: true }, as(who));
    assertEquals((await own("ana")).models.map((m) => [m.id, m.name, m.yours]), [
      ["cursor-plan/composer-2.5", "Composer 2.5", "Cursor"],
      ["cursor-plan/grok-4.7-fast", "Grok 4.7 Fast", "Cursor"],
    ]);
    // Someone with no plan: Cursor's map, its own model, and nothing of theirs.
    assertEquals((await own("bob")).models.map((m) => [m.id, m.plans, m.yours]), [
      ["cursor-plan/composer-2.5", ["Cursor"], undefined],
    ]);
    const neonForBob = await rt.call<{ model: OfferedModel }>("models.offered", {
      model: "google/gemini-4-neon",
      plans: true,
    }, as("bob"));
    assertEquals([neonForBob.model.plans, neonForBob.model.yours], [["Cursor"], undefined]);
    // A plan's own model, named, wherever it's asked for.
    assertEquals(
      (await rt.call<{ model: OfferedModel }>("models.offered", {
        model: "cursor-plan/composer-2.5",
      }, as("bob"))).model.name,
      "Composer 2.5",
    );
    // Without `plans`, as before: the plans are providers like any other.
    const plain = await rt.call<Listing>("models.offered", {}, as("ana"));
    assertEquals(plain.providers.map((p) => p.id).includes("claude-plan"), true);
    assertEquals(plain.providers.some((p) => p.plans), false);
  } finally {
    await rt.close();
  }
});
