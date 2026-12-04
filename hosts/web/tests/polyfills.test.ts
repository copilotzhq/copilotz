/**
 * An older browser's globals: without `Promise.withResolvers` and
 * `AbortSignal.any`, the web host's polyfills put them back, and they behave
 * as the platform's do. The host and the widget import them before anything.
 */
import { assert, assertEquals } from "@std/assert";
import { readFileSync } from "node:fs";
import { test } from "../../../testing/mod.ts";

type Globals = { withResolvers?: unknown; any?: unknown };

test("older browsers get Promise.withResolvers and AbortSignal.any from the web host", async () => {
  const promises = Promise as unknown as Globals;
  const signals = AbortSignal as unknown as Globals;
  const native = { withResolvers: promises.withResolvers, any: signals.any };
  delete promises.withResolvers;
  delete signals.any;
  try {
    await import(`../polyfills.ts?older=${Date.now()}`);
    const { promise, resolve } = Promise.withResolvers<number>();
    resolve(42);
    assertEquals(await promise, 42);
    const a = new AbortController();
    const b = new AbortController();
    const either = AbortSignal.any([a.signal, b.signal]);
    assertEquals(either.aborted, false);
    b.abort("why");
    assertEquals([either.aborted, either.reason], [true, "why"]);
    const done = new AbortController();
    done.abort("before");
    assertEquals(AbortSignal.any([done.signal]).reason, "before");
  } finally {
    promises.withResolvers = native.withResolvers;
    signals.any = native.any;
  }
});

test("the host and the widget import the polyfills before anything else", () => {
  for (const file of ["host.tsx", "widget.tsx"]) {
    const text = readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
    const first = text.split(/\r?\n/).find((line) => line.startsWith("import "));
    assert(first === 'import "./polyfills.ts";', `${file} starts with ${first}`);
  }
});
