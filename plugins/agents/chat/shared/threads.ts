/**
 * How a front end presents threads (the page's `threads` resource, on chat's
 * web front end): as chats, made freely and titled by what's said first (the
 * default, ChatGPT-like), or as channels, a space's few named, long-lived
 * threads (Slack-like). Same threads either way: same messages, memory,
 * agents, notifications and access; only where one is made, whether it's
 * named first, and what a space opens on change. What they're called is
 * words (`chat.*`): `chatChannels` brings both, in English; with
 * `chatChannelsPtBR`, in Portuguese.
 *
 * ```ts
 * import { chatChannels, chatWeb } from "copilotz/plugins/agents/web";
 * await web({ plugins: [webShell, chatWeb, spacesWeb, chatChannels], root });
 * ```
 */
import type { Resources } from "../../../../runtime/mod.ts";

export type ThreadsSettings = {
  /**
   * Where a person makes one: `"header"` (the sidebar's top, a chat's header,
   * a space's header, home: today), `"list"` ("Add" in a space's list of them,
   * and its header), `"none"` (agents and Actions only).
   */
  create: "header" | "list" | "none";
  /** Whether one is named before it opens (and so listed as a channel: `thread.channel`). */
  named: boolean;
  /**
   * What home opens on: `"new"` (a fresh composer: today), or `"last"` (in
   * the space it's in, the thread last opened on this device there, else the
   * latest channel, else the space's starter, made then).
   */
  landing: "new" | "last";
  /** The thread every space starts with, by its title (`"general"`): none by default. */
  starter?: string;
  /**
   * Where a thread hanging from a message shows (a subthread): `"inline"`,
   * its messages beside the conversation's (today), or `"folded"`, under the
   * message as "3 replies", opened beside it, with "Reply in thread" on
   * every message (Slack's).
   */
  replies?: "inline" | "folded";
};

export const THREADS: ThreadsSettings = {
  create: "header",
  named: false,
  landing: "new",
  replies: "inline",
};

/** The page's threads settings, over the defaults. */
export const threadsOf = (ctx: { resources: Resources }): ThreadsSettings => ({
  ...THREADS,
  ...(ctx.resources.threads as Partial<ThreadsSettings> | undefined ?? {}),
});

/** Whether a person makes threads only from a space's list, named: channels. */
export const channels = (s: ThreadsSettings): boolean => s.named && s.create !== "header";

/** A space's starter's id: one per space, so making it twice makes one. */
export const starterOf = (space: string): string => `starter:${space}`;
