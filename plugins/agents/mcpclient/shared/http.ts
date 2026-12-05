/**
 * Every request to an address a person gave: https only, never a private or
 * internal address (webtools' guard), redirects checked one by one (and only
 * followed for a GET), within a timeout. Responses are read up to a cap.
 */
import { type Context, failure } from "../../../../runtime/mod.ts";
import { allowed } from "../../webtools/contract.ts";
import { resolve } from "./resolve.ts";
import type { Settings } from "./settings.ts";

const LOOPBACK = ["localhost", "127.0.0.1", "[::1]"];

export async function reachable(url: URL, settings: Settings): Promise<void> {
  if (url.username || url.password) {
    throw failure("invalid", "An address can't carry a user name or password", { public: true });
  }
  if (settings.loopback && LOOPBACK.includes(url.hostname)) {
    if (url.protocol === "http:" || url.protocol === "https:") return;
  }
  if (url.protocol !== "https:") {
    throw failure("invalid", `${url.origin} isn't https`, { public: true });
  }
  await allowed(url, resolve);
}

export function guarded(ctx: Context, settings: Settings): typeof globalThis.fetch {
  return async (input, init = {}) => {
    let url = new URL(input instanceof Request ? input.url : String(input));
    const signals = [AbortSignal.timeout(settings.timeout), ctx.signal, init.signal];
    const signal = AbortSignal.any(signals.filter((s): s is AbortSignal => !!s));
    for (let hop = 0; hop < 4; hop++) {
      await reachable(url, settings);
      const response = await ctx.fetch(url.toString(), { ...init, signal, redirect: "manual" });
      if (response.status < 300 || response.status >= 400) return response;
      await response.body?.cancel();
      const to = response.headers.get("location");
      // A redirected POST, or one carrying a credential, goes nowhere else.
      const carries = new Headers(init.headers).has("authorization");
      if (!to || carries || (init.method ?? "GET") !== "GET") {
        throw failure("unreachable", `${url.host} answered with a redirect`, { public: true });
      }
      url = new URL(to, url);
    }
    throw failure("unreachable", `${url.host} redirects too many times`, { public: true });
  };
}

/** A response's text, refused past `max` bytes. */
export async function textOf(response: Response, max: number): Promise<string> {
  let text = "";
  for await (const part of parts(response, max)) text += part;
  return text;
}

/** A response's text as it comes, refused past `max` bytes. */
export async function* parts(response: Response, max: number): AsyncGenerator<string> {
  const reader = response.body?.getReader();
  if (!reader) return;
  const decoder = new TextDecoder();
  let bytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return;
      bytes += value.byteLength;
      if (bytes > max) throw failure("too_large", "The server's response is too large");
      yield decoder.decode(value, { stream: true });
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
}
