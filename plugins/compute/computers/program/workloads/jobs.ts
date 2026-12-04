/**
 * Background jobs (sandbox-lite's process table): a command that outlives
 * the work that started it, in its own process group, with the last 256 KiB
 * of each stream kept. Jobs are whose started them in a space's folder: an
 * agent sees and stops only its own (its person's panel lists them all).
 *
 * A job may say the port it serves (for previews); listed or read, a running
 * one says the ports its process tree listens on now (ports.ts). A job that's
 * kept (`keep`, when it starts or later: a server, a published app) is
 * written to the computer's list of kept jobs (`kept`: `.computer/jobs.json`
 * under its root), and started again when the computer starts (a cloud
 * computer's wake): the list is what was running when it stopped. One that
 * ends on its own is started again, as the same job: after a second, then
 * twice as long each time it ends again, up to a minute (`restart`); once
 * it's stayed up a minute, a second again. Stopped by whose it is, it
 * leaves the list.
 *
 * A job runs with the environment variables it's given (`env`: its space's,
 * and its caller's) over the computer's own; a kept job's are kept with it
 * (the list is readable only by the computer's user), so it starts again
 * with them.
 */
import { type ChildProcess, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { chmod, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import type {
  Job,
  JobsKeepInput,
  JobsListInput,
  JobsLogs,
  JobsLogsInput,
  JobsStartInput,
  JobsStopInput,
  JobsWaited,
  JobsWaitInput,
  Scope,
} from "../../shared/workloads.ts";
import { WAIT_MS } from "../../shared/workloads.ts";
import { fail } from "./answer.ts";
import { portsOf } from "./ports.ts";
import { checkScope, type Spaces } from "./spaces.ts";
import { childEnv, exitCode, givenEnv, OWN, signalGroup } from "./processes.ts";
import { commandArgs, newlines, type Shell } from "./shell.ts";

const KEPT = 256 * 1024;
/** Finished jobs kept per who and space, newest first. */
const FINISHED = 100;

/** A job the computer keeps running, as its list has it. */
export type KeptJob = {
  folder: string;
  who: string;
  name: string;
  command: string;
  port?: number;
  env?: Record<string, string>;
};

type Entry = {
  job: Job;
  folder: string;
  /** Where it runs, and what it's given over the computer's environment: to start it again. */
  cwd: string;
  env?: Record<string, string>;
  child?: ChildProcess;
  stdout: string;
  stderr: string;
  /** Output was dropped (beyond what's kept). */
  dropped: boolean;
  /** When its run ends. */
  exited: Promise<void>;
  /** Its place in the list of kept jobs, while it's there. */
  kept?: KeptJob;
  /** A kept job's next start, while it waits for it; and how long the one after waits. */
  restart?: ReturnType<typeof setTimeout>;
  delay: number;
};

export type JobsOptions = {
  /** How long a job gets to stop after SIGTERM. */
  stopGraceMs?: number;
  /** Where the list of kept jobs is (none: jobs aren't kept). */
  kept?: string;
  /** Where what goes wrong with kept jobs is said. */
  log?: (line: string) => void;
  /** What every job's environment has over the person's (a cloud computer's home: homeEnv). */
  env?: Record<string, string>;
  /**
   * How a kept job that ends on its own is started again (ms): `first`
   * after its first end, twice as long each time after, up to `most`; up
   * `steady` long, it's back to `first`.
   */
  restart?: { first?: number; most?: number; steady?: number };
};

/** A port, as a job says it serves one. */
const isPort = (value: unknown): value is number =>
  Number.isInteger(value) && (value as number) > 0 && (value as number) < 65536;

/** A kept job's environment variables, as its list has them (names to text), if any. */
function envOf(env: unknown): Record<string, string> | undefined {
  if (!env || typeof env !== "object" || Array.isArray(env)) return undefined;
  const entries = Object.entries(env).filter((e): e is [string, string] =>
    typeof e[1] === "string"
  );
  return entries.length ? Object.fromEntries(entries) : undefined;
}

/** The list of kept jobs at `path`, as far as it's readable: none when it isn't there. */
async function readKept(path: string): Promise<KeptJob[]> {
  let list: unknown;
  try {
    list = JSON.parse(await readFile(path, "utf8"));
  } catch (error) {
    if ((error as { code?: string })?.code === "ENOENT") return [];
    throw error;
  }
  if (!Array.isArray(list)) return [];
  return list.flatMap((kept) =>
    typeof kept?.folder === "string" && typeof kept.who === "string" &&
      typeof kept.name === "string" && typeof kept.command === "string"
      ? [{
        folder: kept.folder,
        who: kept.who,
        name: kept.name,
        command: kept.command,
        ...(isPort(kept.port) ? { port: kept.port } : {}),
        ...(envOf(kept.env) ? { env: envOf(kept.env) } : {}),
      }]
      : []
  );
}

/** Writes the list of kept jobs whole (a temporary file renamed over it), readable only by its user. */
async function writeKept(path: string, list: KeptJob[]) {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  const temporary = `${path}.${randomBytes(4).toString("hex")}.tmp`;
  try {
    await writeFile(temporary, JSON.stringify(list, null, 2) + "\n", { mode: 0o600, flag: "wx" });
    await chmod(temporary, 0o600);
    await rename(temporary, path);
  } catch (error) {
    await rm(temporary, { force: true }).catch(() => {});
    throw error;
  }
}

/** The jobs of every space on this computer, each a command in its `shell`. */
export function createJobs(spaces: Spaces, shell: Shell, options: JobsOptions = {}) {
  const entries = new Map<string, Entry>();
  const stopGraceMs = options.stopGraceMs ?? 3000;
  const log = options.log ?? (() => {});
  /** The jobs kept, in the order they started. */
  const keeping = new Set<KeptJob>();
  const first = options.restart?.first ?? 1000;
  const most = options.restart?.most ?? 60_000;
  const steady = options.restart?.steady ?? 60_000;
  let saved: Promise<void> = Promise.resolve();
  let closed = false;

  /** Writes the list of kept jobs as it is now, after what was written before. */
  function save(): Promise<void> {
    const path = options.kept;
    if (!path) return saved;
    const list = [...keeping];
    saved = saved.then(() => writeKept(path, list)).catch((error) =>
      log(`couldn't keep the list of jobs: ${error instanceof Error ? error.message : error}`)
    );
    return saved;
  }

  /** A job of this scope's who, in its folder: another's isn't there to them. */
  function mine(scope: JobsStopInput["scope"], id: unknown): Entry {
    const { folder, who } = checkScope(scope);
    const entry = typeof id === "string" ? entries.get(id) : undefined;
    if (!entry || entry.folder !== folder || entry.job.who !== who) {
      fail(`No job ${String(id)}`, "not_found");
    }
    return entry;
  }

  /** Finished jobs beyond the most kept go, oldest first. */
  function prune(folder: string, who: string) {
    const done = [...entries.values()].filter((e) =>
      e.folder === folder && e.job.who === who && !e.job.running && !e.kept
    );
    for (const entry of done.slice(0, Math.max(0, done.length - FINISHED))) {
      entries.delete(entry.job.id);
    }
  }

  function keep(entry: Entry, stream: "stdout" | "stderr", text: string) {
    const combined = entry[stream] + text;
    if (combined.length > KEPT) entry.dropped = true;
    entry[stream] = combined.slice(-KEPT);
  }

  /** Jobs as they are now: those running, with the ports they listen on (when that's found). */
  async function withPorts(list: Entry[]): Promise<Job[]> {
    const running = list.flatMap((e) => e.job.running && e.child?.pid ? [e.child.pid] : []);
    const ports = running.length ? await portsOf(running) : undefined;
    return list.map((e) => {
      const found = e.job.running && e.child?.pid ? ports?.get(e.child.pid) : undefined;
      return found ? { ...e.job, ports: found } : e.job;
    });
  }

  /** A kept job's place in the list, as it is. */
  const keptOf = (entry: Entry): KeptJob => ({
    folder: entry.folder,
    who: entry.job.who,
    name: entry.job.name,
    command: entry.job.command,
    ...(entry.job.port !== undefined ? { port: entry.job.port } : {}),
    ...(entry.env && Object.keys(entry.env).length ? { env: entry.env } : {}),
  });

  /** It's no longer kept: out of the list, and not started again. */
  function unkeep(entry: Entry) {
    clearTimeout(entry.restart);
    entry.restart = undefined;
    if (!entry.kept) return;
    keeping.delete(entry.kept);
    entry.kept = undefined;
    const { keep: _keep, ...job } = entry.job;
    entry.job = job;
    void save();
  }

  /** A kept job ended on its own, after running `ran` ms: it starts again in a while. */
  function again(entry: Entry, ran: number) {
    if (ran >= steady) entry.delay = first;
    const wait = entry.delay;
    entry.delay = Math.min(entry.delay * 2, most);
    log(`"${entry.job.name}" ended (${entry.job.exitCode}): starting it again in ${wait} ms`);
    entry.restart = setTimeout(() => {
      entry.restart = undefined;
      if (closed || !entry.kept) return;
      entry.job = { ...entry.job, restarts: (entry.job.restarts ?? 0) + 1 };
      run(entry);
    }, wait);
  }

  /** Runs the job's command (again), as a process of its own. */
  function run(entry: Entry) {
    const child = spawn(shell.path, commandArgs(shell, entry.job.command), {
      cwd: entry.cwd,
      env: childEnv({ ...options.env, ...entry.env }),
      stdio: ["ignore", "pipe", "pipe"],
      // Its own process group (see processes.ts), so stopping it reaches everything it starts.
      ...OWN,
    });
    const started = Date.now();
    const { endedAt: _ended, stopped: _stopped, ...job } = entry.job;
    entry.child = child;
    entry.job = {
      ...job,
      pid: child.pid ?? null,
      running: true,
      exitCode: null,
      startedAt: new Date(started).toISOString(),
    };
    for (const stream of ["stdout", "stderr"] as const) {
      const lines = newlines(shell);
      child[stream]!.setEncoding("utf8");
      child[stream]!.on("data", (text: string) => keep(entry, stream, lines.text(text)));
      child[stream]!.on("end", () => keep(entry, stream, lines.end()));
      child[stream]!.on("error", () => {});
    }
    entry.exited = new Promise<void>((resolve) => {
      let done = false;
      const end = (code: number) => {
        if (done) return;
        done = true;
        entry.job = {
          ...entry.job,
          running: false,
          exitCode: code,
          endedAt: new Date().toISOString(),
        };
        // While the computer runs, a kept job stopped leaves the list, and one that ended on its
        // own starts again; the computer stopping keeps it as it is.
        if (entry.kept && !closed) {
          if (entry.job.stopped) unkeep(entry);
          else again(entry, Date.now() - started);
        }
        prune(entry.folder, entry.job.who);
        resolve();
      };
      child.on("error", (error) => {
        keep(entry, "stderr", `${error.message}\n`);
        end(127);
      });
      // What it left running holds the pipes open: it goes with it.
      child.on("exit", () => signalGroup(child.pid, "SIGKILL"));
      child.on("close", (code, signal) => end(exitCode(code, signal)));
    });
  }

  /** Keeps it: in the list, and started again when it ends. */
  async function keepIt(entry: Entry, kept?: KeptJob) {
    entry.kept = kept ?? keptOf(entry);
    entry.job = { ...entry.job, keep: true };
    keeping.add(entry.kept);
    await save();
  }

  /** Starts a job in a space's folder; `kept` when it's in the list of kept jobs. */
  async function launch(scope: Scope, input: JobsStartInput, kept?: KeptJob): Promise<Job> {
    if (closed) fail("The computer is stopping", "stopping");
    const { folder: name, who } = checkScope(scope);
    if (typeof input.command !== "string" || !input.command.trim()) fail("command is required");
    if (input.port !== undefined && !isPort(input.port)) fail("port must be from 1 to 65535");
    if (input.keep !== undefined && typeof input.keep !== "boolean") fail("keep is true or false");
    const env = givenEnv(input.env);
    const id = `job-${randomBytes(6).toString("hex")}`;
    const entry: Entry = {
      job: {
        id,
        who,
        name: typeof input.name === "string" && input.name ? input.name : id,
        command: input.command,
        pid: null,
        running: true,
        exitCode: null,
        startedAt: new Date().toISOString(),
        ...(input.port !== undefined ? { port: input.port } : {}),
      },
      folder: name,
      cwd: await spaces.folder(scope),
      ...(env && Object.keys(env).length ? { env } : {}),
      stdout: "",
      stderr: "",
      dropped: false,
      exited: Promise.resolve(),
      delay: first,
    };
    run(entry);
    entries.set(id, entry);
    if (input.keep) await keepIt(entry, kept);
    return entry.job;
  }

  return {
    start: (input: JobsStartInput): Promise<Job> => launch(input.scope, input),

    /** Starts again the jobs the computer keeps, as its list has them (it's starting). */
    async resume() {
      if (!options.kept) return;
      let list: KeptJob[];
      try {
        list = await readKept(options.kept);
      } catch (error) {
        return log(
          `couldn't read the list of jobs: ${error instanceof Error ? error.message : error}`,
        );
      }
      for (const kept of list) {
        // Only the folder and who matter to a job: its space is its folder's.
        const scope = { space: kept.folder, folder: kept.folder, who: kept.who };
        await launch(scope, { scope, ...kept, keep: true }, kept).catch((error) =>
          log(
            `couldn't start "${kept.name}" again: ${
              error instanceof Error ? error.message : error
            }`,
          )
        );
      }
      // What couldn't start leaves the list.
      await save();
    },

    async list(input: JobsListInput): Promise<Job[]> {
      const { folder, who } = checkScope(input.scope);
      return await withPorts(
        [...entries.values()].filter((e) =>
          e.folder === folder && (input.all === true || e.job.who === who)
        ),
      );
    },

    async logs(input: JobsLogsInput): Promise<JobsLogs> {
      const entry = mine(input.scope, input.id);
      const tail = typeof input.tail === "number" && input.tail >= 0 ? input.tail : undefined;
      const cut = (text: string) => tail === undefined ? text : tail === 0 ? "" : text.slice(-tail);
      const stdout = cut(entry.stdout);
      const stderr = cut(entry.stderr);
      const [job] = await withPorts([entry]);
      return {
        job,
        stdout,
        stderr,
        truncated: entry.dropped || stdout.length < entry.stdout.length ||
          stderr.length < entry.stderr.length,
      };
    },

    /**
     * Answers once a job ends (with the end of what it wrote), or after `ms` with it still
     * running: who waits on a job asks again, rather than looking at it again and again.
     */
    async wait(input: JobsWaitInput, signal?: AbortSignal): Promise<JobsWaited> {
      const entry = mine(input.scope, input.id);
      const ms = typeof input.ms === "number" && input.ms >= 0
        ? Math.min(input.ms, WAIT_MS)
        : WAIT_MS;
      if (entry.job.running && ms > 0) {
        let timer: ReturnType<typeof setTimeout> | undefined;
        let quit: (() => void) | undefined;
        await Promise.race([
          entry.exited,
          new Promise<void>((resolve) => (timer = setTimeout(resolve, ms))),
          // Its caller gone (the call cut short), it answers at once.
          new Promise<void>((resolve) => {
            quit = () => resolve();
            signal?.addEventListener("abort", quit, { once: true });
          }),
        ]).finally(() => {
          clearTimeout(timer);
          if (quit) signal?.removeEventListener("abort", quit);
        });
      }
      if (entry.job.running) return { job: entry.job };
      const tail = typeof input.tail === "number" && input.tail >= 0 ? input.tail : 2_000;
      const end = (text: string) => tail === 0 ? "" : text.slice(-tail);
      return { job: entry.job, stdout: end(entry.stdout), stderr: end(entry.stderr) };
    },

    /**
     * Keeps a job of whose's (`keep`), or no longer: one that ended is started
     * again now. Answers the job.
     */
    async keep(input: JobsKeepInput): Promise<Job> {
      const entry = mine(input.scope, input.id);
      if (typeof input.keep !== "boolean") fail("keep is true or false");
      if (!input.keep) {
        unkeep(entry);
        await saved;
        return entry.job;
      }
      if (closed) fail("The computer is stopping", "stopping");
      if (!entry.kept) await keepIt(entry);
      if (!entry.job.running && !entry.restart) run(entry);
      return entry.job;
    },

    /** SIGTERM to its group, then SIGKILL after the grace; answers once it's ended (and unkept). */
    async stop(input: JobsStopInput): Promise<Job> {
      const entry = mine(input.scope, input.id);
      if (!entry.job.running) {
        // A kept job waiting to start again doesn't.
        unkeep(entry);
        await saved;
        return entry.job;
      }
      // Ended by this, not on its own: who waits on it hears so.
      entry.job = { ...entry.job, stopped: true };
      signalGroup(entry.child?.pid, "SIGTERM");
      const timer = setTimeout(() => signalGroup(entry.child?.pid, "SIGKILL"), stopGraceMs);
      await entry.exited;
      clearTimeout(timer);
      await saved;
      return entry.job;
    },

    /** Every job stops (the computer is stopping); the list of kept jobs stays as it is. */
    async stopAll() {
      closed = true;
      await Promise.all([...entries.values()].map(async (entry) => {
        clearTimeout(entry.restart);
        if (!entry.job.running) return;
        signalGroup(entry.child?.pid, "SIGTERM");
        const timer = setTimeout(() => signalGroup(entry.child?.pid, "SIGKILL"), 1000);
        await entry.exited;
        clearTimeout(timer);
      }));
      await saved;
    },
  };
}
