/**
 * Channels on the web: one setting (the page's `threads` resource) between
 * today's chats and a space's channels. By default nothing changes: "New
 * chat" in the sidebar, a chat's header and the palette, and home a fresh
 * composer. With `chatChannels`: none of those; under a space its channels,
 * by name, its starter first, with "Add channel" (by name; one already there
 * opens instead); its Channels tab lists them, then every other thread
 * folded apart, read only once unfolded; a channel's header says `#`, and
 * the starter's menu neither moves nor archives it; home goes on to where
 * the space opens, in place of itself. In Portuguese too.
 */
import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  LazyView,
  Menu,
  type MenuItem,
  type PaletteGroup,
  setWords,
} from "../../../hosts/web/mod.ts";
import { wordsOf } from "../../../hosts/web/words.ts";
import { ptBR } from "../../../hosts/web/pt-br/mod.ts";
import { test } from "../../../testing/mod.ts";
import { chatChannels, chatChannelsPtBR } from "../chat/channels.ts";
import { chatWeb } from "../chat/web.tsx";
import { addStep, byName, sameName } from "../chat/views/web/add.tsx";
import { chatsView } from "../chat/views/web/chats.tsx";
import { Header } from "../chat/views/web/header.tsx";
import { homeView } from "../chat/views/web/home.tsx";
import type { Listed } from "../chat/views/web/listed.ts";
import { newThreadRailView, newThreadView } from "../chat/views/web/new-thread.tsx";
import { chatPaletteView } from "../chat/views/web/palette.tsx";
import { recentView } from "../chat/views/web/recent.tsx";
import { renameStep } from "../chat/views/web/rename.tsx";
import { starterOf } from "../chat/shared/threads.ts";
import { merge } from "../../../runtime/registry.ts";

const at = new Date().toISOString();
const html = (node: ReactNode) => renderToStaticMarkup(<>{node}</>);

function elements(node: unknown, type: unknown): ReactElement<Record<string, unknown>>[] {
  if (Array.isArray(node)) return node.flatMap((n) => elements(n, type));
  if (!isValidElement(node)) return [];
  const el = node as ReactElement<Record<string, unknown>>;
  const inside = elements(el.props.children, type);
  return el.type === type ? [el, ...inside] : inside;
}

/** The page's resources, as its plugins merge them. */
const resourcesOf = (plugins: Parameters<typeof merge>[0]) =>
  merge(plugins, { elsewhere: true }).resources;
const CHATS = resourcesOf([chatWeb]);
const CHANNELS = resourcesOf([chatWeb, chatChannels]);

function calls() {
  const made: [string, unknown][] = [];
  const call = <R,>(action: string, input?: unknown) => {
    made.push([action, input]);
    return Promise.resolve({ thread: "new-1" } as R);
  };
  return { made, call };
}

const thread = (id: string, more: Partial<Listed> = {}): Listed =>
  ({
    _id: id,
    title: id,
    at,
    in: "s1",
    agents: [],
    messages: 2,
    ...more,
  }) as Listed;

const SPACE = { _id: "s1", name: "Launch", kind: "shared" };

/** A View context: `rows` for every thread query (noted), the space for every space read. */
// deno-lint-ignore no-explicit-any
function viewCtx(resources: any, rows: unknown, hints: Record<string, unknown> = {}) {
  const asked: unknown[] = [];
  const { made, call } = calls();
  const ctx = {
    hints,
    resources,
    viewer: { name: "ana", label: "Ana" },
    call,
    show: () => null,
    db: {
      collection: (name: string) => ({
        query: (q: string, params: unknown) => {
          asked.push([name, q, params]);
          if (name === "welcome") return { value: { seen: true } };
          if (name === "thread" && q === "agents") return { value: { here: [], default: [] } };
          return { value: rows };
        },
        find: () => ({ value: name === "space" ? [SPACE] : rows }),
        findOne: () => ({ value: name === "space" ? SPACE : null }),
      }),
    },
  };
  // deno-lint-ignore no-explicit-any
  return { ctx: ctx as any, asked, made };
}

const itemsOf = (node: unknown) =>
  (elements(node, Menu)[0].props.items as (MenuItem | "separator")[])
    .filter((i): i is MenuItem => i !== "separator");

test("by default, nothing changes: New chat in the sidebar, on the rail and in a chat's header", () => {
  const { ctx } = viewCtx(CHATS, []);
  assertStringIncludes(html(newThreadView({}, ctx)), "New chat");
  assert(newThreadRailView({}, ctx) !== null);
  const header = Header({
    title: "Plan",
    thread: "t1",
    people: [],
    fresh: "/?in=s1",
    call: calls().call,
  });
  assertStringIncludes(html(header), "New chat");
  assertEquals(itemsOf(header).map((i) => i.label), [
    "Rename…",
    "Move to another space…",
    "New chat",
  ]);
});

test("with channels: no New chat in the sidebar, the rail or a channel's header", () => {
  const { ctx } = viewCtx(CHANNELS, []);
  assertEquals(newThreadView({}, ctx), null);
  assertEquals(newThreadRailView({}, ctx), null);
  const header = Header({
    title: "general",
    thread: starterOf("s1"),
    people: [],
    call: calls().call,
    named: true,
    channel: true,
    starter: true,
    archive: { archived: false, latest: "m1" },
  });
  const drawn = html(header);
  assert(!drawn.includes("New chat"), drawn);
  // Its starter is neither moved nor archived: it's where the space opens.
  assertEquals(itemsOf(header).map((i) => i.label), ["Rename…"]);
  // Another channel is.
  const launch = Header({
    title: "launch",
    thread: "c1",
    people: [],
    call: calls().call,
    named: true,
    channel: true,
    archive: { archived: false, latest: "m1" },
  });
  assertEquals(itemsOf(launch).map((i) => i.label), [
    "Rename…",
    "Move to another space…",
    "Archive",
  ]);
});

test("with channels, under a space: its channels by name, the starter first, then Add channel", () => {
  setWords(wordsOf([chatWeb, chatChannels]));
  try {
    const rows = [
      thread("zeta", { channel: true }),
      thread(starterOf("s1"), { title: "general", channel: true, starter: true }),
      thread("Alpha", { channel: true }),
    ];
    const { ctx, asked } = viewCtx(CHANNELS, rows);
    const drawn = html(recentView({ _id: "s1" }, ctx));
    const order = ["general", "Alpha", "zeta", "Add channel", "All channels"]
      .map((word) => drawn.indexOf(word));
    assert(order.every((at, i) => at >= 0 && (i === 0 || at > order[i - 1])), drawn);
    assert(asked.some((a) => JSON.stringify(a).includes('"channel":true')));
    // By default, the latest five chats, as before.
    const before = viewCtx(CHATS, rows);
    recentView({ _id: "s1" }, before.ctx);
    assert(
      before.asked.some((a) => JSON.stringify(a) === '["thread","recent",{"limit":5,"in":"s1"}]'),
    );
  } finally {
    setWords({});
  }
});

test("the Channels tab: channels by name, Add channel, then other threads folded, read only unfolded", () => {
  setWords(wordsOf([chatWeb, chatChannels]));
  try {
    const rows = [
      thread("launch", { channel: true }),
      thread(starterOf("s1"), { title: "general", channel: true, starter: true }),
    ];
    const { ctx } = viewCtx(CHANNELS, rows, { mode: "page" });
    const drawn = html(chatsView({ _id: "s1" }, ctx));
    assertStringIncludes(drawn, "Channels");
    assertStringIncludes(drawn, "Add channel");
    assertStringIncludes(drawn, "Other conversations");
    assert(drawn.indexOf("general") < drawn.indexOf("launch"), "the starter first");
    // Folded: nothing of the others is read.
    assertEquals(elements(chatsView({ _id: "s1" }, ctx), LazyView).length, 0);
  } finally {
    setWords({});
  }
});

test("adding a channel: by name, made a channel, opened; a name already there opens that one", async () => {
  const { made, call } = calls();
  const step = addStep({
    space: "s1",
    name: "Launch",
    personal: false,
    existing: [{ _id: "c1", title: "Design" }],
    call,
  });
  const offered = (typed: string) => (step.items!(typed) as PaletteGroup[]).flatMap((g) => g.items);
  assertEquals(offered("  "), []);
  const taken = offered("# design ");
  assertEquals(taken.length, 1);
  assertEquals(taken[0].href, "/thread/c1?in=s1");
  const fresh = offered("  Q3   launch ");
  // Where it goes once made: noted, not followed (no page here).
  const went: string[] = [];
  const g = globalThis as unknown as { location?: unknown };
  const before = g.location;
  g.location = { assign: (path: string) => went.push(path) };
  try {
    await fresh[0].run!({} as never);
  } finally {
    g.location = before;
  }
  assertEquals(went, ["/thread/new-1?in=s1"]);
  assertEquals(made, [["chat.open", { in: "s1", title: "Q3 launch", channel: true }]]);
  assert(sameName("Café", "#cafe"));
  assertEquals(
    byName([
      { title: "b" },
      { title: "general", starter: true },
      { title: "A" },
      { title: "item 10" },
      { title: "item 9" },
    ]).map((t) => t.title),
    ["general", "A", "b", "item 9", "item 10"],
  );
});

test("renaming where threads are channels makes it one; elsewhere, only renames", async () => {
  const { made, call } = calls();
  for (const channel of [true, false]) {
    const step = renameStep({ thread: "t1", title: "old", call, channel });
    const [item] = (step.items!("new") as PaletteGroup[]).flatMap((g) => g.items);
    await item.run!({} as never);
  }
  assertEquals(made, [
    ["chat.rename", { thread: "t1", title: "new", channel: true }],
    ["chat.rename", { thread: "t1", title: "new" }],
  ]);
});

test("home, with channels, goes on to the space's channel instead of a fresh composer", () => {
  const rows = [thread("launch", { channel: true })];
  const landing = html(homeView({}, viewCtx(CHANNELS, rows, { in: "s1" }).ctx));
  assertStringIncludes(landing, "Opening Launch");
  assert(!landing.includes("<textarea"), "no composer");
  // By default, home as before: its greeting and where you type.
  const home = html(homeView({}, viewCtx(CHATS, rows, { in: "s1" }).ctx));
  assertStringIncludes(home, "What are we working on in");
  // Asked for an agent (`?to=`), home stays home.
  const asking = html(
    homeView({}, viewCtx(CHANNELS, rows, { in: "s1", query: { to: "maya" } }).ctx),
  );
  assertStringIncludes(asking, "What are we working on in");
});

test("the palette, with channels: Add channel where the person is, no New chat", () => {
  setWords(wordsOf([chatWeb, chatChannels]));
  try {
    const { ctx } = viewCtx(CHANNELS, [thread("launch", { channel: true })], { in: "s1" });
    const labels = (chatPaletteView({}, ctx) ?? []).flatMap((g) => g.items.map((i) => i.label));
    assert(labels.includes("Add channel"), labels.join());
    assert(!labels.includes("New chat") && !labels.includes("New chat in…"), labels.join());
    const before = viewCtx(CHATS, [thread("launch")], { in: "s1" });
    const plain = (chatPaletteView({}, before.ctx) ?? []).flatMap((g) =>
      g.items.map((i) => i.label)
    );
    assert(plain.includes("New chat in…"), plain.join());
  } finally {
    setWords({});
  }
});

test("in Portuguese: canais", () => {
  setWords(wordsOf([ptBR, chatWeb, chatChannels, chatChannelsPtBR]));
  try {
    const rows = [thread(starterOf("s1"), { title: "geral", channel: true, starter: true })];
    const drawn = html(recentView({ _id: "s1" }, viewCtx(CHANNELS, rows).ctx));
    assertStringIncludes(drawn, "Adicionar canal");
    assertStringIncludes(drawn, "Todos os canais");
    const tab = html(chatsView({ _id: "s1" }, viewCtx(CHANNELS, rows, { mode: "page" }).ctx));
    assertStringIncludes(tab, "Outras conversas");
    assertEquals(
      (resourcesOf([chatWeb, chatChannels, chatChannelsPtBR]).spaceTabs as Record<
        string,
        { title: string }
      >)
        .chats.title,
      "Canais",
    );
  } finally {
    setWords({});
  }
});
