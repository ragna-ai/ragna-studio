import type { WorkflowRunStatus } from '@repo/workflow';
import type { AgentMarkFields } from '~/features/agent/types';
import type { ChatRecentItem } from '~/features/chat/types';
import type { TaskPriority, TaskStatus } from '~/features/task/types';

export interface HomeOverviewTaskItem {
  id: string;
  number: number;
  title: string;
  status: TaskStatus;
  priority: TaskPriority;
  dueDate: string | null;
  updatedAt: string;
}

export interface HomeOverviewCalendarTaskItem {
  id: string;
  number: number;
  title: string;
  status: TaskStatus;
  priority: TaskPriority;
  dueDate: string | null;
  assignedAgent: { id: string; name: string } | null;
}

export type HomeOverviewChatItem = ChatRecentItem &
  AgentMarkFields & { agentId: string };

export interface HomeOverviewWorkflowItem {
  id: string;
  name: string;
  /** Null when the workflow has never run. */
  lastRunStatus: WorkflowRunStatus | null;
  updatedAt: string;
}

export interface HomeOverviewAgentItem extends AgentMarkFields {
  id: string;
  name: string;
  description: string;
  modelName: string;
  updatedAt: string;
}

export interface HomeOverviewDocumentItem {
  id: string;
  title: string;
  updatedAt: string;
}

export interface HomeOverviewSection<TItem> {
  items: TItem[];
  total: number;
}

export interface HomeOverviewResponse {
  tasks: HomeOverviewSection<HomeOverviewTaskItem>;
  chats: HomeOverviewSection<HomeOverviewChatItem>;
  workflows: HomeOverviewSection<HomeOverviewWorkflowItem>;
  agents: HomeOverviewSection<HomeOverviewAgentItem>;
  documents: HomeOverviewSection<HomeOverviewDocumentItem>;
  /** The calendar card pages through this window client-side. */
  calendarTasks: HomeOverviewCalendarTaskItem[];
}
