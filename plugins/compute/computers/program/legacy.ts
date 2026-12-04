/**
 * The computer program moving what's safe to move off the names it had
 * before 1.0 (Copilotz's), on its first start as 1.0 or later (an update
 * starts it again as the new version, where the old one was). It goes on as
 * the same computer, with no new code:
 *
 * - **its state** (its id and secret at each app), from `~/.config/copilotz`
 *   (`%LOCALAPPDATA%\Copilotz` on Windows) to `~/.config/computer`
 *   (`%LOCALAPPDATA%\Computer`), unless `PAIRZ_COMPUTER_STATE` keeps it
 *   elsewhere; if it can't be moved, it's used where it is;
 * - **the program**, from `~/.copilotz/bin` (`…\Copilotz\bin`) to
 *   `~/.computer/bin` (`…\Computer\bin`), with the PATH its installer set;
 * - **what keeps it running**, as it runs (`run`): the service under the new
 *   names (`local.computer`, `computer.service`, the task `Computer`) is
 *   installed, then the one under the old names (`com.copilotz.computer`,
 *   `copilotz-computer.service`, `Copilotz computer`) goes. When this process
 *   is the old service's, that ends it, and the new one, started already,
 *   does what's left. `computer install` removes the old one once the new one
 *   is installed (`removeServiceBefore`).
 *
 * The spaces' folders, and each one's own folder, stay where they are
 * (legacy-paths.ts). A step that fails is said, and the next start tries it
 * again; the program runs either way. Remove in 2.0.
 *
 * (scripts/rename-to-pairz.ts leaves this file as it is: it names the old
 * names on purpose.)
 */
import { execFile } from "node:child_process";
import { mkdir, readFile, rename, rm, rmdir, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import process from "node:process";
import { envVar } from "../../../../runtime/legacy-env.ts";
import { binBefore, folderBefore, type Where } from "./legacy-paths.ts";
import {
  installedPath,
  installService,
  type Service,
  serviceInstalled,
  type ServiceNames,
  serviceOf,
  uninstallService,
} from "./service.ts";
import { ownFolder, type Place } from "./state.ts";
import { copyProgram } from "./update.ts";

/** What its service was called before 1.0. */
const SERVICE_BEFORE: ServiceNames = {
  label: "com.copilotz.computer",
  unit: "copilotz-computer.service",
  task: "Copilotz computer",
  logs: "Copilotz",
};

const exists = (path: string) => stat(path).then(() => true, () => false);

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

const PLATFORM: Services = {
  installed: serviceInstalled,
  install: installService,
  uninstall: uninstallService,
  run,
};

export type Moving = Place & {
  /** The program running, built (undefined from source: it can't put itself in place). */
  program?: string;
  /** Whether to move what keeps it running too: `run` does. */
  service?: boolean;
  log?: (line: string) => void;
  services?: Services;
};

const whereOf = (options: Place): Where => ({
  home: options.home ?? homedir(),
  platform: options.platform ?? process.platform,
  env: options.env ?? process.env,
});

/** The service under the old names, planned. */
const oldService = (where: Where) =>
  serviceOf({
    program: join(binBefore(where), where.platform === "win32" ? "computer.exe" : "computer"),
    ...where,
    names: SERVICE_BEFORE,
  });

/** Whether the old service may be there: its file (a scheduled task has none: its program). */
const oldServiceThere = async (where: Where, services: Services) =>
  where.platform === "win32"
    ? await exists(binBefore(where))
    : await services.installed(oldService(where));

/** Moves what's safe to move (see above); never fails: a step that does is said, and tried again. */
export async function moveFromBefore(options: Moving = {}): Promise<void> {
  const where = whereOf(options);
  const say = options.log ?? (() => {});
  const services = options.services ?? PLATFORM;
  const step = async (what: string, work: () => Promise<void>) => {
    try {
      await work();
    } catch (error) {
      say(
        `couldn't move ${what} off its name before 1.0 (the next start tries again): ${
          (error as Error).message
        }`,
      );
    }
  };

  // Its state, unless it's kept elsewhere.
  await step("its state", async () => {
    if (envVar("PAIRZ_COMPUTER_STATE", where.env, { quiet: true })) return;
    const from = join(folderBefore(where), "computer.json");
    const to = join(ownFolder(where), "computer.json");
    if (!await exists(from) || await exists(to)) return;
    await mkdir(dirname(to), { recursive: true, mode: 0o700 });
    await rename(from, to);
    say(`moved its state to ${to}`);
    // Its old folder goes if nothing else is in it (on Windows, the program is, for now).
    await rmdir(dirname(from)).catch(() => {});
  });

  const before = binBefore(where);
  if (!await exists(before)) return;
  const program = installedPath(where);

  // The program, with the PATH its installer set.
  await step("the program", async () => {
    if (await exists(program)) return;
    // Run from source, it can't put itself there: the program will, when it next starts.
    if (!options.program) return;
    await copyProgram(options.program, program);
    say(`moved the program to ${program}`);
  });
  if (!await exists(program)) return;
  await step("its PATH", () => pathMoved(where, before, dirname(program), services));

  // What keeps it running, as it runs.
  if (!options.service) return;
  await step("its service", async () => {
    if (await oldServiceThere(where, services)) {
      const service = serviceOf({ program, ...where });
      // On Windows this process may be the new task's: registering it again would stop it.
      const fresh = where.platform === "win32"
        ? options.program !== program
        : !await services.installed(service);
      // Started now, it waits for this process to let go of the state, if it holds it.
      if (fresh) await services.install(service);
      say("moved what keeps it running: the old service goes");
    }
    await removeServiceBefore({ ...where, services });
  });
}

/**
 * Removes the service under the old names, and the program it ran (once the
 * one under the new names is installed: `computer install` calls it after).
 * When this process is the old service's, this ends it.
 */
export async function removeServiceBefore(
  options: Place & { services?: Services } = {},
): Promise<void> {
  const where = whereOf(options);
  const services = options.services ?? PLATFORM;
  if (await oldServiceThere(where, services)) await services.uninstall(oldService(where));
  const before = binBefore(where);
  await rm(before, { recursive: true, force: true }).catch(() => {});
  // Its folder goes if nothing else is in it (on Windows, a state kept there stays).
  await rmdir(dirname(before)).catch(() => {});
}

/** The PATH its installer set, to the program's folder now: a line in a shell's rc, or Windows'. */
async function pathMoved(where: Where, binBefore: string, bin: string, services: Services) {
  const { home, platform } = where;
  if (platform === "win32") {
    const quote = (text: string) => `'${text.replaceAll("'", "''")}'`;
    const script = `$p = [Environment]::GetEnvironmentVariable('Path', 'User'); ` +
      `if ($p) { $n = ($p -split ';' | ForEach-Object { if ($_ -eq ${quote(binBefore)}) { ${
        quote(bin)
      } } else { $_ } }) -join ';'; ` +
      `if ($n -ne $p) { [Environment]::SetEnvironmentVariable('Path', $n, 'User') } }`;
    await services.run([
      "powershell.exe",
      "-NoLogo",
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      script,
    ]);
    return;
  }
  for (const rc of [".zshrc", ".bashrc", ".bash_profile", ".profile", ".config/fish/config.fish"]) {
    const path = join(home, rc);
    const text = await readFile(path, "utf8").catch(() => undefined);
    if (!text?.includes("$HOME/.copilotz/bin")) continue;
    await writeFile(
      path,
      text.replaceAll("$HOME/.copilotz/bin", "$HOME/.computer/bin")
        .replaceAll("# Copilotz computer", "# Pairz computer"),
    );
  }
}
