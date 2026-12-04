/**
 * What older browsers lack and the web host and the widget call: imported
 * first by both (host.tsx, widget.tsx), so a page works where these are
 * missing. `Promise.withResolvers` (Chrome 119, Safari 17.4, Firefox 121)
 * and `AbortSignal.any` (Chrome 116, Safari 17.4, Firefox 124); servers have
 * both. Installed only where missing, and only these two: see
 * tests/polyfills.test.ts. Imported for its effects alone, so the npm
 * package's `sideEffects` names it (scripts/npm/build.ts): a bundler keeps it.
 */
type Resolvers<T> = {
  promise: Promise<T>;
  resolve: (value: T | PromiseLike<T>) => void;
  reject: (reason?: unknown) => void;
};

const promises = Promise as unknown as { withResolvers?: <T>() => Resolvers<T> };
if (typeof promises.withResolvers !== "function") {
  promises.withResolvers = <T>(): Resolvers<T> => {
    let resolve!: Resolvers<T>["resolve"];
    let reject!: Resolvers<T>["reject"];
    const promise = new Promise<T>((yes, no) => {
      resolve = yes;
      reject = no;
    });
    return { promise, resolve, reject };
  };
}

const signals = (typeof AbortSignal === "undefined" ? undefined : AbortSignal) as unknown as
  | { any?: (all: AbortSignal[]) => AbortSignal }
  | undefined;
if (signals && typeof signals.any !== "function") {
  signals.any = (all: AbortSignal[]): AbortSignal => {
    const controller = new AbortController();
    for (const signal of all) {
      if (signal.aborted) {
        controller.abort(signal.reason);
        break;
      }
      signal.addEventListener("abort", () => controller.abort(signal.reason), { once: true });
    }
    return controller.signal;
  };
}
