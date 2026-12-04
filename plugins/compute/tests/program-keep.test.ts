/**
 * Jobs that serve and jobs that are kept: a job keeps the port it says it
 * serves, and says the ports it listens on (where this machine's tools tell);
 * a kept job is listed on the computer's disk and started again when the
 * computer starts, and when it ends on its own (later each time), until
 * whose it is stops it. A running job is kept later too (publishing it).
 */
import { assert, assertEquals } from "@std/assert";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import process from "node:process";
import { runtime, test } from "../../../testing/mod.ts";
import { type Job, type JobsLogs, type Scope, WORK } from "../computers/shared/workloads.ts";
import { setup, until } from "./program-setup.ts";

const scope: Scope = { space: "s", folder: "alpha", who: "agent:a" };
const kept = (root: string) =>
  JSON.parse(readFileSync(join(root, ".computer", "jobs.json"), "utf8")) as unknown[];

// bash's `sleep` and `exit`; PowerShell's jobs are program-powershell.test.ts's.
test({
  name: "a kept job is listed on the computer's disk and starts again with it, until it's stopped",
  ignore: process.platform === "win32",
  fn: () =>
    setup(async ({ work, computer, start, root }) => {
      const server = await work<Job>(WORK.jobsStart, {
        scope,
        command: "sleep 30",
        name: "server",
        port: 3000,
        keep: true,
      });
      assertEquals([server.port, server.keep], [3000, true]);
      const plain = await work<Job>(WORK.jobsStart, { scope, command: "sleep 30" });
      assertEquals([plain.port, plain.keep], [undefined, undefined]);
      const entry = {
        folder: "alpha",
        who: "agent:a",
        name: "server",
        command: "sleep 30",
        port: 3000,
      };
      assertEquals(kept(root), [entry]);

      // The computer stops (its jobs with it): the list stays; started again, so is its job.
      await computer.stop();
      assertEquals(kept(root), [entry]);
      await (await start()).ready;
      const again = await work<Job[]>(WORK.jobsList, { scope, all: true });
      assertEquals(again.map((job) => [job.name, job.running, job.port, job.keep]), [
        ["server", true, 3000, true],
      ]);
      assertEquals(kept(root), [entry]);

      // Stopped by whose it is, it's kept no more.
      await work<Job>(WORK.jobsStop, { scope, id: again[0].id });
      assertEquals(kept(root), []);
      const bad = await work<{ error: { code: string } }>(WORK.jobsStart, {
        scope,
        command: "sleep 1",
        port: 0,
      });
      assertEquals(bad.error.code, "invalid");
    }),
});

test("a job running a server says the port it listens on, where this machine can tell", async () => {
  await setup(async ({ work }) => {
    // A tiny server on a free port, saying which, run by this runtime.
    await work(WORK.filesWrite, {
      scope,
      path: "server.mjs",
      content: 'import { createServer } from "node:http";\n' +
        "const server = createServer((_, res) => res.end('ok'));\n" +
        "server.listen(0, '127.0.0.1', () => console.log(`port ${server.address().port}`));\n",
    });
    const program = JSON.stringify(process.execPath);
    const command = runtime === "deno"
      ? `${program} run -A server.mjs`
      : runtime === "bun"
      ? `${program} server.mjs`
      : `${program} server.mjs`;
    const job = await work<Job>(WORK.jobsStart, {
      scope,
      command: process.platform === "win32" ? `& ${command}` : command,
      name: "web",
    });
    let port = 0;
    await until(
      async () => {
        const logs = await work<JobsLogs>(WORK.jobsLogs, { scope, id: job.id });
        port = Number(/port (\d+)/.exec(logs.stdout)?.[1] ?? 0);
        return port > 0;
      },
      "it listened",
      20_000,
    );
    // The tools are slow on some machines, and may fail now and then: wait for the port to be
    // found, and skip only when no tool ever answered.
    let listed: Job | undefined;
    let tooled = false;
    try {
      await until(
        async () => {
          [listed] = await work<Job[]>(WORK.jobsList, { scope });
          tooled ||= listed?.ports !== undefined;
          return listed?.ports?.includes(port) ?? false;
        },
        "its port was found",
        20_000,
      );
    } catch (error) {
      // No tool here to tell (no ss, lsof or netstat): it says nothing, rather than none.
      if (tooled) throw error;
      return console.log("  (no tool to find ports: skipped)");
    }
    assertEquals(listed?.ports, [port]);
    await until(
      async () => {
        const logs = await work<JobsLogs>(WORK.jobsLogs, { scope, id: job.id });
        return logs.job.ports?.includes(port) ?? false;
      },
      "its logs say its port",
      20_000,
    );
    const logs = await work<JobsLogs>(WORK.jobsLogs, { scope, id: job.id });
    assertEquals(logs.job.ports, [port]);
    // Stopped, it listens on nothing, and says no ports.
    const stopped = await work<Job>(WORK.jobsStop, { scope, id: job.id });
    assert(!stopped.running);
    const [after] = await work<Job[]>(WORK.jobsList, { scope });
    assertEquals(after.ports, undefined);
  });
});

// bash's `echo`, `sleep` and `$NAME`.
test({
  name: "a job runs with the environment it's given; a kept one starts again with it",
  ignore: process.platform === "win32",
  fn: () =>
    setup(async ({ work, computer, start, root }) => {
      const env = { SPACE_URL: "https://api.test", SPACE_KEY: "s3cret" };
      const told = await work<Job>(WORK.jobsStart, {
        scope,
        command: 'echo "$SPACE_URL $SPACE_KEY"; sleep 30',
        name: "server",
        keep: true,
        env,
      });
      const said = async (id: string) =>
        (await work<JobsLogs>(WORK.jobsLogs, { scope, id })).stdout.trim();
      await until(async () => await said(told.id) === "https://api.test s3cret", "it has them");
      // Kept with it, on the computer's disk (readable only by its user).
      assertEquals((kept(root)[0] as { env?: unknown }).env, env);

      // Started again, it has them again.
      await computer.stop();
      await (await start()).ready;
      const [again] = await work<Job[]>(WORK.jobsList, { scope, all: true });
      await until(async () => await said(again.id) === "https://api.test s3cret", "again");
      await work<Job>(WORK.jobsStop, { scope, id: again.id });

      // A name a shell can't take is refused.
      const bad = await work<{ error: { code: string; message: string } }>(WORK.jobsStart, {
        scope,
        command: "true",
        env: { "no good": "1" },
      });
      assertEquals(bad.error.code, "invalid");
    }),
});

test({
  name: "a shell starts with the environment it's given",
  ignore: process.platform === "win32",
  fn: () =>
    setup(async ({ work }) => {
      const shellScope: Scope = { space: "s", folder: "alpha", who: "agent:shell" };
      const ran = await work<{ stdout: string }>(WORK.terminal, {
        scope: shellScope,
        stdin: 'echo "$SPACE_URL"',
        env: { SPACE_URL: "https://api.test" },
      });
      assertEquals(ran.stdout.trim(), "https://api.test");
    }),
});

test({
  name:
    "a kept job that ends on its own starts again, later each time, as the same job, until it's stopped",
  ignore: process.platform === "win32",
  fn: () =>
    setup(async ({ work, root }) => {
      const quick = await work<Job>(WORK.jobsStart, {
        scope,
        command: "echo up; exit 3",
        name: "flaky",
        keep: true,
      });
      const logs = () => work<JobsLogs>(WORK.jobsLogs, { scope, id: quick.id });
      // Started again (and again), the same job: its id, its place in the list, its output.
      await until(async () => ((await logs()).job.restarts ?? 0) >= 2, "it started again, twice");
      const seen = await logs();
      assertEquals([seen.job.id, seen.job.keep, seen.job.name], [quick.id, true, "flaky"]);
      assert(seen.stdout.split("up").length > 2, seen.stdout);
      assertEquals(kept(root).length, 1);
      // Stopped while it waits to start again: it doesn't, and it's kept no more.
      await work<Job>(WORK.jobsStop, { scope, id: quick.id });
      assertEquals(kept(root), []);
      const restarts = (await logs()).job.restarts;
      await new Promise((resolve) => setTimeout(resolve, 300));
      assertEquals((await logs()).job.restarts, restarts);
      assertEquals((await logs()).job.keep, undefined);
    }, { jobRestart: { first: 20, most: 80, steady: 5_000 } }),
});

test({
  name: "a running job is kept later (as publishing does), and no longer; whose it isn't, refused",
  ignore: process.platform === "win32",
  fn: () =>
    setup(async ({ work, root }) => {
      const server = await work<Job>(WORK.jobsStart, { scope, command: "sleep 30", port: 3000 });
      assertEquals(kept(root).length, 0);
      const keeping = await work<Job>(WORK.jobsKeep, { scope, id: server.id, keep: true });
      assertEquals([keeping.keep, keeping.running], [true, true]);
      assertEquals(kept(root), [{
        folder: "alpha",
        who: "agent:a",
        name: server.id,
        command: "sleep 30",
        port: 3000,
      }]);
      const theirs = await work<{ error: { code: string } }>(WORK.jobsKeep, {
        scope: { ...scope, who: "agent:b" },
        id: server.id,
        keep: true,
      });
      assertEquals(theirs.error.code, "not_found");
      const unkept = await work<Job>(WORK.jobsKeep, { scope, id: server.id, keep: false });
      assertEquals([unkept.keep, unkept.running], [undefined, true]);
      assertEquals(kept(root), []);
      await work<Job>(WORK.jobsStop, { scope, id: server.id });
    }),
});
