/**
 * A space's chats (kind `chats`: its Chats tab, item `{ _id }`, the space):
 * the latest hundred, by when they were last written in (today, yesterday,
 * this week…), each with what it's called, what was said last, when, and
 * how long it is, and a menu to rename it, move it to another space or
 * archive it; and a search over them. Archived ones are apart, at the end,
 * under a folded "Archived" (see shelf.tsx), read only once it's unfolded or
 * the tab is searched. In a side panel (`hints.mode: "panel"`), the same,
 * compact, with a new chat there (on a page, its header has one). Each opens
 * full screen.
 */
import { type ReactNode, useDeferredValue, useEffect, useState } from "react";
import type { ViewContext } from "../../../../../runtime/mod.ts";
import {
  Button,
  EmptyState,
  Icon,
  IconButton,
  Input,
  LazyView,
  NavItem,
  openPalette,
  Skeleton,
} from "../../../../../hosts/web/mod.ts";
import { channels, starterOf, threadsOf, type ThreadsSettings } from "../../shared/threads.ts";
import { addStep, byName } from "./add.tsx";
import { ChatRow, rowLatest } from "./chat-row.tsx";
import { byDay, type Listed, matches } from "./listed.ts";
import { Shelf } from "./shelf.tsx";
import { STYLE } from "./style.ts";
import { say } from "./words.ts";

type Call = <R = unknown>(action: string, input?: unknown) => Promise<R>;

/** How many a tab lists: the latest. */
const LIMIT = 100;

type Space = { _id: string; name: string; kind: string };

export const chatsView = (item: { _id?: string }, ctx: ViewContext<ReactNode>): ReactNode => {
  const space = item._id ?? (typeof ctx.hints.in === "string" ? ctx.hints.in : undefined);
  const settings = threadsOf(ctx);
  if (space && channels(settings)) return namedView(space, settings, ctx);
  const threads = ctx.db.collection("thread").query<Listed[]>("recent", {
    limit: LIMIT,
    ...(space ? { in: space } : {}),
  }).value;
  const compact = ctx.hints.mode === "panel";
  const style = <style href="chat-web" precedence="copilotz">{STYLE}</style>;
  if (threads === undefined) {
    return (
      <div className="chats" aria-busy="true">
        {style}
        {[0, 1, 2, 3].map((i) => <Skeleton key={i} height={compact ? 44 : 58} radius="lg" />)}
      </div>
    );
  }
  return (
    <>
      {style}
      <Chats
        threads={threads}
        space={space}
        compact={compact}
        full={threads.length >= LIMIT}
        call={ctx.call}
      />
    </>
  );
};

function Chats(
  { threads, space, compact, full, call }: {
    threads: Listed[];
    space?: string;
    compact: boolean;
    /** There may be more than these. */
    full: boolean;
    call: Call;
  },
): ReactNode {
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState(false);
  // The archived ones are found by what's typed once typing pauses: each search reads them again.
  const searched = useDeferredValue(search);
  const fresh = space ? `/?in=${encodeURIComponent(space)}` : "/";
  const shelf = (
    <Shelf
      space={space}
      compact={compact}
      search={searched}
      open={open}
      fold={setOpen}
    />
  );
  if (!threads.length) {
    return (
      <div className={`chats${compact ? " chats-compact" : ""}`}>
        <EmptyState
          icon="chat"
          tone="primary"
          title={say("noChatsTitle")}
          className="chats-empty"
          action={<Button variant="primary" icon="compose" href={fresh}>{say("newChat")}</Button>}
        >
          {say("noChatsBody")}
        </EmptyState>
        {shelf}
      </div>
    );
  }
  const shown = threads.filter((t) => matches(t, search));
  const groups = byDay(shown);
  return (
    <div className={`chats${compact ? " chats-compact" : ""}`}>
      <div className="chats-tools">
        <Input
          icon="search"
          type="search"
          size={compact ? "sm" : "md"}
          className="chats-search"
          aria-label={say("searchChatsLabel")}
          placeholder={say("searchChats", { count: threads.length })}
          autoComplete="off"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        {compact
          ? <IconButton icon="compose" label={say("newChatHere")} variant="outline" href={fresh} />
          : null}
      </div>
      {groups.length
        ? groups.map((g) => (
          <section key={g.label} className="chats-group" aria-label={g.label}>
            <h3>{g.label}</h3>
            <ul className="chats-list">
              {g.items.map((t) => (
                <ChatRow
                  key={t._id}
                  thread={t}
                  latest={rowLatest(t, shown)}
                  compact={compact}
                  call={call}
                />
              ))}
            </ul>
          </section>
        ))
        : <p className="chats-none">{say("noChatsMatch", { search: search.trim() })}</p>}
      {full && !search
        ? <p className="chats-none">{say("latestAreHere", { count: threads.length })}</p>
        : null}
      {shelf}
    </div>
  );
}

/** A space's channels, then every other thread there, folded. */
function namedView(
  space: string,
  settings: ThreadsSettings,
  ctx: ViewContext<ReactNode>,
): ReactNode {
  const named = ctx.db.collection("thread").query<Listed[]>("recent", {
    limit: LIMIT,
    in: space,
    channel: true,
  }).value;
  const found = ctx.db.collection<Space>("space").findOne({ _id: space }).value;
  const compact = ctx.hints.mode === "panel";
  const query = (ctx.hints.query ?? {}) as Record<string, unknown>;
  const style = <style href="chat-web" precedence="copilotz">{STYLE}</style>;
  if (named === undefined) {
    return (
      <div className="chats" aria-busy="true">
        {style}
        {[0, 1, 2].map((i) => <Skeleton key={i} height={compact ? 44 : 58} radius="lg" />)}
      </div>
    );
  }
  return (
    <>
      {style}
      <Named
        named={byName(named)}
        space={space}
        name={found?.kind === "personal" ? say("personal") : found?.name ?? ""}
        personal={found?.kind === "personal"}
        settings={settings}
        compact={compact}
        adding={query.add === "1"}
        call={ctx.call}
      />
    </>
  );
}

function Named(
  { named, space, name, personal, settings, compact, adding, call }: {
    named: Listed[];
    space: string;
    name: string;
    personal: boolean;
    settings: ThreadsSettings;
    compact: boolean;
    /** Asked to add one as it opens (`?add=1`: a space's header's "Add channel"). */
    adding: boolean;
    call: Call;
  },
): ReactNode {
  const [search, setSearch] = useState("");
  const [others, setOthers] = useState(false);
  const [open, setOpen] = useState(false);
  const searched = useDeferredValue(search);
  const add = settings.create === "list"
    ? () => openPalette(addStep({ space, name, personal, existing: named, call }))
    : undefined;
  // The space's starter, made the first time its list opens without it.
  const starter = settings.starter;
  const missing = !!starter && !named.some((t) => t._id === starterOf(space));
  useEffect(() => {
    if (missing) {
      call("chat.open", { in: space, title: starter, channel: true, starter: true })
        .catch(() => {});
    }
  }, [missing, space, starter]);
  useEffect(() => {
    if (adding && add) add();
  }, [adding]);
  const shown = named.filter((t) => matches(t, search));
  return (
    <div className={`chats${compact ? " chats-compact" : ""}`}>
      <div className="chats-tools">
        <Input
          icon="search"
          type="search"
          size={compact ? "sm" : "md"}
          className="chats-search"
          aria-label={say("searchChatsLabel")}
          placeholder={say("searchChats", { count: named.length })}
          autoComplete="off"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        {add
          ? compact
            ? <IconButton icon="plus" label={say("addNamed")} variant="outline" onClick={add} />
            : <Button icon="plus" variant="primary" onClick={add}>{say("addNamed")}</Button>
          : null}
      </div>
      {named.length
        ? (
          <section className="chats-group" aria-label={say("namedList")}>
            <h3>{say("namedList")}</h3>
            {shown.length
              ? (
                <ul className="chats-list">
                  {shown.map((t) => (
                    <ChatRow key={t._id} thread={t} compact={compact} call={call} named />
                  ))}
                </ul>
              )
              : <p className="chats-none">{say("noChatsMatch", { search: search.trim() })}</p>}
          </section>
        )
        : missing
        ? <Skeleton height={compact ? 44 : 58} radius="lg" />
        : (
          <EmptyState
            icon="hash"
            tone="primary"
            title={say("noChatsTitle")}
            className="chats-empty"
            action={add
              ? <Button variant="primary" icon="plus" onClick={add}>{say("addNamed")}</Button>
              : undefined}
          >
            {say("noChatsBody")}
          </EmptyState>
        )}
      <section className="chats-archived" data-open={others || !!searched.trim() || undefined}>
        <NavItem
          quiet
          onClick={() => setOthers(!others)}
          leading={<Icon name="chat" size={14} />}
          end={
            <span className="chats-archived-end">
              <Icon name="chevron" size={14} />
            </span>
          }
          aria-expanded={others || !!searched.trim()}
          description={say("otherThreadsNote")}
        >
          {say("otherThreads")}
        </NavItem>
        {others || searched.trim()
          ? (
            <LazyView
              kind="chats.others"
              item={{ _id: space }}
              hints={{
                ...(compact ? { mode: "panel" } : {}),
                ...(searched.trim() ? { search: searched.trim() } : {}),
              }}
              fallback={null}
            />
          )
          : null}
      </section>
      <Shelf space={space} compact={compact} search={searched} open={open} fold={setOpen} />
    </div>
  );
}

/**
 * A space's threads that aren't channels (kind `chats.others`, item `{ _id }`,
 * the space; hints `search`, `mode`), newest first: read only once unfolded
 * or searched, under a space's channels.
 */
export const othersView = (item: { _id?: string }, ctx: ViewContext<ReactNode>): ReactNode => {
  const space = item._id;
  const threads = ctx.db.collection("thread").query<Listed[]>("recent", {
    limit: LIMIT,
    channel: false,
    ...(space ? { in: space } : {}),
  }).value;
  const compact = ctx.hints.mode === "panel";
  const search = typeof ctx.hints.search === "string" ? ctx.hints.search : "";
  if (threads === undefined) return <Skeleton height={compact ? 44 : 58} radius="lg" />;
  const shown = threads.filter((t) => matches(t, search));
  if (!shown.length) {
    return (
      <p className="chats-none">
        {search ? say("noChatsMatch", { search: search.trim() }) : say("noChatsYet")}
      </p>
    );
  }
  return (
    <ul className="chats-list">
      {shown.map((t) => (
        <ChatRow
          key={t._id}
          thread={t}
          latest={rowLatest(t, shown)}
          compact={compact}
          call={ctx.call}
          named
        />
      ))}
    </ul>
  );
};
