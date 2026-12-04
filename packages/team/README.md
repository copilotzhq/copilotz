# @pairz/team

Agents people make, and the models an org's agents think with, for
[Pairz](https://github.com/pairzhq/pairz): two plugins beside its `chat`, whose agents are the app's
own, in its code.

```sh
npm install @pairz/team pairz          # Node 24+, Bun
deno add jsr:@pairz/team jsr:@pairz/pairz
```

It goes with Pairz at the same version (they're released together): `@pairz/team@x.y.z` with
`pairz@x.y.z`.

```ts
import { team, tiers } from "@pairz/team";

const runtime = await createRuntime({
  store,
  plugins: [models, chat, ...access, team, tiers, app],
});
```

```ts
// In the browser, beside the web shell's and spaces' front ends:
import { teamWeb, tiersWeb } from "@pairz/team/web";
```

| Import                 | What it has                                                                   |
| ---------------------- | ----------------------------------------------------------------------------- |
| `@pairz/team`          | `team`, `tiers`                                                               |
| `@pairz/team/web`      | `teamWeb` (an agent's page, making one, adding one to a space), `tiersWeb`    |
| `@pairz/team/contract` | their shapes (`AgentDoc`, `ModelPick`, `Tier`, `Shown`…), for plugins on them |

- **`team`**: agents people make where they belong (a space), with their instructions, tools and
  model, added to other spaces by those who've met them, changed only by who manage the space they
  belong to; removed, one leaves every space it worked in. Its collection is `agent`; chat asks it
  what an agent not in the app's code is (the `agentSources` resource). The org's version of one of
  the app's agents keeps only what the org changed of its tools (`{ add, remove }`), so tools the
  app gives its agents later reach it.
- **`tiers`**: which model each of the app's agents thinks with, by tier ("Everyday", "Expert"): the
  first that applies of a space's pick, the space's tier, the org's pick, the org's tier and its
  plan's (the `planTier` resource, which `@pairz/billing`'s credits fill). Its collection is
  `modelChoice`; chat asks it through the `agentModel` resource. An org puts its tiers in its own
  order (`tiers.order`), and says what members can use: all tiers, up to one, or only the default
  (`tiers.cap`). Where the app has people's plans (Claude Code, ChatGPT…), each turn's chain runs in
  the tier's order, each model on its person's plans that run it, then on credits; an org that turns
  on members' subscriptions whenever possible (`tiers.plansFirst`) has every model run on their
  plans before any on credits, then the tier's `fallbacks` on their plans only.

Its front end's words are `team.<key>`: see
[WORDS.md](https://github.com/pairzhq/pairz/blob/main/packages/team/WORDS.md).

Through 1.0.0-rc.32 these were `team` and `tiers` in `pairz/plugins/agents`, and `teamWeb` and
`tiersWeb` in `pairz/plugins/agents/web`. Their names (collections, Actions, events, Views,
resources) are the same, so an app's data stays as it is: only its imports change. See
[design/plugins.md](https://github.com/pairzhq/pairz/blob/main/design/plugins.md).
