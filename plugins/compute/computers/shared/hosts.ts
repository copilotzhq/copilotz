/**
 * The hosts what a computer serves answers on, as plain functions: a
 * preview's label (ten random letters and digits, then `-preview`) on every
 * preview domain; a published name on every publish domain; a custom
 * domain, the host itself. And what a name may be: a DNS label of 3 to 40
 * lowercase letters, digits and hyphens (none first or last), never a
 * word kept for the app (`www`, `api`…, and the app's `reserved`), never
 * one ending `-preview` (previews' own) nor starting `xn--` (another
 * script's, spelled out).
 */
import { schemeOf } from "./preview-url.ts";

/** A preview's label. */
export const LABEL: RegExp = /^[a-z0-9]{10}-preview$/;

/** Words no name may be, whatever the app adds. */
const RESERVED = new Set([
  "account",
  "accounts",
  "admin",
  "api",
  "app",
  "apps",
  "assets",
  "auth",
  "billing",
  "cdn",
  "console",
  "copilotz",
  "dashboard",
  "dns",
  "docs",
  "domains",
  "email",
  "ftp",
  "help",
  "localhost",
  "login",
  "mail",
  "ns",
  "ns1",
  "ns2",
  "oauth",
  "pairz",
  "preview",
  "previews",
  "publish",
  "root",
  "security",
  "signin",
  "signup",
  "smtp",
  "static",
  "status",
  "support",
  "system",
  "www",
]);

/** Why `name` can't be published under, or nothing when it can. */
export function nameProblem(name: string, reserved: string[] = []): string | undefined {
  if (!/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/.test(name)) {
    return "A name is 3 to 40 lowercase letters, digits and hyphens, starting and ending " +
      "with a letter or a digit.";
  }
  if (name.endsWith("-preview") || name.startsWith("xn--")) return `"${name}" isn't a name.`;
  if (RESERVED.has(name) || reserved.includes(name)) return `"${name}" is kept for the app.`;
  return undefined;
}

/** A host as it's compared: lowercase, its port and a trailing dot gone. */
export const plainHost = (host: string): string =>
  String(host ?? "").trim().toLowerCase().replace(/:\d+$/, "").replace(/\.$/, "");

/** The first label of `host`, when the rest is one of `domains` (and only then). */
export function labelUnder(host: string, domains: string[]): string | undefined {
  const plain = plainHost(host);
  for (const domain of domains) {
    const bare = plainHost(domain);
    const label = plain.slice(0, Math.max(0, plain.length - bare.length - 1));
    if (label && !label.includes(".") && plain === `${label}.${bare}`) return label;
  }
  return undefined;
}

/** Whether `host` is a custom domain's kind of host: a name with a dot, under none of `domains`. */
export function customHost(host: string, domains: string[]): boolean {
  const plain = plainHost(host);
  return /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/
    .test(plain) &&
    !domains.some((d) => plain === plainHost(d) || plain.endsWith(`.${plainHost(d)}`));
}

/** An address on `host`: `https://<host>/`. */
export const addressOf = (host: string): string => `${schemeOf(host)}://${host}/`;

/** A published name's addresses, one on each publish domain. */
export const publishedUrls = (name: string, domains: string[]): string[] =>
  domains.map((d) => addressOf(`${name}.${d}`));
