/**
 * The computers plugin's settings (the `computers` resource): which work an
 * agent asks its person before doing (`approve`: running commands, starting
 * jobs, writing files), how long a connection code lasts, and where computers
 * connect (`url`: the app's address as a computer reaches it, which the
 * connect command names; `http(s)://` for the web host's socket, or a
 * `ws(s)://` socket as is). `key` seals spaces' secrets at rest (their
 * environment; see collections/env-var.ts).
 *
 * `previews`: what jobs serve, at `https://<id>-preview.<domain>/` (see
 * resources/previews.ts): the user-content domains (`pairz.dev`, never the
 * app's own: content there could set cookies the app trusts), the first
 * where new previews go, every one answering every preview; the secret the
 * links that let people in are signed with (`key`), and the app's address
 * where people sign in (`app`; its `url` when that's `http(s)`).
 *
 * `publish`: where a preview published under a name answers,
 * `https://<name>.<domain>/` on each of `domains` (`pairz.app`,
 * `copilotz.app`: the same app on all); words no name may be (`reserved`,
 * beside the usual: `www`, `api`…); and where a custom domain's CNAME
 * points (`cname`), as its page says (see shared/publish.ts).
 *
 * A domain given as a string is a list of one: `domain` (before lists) or
 * `domains`.
 */
import type { Resources } from "../../../../runtime/mod.ts";

/**
 * Work that may need a person's yes. Publishing (what a job serves, opened to
 * anyone: a name, or a preview's link) is always asked, whatever `approve`
 * says: it reaches outside the computer.
 */
export type Asked = "terminal" | "jobs" | "writes" | "publish" | "destroy";
/** What reaches beyond the computer or can't be undone: asked every time, and only once is allowed. */
export const onlyOnce = (work: string) => work === "publish" || work === "destroy";

export type PreviewsSettings = {
  /** Where previews are, the first where new ones go: `pairz.dev`. */
  domains?: string[] | string;
  /** One domain, as before lists. */
  domain?: string;
  key: string;
  app?: string;
};

export type PublishSettings = {
  /** Where a published name answers, `<name>.<domain>`, on each: `["pairz.app", "copilotz.app"]`. */
  domains: string[] | string;
  /** Names nobody may publish under, beside the usual (`www`, `api`, `admin`…). */
  reserved?: string[];
  /** Where a custom domain's CNAME points (the app's front for custom hosts), as its page says. */
  cname?: string;
};

/** Previews' settings as the plugin reads them: domains a list, lowercase. */
export type Previews = { domains: string[]; domain: string; key: string; app?: string };
/** Publishing's, read the same way. */
export type Publish = { domains: string[]; reserved: string[]; cname?: string };

export type ComputersSettings = {
  /** What an agent asks its person before doing: commands, jobs, writes (all three unless set). */
  approve?: Exclude<Asked, "publish" | "destroy">[];
  /** Seals spaces' secrets at rest (their environment): any long secret, from the app's own. */
  key?: string;
  /** How long a code to connect a computer lasts, in minutes (10 unless set). */
  codeMinutes?: number;
  /** The app's address as a computer reaches it, which the connect command names. */
  url?: string;
  /** What jobs serve, at `<label>.<domain>` on each domain (`{ domains, key, app }`). */
  previews?: PreviewsSettings;
  /** Where a published name answers, `<name>.<domain>` on each domain (`{ domains, reserved, cname }`). */
  publish?: PublishSettings;
};

/** Domains as a list (a string is one), lowercase, no dot at either end. */
const domainsOf = (...given: (string[] | string | undefined)[]): string[] => [
  ...new Set(
    given.flatMap((d) => d === undefined ? [] : Array.isArray(d) ? d : [d])
      .map((d) => String(d).trim().toLowerCase().replace(/^\.+|\.+$/g, ""))
      .filter(Boolean),
  ),
];

export const settingsOf = (
  ctx: { resources: Resources },
): {
  approve: Exclude<Asked, "publish" | "destroy">[];
  key?: string;
  codeMinutes: number;
  url?: string;
  previews?: Previews;
  publish?: Publish;
} => {
  const set = (ctx.resources.computers ?? {}) as ComputersSettings;
  // An org of a host serving many is reached under its own path (`/o/<org>`).
  const base = (ctx.resources.org as { base?: string } | undefined)?.base ?? "";
  const app = set.previews?.app ?? (/^https?:\/\//.test(set.url ?? "") ? set.url : undefined);
  const domains = domainsOf(set.previews?.domains, set.previews?.domain);
  const published = domainsOf(set.publish?.domains);
  return {
    approve: set.approve ?? ["terminal", "jobs", "writes"],
    key: set.key || undefined,
    codeMinutes: set.codeMinutes ?? 10,
    url: set.url ? set.url.replace(/\/+$/, "") + base : undefined,
    previews: domains.length && set.previews?.key
      ? {
        domains,
        domain: domains[0],
        key: set.previews.key,
        // Where the app is, under the org's own path when it's one of many.
        ...(app ? { app: app.replace(/\/+$/, "") + base } : {}),
      }
      : undefined,
    publish: published.length
      ? {
        domains: published,
        reserved: (set.publish?.reserved ?? []).map((r) => r.toLowerCase()),
        ...(set.publish?.cname ? { cname: set.publish.cname.toLowerCase() } : {}),
      }
      : undefined,
  };
};
