import type {
  CalendarTask,
  RecentAgent,
  RecentChat,
  RecentDocument,
  RecentTask,
  RecentWorkflow,
} from '@repo/database';
import {
  getActiveTaskCountByWorkspaceId,
  getAgentCountByWorkspaceId,
  getChatCount,
  getDocumentCountByWorkspaceId,
  getRecentAgentsByWorkspaceId,
  getRecentChats,
  getRecentDocumentsByWorkspaceId,
  getRecentTasksByWorkspaceId,
  getRecentWorkflowsByWorkspaceId,
  getTasksByWorkspaceIdAndDueDateRange,
  getWorkflowCountByWorkspaceId,
} from '@repo/database';
import { logger } from '@repo/logger';
import { tryCatch } from '@repo/utils';
import { InternalServerErrorException } from '../exceptions';

// Home overview cards: one aggregated read per workspace,
// five entities in parallel. Slim, card-only rows, never full rows. Data
// access lives in packages/database/src/repositories/overview.repo.ts (plus
// the existing per-entity count functions); this file only orchestrates the
// parallel reads and flattens each repo row into its card DTO, the same
// repo/service split chat.repo.ts/chat.service.ts already use.

const RECENT_ITEM_LIMIT = 5;

// Calendar window: a fixed range instead
// of an open-ended date param, so the calendar card stays a single read
// inside this one aggregated overview fetch. The day strip's prev/next
// arrows page within this window on the client; they don't trigger a
// refetch.
const CALENDAR_DAYS_BEFORE = 7;
const CALENDAR_DAYS_AFTER = 21;

function getCalendarWindow(): { start: Date; end: Date } {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - CALENDAR_DAYS_BEFORE);

  const end = new Date();
  end.setHours(23, 59, 59, 999);
  end.setDate(end.getDate() + CALENDAR_DAYS_AFTER);

  return { start, end };
}

export interface OverviewSection<TItem> {
  items: TItem[];
  total: number;
}

export interface WorkspaceOverview {
  tasks: OverviewSection<RecentTask>;
  chats: OverviewSection<RecentChat>;
  workflows: OverviewSection<RecentWorkflow>;
  agents: OverviewSection<RecentAgent>;
  documents: OverviewSection<RecentDocument>;
  /**
   * Not a section: the calendar card pages through this bounded window
   * client-side instead of paginating against a workspace total.
   */
  calendarTasks: CalendarTask[];
}

/**
 * [GET] /workspace/:workspaceId/overview
 * One round trip for the home page's overview cards: tasks, chats,
 * workflows, agents, documents (each capped at 5 recent items plus a
 * workspace total), and the calendar's tasks due inside a fixed window
 * around today.
 */
export async function getWorkspaceOverview({
  workspaceId,
  userId,
}: {
  workspaceId: string;
  userId: string;
}): Promise<WorkspaceOverview> {
  const { start, end } = getCalendarWindow();

  const { error, data } = await tryCatch(() =>
    Promise.all([
      getRecentTasksByWorkspaceId({ workspaceId, limit: RECENT_ITEM_LIMIT }),
      getActiveTaskCountByWorkspaceId({ workspaceId }),
      getRecentChats({ userId, workspaceId, limit: RECENT_ITEM_LIMIT }),
      getChatCount({ userId, workspaceId }),
      getRecentWorkflowsByWorkspaceId({ workspaceId, limit: RECENT_ITEM_LIMIT }),
      getWorkflowCountByWorkspaceId({ workspaceId }),
      getRecentAgentsByWorkspaceId({ workspaceId, limit: RECENT_ITEM_LIMIT }),
      getAgentCountByWorkspaceId({ workspaceId }),
      getRecentDocumentsByWorkspaceId({ workspaceId, limit: RECENT_ITEM_LIMIT }),
      getDocumentCountByWorkspaceId({ workspaceId }),
      getTasksByWorkspaceIdAndDueDateRange({ workspaceId, start, end }),
    ]),
  );

  if (error !== null || !data) {
    logger.error('Failed to load workspace overview', error);
    throw new InternalServerErrorException('Failed to load workspace overview');
  }

  const [
    taskRows,
    taskTotal,
    chatRows,
    chatTotal,
    workflowRows,
    workflowTotal,
    agentRows,
    agentTotal,
    documentRows,
    documentTotal,
    calendarTaskRows,
  ] = data;

  return {
    tasks: { items: taskRows, total: taskTotal },
    chats: { items: chatRows, total: chatTotal },
    workflows: { items: workflowRows, total: workflowTotal },
    agents: { items: agentRows, total: agentTotal },
    documents: { items: documentRows, total: documentTotal },
    calendarTasks: calendarTaskRows,
  };
}
