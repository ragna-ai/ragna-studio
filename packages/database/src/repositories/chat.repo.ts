import { createPrimaryId } from '@repo/utils';
import { and, eq, inArray, lte, sql } from 'drizzle-orm';
import { db } from '../db';
import { ChatMessageConflictError } from '../errors';
import type { Chat, ChatMessage } from '../schema';
import { agent, chat, chatAttachment, chatMessage } from '../schema';
import type { ICreateChat, ICreateChatMessage, IUpsertChatMessage } from '../zod';
import { agentImageMediaWith } from './agent.repo';

export type { Chat, ChatMessage } from '../schema';

/** A generated title may only replace this one. */
export const DEFAULT_CHAT_TITLE = 'Chat';

/** Chats are private to their author, so accessors are scoped by both. */
export interface ChatScope {
  userId: string;
  workspaceId: string;
}

function chatScopeFilter({ chatId, userId, workspaceId }: ChatScope & { chatId: string }) {
  return and(eq(chat.id, chatId), eq(chat.userId, userId), eq(chat.workspaceId, workspaceId));
}

/** Null when the agent is not in the workspace. */
export async function createChat(payload: ICreateChat): Promise<Chat | null> {
  const [createdChat] = await db
    .insert(chat)
    .select(
      db
        .select({
          id: sql<string>`${createPrimaryId()}::text`.as('id'),
          userId: sql<string>`${payload.userId}::text`.as('user_id'),
          workspaceId: agent.workspaceId,
          agentId: agent.id,
          title: sql<string>`${payload.title}::text`.as('title'),
          updatedAt: sql<Date>`${new Date().toISOString()}::timestamp`.as('updated_at'),
        })
        .from(agent)
        .where(and(eq(agent.id, payload.agentId), eq(agent.workspaceId, payload.workspaceId))),
    )
    .returning();

  return createdChat ?? null;
}

/** For the WS layer, which has no workspace id. */
export async function getChatByIdForUser(payload: { chatId: string; userId: string }) {
  const chatRecord = await db.query.chat.findFirst({
    columns: {
      id: true,
      userId: true,
      workspaceId: true,
      agentId: true,
      title: true,
      createdAt: true,
      updatedAt: true,
    },
    where: { id: payload.chatId, userId: payload.userId },
    with: {
      agent: {
        with: {
          aiModel: true,
        },
      },
      messages: {
        columns: {
          id: true,
          role: true,
          parts: true,
          metadata: true,
          createdAt: true,
        },
        // createdAt has second precision, so the uuidv7 id breaks ties.
        orderBy: (c, { asc }) => [asc(c.createdAt), asc(c.id)],
      },
    },
  });

  return chatRecord || null;
}

export async function getChatById(payload: ChatScope & { chatId: string }) {
  const chatRecord = await db.query.chat.findFirst({
    columns: {
      id: true,
      agentId: true,
      title: true,
      createdAt: true,
      updatedAt: true,
    },
    where: { id: payload.chatId, userId: payload.userId, workspaceId: payload.workspaceId },
    with: {
      agent: {
        columns: {
          id: true,
          name: true,
          icon: true,
          tone: true,
        },
        with: {
          ...agentImageMediaWith,
          aiModel: {
            columns: { id: true, provider: true, displayName: true },
          },
        },
      },
      messages: {
        columns: {
          id: true,
          role: true,
          parts: true,
          metadata: true,
          createdAt: true,
        },
        // createdAt has second precision, so the uuidv7 id breaks ties.
        orderBy: (c, { asc }) => [asc(c.createdAt), asc(c.id)],
      },
    },
  });

  return chatRecord || null;
}

export async function getChatCount({ userId, workspaceId }: ChatScope): Promise<number> {
  return db.$count(chat, and(eq(chat.userId, userId), eq(chat.workspaceId, workspaceId)));
}

export async function getChats({
  userId,
  workspaceId,
  limit,
  sort = 'desc',
  offset,
}: ChatScope & {
  limit?: number;
  sort?: 'asc' | 'desc';
  offset?: number;
}) {
  const chatRecords = await db.query.chat.findMany({
    columns: {
      id: true,
      agentId: true,
      title: true,
      forkedFromChatId: true,
      createdAt: true,
      updatedAt: true,
      lastMessageAt: true,
    },
    with: {
      agent: {
        columns: {
          id: true,
          name: true,
          icon: true,
          tone: true,
        },
        with: {
          ...agentImageMediaWith,
          aiModel: {
            columns: { id: true, provider: true, displayName: true },
          },
        },
      },
      forkedFromChat: {
        columns: { title: true },
      },
    },
    where: { userId, workspaceId },
    limit,
    offset,
    orderBy: (t, { desc, asc }) =>
      sort === 'asc' ? [asc(t.lastMessageAt), asc(t.id)] : [desc(t.lastMessageAt), desc(t.id)],
  });

  return chatRecords || [];
}

export async function updateChatTitle({
  chatId,
  userId,
  workspaceId,
  title,
}: ChatScope & {
  chatId: string;
  title: string;
}): Promise<Chat | null> {
  const [updatedChat] = await db
    .update(chat)
    .set({ title })
    .where(chatScopeFilter({ chatId, userId, workspaceId }))
    .returning();

  return updatedChat ?? null;
}

/** Null when the chat was renamed meanwhile. */
export async function setGeneratedChatTitle({
  chatId,
  userId,
  workspaceId,
  title,
}: ChatScope & {
  chatId: string;
  title: string;
}): Promise<Chat | null> {
  const [updatedChat] = await db
    .update(chat)
    .set({ title })
    .where(
      and(chatScopeFilter({ chatId, userId, workspaceId }), eq(chat.title, DEFAULT_CHAT_TITLE)),
    )
    .returning();

  return updatedChat ?? null;
}

/** False when the chat doesn't exist or isn't the caller's. */
export async function deleteChat(payload: ChatScope & { chatId: string }): Promise<boolean> {
  const deletedChats = await db
    .delete(chat)
    .where(chatScopeFilter(payload))
    .returning({ id: chat.id });

  return deletedChats.length > 0;
}

export async function createChatMessage(payload: ICreateChatMessage): Promise<ChatMessage> {
  const { chatId, role, parts, metadata } = payload;
  const [createdChatMessage] = await db
    .insert(chatMessage)
    .values({
      chatId,
      role,
      parts,
      metadata,
    })
    .returning();

  if (!createdChatMessage) {
    throw new Error('Failed to create chat message');
  }

  return createdChatMessage;
}

export async function createChatMessages(payload: ICreateChatMessage[]): Promise<ChatMessage[]> {
  const createdChatMessages = await db.insert(chatMessage).values(payload).returning();

  if (!createdChatMessages || createdChatMessages.length === 0) {
    throw new Error('Failed to create chat messages');
  }

  return createdChatMessages;
}

/** Atomic. Throws when a message id belongs to another chat. */
export async function upsertChatMessages(payload: IUpsertChatMessage[]): Promise<ChatMessage[]> {
  const chatIds = [...new Set(payload.map((message) => message.chatId))];

  const upsertedChatMessages = await db.transaction(async (tx) => {
    const rows = await tx
      .insert(chatMessage)
      .values(payload)
      .onConflictDoUpdate({
        target: chatMessage.id,
        set: {
          parts: sql`excluded.parts`,
          metadata: sql`excluded.metadata`,
          updatedAt: sql`(CURRENT_TIMESTAMP)`,
        },
        setWhere: eq(chatMessage.chatId, sql`excluded.chat_id`),
      })
      .returning();

    if (rows.length < payload.length) throw new ChatMessageConflictError();

    await tx
      .update(chat)
      .set({ lastMessageAt: sql`now()` })
      .where(inArray(chat.id, chatIds));

    return rows;
  });

  return upsertedChatMessages;
}

// pg_trgm substring search over chat titles and message text.

function toSearchPattern(query: string): string {
  return `%${query}%`;
}

// Raw SQL is safe: only the two literal keywords, never caller text.
function matchOperator(caseSensitive: boolean) {
  return sql.raw(caseSensitive ? 'LIKE' : 'ILIKE');
}

/** Scoped to one author and workspace, so only their message jsonb is unpacked. */
function chatSearchRankedMatchesCte(
  { userId, workspaceId }: ChatScope,
  pattern: string,
  caseSensitive: boolean,
) {
  const operator = matchOperator(caseSensitive);

  return sql`
    WITH title_matches AS (
      SELECT ${chat.id} AS chat_id, ${chat.updatedAt} AS matched_at, true AS title_matched
      FROM ${chat}
      WHERE ${chat.userId} = ${userId} AND ${chat.workspaceId} = ${workspaceId}
        AND ${chat.title} ${operator} ${pattern}
    ), message_matches AS (
      SELECT ${chatMessage.chatId} AS chat_id, MAX(${chatMessage.createdAt}) AS matched_at, false AS title_matched
      FROM ${chatMessage}
      INNER JOIN ${chat} ON ${chat.id} = ${chatMessage.chatId}
      WHERE ${chat.userId} = ${userId} AND ${chat.workspaceId} = ${workspaceId}
        AND EXISTS (
          SELECT 1 FROM jsonb_array_elements(${chatMessage.parts}) AS part
          WHERE part ->> 'type' = 'text' AND part ->> 'text' ${operator} ${pattern}
        )
      GROUP BY ${chatMessage.chatId}
    ), combined_matches AS (
      SELECT chat_id, matched_at, title_matched FROM title_matches
      UNION ALL
      SELECT chat_id, matched_at, title_matched FROM message_matches
    ), ranked_chat_matches AS (
      SELECT chat_id, MAX(matched_at) AS matched_at, BOOL_OR(title_matched) AS title_matched
      FROM combined_matches
      GROUP BY chat_id
    )
  `;
}

export async function getChatSearchMatchCount({
  userId,
  workspaceId,
  query,
  caseSensitive,
}: ChatScope & {
  query: string;
  caseSensitive: boolean;
}): Promise<number> {
  const pattern = toSearchPattern(query);

  const result = await db.execute<{ count: string }>(sql`
    ${chatSearchRankedMatchesCte({ userId, workspaceId }, pattern, caseSensitive)}
    SELECT COUNT(*) AS count FROM ranked_chat_matches
  `);

  return Number(result.rows[0]?.count ?? 0);
}

interface ChatSearchMatch {
  chatId: string;
  matchedAt: Date;
  titleMatched: boolean;
}

async function getChatSearchMatches({
  userId,
  workspaceId,
  query,
  limit,
  offset,
  caseSensitive,
}: ChatScope & {
  query: string;
  limit: number;
  offset: number;
  caseSensitive: boolean;
}): Promise<ChatSearchMatch[]> {
  const pattern = toSearchPattern(query);

  const result = await db.execute<{
    chat_id: string;
    matched_at: Date;
    title_matched: boolean;
  }>(sql`
    ${chatSearchRankedMatchesCte({ userId, workspaceId }, pattern, caseSensitive)}
    SELECT chat_id, matched_at, title_matched
    FROM ranked_chat_matches
    ORDER BY matched_at DESC
    LIMIT ${limit} OFFSET ${offset}
  `);

  return result.rows.map((row) => ({
    chatId: row.chat_id,
    matchedAt: row.matched_at,
    titleMatched: row.title_matched,
  }));
}

export interface ChatSearchMatchedChat {
  id: string;
  title: string;
  updatedAt: Date;
  titleMatched: boolean;
  matchedAt: Date;
  agent: {
    id: string;
    name: string;
    icon: string | null;
    tone: string | null;
    imageMedia: { storageKey: string } | null;
    aiModel: { id: string; provider: string; displayName: string };
  };
}

export async function getChatSearchMatchedChats({
  userId,
  workspaceId,
  query,
  limit,
  offset,
  caseSensitive,
}: ChatScope & {
  query: string;
  limit: number;
  offset: number;
  caseSensitive: boolean;
}): Promise<ChatSearchMatchedChat[]> {
  const matches = await getChatSearchMatches({
    userId,
    workspaceId,
    query,
    limit,
    offset,
    caseSensitive,
  });
  if (matches.length === 0) {
    return [];
  }

  const chatIds = matches.map((match) => match.chatId);
  const chatRecords = await db.query.chat.findMany({
    columns: { id: true, title: true, updatedAt: true },
    where: { id: { in: chatIds } },
    with: {
      agent: {
        columns: { id: true, name: true, icon: true, tone: true },
        with: {
          ...agentImageMediaWith,
          aiModel: { columns: { id: true, provider: true, displayName: true } },
        },
      },
    },
  });
  const chatById = new Map(chatRecords.map((chatRecord) => [chatRecord.id, chatRecord]));

  // `IN (...)` doesn't keep order, so re-apply the ranking.
  return matches
    .map((match) => {
      const chatRecord = chatById.get(match.chatId);
      if (!chatRecord) {
        return null;
      }

      return {
        id: chatRecord.id,
        title: chatRecord.title,
        updatedAt: chatRecord.updatedAt,
        titleMatched: match.titleMatched,
        matchedAt: match.matchedAt,
        agent: {
          id: chatRecord.agent.id,
          name: chatRecord.agent.name,
          icon: chatRecord.agent.icon,
          tone: chatRecord.agent.tone,
          imageMedia: chatRecord.agent.imageMedia,
          aiModel: {
            id: chatRecord.agent.aiModel.id,
            provider: chatRecord.agent.aiModel.provider,
            displayName: chatRecord.agent.aiModel.displayName,
          },
        },
      };
    })
    .filter((matchedChat): matchedChat is ChatSearchMatchedChat => matchedChat !== null);
}

const SEARCH_SNIPPET_CONTEXT_CHARS = 60;

/** Highlights by hand: `ts_headline` only works with tsvector. */
function buildHighlightedSnippet(text: string, query: string, caseSensitive: boolean): string {
  const matchIndex = caseSensitive
    ? text.indexOf(query)
    : text.toLowerCase().indexOf(query.toLowerCase());
  if (matchIndex === -1) {
    // Defensive: SQL already matched every row.
    return text.slice(0, SEARCH_SNIPPET_CONTEXT_CHARS * 2);
  }

  const matchEnd = matchIndex + query.length;
  const windowStart = Math.max(0, matchIndex - SEARCH_SNIPPET_CONTEXT_CHARS);
  const windowEnd = Math.min(text.length, matchEnd + SEARCH_SNIPPET_CONTEXT_CHARS);

  const leadingEllipsis = windowStart > 0 ? '…' : '';
  const trailingEllipsis = windowEnd < text.length ? '…' : '';

  const textBefore = text.slice(windowStart, matchIndex);
  const match = text.slice(matchIndex, matchEnd);
  const textAfter = text.slice(matchEnd, windowEnd);

  return `${leadingEllipsis}${textBefore}<mark>${match}</mark>${textAfter}${trailingEllipsis}`;
}

export interface ChatSearchMessageSnippet {
  messageId: string;
  snippet: string;
}

export interface ChatSearchChatMessageSnippet extends ChatSearchMessageSnippet {
  chatId: string;
}

/** One query for all chats. Only the first matching part per message. */
export async function getChatSearchMessageSnippetsForChats({
  userId,
  chatIds,
  query,
  limit,
  caseSensitive,
}: {
  userId: string;
  chatIds: string[];
  query: string;
  limit: number;
  caseSensitive: boolean;
}): Promise<ChatSearchChatMessageSnippet[]> {
  if (chatIds.length === 0) {
    return [];
  }

  const pattern = toSearchPattern(query);
  const operator = matchOperator(caseSensitive);

  const result = await db.execute<{
    chat_id: string;
    message_id: string;
    text: string;
  }>(sql`
    SELECT chat_id, message_id, text FROM (
      SELECT
        chat_id,
        message_id,
        text,
        created_at,
        ROW_NUMBER() OVER (PARTITION BY chat_id ORDER BY created_at DESC) AS chat_rank
      FROM (
        SELECT DISTINCT ON (${chatMessage.id})
          ${chatMessage.chatId} AS chat_id,
          ${chatMessage.id} AS message_id,
          part ->> 'text' AS text,
          ${chatMessage.createdAt} AS created_at
        FROM ${chatMessage}
        INNER JOIN ${chat} ON ${chat.id} = ${chatMessage.chatId}
        CROSS JOIN LATERAL jsonb_array_elements(${chatMessage.parts}) AS part
        WHERE ${chatMessage.chatId} IN (${sql.join(
          chatIds.map((chatId) => sql`${chatId}`),
          sql`, `,
        )})
          AND ${chat.userId} = ${userId}
          AND part ->> 'type' = 'text'
          AND part ->> 'text' ${operator} ${pattern}
        ORDER BY ${chatMessage.id}
      ) AS matched_messages
    ) AS ranked_messages
    WHERE chat_rank <= ${limit}
    ORDER BY chat_id, created_at DESC
  `);

  return result.rows.map((row) => ({
    chatId: row.chat_id,
    messageId: row.message_id,
    snippet: buildHighlightedSnippet(row.text, query, caseSensitive),
  }));
}

/** The new chat gets copies of the messages, so it is independent of the source. */
export async function branchChat({
  chatId,
  userId,
  workspaceId,
  messageId,
}: ChatScope & {
  chatId: string;
  messageId: string;
}): Promise<Chat | null> {
  return db.transaction(async (tx) => {
    const sourceChat = await tx.query.chat.findFirst({
      where: { id: chatId, userId, workspaceId },
    });
    if (!sourceChat) {
      return null;
    }

    // createdAt has second precision, so the uuidv7 id breaks ties.
    const allMessages = await tx.query.chatMessage.findMany({
      where: { chatId },
      orderBy: (m, { asc }) => [asc(m.createdAt), asc(m.id)],
    });
    const cutoffIndex = allMessages.findIndex((m) => m.id === messageId);
    if (cutoffIndex === -1) {
      return null;
    }
    const messagesToCopy = allMessages.slice(0, cutoffIndex + 1);
    const cutoffMessage = allMessages[cutoffIndex];
    if (!cutoffMessage) {
      return null;
    }

    const [branchedChat] = await tx
      .insert(chat)
      .values({
        userId: sourceChat.userId,
        workspaceId: sourceChat.workspaceId,
        agentId: sourceChat.agentId,
        title: `${sourceChat.title} (branch)`,
        forkedFromChatId: sourceChat.id,
        forkedFromMessageId: messageId,
      })
      .returning();

    if (!branchedChat) {
      throw new Error('Failed to create branched chat');
    }

    await tx.insert(chatMessage).values(
      messagesToCopy.map((m) => ({
        chatId: branchedChat.id,
        role: m.role,
        parts: m.parts,
        metadata: m.metadata,
      })),
    );

    // Attachments have no message id, but are uploaded before the referencing message, so cut off by upload time.
    const attachmentsToCopy = await tx
      .select()
      .from(chatAttachment)
      .where(
        and(
          eq(chatAttachment.chatId, chatId),
          lte(chatAttachment.createdAt, cutoffMessage.createdAt),
        ),
      );
    if (attachmentsToCopy.length > 0) {
      await tx.insert(chatAttachment).values(
        attachmentsToCopy.map((a) => ({
          chatId: branchedChat.id,
          mediaId: a.mediaId,
        })),
      );
    }

    return branchedChat;
  });
}
