/**
 * A space's latest chats, under it in the sidebar (kind `chats.recent`, item
 * `{ _id }`, the space): a handful, newest first, each a link that opens it
 * full screen, the open one marked (`hints.path`); then all of them, on the
 * space's Chats tab. Where threads are channels (the `threads` resource,
 * shared/threads.ts), its channels instead, by name, its starter first, and
 * "Add channel" (add.tsx) at their foot when people add them there.
 */
import type { ReactNode } from "react";
import type { ViewContext } from "../../../../../runtime/mod.ts";
import { Icon, NavItem, openPalette, Skeleton, Time } from "../../../../../hosts/web/mod.ts";
import { channels, threadsOf } from "../../shared/threads.ts";
import { addStep, byName, threadPath } from "./add.tsx";
import { type Listed, titleOf } from "./listed.ts";
import { STYLE } from "./style.ts";
import { say } from "./words.ts";

/** How many show under a space. */
const SHOWN = 5;
/** How many channels show under a space: all of them, but for a space that has a great many. */
const CHANNELS = 30;

type Space = { _id: string; name: string; kind: string };

export const recentView = (item: { _id?: string }, ctx: ViewContext<ReactNode>): ReactNode => {
  const space = item._id ?? "";
  const settings = threadsOf(ctx);
  const named = channels(settings);
  const threads = ctx.db.collection("thread").query<Listed[]>("recent", {
    limit: named ? CHANNELS : SHOWN,
    in: space,
    ...(named ? { channel: true } : {}),
  }).value;
  // Its name, for adding one to it.
  const found = named ? ctx.db.collection<Space>("space").findOne({ _id: space }).value : undefined;
  const style = <style href="chat-web" precedence="copilotz">{STYLE}</style>;
  if (threads === undefined) {
    return (
      <ul className="chats-recent" aria-busy="true">
        {style}
        <Skeleton as="li" height={30} />
      </ul>
    );
  }
  const all = (
    <li>
      <NavItem
        quiet
        href={`/space/${encodeURIComponent(space)}?tab=chats`}
        end={<Icon name="chevron" size={14} />}
      >
        {say("allChats")}
      </NavItem>
    </li>
  );
  if (named) {
    const shown = byName(threads);
    const add = settings.create === "list"
      ? <AddItem space={space} found={found} existing={shown} call={ctx.call} />
      : null;
    return (
      <ul className="chats-recent" aria-label={say("namedList")}>
        {style}
        {shown.map((t) => {
          const path = `/thread/${encodeURIComponent(t._id)}`;
          return (
            <li key={t._id}>
              <NavItem
                href={threadPath(t._id, space)}
                icon="hash"
                current={ctx.hints.path === path ? "page" : undefined}
                title={titleOf(t)}
              >
                {titleOf(t)}
              </NavItem>
            </li>
          );
        })}
        {add}
        {all}
      </ul>
    );
  }
  if (!threads.length) {
    return (
      <p className="chats-recent-none">
        {style}
        {say("noChatsYet")}
      </p>
    );
  }
  return (
    <ul className="chats-recent" aria-label={say("latestChats")}>
      {style}
      {threads.map((t) => {
        const path = `/thread/${encodeURIComponent(t._id)}`;
        return (
          <li key={t._id}>
            <NavItem
              href={`${path}?in=${encodeURIComponent(space)}`}
              current={ctx.hints.path === path ? "page" : undefined}
              end={<Time at={t.at} />}
              title={titleOf(t)}
            >
              {titleOf(t)}
            </NavItem>
          </li>
        );
      })}
      {all}
    </ul>
  );
};

/** "Add channel", under a space's channels: its name, then it opens. */
function AddItem(
  { space, found, existing, call }: {
    space: string;
    found?: Space | null;
    existing: Listed[];
    call: ViewContext<ReactNode>["call"];
  },
): ReactNode {
  return (
    <li>
      <NavItem
        quiet
        icon="plus"
        onClick={() =>
          openPalette(addStep({
            space,
            name: found?.kind === "personal" ? say("personal") : found?.name ?? "",
            personal: found?.kind === "personal",
            existing,
            call,
          }))}
      >
        {say("addNamed")}
      </NavItem>
    </li>
  );
}
