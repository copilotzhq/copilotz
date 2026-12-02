/**
 * The page's ticket for a connection (`POST /connect`): what keeps it from
 * one for now (the network gone, the server busy or restarting) it waits out
 * and asks again, so one such moment doesn't fail what the page shows; a
 * browser that's nobody gets nothing, and any other refusal is said.
 */
import { assert, assertEquals, assertRejects } from "@std/assert";
import { ticketFrom } from "../ticket.ts";
import { pause } from "../../../runtime/client.ts";
import { test } from "../../../testing/mod.ts";

const TICKET = { ticket: "t1", actor: { kind: "person", id: "ana" } };

/** A fetch that answers `/connect` with each of `answers` in turn: a status, or a failed fetch. */
function answering(...answers: (number | "offline")[]) {
  const asked: string[] = [];
  const send = (async (url: string | URL | Request, init?: RequestInit) => {
    asked.push(`${init?.method ?? "GET"} ${url}`);
    const next = answers.shift() ?? 200;
    if (next === "offline") throw new TypeError("Failed to fetch");
    const body = next === 200 ? TICKET : { error: next === 403 ? "Not let in" : "busy" };
    return new Response(JSON.stringify(body), {
      status: next,
      headers: { "content-type": "application/json" },
    });
  }) as typeof fetch;
  return { send, asked };
}

test("a ticket the network kept from the page is asked again until it's had", async () => {
  const { send, asked } = answering("offline", "offline", 200);
  assertEquals(await ticketFrom("/o/acme", send), TICKET);
  assertEquals(asked, Array(3).fill("POST /o/acme/connect"));
});

test("a busy or restarting server is asked again; a browser that's nobody gets nothing", async () => {
  const busy = answering(503, 502, 429, 200);
  assertEquals(await ticketFrom("", busy.send), TICKET);
  assertEquals(busy.asked.length, 4);
  const nobody = answering(401);
  assertEquals(await ticketFrom("", nobody.send), undefined);
  assertEquals(nobody.asked.length, 1);
});

test("any other refusal is said at once, as the runtime said it", async () => {
  const refused = answering(403);
  await assertRejects(() => ticketFrom("", refused.send), Error, "Not let in");
  assertEquals(refused.asked.length, 1);
});

test("a pause to try again ends at once when the browser is back online", async () => {
  // Where the global scope isn't an event target (Node), one stands in for the page's.
  const page = globalThis as unknown as Partial<EventTarget>;
  const own = new EventTarget();
  const had = typeof page.addEventListener === "function";
  if (!had) {
    page.addEventListener = own.addEventListener.bind(own);
    page.removeEventListener = own.removeEventListener.bind(own);
    page.dispatchEvent = own.dispatchEvent.bind(own);
  }
  try {
    const started = Date.now();
    const paused = pause(10_000);
    page.dispatchEvent!(new Event("online"));
    await paused;
    assert(Date.now() - started < 1_000, "it didn't wait out its 10 s");
  } finally {
    if (!had) {
      delete page.addEventListener;
      delete page.removeEventListener;
      delete page.dispatchEvent;
    }
  }
});
