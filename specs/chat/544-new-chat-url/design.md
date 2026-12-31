---
type: design
---

# Chat: a new chat gets its own address and title (design)

> Design for [prd.md](./prd.md). Issue #544. Research:
> [reference/new-chat-url-research-2026-12-06.md](../reference/new-chat-url-research-2026-12-06.md).

## Assessment of today's code

| Where                                             | What happens                                                                                                                                                                                                  |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/web/app/pages/chat/index.vue`               | Start page. Crumb hardcoded to "New chat".                                                                                                                                                                    |
| `apps/web/app/pages/chat/[chatId].vue`            | Chat page. Renders `<ChatConversation v-if="data?.chat" :key="data.chat.id">`.                                                                                                                                |
| `ChatConversation.vue` `ensureChat()`             | Creates the chat lazily on the first send or attachment and only sets a local `chatId` ref. The route never changes.                                                                                          |
| `ChatConversation.vue` `onData`                   | Handles `data-chatTitle` with `useHead()`. That runs outside setup: it never touches the crumb, and its head entries are never disposed.                                                                      |
| `WebSocketChatTransport.reconnectToStream`        | Returns `null`. A remount mid-reply loses the reply.                                                                                                                                                          |
| `apps/api/src/services/chat.service.ts` `execute` | Title runs as a detached `titlePromise.then(...)`. `updateChatTitle` is not awaited and not caught.                                                                                                           |
| `ai@7` `createUIMessageStream`                    | Closes the stream once `execute`'s promise and merged streams settle. Later `writer.write` calls are swallowed by `safeEnqueue`'s empty `catch`. The detached title write is therefore lost on short replies. |
| `generateChatTitle` (`@repo/ai`)                  | Never rejects. It retries empty titles and falls back to "Chat".                                                                                                                                              |
| `updateChatTitle` (`@repo/database`)              | Updates unconditionally, so it overwrites a rename made in the meantime.                                                                                                                                      |
| `chat.store.ts`                                   | Holds `title` next to the query cache: two sources of truth.                                                                                                                                                  |

A plain `navigateTo('/chat/<id>')` after creation remounts the conversation, because the two pages
are separate route records. Merging them is not enough on its own: Nuxt keys `<NuxtPage>` by the
interpolated path, so it needs `key: false` too (see the comment in `pages/mail/[[threadId]].vue`).

## Web

### One page: `pages/chat/[[chatId]].vue`

Replaces `index.vue` and `[chatId].vue`. `history.vue` and `search.vue` are static and keep
priority over the optional param.

```ts
definePageMeta({
  key: false,
  validate: (route) => hasValidOptionalChatId(route.params),
});
```

`hasValidOptionalChatId` goes next to `hasValidChatId` in `composables/useRouteValidation.ts`,
like `hasValidOptionalEmailThreadId`.

### Adopting the created chat

`ChatConversation` doesn't touch the router. It emits `created(chatId)` from `ensureChat()`. The
page owns the address and the conversation's key:

```ts
const adoptedChatId = ref<string | null>(null);
const conversationKey = ref(createPrimaryId());

watch(routeChatId, (next) => {
  if (next && next === adoptedChatId.value) return; // our own replace: keep the instance
  adoptedChatId.value = null;
  conversationKey.value = next ?? createPrimaryId(); // new chat or another chat: remount
});

function onCreated(chatId: string) {
  if (routeChatId.value) return; // US-1.4: the user already left the start page
  adoptedChatId.value = chatId;
  router.replace(`/chat/${chatId}`); // replace, never push (US-1.3)
}
```

- The guard in `onCreated` also has to cover an unmounted page. The component instance is gone
  when the user left the chat area, so the emit never reaches a handler.
- Render the conversation keyed by `conversationKey`, never by `data.chat.id`. Show the loading
  and error states only when the conversation isn't adopted. Otherwise a refetch would unmount
  it mid-reply.
- The create response is the raw chat row (`agentId`, no `agent`), not the detail shape, so it
  never seeds the detail cache. The adopted conversation renders without detail data. The top
  bar's title and agent appear once the detail query loads.
- The detail query refetches on `onFinish` (it invalidates `chatKeys.all`). That is harmless:
  `ChatConversation` reads `initialMessages` only once.
- `ChatConversation` now gets `chatId` and `agent` from the page in both modes. `isAgentLocked`
  stays `chatId !== null`.

### Title

- Single source: the detail cache. The crumb and `useHead` read
  `data.value?.chat.title`, and fall back to "New chat" when there is no chat yet (US-3.5).
- `onData` for `data-chatTitle` calls `setQueryData` on the detail entry and updates the title in
  the cached list entries. The `useHead` call in `onData` is removed.
- `chatStore.title` is dropped or mirrors the cache. Callers of `chatStore` are checked when
  building.

## API (`apps/api/src/services/chat.service.ts`)

- `execute` returns a promise that awaits the title work, so the stream stays open until the
  title is saved and its `data-chatTitle` part is written (US-3.2). The merged model stream is
  unchanged.
- `generateChatTitle` gets a 10 second `timeout` (`generateText` supports it) on top of its
  retries, so a slow title model can't hold the turn open. On timeout the fallback "Chat" is kept
  and nothing is written (US-3.3).
- The title write runs inside `tryCatch` and logs on failure. No unhandled rejection.
- Abort: the title work still runs to its end on its own. Only the stream write is skipped, the
  saved title is picked up by the next refetch.

## Database (`packages/database/src/repositories/chat.repo.ts`)

A new `setGeneratedChatTitle` updates only while the title is still the default "Chat"
(`WHERE title = 'Chat'` plus the chat scope). It returns `null` when a rename won (US-3.4). Then
the server writes no title part. The default lives in one exported constant shared with
`createChatForWorkspace` and the title fallback. No schema change.

## Edge cases

| #   | Case                                            | Handling                                                                                                                        |
| --- | ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| 1   | "New chat" or another chat while a chat is open | The route watcher sets a new `conversationKey`, the conversation remounts (US-2.1, US-2.2).                                     |
| 2   | "New chat" while already on the start page      | Same route, nothing changes today. After this change the open chat has its own address, so "New chat" is a real navigation.     |
| 3   | User leaves before `createNewChat` resolves     | `onCreated` checks the route, or never runs after unmount (US-1.4).                                                             |
| 4   | Back after the first send                       | `router.replace` leaves no start page entry (US-1.3). Forward and Back between chats remount by key.                            |
| 5   | Reload mid-reply                                | The chat opens with the persisted messages. The reply in flight is not resumed (non-goal).                                      |
| 6   | Attachment creates the chat                     | Adopted on creation like a send (PRD decision).                                                                                 |
| 7   | Short reply, slow title                         | The stream waits for the title within the time limit. `onFinish` refetches and sees it (US-3.2).                                |
| 8   | Rename during generation                        | Conditional update. The rename wins (US-3.4).                                                                                   |
| 9   | Title model fails or times out                  | Fallback "Chat", reply unaffected (US-3.3).                                                                                     |
| 10  | First turn errors                               | The title is still generated and saved. A later send doesn't regenerate it (existing rule: only when the chat had no messages). |
| 11  | Workspace switch with a chat open               | Existing behaviour. The chat id belongs to the old workspace, the detail query shows the error state.                           |
| 12  | Other tabs                                      | Their lists refresh on the next fetch. Push is a non-goal.                                                                      |
| 13  | Invalid id in the address                       | `validate` rejects malformed ids. A well-formed but foreign id shows the error state (US-2.3).                                  |

## Tests

- e2e in `apps/web/e2e/new-chat-address.spec.ts`. It reuses the scripted model from
  `agent-chat.spec.ts`. US-1.4 delays the create request with `page.route` and opens another chat
  meanwhile.
- API in `apps/api/test/chat/`: the title part is in the stream even when the reply finishes
  first; a rename before the title is saved survives; a failing title model keeps "Chat" and the
  reply completes.
