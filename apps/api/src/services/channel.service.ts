import { auth } from '@repo/auth/server';
import { getChatByIdForUser, getWorkspaceAccess } from '@repo/database';
import { StatusCodes } from 'http-status-codes';
import type { ChatServerWebSocket } from '../ws/socket';
import { aboutBlankErrorPayload, type OutgoingWsFrame } from '../ws/protocol';

type ChannelResourceType = 'chat';

type ChannelAuthorizer = (resourceId: string, userId: string) => Promise<boolean>;

// Same ownership check as the REST route, so a WS subscribe isn't a weaker side door.
async function canAccessChat(chatId: string, userId: string): Promise<boolean> {
  const chatRecord = await getChatByIdForUser({ chatId, userId });
  if (!chatRecord) {
    return false;
  }

  const access = await getWorkspaceAccess({ workspaceId: chatRecord.workspaceId, userId });
  return access !== null;
}

const channelAuthorizers: Record<ChannelResourceType, ChannelAuthorizer> = {
  chat: canAccessChat,
};

function isChannelResourceType(value: string): value is ChannelResourceType {
  return value in channelAuthorizers;
}

type ParsedChannel = { type: ChannelResourceType; resourceId: string };

function parseChannel(channel: string): ParsedChannel | null {
  const separatorIndex = channel.indexOf(':');
  if (separatorIndex === -1) {
    return null;
  }

  const type = channel.slice(0, separatorIndex);
  const resourceId = channel.slice(separatorIndex + 1);

  if (!resourceId || !isChannelResourceType(type)) {
    return null;
  }

  return { type, resourceId };
}

/** Null for non-chat channels. */
export function chatIdFromChannel(channel: string): string | null {
  const parsed = parseChannel(channel);
  return parsed?.type === 'chat' ? parsed.resourceId : null;
}

/** A client's channel string is a request, never a grant. */
export async function authorizeChannel(channel: string, userId: string): Promise<boolean> {
  const parsed = parseChannel(channel);
  if (!parsed) {
    return false;
  }

  return channelAuthorizers[parsed.type](parsed.resourceId, userId);
}

/** For acks and errors to the requesting socket only. */
export function sendFrame(ws: ChatServerWebSocket, frame: OutgoingWsFrame): void {
  ws.send(JSON.stringify(frame));
}

/** The one seam for all broadcasting, so a Redis bridge only touches this. */
export function publishFrame(ws: ChatServerWebSocket, frame: OutgoingWsFrame): void {
  ws.publish(frame.channel, JSON.stringify(frame));
}

const WS_POLICY_VIOLATION_CODE = 1008;

/** False when the session is gone, expired or replaced. */
export async function isSocketSessionValid(
  upgradeHeaders: Headers,
  openedSessionId: string,
): Promise<boolean> {
  const current = await auth.api.getSession({ headers: upgradeHeaders });
  return current?.session.id === openedSessionId;
}

/** Sends a 401 frame and closes. */
export function closeExpiredSocket(ws: ChatServerWebSocket, channel: string): void {
  const message = 'Session expired';
  sendFrame(ws, {
    channel,
    type: 'error',
    payload: aboutBlankErrorPayload(StatusCodes.UNAUTHORIZED, message),
  });
  ws.close(WS_POLICY_VIOLATION_CODE, message);
}
