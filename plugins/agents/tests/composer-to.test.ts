/**
 * Who what's typed goes to, as the composer shows it, and how its mentions are marked: the same
 * rule `chat.send` follows (the agents mentioned here; else the agent waiting on an answer from
 * you; else the chat's own), and a mention that goes whole with one Backspace, as in Slack.
 */
import { assertEquals } from "@std/assert";
import { test } from "../../../testing/mod.ts";
import { addressed, marked, unmention } from "../chat/views/web/agents.ts";

const here = ["north", "south", "east", "west"];

test("naming nobody, it goes to the chat's own agent", () => {
  assertEquals(addressed("hello", { here, usual: ["north"] }), { to: ["north"], why: "usual" });
  assertEquals(addressed("", { here, usual: [] }), { to: [], why: "usual" });
});

test("an agent waiting on an answer from you gets what you send naming nobody", () => {
  assertEquals(addressed("yes, go", { here, usual: ["north"], asking: "south" }), {
    to: ["south"],
    why: "asked",
  });
});

test("the agents here it mentions come first, once each, in order", () => {
  assertEquals(
    addressed("@east and @west, @east again", { here, usual: ["north"], asking: "south" }),
    {
      to: ["east", "west"],
      why: "named",
    },
  );
});

test("an @word that names no agent here is plain text", () => {
  assertEquals(addressed("mail me@x.com or @carla", { here, usual: ["north"] }), {
    to: ["north"],
    why: "usual",
  });
});

test("mentions are marked; the rest stays as typed", () => {
  assertEquals(marked("hi @north, ask @carla and @south", here), [
    { text: "hi " },
    { text: "@north", mention: true },
    { text: ", ask @carla and " },
    { text: "@south", mention: true },
  ]);
  assertEquals(marked("@east", here), [{ text: "@east", mention: true }]);
  assertEquals(marked("", here), [{ text: "" }]);
  assertEquals(marked("me@north.com", here), [{ text: "me@north.com" }]);
});

test("Backspace right after a mention takes it whole", () => {
  assertEquals(unmention("ask @north", 10, here), { text: "ask ", caret: 4 });
  assertEquals(unmention("@south what now", 6, here), { text: " what now", caret: 0 });
});

test("Backspace anywhere else is a plain Backspace", () => {
  assertEquals(unmention("ask @north ", 11, here), undefined); // after the space
  assertEquals(unmention("ask @nor", 8, here), undefined); // no agent
  assertEquals(unmention("ask @north", 8, here), undefined); // inside it
  assertEquals(unmention("ask @carla", 10, here), undefined); // nobody here
});
