---
title: "chat-web"
description: "Chat's web front end, for the browser: home (a new chat), how a chat looks with what agents are writing right now, a message and its files, where you type, and at the top of the sidebar, starting one."
section: "Reference"
order: 3
---

<!-- Made by scripts/describe.ts from the plugin itself: run it again rather than edit this page. -->

# chat-web

Chat's web front end, for the browser: home (a new chat), how a chat looks with what agents are
writing right now, a message and its files, where you type, and at the top of the sidebar, starting
one.

```ts
import { chatWeb } from "pairz/plugins/agents/web";
```

## What it keeps

It keeps nothing of its own.

## What it lets callers do

Nobody calls it: it has no Actions, tools or routes.

## Where it shows

Its Views show on the web.

- **On the web:** `chat.asks`, `chat.moving`, `chat.notes`, `chat.palette`, `chat.replies`,
  `chat.waiting`, `chat.waiting.rail`, `chats`, `chats.archived`, `chats.others`, `chats.recent`,
  `file`, `home`, `new-thread`, `new-thread.rail`, `web.live`, `web.message`, `web.thread`.
- **What it adds to resources:** `conversation` (`asks`), `palette` (`chats`), `sidebar` (`asks`,
  `start`), `spaceSidebar` (`chats`), `spaceTabs` (`chats`), `suggestions` (`draft`, `explain`,
  `names`, `week`).

## What it needs

You set it in `resources.threads`: 3 settings are required.

| Setting           | Type                           | Required | What it is                                                                                                                                                                                                                                   |
| ----------------- | ------------------------------ | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `threads.create`  | `"header" \| "list" \| "none"` | yes      | Where a person makes one: `"header"` (the sidebar's top, a chat's header, a space's header, home: today), `"list"` ("Add" in a space's list of them, and its header), `"none"` (agents and Actions only).                                    |
| `threads.named`   | `boolean`                      | yes      | Whether one is named before it opens (and so listed as a channel: `thread.channel`).                                                                                                                                                         |
| `threads.landing` | `"new" \| "last"`              | yes      | What home opens on: `"new"` (a fresh composer: today), or `"last"` (in the space it's in, the thread last opened on this device there, else the latest channel, else the space's starter, made then).                                        |
| `threads.starter` | `string`                       | no       | The thread every space starts with, by its title (`"general"`): none by default.                                                                                                                                                             |
| `threads.replies` | `"inline" \| "folded"`         | no       | Where a thread hanging from a message shows (a subthread): `"inline"`, its messages beside the conversation's (today), or `"folded"`, under the message as "3 replies", opened beside it, with "Reply in thread" on every message (Slack's). |

It also reads `agentSources`, `agents`, `askViews`, `composerControls`, `composerNotes`,
`conversation`, `home`, `refusals`, `suggestions`, `toolViews` and `welcome`, resource kinds the app
and other plugins fill.

## What it requires

The runtime doesn't start without [`chat`](chat.md) and [`web-shell`](web-shell.md): add them too.

It ships with `pairz@1.0.0-rc.82`.

## Listing

It breaks 1 listing rule as it is:

- Setting "threads" (ThreadsSettings) isn't in its contract.
