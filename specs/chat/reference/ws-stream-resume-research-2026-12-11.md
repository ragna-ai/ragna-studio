---
type: reference
---

# Chat stream resume after a WebSocket drop: research (2026-12-11)

Reference note for issue #581 ([PRD](../581-stream-resume/prd.md)). What happens today when the
chat WebSocket drops mid-reply, and how other projects make token streams resumable.

## Current behaviour

- The server does not tie the run to the socket. `onClose` in `apps/api/src/controllers/ws.controller.ts`
  only clears the session timer. `runChatStream` finishes, persists the assistant message and
  settles credits.
- Nothing buffers chunks, and `WebSocketChatTransport.reconnectToStream` returns `null`. Chunks
  published between the drop and the new `subscribe` are lost.
- The client re-subscribes in `onConnected` (`useWebSocketChannel.ts`). The transport's
  `ReadableStream` stays open, so `useChat` keeps applying chunks as if nothing happened.
- Gap length: about 2s after a clean close (reconnect delay). Up to about 40s after a silent drop
  (30s heartbeat interval plus 10s pong timeout).

| Lost during the gap                                     | Result                                                                                  |
| ------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Only `text-delta`s of a part already started            | Silent hole in the text.                                                                |
| A `text-start` / `reasoning-start` / `tool-input-start` | AI SDK throws `text-delta for missing text part with ID ...`. Generic error shows.      |
| The `done` frame                                        | Stream never closes. Stop is the only way out; `onFinish` then reports `isAbort: true`. |
| The whole run (API restart)                             | User message persisted, no assistant message. Client waits for `done` forever.          |

A reload always shows the correct persisted reply.

### Bun topics keep no history (tested)

Tested with Bun's `Bun.serve` WebSocket topics:

- `ws.publish()` on a socket that has already closed still reaches the topic's other
  subscribers. So a re-subscribed socket gets every chunk published after it re-joins.
- A socket that subscribes after a publish never receives that message. Topics are live fan-out
  only. The per-socket backpressure buffer (`backpressureLimit`) belongs to one live connection
  and is dropped on close.
- The WebSocket protocol has no resume either. A reconnect is a new connection.

So Bun covers the live fan-out. The buffer, the sequence numbers and the replay are ours to build.

## Findings

### The common pattern: ordered chunk log plus offset

All sources below converge on the same shape:

1. Generation outlives the connection.
2. Every chunk is appended to an ordered log keyed by the run, stored apart from the connection.
3. Each chunk has a monotonic offset or sequence number.
4. On reconnect the client sends the last offset it applied. The server replays everything after
   it, then switches to live. A finished run replays to the end. A run that no longer exists is
   reported, and the client falls back to persisted state.

Examples:

- **AI SDK resumable streams**: POST starts the run and registers the stream with
  `resumable-stream` via `consumeSseStream`; the chat stores `activeStreamId`. A GET endpoint
  reattaches. `useChat` with `resume: true` calls it on mount and when the page becomes visible
  after a network drop. The default transport treats a resume as a full replay and rebuilds the
  message from the first `start` chunk; `resumeStreamIsReplay: false` switches to "remaining
  chunks only".
- **vercel/resumable-stream** (MIT): Redis pub/sub. The first request is the producer; a later
  consumer asks the producer for the buffered chunks, then follows live. Supports a `resumeAt`
  position. Returns "Stream is already done" for a finished stream.
- **Electric Durable Streams**: every position has an opaque, monotonic offset. Clients resume
  with "everything after offset X". The server keeps no per-client state.
- **OpenAI Responses API**: background runs can be resumed with `starting_after={sequence_number}`.
- **assistant-ui**: producer writes every chunk to a store; a reconnect is a consumer that reads
  the store, then follows the producer until it finalizes.

### zirkelc/ai-resumable-stream

MIT, v3.5.0 (published 2026-11-30), AI SDK 7 (`ai ^7`), 28 stars. Wraps a UI message stream so
it can be resumed and stopped across processes.

- Pluggable `StreamAdapter`: `createStream`, `resumeStream`, `requestStop`, `onStopRequested`.
- **Redis adapter**: chunks stay in the producing process's memory. Redis carries pointers, stop
  signals, a liveness heartbeat, and pub/sub to ask the producer for its chunks. A resume works
  only while the producer is alive. Needs the `redis` (node-redis) client and two connections.
- **S3 Express adapter**: chunks in one appendable object, so a resume works without the producer.
  One billed `PutObject` per flush.
- Resume is a full replay from the start. No offset.
- `resumeStream` returns `null` for unknown, finished and failed streams alike.
- `streamId` (the chat) and `generationId` (one run) are separate ids.
- A stop that arrives before the run starts is stored, not lost.

Fit for RAGNA Studio: not as a dependency. Its Redis layer solves cross-instance producer lookup
and stop routing, which a single API process doesn't need, and adds a second Redis client next
to BullMQ's ioredis. Its HTTP response shape and full-replay-only resume fit our open WebSocket
stream poorly, and its `null` doesn't tell "finished" from "gone". Ideas worth borrowing: the
chat id vs run id split, stored early stops, a short producer-ack timeout as the "gone" signal,
and the adapter shape for a later Redis or S3 store.

### Packages that do replay (dependency check)

Weekly downloads from npm on 2026-12-11.

| Package                                | License                    | Last publish | Weekly downloads | What it is                                                                                 | Verdict                                                                                                                                                                                             |
| -------------------------------------- | -------------------------- | ------------ | ---------------- | ------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `resumable-stream` (Vercel)            | ISC                        | 2026-09      | 778k             | Redis-backed resumable HTTP streams                                                        | No. Needs Redis and the `redis` client, built for a GET resume endpoint, replay from a character position.                                                                                          |
| `ai-resumable-stream`                  | MIT                        | 2026-11      | 2k               | AI SDK wrapper with Redis or S3 adapters                                                   | No. See its section above.                                                                                                                                                                          |
| `socket.io` + `@socket.io/bun-engine`  | MIT                        | 2026-09      | 27.7M / 66k      | Replaces our protocol; "connection state recovery" replays per socket session with offsets | No. Replaces our auth, channels and client. Recovery is per socket session, so no reload or second-tab resume. Bun engine is 0.1.x. Known gap (issue #5282) when the client notices the drop first. |
| Centrifugo server + `centrifuge` (SDK) | Apache-2.0 server, MIT SDK | 2026-10      | 2.7M (SDK)       | Separate Go realtime server with channel history, offset + epoch recovery, `since` resume  | Strongest fit on paper, but a platform decision: a new service for every self-hoster, our WS layer moves into it, Redis engine for history across restarts.                                         |
| `@durable-streams/server` / `client`   | Apache-2.0                 | 2026-09      | 375k (client)    | HTTP durable stream protocol (Electric)                                                    | No. HTTP/SSE, not WebSocket; server pulls `lmdb` (native build).                                                                                                                                    |

None fixes the races in our own frame handling (concurrent `subscribe`/`message`, error frames to
one socket, stop-then-send, early abort). The replay itself is a list, a counter and a TTL.

### Pitfalls others hit

- **Stop vs resume**: with AI SDK resumable streams, `stop()` only closes the connection, so the
  run continues and gets resumed. They need a separate stop endpoint. We already have this: the
  `abort` frame cancels the run server-side.
- **Auth on resume**: the AI SDK reference resume endpoint has none. Our `subscribe` already runs
  `authorizeChannel`, so a replay on subscribe inherits it.
- **Expiry**: the buffer needs a TTL after the run ends.
- **Write volume**: every chunk of every reply is written, though few are ever resumed. Batching
  writes reduces it but can make a reconnecting client ask for an offset not yet stored.
- **Message identity**: a replay must reuse the same assistant message id, or the client appends
  a second answer.
- **Crash**: a buffer survives a client drop, not a dead producer. The client still needs a
  "run is gone" signal to stop waiting.

### Snapshot instead of replay

Ably argues for a session model: on reconnect the client loads the current conversation state,
including the partial in-flight message, then joins the live stream. Less token-level bookkeeping,
but the server must hold the accumulated partial message, and `useChat` has no clean way to
replace an in-flight message mid-stream. Vendor post, no benchmarks.

## Questions and answers

**What actually happens if the WebSocket drops mid-reply and recovers?** The server finishes and
persists the reply. The client re-subscribes and receives chunks again, but the ones published
during the gap are lost. See "Current behaviour" above.

**Does `ai-resumable-stream` help as a package or as inspiration?** Inspiration only. See its
section above.

**Isn't replay already part of Bun's WebSocket?** No. Bun topics are live fan-out with no history.
Tested: a late subscriber never sees earlier messages.

**What is the recommended approach?** An in-memory per-run chunk buffer with run ids and sequence
numbers, replayed on `subscribe`, behind a small store interface so a Redis store can follow when
the API runs more than one instance. Redis now would add operations work without surviving a
crash, because the producer dies with the API process. Details and races in
[design.md](../581-stream-resume/design.md).

**Isn't there an npm package, so we don't reinvent the wheel?** Checked five (table above). The
general-purpose answers are Socket.IO connection state recovery and Centrifugo. Both replace our
WebSocket layer rather than plug into it. The AI-specific ones are built for HTTP and Redis. The
part we'd write ourselves is small; the races are in our own code either way.

## Sources

- [Socket.IO: Connection state recovery](https://socket.io/docs/v4/tutorial/step-6)
- [Socket.IO issue #5282](https://github.com/socketio/socket.io/issues/5282)
- [Centrifugo: History and recovery](https://centrifugal.dev/docs/server/history_and_recovery)
- [Centrifugo: Scaling AI token streams](https://centrifugal.dev/blog/2026/03/01/scaling-ai-token-streams-with-centrifugo)
- [AI SDK: Chatbot resume streams](https://ai-sdk.dev/docs/ai-sdk-ui/chatbot-resume-streams)
- [vercel/resumable-stream](https://github.com/vercel/resumable-stream)
- [zirkelc/ai-resumable-stream](https://github.com/zirkelc/ai-resumable-stream)
- [Durable Streams protocol](https://github.com/durable-streams/durable-streams)
- [Electric: Announcing Durable Streams](https://electric.ax/blog/2025/12/09/announcing-durable-streams)
- [assistant-ui: Resumable streams](https://www.assistant-ui.com/docs/guides/resumable-streams)
- [Ably: AI chat stream resumption](https://ably.com/blog/ai-chat-stream-resumption) (vendor post)
- [Ably: Resumable token streaming](https://ably.com/blog/token-streaming-for-ai-ux) (vendor post)
