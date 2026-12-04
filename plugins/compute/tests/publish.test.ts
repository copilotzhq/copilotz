/**
 * Publishing previews: who may open a preview changes in place (its address
 * stays), and its label answers on every preview domain; published under a
 * name, it answers on every publish domain, open to anyone, its job kept
 * running; the name is one across the app (claimed at the directory) and
 * what it may be is checked. An agent publishes, or opens a preview to
 * anyone, only after its person's yes. A custom domain answers once its TXT
 * record is found. While it can't be served, a visitor is told why: waking,
 * starting, offline.
 */
import { assert, assertEquals, assertMatch, assertStringIncludes } from "@std/assert";
import type { WorkerWorkHandler } from "@oxian/oxian-js";
import {
  type Actor,
  createRuntime,
  defineAction,
  definePlugin,
  type Plugin,
  type Runtime,
} from "../../../runtime/mod.ts";
import { memoryStore } from "../../../stores/memory/mod.ts";
import models from "../../models/mod.ts";
import { type Approval, chat, type ToolContext } from "../../agents/chat/mod.ts";
import { access } from "../../access/mod.ts";
import { join } from "../../access/tests/join.ts";
import { type Computer, computers, type Preview } from "../mod.ts";
import { tools } from "../computers/resources/tools.ts";
import { customHost, labelUnder, nameProblem } from "../computers/shared/hosts.ts";
import { settingsOf } from "../computers/shared/settings.ts";
import { type HttpRequestHead, type Job, UNANSWERED, WORK } from "../computers/shared/workloads.ts";
import { test } from "../../../testing/mod.ts";
import { fakeComputer } from "./fake-computer.ts";

const ana: Actor = { kind: "person", id: "ana" };
const bob: Actor = { kind: "person", id: "bob" };
const eve: Actor = { kind: "person", id: "eve" };
const APP = "https://app.test";
const encoder = new TextEncoder();
const decoder = new TextDecoder();

const JOBS: Job[] = [{
  id: "j1",
  who: "agent:assistant",
  name: "web",
  command: "npm run dev",
  pid: 1,
  running: true,
  exitCode: null,
  startedAt: "2026-12-04T00:00:00.000Z",
  port: 5173,
}];

/** What the computer serves: its jobs, keeping one, and HTTP that says what it was asked. */
function serving() {
  const kept: Record<string, unknown>[] = [];
  const workloads: Record<string, WorkerWorkHandler> = {
    [WORK.jobsList]: async ({ input }) => {
      await new Response(input).text();
      return encoder.encode(JSON.stringify(JOBS));
    },
    [WORK.jobsKeep]: async ({ input }) => {
      kept.push(JSON.parse(await new Response(input).text()));
      return encoder.encode(JSON.stringify({ ...JOBS[0], keep: true }));
    },
    [WORK.http]: async ({ input }) => {
      const bytes = new Uint8Array(await new Response(input).arrayBuffer());
      const head = JSON.parse(
        decoder.decode(bytes.subarray(0, bytes.indexOf(10))),
      ) as HttpRequestHead;
      // Its server isn't up: the program's 502, marked.
      const down = head.path === "/down";
      const said = { status: down ? 502 : 200, headers: down ? [[UNANSWERED, "1"]] : [] };
      const body = JSON.stringify({ path: head.path, port: head.port });
      return encoder.encode(`${JSON.stringify(said)}\n${down ? "Nothing answered" : body}`);
    },
  };
  return { workloads, kept };
}

type World = {
  rt: Runtime;
  launch: string;
  thread: string;
  computer: ReturnType<typeof fakeComputer>;
  laptop: Computer;
  kept: Record<string, unknown>[];
  topic: string;
  workloads: Record<string, WorkerWorkHandler>;
  /** A request from a browser nobody signed in on. */
  get(url: string, headers?: Record<string, string>): Promise<Response>;
  tool(name: string, input: Record<string, unknown>): Promise<string>;
  preview(input?: Record<string, unknown>): Promise<{ url: string; label: string }>;
};

/**
 * Ana's computer, shared into Launch (Bob an editor; Eve in no way), Bob's
 * conversation there with the assistant, and the app on two preview domains
 * and two publish domains, its own host named.
 */
/** The app's publishing settings in these tests: where a custom domain points, too. */
const PUBLISH = {
  domains: ["apps.test", "more.test"],
  reserved: ["acme"],
  cname: "edge.apps.test",
};

async function setup(
  fn: (world: World) => Promise<void>,
  more: Plugin[] = [],
  publish: Record<string, unknown> = PUBLISH,
) {
  const topic = `publish-test.${crypto.randomUUID()}`;
  const app = definePlugin({
    name: "app",
    resources: {
      hosts: { "app.test": true },
      shared: { thread: {}, message: {} },
      agents: {
        assistant: {
          instructions: "Hi.",
          model: "fake/echo",
          default: true,
          tools: ["preview", "publish", "start_job"],
        },
      },
      computers: {
        previews: { domains: ["preview.test", "old.test"], key: "the-key", app: APP },
        publish,
      },
    },
    actions: {
      "test.tool": defineAction({
        input: {
          type: "object",
          properties: {
            tool: { type: "string" },
            thread: { type: "string" },
            input: { type: "object" },
          },
        },
        allow: () => true,
        run: async (ctx, input) =>
          tools[input.tool!].run(input.input ?? {}, {
            ...await ctx.as().db.collection<{ in?: string }>("thread")
              .findOne({ _id: input.thread! })
              .then((t) => t?.in ? ctx.as({ ...ctx.actor!, in: t.in }) : ctx),
            agent: "assistant",
            thread: input.thread!,
            trigger: "test",
          } as ToolContext),
      }),
    },
  });
  const rt = await createRuntime({
    store: memoryStore(),
    plugins: [models, chat, ...access, computers, app, ...more],
    transports: [{ type: "in-process", config: { topic } }],
  });
  const { workloads, kept } = serving();
  try {
    const { code } = await rt.call<{ code: string }>("computer.code", {}, { actor: ana });
    const connected = fakeComputer(topic, `code:${code}`, { workloads });
    await connected.worker.ready;
    const mine = () => rt.query<Computer[]>("computer.mine", {}, { actor: ana });
    for (let i = 0; i < 300 && (await mine())[0]?.online !== true; i++) {
      await new Promise((r) => setTimeout(r, 10));
    }
    const [laptop] = await mine();
    const { space: launch } = await rt.call<{ space: string }>("space.create", {
      name: "Launch",
    }, { actor: ana });
    await join(rt, launch, bob, "editor", ana);
    await rt.call("person.set", { person: "eve", email: "eve@example.com" });
    await rt.call("computer.share", { computer: laptop._id, in: launch }, { actor: ana });
    const { thread } = await rt.call<{ thread: string }>("chat.send", {
      text: "hello",
      in: launch,
    }, { actor: bob });
    await rt.idle();
    try {
      await fn({
        rt,
        launch,
        thread,
        computer: connected,
        laptop,
        kept,
        topic,
        workloads,
        get: (url, headers = {}) => rt.fetch(new Request(url, { headers })),
        tool: async (name, input) =>
          String(await rt.call("test.tool", { tool: name, thread, input }, { actor: bob })),
        preview: (input = {}) =>
          rt.call("computer.preview", { in: launch, job: "j1", ...input }, { actor: ana }),
      });
    } finally {
      await connected.worker.stop().catch(() => {});
    }
  } finally {
    await rt.close();
  }
}

const codeOf = (promise: Promise<unknown>) =>
  promise.then(() => "done", (error) => (error as { code?: string }).code ?? String(error));

const said = async (response: Response) => [response.status, await response.text()] as const;

test("what a name may be, a host's label under a domain, a custom domain's host; domains as lists", () => {
  assertEquals(nameProblem("shop"), undefined);
  assertEquals(nameProblem("my-app-2"), undefined);
  for (const bad of ["ab", "-shop", "shop-", "Shop", "a_b", "x".repeat(41)]) {
    assertStringIncludes(nameProblem(bad)!, "3 to 40", bad);
  }
  assertStringIncludes(nameProblem("www")!, "kept for the app");
  assertStringIncludes(nameProblem("acme", ["acme"])!, "kept for the app");
  assertStringIncludes(nameProblem("abcdefghij-preview")!, "isn't a name");
  assertStringIncludes(nameProblem("xn--nxasmq6b")!, "isn't a name");

  assertEquals(labelUnder("Shop.Apps.test", ["apps.test"]), "shop");
  assertEquals(labelUnder("shop.apps.test:8443", ["more.test", "apps.test"]), "shop");
  assertEquals(labelUnder("a.shop.apps.test", ["apps.test"]), undefined);
  assertEquals(labelUnder("apps.test", ["apps.test"]), undefined);

  assert(customHost("shop.example.com", ["apps.test"]));
  assert(!customHost("x.apps.test", ["apps.test"]));
  assert(!customHost("localhost", []));
  assert(!customHost("shop.example.com/x", []));

  const read = (computersSettings: Record<string, unknown>) =>
    settingsOf({ resources: { computers: computersSettings } });
  // One domain, as before lists, is a list of one.
  assertEquals(read({ previews: { domain: "Old.test", key: "k" } }).previews?.domains, [
    "old.test",
  ]);
  assertEquals(
    read({ previews: { domains: ["a.test", "b.test"], key: "k" } }).previews?.domain,
    "a.test",
  );
  assertEquals(read({ publish: { domains: "apps.test" } }).publish?.domains, ["apps.test"]);
  assertEquals(read({}).publish, undefined);
});

test("published under a name, a preview answers on every publish domain, open to anyone; who may open a preview changes in place", async () => {
  await setup(async ({ rt, launch, kept, get, preview }) => {
    const { url, label } = await preview();
    assertEquals(url, `https://${label}.preview.test/`);
    // Its label answers on every preview domain; members only: to the app first.
    for (const at of [url, `https://${label}.old.test/`]) {
      assertMatch((await get(at)).headers.get("location") ?? "", /^https:\/\/app\.test\//);
    }
    // Open to anyone, in place: the same address.
    await rt.call("computer.preview.visibility", { label, visibility: "link" }, { actor: ana });
    assertEquals(await said(await get(`${url}a`)), [200, '{"path":"/a","port":5173}']);
    await rt.call("computer.preview.visibility", { label, visibility: "members" }, { actor: ana });
    assertEquals((await get(url)).status, 302);
    const listed = await rt.query<Preview[]>("preview.here", { in: launch }, { actor: bob });
    assertEquals(listed.map((p) => [p._id, p.url, p.visibility]), [[label, url, "members"]]);
    assertEquals(listed[0].publishing, {
      domains: ["apps.test", "more.test"],
      cname: "edge.apps.test",
    });

    // A name: checked, then published.
    const check = (name: string) =>
      rt.call<{ free: boolean; why?: string; urls: string[] }>("computer.publish.check", {
        name,
        label,
      }, { actor: ana });
    assertEquals(await check("Shop"), {
      free: true,
      urls: ["https://shop.apps.test/", "https://shop.more.test/"],
    });
    for (const name of ["ab", "acme", "www", `${"x".repeat(9)}y-preview`]) {
      assertEquals((await check(name)).free, false, name);
    }
    const published = await rt.call<{ urls: string[]; note?: string }>("computer.publish", {
      label,
      name: "shop",
    }, { actor: ana });
    assertEquals(published.urls, ["https://shop.apps.test/", "https://shop.more.test/"]);
    assertEquals(published.note, undefined);
    // Its job is kept running, on the computer that runs it, as whose it is.
    assertEquals(kept, [{
      scope: { space: launch, folder: "launch", who: "agent:assistant" },
      id: "j1",
      keep: true,
    }]);
    // The same app on every publish domain, to anyone; its label too, now open to anyone.
    for (const at of ["https://shop.apps.test/x", "https://shop.more.test/x", `${url}x`]) {
      assertEquals(await said(await get(at)), [200, '{"path":"/x","port":5173}'], at);
    }
    // Not on a preview domain, nor elsewhere.
    assertEquals((await get("https://shop.preview.test/")).status, 404);
    assertEquals((await get("https://shop.elsewhere.test/")).status, 404);
    const here = (await rt.query<Preview[]>("preview.here", { in: launch }, { actor: bob }))[0];
    assertEquals([here.name, here.visibility, here.urls, here.domains], [
      "shop",
      "link",
      ["https://shop.apps.test/", "https://shop.more.test/"],
      [],
    ]);

    // Open to anyone while it's published; one name, one preview.
    assertEquals(
      await codeOf(
        rt.call("computer.preview.visibility", { label, visibility: "members" }, { actor: ana }),
      ),
      "invalid",
    );
    const other = await preview({ port: 4000 });
    assertEquals(
      await codeOf(
        rt.call("computer.publish", { label: other.label, name: "shop" }, { actor: ana }),
      ),
      "conflict",
    );
    // Who may: who made it, or who manages its space; never an agent itself, nor someone outside.
    assertEquals(
      await codeOf(rt.call("computer.publish", { label, name: "bobs" }, { actor: bob })),
      "forbidden",
    );
    const agent: Actor = { kind: "agent", id: "assistant", for: ana };
    assertEquals(
      await codeOf(rt.call("computer.publish", { label, name: "mine" }, { actor: agent })),
      "forbidden",
    );
    assertEquals(
      await codeOf(
        rt.call("computer.preview", { in: launch, port: 1, visibility: "link" }, { actor: agent }),
      ),
      "forbidden",
    );
    assertEquals(
      await codeOf(rt.call("computer.unpublish", { label }, { actor: eve })),
      "not_found",
    );

    // Published again under another name: it moves.
    await rt.call("computer.publish", { label, name: "store" }, { actor: ana });
    assertEquals((await get("https://shop.apps.test/")).status, 404);
    assertEquals((await get("https://store.more.test/")).status, 200);
    // Unpublished: the name goes; the preview stays, open to anyone at its own address.
    await rt.call("computer.unpublish", { label }, { actor: ana });
    assertEquals((await get("https://store.apps.test/")).status, 404);
    assertEquals((await get(url)).status, 200);
    // Its computer out of the space: none of it answers.
    await rt.call("computer.publish", { label, name: "shop" }, { actor: ana });
    const [desk] = await rt.query<{ _id: string }[]>("desk.here", { in: launch }, { actor: ana });
    await rt.call("computer.unshare", { desk: desk._id }, { actor: ana });
    assertEquals((await get("https://shop.apps.test/")).status, 404);
  });
});

test("an agent opens a preview to anyone, or publishes, only after its person's yes; it keeps a job", async () => {
  await setup(async ({ rt, thread, computer, get, tool }) => {
    const pending = () => rt.query<Approval[]>("approval.pending", {}, { actor: bob });
    const yes = async () => {
      const [asked] = await pending();
      await rt.call("chat.approve", { approval: asked._id, answer: "once" }, { actor: bob });
      await rt.idle();
      return asked;
    };
    // A name that can't be: said, nothing asked.
    assertStringIncludes(await tool("publish", { name: "www", job: "web" }), "kept for the app");
    assertEquals(await pending(), []);

    assertStringIncludes(
      await tool("publish", { name: "demo", job: "web" }),
      "Waiting for bob's yes",
    );
    const asked = await yes();
    assertEquals([asked.work, asked.detail, asked.preview], [
      "publish",
      "publish demo at https://demo.apps.test/ from job web",
      "https://demo.apps.test/",
    ]);
    assertEquals(
      await tool("publish", { name: "demo", job: "web" }),
      "Published as demo, open to anyone: https://demo.apps.test/ and https://demo.more.test/",
    );
    assertEquals((await get("https://demo.more.test/")).status, 200);
    // Asked every time.
    assertStringIncludes(await tool("publish", { name: "demo2", job: "web" }), "Waiting for");

    // A preview for the space's members needs no yes; for anyone, it does.
    assertStringIncludes(await tool("preview", { job: "web" }), "Only this space's members");
    await rt.call("chat.approve", { approval: (await pending())[0]._id, answer: "deny" }, {
      actor: bob,
    });
    assertStringIncludes(await tool("preview", { job: "web", visibility: "link" }), "Waiting for");
    const link = await yes();
    assertEquals(link.detail, "publish a link anyone can open from job web");
    const opened = await tool("preview", { job: "web", visibility: "link" });
    assertStringIncludes(opened, "Anyone with the link can open it.");
    assertEquals((await get(opened.split("\n")[0])).status, 200);

    // A job it keeps: started kept, and nobody's told when it ends (the computer starts it again).
    assertStringIncludes(await tool("start_job", { command: "npm start", keep: true }), "Waiting");
    await yes();
    const job = await rt.call<{ id: string; note?: string }>("test.tool", {
      tool: "start_job",
      thread,
      input: { command: "npm start", keep: true },
    }, { actor: bob });
    assertEquals([job.id, job.note], ["job-1", undefined]);
    const started = computer.asked.find((a) => a.work === WORK.jobsStart)!;
    assertEquals(started.input.keep, true);
  });
});

test("staff change no preview of a customer's computer themselves; their agent asks its owner", async () => {
  await setup(async ({ rt, launch, thread, get, preview }) => {
    /** Platform staff, in ana's org: the computer is ana's. */
    const fs: Actor = { kind: "person", id: "fs", staff: true };
    const { label } = await preview();
    await rt.call("computer.publish", { label, name: "shop" }, { actor: ana });
    await rt.call("domain.claim", { host: "shop.example.com", name: "shop" }, { actor: ana });
    const other = await preview({ port: 4000 });
    const before = await rt.query<Preview[]>("preview.here", { in: launch }, { actor: ana });

    // From the computer's page, staff make, open, publish or take away nothing of what it serves.
    const tries: [string, Record<string, unknown>][] = [
      ["computer.preview", { in: launch, job: "j1" }],
      ["computer.preview", { in: launch, port: 3000, visibility: "link" }],
      ["computer.preview.visibility", { label: other.label, visibility: "link" }],
      ["computer.publish", { label: other.label, name: "blog" }],
      ["computer.unpublish", { label }],
      ["computer.unpreview", { label: other.label }],
      ["domain.claim", { host: "www.example.com", name: "shop" }],
      ["domain.verify", { host: "shop.example.com" }],
      ["domain.remove", { host: "shop.example.com" }],
    ];
    for (const [name, input] of tries) {
      const [code, message] = await rt.call(name, input, { actor: fs }).then(
        () => ["done", ""],
        (error) => [(error as { code?: string }).code, (error as Error).message],
      );
      assertEquals(code, "forbidden", name);
      assertStringIncludes(message!, "as staff, you can't change anything on it yourself", name);
    }
    assertEquals(await rt.query("preview.here", { in: launch }, { actor: ana }), before);
    assertEquals((await get("https://shop.apps.test/")).status, 200);

    // The org's people, as ever: a member makes a preview, its owner opens one to anyone.
    await rt.call("computer.preview", { in: launch, job: "j1" }, { actor: bob });
    await rt.call("computer.preview.visibility", { label: other.label, visibility: "link" }, {
      actor: ana,
    });

    // Staff's agent publishes once the computer's owner says yes, this once.
    const agent: Actor = { kind: "agent", id: "assistant", for: fs };
    const tool = async (name: string, input: Record<string, unknown>) =>
      String(await rt.call("test.tool", { tool: name, thread, input }, { actor: agent }));
    assertStringIncludes(
      await tool("publish", { name: "demo", job: "web" }),
      "Waiting for ana's yes",
    );
    const [asked] = await rt.query<Approval[]>("approval.pending", {}, { actor: ana });
    assertEquals([asked.for, asked.work, asked.answers], ["fs", "publish", ["once", "deny"]]);
    await rt.call("chat.approve", { approval: asked._id, answer: "once" }, { actor: ana });
    await rt.idle();
    assertEquals(
      await tool("publish", { name: "demo", job: "web" }),
      "Published as demo, open to anyone: https://demo.apps.test/ and https://demo.more.test/",
    );
    // A preview for the space's members asks nobody, as before.
    assertStringIncludes(await tool("preview", { job: "web" }), "Only this space's members");
  });
});

test("a custom domain answers for a name once its TXT record is found, until it's taken away", async () => {
  const records: Record<string, string[]> = {};
  const added: string[] = [];
  const removed: string[] = [];
  const claimed: string[] = [];
  const released: string[] = [];
  const extras = definePlugin({
    name: "domains-test",
    adapters: { dns: { doh: { txt: (name: string) => Promise.resolve(records[name] ?? []) } } },
    resources: {
      customHostnames: {
        add: (host: string) =>
          Promise.resolve(void added.push(host)).then(() => ({ status: "pending" })),
        remove: (host: string) => Promise.resolve(void removed.push(host)),
      },
      directory: {
        claimHost: (host: string) => Promise.resolve(void claimed.push(host)),
        releaseHost: (host: string) => Promise.resolve(void released.push(host)),
      },
    },
  });
  await setup(async ({ rt, launch, get, preview }) => {
    const { label } = await preview();
    await rt.call("computer.publish", { label, name: "shop" }, { actor: ana });
    const claim = (host: string, name = "shop", actor = ana) =>
      rt.call<{ domain: { _id: string; token: string }; records: unknown[] }>("domain.claim", {
        host,
        name,
      }, { actor });
    const { domain, records: needed } = await claim("Shop.Example.com");
    assertEquals(domain._id, "shop.example.com");
    assertMatch(domain.token, /^pairz-[0-9a-f]{32}$/);
    assertEquals(needed, [
      { type: "CNAME", name: "shop.example.com", value: "edge.apps.test" },
      { type: "TXT", name: "_pairz.shop.example.com", value: domain.token },
    ]);
    // Not yet: nothing answers there, and checking says why.
    assertEquals((await get("https://shop.example.com/")).status, 404);
    const verify = () =>
      rt.call<
        { found: boolean; why?: string; domain: { verified?: string; certificate?: string } }
      >(
        "domain.verify",
        { host: "shop.example.com" },
        { actor: ana },
      );
    const early = await verify();
    assertEquals(early.found, false);
    assertStringIncludes(early.why!, "_pairz.shop.example.com");
    records["_pairz.shop.example.com"] = ["something else", domain.token];
    const found = await verify();
    assertEquals([found.found, !!found.domain.verified, found.domain.certificate], [
      true,
      true,
      "pending",
    ]);
    assertEquals([added, claimed], [["shop.example.com"], ["shop.example.com"]]);
    assertEquals(await said(await get("https://shop.example.com/a")), [
      200,
      '{"path":"/a","port":5173}',
    ]);
    const here = (await rt.query<Preview[]>("preview.here", { in: launch }, { actor: bob }))[0];
    assertEquals(here.domains?.map((d) => [d._id, !!d.verified]), [["shop.example.com", true]]);
    const listed = await rt.call<{ domains: { _id: string }[] }>("domain.list", { in: launch }, {
      actor: bob,
    });
    assertEquals(listed.domains.map((d) => d._id), ["shop.example.com"]);
    assertEquals(
      (await rt.call<{ domains: unknown[] }>("domain.list", {}, { actor: eve })).domains,
      [],
    );

    // What can't be one: the app's domains, its own host; one already another name's; agents.
    for (const host of ["x.apps.test", "y.preview.test", "app.test", "nodot"]) {
      assertEquals(await codeOf(claim(host)), "invalid", host);
    }
    const second = await preview({ port: 4000 });
    await rt.call("computer.publish", { label: second.label, name: "blog" }, { actor: ana });
    assertEquals(await codeOf(claim("shop.example.com", "blog")), "conflict");
    assertEquals((await claim("shop.example.com")).domain._id, "shop.example.com");
    const agent: Actor = { kind: "agent", id: "assistant", for: ana };
    assertEquals(await codeOf(claim("a.example.com", "shop", agent)), "forbidden");
    assertEquals(await codeOf(claim("a.example.com", "shop", eve)), "not_found");

    // Taken away: no longer served, nor the org's, nor given TLS.
    await rt.call("domain.remove", { host: "shop.example.com" }, { actor: ana });
    assertEquals((await get("https://shop.example.com/")).status, 404);
    assertEquals([removed, released], [["shop.example.com"], ["shop.example.com"]]);
    // Unpublishing takes a name's domains with it.
    await claim("blog.example.com", "blog");
    records["_pairz.blog.example.com"] = [
      (await rt.call<{ domains: { _id: string; token: string }[] }>("domain.list", {}, {
        actor: ana,
      })).domains.find((d) => d._id === "blog.example.com")!.token,
    ];
    await rt.call("domain.verify", { host: "blog.example.com" }, { actor: ana });
    await rt.call("computer.unpublish", { label: second.label }, { actor: ana });
    assertEquals(
      (await rt.call<{ domains: unknown[] }>("domain.list", {}, { actor: ana })).domains,
      [],
    );
    assertEquals(removed, ["shop.example.com", "blog.example.com"]);
  }, [extras]);
});

test("without where a domain points (publish.cname), the app offers no custom domains", async () => {
  const { cname: _, ...without } = PUBLISH;
  await setup(
    async ({ rt, preview }) => {
      const { label } = await preview();
      await rt.call("computer.publish", { label, name: "shop" }, { actor: ana });
      let said = "";
      await rt.call("domain.claim", { host: "shop.example.com", name: "shop" }, { actor: ana })
        .catch((error: Error) => said = error.message);
      assertEquals(said, "Custom domains aren't offered here.");
    },
    [],
    without,
  );
});

test("where many orgs are served, labels and names are claimed as names: one across the app", async () => {
  const names = new Map<string, string>();
  const said: string[] = [];
  const dir = definePlugin({
    name: "directory-test",
    resources: {
      directory: {
        claimName: (name: string, claim?: { preview?: string }) =>
          Promise.resolve(void said.push(`claim ${name} ${claim?.preview}`)).then(() =>
            void names.set(name, "us")
          ),
        releaseName: (name: string) =>
          Promise.resolve(void said.push(`release ${name}`)).then(() => void names.delete(name)),
        releaseHost: (host: string) => Promise.resolve(void said.push(`release host ${host}`)),
        // Another org has "taken".
        nameFree: (name: string) => Promise.resolve(name !== "taken"),
      },
    },
  });
  await setup(async ({ rt, preview }) => {
    const { label } = await preview();
    assertEquals(said, [`claim ${label} ${label}`]);
    assertEquals(
      await codeOf(rt.call("computer.publish", { label, name: "taken" }, { actor: ana })),
      "conflict",
    );
    await rt.call("computer.publish", { label, name: "shop" }, { actor: ana });
    await rt.call("computer.publish", { label, name: "store" }, { actor: ana });
    assertEquals(said.slice(1), [`claim shop ${label}`, `claim store ${label}`, "release shop"]);
    // Previews made before, once, as a deploy starts: claimed again as names.
    said.length = 0;
    await rt.call("computer.claimNames", {});
    assertEquals(said, [`claim ${label} ${label}`, `claim store ${label}`]);
    // Taken away: its name and label go, and its host as claimed before names.
    said.length = 0;
    await rt.call("computer.unpreview", { label }, { actor: ana });
    assertEquals(said, [
      "release store",
      `release ${label}`,
      `release host ${label}.preview.test`,
      `release host ${label}.old.test`,
    ]);
  }, [dir]);
});

test("while it can't be served, a visitor is told why: offline at once, waking, starting", async () => {
  let wake: (computer: string) => Promise<unknown> = () => Promise.resolve(null);
  const woken: string[] = [];
  const cloud = definePlugin({
    name: "cloud-test",
    resources: { computerWake: { wake: "test.wake" } },
    actions: {
      "test.wake": defineAction({
        input: { type: "object", properties: { computer: { type: "string" } } },
        run: (_ctx, input) => {
          woken.push(input.computer!);
          return wake(input.computer!);
        },
      }),
    },
  });
  await setup(async ({ rt, computer, get, preview, laptop }) => {
    const { label } = await preview({ visibility: "link" });
    await rt.call("computer.publish", { label, name: "shop" }, { actor: ana });
    const page = { accept: "text/html,application/xhtml+xml", "sec-fetch-mode": "navigate" };

    // Its server isn't up yet: starting, for a page; a 503 to ask again, for a fetch.
    const starting = await get("https://shop.apps.test/down", page);
    assertEquals([starting.status, starting.headers.get("retry-after")], [503, "3"]);
    assertStringIncludes(await starting.text(), "Starting shop…");
    const fetched = await get("https://shop.apps.test/down");
    assertEquals([fetched.status, fetched.headers.get("content-type")], [
      503,
      "text/plain; charset=utf-8",
    ]);
    await fetched.body?.cancel();

    // Off, and the wake hook says it isn't one that sleeps (a person's own): offline, at once.
    await computer.worker.stop();
    const mine = () => rt.query<Computer[]>("computer.mine", {}, { actor: ana });
    for (let i = 0; i < 300 && (await mine())[0]?.online !== false; i++) {
      await new Promise((r) => setTimeout(r, 10));
    }
    const at = Date.now();
    const offline = await get("https://shop.apps.test/", page);
    assert(Date.now() - at < 1000, "at once");
    assertEquals([offline.status, offline.headers.get("retry-after")], [503, "30"]);
    assertStringIncludes(await offline.text(), "shop is offline");
    assertEquals(woken, [laptop._id]);

    // One that sleeps, waking a while: the page that reloads itself, and one wake for many visits.
    let woke = () => {};
    wake = () => new Promise((resolve) => woke = () => resolve({ awake: true }));
    const [first, second] = await Promise.all([
      get("https://shop.apps.test/", page),
      get("https://shop.more.test/", page),
    ]);
    for (const waiting of [first, second]) {
      assertEquals([waiting.status, waiting.headers.get("retry-after")], [503, "5"]);
      const html = await waiting.text();
      assertStringIncludes(html, "Waking up shop…");
      assertStringIncludes(html, '<meta http-equiv="refresh" content="5">');
    }
    assertEquals(woken.length, 2);
    woke();
  }, [cloud]);
});
