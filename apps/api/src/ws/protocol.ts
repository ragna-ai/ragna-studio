import { ABOUT_BLANK } from '@repo/api-errors';
import { primaryIdSchema } from '@repo/utils';
import { getReasonPhrase } from 'http-status-codes';
import * as z from 'zod';

// Channels are `<resourceType>:<resourceId>`.
const clientFrameTypeSchema = z.enum(['subscribe', 'unsubscribe', 'message', 'abort']);

export const wsEnvelopeSchema = z.object({
  channel: z.string().min(1),
  type: clientFrameTypeSchema,
  payload: z.unknown().optional(),
});

export type WsEnvelope = z.infer<typeof wsEnvelopeSchema>;

/** The server rebuilds history itself; chat.service does the deep UIMessage validation. */
export const messageFramePayloadSchema = z.object({
  // The server makes one up for older clients.
  chatRunId: primaryIdSchema.optional(),
  // A bare z.unknown() is optional in Zod, so require it here.
  message: z.unknown().refine((value) => value != null, 'message is required'),
});

export type MessageFramePayload = z.infer<typeof messageFramePayloadSchema>;

/** `lastSeq` -1 asks for the whole run. */
export const subscribeFramePayloadSchema = z.object({
  chatRunId: primaryIdSchema,
  lastSeq: z.number().int().min(-1),
});

export type SubscribeFramePayload = z.infer<typeof subscribeFramePayloadSchema>;

export const abortFramePayloadSchema = z.object({ chatRunId: primaryIdSchema });

export interface WsErrorPayload {
  type: string;
  status: number;
  title: string;
  detail?: string;
}

/** For protocol failures without a specific problem type. */
export function aboutBlankErrorPayload(status: number, detail: string): WsErrorPayload {
  return { type: ABOUT_BLANK, status, title: getReasonPhrase(status), detail };
}

export interface SubscribedChatRun {
  chatRunId: string;
  status: 'running' | 'done' | 'error' | 'aborted';
}

/** Before the store numbers it. */
export type ChatRunFrameBody =
  | { channel: string; type: 'chunk'; payload: unknown }
  | { channel: string; type: 'done' }
  | { channel: string; type: 'error'; payload: WsErrorPayload };

/** `seq` starts at 0, per run. */
export type ChatRunFrame = ChatRunFrameBody & { chatRunId: string; seq: number };

export type OutgoingWsFrame =
  | { channel: string; type: 'subscribed'; payload: { chatRun: SubscribedChatRun | null } }
  | { channel: string; type: 'gone'; payload: { chatRunId: string } }
  // Belongs to no run.
  | { channel: string; type: 'error'; payload: WsErrorPayload }
  | ChatRunFrame;

export function parseWsEnvelope(data: unknown): WsEnvelope | null {
  if (typeof data !== 'string') {
    return null;
  }

  let json: unknown;
  try {
    json = JSON.parse(data);
  } catch {
    return null;
  }

  const result = wsEnvelopeSchema.safeParse(json);
  return result.success ? result.data : null;
}
