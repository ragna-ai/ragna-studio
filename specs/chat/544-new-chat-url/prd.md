# Chat: a new chat gets its own address and title (PRD)

> **Status: implemented** (2026-12-06, PR #545). Issue #544.

Spec format: [v2](../../README.md#spec-formats)

A new chat starts on the chat start page. The first message creates the chat, but the page stays
where it was: the address never becomes the chat's own address and the top bar keeps "New chat".
This PRD moves a new chat to its own address without interrupting the reply, and shows the
generated title as soon as it exists.

Design, assessment and edge cases are in [design.md](./design.md). Research and sources are in
[reference/new-chat-url-research-2026-12-06.md](../reference/new-chat-url-research-2026-12-06.md).

## Problem

- After the first message the address stays the start page. A reload loses the chat, Back skips
  it, the link can't be shared and the chat list can't highlight it.
- The top bar keeps "New chat". The generated title only reaches the browser tab, and only when
  it arrives while the reply still streams.
- On short replies the title arrives after the reply ended. The client never sees it, so the
  chat list shows "Chat" until the next reload.
- A rename made while the title is still being generated is overwritten by the generated title.

## Goals

- A chat has one address from its first message on, and the reply is never interrupted by it.
- The title shows in the top bar, the browser tab and the chat list as soon as it exists.
- **Success signal:** no new chat stays on the start page address after its first message.

## Non-goals

- Resuming a reply after a reload or a lost connection. That needs a server-side buffer for
  running replies (deferred in the chat transport today) and gets its own issue.
- Pushing title changes to other tabs or devices. That belongs to the notification push work.
- Changing how titles are generated (prompt, model).

## User stories

Roles: user (any signed-in user with access to the workspace's chats).

### US-1 A new chat moves to its own address (P1)

As a user, I want a new chat to move to its own address once it exists, so that I can reload,
go back to it or share it without losing the conversation.

- **US-1.1** Given a user on a new chat, when they send the first message, then the address
  becomes the chat's own address and the reply keeps streaming without a break.
- **US-1.2** Given a chat that got its address this way, when the user reloads the page, then the
  same chat opens with its messages.
- **US-1.3** Given a user who opened a new chat from another page and sent a message, when they go
  Back, then they return to that other page, not to an empty new chat.
- **US-1.4** Given a user whose first message is still creating the chat, when they open another
  chat before it is created, then they stay on the chat they opened.

### US-2 Switching chats always shows the right chat (P1)

As a user, I want "New chat" and opening another chat to show exactly that chat, so that the
screen never mixes two conversations.

- **US-2.1** Given a user in a chat that was just created, when they start a new chat, then an
  empty new chat with the agent picker shows.
- **US-2.2** Given a user in one chat, when they open another chat, then only that chat's messages
  show.
- **US-2.3** Given an address of a chat that doesn't exist or isn't the user's, when they open it,
  then they see that the chat couldn't be loaded.

### US-3 The title shows when it is ready (P1)

As a user, I want the generated title to show as soon as it exists, so that I can tell my chats
apart without reloading.

- **US-3.1** Given a new chat whose reply still streams, when the title is generated, then the top
  bar and the browser tab show it without a reload.
- **US-3.2** Given a new chat whose reply ends before the title is ready, when the title is ready,
  then the top bar, the browser tab and the chat list show it without a reload.
- **US-3.3** Given title generation fails, when the turn ends, then the chat keeps the title "Chat"
  and the reply is not affected.
- **US-3.4** Rule: a title the user set by renaming is never replaced by a generated title.
- **US-3.5** Rule: before the chat exists, the top bar shows "New chat". After that it shows the
  chat's title.

## Testing

| Criterion | Level            | Folder                |
| --------- | ---------------- | --------------------- |
| US-1.1    | e2e (Playwright) | `apps/web/e2e/`       |
| US-1.2    | e2e (Playwright) | `apps/web/e2e/`       |
| US-1.3    | e2e (Playwright) | `apps/web/e2e/`       |
| US-1.4    | e2e (Playwright) | `apps/web/e2e/`       |
| US-2.1    | e2e (Playwright) | `apps/web/e2e/`       |
| US-2.2    | e2e (Playwright) | `apps/web/e2e/`       |
| US-2.3    | e2e (Playwright) | `apps/web/e2e/`       |
| US-3.1    | e2e (Playwright) | `apps/web/e2e/`       |
| US-3.2    | API              | `apps/api/test/chat/` |
| US-3.3    | API              | `apps/api/test/chat/` |
| US-3.4    | API              | `apps/api/test/chat/` |
| US-3.5    | e2e (Playwright) | `apps/web/e2e/`       |

## Standards checklist

- **Deletion:** n/a. No new data.
- **Retention:** n/a.
- **Erasure:** n/a. Chat titles are already reached by the existing purge.
- **Docs:** `apps/docs/src/content/docs/agents/chat.mdx` (the top bar paragraph: the title appears
  after the first message, and the chat has its own address).

## Decisions

**One chat page with an optional chat id, never remounted on adoption.** The start page and the
chat page merge into one page that stays mounted when the address changes from the start page to
the new chat's address. The page then adopts the chat the conversation created. This follows
`pages/mail/[[threadId]].vue`. A plain navigation would remount the conversation and cut the reply,
since the chat transport can't resume it. Lost: `history.replaceState` behind the router's back,
as the Vercel chatbot does. The router's state then drifts from the address, the same class of
bug Sim had to fix for Back (see the research note). Also lost: navigating once the reply
ends, which leaves the address wrong for the whole first turn.

**The reply's stream waits for the title.** The server keeps the stream open until the title is
saved and sent, with a time limit. Without it, the title event is dropped on short replies (the
AI SDK discards writes after the stream closed). Lost: a separate WebSocket message for the
title. It would also work after the reply ends, but adds a second message type for one value.

**The address switches when the chat is created, not on the first send.** An attachment creates
the chat before any message, and the address follows from that point. The address then always
matches a chat that exists. The cost is an empty chat behind the address if the user leaves
after attaching. Lost: switching only on the first send, which leaves a created chat without an
address.
