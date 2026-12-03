/**
 * The computer program moving off the names it had before 1.0 (Copilotz's),
 * on its first start as 1.0 or later: an update starts it again as the new
 * version, where the old one was, and it goes on as the same computer, with
 * no new code.
 *
 * - **Its state** (its id and secret at each app), from `~/.config/copilotz`
 *   (`%LOCALAPPDATA%\Copilotz` on Windows) to `~/.config/computer`
 *   (`%LOCALAPPDATA%\Computer`), unless `PAIRZ_COMPUTER_STATE` puts it
 *   elsewhere.
 * - **The folder spaces go in**, `~/Copilotz`, to `~/Computer`, when that's
 *   free (else everything stays where it is: the state names each app's
 *   folder whole), and each app's folder in the state with it.
 * - **In each app's folder**, and a cloud computer's disk, `.copilotz` (its
 *   engines, browsers' profiles, jobs, uploads) to `.computer`
 *   (`moveDotFolder`, as a computer starts).
 * - **The program**, from `~/.copilotz/bin` (`%LOCALAPPDATA%\Copilotz\bin`)
 *   to `~/.computer/bin` (`…\Computer\bin`), with the PATH its installer
 *   set.
 * - **What keeps it running**: the service under the old names
 *   (`com.copilotz.computer`, `copilotz-computer.service`, the task
 *   `Copilotz computer`) goes once the one under the new names is installed
 *   and started. When this process is the old service's, removing it ends
 *   this process: the new one, started already, finishes what's left.
 * - **macOS's logs**, `~/Library/Logs/Copilotz`, to `…/Computer`.
 *
 * Each step is skipped once done, so a start cut short is finished by the
 * next. Remove in 2.0.
 *
 * (scripts/rename-to-pairz.ts leaves this file as it is: it names the old
 * names on purpose.)
 */
import { execFile } from "node:child_process";
import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, sep } from "node:path";
import process from "node:process";
import { envVar } from "../../../../runtime/legacy-env.ts";
import {
  installedPath,
  installService,
  type Service,
  serviceInstalled,
  type ServiceNames,
  serviceOf,
  uninstallService,
} from "./service.ts";
import { defaultRoot, ownFolder, type Place, updateState } from "./state.ts";
import { copyProgram } from "./update.ts";

/** The names it had. */
const BEFORE = "copilotz";
const SERVICE_BEFORE: ServiceNames = {
  label: "com.copilotz.computer",
  unit: "copilotz-computer.service",
  task: "Copilotz computer",
  logs: "Copilotz",
};

type Where = Required<Place>;

const folderBefore = ({ home, platform, env }: Where) =>
  platform === "win32"
    ? join(env.LOCALAPPDATA || join(home, "AppData", "Local"), "Copilotz")
    : join(env.XDG_CONFIG_HOME || join(home, ".config"), BEFORE);
/** Where the program was kept: its folder, and it. */
const programBefore = (where: Where) => {
  const folder = where.platform === "win32" ? folderBefore(where) : join(where.home, `.${BEFORE}`);
  return {
    folder,
    program: join(folder, "bin", where.platform === "win32" ? "computer.exe" : "computer"),
  };
};

const exists = (path: string) => stat(path).then(() => true, () => false);

/** Renames `from` to `to` when `from` is there and `to` isn't; whether it did. */
async function moved(from: string, to: string): Promise<boolean> {
  if (!await exists(from) || await exists(to)) return false;
  await mkdir(dirname(to), { recursive: true });
  return await rename(from, to).then(() => true, () => false);
}

/** Moves a computer's `.copilotz`, under its folder (or its disk), to `.computer`. */
export async function moveDotFolder(root: string): Promise<void> {
  await moved(join(root, `.${BEFORE}`), join(root, ".computer"));
}

/** How services are installed and removed: the platform's, unless a test's. */
export type Services = {
  installed(service: Service): Promise<boolean>;
  install(service: Service): Promise<void>;
  uninstall(service: Service): Promise<boolean>;
  /** Runs a command (Windows' PATH); fails with what it said. */
  run(command: string[]): Promise<void>;
};

const run = ([command, ...args]: string[]) =>
  new Promise<void>((resolve, reject) =>
    execFile(command, args, { windowsHide: true }, (error) => error ? reject(error) : resolve())
  );

export type Moving = Place & {
  /** The program running, built (undefined from source: it can't install itself). */
  program?: string;
  /** Whether to move what keeps it running too (`run` and `install` do). */
  service?: boolean;
  log?: (line: string) => void;
  services?: Services;
};

/** Moves what an older program left under the names before 1.0 (see above). */
export async function moveFromBefore(options: Moving = {}): Promise<void> {
  const where: Where = {
    home: options.home ?? homedir(),
    platform: options.platform ?? process.platform,
    env: options.env ?? process.env,
  };
  const { home, platform, env } = where;
  const say = options.log ?? (() => {});
  const services: Services = options.services ?? {
    installed: serviceInstalled,
    install: installService,
    uninstall: uninstallService,
    run,
  };

  // Its state, where it's kept by default.
  const statePath = envVar("PAIRZ_COMPUTER_STATE", env, { quiet: true }) ??
    join(ownFolder(where), "computer.json");
  const stateBefore = join(folderBefore(where), "computer.json");
  if (!envVar("PAIRZ_COMPUTER_STATE", env, { quiet: true })) {
    await mkdir(dirname(statePath), { recursive: true, mode: 0o700 });
    if (await moved(stateBefore, statePath)) say(`moved its state to ${statePath}`);
  }

  // The folder spaces go in, and each app's folder in the state with it.
  const rootBefore = join(home, "Copilotz");
  const root = defaultRoot(home);
  if (await moved(rootBefore, root)) {
    say(`moved ${rootBefore} to ${root}`);
    if (await exists(statePath)) {
      await updateState(statePath, (state) => ({
        ...state!,
        connections: state!.connections.map((c) =>
          c.root === rootBefore || c.root.startsWith(rootBefore + sep)
            ? { ...c, root: root + c.root.slice(rootBefore.length) }
            : c
        ),
      }));
    }
  }

  if (platform === "darwin") {
    await moved(
      join(home, "Library", "Logs", SERVICE_BEFORE.logs),
      join(home, "Library", "Logs", "Computer"),
    );
  }

  // The program and what keeps it running.
  const before = programBefore(where);
  const program = installedPath(where);
  const oldService = serviceOf({
    program: before.program,
    platform,
    env,
    home,
    names: SERVICE_BEFORE,
  });
  const kept = await exists(before.program);
  // A scheduled task has no file to find: one may be there while its program is.
  const serviced = platform === "win32" ? kept : await services.installed(oldService);
  if (kept || serviced) {
    if (!await exists(program)) {
      // Run from source, it can't put itself there: the next start of the program will.
      if (!options.program) return;
      await copyProgram(options.program, program);
      say(`moved the program to ${program}`);
    }
    await pathMoved(where, before.folder, dirname(program), services);
    if (serviced) {
      // The service moves as it runs (or is installed again), not under another command.
      if (!options.service) return;
      const service = serviceOf({ program, platform, env, home });
      // This process is the new service's when it runs the program where it's kept now.
      if (
        options.program !== program &&
        (platform === "win32" || !await services.installed(service))
      ) {
        // Started now, it waits for this process to let go of the state, if it holds it.
        await services.install(service);
      }
      say("moved what keeps it running: the old service goes");
      // When this process is the old service's, this ends it.
      await services.uninstall(oldService);
    }
    // The old folder goes, its state out of it (on Windows both were there).
    if (!await exists(stateBefore)) {
      await rm(before.folder, { recursive: true, force: true }).catch(() => {});
    }
  }
  if (!await exists(stateBefore)) {
    await rm(dirname(stateBefore), { recursive: true, force: true }).catch(() => {});
  }
}

/** The PATH its installer set, to the program's folder now: a line in a shell's rc, or Windows'. */
async function pathMoved(where: Where, folderBefore: string, bin: string, services: Services) {
  const { home, platform } = where;
  if (platform === "win32") {
    const quote = (text: string) => `'${text.replaceAll("'", "''")}'`;
    const script = `$p = [Environment]::GetEnvironmentVariable('Path', 'User'); ` +
      `if ($p) { $n = ($p -split ';' | ForEach-Object { if ($_ -eq ${
        quote(join(folderBefore, "bin"))
      }) { ${quote(bin)} } else { $_ } }) -join ';'; ` +
      `if ($n -ne $p) { [Environment]::SetEnvironmentVariable('Path', $n, 'User') } }`;
    await services.run([
      "powershell.exe",
      "-NoLogo",
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      script,
    ])
      .catch(() => {});
    return;
  }
  for (const rc of [".zshrc", ".bashrc", ".bash_profile", ".profile", ".config/fish/config.fish"]) {
    const path = join(home, rc);
    const text = await readFile(path, "utf8").catch(() => undefined);
    if (!text?.includes(`$HOME/.${BEFORE}/bin`)) continue;
    await writeFile(
      path,
      text.replaceAll(`$HOME/.${BEFORE}/bin`, "$HOME/.computer/bin")
        .replaceAll("# Copilotz computer", "# Pairz computer"),
    );
  }
}
