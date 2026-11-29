/**
 * Threads under a message on the web. By default (chats), a message an agent
 * asked from in a side thread says so, its replies beside the conversation,
 * and nothing offers to reply in a thread. With channels (`threads.replies:
 * "folded"`), the message says how many replies and who wrote them, opening
 * them beside it, and every message of the channel offers "Reply in thread";
 * one said in a thread too says so. In Portuguese too.
 */
import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { setWords } from "../../../hosts/web/mod.ts";
import { wordsOf } from "../../../hosts/web/words.ts";
import { ptBR } from "../../../hosts/web/pt-br/mod.ts";
import { test } from "../../../testing/mod.ts";
import { chatChannels, chatChannelsPtBR } from "../chat/channels.ts";
import { chatWeb } from "../chat/web.tsx";
import type { Message } from "../chat/collections/message.ts";
import { messageView } from "../chat/views/web/message.tsx";
import { hangs, rootOf } from "../chat/views/web/replies.tsx";
import { threadsOf } from "../chat/shared/threads.ts";
import { merge } from "../../../runtime/registry.ts";

const at = new Date().toISOString();
const html = (node: ReactNode) => renderToStaticMarkup(<>{node}</>);
const resourcesOf = (plugins: Parameters<typeof merge>[0]) =>
  merge(plugins, { elsewhere: true }).resources;

// deno-lint-ignore no-explicit-any
function viewCtx(hints: Record<string, unknown>): any {
  return {
    hints,
    resources: {},
    viewer: { name: "ana", label: "Ana" },
    call: () => Promise.resolve({}),
    show: () => null,
    db: {
      collection: () => ({
        query: () => ({ value: [] }),
        find: () => ({ value: [] }),
        findOne: () => ({ value: null }),
      }),
    },
  };
}

const asked: Message = {
  _id: "m1",
  thread: "c1",
  from: "lead",
  to: ["scout"],
  text: "Can you check?",
  subthread: "m1:sub",
  at,
} as Message;
const plain: Message = { _id: "m2", thread: "c1", from: "bob", to: [], text: "Hi", at } as Message;

test("threads fold only where an app says so: channels do, chats don't", () => {
  assertEquals(threadsOf({ resources: resourcesOf([chatWeb]) }).replies, "inline");
  assertEquals(threadsOf({ resources: resourcesOf([chatWeb, chatChannels]) }).replies, "folded");
});

test("by default, a side thread's ask says so, and nothing offers a thread", () => {
  const drawn = html(messageView(asked, viewCtx({ thread: "c1" })));
  assertStringIncludes(drawn, "Asked in a side thread");
  assert(!drawn.includes("msg-replies"), drawn);
  assert(!html(messageView(plain, viewCtx({ thread: "c1" }))).includes("Reply in thread"));
});

test("folded: how many replies and who, opening them; Reply in thread on the channel's messages", () => {
  const replies = { count: 3, at, who: ["Scout", "Ana"], writing: true };
  const drawn = html(messageView(asked, viewCtx({ thread: "c1", folded: true, replies })));
  assertStringIncludes(drawn, "msg-replies");
  assertStringIncludes(drawn, "3 replies");
  assertStringIncludes(drawn, "Scout, Ana");
  assertStringIncludes(drawn, "writing…");
  assert(!drawn.includes("Asked in a side thread"), drawn);
  // A thread with no replies yet still opens.
  const none = html(messageView(asked, viewCtx({ thread: "c1", folded: true })));
  assertStringIncludes(none, "msg-replies");
  // Every message of the channel offers one; one with a thread already, its replies instead.
  const offered = html(messageView(plain, viewCtx({ thread: "c1", folded: true, reply: true })));
  assertStringIncludes(offered, "Reply in thread");
  // Said in a thread, and here too: it says so.
  const copy = { ...plain, _id: "m3", to: [], also: "m2:sub" } as Message;
  assertStringIncludes(
    html(messageView(copy, viewCtx({ thread: "c1", folded: true }))),
    "Replied in a thread",
  );
});

test("a thread under a message is its subthread, nothing else", () => {
  assertEquals(rootOf("m1:sub"), "m1");
  assertEquals(rootOf("c1"), undefined);
  assert(hangs({ _id: "m1:sub", fork: true, parent: { thread: "c1", message: "m1" } }));
  assert(!hangs({ _id: "f1", fork: true, parent: { thread: "c1", message: "m1" } }));
  assert(!hangs({ _id: "c1" }));
});

test("in Portuguese", () => {
  setWords(wordsOf([ptBR, chatWeb, chatChannels, chatChannelsPtBR]));
  try {
    const replies = { count: 2, at, who: ["Scout"], writing: false };
    assertStringIncludes(
      html(messageView(asked, viewCtx({ thread: "c1", folded: true, replies }))),
      "2 respostas",
    );
    assertStringIncludes(
      html(messageView(plain, viewCtx({ thread: "c1", folded: true, reply: true }))),
      "Responder na conversa",
    );
  } finally {
    setWords({});
  }
});
