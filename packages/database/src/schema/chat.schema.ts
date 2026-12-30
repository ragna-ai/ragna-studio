import {
  type AnyPgColumn,
  index,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';
import { agent, type Agent } from './agent.schema';
import { primaryIdColumn, timestamps } from './common.schema';
import { user } from './user.schema';
import { workspace } from './workspace.schema';

export const chat = pgTable(
  'chats',
  {
    id: primaryIdColumn,
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspace.id, { onDelete: 'cascade' }),
    agentId: text('agent_id')
      .notNull()
      .references(() => agent.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    // Provenance only: a branch is a full copy and survives its source.
    forkedFromChatId: text('forked_from_chat_id').references((): AnyPgColumn => chat.id, {
      onDelete: 'set null',
    }),
    // AnyPgColumn breaks the forward-reference type cycle.
    forkedFromMessageId: text('forked_from_message_id').references(
      (): AnyPgColumn => chatMessage.id,
      { onDelete: 'set null' },
    ),
    // Bumped only when a message is saved, so renames never reorder chats.
    lastMessageAt: timestamp('last_message_at', { precision: 3 }).defaultNow().notNull(),
    ...timestamps,
  },
  (table) => [
    index('chat_userId_idx').on(table.userId),
    index('chat_agentId_idx').on(table.agentId),
    index('chat_workspaceId_idx').on(table.workspaceId),
    index('chat_user_workspace_last_message_idx').on(
      table.userId,
      table.workspaceId,
      table.lastMessageAt,
    ),
    // Requires the pg_trgm extension.
    index('chat_title_trgm_idx').using('gin', table.title.op('gin_trgm_ops')),
  ],
);

export type Chat = typeof chat.$inferSelect;
export type NewChat = typeof chat.$inferInsert;

export const chatMessageRoles = ['system', 'user', 'assistant'] as const;
export type ChatMessageRole = (typeof chatMessageRoles)[number];

export const pgRoleEnum = pgEnum('role', chatMessageRoles);

export const chatMessage = pgTable(
  'chat_messages',
  {
    id: primaryIdColumn,
    chatId: text('chat_id')
      .notNull()
      .references(() => chat.id, { onDelete: 'cascade' }),
    role: pgRoleEnum().notNull(),
    // UIMessage parts stored 1:1.
    parts: jsonb('parts').notNull().$type<unknown[]>(),
    metadata: jsonb('metadata').default('{}').$type<Record<string, unknown>>(),
    ...timestamps,
  },
  (table) => [index('chatMessage_chatId_idx').on(table.chatId)],
);

export type ChatMessage = typeof chatMessage.$inferSelect;
export type NewChatMessage = typeof chatMessage.$inferInsert;

export type ChatWithMessages = Chat & {
  messages: ChatMessage[];
};

export type ChatWithAgent = Chat & {
  agent: Agent;
};

export type ChatWithMessagesAgent = Chat & {
  agent: Agent;
  messages: ChatMessage[];
};
