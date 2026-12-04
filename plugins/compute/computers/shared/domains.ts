/**
 * Custom domains (see collections/domain.ts): a host of the org's own that
 * answers for a published name. Claimed, it's given a token; a DNS TXT
 * record `_pairz.<host>` saying it proves the host is the org's, and from
 * then on it's served: claimed at the directory where many orgs are served,
 * and given to the app's TLS.
 *
 * - **DNS** is asked through the `dns` adapter (`DnsTxt`: the TXT records
 *   at a name). The plugin's own, `doh`, asks DNS over HTTPS (Cloudflare's
 *   resolver, with `ctx.fetch`); an app or a test gives its own.
 * - **TLS** is the app's (a certificate for the host, on its front): a
 *   `customHostnames` resource (`CustomHostnames`: Cloudflare for SaaS's
 *   custom hostnames, say) is told when a host is verified (`add`, again on
 *   each verify: it answers the one it has) and when it goes (`remove`).
 *   Without one, the app serves the host as it comes.
 */
import { type Context, ownHost } from "../../../../runtime/mod.ts";
import type { Domain } from "../collections/domain.ts";
import type { Preview } from "../collections/preview.ts";
import { fail, hostsOf } from "./claims.ts";
import { customHost, plainHost } from "./hosts.ts";
import { settingsOf } from "./settings.ts";

/** The TXT records at a DNS name, each as one string (its parts joined). */
export type DnsTxt = { txt(name: string, fetch?: typeof globalThis.fetch): Promise<string[]> };

/** The app's TLS for custom hosts: told when one is verified, and when it goes. */
export type CustomHostnames = {
  /** It's the app's now: serve it (ask for its certificate). Its state, if it says one (`pending`, `active`). */
  add(host: string): Promise<{ status?: string } | void>;
  remove(host: string): Promise<void>;
};

/** Where the TXT record that proves a host is: `_pairz.<host>`. */
export const recordName = (host: string): string => `_pairz.${host}`;

const DOH = "https://cloudflare-dns.com/dns-query";

/** A TXT record's data as DNS over HTTPS gives it (`"part" "part"`), as one string. */
const joined = (data: string): string => {
  const parts = data.match(/"((?:[^"\\]|\\.)*)"/g);
  return parts ? parts.map((p) => p.slice(1, -1).replace(/\\(.)/g, "$1")).join("") : data;
};

/** TXT records over DNS over HTTPS (its JSON API), at `url`: Cloudflare's unless given. */
export function dnsOverHttps(url = DOH): DnsTxt {
  return {
    async txt(name, fetcher = fetch) {
      const response = await fetcher(`${url}?name=${encodeURIComponent(name)}&type=TXT`, {
        headers: { accept: "application/dns-json" },
      });
      if (!response.ok) throw new Error(`DNS answered HTTP ${response.status}`);
      const said = await response.json() as { Answer?: { type: number; data: string }[] };
      return (said.Answer ?? []).filter((a) => a.type === 16).map((a) => joined(a.data));
    },
  };
}

const dnsOf = (ctx: Context) => {
  const adapter = Object.values(ctx.adapters.dns ?? {}).at(-1) as DnsTxt | undefined;
  if (!adapter) throw fail("This app has no way to ask DNS (a dns adapter).");
  return adapter;
};

const tlsOf = (ctx: Pick<Context, "resources">) =>
  ctx.resources.customHostnames as CustomHostnames | undefined;

/** A new token: what the TXT record says. */
const newToken = () =>
  `pairz-${
    Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0"))
      .join("")
  }`;

/**
 * Claims `host` for the name `preview` is published under: what its TXT
 * record must say. Claimed already for that name, the same; for another,
 * refused.
 */
export async function claimDomain(
  ctx: Context,
  preview: Preview,
  given: string,
  by: string,
): Promise<Domain> {
  if (!preview.name) throw fail("Publish it under a name first: a domain answers for a name.");
  const host = plainHost(given);
  const settings = settingsOf(ctx);
  const theirs = [...settings.previews?.domains ?? [], ...settings.publish?.domains ?? []];
  if (!customHost(host, theirs) || ownHost(ctx.resources.hosts, host)) {
    throw fail(`${given} can't be a custom domain: give a host of yours, as shop.example.com.`);
  }
  const domains = ctx.as().db.collection<Domain>("domain");
  const had = await domains.findOne({ _id: host });
  if (had) {
    if (had.name === preview.name) return had;
    throw fail(`${host} answers for ${had.name} already: remove it there first.`, "conflict");
  }
  const made: Domain = {
    _id: host,
    name: preview.name,
    space: preview.space,
    token: newToken(),
    by,
    at: new Date().toISOString(),
  };
  await domains.insertOne(made);
  return made;
}

/**
 * Looks for the TXT record that proves `domain` is the org's: found, it's
 * verified (claimed at the directory, given to the app's TLS); else as it
 * was. `found` says which.
 */
export async function verifyDomain(
  ctx: Context,
  domain: Domain,
  preview: Preview,
): Promise<{ domain: Domain; found: boolean }> {
  const records = await dnsOf(ctx).txt(recordName(domain._id), ctx.fetch).catch((error) => {
    throw fail(`Couldn't ask DNS: ${error instanceof Error ? error.message : error}`, "failed");
  });
  if (!records.some((r) => r.trim() === domain.token)) return { domain, found: false };
  // The directory refuses a host another org has.
  await hostsOf(ctx).claimHost?.(domain._id, { preview: preview._id });
  const said = await tlsOf(ctx)?.add(domain._id);
  const verified: Domain = {
    ...domain,
    verified: domain.verified ?? new Date().toISOString(),
    ...(said?.status ? { certificate: said.status } : {}),
  };
  await ctx.as().db.collection<Domain>("domain").updateOne({ _id: domain._id }, {
    $set: {
      verified: verified.verified!,
      ...(said?.status ? { certificate: said.status } : {}),
    },
  });
  return { domain: verified, found: true };
}

/** Takes a domain away: no longer served, nor the org's. */
export async function removeDomain(ctx: Context, host: string): Promise<void> {
  const domains = ctx.as().db.collection<Domain>("domain");
  const found = await domains.findOne({ _id: host });
  if (!found) return;
  if (found.verified) {
    await tlsOf(ctx)?.remove(host);
    await hostsOf(ctx).releaseHost?.(host);
  }
  await domains.deleteOne({ _id: host });
}
