/**
 * The page's ticket for a connection: `POST <base>/connect`, which trades
 * the cookie the runtime keeps for a one-time ticket, and says whom it's for.
 * Asked as the page opens and again whenever its connection needs a new one
 * (`host.tsx`). What keeps it from one for now it waits out, asking again
 * soon, then up to 5 s apart, and at once when the browser is back online:
 * the network gone (a fetch that fails), or the server busy or restarting
 * (5xx, 429, 408). Without this, one such moment failed what the page was
 * showing until it was reloaded.
 */
import { backoff, pause } from "../../runtime/client.ts";
import { say } from "./host-words.ts";
import type { Who } from "./host.tsx";

/** What the runtime answered, or the error it said. */
export async function answered<T>(
  response: Response,
  what: "couldntComeIn" | "couldntConnect",
): Promise<T> {
  if (!response.ok) {
    const said = await response.json().catch(() => null) as { error?: string } | null;
    throw new Error(said?.error ?? `${say(what)}: ${response.statusText}`);
  }
  return await response.json() as T;
}

/** Answers that say to ask again later: the server busy, restarting, or slow to answer. */
const busy = (status: number) => status >= 500 || status === 429 || status === 408;

/**
 * A ticket for one connection from the app at `base` (`""` for this
 * origin's root), or nothing when the browser is nobody (401).
 */
export async function ticketFrom(
  base: string,
  send: typeof fetch = globalThis.fetch.bind(globalThis),
): Promise<{ ticket: string; actor: Who } | undefined> {
  for (let tries = 0;; tries++) {
    const response = await send(`${base}/connect`, { method: "POST" }).catch(() => undefined);
    if (response?.status === 401) return undefined;
    if (response && !busy(response.status)) return await answered(response, "couldntConnect");
    await response?.body?.cancel().catch(() => {});
    await pause(backoff(tries));
  }
}
