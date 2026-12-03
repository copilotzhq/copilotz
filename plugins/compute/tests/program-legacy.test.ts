/**
 * A computer program before 1.0 left its state, its folders, itself and its
 * service under the old names: the first start as 1.0 moves them (legacy.ts),
 * so it goes on as the same computer, with no new code. Planned in a home of
 * the test's own, on macOS's, Linux's and Windows' paths; services are
 * recorded, never run.
 *
 * (scripts/rename-to-pairz.ts leaves this file as it is: it names the old
 * names on purpose.)
 */
import { assert, assertEquals } from "@std/assert";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tempDir, test } from "../../../testing/mod.ts";
import { moveDotFolder, moveFromBefore, type Services } from "../computers/program/legacy.ts";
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
      { url: "https://other.example", id: "c2", secret: "s2", root: "/srv/elsewhere" },
    ],
    name: "ana's mac",
  };
  put(join(home, ".config", "copilotz", "computer.json"), JSON.stringify(state));
  put(join(home, "Copilotz", "acme", "notes", "a.md"), "kept");
  put(join(home, "Copilotz", "acme", ".copilotz", "jobs.json"), "[]");
  put(join(home, ".copilotz", "bin", "computer"), "the program");
  put(
    join(home, ".zshrc"),
    'alias ll="ls -l"\n\n# Copilotz computer\nexport PATH="$HOME/.copilotz/bin:$PATH"\n',
  );
  if (platform === "darwin") {
    put(join(home, "Library", "LaunchAgents", "com.copilotz.computer.plist"), "<plist/>");
    put(join(home, "Library", "Logs", "Copilotz", "computer.log"), "said");
  } else {
    put(join(home, ".config", "systemd", "user", "copilotz-computer.service"), "[Unit]");
  }
  return state;
}

for (const platform of ["darwin", "linux"] as const) {
  test(`legacy (${platform}): the old program's state, folders, itself and service move, once`, async () => {
    const home = tempDir();
    const kept = before(home, platform);
    const { done, services } = recorded();
    // The old service's process, updated in place: the new version, where the old one was.
    const program = join(home, ".copilotz", "bin", "computer");
    await moveFromBefore({ home, platform, env: {}, program, service: true, services });

    const state = JSON.parse(
      readFileSync(join(home, ".config", "computer", "computer.json"), "utf8"),
    );
    assertEquals(state, {
      ...kept,
      connections: [
        { ...kept.connections[0], root: join(home, "Computer", "acme") },
        kept.connections[1],
      ],
    });
    assertEquals(readFileSync(join(home, "Computer", "acme", "notes", "a.md"), "utf8"), "kept");
    // Its own folder in an app's folder moves as that computer starts.
    await moveDotFolder(join(home, "Computer", "acme"));
    assert(existsSync(join(home, "Computer", "acme", ".computer", "jobs.json")));
    assertEquals(readFileSync(join(home, ".computer", "bin", "computer"), "utf8"), "the program");
    assertEquals(
      readFileSync(join(home, ".zshrc"), "utf8"),
      'alias ll="ls -l"\n\n# Pairz computer\nexport PATH="$HOME/.computer/bin:$PATH"\n',
    );
    for (const gone of [".copilotz", "Copilotz", join(".config", "copilotz")]) {
      assert(!existsSync(join(home, gone)), gone);
    }
    const [installed, removed] = platform === "darwin"
      ? [
        join(home, "Library", "LaunchAgents", "local.computer.plist"),
        join(home, "Library", "LaunchAgents", "com.copilotz.computer.plist"),
      ]
      : [
        join(home, ".config", "systemd", "user", "computer.service"),
        join(home, ".config", "systemd", "user", "copilotz-computer.service"),
      ];
    // The new service first (started, it waits for this one), then the old one goes.
    assertEquals(done, [`install ${installed}`, `uninstall ${removed}`]);
    assert(readFileSync(installed, "utf8").includes(join(home, ".computer", "bin", "computer")));
    if (platform === "darwin") {
      assert(existsSync(join(home, "Library", "Logs", "Computer", "computer.log")));
    }

    // Started again (the new service's process): nothing left to move.
    done.length = 0;
    await moveFromBefore({
      home,
      platform,
      env: {},
      program: join(home, ".computer", "bin", "computer"),
      service: true,
      services,
    });
    assertEquals(done, []);
  });
}

test("legacy: cut short as the old service went, the new one finishes it, and installs nothing", async () => {
  const home = tempDir();
  before(home, "darwin");
  const { done, services } = recorded();
  // The old one moved its state and folders, installed the new service, then was ended.
  await moveFromBefore({
    home,
    platform: "darwin",
    env: {},
    program: join(home, ".copilotz", "bin", "computer"),
    service: true,
    services: { ...services, uninstall: () => Promise.reject(new Error("ended")) },
  }).catch(() => {});
  assert(existsSync(join(home, ".copilotz")), "cut short before the old folder went");
  done.length = 0;
  await moveFromBefore({
    home,
    platform: "darwin",
    env: {},
    program: join(home, ".computer", "bin", "computer"),
    service: true,
    services,
  });
  assertEquals(done, [
    `uninstall ${join(home, "Library", "LaunchAgents", "com.copilotz.computer.plist")}`,
  ]);
  assert(!existsSync(join(home, ".copilotz")));
});

test("legacy: under another command the service stays, and so does the program it runs", async () => {
  const home = tempDir();
  before(home, "linux");
  const { done, services } = recorded();
  await moveFromBefore({
    home,
    platform: "linux",
    env: {},
    program: join(home, ".copilotz", "bin", "computer"),
    service: false,
    services,
  });
  assertEquals(done, []);
  assert(existsSync(join(home, ".config", "computer", "computer.json")), "the state moved");
  assert(existsSync(join(home, ".copilotz", "bin", "computer")), "what the service runs stays");
});

test("legacy: with ~/Computer taken, spaces' folders stay where they are, and the state says so", async () => {
  const home = tempDir();
  const kept = before(home, "linux");
  put(join(home, "Computer", "mine.txt"), "someone's own");
  await moveFromBefore({ home, platform: "linux", env: {}, services: recorded().services });
  const state = JSON.parse(
    readFileSync(join(home, ".config", "computer", "computer.json"), "utf8"),
  );
  assertEquals(state.connections, kept.connections);
  assert(existsSync(join(home, "Copilotz", "acme", "notes", "a.md")));
  // Run from source, it can't put itself in place: the program and its service stay for now.
  assert(existsSync(join(home, ".copilotz", "bin", "computer")));
});

test("legacy: a state kept elsewhere (PAIRZ_COMPUTER_STATE) stays there", async () => {
  const home = tempDir();
  before(home, "linux");
  const elsewhere = join(home, "state.json");
  put(elsewhere, JSON.stringify({ connections: [] }));
  await moveFromBefore({
    home,
    platform: "linux",
    env: { PAIRZ_COMPUTER_STATE: elsewhere },
    services: recorded().services,
  });
  assert(existsSync(join(home, ".config", "copilotz", "computer.json")), "not its state");
  assert(!existsSync(join(home, ".config", "computer", "computer.json")));
});

test("legacy (win32): the state moves out of the old folder; the task moves as the program runs", async () => {
  const home = tempDir();
  const local = join(home, "AppData", "Local");
  put(join(local, "Copilotz", "computer.json"), JSON.stringify({ connections: [] }));
  put(join(local, "Copilotz", "bin", "computer.exe"), "the program");
  const { done, services } = recorded();
  await moveFromBefore({
    home,
    platform: "win32",
    env: { LOCALAPPDATA: local },
    program: join(local, "Copilotz", "bin", "computer.exe"),
    service: true,
    services,
  });
  assert(existsSync(join(local, "Computer", "computer.json")));
  assertEquals(readFileSync(join(local, "Computer", "bin", "computer.exe"), "utf8"), "the program");
  assert(!existsSync(join(local, "Copilotz")));
  assertEquals(done, [
    "run powershell.exe",
    "install Task Scheduler",
    "uninstall Task Scheduler",
  ]);
});

test("legacy: a computer's own folder moves once; one there already is left as it is", async () => {
  const root = tempDir();
  put(join(root, ".copilotz", "engines", "claude", "settings.json"), "{}");
  await moveDotFolder(root);
  assert(existsSync(join(root, ".computer", "engines", "claude", "settings.json")));
  put(join(root, ".copilotz", "jobs.json"), "[]");
  await moveDotFolder(root);
  assert(existsSync(join(root, ".copilotz", "jobs.json")), "both there: the old one stays");
});
