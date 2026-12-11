// file: ws.controller.ts

import { logger } from '@repo/logger';
import type { Context } from 'hono';
import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { StatusCodes } from 'http-status-codes';
import type { AuthEnv } from '../middlewares/authMiddleware';
import { authMiddleware } from '../middlewares/authMiddleware';
import { requireAllowedOrigin } from '../middlewares/originMiddleware';
import {
  authorizeChannel,
  chatIdFromChannel,
  closeExpiredSocket,
  isSocketSessionValid,
  publishFrame,
  sendFrame,
} from '../services/channel.service';
import { chatRunStore, startChatRun } from '../services/chat-run.service';
import type { ChatRun } from '../services/chat-run.service';
import { streamChatRun } from '../services/chat.service';
import { toProblemDetails } from '../exceptions/problem-details';
import { createPrimaryId } from '@repo/utils';
import type {
  ChatRunFrameBody,
  MessageFramePayload,
  SubscribeFramePayload,
  WsEnvelope,
  WsErrorPayload,
} from '../ws/protocol';
import {
  abortFramePayloadSchema,
  aboutBlankErrorPayload,
  messageFramePayloadSchema,
  parseWsEnvelope,
  subscribeFramePayloadSchema,
} from '../ws/protocol';
import type { ChatServerWebSocket } from '../ws/socket';
import { upgradeWebSocket } from '../ws/socket';

function toErrorPayload(error: unknown): WsErrorPayload {
  if (!(error instanceof HTTPException)) {
    logger.error('Unhandled error in chat WS stream', error);
  }

  const { type, status, title, detail } = toProblemDetails(error);
  return { type, status, title, code: status, message: detail ?? title };
}

function parseMessagePayload(payload: unknown): MessageFramePayload | null {
  const result = messageFramePayloadSchema.safeParse(payload);
  return result.success ? result.data : null;
}

type ReplayRequest =
  | { kind: 'none' }
  | { kind: 'invalid' }
  | { kind: 'replay'; request: SubscribeFramePayload };

function parseSubscribePayload(payload: unknown): ReplayRequest {
  if (payload == null) {
    return { kind: 'none' };
  }
  const result = subscribeFramePayloadSchema.safeParse(payload);
  return result.success ? { kind: 'replay', request: result.data } : { kind: 'invalid' };
}

/** Sends `subscribed`, then what the client missed of its run, or `gone` when the server no longer holds it. */
function acknowledgeAndReplay(
  raw: ChatServerWebSocket,
  channel: string,
  request: ReplayRequest,
): void {
  const chatId = chatIdFromChannel(channel);
  const run = chatId ? chatRunStore.get(chatId) : undefined;
  sendFrame(raw, {
    channel,
    type: 'subscribed',
    payload: { chatRun: run ? { chatRunId: run.chatRunId, status: run.status } : null },
  });

  if (request.kind !== 'replay') {
    return;
  }

  const { chatRunId, lastSeq } = request.request;
  if (run?.chatRunId !== chatRunId || !run.resumable) {
    sendFrame(raw, { channel, type: 'gone', payload: { chatRunId } });
    return;
  }

  for (const frame of run.frames.slice(lastSeq + 1)) {
    sendFrame(raw, frame);
  }
}

/** Aborts the run named in the payload, or the chat's running run when there is no payload. */
function abortChatRun(chatId: string, payload: unknown): void {
  const named = abortFramePayloadSchema.safeParse(payload);
  if (named.success) {
    chatRunStore.requestAbort(chatId, named.data.chatRunId);
    return;
  }

  const run = chatRunStore.get(chatId);
  if (run?.status === 'running') {
    chatRunStore.requestAbort(chatId, run.chatRunId);
  }
}

/** Appends the frame to the run, then fans it out to every subscriber of the chat. */
function publishRunFrame(raw: ChatServerWebSocket, run: ChatRun, frame: ChatRunFrameBody): void {
  publishFrame(raw, chatRunStore.append(run, frame));
}

/**
 * Streams one run to the chat's subscribers and ends it with a `done` or `error`
 * frame. Never throws: it runs detached from the socket's frame chain.
 */
async function streamChatRunToSubscribers(
  raw: ChatServerWebSocket,
  run: ChatRun,
  channel: string,
  params: { chatId: string; userId: string; message: unknown },
): Promise<void> {
  try {
    await streamChatRun(run, params, (payload) =>
      publishRunFrame(raw, run, { channel, type: 'chunk', payload }),
    );
    publishRunFrame(raw, run, { channel, type: 'done' });
    chatRunStore.finish(run, run.abortController.signal.aborted ? 'aborted' : 'done');
  } catch (error) {
    publishRunFrame(raw, run, { channel, type: 'error', payload: toErrorPayload(error) });
    chatRunStore.finish(run, 'error');
  }
}

export const wsController = new Hono()
  .basePath('/ws')
  .use(requireAllowedOrigin)
  .use(authMiddleware)
  .get(
    '/',
    upgradeWebSocket((c: Context<AuthEnv>) => {
      const user = c.get('user');
      const session = c.get('session');
      const reqRawHeaders = c.req.raw.headers;

      // Granted channels for this socket only, populated on a successful
      // `subscribe`. A topic string from the client is a request, never a
      // grant: only the server calls `raw.subscribe`.
      const grantedChannels = new Set<string>();
      let sessionExpiryTimer: ReturnType<typeof setTimeout> | undefined;

      let frameChain: Promise<void> = Promise.resolve();

      function sendError(
        raw: ChatServerWebSocket,
        channel: string,
        status: number,
        message: string,
      ) {
        sendFrame(raw, {
          channel,
          type: 'error',
          payload: aboutBlankErrorPayload(status, message),
        });
      }

      async function handleEnvelope(raw: ChatServerWebSocket, envelope: WsEnvelope): Promise<void> {
        const { channel, type, payload } = envelope;

        try {
          switch (type) {
            case 'subscribe': {
              const replayRequest = parseSubscribePayload(payload);
              if (replayRequest.kind === 'invalid') {
                sendError(raw, channel, StatusCodes.BAD_REQUEST, 'Invalid subscribe payload');
                return;
              }

              const sessionValid = await isSocketSessionValid(reqRawHeaders, session.id);
              if (!sessionValid) {
                closeExpiredSocket(raw, channel);
                return;
              }

              const authorized = await authorizeChannel(channel, user.id);
              if (!authorized) {
                sendError(raw, channel, StatusCodes.FORBIDDEN, 'Not authorized for this channel');
                return;
              }

              // No `await` from here on: a run frame can't be published
              // between the subscribe and the replay.
              raw.subscribe(channel);
              grantedChannels.add(channel);
              acknowledgeAndReplay(raw, channel, replayRequest);
              return;
            }

            case 'unsubscribe': {
              raw.unsubscribe(channel);
              grantedChannels.delete(channel);
              return;
            }

            case 'message': {
              const sessionValid = await isSocketSessionValid(reqRawHeaders, session.id);
              if (!sessionValid) {
                closeExpiredSocket(raw, channel);
                return;
              }

              if (!grantedChannels.has(channel)) {
                sendError(raw, channel, StatusCodes.FORBIDDEN, 'Not subscribed to this channel');
                return;
              }

              const chatId = chatIdFromChannel(channel);
              const messagePayload = parseMessagePayload(payload);

              if (!chatId || !messagePayload) {
                sendError(raw, channel, StatusCodes.BAD_REQUEST, 'Invalid message payload');
                return;
              }

              const stillAuthorized = await authorizeChannel(channel, user.id);
              if (!stillAuthorized) {
                raw.unsubscribe(channel);
                grantedChannels.delete(channel);
                sendError(raw, channel, StatusCodes.FORBIDDEN, 'Not authorized for this channel');
                return;
              }

              const run = await startChatRun(chatId, messagePayload.chatRunId ?? createPrimaryId());
              streamChatRunToSubscribers(raw, run, channel, {
                chatId,
                userId: user.id,
                message: messagePayload.message,
              }).catch((error: unknown) => {
                logger.error(`Chat run ${run.chatRunId} failed to end cleanly`, error);
                chatRunStore.finish(run, 'error');
              });
              return;
            }

            case 'abort': {
              if (!grantedChannels.has(channel)) {
                return;
              }

              const chatId = chatIdFromChannel(channel);
              if (chatId) {
                abortChatRun(chatId, payload);
              }
              return;
            }
          }
        } catch (error) {
          sendFrame(raw, { channel, type: 'error', payload: toErrorPayload(error) });
        }
      }

      return {
        onOpen(_event, ws) {
          // The socket is scheduled to close at session expiry; reconnect
          // re-runs full cookie auth via authMiddleware.
          const msUntilExpiry = session.expiresAt.getTime() - Date.now();
          sessionExpiryTimer = setTimeout(
            () => ws.close(1000, 'Session expired'),
            Math.max(msUntilExpiry, 0),
          );
        },

        async onMessage(event, ws) {
          // `ws.raw` comes through as `any` from Hono's singleton
          // `upgradeWebSocket` (see ws/socket.ts); assign it to Bun's real
          // ServerWebSocket type once here so everything downstream is typed.
          const raw: ChatServerWebSocket | undefined = ws.raw;
          if (!raw) {
            return;
          }

          // Raw heartbeat, deliberately outside the JSON envelope protocol
          // (see PRD "Liveness"). The web client's `useWebSocket` heartbeat
          // sends this as a plain text frame every 30s; Bun delivers text
          // frames as `string` (binary frames come through as
          // `ArrayBufferLike`, which can never equal this string). Reply
          // directly to this socket, not published to any topic, and skip
          // envelope parsing entirely so it never produces an error frame.
          if (event.data === 'ping') {
            raw.send('pong');
            return;
          }

          const envelope = parseWsEnvelope(event.data);
          if (!envelope) {
            sendFrame(raw, {
              channel: '',
              type: 'error',
              payload: aboutBlankErrorPayload(StatusCodes.BAD_REQUEST, 'Invalid frame'),
            });
            return;
          }

          // Control frames of one socket run one after another, so a `message`
          // right behind a `subscribe` sees the grant. A run itself is detached.
          frameChain = frameChain
            .then(() => handleEnvelope(raw, envelope))
            .catch((error: unknown) => logger.error('Unhandled error in WS frame chain', error));
        },

        onClose() {
          clearTimeout(sessionExpiryTimer);
        },
      };
    }),
  );
