# Chat: replies survive a connection drop (PRD)

> **Status: implemented** (2026-12-11, PR #583). Issue #581.

Spec format: [v2](../../README.md#spec-formats)

When the connection drops while an agent replies, the chat can show a reply with missing text, an
error, or a stop button that never goes away. The server finishes and saves the reply anyway, so
only the live view is wrong. This PRD makes a reply continue where it stopped after a reconnect,
after a page reload and in a second tab, and fixes the races around stopping and sending.

Design, races and edge cases are in [design.md](./design.md). Research and sources are in
[reference/ws-stream-resume-research-2026-12-11.md](../reference/ws-stream-resume-research-2026-12-11.md).

## Problem

- Parts of a reply sent while the connection is down are lost. Nothing keeps them, and the
  client can't ask for them again.
- Depending on what was lost, the user sees a silent hole in the text, a generic error, or a
  reply that never ends until they press stop or reload.
- A reload during a reply shows no reply at all. Sending again fails with "already generating".
- Stopping a reply and sending right away can fail with "already generating", or the old reply's
  end can cut off the new one.
- After the session expires, the client retries the connection every 2 seconds, forever.

## Goals

- A reply on screen always matches what the agent generated: nothing missing, nothing doubled.
- When a reply can't be recovered live, the user sees the saved state and a clear way to retry.
- **Success signal:** no stuck stop button and no "missing text part" errors in chat after a
  network drop. Checked by the tests below; we have no client error reporting to measure it in
  production.

## Non-goals

- Running the API on more than one instance. The buffer stays in the API process for now; a
  shared store comes with the multi-instance work listed in [team-chat](../../team-chat/prd.md).
- Continuing a reply after the API restarts. The reply stops with the process; the user retries.
- Keeping the partial text of a stopped reply after a reload: issue #582.

## User stories

Roles: user (any signed-in user with access to the chat).

### US-1 Reply continues after a short drop (P1)

As a user, I want a reply to continue where it stopped when my connection comes back, so that I
can trust the answer I read.

- **US-1.1** Given a reply that is still generating, when the connection drops and comes back,
  then the reply continues from where it stopped, with no missing or repeated text.
- **US-1.2** Given a reply that finished while the connection was down, when the connection comes
  back, then the complete reply shows and the chat is ready for the next message.
- **US-1.3** Given a reply that failed while the connection was down, when the connection comes
  back, then the user sees the same error as if they had stayed connected.
- **US-1.4** Given a reply that can no longer be recovered live, when the connection comes back,
  then the chat shows the saved messages, and a notice with a retry action if no reply was saved.
- **US-1.5** Rule: when the client can't prove the reply is complete and in order, it shows the
  saved messages instead of a reply with gaps.

### US-2 Reload or second tab during a reply (P2)

As a user, I want to see a running reply after a reload or in another tab, so that I don't lose
or duplicate the agent's work.

- **US-2.1** Given a reply that is still generating, when the user reloads the chat, then the reply
  so far shows and continues to stream.
- **US-2.2** Given a reply generating in one tab, when the user opens the same chat in a second
  tab, then that tab shows the reply streaming too.
- **US-2.3** Given a user without access to the chat, when they ask to follow its reply, then the
  request is rejected with `403` and nothing of the reply is sent.

### US-3 Stop and send stay reliable (P1)

As a user, I want stop and send to do exactly what I asked, so that I don't get errors or a reply
to the wrong message.

- **US-3.1** Given a reply that is generating, when the user stops it and sends a new message right
  away, then the new reply starts without an "already generating" error.
- **US-3.2** Given a stopped reply, when the new reply streams, then it contains nothing from the
  stopped reply.
- **US-3.3** Given a message the user just sent, when they stop before the reply begins, then no
  reply is generated and no credits are charged.
- **US-3.4** Given the connection is reconnecting, when the user sends a message, then it is
  delivered once after reconnect and its reply streams.

### US-4 Reconnecting stays calm (P2)

As a user, I want the app to reconnect sensibly, so that a signed-out session or an outage doesn't
leave the chat retrying forever.

- **US-4.1** Given the session expired while the connection was down, when reconnecting fails,
  then the user is taken to sign in.
- **US-4.2** Given the device wakes from sleep or comes back online, when the old connection is
  dead, then the app reconnects without waiting for the next heartbeat.
- **US-4.3** Rule: reconnect attempts wait longer after each failure, with random jitter, up to a
  fixed maximum.

## Testing

| Criterion        | Level             | Folder                            |
| ---------------- | ----------------- | --------------------------------- |
| US-1.1, US-1.2   | API (WebSocket)   | `apps/api/test/chat/`             |
| US-1.3, US-1.4   | API (WebSocket)   | `apps/api/test/chat/`             |
| US-1.5           | unit (transport)  | `apps/web/app/features/chat/lib/` |
| US-2.1, US-2.2   | e2e (Playwright)  | `apps/web/e2e/`                   |
| US-2.3           | API (WebSocket)   | `apps/api/test/chat/`             |
| US-3.1 to US-3.4 | API (WebSocket)   | `apps/api/test/chat/`             |
| US-4.1           | e2e (Playwright)  | `apps/web/e2e/`                   |
| US-4.2, US-4.3   | unit (composable) | `apps/web/app/composables/`       |

## Standards checklist

- **Deletion:** n/a. The buffer is in memory and holds no saved records.
- **Retention:** a finished reply's buffer is dropped about 2 minutes after it ends. Nothing is
  written to disk.
- **Erasure:** n/a. Nothing new is stored.
- **Docs:** none exists yet for chat behaviour. Stated in the PR body.

## Decisions

**In-memory buffer, not Redis.** The process that generates a reply is the API process. If it
dies, the reply dies with it, so a buffer in Redis would survive nothing useful today and adds
operations work. The buffer sits behind a small store interface, so a Redis store can follow with
multi-instance work. The alternative that lost: Redis Streams now.

**Built in-house, no package.** Socket.IO connection state recovery and Centrifugo both do replay,
but replace our WebSocket layer (auth, channels, client), and Centrifugo adds a service for every
self-hoster. The AI-specific packages are built for HTTP resume and Redis. The replay itself is
small, and the races are in our own frame handling either way. Revisit Centrifugo if realtime
grows into a platform (rooms, presence, several API instances). Package table in the research
note.
