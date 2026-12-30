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

// Slim card rows only.

const RECENT_ITEM_LIMIT = 5;

// A fixed window, so the calendar never refetches when paging days.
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
  calendarTasks: CalendarTask[];
}

/** Each list is capped at 5 recent items. */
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
