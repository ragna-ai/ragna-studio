import type {
  CalendarTask,
  RecentAgent,
  RecentChat,
  RecentDocument,
  RecentTask,
  RecentWorkflow,
  TaskPriority,
  TaskStatus,
} from '@repo/database';
import type { WorkflowRunStatus } from '@repo/workflow';
import type { OverviewSection, WorkspaceOverview } from '../services/overview.service';
import { toAgentMarkDto } from './agent-mark.response';
import type { AgentMarkDto } from './agent-mark.response';

export interface OverviewTaskDto {
  id: string;
  number: number;
  title: string;
  status: TaskStatus;
  priority: TaskPriority;
  dueDate: Date | null;
  updatedAt: Date;
}

export interface OverviewAssigneeDto {
  id: string;
  name: string;
}

export interface OverviewCalendarTaskDto {
  id: string;
  number: number;
  title: string;
  status: TaskStatus;
  priority: TaskPriority;
  dueDate: Date | null;
  assignedAgent: OverviewAssigneeDto | null;
}

export interface OverviewChatDto extends AgentMarkDto {
  id: string;
  title: string;
  agentId: string;
  agentName: string;
  updatedAt: Date;
  lastMessageAt: Date;
}

export interface OverviewWorkflowDto {
  id: string;
  name: string;
  lastRunStatus: WorkflowRunStatus | null;
  updatedAt: Date;
}

export interface OverviewAgentDto extends AgentMarkDto {
  id: string;
  name: string;
  description: string | null;
  modelName: string;
  updatedAt: Date;
}

export interface OverviewDocumentDto {
  id: string;
  title: string;
  updatedAt: Date;
}

function toOverviewTaskDto(task: RecentTask): OverviewTaskDto {
  return {
    id: task.id,
    number: task.number,
    title: task.title,
    status: task.status,
    priority: task.priority,
    dueDate: task.dueDate,
    updatedAt: task.updatedAt,
  };
}

function toOverviewCalendarTaskDto(task: CalendarTask): OverviewCalendarTaskDto {
  return {
    id: task.id,
    number: task.number,
    title: task.title,
    status: task.status,
    priority: task.priority,
    dueDate: task.dueDate,
    assignedAgent: task.assignedAgent
      ? { id: task.assignedAgent.id, name: task.assignedAgent.name }
      : null,
  };
}

function toOverviewChatDto(chat: RecentChat): OverviewChatDto {
  const { icon, tone, imageUrl } = toAgentMarkDto(chat.agent);

  return {
    id: chat.id,
    title: chat.title,
    agentId: chat.agent.id,
    agentName: chat.agent.name,
    icon,
    tone,
    imageUrl,
    updatedAt: chat.updatedAt,
    lastMessageAt: chat.lastMessageAt,
  };
}

function toOverviewWorkflowDto(workflow: RecentWorkflow): OverviewWorkflowDto {
  return {
    id: workflow.id,
    name: workflow.name,
    lastRunStatus: workflow.runs[0]?.status ?? null,
    updatedAt: workflow.updatedAt,
  };
}

function toOverviewAgentDto(agent: RecentAgent): OverviewAgentDto {
  const { icon, tone, imageUrl } = toAgentMarkDto(agent);

  return {
    id: agent.id,
    name: agent.name,
    description: agent.description,
    modelName: agent.aiModel.displayName,
    icon,
    tone,
    imageUrl,
    updatedAt: agent.updatedAt,
  };
}

function toOverviewDocumentDto(document: RecentDocument): OverviewDocumentDto {
  return { id: document.id, title: document.title, updatedAt: document.updatedAt };
}

export interface WorkspaceOverviewResponse {
  tasks: OverviewSection<OverviewTaskDto>;
  chats: OverviewSection<OverviewChatDto>;
  workflows: OverviewSection<OverviewWorkflowDto>;
  agents: OverviewSection<OverviewAgentDto>;
  documents: OverviewSection<OverviewDocumentDto>;
  calendarTasks: OverviewCalendarTaskDto[];
}

export function toWorkspaceOverviewResponse(
  overview: WorkspaceOverview,
): WorkspaceOverviewResponse {
  const { tasks, chats, workflows, agents, documents, calendarTasks } = overview;

  return {
    tasks: { items: tasks.items.map(toOverviewTaskDto), total: tasks.total },
    chats: { items: chats.items.map(toOverviewChatDto), total: chats.total },
    workflows: { items: workflows.items.map(toOverviewWorkflowDto), total: workflows.total },
    agents: { items: agents.items.map(toOverviewAgentDto), total: agents.total },
    documents: { items: documents.items.map(toOverviewDocumentDto), total: documents.total },
    calendarTasks: calendarTasks.map(toOverviewCalendarTaskDto),
  };
}
