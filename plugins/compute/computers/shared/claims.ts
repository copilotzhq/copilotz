/**
 * Where many orgs are served, the hosts and names an org claims at the
 * directory (the `directory` resource its `member` plugin gives an org's
 * runtime): a custom domain's host (`claimHost`), or a name, a host's first
 * label on every domain (`claimName`: a preview's label, a published name).
 * One app alone has none of it: nothing to claim.
 */
import type { Context } from "../../../../runtime/mod.ts";

export type Hosts = {
  claimHost?(host: string, claim?: { target?: string; preview?: string }): Promise<void>;
  releaseHost?(host: string): Promise<void>;
  claimName?(name: string, claim?: { preview?: string }): Promise<void>;
  releaseName?(name: string): Promise<void>;
  /** Whether the org may claim a name: nobody's, or its own already. */
  nameFree?(name: string): Promise<boolean>;
};

export const hostsOf = (ctx: Pick<Context, "resources">): Hosts =>
  (ctx.resources.directory ?? {}) as Hosts;

/** An error with a code, as the plugin's Actions throw them. */
export const fail = (message: string, code = "invalid"): Error & { code: string } =>
  Object.assign(new Error(message), { code });
