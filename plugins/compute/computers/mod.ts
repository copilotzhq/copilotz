/**
 * Computers: people connect a machine (the computer program, run once, with
 * a one-time code) to a space, and the agents of that space's conversations
 * work on it. A computer is in its owner's Personal space, or shared into
 * others (its desks: one per space, with a folder of its own there), where
 * every member, and their agents, use it; each with their own shell, jobs
 * and browser, so they never tread on each other. Running commands, starting
 * jobs and writing files wait for a yes (once, for the conversation, for a
 * routine, or always), asked as chat asks for everything (its `ask`): of the
 * person the agent works for, or the computer's owner when they keep that to
 * themselves. The agent's turn waits for it, and goes on once it's answered,
 * the call running then. Work for platform staff on a computer that isn't
 * theirs (an actor marked `staff`) is all asked, of its owner, once at a
 * time, whatever the computer asks; and staff change nothing on it from its
 * panel, its previews included (see shared/where.ts, `staffOn`). What a job serves gets an address
 * of its own for the space's members (`computer.preview`, the `preview`
 * tool), once the app names a domain for previews (`computers: { previews }`:
 * see resources/previews.ts); published under a name (`computer.publish`, the
 * `publish` tool, which asks first), it's open to anyone at
 * `<name>.<domain>` on each of the app's publish domains (`computers:
 * { publish }`), kept running, and at custom domains of the org's own,
 * proven by a DNS TXT record (`domain.claim`, `domain.verify`: see
 * shared/domains.ts). A space's environment (variables and secrets, its
 * managers' `env.set`) is what its jobs and shells run with, and its apps
 * (see collections/env-var.ts); secrets are sealed with `computers: { key }`.
 *
 * Files cross between a chat and its space's computer: an agent saves one
 * sent in the chat into the folder (`save_file`, a write like any other) and
 * sends one from the folder into the chat (`send_file`); a person puts files
 * there from the computer's page (`PUT /computers/upload`, streamed through
 * to it: routes/upload.ts), where they may change it (`computer.upload`).
 *
 * A computer also runs its owner's plans: Claude Code, Codex, Antigravity,
 * Grok Build or Cursor (its SDK), signed in there once (`computer.prepare`
 * readies the computer: awake, on the app's release, its CLIs as they are;
 * `computer.engines`, `computer.engine.login`, out with
 * `computer.engine.logout`), so an agent's model calls for them run on their
 * plan, through the CLI, instead of on an API key (the `claude-plan`,
 * `codex-plan`, `gemini-plan`, `grok-plan` and `cursor-plan` providers, see
 * resources/engines.ts and shared/engines.ts). The CLI is only the engine:
 * the agent's instructions replace its own (on Cursor, they go on top of its
 * own, as a rule), its built-in tools are off, and the agent's tools reach
 * it from the computer program.
 * Each is a person's plan to the models plugin (`harness`), and
 * `computer.connected` (trusted code only) says which they've signed in.
 *
 * ```ts
 * plugins: [models, chat, ...access, computers],
 * resources: { agents: { assistant: { tools: ["terminal", "read_file", "web_search"] } } }
 * ```
 *
 * The computer program is `program/main.ts` (`deno task computer`). It
 * connects to the owner as a `computer` worker, which `computer.admit` lets
 * in; the plugin sends it work through `ctx.workers` (see shared/workloads.ts).
 */
import { definePlugin, failure, personOf, type Plugin } from "../../../runtime/mod.ts";
import { admitAction } from "./actions/admit.ts";
import { allowedAction } from "./actions/allowed.ts";
import { allowOriginAction } from "./actions/allow-origin.ts";
import { codeAction } from "./actions/code.ts";
import { defaultAction } from "./actions/default.ts";
import { enrollmentAction } from "./actions/enrollment.ts";
import { envSetAction, envUnsetAction, envValuesAction } from "./actions/env.ts";
import { forgetAction } from "./actions/forget.ts";
import { goneAction } from "./actions/gone.ts";
import { markAction } from "./actions/mark.ts";
import { moveAction } from "./actions/move.ts";
import {
  previewAction,
  previewsAction,
  previewVisibilityAction,
  unpreviewAction,
} from "./actions/preview.ts";
import { publishAction, publishCheckAction, unpublishAction } from "./actions/publish.ts";
import {
  domainClaimAction,
  domainListAction,
  domainRemoveAction,
  domainVerifyAction,
} from "./actions/domain.ts";
import { claimNamesAction } from "./actions/claim-names.ts";
import { provisionAction } from "./actions/provision.ts";
import { readyAction } from "./actions/ready.ts";
import { renameAction } from "./actions/rename.ts";
import { runningAction } from "./actions/running.ts";
import { scopeAction } from "./actions/scope.ts";
import { shareAction } from "./actions/share.ts";
import { unshareAction } from "./actions/unshare.ts";
import { viewAction } from "./actions/view.ts";
import { watchAction } from "./actions/watch.ts";
import { workAction } from "./actions/work.ts";
import { uploadAction } from "./actions/upload.ts";
import { computer } from "./collections/computer.ts";
import { desk } from "./collections/desk.ts";
import { enrollment } from "./collections/enrollment.ts";
import { envVar } from "./collections/env-var.ts";
import { jobWatch } from "./collections/job-watch.ts";
import { preview } from "./collections/preview.ts";
import { domain } from "./collections/domain.ts";
import { dnsOverHttps } from "./shared/domains.ts";
import { previewRoutes } from "./resources/previews.ts";
import { UPLOAD, uploadRoute } from "./routes/upload.ts";
import { tools } from "./resources/tools.ts";
import { upgradeAsksAction } from "./actions/upgrade-asks.ts";
import { contextViews } from "./views/context.ts";
import { UPDATE } from "./program/release.ts";
import { leftProcessor } from "./processors/left.ts";
import { WORK } from "./shared/workloads.ts";
import { engineAdapter } from "./adapters/engine.ts";
import { engineAction, engineCancelAction } from "./actions/engine.ts";
import { engineLoginAction, engineLogoutAction, enginesAction } from "./actions/engines.ts";
import { connectedAction } from "./actions/connected.ts";
import { prepareAction } from "./actions/prepare.ts";
import { engineCost, engineProviders } from "./resources/engines.ts";

export type { Computer } from "./collections/computer.ts";
export type { Desk } from "./collections/desk.ts";
export type { EnvVar } from "./collections/env-var.ts";
export type { Preview } from "./collections/preview.ts";
export type { Domain } from "./collections/domain.ts";
export type { ComputersSettings, PreviewsSettings, PublishSettings } from "./shared/settings.ts";
export type { CustomHostnames, DnsTxt } from "./shared/domains.ts";
export type { ComputerWake, WakeEstimate } from "./shared/wake.ts";
export type { ComputerCost, ComputerPrices } from "./shared/cost.ts";
/** Offers a computer, or a free VM of a pool, the app's release when its program is older. */
export { offerUpdate } from "./shared/update.ts";
/** Asks and yeses computers kept before chat kept every ask, kept as chat keeps them now. */
export { upgradeAsks, type Upgraded } from "./shared/upgrade.ts";

/** Collections a person reaches only their own of. */
const OWNED = new Set(["computer", "enrollment"]);
/** Its records that live in spaces. */
const PLACED = new Set(["desk", "preview", "envVar", "domain"]);

export const computers: Plugin = definePlugin({
  name: "computers",
  requires: ["chat", "spaces"],
  collections: { computer, desk, enrollment, preview, domain, envVar, jobWatch },
  workers: {
    computer: {
      admit: "computer.admit",
      ready: "computer.ready",
      gone: "computer.gone",
      // The work it serves, and a newer release when the app has one (the program updates itself).
      workloads: [...Object.values(WORK), UPDATE],
    },
  },
  actions: {
    "computer.code": codeAction,
    "computer.admit": admitAction,
    "computer.ready": readyAction,
    "computer.gone": goneAction,
    "computer.rename": renameAction,
    "computer.forget": forgetAction,
    "computer.share": shareAction,
    "computer.unshare": unshareAction,
    "computer.default": defaultAction,
    "computer.move": moveAction,
    "computer.allowOrigin": allowOriginAction,
    "computer.work": workAction,
    "computer.watch": watchAction,
    "computer.upload": uploadAction,
    // A space's environment: its managers' (env.values: the system's, an app's deploy).
    "env.set": envSetAction,
    "env.unset": envUnsetAction,
    "env.values": envValuesAction,
    "computer.view": viewAction,
    "computer.preview": previewAction,
    "computer.previews": previewsAction,
    "computer.unpreview": unpreviewAction,
    "computer.preview.visibility": previewVisibilityAction,
    // A preview published under a name, and the org's own domains for it.
    "computer.publish": publishAction,
    "computer.unpublish": unpublishAction,
    "computer.publish.check": publishCheckAction,
    "domain.claim": domainClaimAction,
    "domain.verify": domainVerifyAction,
    "domain.remove": domainRemoveAction,
    "domain.list": domainListAction,
    // Previews' labels and names claimed at the directory as names (on every domain), once.
    "computer.claimNames": claimNamesAction,
    // For other plugins' code (apps): where a space's work goes, and whether an agent may.
    "computer.scope": scopeAction,
    "computer.allowed": allowedAction,
    // Computers the app makes (cloud computers): the system's.
    "computer.provision": provisionAction,
    "computer.enrollment": enrollmentAction,
    "computer.running": runningAction,
    "computer.mark": markAction,
    // Asks and yeses kept the old way, kept as chat keeps them (code's, on a deploy).
    "computer.upgradeAsks": upgradeAsksAction,
    // Agents' model calls on their person's plan, through its CLI on a computer of theirs.
    "computer.engine": engineAction,
    "computer.engine.cancel": engineCancelAction,
    "computer.engines": enginesAction,
    "computer.engine.login": engineLoginAction,
    "computer.engine.logout": engineLogoutAction,
    // Which of a person's plans are signed in on their computers, for model lists (trusted code).
    "computer.connected": connectedAction,
    "computer.prepare": prepareAction,
  },
  // A model call on a plan's CLI (the providers below name it); custom domains' TXT records.
  adapters: { llm: { engine: engineAdapter }, dns: { doh: dnsOverHttps() } },
  processors: { "computers.left": leftProcessor },
  // Asks and yeses kept the old way are kept as chat keeps them, and previews' labels claimed as
  // names, once, as a deploy first starts.
  schedules: {
    "computer.upgradeAsks": { once: true, call: "computer.upgradeAsks", input: {}, retries: 5 },
    "computer.claimNames": { once: true, call: "computer.claimNames", input: {}, retries: 5 },
  },
  // Agents with computer tools know, each turn, whose computer they work on and what waits for a yes.
  views: contextViews,
  // What jobs serve, at addresses of their own, once the app says where (`previews`).
  routes: { ...previewRoutes, [UPLOAD]: uploadRoute },
  resources: {
    tools,
    computers: {},
    context: { computer: { place: "turn" } },
    // A space's members see its computers (their desks there), as they see its conversations.
    shared: {
      desk: {},
      preview: { field: "space" },
      domain: { field: "space" },
      envVar: { field: "space" },
    },
    // A computer's uses (a cloud computer's time, its disk) by its name, as its desks say it.
    usageNames: {
      computer: { tag: "tags.computer", collection: "desk", key: "computer", field: "name" },
    },
    // People's plans, through their CLIs on their own computers: `claude-plan/…`, `codex-plan/…`.
    provider: engineProviders,
    cost: engineCost,
    connectedPlans: { computers: { action: "computer.connected" } },
  },
  // Each person reaches their own computers and codes. None of the plugin's records is written
  // directly from outside: which computer a desk or a preview is on is its Actions' to check.
  guard: (actor, { collection, access, direct }) => {
    if (direct && access === "write" && (OWNED.has(collection) || PLACED.has(collection))) {
      throw failure("forbidden", "Computers, and what's on them, change through their Actions.", {
        public: true,
      });
    }
    if (!OWNED.has(collection)) return undefined;
    const person = personOf(actor);
    return person ? { owner: person } : { owner: { $in: [] } };
  },
});

export default computers;
