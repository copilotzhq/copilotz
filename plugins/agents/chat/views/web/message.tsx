/**
 * A message on the web. Yours sit on the right (to whom, when it isn't the
 * conversation's agents, `hints.usual`); others' on the left, under who
 * wrote it and to whom; an agent's reads as a document (markdown), a
 * person's as a bubble. A message after another from the same author goes
 * under the same name (`hints.follows`). An agent's step shows the tools it
 * called (each as its tool's View, when it has one: `toolViews`); files
 * show as previews, players or chips (each a `file` part; a
 * voice message alone has no bubble); one an agent waits on you to answer
 * says so (`hints.asked`); one from a side thread (not `hints.thread`) sits
 * indented. One of yours that waits for agents at work on an earlier one
 * says so, with a way to send it now (`hints.queued`: their ids; see
 * queued.tsx).
 * One standing where a reply went that not everyone here could read
 * (`held`) says where it went, in the reader's words, and nothing more.
 * One sent for someone by what they set up (`via`: a routine) says so. One
 * that says why its agent couldn't start (the org's limit) is a calm notice,
 * with its link; one where the agent itself failed is an error.
 * Agents show as they're named, with their emoji (`hints.who`, by id), and
 * an agent's name links to its page; people, by their names. In a chat's
 * staff notes (`hints.sendTo`: the chat, and the contact it's shared with),
 * one with words can be sent on to that chat, reviewed first, as the
 * person's own (see send-on.tsx).
 */
import type { ReactNode } from "react";
import type { ViewContext } from "../../../../../runtime/mod.ts";
import {
  Avatar,
  Badge,
  Chip,
  CopyButton,
  Icon,
  IconButton,
  Markdown,
  Notice,
  Time,
} from "../../../../../hosts/web/mod.ts";
import type { Message } from "../../collections/message.ts";
import type { Step } from "../../shared/types.ts";
import { heldSaid } from "../held.ts";
import { agentPath, type Shown } from "./agents.ts";
import { unmarked } from "./plain.ts";
import { Queued } from "./queued.tsx";
import { SendOn, type SendTo } from "./send-on.tsx";
import { Steps } from "./steps.tsx";
import { toolView } from "./tool-view.ts";
import { byAgent } from "./who.ts";
import { say } from "./words.ts";
import { openReplies, type Replies, RepliesButton, rootOf } from "./replies.tsx";
import { nameOf, namesIn, picturesIn } from "../../../../access/spaces/contract.ts";

/**
 * Whether a failed message says the agent itself failed ("Maya failed: …"), or
 * says in its own words why it couldn't start (the org's limit, with where to
 * change it): that one isn't an error from the agent, and reads calmly.
 */
export const failedOwn = (m: Pick<Message, "from" | "text">): boolean =>
  !m.text || m.text.startsWith(`${m.from} failed:`);

/** What sent a message for someone, as a chip says it: "Routine: Morning news". */
const viaSaid = (via: NonNullable<Message["via"]>): string =>
  via.kind === "routine"
    ? say("viaRoutine", { name: via.name })
    : via.kind === "answer"
    ? say("viaAnswer", { name: via.name })
    : via.kind === "delegated"
    ? say("viaDelegated", { name: via.name })
    : say("viaOther", { kind: via.kind[0].toUpperCase() + via.kind.slice(1), name: via.name });

export const messageView = (m: Message, ctx: ViewContext<ReactNode>): ReactNode => {
  const me = ctx.viewer?.name;
  const mine = m.from === me;
  const agent = !mine && byAgent(m);
  const aside = typeof ctx.hints.thread === "string" && m.thread !== ctx.hints.thread;
  const follows = ctx.hints.follows === true;
  // Agents as they're named (by id), with their emoji; people by their names.
  const who = (ctx.hints.who ?? {}) as Record<string, Shown>;
  const held = m.held?.for ? [m.held.for] : [];
  const names = namesIn(ctx, [m.from, ...m.to, ...held].filter((id) => !who[id]));
  const named = (id: string) => who[id]?.name ?? nameOf(id, names);
  const author = named(m.from);
  // A person's face beside what they said, if they have a picture.
  const face = mine || agent ? undefined : picturesIn(ctx, [m.from])[m.from];
  const queued = Array.isArray(ctx.hints.queued) ? ctx.hints.queued as string[] : [];
  const to = m.to.filter((name) => name !== m.from).map((name) =>
    name === me ? say("you") : named(name)
  );
  const usual = Array.isArray(ctx.hints.usual) ? ctx.hints.usual as string[] : [];
  const addressed = mine ? m.to.some((name) => !usual.includes(name)) : to.length > 0;
  const kind = mine ? "mine" : agent ? "agent" : "person";
  // Words that may go on to the chat these notes are about, as the person's own.
  const sendTo = ctx.hints.sendTo as SendTo | undefined;
  const words = !m.toolCalls && !m.failed ? m.text?.trim() : undefined;
  // Where threads fold under their messages (channels'): this one's, and a way to start one.
  const channel = typeof ctx.hints.thread === "string" ? ctx.hints.thread : undefined;
  const folded = ctx.hints.folded === true && !!channel;
  const replies = folded ? ctx.hints.replies as Replies | undefined : undefined;
  const threaded = folded && ctx.hints.reply === true && !m.subthread
    ? (
      <IconButton
        icon="branch"
        size="sm"
        label={say("replyInThread")}
        className="msg-reply"
        onClick={() => openReplies(channel!, m._id)}
      />
    )
    : null;
  const copied = agent && words ? <CopyButton text={m.text!} label={say("copyReply")} /> : null;
  const copy = copied || threaded ? <>{copied}{threaded}</> : null;
  // Said in a thread first, and here too: the way to that thread.
  const from = folded && m.also && m.thread === channel ? rootOf(m.also) : undefined;

  const addressees = addressed
    ? (
      <span className="msg-to">
        <span aria-hidden="true">→</span>
        <span className="copilotz-sr">{say("to")}</span> {to.join(", ")}
      </span>
    )
    : null;
  const head = mine
    ? (addressees ? <header className="msg-head">{addressees}</header> : null)
    : (
      <header className="msg-head">
        {agent
          ? <a className="msg-name" href={agentPath(m.from)}>{author}</a>
          : <span className="msg-name">{author}</span>}
        {addressees}
        {aside ? <Badge>{say("sideThread")}</Badge> : null}
        <Time at={m.at} />
      </header>
    );

  return (
    <article
      className={`msg msg-${kind}${follows ? " msg-follows" : ""}${aside ? " msg-aside" : ""}${
        m.failed ? " msg-failed" : ""
      }`}
      aria-label={to.length
        ? say("messageByTo", { author: mine ? say("youLabel") : author, to: to.join(", ") })
        : mine
        ? say("youLabel")
        : author}
    >
      {mine ? null : (
        <div className="msg-gutter">
          {follows ? null : (
            <Avatar
              name={author}
              kind={agent ? "agent" : "person"}
              icon={agent ? who[m.from]?.icon : undefined}
              picture={face}
              size={30}
            />
          )}
        </div>
      )}
      <div className="msg-main">
        {follows
          ? (!mine && to.some((name) => name !== "you")
            ? (
              <header className="msg-head msg-head-again">
                {addressees}
                {aside ? <Badge>{say("sideThread")}</Badge> : null}
              </header>
            )
            : null)
          : head}
        {m.via
          ? (
            <Chip
              size="sm"
              icon={m.via.kind === "routine"
                ? "refresh"
                : m.via.kind === "answer"
                ? "check"
                : "share"}
              className="msg-via"
              {...(m.via.path ? { href: m.via.path } : {})}
            >
              {viaSaid(m.via)}
            </Chip>
          )
          : null}
        {m.held
          ? (
            <p className="msg-note msg-held">
              <Icon name="lock" size={14} />
              {heldSaid(m, held.length ? named(held[0]) : undefined)}
            </p>
          )
          : m.toolCalls
          ? (
            <Steps
              calls={m.toolCalls as Step[]}
              text={m.text}
              me={me}
              named={named}
              shown={(m.toolCalls as Step[]).map((c) => toolView(ctx, c, m.thread))}
            />
          )
          : agent
          ? (
            <div className="msg-body">
              {m.failed
                ? failedOwn(m)
                  ? <Notice tone="destructive">{m.text || say("couldntAnswer")}</Notice>
                  : (
                    <Notice tone="warning" className="msg-limit">
                      <Markdown text={m.text ?? ""} />
                    </Notice>
                  )
                : <Markdown text={m.text ?? ""} />}
            </div>
          )
          : m.text || !m.files?.length
          ? <div className="msg-body msg-bubble">{m.text ?? ""}</div>
          : null}
        {m.files?.length
          ? (
            <div className="msg-files">
              {m.files.map((f) => ctx.show("file", { ...f, _id: f.id }, mine ? { mine } : {}))}
            </div>
          )
          : null}
        {from
          ? (
            <button
              type="button"
              className="msg-note msg-also"
              onClick={() => openReplies(channel!, from)}
            >
              <Icon name="branch" size={14} />
              {say("repliedInThread")}
            </button>
          )
          : null}
        {replies || (folded && m.subthread)
          ? (
            <RepliesButton
              replies={replies ?? { count: 0, who: [], writing: false }}
              open={() => openReplies(channel!, m._id)}
            />
          )
          : m.subthread
          ? (
            <p className="msg-note">
              <Icon name="branch" size={14} />
              {say("askedInSideThread")}
            </p>
          )
          : null}
        {ctx.hints.asked === true
          ? (
            <Chip size="sm" variant="primary" icon="chat" className="msg-asked">
              {say("waitingOnAnswer")}
            </Chip>
          )
          : null}
        {m.stopped ? <p className="msg-note">{say("stopped")}</p> : null}
        {sendTo?.to.length && words
          ? (
            <SendOn
              text={unmarked(m.text)}
              name={sendTo.name}
              shown={agent}
              send={(text) => ctx.call("chat.send", { thread: sendTo.thread, text, to: sendTo.to })}
            >
              {copy}
            </SendOn>
          )
          : copy
          ? <div className="msg-actions">{copy}</div>
          : null}
        {queued.length
          ? (
            <Queued
              thread={m.thread}
              agents={queued.map((id) => ({ id, name: named(id) }))}
              call={ctx.call}
            />
          )
          : null}
        {mine ? <Time at={m.at} className="msg-mine-time" /> : null}
      </div>
    </article>
  );
};
