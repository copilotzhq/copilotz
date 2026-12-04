---
title: "push-web"
description: "Push notifications' web front end, for the browser: Notifications (`/notifications`), in the person's menu, where they turn them on for this device and off for any of theirs."
section: "Reference"
order: 3
---

<!-- Made by scripts/describe.ts from the plugin itself: run it again rather than edit this page. -->

# push-web

Push notifications' web front end, for the browser: Notifications (`/notifications`), in the
person's menu, where they turn them on for this device and off for any of theirs.

```ts
import { pushWeb } from "pairz/plugins/interfaces/web";
```

## What it keeps

It keeps nothing of its own.

## What it lets callers do

Nobody calls it: it has no Actions, tools or routes.

## Where it shows

Its Views show on the web.

- **On the web:** `notifications`.
- **What it adds to resources:** `userMenu` (`notifications`).

## What it needs

Nothing to set: it works as it comes.

## What it requires

The runtime doesn't start without [`push`](push.md) and [`web-shell`](web-shell.md): add them too.

It ships with `pairz@1.0.0-rc.83`.

## Listing

It keeps every listing rule.
