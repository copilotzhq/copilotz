/**
 * Threads under a message, as channels show them (`threads.replies:
 * "folded"`): the message says "3 replies · Ana, Maya · 10:42" and opens
 * them in a lane beside the conversation (over it on a phone, with a way
 * back), the staff notes' lane's place. The lane (kind `chat.replies`, item
 * the message `{ _id }`, hints `{ in, channel, name }`) shows the message, its
 * replies, what agents write there, and where you type: the first reply makes
 * the thread (`chat.send`'s `under`), and "Also send to #name" says it in the
 * channel too. Opened as a page (a notification's tap), a thread says what
 * it's in, with the way back. Which thread is open is the page's, per
 * conversation: nothing is kept.
 */
import { type ReactNode, useSyncExternalStore } from "react";
import type { ViewContext } from "../../../../../runtime/mod.ts";
import { Button, Icon, IconButton, LazyView } from "../../../../../hosts/web/mod.ts";
import type { Message } from "../../collections/message.ts";
import type { Thread } from "../../collections/thread.ts";
import { subthreadOf } from "../../shared/chat-of.ts";
import { talk } from "./conversation.tsx";
import { NotesLoading, pathOf } from "./notes-lane.tsx";
import { STYLE } from "./style.ts";
import { say } from "./words.ts";

const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
const changed = () => {
  for (const listener of listeners) listener();
};

/** The message whose thread is open beside each conversation, by the conversation's id. */
const open = new Map<string, string>();
/** Threads whose next reply goes to their channel too ("Also send to #name"). */
const also = new Set<string>();

export function openReplies(conversation: string, message: string): void {
  open.set(conversation, message);
  changed();
}

export function closeReplies(conversation: string): void {
  open.delete(conversation);
  changed();
}

/** The message whose thread is open beside `conversation`, for a component. */
export function useReplies(conversation: string): string | undefined {
  const get = () => open.get(conversation);
  return useSyncExternalStore(subscribe, get, get);
}

/** The message a thread hangs from, by the thread's id (`<message>:sub`). */
export const rootOf = (thread: string): string | undefined =>
  thread.endsWith(":sub") ? thread.slice(0, -":sub".length) : undefined;

/** Whether `thread` hangs from a message: a subthread, not another fork. */
export const hangs = (thread: Pick<Thread, "_id" | "fork" | "parent">): boolean =>
  !!thread.fork && !!thread.parent && thread._id === subthreadOf(thread.parent.message);

/** Under a message: how many replies, who wrote them, when last, and whether an agent writes. */
export type Replies = { count: number; at?: string; who: string[]; writing: boolean };

/** What a message with a thread shows under it, opening it beside. */
export function RepliesButton(
  { replies, open: show }: { replies: Replies; open(): void },
): ReactNode {
  return (
    <button type="button" className="msg-replies" onClick={show}>
      <Icon name="branch" size={14} />
      <b>
        {replies.count ? say("repliesCount", { count: replies.count }) : say("askedInSideThread")}
      </b>
      {replies.who.length ? <span>{replies.who.join(", ")}</span> : null}
      {replies.writing ? <span className="msg-replies-live">{say("writingReply")}</span> : null}
    </button>
  );
}

/** The conversation's lane with the thread open: its head, then the thread. */
export function RepliesLane(
  { conversation, message, space, name }: {
    conversation: string;
    message: string;
    space?: string;
    name: string;
  },
): ReactNode {
  return (
    <aside className="notes-lane thread-lane" aria-label={say("threadTitle")}>
      <header className="notes-head">
        <IconButton
          icon="chevron-left"
          size="sm"
          label={say("threadClose")}
          className="thread-back"
          onClick={() => closeReplies(conversation)}
        />
        <div className="notes-head-text">
          <h2>{say("threadTitle")}</h2>
          <p>{say("threadIn", { name })}</p>
        </div>
        <IconButton
          icon="external"
          size="sm"
          label={say("threadAsPage")}
          href={pathOf(subthreadOf(message), space)}
        />
        <IconButton
          icon="close"
          size="sm"
          label={say("threadClose")}
          className="thread-close"
          onClick={() => closeReplies(conversation)}
        />
      </header>
      <div className="notes-body">
        <LazyView
          key={message}
          kind="chat.replies"
          item={{ _id: message }}
          hints={{ ...(space ? { in: space } : {}), name }}
          fallback={<NotesLoading />}
        />
      </div>
    </aside>
  );
}

/** Under where you type in a thread: whether the reply goes to the channel too. */
function AlsoSend({ thread, name }: { thread: string; name: string }): ReactNode {
  const get = () => also.has(thread);
  const on = useSyncExternalStore(subscribe, get, get);
  return (
    <label className="thread-also">
      <input
        type="checkbox"
        checked={on}
        onChange={(e) => {
          if (e.currentTarget.checked) also.add(thread);
          else also.delete(thread);
          changed();
        }}
      />
      {say("alsoSendTo", { name })}
    </label>
  );
}

/** What a thread under `root` sends with each reply: under it, and to its channel once if asked. */
const sendingUnder = (root: string, thread: string) => () => {
  const once = also.delete(thread);
  if (once) changed();
  return { under: root, ...(once ? { also: true } : {}) };
};

/**
 * A thread, from the message it hangs from (`talk`'s, with that message
 * first): for the lane, and for the thread opened as a page.
 */
export function threadTalk(
  ctx: ViewContext<ReactNode>,
  o: { root: string; thread: Thread | null; in?: string; name: string; autoFocus?: boolean },
) {
  const id = subthreadOf(o.root);
  const first = o.thread
    ? undefined
    : ctx.db.collection<Message>("message").findOne({ _id: o.root }).value;
  return talk(ctx, {
    id,
    thread: o.thread,
    ...(o.in ? { in: o.in } : {}),
    root: o.root,
    placeholder: say("replyPlaceholder"),
    note: <AlsoSend thread={id} name={o.name} />,
    // Before its first reply: the message alone, where the thread will be.
    empty: first ? ctx.show("web.message", first, { thread: first.thread }) : <NotesLoading />,
    made: () => Promise.resolve(id),
    sendWith: sendingUnder(o.root, id),
    ...(o.autoFocus !== undefined ? { autoFocus: o.autoFocus } : {}),
  });
}

/** The thread in the lane (kind `chat.replies`). */
export const repliesView = (m: { _id?: string }, ctx: ViewContext<ReactNode>): ReactNode => {
  if (!m._id) return null;
  const thread = ctx.db.collection<Thread>("thread").findOne({ _id: subthreadOf(m._id) }).value;
  if (thread === undefined) return <NotesLoading />;
  const space = typeof ctx.hints.in === "string" ? ctx.hints.in : undefined;
  const name = typeof ctx.hints.name === "string" ? ctx.hints.name : say("thisChat");
  const { main } = threadTalk(ctx, {
    root: m._id,
    thread,
    ...(space ? { in: space } : {}),
    name,
    autoFocus: true,
  });
  return (
    <div className="notes-talk thread-talk">
      <style href="chat-web" precedence="copilotz">{STYLE}</style>
      {main}
    </div>
  );
};

/** Over a thread opened as a page: what it's in, and the way back. */
export function ThreadBanner({ name, href }: { name: string; href: string }): ReactNode {
  return (
    <div className="notes-banner thread-banner" role="note">
      <span className="notes-mark">
        <Icon name="branch" size={14} />
      </span>
      <p>
        <b>{say("threadIn", { name })}</b>
      </p>
      <Button size="sm" iconEnd="chevron" href={href}>{say("openParent", { name })}</Button>
    </div>
  );
}
