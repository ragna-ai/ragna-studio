---
type: reference
---

# New chat address and title: research (2026-12-06)

Reference note for issue #544 ([PRD](../544-new-chat-url/prd.md)). How other chat apps and the
libraries we use handle the switch from "new chat" to the chat's own address.

## Findings

### Changing the address without a remount is the common pattern

- **Vercel AI chatbot** (Next.js template, `components/chat.tsx`): the client generates the chat
  id before the first send and passes it to `useChat`. After the first message it calls
  `window.history.replaceState({}, '', '/chat/' + id)`. The address changes without a router
  navigation, so the component that holds the stream stays mounted.
- **Sim** (simstudioai/sim PR #8703): uses the same `replaceState` trick and hit a bug. The
  framework router stored the start page's state in that history entry, so Back rebuilt the
  empty start page at the chat's address. Their fix hands the address back to the router with
  `router.replace` when that entry is restored.
- **Next.js** only made `history.replaceState` router-aware in 16.2. Projects relying on it note
  they re-check it after every upgrade.

Takeaway for us: the goal (no remount mid-reply) is standard. Bypassing the router is the fragile
part. Vue Router has no such integration. With raw `replaceState`, `route.params` stays stale and
Back restores the wrong state, the same class of bug as Sim's.

### Nuxt: one route record plus a stable page key

- Nuxt optional params (`[[id]].vue`) match the page with and without the id.
- `definePageMeta({ key })` controls when `<NuxtPage>` re-renders. A key that doesn't change means
  the page renders once and is reused across param changes. `keepalive` does not solve it.
- Nuxt keys pages by the interpolated path by default, so one route record alone still remounts
  per id. Our `pages/mail/[[threadId]].vue` already uses `key: false` for that reason.
- Vue Router: when a component is reused across param changes, watch the specific param
  (`route.params.id`), not the whole route.

### AI SDK

- Its persistence guide creates the chat id on the server and redirects to `/chat/[id]` before
  the chat UI mounts. That fits apps that create the chat when the page opens. RAGNA Studio
  creates the chat lazily, after the agent is picked, so the redirect would come mid-flow.
- Message ids should be stable before messages are stored (we already use `createPrimaryId`).
- Resumable streams are the robust answer to a reload mid-reply. Without them,
  `result.consumeStream()` keeps the server run going after a disconnect so `onEnd` still saves
  the result.
- `createUIMessageStream` (ai 7.0.185, read in `node_modules`) closes the stream once `execute`'s
  returned promise and all merged streams settle. `writer.write` after that is swallowed by an
  empty `catch` in `safeEnqueue`. A detached promise that writes later loses its part silently.

## Options weighed

| Option                                   | Reply survives          | Router in sync | Verdict                                          |
| ---------------------------------------- | ----------------------- | -------------- | ------------------------------------------------ |
| `navigateTo` right after create          | No (remount, no resume) | Yes            | Rejected                                         |
| `navigateTo` in `onFinish`               | Yes                     | Yes, but late  | Rejected: wrong address for the whole first turn |
| `history.replaceState` (Vercel)          | Yes                     | No             | Rejected: stale params, Back bug class           |
| One page, `key: false`, `router.replace` | Yes                     | Yes            | Chosen                                           |
| Resumable streams, then plain navigate   | Yes                     | Yes            | Later, own issue                                 |

## Sources

- [vercel/ai-chatbot `components/chat.tsx`](https://github.com/vercel/ai-chatbot/blob/main/components/chat.tsx)
- [simstudioai/sim PR #8703: new chat history entry on Back](https://github.com/simstudioai/sim/pull/8703)
- [Next.js discussion #18072: change the URL without re-rendering](https://github.com/vercel/next.js/discussions/18072)
- [Nuxt 4 pages directory: optional params](https://nuxt.com/docs/4.x/directory-structure/app/pages)
- [Nuxt `definePageMeta` key](https://nuxt.com/docs/3.x/api/utils/define-page-meta)
- [Nuxt discussion #16224: reuse a route component across routes](https://github.com/nuxt/nuxt/discussions/16224)
- [Vue Router: Composition API, watching params](https://router.vuejs.org/guide/advanced/composition-api.html)
- [AI SDK: chatbot message persistence](https://ai-sdk.dev/docs/ai-sdk-ui/chatbot-message-persistence)
