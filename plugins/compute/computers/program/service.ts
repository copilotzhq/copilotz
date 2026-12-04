/**
 * Starting the computer at login and keeping it running, as its person
 * (`computer install`, undone by `computer uninstall`): a launchd agent on
 * macOS, a systemd user unit on Linux, a scheduled task at logon on Windows,
 * each running `computer run` and starting it again if it fails. What it
 * needs of the environment it's installed from goes with it: the PATH (so
 * agents' commands find the person's tools), the language, and the
 * program's own `PAIRZ_*` settings. Installing again replaces it, and
 * starts it again (as the binary is now); uninstalling what isn't there is
 * fine.
 */
import { execFile } from "node:child_process";
import { mkdir, rm, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, posix } from "node:path";
import { Buffer } from "node:buffer";
import process from "node:process";
import { ownFolder, type Place } from "./state.ts";
import { withLegacyNames } from "../../../../runtime/legacy-env.ts";

/** How it's kept running on a platform. */
export type Service = {
  /** What runs it, said to its person. */
  kind: string;
  /** The files it's made of, and the folders it needs. */
  files: { path: string; content: string }[];
  folders: string[];
  /** What starts it once its files are there, and stops it before they go (failing is fine). */
  start: string[][];
  stop: string[][];
  /** Where what it says goes, said to its person. */
  logs: string;
};

export type ServiceOptions = {
  /** The program to run. */
  program: string;
  platform?: string;
  env?: Record<string, string | undefined>;
  home?: string;
  /** Its names, unless the ones it has now (the program before 1.0 had others: legacy.ts). */
  names?: ServiceNames;
};

/** Where the program is kept for its person: `~/.computer/bin`, or `%LOCALAPPDATA%\Computer\bin`. */
export const installedPath = (place: Place = {}): string =>
  (place.platform ?? process.platform) === "win32"
    ? join(ownFolder(place), "bin", "computer.exe")
    : join(place.home ?? homedir(), ".computer", "bin", "computer");

/**
 * What it's called on each platform: launchd's label (its plist's name), the
 * systemd user unit, the scheduled task, and the folder of its logs on macOS.
 * Neutral names, neither the app's nor the framework's.
 */
export type ServiceNames = { label: string; unit: string; task: string; logs: string };
const NAMES: ServiceNames = {
  label: "local.computer",
  unit: "computer.service",
  task: "Computer",
  logs: "Computer",
};

/**
 * What of the environment goes with it: the PATH, the language, the program's own settings (each
 * under the name it had before too, which the program still reads in 1.x).
 */
const CARRIED = withLegacyNames([
  "PATH",
  "LANG",
  "LC_ALL",
  "PAIRZ_COMPUTER_STATE",
  "PAIRZ_CHROMIUM",
  "PAIRZ_BROWSER_WINDOWS",
  "PAIRZ_SEARCH_URL",
]);
const carried = (env: Record<string, string | undefined>) =>
  CARRIED.flatMap((key) => env[key] === undefined ? [] : [[key, env[key]!] as const]);

const xml = (text: string) =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

/** A value for systemd: quoted, its specifiers escaped. */
const unitQuote = (text: string) =>
  `"${text.replaceAll("\\", "\\\\").replaceAll('"', '\\"').replaceAll("%", "%%")}"`;

/** Single quotes for PowerShell. */
const psQuote = (text: string) => `'${text.replaceAll("'", "''")}'`;

/** PowerShell, running `script` whole. */
const powershell = (script: string) => [
  "powershell.exe",
  "-NoLogo",
  "-NoProfile",
  "-NonInteractive",
  "-EncodedCommand",
  Buffer.from(script, "utf16le").toString("base64"),
];

/** How this platform keeps the program running (see above). */
export function serviceOf(options: ServiceOptions): Service {
  const { program } = options;
  const platform = options.platform ?? process.platform;
  const env = options.env ?? process.env;
  const home = options.home ?? homedir();
  const { label, unit, task, logs: folder } = options.names ?? NAMES;
  if (platform === "darwin") {
    // Its own system's paths, wherever it's planned (tests plan every system's).
    const plist = posix.join(home, "Library", "LaunchAgents", `${label}.plist`);
    const log = posix.join(home, "Library", "Logs", folder, "computer.log");
    // Its person's session (planned elsewhere, as tests do, there's no uid: 0 stands in).
    const domain = `gui/${process.getuid?.() ?? 0}`;
    return {
      kind: "launchd",
      files: [{
        path: plist,
        content: `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${label}</string>
  <key>ProgramArguments</key><array><string>${xml(program)}</string><string>run</string></array>
  <key>EnvironmentVariables</key>
  <dict>
${
          carried(env).map(([key, value]) =>
            `    <key>${xml(key)}</key><string>${xml(value)}</string>`
          ).join("\n")
        }
  </dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>
  <key>ThrottleInterval</key><integer>10</integer>
  <key>StandardOutPath</key><string>${xml(log)}</string>
  <key>StandardErrorPath</key><string>${xml(log)}</string>
</dict>
</plist>
`,
      }],
      folders: [dirname(log)],
      start: [["launchctl", "bootstrap", domain, plist]],
      stop: [["launchctl", "bootout", `${domain}/${label}`]],
      logs: log,
    };
  }
  if (platform === "win32") {
    const log = join(ownFolder({ home, platform, env }), "computer.log");
    const run = `& ${psQuote(program)} run --log ${psQuote(log)}; exit $LASTEXITCODE`;
    const stopping = [
      `Stop-ScheduledTask -TaskName ${psQuote(task)} -ErrorAction SilentlyContinue`,
      // Ending a task can leave what it started: the program goes too, and any of it renamed aside
      // by an update (not this one, installing).
      `Get-Process | Where-Object { $_.Id -ne ${process.pid} -and $_.Path -and ` +
      `$_.Path.StartsWith(${psQuote(program)}, 'OrdinalIgnoreCase') } | ` +
      "ForEach-Object { taskkill.exe /T /F /PID $_.Id | Out-Null }",
    ];
    return {
      kind: "Task Scheduler",
      files: [],
      folders: [dirname(log)],
      start: [powershell([
        "$ErrorActionPreference = 'Stop'",
        '$user = "$env:USERDOMAIN\\$env:USERNAME"',
        ...stopping,
        `Register-ScheduledTask -TaskName ${psQuote(task)} -Force ` +
        "-Description 'Lets an app''s agents work on this computer (Pairz).' " +
        "-Action (New-ScheduledTaskAction -Execute 'powershell.exe' -Argument " +
        `${psQuote(`-NoLogo -NoProfile -NonInteractive -WindowStyle Hidden -Command "${run}"`)}) ` +
        "-Trigger (New-ScheduledTaskTrigger -AtLogOn -User $user) " +
        "-Principal (New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited) " +
        "-Settings (New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries " +
        "-StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit ([TimeSpan]::Zero) " +
        "-RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1)) | Out-Null",
        `Start-ScheduledTask -TaskName ${psQuote(task)}`,
      ].join("\n"))],
      stop: [powershell([
        ...stopping,
        `Unregister-ScheduledTask -TaskName ${
          psQuote(task)
        } -Confirm:$false -ErrorAction SilentlyContinue`,
      ].join("\n"))],
      logs: log,
    };
  }
  const unitFile = posix.join(
    env.XDG_CONFIG_HOME || posix.join(home, ".config"),
    "systemd",
    "user",
    unit,
  );
  return {
    kind: "systemd",
    files: [{
      path: unitFile,
      content: `[Unit]
Description=Pairz computer: lets an app's agents work on this computer

[Service]
ExecStart=${unitQuote(program)} run
${carried(env).map(([key, value]) => `Environment=${unitQuote(`${key}=${value}`)}`).join("\n")}
Restart=on-failure
RestartSec=10
KillMode=mixed
TimeoutStopSec=20

[Install]
WantedBy=default.target
`,
    }],
    folders: [],
    start: [
      ["systemctl", "--user", "daemon-reload"],
      ["systemctl", "--user", "enable", unit],
      ["systemctl", "--user", "restart", unit],
    ],
    stop: [["systemctl", "--user", "disable", "--now", unit]],
    logs: `journalctl --user -u ${unit}`,
  };
}

/** Runs a command; fails with what it said. */
const exec = ([command, ...args]: string[]) =>
  new Promise<void>((resolve, reject) => {
    execFile(command, args, { windowsHide: true }, (error, _out, err) => {
      if (!error) return resolve();
      reject(new Error(`${command} ${args[0] ?? ""} failed: ${(err || error.message).trim()}`));
    });
  });

/** Installs `service` (again: replacing it, and starting it as it is now). */
export async function installService(service: Service) {
  for (const command of service.stop) await exec(command).catch(() => {});
  for (const folder of service.folders) await mkdir(folder, { recursive: true });
  for (const { path, content } of service.files) {
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, content);
  }
  for (const command of service.start) {
    // What was just stopped can take a moment to be gone (launchd's bootout).
    for (let tries = 1;; tries++) {
      try {
        await exec(command);
        break;
      } catch (error) {
        if (tries === 5) throw error;
        await new Promise((resolve) => setTimeout(resolve, 400 * tries));
      }
    }
  }
}

/** Uninstalls `service`; false when there was nothing to remove (its logs stay). */

/** Whether it's installed: its files are there. */
export async function serviceInstalled(service: Service): Promise<boolean> {
  for (const { path } of service.files) {
    if (await stat(path).then(() => true, () => false)) return true;
  }
  return false;
}

export async function uninstallService(service: Service): Promise<boolean> {
  let removed = false;
  for (const command of service.stop) await exec(command).then(() => removed = true, () => {});
  for (const { path } of service.files) await rm(path).then(() => removed = true, () => {});
  return removed;
}
