import assert from "node:assert/strict";
import process from "node:process";
import { envVar, legacyName, ownVariable, withLegacyNames } from "../legacy-env.ts";
import { childEnv } from "../../plugins/compute/computers/program/workloads/processes.ts";
import { test } from "../../testing/mod.ts";

/** What `fn` warns, while it runs. */
function warnings(fn: () => void): string[] {
  const said: string[] = [];
  const warn = console.warn;
  console.warn = (...args: unknown[]) => void said.push(args.join(" "));
  try {
    fn();
  } finally {
    console.warn = warn;
  }
  return said;
}

test("a PAIRZ_ variable is read first, and the COPILOTZ_ one it was is never looked at", () => {
  const said = warnings(() => {
    assert.equal(
      envVar("PAIRZ_T1", { PAIRZ_T1: "new", COPILOTZ_T1: "old" }),
      "new",
    );
  });
  assert.deepEqual(said, []);
});

test("the old COPILOTZ_ name still works, with one warning naming the new one", () => {
  const env = { COPILOTZ_T2: "old" };
  const said = warnings(() => {
    assert.equal(envVar("PAIRZ_T2", env), "old");
    assert.equal(envVar("PAIRZ_T2", env), "old");
    assert.equal(envVar("PAIRZ_T2", (name) => name === "COPILOTZ_T2" ? "read" : undefined), "read");
  });
  assert.equal(said.length, 1);
  assert.match(said[0], /COPILOTZ_T2 is now PAIRZ_T2/);
  assert.equal(envVar("PAIRZ_T3", {}), undefined);
});

test("a variable the program sets for itself falls back without a word", () => {
  const said = warnings(() => {
    assert.equal(envVar("PAIRZ_T4", { COPILOTZ_T4: "1" }, { quiet: true }), "1");
  });
  assert.deepEqual(said, []);
});

test("a service's environment carries the old name beside the new", () => {
  assert.equal(legacyName("PAIRZ_CHROMIUM"), "COPILOTZ_CHROMIUM");
  assert.deepEqual(withLegacyNames(["PATH", "PAIRZ_CHROMIUM"]), [
    "PATH",
    "PAIRZ_CHROMIUM",
    "COPILOTZ_CHROMIUM",
  ]);
});

test("work on a computer inherits neither name of the program's own variables", () => {
  assert.equal(ownVariable("COPILOTZ_POOL_TOKEN"), true);
  assert.equal(ownVariable("PAIRZ_POOL_TOKEN"), true);
  assert.equal(ownVariable("PATH"), false);
  process.env.COPILOTZ_T6 = "old";
  process.env.PAIRZ_T6 = "new";
  process.env.T6_SHOWN = "shown";
  try {
    const env = childEnv();
    assert.deepEqual([env.COPILOTZ_T6, env.PAIRZ_T6, env.T6_SHOWN], [
      undefined,
      undefined,
      "shown",
    ]);
  } finally {
    delete process.env.COPILOTZ_T6;
    delete process.env.PAIRZ_T6;
    delete process.env.T6_SHOWN;
  }
});
