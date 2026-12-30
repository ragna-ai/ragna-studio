import type { WorkflowRunStatus } from '@repo/workflow';
import { and, eq, inArray } from 'drizzle-orm';
import { db } from '../db';
import type { TaskPriority, TaskStatus } from '../schema';
import { task } from '../schema';
import { agentImageMediaWith, type AgentMarkMedia } from './agent.repo';

// Only work needing attention, so done, canceled and backlog stay out.
const OVERVIEW_TASK_STATUSES: TaskStatus[] = ['todo', 'in_progress', 'in_review'];

export type RecentTask = {
  id: string;
  number: number;
  title: string;
  status: TaskStatus;
  priority: TaskPriority;
  dueDate: Date | null;
  updatedAt: Date;
};

export async function getRecentTasksByWorkspaceId({
  workspaceId,
  limit,
}: {
  workspaceId: string;
  limit: number;
}): Promise<RecentTask[]> {
  return db.query.task.findMany({
    columns: {
      id: true,
      number: true,
      title: true,
      status: true,
      priority: true,
      dueDate: true,
      updatedAt: true,
    },
    where: { workspaceId, status: { in: OVERVIEW_TASK_STATUSES } },
    orderBy: (t, { desc }) => desc(t.updatedAt),
    limit,
  });
}

export async function getActiveTaskCountByWorkspaceId({
  workspaceId,
}: {
  workspaceId: string;
}): Promise<number> {
  return db.$count(
    task,
    and(eq(task.workspaceId, workspaceId), inArray(task.status, OVERVIEW_TASK_STATUSES)),
  );
}

export type CalendarTask = {
  id: string;
  number: number;
  title: string;
  status: TaskStatus;
  priority: TaskPriority;
  dueDate: Date | null;
  assignedAgent: { id: string; name: string } | null;
};

export async function getTasksByWorkspaceIdAndDueDateRange({
  workspaceId,
  start,
  end,
}: {
  workspaceId: string;
  start: Date;
  end: Date;
}): Promise<CalendarTask[]> {
  return db.query.task.findMany({
    columns: {
      id: true,
      number: true,
      title: true,
      status: true,
      priority: true,
      dueDate: true,
    },
    with: { assignedAgent: { columns: { id: true, name: true } } },
    where: {
      workspaceId,
      status: { in: OVERVIEW_TASK_STATUSES },
      dueDate: { gte: start, lte: end },
    },
    orderBy: (t, { asc }) => asc(t.dueDate),
  });
}

export type RecentChat = {
  id: string;
  title: string;
  updatedAt: Date;
  lastMessageAt: Date;
  agent: { id: string; name: string; icon: string | null; tone: string | null } & AgentMarkMedia;
};

export async function getRecentChats({
  userId,
  workspaceId,
  limit,
}: {
  userId: string;
  workspaceId: string;
  limit: number;
}): Promise<RecentChat[]> {
  return db.query.chat.findMany({
    columns: { id: true, title: true, updatedAt: true, lastMessageAt: true },
    with: {
      agent: {
        columns: { id: true, name: true, icon: true, tone: true },
        with: agentImageMediaWith,
      },
    },
    where: { userId, workspaceId },
    orderBy: (t, { desc }) => [desc(t.lastMessageAt), desc(t.id)],
    limit,
  });
}

export type RecentWorkflow = {
  id: string;
  name: string;
  updatedAt: Date;
  runs: { status: WorkflowRunStatus }[];
};

export async function getRecentWorkflowsByWorkspaceId({
  workspaceId,
  limit,
}: {
  workspaceId: string;
  limit: number;
}): Promise<RecentWorkflow[]> {
  return db.query.workflow.findMany({
    columns: { id: true, name: true, updatedAt: true },
    with: {
      runs: {
        columns: { status: true },
        orderBy: (r, { desc }) => desc(r.createdAt),
        limit: 1,
      },
    },
    where: { workspaceId },
    orderBy: (t, { desc }) => desc(t.updatedAt),
    limit,
  });
}

export type RecentAgent = {
  id: string;
  name: string;
  description: string | null;
  updatedAt: Date;
  icon: string | null;
  tone: string | null;
  aiModel: { displayName: string };
} & AgentMarkMedia;

export async function getRecentAgentsByWorkspaceId({
  workspaceId,
  limit,
}: {
  workspaceId: string;
  limit: number;
}): Promise<RecentAgent[]> {
  return db.query.agent.findMany({
    columns: { id: true, name: true, description: true, updatedAt: true, icon: true, tone: true },
    with: { aiModel: { columns: { displayName: true } }, ...agentImageMediaWith },
    where: { workspaceId },
    orderBy: (t, { desc }) => desc(t.updatedAt),
    limit,
  });
}

export type RecentDocument = {
  id: string;
  title: string;
  updatedAt: Date;
};

export async function getRecentDocumentsByWorkspaceId({
  workspaceId,
  limit,
}: {
  workspaceId: string;
  limit: number;
}): Promise<RecentDocument[]> {
  return db.query.document.findMany({
    columns: { id: true, title: true, updatedAt: true },
    where: { workspaceId },
    orderBy: (t, { desc }) => desc(t.updatedAt),
    limit,
  });
}
