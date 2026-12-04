/**
 * What a request to a preview's host reaches (see resources/previews.ts):
 * which preview the host answers for, and what a visitor gets while it
 * can't be served yet.
 *
 * - **Hosts:** a preview's label on any preview domain; a published name on
 *   any publish domain (a label of a preview's shape is never a name, so
 *   one domain can be both); a custom domain, once verified.
 * - **Waiting:** a page that reloads itself for a browser opening it (a
 *   navigation), else a 503 with `Retry-After`: the computer waking ("Waking
 *   up <name>…"), its server not answering yet ("Starting <name>…"); and at
 *   once, the computer off and nothing to wake it (a person's own machine:
 *   "offline").
 */
import type { Runtime } from "../../../../runtime/mod.ts";
import type { Domain } from "../collections/domain.ts";
import type { Preview } from "../collections/preview.ts";
import { LABEL, labelUnder, plainHost } from "./hosts.ts";
import type { Previews, Publish } from "./settings.ts";

/** The preview a host answers for, and whether the host is its own (its label's), not a name's. */
export type Reached = { preview: Preview; own: boolean };

/** The preview `host` answers for, if any (its computer still in its space). */
export async function previewAt(
  runtime: Pick<Runtime, "query">,
  settings: { previews?: Previews; publish?: Publish },
  host: string,
): Promise<Reached | null> {
  const ask = (query: string, params: Record<string, string>) =>
    runtime.query<Preview | null>(query, params).catch(() => null);
  const label = settings.previews ? labelUnder(host, settings.previews.domains) : undefined;
  if (label && LABEL.test(label)) {
    const preview = await ask("preview.label", { label });
    return preview ? { preview, own: true } : null;
  }
  const name = settings.publish ? labelUnder(host, settings.publish.domains) : undefined;
  if (name && !LABEL.test(name)) {
    const preview = await ask("preview.named", { name });
    return preview?.name ? { preview, own: false } : null;
  }
  const domain = await runtime.query<Domain | null>("domain.host", { host: plainHost(host) })
    .catch(() => null);
  const preview = domain ? await ask("preview.named", { name: domain.name }) : null;
  return preview?.name ? { preview, own: false } : null;
}

/** Why a visitor waits, or can't get in now. */
export type Waiting = "waking" | "starting" | "offline" | "failed";

/** How long until a page waiting for it reloads, and a client asks again (seconds). */
const AGAIN: Record<Waiting, number> = { waking: 5, starting: 3, offline: 30, failed: 30 };

const escape = (text: string) =>
  text.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!,
  );

/** What each says: its title, and a line under it. */
const said = (why: Waiting, name: string, detail?: string): [string, string] =>
  ({
    waking: [`Waking up ${name}…`, "Its computer was asleep. This page opens it in a moment."],
    starting: [`Starting ${name}…`, "Its server isn't answering yet. This page tries again."],
    offline: [
      `${name} is offline`,
      "The computer that serves it is off. It's back once its owner turns it on.",
    ],
    failed: [`${name} couldn't wake`, detail ?? "Try again in a little while."],
  } as Record<Waiting, [string, string]>)[why];

/** Whether a browser is opening it (a page, not what a page fetches). */
export const navigating = (request: Request): boolean =>
  (request.method === "GET" || request.method === "HEAD") &&
  (request.headers.get("sec-fetch-mode") === "navigate" ||
    (request.headers.get("accept") ?? "").includes("text/html"));

/** What a visitor gets while waiting: a page that reloads itself, or a 503 to ask again. */
export function waiting(request: Request, why: Waiting, name: string, detail?: string): Response {
  const seconds = AGAIN[why];
  const [title, line] = said(why, name, detail);
  const headers = { "cache-control": "no-store", "retry-after": String(seconds) };
  if (!navigating(request)) {
    return new Response(`${title} ${line}`, {
      status: 503,
      headers: { ...headers, "content-type": "text/plain; charset=utf-8" },
    });
  }
  const page = `<!doctype html><html lang="en"><meta charset="utf-8">` +
    `<meta name="viewport" content="width=device-width, initial-scale=1">` +
    `<meta http-equiv="refresh" content="${seconds}"><title>${escape(title)}</title>` +
    // The browser's own colours, light or dark: it's on the preview's host, with no theme there.
    `<style>:root{color-scheme:light dark}body{margin:0;min-height:100vh;display:grid;` +
    `place-items:center;font:16px/1.5 system-ui,sans-serif}main{max-width:28rem;` +
    `padding:24px;text-align:center}h1{font-size:20px;margin:0 0 8px}p{margin:0;` +
    `opacity:.7}</style>` +
    `<main><h1>${escape(title)}</h1><p>${escape(line)}</p></main></html>`;
  return new Response(request.method === "HEAD" ? null : page, {
    status: 503,
    headers: { ...headers, "content-type": "text/html; charset=utf-8" },
  });
}
