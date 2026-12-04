/**
 * A computer program before 1.0 left its state, itself, its service and its
 * folders under the old names. The first start as 1.0 moves what's safe to
 * move (legacy.ts: its state, the program, its service) and uses the rest
 * where it is (legacy-paths.ts: the spaces' folders, each one's own folder),
 * so it goes on as the same computer, with no new code. Planned in a home of
 * the test's own, on macOS's, Linux's and Windows' paths; services are
 * recorded, never run.
 *
 * (scripts/rename-to-pairz.ts leaves this file as it is: it names the old
 * names on purpose.)
 */
import { assert, assertEquals } from "@std/assert";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, posix } from "node:path";
import { tempDir, test } from "../../../testing/mod.ts";
import { moveFromBefore, removeServiceBefore, type Services } from "../computers/program/legacy.ts";
import { ownDir } from "../computers/program/legacy-paths.ts";
import { serviceInstalled } from "../computers/program/service.ts";

/** A file at `path`, its folders made. */
function put(path: string, content = "") {
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, content);
}

/** Services that only say what's asked of them: installed, as their files say. */
function recorded() {
  const done: string[] = [];
  const services: Services = {
    installed: serviceInstalled,
    async install(service) {
      for (const file of service.files) put(file.path, file.content);
      done.push(`install ${service.files[0]?.path ?? service.kind}`);
    },
    async uninstall(service) {
      done.push(`uninstall ${service.files[0]?.path ?? service.kind}`);
      for (const file of service.files) rmSync(file.path, { force: true });
      return true;
    },
    async run(command) {
      done.push(`run ${command[0]}`);
    },
  };
  return { done, services };
}

/** What a program before 1.0 left in `home` (macOS's or Linux's paths). */
function before(home: string, platform: "darwin" | "linux") {
  const state = {
    connections: [
      { url: "https://app.example", id: "c1", secret: "s1", root: join(home, "Copilotz", "acme") },
    ],
    name: "ana's mac",
  };
  put(join(home, ".config", "copilotz", "computer.json"), JSON.stringify(state));
  put(join(home, "Copilotz", "acme", "notes", "a.md"), "kept");
  put(join(home, "Copilotz", "acme", ".copilotz", "engines", "claude", "settings.json"), "{}");
  put(join(home, ".copilotz", "bin", "computer"), "the program");
  put(
    join(home, ".zshrc"),
    'alias ll="ls -l"\n\n# Copilotz computer\nexport PATH="$HOME/.copilotz/bin:$PATH"\n',
  );
  put(services(home, platform).before, platform === "darwin" ? "<plist/>" : "[Unit]");
  return state;
}

/**
 * Where macOS's and Linux's services are, as the program plans them: with those systems' own
 * separators, whatever system the test runs on (service.ts's `posix.join`).
 */
const services = (home: string, platform: "darwin" | "linux") =>
  platform === "darwin"
    ? {
      now: posix.join(home, "Library", "LaunchAgents", "local.computer.plist"),
      before: posix.join(home, "Library", "LaunchAgents", "com.copilotz.computer.plist"),
    }
    : {
      now: posix.join(home, ".config", "systemd", "user", "computer.service"),
      before: posix.join(home, ".config", "systemd", "user", "copilotz-computer.service"),
    };

for (const platform of ["darwin", "linux"] as const) {
  test(`legacy (${platform}): its state, the program and its service move; its folders stay`, async () => {
    const home = tempDir();
    const kept = before(home, platform);
    const { done, services: recording } = recorded();
    // The old service's process, updated in place: the new version, where the old one was.
    await moveFromBefore({
      home,
      platform,
      env: {},
      program: join(home, ".copilotz", "bin", "computer"),
      service: true,
      services: recording,
    });

    // The same computer: its state, whole, where it's kept now.
    assertEquals(
      JSON.parse(readFileSync(join(home, ".config", "computer", "computer.json"), "utf8")),
      kept,
    );
    // Spaces' folders, and their own (an engine's home, its sign-in keyed by its path), stay.
    assertEquals(readFileSync(join(home, "Copilotz", "acme", "notes", "a.md"), "utf8"), "kept");
    assertEquals(
      ownDir(join(home, "Copilotz", "acme")),
      join(home, "Copilotz", "acme", ".copilotz"),
    );
    assertEquals(readFileSync(join(home, ".computer", "bin", "computer"), "utf8"), "the program");
    assertEquals(
      readFileSync(join(home, ".zshrc"), "utf8"),
      'alias ll="ls -l"\n\n# Pairz computer\nexport PATH="$HOME/.computer/bin:$PATH"\n',
    );
    for (const gone of [".copilotz", join(".config", "copilotz")]) {
      assert(!existsSync(join(home, gone)), gone);
    }
    // The new service first (started, it waits for this one), then the old one goes.
    const paths = services(home, platform);
    assertEquals(done, [`install ${paths.now}`, `uninstall ${paths.before}`]);
    // The service names the program as its own system writes paths (posix for macOS and Linux),
    // whatever system the test runs on, and systemd's quoting doubles a backslash: compared with
    // one slash for any run of either.
    const slashes = (text: string) => text.replace(/[\\/]+/g, "/");
    assert(
      slashes(readFileSync(paths.now, "utf8")).includes(
        slashes(join(home, ".computer", "bin", "computer")),
      ),
    );

    // Started again (the new service's process): nothing left to move.
    done.length = 0;
    await moveFromBefore({
      home,
      platform,
      env: {},
      program: join(home, ".computer", "bin", "computer"),
      service: true,
      services: recording,
    });
    assertEquals(done, []);
  });
}

test("legacy: a step that fails is said, the others go on, and the next start finishes", async () => {
  const home = tempDir();
  before(home, "darwin");
  const { done, services: recording } = recorded();
  const said: string[] = [];
  // Installing the new service fails: the old one stays, so something always keeps it running.
  await moveFromBefore({
    home,
    platform: "darwin",
    env: {},
    program: join(home, ".copilotz", "bin", "computer"),
    service: true,
    services: { ...recording, install: () => Promise.reject(new Error("launchctl said no")) },
    log: (line) => said.push(line),
  });
  assertEquals(
    said.at(-1),
    "couldn't move its service off its name before 1.0 (the next start " +
      "tries again): launchctl said no",
  );
  assert(existsSync(join(home, ".config", "computer", "computer.json")), "the state moved");
  assert(existsSync(services(home, "darwin").before), "the old service stays");
  assertEquals(done, []);
  await moveFromBefore({
    home,
    platform: "darwin",
    env: {},
    program: join(home, ".copilotz", "bin", "computer"),
    service: true,
    services: recording,
  });
  assertEquals(done, [
    `install ${services(home, "darwin").now}`,
    `uninstall ${services(home, "darwin").before}`,
  ]);
});

test("legacy: `computer install` from the new place: the old service goes only once the new one is in", async () => {
  const home = tempDir();
  before(home, "linux");
  const { done, services: recording } = recorded();
  const program = join(home, ".computer", "bin", "computer");
  put(program, "the new program");
  // Not `run`: the service stays as it is, and so does the program it runs.
  await moveFromBefore({ home, platform: "linux", env: {}, program, services: recording });
  assertEquals(done, []);
  assert(existsSync(join(home, ".copilotz", "bin", "computer")));
  // `install` installs the new one, then removes the old.
  await recording.install({
    kind: "systemd",
    files: [{ path: services(home, "linux").now, content: "" }],
    folders: [],
    start: [],
    stop: [],
    logs: "",
  });
  await removeServiceBefore({ home, platform: "linux", env: {}, services: recording });
  assertEquals(done.at(-1), `uninstall ${services(home, "linux").before}`);
  assert(!existsSync(join(home, ".copilotz")));
});

test("legacy: a state kept elsewhere (PAIRZ_COMPUTER_STATE) stays, and so does the old folder", async () => {
  const home = tempDir();
  before(home, "linux");
  await moveFromBefore({
    home,
    platform: "linux",
    env: { COPILOTZ_COMPUTER_STATE: join(home, ".config", "copilotz", "computer.json") },
    services: recorded().services,
  });
  assert(existsSync(join(home, ".config", "copilotz", "computer.json")));
  assert(!existsSync(join(home, ".config", "computer", "computer.json")));
});

test("legacy (win32): the state moves out of the old folder; the task moves as the program runs", async () => {
  const home = tempDir();
  const local = join(home, "AppData", "Local");
  put(join(local, "Copilotz", "computer.json"), JSON.stringify({ connections: [] }));
  put(join(local, "Copilotz", "bin", "computer.exe"), "the program");
  const { done, services: recording } = recorded();
  await moveFromBefore({
    home,
    platform: "win32",
    env: { LOCALAPPDATA: local },
    program: join(local, "Copilotz", "bin", "computer.exe"),
    service: true,
    services: recording,
  });
  assert(existsSync(join(local, "Computer", "computer.json")));
  assertEquals(readFileSync(join(local, "Computer", "bin", "computer.exe"), "utf8"), "the program");
  assert(!existsSync(join(local, "Copilotz")));
  assertEquals(done, ["run powershell.exe", "install Task Scheduler", "uninstall Task Scheduler"]);
});

test("legacy: a computer's own folder is .computer, or .copilotz where one was made before 1.0", () => {
  const root = tempDir();
  assertEquals(ownDir(root), join(root, ".computer"));
  put(join(root, ".copilotz", "jobs.json"), "[]");
  assertEquals(ownDir(root), join(root, ".copilotz"));
});
