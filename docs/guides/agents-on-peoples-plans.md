---
title: "Agents on people's own plans"
description: "An agent's model calls can run on the plan of the person it works for (Claude, ChatGPT, Google AI through Antigravity, Grok, Cursor), through the plan's CLI on a computer of theirs: the providers, a tier's models on people's plans (in the tier's order, or subscriptions whenever possible, with a tier's fallbacks), Cursor's names for models, choosing a tier's models by how each is paid for, connecting plans in one flow (a computer readied, a missing CLI installed, signed in, tested), Your AI, signing out, which computer a call runs on, a plan at its limit, what a cloud computer keeps, what runs where, permissions (one approval system: the CLIs never ask), waking a computer that sleeps, and what a plan costs."
section: Guides
order: 6
---

# Agents on people's own plans

People who pay for a plan (Claude, ChatGPT, Google AI, Grok, Cursor) can have their agents run on it
instead of on the app's API key. The plan's CLI does the model call on a computer of theirs: Claude
Code, Codex, Antigravity, Grok Build, or Cursor's SDK. It is signed in once there, and serves every
conversation and space of theirs in the org. (ChatGPT also runs on the server, with no computer: the
accounts plugin's `chatgpt`.)

The CLI is only the engine. The agent stays the app's own: its instructions replace the CLI's, the
CLI's built-in tools are off (files, shell, the web), and the agent's tools reach it from the
computer program, as MCP tools, and run where every tool runs, with the same rules and asks.

## The providers

The computers plugin adds five model providers:

| Provider      | Runs on                     | The CLI      | Serves                                                                      |
| ------------- | --------------------------- | ------------ | --------------------------------------------------------------------------- |
| `claude-plan` | the person's Claude plan    | Claude Code  | Anthropic's models                                                          |
| `codex-plan`  | the person's ChatGPT plan   | Codex        | OpenAI's models                                                             |
| `gemini-plan` | the person's Google AI plan | Antigravity  | the models it lists for the plan (`gemini-4-hydrogen-high`…)                |
| `grok-plan`   | the person's Grok plan      | Grok Build   | the models it lists for the plan (`grok-4.7`…)                              |
| `cursor-plan` | the person's Cursor plan    | Cursor's SDK | the models it lists for the plan: the makers', and its own (`composer-2.5`) |

Cursor has no CLI to drive: its SDK is installed into the folder the program keeps for it, and a
small runner the program writes beside it runs it, with Node. Cursor's own prompt can't be replaced
on most plans, so the agent's instructions go on top of it, as the one project rule of the session's
folder (`.cursor/rules/agent.mdc`, always applied). It has none of Cursor's tools but MCP's: the
agent's own.

An agent may name one first, and an API model next for when it can't run:

```ts
agents: {
  north: { instructions, model: ["claude-plan/claude-opus-5-5", "anthropic/claude-opus-5-5"] },
}
```

It can't run when nobody's there (a routine runs on its own), when the person hasn't signed the plan
in on a computer of theirs, when that computer is off, or when the plan's limit is reached. The list
then moves on at once: a person with no plan signed in costs the call no wait. Its uses are metered,
tagged `paid: "subscription"`, at no cost to the app.

## A tier's models on people's plans

With the tiers plugin, a tier names models, and each turn runs them on its person's plans where it
can:

```ts
tiers: {
  expert: {
    title: "Expert",
    agents: { north: [{ model: "anthropic/claude-opus-5-5", effort: "medium" }, "openai/gpt-6.2-sol"] },
  },
}
```

By default, the tier's order wins: model by model, in the chain's order, every plan of the person's
that serves the model comes first, in the plans' order, then the model's API entry, then the next
model. Someone with only ChatGPT gets Anthropic's API for Opus, then `chatgpt/gpt-6.2-sol`, then
OpenAI's API; someone with Claude and ChatGPT gets `claude-plan/claude-opus-5-5`, Anthropic's API,
`chatgpt/gpt-6.2-sol`, `codex-plan/gpt-6.2-sol`, then OpenAI's API. A plan at its limit hands over
to the next entry at once.

- **Which models a plan runs** is its own list, where it has one. Antigravity, Grok Build and Cursor
  list the models the person's plan runs, by their own names: the computer keeps each list
  (`engines.<engine>.models`) as it says its plans' status, and `computer.connected` answers such a
  plan as `{ plan: "gemini-plan", models: [...] }`. A plan with a list runs a model its list has by
  the model's API name (`gemini-4-neon`), or by that name and the entry's `effort`
  (`gemini-4-hydrogen-high`, for `effort: "high"`), or by the name its `serves` map gives the model
  (Cursor's table, below), and it's asked by that name, the one with the effort first. One whose
  list lacks the model is passed over: the next plan, or the API, runs it. The model's catalog entry
  stays the API's, for its prices and limits.
- **A plan without a list** (Claude Code, Codex and ChatGPT on the server run their maker's models
  by the API's names) goes by its provider's data: `harness: { order, serves, plan }`. `serves` maps
  API ids, or a whole provider (`"anthropic/*"`), to the plan's own names (`"*"`: the same). The
  plans that list theirs keep a `serves` map too, for until their computer has said its list. `plan`
  is the plan people know it as ("ChatGPT"), shared by `chatgpt` and `codex-plan`.
- **The order** is the plans' own, the same for everyone, a maker's own plan before Cursor's: Claude
  Code (10), ChatGPT on the server (20), Codex (30), Grok Build (40), Antigravity (50), Cursor (60).
  It ranks the plans that serve one model; the tier's model order still comes first. There's no
  order for a person to keep: a person's choice saved with one (`harnesses`, from when people
  ordered their plans) still reads, its order passed over, and their next choice drops it.
  `modelChoice.harnesses` lists the app's plans (those a tier's model runs on, and those the person
  has connected, even running none of them) in that order, each with whether they have it.
- **Which they have** is asked on each turn, of the plugins that keep plans (the `connectedPlans`
  resource): their ChatGPT account, connected; a plan signed in on a computer of theirs that's on,
  or that wakes when asked (a cloud computer), and none while nobody's there. A stale answer costs
  one fast failure: the plan's CLI checks again. A turn's chain goes with them as
  `{ model, harnesses, served }`: `served` has the lists of those that said one, by plan.
- **A chain that names a plan** (`claude-plan/claude-opus-5-5`, as chains were written before)
  stands for its model on the person's plans only. A chain left with nothing for them is tried as
  written, and the plan's failure says what to do.
- **An app without plans,** and a model list without `harnesses`, run as they did.

`models.check` `{ model: { model: chain, harnesses, served }, port: "llm" }` answers what a chain
would try, in order (with `plansFirst: true`, every plan first): a page prices the first (a plan at
$0).

### Subscriptions whenever possible

An org that would rather spend its members' subscriptions than its credits says so: its owners and
admins tick **Use members' subscriptions whenever possible** on the org's Agents page
(`tiers.plansFirst { on: true }`, kept on the org's `modelChoice` as `plansFirst`; an org that never
said is off). Then every model of the chain runs on the person's plans before any runs on credits:
someone with only ChatGPT gets `chatgpt/gpt-6.2-sol` first, then Anthropic's API, then OpenAI's. The
page warns what it costs: agents may end up on the same model, and lose what makes them
complementary (one that checks the others' work does it best on another maker's model).

On, a tier's `fallbacks` come into it: one model per maker, tried after any agent's chain, on the
member's plans only, never on credits, so whichever subscription they have runs something before
credits do. They count for every agent, those people made too.

```ts
tiers: {
  expert: {
    title: "Expert",
    agents: { south: { model: "google/gemini-4-neon", effort: "high" } },
    fallbacks: [
      "anthropic/claude-opus-5-5",
      { model: "openai/gpt-6.2-sol", effort: "high" },
      "google/gemini-4-neon",
      "xai/grok-4.7",
    ],
  },
}
```

South, for someone with only ChatGPT, tries `chatgpt/gpt-6.2-sol` at high effort, then Google's API.
Each fallback must be one a plan of the app's runs (else the app doesn't start, and `tiers.save`
refuses it); an app without plans never uses them. In the tier editor they're one row under the
kinds of work ("When a member's subscriptions run none of these"); `tiers.save` takes them
(`fallbacks`, null for the app's), and one kept keeps its settings. A turn's chain goes with them as
`{ model, harnesses, served?, plansFirst: true, planFallbacks? }`.

### Cursor's names for models

Cursor lists most makers' models by the API's names (`claude-opus-5-5`, `gpt-6.2-sol`). Where it
names one its own way, a small table in the computers plugin says which model it is (`CURSOR_NAMES`,
in `resources/engines.ts`), as does each of Cursor's own models:

| Cursor's name    | The model                       |
| ---------------- | ------------------------------- |
| `gemini-3.1-pro` | `google/gemini-3.1-pro-preview` |
| `gemini-3-flash` | `google/gemini-3-flash-preview` |
| `glm-5p3`        | `zai/glm-5.3`                   |
| `glm-5p3-flash`  | `zai/glm-5.3-flash`             |
| `composer-2.5`   | `cursor-plan/composer-2.5`      |

It goes into `cursor-plan`'s `serves` map (the model's id → Cursor's name), so Cursor runs
`google/gemini-3.1-pro-preview` as `gemini-3.1-pro`, from its list or without one, and a chain entry
naming `cursor-plan/gemini-3.1-pro` stands for the Google model. A name Cursor lists that's neither
in the table nor an API's (`grok-4.7-fast`) is Cursor's own: the person whose Cursor lists it is
offered it as `cursor-plan/grok-4.7-fast`. Add a line when Cursor names a maker's model its own way.

## Choosing a tier's models

The tier editor's picker (team's `model.pick`, with `plans`) offers every model the org can run,
from `models.offered` with `plans: true`. Each says how it's paid for the person looking:

- **"Your Claude · $0"**: a subscription of theirs runs it (`OfferedModel.yours`, the first of their
  connected plans that does, by its list where it said one).
- **"Credits · $3 in · $15 out per 1M tokens"**: a key covers it, the app's or the org's (`ready`).
- **"Members without Claude or Cursor fall back to the next model"**: only plans run it (`plans`:
  the app's plans that do, as people know them). It can be chosen for a tier: a member with one of
  those plans runs it there, and anyone else's turn moves on to the chain's next model. In a
  person's own org it says "Connect Claude to use", and can't be chosen until they do.

The plans aren't providers of their own there: their models are their makers'. A plan's own models
are (Cursor's Composer), under the plan. Any model can be first in a tier's chain: a fallback moves
up to the model's place ("Try it first").

## Connecting plans: one flow

A person connects their plans in one flow, "Connect your plans", for the plans its door picked: a
plan's card on Your AI (Connect, or Fix), the address `/accounts?connect=<plan or provider>` (every
fix-it link), or the app's welcome, which picks several at once. It never asks them to run a
command:

1. **Where they run,** only when a plan runs through an app on a computer and the person has none
   that can run plans: "In the cloud" (recommended: made in a click, by a computer kind's
   `add.quick`), or "On this computer" on a desktop browser, which says up front that it needs one
   line in a terminal, once (the computer program's download isn't signed yet).
2. **One checklist:** the computer readied (`computer.prepare`, below), then one line per plan, one
   plan at a time, through its phases: its CLI installed (as part of its sign-in, when it's
   missing), signed in (a link to the provider's page and a field for its code; for ChatGPT on the
   server, the account's own dialog: the `accounts.connect` View), and a short test answered on it
   (`llm.test`). A plan on the server doesn't wait for the computer. A second plan connected later
   finds the computer ready: `computer.prepare` only asks it what its CLIs are.

Every failure ends in Try again (the computer checked again, the line run again); a laptop that's
off also offers a cloud computer instead. A command shows only when an installer failed or can't run
(Windows): with what it said, and the computer's Terminal a click away.

The checklist is plain functions (`linesOf`, `nextOf`, `retry` in `views/web/connect-lines.ts`) over
what the flow's calls answered: never over what a record remembers.

The sign-in stays on the computer, in a folder the computer program keeps for each CLI, apart from
the person's own use of it. The app keeps only whether it's done, and as whom. On their own machine
the CLI opens their browser itself; on a cloud computer it gives a link, and the page it opens gives
a code, which goes back to it. Grok Build signs in with a device code on both: a link, and a code to
confirm on that page; nothing goes back to it.

A plan runs only on its person's own computer, and never on one shared into a space where others'
agents work on it as them: the sign-in would be theirs to reach.

### Readying a computer

`computer.prepare` `{ computer }` gets one of the person's computers ready for plans, and says how
it is now. It checks each time; it never answers from the record:

- shared into a space where others' agents work on it as them, it fails `computer_shared`;
- asleep, it wakes (a cloud computer); a laptop that's off fails `offline`, saying so;
- its program older than the app's release (`downloads`): a cloud computer is put to sleep and woken
  again on a new VM (`computerWake.sleep`), once; a laptop is offered the release, and waited for up
  to two minutes. Still old, it goes on: `program.current` says so;
- then it asks the computer what its CLIs are now (`engineStatus`, kept on it).

```ts
const ready = await runtime.call("computer.prepare", { computer }, { actor: person });
// { computer, online: true, engines: { claude: { installed: false, … } }, program: { version, current: true } }
```

### A missing CLI

On macOS and Linux, a sign-in asked to (`install: true`) installs a CLI that isn't there yet: the
plan's official installer runs in the computer's home, then the sign-in starts. The person never
types it: the flow asks for it whenever the check says the CLI is missing. Done, the answer says
whether the CLI is there now (`installed`), so an installer that failed shows as one. On Windows the
installer can't run here: the flow shows the command, and the computer's Terminal.

From code, `install: true` asks for the same on the first call; later calls poll as any sign-in's:

```ts
let step = await runtime.call("computer.engine.login", {
  computer,
  engine: "claude",
  install: true,
}, { actor: person });
while (step.state === "running") {
  step = await runtime.call("computer.engine.login", { computer, engine: "claude" }, {
    actor: person,
  });
}
```

What runs is the app's own command for the plan (`curl -fsSL https://claude.ai/install.sh | bash`,
`npm i -g @openai/codex`, Antigravity's and Grok Build's scripts), never one the caller gives.
Cursor's is `npm install --prefix "$ENGINE_HOME" @cursor/sdk@1.5.0`: the program says where its
folder is (`ENGINE_HOME`). Its sign-in is Cursor's: a link to sign in on Cursor's page, and nothing
to paste back. It keeps a user API key Cursor makes for it (90 days), in that folder.

### A test, on the plan

`llm.test` `{ model }` makes one short call on a model the person's own plan pays for (a provider
tagged `paid: "subscription"`), to show it answers there. The flow tests a plan on the first model
the app's tiers run on it, as `modelChoice.harnesses` lists it once it shows the plan connected:
listed since its sign-in, by the models the plan said it runs. It takes one model, never a list, so
nothing falls to another; its words are fixed; a model the app pays for is refused (`invalid`). A
failure keeps its code: at its limit (`engine_limit`) the plan is still connected, and the flow says
so.

## Your AI

The accounts page (`/accounts`) is Your AI: the sections other front ends add first, then the
accounts it shows itself ("Other accounts"), then the person's own API keys. Computers' front end
adds two sections:

- **Your plans** (`accountSections.plans`, with `plans: true`: the accounts that pay for models,
  such as ChatGPT, are among the plans, not cards of their own). One card per plan the app uses:
  where it runs now and its backup ("Running on MacBook (online), with Cloud computer ready as
  backup"), its limit, and one action: Connect, Fix or Sign out. With the app's tiers, the plans are
  theirs to list (the `planList` resource: `{ query }`, `modelChoice.harnesses`): those a tier runs
  on, and those the person has connected, Cursor's too when its list runs none of the tiers' models
  (tested on the first model it lists). Without, every plan the app has shows. Either way in the
  plans' order: there's no order to set.
- **Your computers:** each one's state, the plans it runs, its month (the `computer.cost` View, in
  `month` mode), and its Terminal. A card a cloud computer serves says its hour (`cost`), and "In
  the cloud" its price (`price`).

`computer.plans.welcome` is a step for chat's `welcome` resource: "Which AI plans do you have?",
then the same flow.

```ts
welcome: {
  plans: { title: "Which AI plans do you have?", view: "computer.plans.welcome", order: 15 },
}
```

### Signing out

`computer.engine.logout` (Sign out on that computer, in the plan card's menu on Your AI) runs the
CLI's own sign-out on that computer, in the folder the program keeps for it: `claude auth logout`,
`codex logout`, `grok logout`, and Cursor's runner's `logout`. Their sign-ins are kept there, so
when that fails the folder goes instead. The person's own sign-in (`~/.claude`, `~/.codex`) is never
touched. Antigravity has no sign-out of its own here (its sign-in may be in the system's keyring):
signing it out fails (`unsupported`), saying to sign out in Antigravity on that computer. A cloud
computer wakes to sign out; a laptop must be on.

```ts
await runtime.call("computer.engine.logout", { computer, engine: "claude" }, { actor: person });
```

A cloud computer signed in to a plan isn't shared into a space where others' agents work on it as
them (they answer to whoever they work for, outside a Personal space). `computer.share` and
`computer.move` refuse it (`plan_signed_in`), and the page says to sign out of it first, with a link
to the plans. Keeping the yes to oneself there (`answers: "owner"`) isn't sharing it with others'
agents, so it may go.

A person's own computer is theirs to share, signed in or not. Sharing it, the page says what it
means: the space's agents run on it as them, and can read everything they can there, their own
sign-ins included (Claude Code, Codex, SSH keys). Either way, a computer shared with others' agents
never runs anyone's plan, and its plans can't sign in there.

## Which computer a call runs on

A plan's call runs on the person's computers signed in to it, in one order (`servingOrder`): online
first, then one the app keeps (a cloud computer, which wakes), then the rest; the session's computer
first among its own. So a laptop that's off doesn't come before an asleep cloud computer. Your AI's
cards say which serves a plan now, and which is its backup, by the same order.

## A plan at its limit

A call that fails because the plan reached its limit keeps when, on that computer (its
`engines.<engine>.limited`); the next call there that answers clears it. Meanwhile the model list
moves on, and Your AI says since when.

## What a cloud computer keeps

A cloud computer serves each wake on a new VM, and only its disk lasts. So its work (its terminal,
jobs, the plans' CLIs and its browser) runs in a home on the disk: `HOME` is `<disk>/home`, npm's
global prefix is under it (`NPM_CONFIG_PREFIX=<disk>/home/.npm-global`), and the folders both put
programs in come first on the `PATH`. A CLI installed there, by Sign in or from its terminal, is
there on its next wake, signed in as it was. A person's own computer keeps their own home.

Its program is the pool VM's. A free pool VM takes the app's newer release as a laptop does, when
the app offers it (`offerUpdate` in the pool's `ready`): it updates itself and ends, for its service
to start it again. So a computer woken on it runs the app's release; one awake on an older program
across an update is restarted by `computer.prepare` before a plan is set up there.

## What runs where

One step of a turn is one call. The computer program keeps a session per conversation in the CLI. A
tool call ends the step while the CLI waits; the turn runs the tool, and the next step gives the CLI
its answer and goes on with the same answer. The next turn goes on in the same session with only
what's new, as long as what it was given is still what the conversation says. Otherwise (edited,
summarized, other instructions or tools) a fresh session is given the whole history: the
conversation is the truth, a session only saves time.

A step whose stream breaks (the app redeployed, the network) comes back to the same answer, from
where the step began.

The computer program speaks the Agent Client Protocol to the CLIs: Antigravity speaks it itself, the
program's own adapters speak it for Claude Code, Codex and Grok Build, and Cursor's runner speaks it
for Cursor's SDK. None of them is shipped with the program: people install the CLI they use, or Sign
in installs it.

## Permissions: one approval system

An agent on a plan asks its person only through the app. A tool that needs a yes (a desk's
`approve`) puts a question on a card in the conversation, as on any model, and the turn waits: the
model reads "Waiting for Ana's yes to run this on her computer: …". The CLI never asks anything
itself. The computer program starts each one with settings that allow the agent's tools (its MCP
server, `pairz`) by the server's name, and keep the CLI's own tools off:

| CLI         | The agent's tools, without asking                                 | Its own tools                         |
| ----------- | ----------------------------------------------------------------- | ------------------------------------- |
| Claude Code | `--allowedTools mcp__pairz`                                       | `--tools ""`                          |
| Codex       | `default_tools_approval_mode = "approve"` on the server           | off by its features and model catalog |
| Antigravity | a hook that approves `mcp_pairz_*` (`auto_approve`)               | a hook that denies every other tool   |
| Grok Build  | `--always-approve`, with nothing but the agent's tools to approve | `--tools search_tool,use_tool`        |
| Cursor      | its SDK runs tool calls without asking                            | `tools: ["mcp"]`                      |

Antigravity's hooks are `PreToolUse` hooks in its home's `~/.gemini/config/hooks.json`
([its hooks](https://antigravity.google/docs/hooks)), not on Windows, where the shell that runs a
hook isn't documented. Over ACP it loads no permission rules from its settings, allow, ask or deny
(open bugs [#1966](https://github.com/google-antigravity/antigravity-cli/issues/1966),
[#1781](https://github.com/google-antigravity/antigravity-cli/issues/1781),
[#1785](https://github.com/google-antigravity/antigravity-cli/issues/1785)). Its settings still say
the same (`"allow": ["mcp(pairz/*)"]`, `command(*)` and the rest denied), for when it does.

What a CLI asks anyway is answered by whose tool it is, never by what it says the tool does. One
named as the agent's, with its server, in the CLI's own field is allowed: Claude Code's `tool_name`
`mcp__pairz__terminal`; Antigravity's `name`, exactly `mcp_pairz_<tool>` for one of the session's
tools, of kind `other` or none. Never by a title: Antigravity titles its own command with the
command line, so a command titled "Run mcp_pairz_terminal" is refused too. Anything else is refused,
and never silently:

- The model is told, where the CLI takes words with a refusal (Claude Code, Codex's older
  approvals), that the computer's AI app blocked it and nobody can approve it.
- The answer says it to the person, in the same words, once per tool and step: "Antigravity, the AI
  app on this computer, blocked "rm -rf ~", one of its own tools: they're off there, and nobody can
  approve them. The agent's own tools still work." The model reads it after, so it doesn't wait for
  a yes that can't come.
- The app counts it (`pairz.engine.refused`, by engine) and logs it, as the computer does, with the
  request as the CLI sent it (what looks like a secret redacted, at most 2 KB), so a change in how a
  CLI asks shows.

`node scripts/engines-check.ts` checks each CLI live before a release
([CONTRIBUTING.md](../../CONTRIBUTING.md#releasing)).

## Waking a computer

A cloud computer sleeps when it isn't used, and a plan's call wakes it. The computers plugin asks
the app that keeps it, through the `computerWake` resource:

```ts
resources: {
  computerWake: {
    wake: "cloud.wake", // wakes one: { computer }
    touch: "cloud.touch", // told of every use: { computer }
    estimate: "cloud.estimate", // how long a wake takes now: { seconds, slower? }
    prices: "cloudComputer.sizes", // what they cost (see below)
  },
}
```

- **It says so.** Before it waits, the call sends a `waking` chunk with the app's estimate. Chat
  shows "Waking the computer… (about 5 seconds)", or "…(about 40 seconds: it takes longer at this
  hour)" when the estimate says it's `slower`. Past that time, it says "Still waking the computer…".
  It says "the computer", not "yours": everyone in the conversation sees it.
- **It checks, after.** Once awake, the computer is asked what the plan's CLI is now
  (`computer.agents.status`), and what it says is kept. A CLI that isn't signed in any more (it
  went, or its sign-in lapsed while the computer slept) is passed over for the next computer at
  once. With none left, the model list moves on.
- **Off isn't asleep.** A person's laptop that's off isn't woken, and nothing says it's waking.
- **A running step is use.** The computer is told it's used as a step starts, every minute while it
  runs, and once more when it ends. So the app's idle check never puts it to sleep mid-step, and it
  stays warm after.

## What a plan costs

**The model.** Tiers price a typical message for the person looking, at the first model their turn
would try: in the tier's order, or their plans first where the org uses them whenever possible
(`modelChoice.offered`).

- On one of their plans, a kind of work costs them nothing (`ModelShown.plan`).
- A tier says what it comes to for them (`TierShown.yours`) where a plan of theirs answers. The
  composer then reads "Everyday · on your plans · model $0", or "Everyday · 2¢" with no plan
  connected.
- `price` stays what it costs on the app's models. The org's and a space's pages, which choose for
  others, show it.

**The computer.** A computer the app keeps is charged while it's awake. `computer.cost` (a query,
`{ computer? }`; none means a new one) says what it costs the person asking:

- an hour awake, at its size's price;
- how long it stays awake after its last use;
- its disk, a month;
- how far the org plan's credits go at that, after a month's disk (`planCredits`);
- for one of theirs, this month so far, from the usage ledger.

The app says the prices: `computerWake.prices` names a query answering `ComputerPrices` (each size's
hour, the disk's GB and its price a GB-month, `warmMinutes`). Nothing is priced in Pairz. The
`computer.cost` View says it in a line, by `hints.mode`:

| Mode    | It says                                                                                                                       |
| ------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `price` | "About 16¢ per hour of work, and it sleeps 10 minutes after. Your $5 covers about 18 hours of work, after this month's disk." |
| `cost`  | "About 16¢ per hour of work, and it sleeps 10 minutes after."                                                                 |
| `month` | "This month: 2h 40m awake · $0.43 · disk $2.00"                                                                               |

It draws nothing for a person's own machine, or where the app prices none. Your plans, on Your AI,
says "Your plan pays for the AI.", and, where the app keeps computers, "A cloud computer you use for
it is charged while it's awake."

## Known limits

- A shared computer is shared whole: agents in its spaces can read everything on it, sign-ins kept
  there included. Keep personal sign-ins on a computer you don't share.
- Antigravity can't be signed out from here: its sign-in may be in the system's keyring, beside the
  person's own use of it.
- A plan's name for a model that is neither the API's name nor it with an effort
  (`claude-opus-4-6-thinking`) isn't matched to the API's model: it runs there only where a chain
  names it on the plan (`gemini-plan/claude-opus-4-6-thinking`).
- A model a plan names only with its effort (Antigravity's `gemini-4-hydrogen-high`) runs there only
  for a chain entry that sets an effort it has.
- A computer program older than 1.0.0-rc.68 says no list: its plans go by their `serves` maps
  (Antigravity by Google's API names, which it doesn't run) until it updates.
- Cursor's table is kept by hand: a model Cursor names its own way, with no line yet, runs on Cursor
  only where a chain names it on the plan (`cursor-plan/<name>`), as its own model.
- The picker offers a maker's models only where the app can reach the maker by some key (declared,
  or keyable with `modelKeys`): an app with neither reaches a model only its plans run by naming it
  on a plan (`grok-plan/grok-4.7`).
- "Your Claude" goes by the person's list where their plan said one, else by its map: a model the
  map serves that their plan doesn't include shows as theirs until their computer says its list.
- Cursor's status asks Cursor's servers for its models, for up to 10 s.
- With one plan, a tier's checker can run on the same maker's models as its builder: plans come
  first, whatever the vendor.
- A plan at its limit is tried first on each call until it resets: it fails in seconds.
- Plans run at their CLI's own effort, whatever the chain says, but for a model a plan names with
  its effort.
- Cursor's SDK has no way to ask the program anything: a Cursor team whose admins limit which MCP
  tools run without approval could hold the agent's tools for a yes nobody here can give.
- Grok Build approves every call it makes (`--always-approve`): it reaches only the agent's tools,
  and a call that offers it tools of its own fails at once.
- Grok Build reaches an agent's tools through its own search: a tool call takes it a few more model
  turns. Its built-in skills stay in its prompt. Grok keeps a copy of each session at xAI.
- A computer program older than 1.0.0-rc.66 has no Grok Build or Cursor: Sign in says it doesn't
  know them until it updates.
- Cursor's own prompt stays underneath the agent's instructions, which go on top of it as a rule.
- A call on Cursor takes about 15,000 input tokens of the person's plan, its own prompt included.
- Cursor needs Node 22.13 or later on the computer: cloud computers have it; on a laptop without it,
  Cursor can't run.
- What each agent's use of Cursor costs isn't available: only its tokens.
- Installing Cursor's SDK by hand means into the program's folder for it: Sign in does it.
- On a laptop, a CLI installed where the program doesn't look (npm's prefix under a version manager,
  not on the program's `PATH`) isn't found: the page then shows the command to run by hand.
- A computer program older than 1.0.0-rc.65 neither installs a CLI nor signs one out. The connect
  flow updates the program first (`computer.prepare`); a computer that can't be brought to the app's
  program is used as it is.
- A computer shared with others' agents doesn't run plans: Your AI shows such a plan as not
  connected, and Connect sets it up on another computer, or a cloud one.
- The flow connects a plan's first way in: ChatGPT through Codex isn't offered beside ChatGPT on the
  server.
- The flow signs a plan in on the person's best computer: a second one, a backup, is one they've
  signed in on before.
- A test of a model the plan doesn't include shows as a failure, in the provider's words.
- On Windows a plan's CLI is installed from the computer's Terminal: the flow shows its command.
- "On this computer" needs one line in its terminal, once: the program's download isn't signed yet.
- A cloud computer awake on an older program when a plan is set up there is restarted: the jobs it
  keeps start again; others stop.
- ChatGPT on the server doesn't show its limit on its card.
- With tiers, the cards follow the app's tiers, not tiers an org saved of its own.
- The estimate takes a plan as it last said: a plan at its limit still shows $0.
- A wake's time is an estimate. Past it, the notice says "Still waking…".
- A tool run on the server for longer than a cloud computer stays warm lets it sleep between steps:
  the next step starts a fresh session, given the whole conversation.
- A CLI removed while its computer is awake still shows as signed in until the computer is asked
  again.
- "This month" is the calendar month in UTC. The disk shows at its monthly price, at the app's disk
  size now.
- "Covers about N hours" counts the plan's credits, not what's left of them.
