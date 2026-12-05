/** The platform's resolver (Deno, Node and Bun all have `node:dns`), for the private-address guard. */
import type { Resolve } from "../../webtools/contract.ts";

export const resolve: Resolve = async (host) => {
  const { lookup } = await import("node:dns/promises");
  return (await lookup(host, { all: true })).map((a) => a.address);
};
