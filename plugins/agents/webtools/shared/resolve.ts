/** The platform's resolver (Deno, Node and Bun all have `node:dns`). Server code only. */
import type { Resolve } from "../contract.ts";

export const platform: Resolve = async (host) => {
  const { lookup } = await import("node:dns/promises");
  return (await lookup(host, { all: true })).map((a) => a.address);
};
