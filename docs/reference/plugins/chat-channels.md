---
title: "chat-channels"
description: "Channels, ready made: a page's plugin that shows a space's threads as channels (Slack-like) instead of chats (ChatGPT-like)."
section: "Reference"
order: 3
---

<!-- Made by scripts/describe.ts from the plugin itself: run it again rather than edit this page. -->

# chat-channels

Channels, ready made: a page's plugin that shows a space's threads as channels (Slack-like) instead
of chats (ChatGPT-like).

```ts
import { chatChannels } from "pairz/plugins/agents/web";
```

## What it keeps

It keeps nothing of its own.

## What it lets callers do

Nobody calls it: it has no Actions, tools or routes.

## Where it shows

It has no Views: it shows nowhere on its own.

- **What it adds to resources:** `spaceSidebar` (`chats`), `spaceTabs` (`chats`), `threads`
  (`create`, `landing`, `named`, `replies`, `starter`), `words` (`chat.addNamed`,
  `chat.addNamedNote`, `chat.addNamedNotePersonal`, `chat.addNamedPlaceholder`,
  `chat.addNamedTitle`, `chat.addNamedTo`, `chat.allChats`, `chat.archiveThisChat`,
  `chat.archivedNone`, `chat.archivedTitle`, `chat.chatMore`, `chat.chats`, `chat.inThisChat`,
  `chat.keptNamed`, `chat.landing`, `chat.latestChats`, `chat.missingTitle`, `chat.moveThisChat`,
  `chat.namedList`, `chat.newChat`, `chat.noChatsBody`, `chat.noChatsMatch`, `chat.noChatsTitle`,
  `chat.noChatsYet`, `chat.openNamed`, `chat.otherThreads`, `chat.otherThreadsNote`,
  `chat.renameNote`, `chat.renamePlaceholder`, `chat.renameThisChat`, `chat.restoreThisChat`,
  `chat.searchChats`, `chat.searchChatsLabel`, `chat.thisChat`, `chat.thisChatGroup`,
  `spaces.addNamed`).

## What it needs

Nothing to set: it works as it comes.

## What it requires

It builds on no other plugin.

It ships with `pairz@1.0.0-rc.85`.

## Listing

It keeps every listing rule.
