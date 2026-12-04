/**
 * Platform staff in a customer's org (the app's support access: a person
 * marked `staff`, not one of the org's people): an agent working for them on
 * a computer that isn't theirs asks the computer's owner before every piece
 * of work, whatever the computer asks and whatever its owner let before,
 * once or no, each call its own yes; staff can't answer it, and they change
 * nothing on it from its panel. The org's own people work as the computer
 * says, as ever.
 */
import { assert, assertEquals, assertRejects, assertStringIncludes } from "@std/assert";
import { type Actor, createRuntime, definePlugin } from "../../../runtime/mod.ts";
import { memoryStore } from "../../../stores/memory/mod.ts";
import models, { type LlmAdapter, type LlmMessage } from "../../models/mod.ts";
import {
  type Approval,
  chat,
  type Message,
  type Prompt,
  type Step,
} from "../../agents/chat/mod.ts";
import { access } from "../../access/mod.ts";
import { join } from "../../access/tests/join.ts";
import { type Computer, computers, type Desk } from "../mod.ts";
import { WORK } from "../computers/shared/workloads.ts";
import { test } from "../../../testing/mod.ts";
import { fakeComputer } from "./fake-computer.ts";

const ana: Actor = { kind: "person", id: "ana" };
const bob: Actor = { kind: "person", id: "bob" };
/** Staff, in ana's org: not one of its people. */
const fs: Actor = { kind: "person", id: "fs", staff: true };
const text = (m: LlmMessage) => "text" in m ? m.text ?? "" : "";

/** The agent, as a script: it runs what it's asked ("run ls"), then says what its tool answered. */
const script: LlmAdapter = {
  async *generate({ messages }) {
    const last = messages.at(-1)!;
    if (last.role === "tool") {
      yield { type: "text", text: `tool said: ${text(last)}` };
      return;
    }
    const asked = [...messages].reverse().map(text).find((t) => /run (.+)$/.test(t));
    const command = asked?.match(/run (.+)$/)?.[1];
    if (!command) {
      yield { type: "text", text: "nothing to run" };
      return;
    }
    yield {
      type: "tool_call",
      call: { id: crypto.randomUUID(), name: "terminal", input: { command } },
    };
  },
};

const app = definePlugin({
  name: "app",
  resources: {
    shared: { thread: {}, message: {} },
    provider: { script: { adapter: "script" } },
    agents: {
      assistant: {
        instructions: "Hands.",
        model: "script/assistant",
        default: true,
        tools: ["terminal"],
      },
    },
  },
  adapters: { llm: { script } },
});

type Setup = {
  rt: Awaited<ReturnType<typeof createRuntime>>;
  topic: string;
  /** Ana's Personal space. */
  space: string;
  until(check: () => Promise<boolean>, what: string): Promise<void>;
};

async function setup(fn: (s: Setup) => Promise<void>) {
  const topic = `staff-asks.${crypto.randomUUID()}`;
  const rt = await createRuntime({
    store: memoryStore(),
    plugins: [models, chat, ...access, computers, app],
    transports: [{ type: "in-process", config: { topic } }],
  });
  const until = async (check: () => Promise<boolean>, what: string) => {
    for (let i = 0; i < 300 && !await check(); i++) await new Promise((r) => setTimeout(r, 10));
    assert(await check(), what);
  };
  try {
    const { space } = await rt.call<{ space: string }>("space.personal", {}, { actor: ana });
    await fn({ rt, topic, space, until });
  } finally {
    await rt.close();
  }
}

/** Ana's cloud computer, made by the app asking nothing (`approve: []`), online. */
async function cloudComputer(s: Setup) {
  const { id } = await s.rt.call<{ id: string }>("computer.provision", {
    owner: "ana",
    name: "cloudbox",
    approve: [],
  });
  const { code } = await s.rt.call<{ code: string }>("computer.enrollment", { computer: id });
  const computer = fakeComputer(s.topic, `code:${code}`);
  await computer.worker.ready;
  await s.until(
    async () => (await s.rt.query<Computer[]>("computer.mine", {}, { actor: ana }))[0]?.online,
    "it came",
  );
  return computer;
}

/** Ana's own computer, connected with a code: it asks before commands, jobs and writes. */
async function laptop(s: Setup) {
  const { code } = await s.rt.call<{ code: string }>("computer.code", {}, { actor: ana });
  const computer = fakeComputer(s.topic, `code:${code}`);
  await computer.worker.ready;
  await s.until(
    async () => (await s.rt.query<Computer[]>("computer.mine", {}, { actor: ana }))[0]?.online,
    "it came",
  );
  return computer;
}

const ranOn = (computer: ReturnType<typeof fakeComputer>) =>
  computer.asked.filter((a) => a.work === WORK.terminal).map((a) =>
    String((a.input as { stdin?: string }).stdin)
  );

/** Someone's message, in a space (a new chat) or a chat; its turns done. */
async function say(s: Setup, by: Actor, said: string, where: { in?: string; thread?: string }) {
  const { thread } = await s.rt.call<{ thread: string }>("chat.send", { text: said, ...where }, {
    actor: by,
  });
  await s.rt.idle();
  return thread;
}

const pending = (s: Setup, who: Actor) =>
  s.rt.query<Approval[]>("approval.pending", {}, { actor: who });

test("staff's agent on a customer's computer that asks nothing: its owner says yes to each call, once", async () => {
  await setup(async (s) => {
    const computer = await cloudComputer(s);
    const [desk] = await s.rt.query<Desk[]>("desk.here", { in: s.space }, { actor: ana });
    assertEquals([desk.approve, desk.answers], [[], "asker"]);

    // What the agent knows: whose computer it is, and that its owner says yes to each step.
    const thread = await say(s, fs, "run ls", { in: s.space });
    const prompt = await s.rt.query<Prompt>("thread.prompt", { thread, agent: "assistant" }, {
      actor: fs,
    });
    const knows = prompt.turn.map((c) => c.text).find((t) =>
      t.startsWith('<context name="computer">')
    );
    assertStringIncludes(knows!, "fs is here as staff, and this computer is ana's");
    assertStringIncludes(knows!, "ana says yes, each time");

    // Nothing ran: ana is asked, once or no, though her computer asks nothing.
    assertEquals(ranOn(computer), []);
    const [asked] = await pending(s, ana);
    assertEquals(
      [asked.owner, asked.for, asked.work, asked.detail, asked.answers],
      ["ana", "fs", "terminal", "ls", ["once", "deny"]],
    );
    // The agent tells fs it waits for ana's yes; its question says she answers.
    const said = await s.rt.query<Message[]>("message.history", { thread }, { actor: fs });
    const question = said.find((m) => m._id === asked.question)!;
    assertEquals([question.from, question.to], ["assistant", ["fs"]]);
    assertStringIncludes(question.text!, "May I run this on ana's computer? ana answers.");
    const step = said.find((m) => m.from === "assistant" && m.toolCalls?.length)!;
    assertStringIncludes((step.toolCalls as Step[])[0].output, "Waiting for ana's yes");

    // Fs can't answer it: it isn't theirs.
    assertEquals(await pending(s, fs), []);
    assertEquals(
      await s.rt.call("chat.approve", { approval: asked._id, answer: "once" }, { actor: fs }),
      { answered: false },
    );
    // Ana can't let it beyond this once.
    await assertRejects(
      () => s.rt.call("chat.approve", { approval: asked._id, answer: "always" }, { actor: ana }),
      Error,
      "allow it once, or not",
    );
    assertEquals(ranOn(computer), []);

    // Her yes, once: that call runs, and the turn goes on, as fs's.
    await s.rt.call("chat.approve", { approval: asked._id, answer: "once" }, { actor: ana });
    await s.rt.idle();
    assertEquals(ranOn(computer), ["ls"]);
    const after = await s.rt.query<Message[]>("message.history", { thread }, { actor: fs });
    assertStringIncludes(after.at(-1)!.text!, "tool said: ");
    assertStringIncludes(after.at(-1)!.text!, "ran ls");
    assertEquals(after.at(-1)!.to, ["fs"]);

    // The next call asks again; a no stops it.
    await say(s, fs, "run pwd", { thread });
    assertEquals(ranOn(computer), ["ls"]);
    const [next] = await pending(s, ana);
    assertEquals([next.detail, next.answers], ["pwd", ["once", "deny"]]);
    await s.rt.call("chat.approve", { approval: next._id, answer: "deny" }, { actor: ana });
    await s.rt.idle();
    assertEquals(ranOn(computer), ["ls"]);
    const told = await s.rt.query<Message[]>("message.history", { thread }, { actor: fs });
    assertStringIncludes(told.at(-1)!.text!, "No: ana said no to run this on ana's computer: pwd");

    // Ana's own agent works on it at once, as her computer says.
    await say(s, ana, "run whoami", { in: s.space });
    assertEquals(ranOn(computer), ["ls", "whoami"]);
    assertEquals(await pending(s, ana), []);

    await computer.worker.stop();
  });
});

test("an owner's standing yes doesn't let staff's agent through; the org's people work as ever", async () => {
  await setup(async (s) => {
    const computer = await laptop(s);
    // Ana's agent asks her, and staff's asks her too.
    await say(s, ana, "run df", { in: s.space });
    await say(s, fs, "run ls", { in: s.space });
    const asked = await pending(s, ana);
    const by = (detail: string) => asked.find((a) => a.detail === detail)!;
    assertEquals(by("df").answers, ["once", "thread", "always", "deny"]);
    assertEquals([by("ls").for, by("ls").answers], ["fs", ["once", "deny"]]);

    // Her yes, always, to her own: it runs, and so does what she asks next; staff's still waits.
    await s.rt.call("chat.approve", { approval: by("df")._id, answer: "always" }, { actor: ana });
    await s.rt.idle();
    await say(s, ana, "run uptime", { in: s.space });
    assertEquals(ranOn(computer), ["df", "uptime"]);
    assertEquals((await pending(s, ana)).map((a) => a.detail), ["ls"]);

    // A new call of staff's asks too.
    await say(s, fs, "run pwd", { in: s.space });
    assertEquals((await pending(s, ana)).map((a) => a.detail).sort(), ["ls", "pwd"]);
    assertEquals(ranOn(computer), ["df", "uptime"]);

    // Bob, one of the org's people, works on it in a space of theirs as it says: his own yes.
    const { space: launch } = await s.rt.call<{ space: string }>("space.create", {
      name: "Launch",
    }, { actor: ana });
    await join(s.rt, launch, bob, "editor", ana);
    const [mine] = await s.rt.query<Computer[]>("computer.mine", {}, { actor: ana });
    await s.rt.call("computer.share", { computer: mine._id, in: launch }, { actor: ana });
    await say(s, bob, "run date", { in: launch });
    const [his] = await pending(s, bob);
    assertEquals([his.owner, his.for, his.answers], ["bob", "bob", [
      "once",
      "thread",
      "always",
      "deny",
    ]]);

    await computer.worker.stop();
  });
});

test("staff change nothing on a customer's computer from its panel; they look", async () => {
  await setup(async (s) => {
    const computer = await cloudComputer(s);
    const [desk] = await s.rt.query<Desk[]>("desk.here", { in: s.space }, { actor: ana });
    const refused = (work: string) =>
      s.rt.call("computer.work", { desk: desk._id, work, input: { stdin: "ls" } }, { actor: fs })
        .then(
          () => "ran",
          (error) => [(error as { code?: string }).code, (error as Error).message],
        );
    for (const work of ["terminal", "jobs.start", "files.write"]) {
      const [code, message] = await refused(work) as string[];
      assertEquals(code, "forbidden");
      assertStringIncludes(message, "as staff, you can't change anything on it yourself");
    }
    const upload = await s.rt.call("computer.upload", { desk: desk._id, path: "a.txt" }, {
      actor: fs,
    }).then(() => "done", (error) => (error as { code?: string }).code);
    assertEquals(upload, "forbidden");
    assertEquals(ranOn(computer), []);

    // Reading is theirs, as anyone's who reaches the space.
    await s.rt.call("computer.work", { desk: desk._id, work: "files.list", input: {} }, {
      actor: fs,
    });
    assert(computer.asked.some((a) => a.work === WORK.filesList), "listed");
    // Ana works on it as ever.
    await s.rt.call("computer.work", { desk: desk._id, work: "terminal", input: { stdin: "ls" } }, {
      actor: ana,
    });
    assertEquals(ranOn(computer), ["ls"]);

    await computer.worker.stop();
  });
});
