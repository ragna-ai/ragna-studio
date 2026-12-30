/** `as const` tuples, so `z.enum` parses to the union. This order drives the board and list. */
export const TASK_STATUSES = [
  'backlog',
  'todo',
  'in_progress',
  'in_review',
  'done',
  'canceled',
] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const TASK_PRIORITIES = [
  'none',
  'urgent',
  'high',
  'medium',
  'low',
] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

export interface TaskLabel {
  id: string;
  workspaceId: string;
  name: string;
  color: string;
  createdAt: string;
  updatedAt: string;
}

export interface TaskAssignedAgent {
  id: string;
  name: string;
}

export interface Task {
  id: string;
  workspaceId: string;
  number: number;
  title: string;
  /** Missing from an API older than this build. */
  titleVersion?: number;
  description: string;
  descriptionVersion?: number;
  status: TaskStatus;
  priority: TaskPriority;
  sortOrder: string;
  dueDate: string | null;
  remindDaysBeforeDue: number | null;
  parentTaskId: string | null;
  assignedAgentId: string | null;
  createdByUserId: string | null;
  createdByAgentId: string | null;
  createdAt: string;
  updatedAt: string;
}

export type TaskRunStatus =
  | 'queued'
  | 'running'
  | 'succeeded'
  | 'failed'
  | 'canceled';

export type TaskRunOutcome = 'completed' | 'needs_input';

export interface TaskActiveRun {
  id: string;
  status: 'queued' | 'running';
}

export interface TaskWithBoardInfo extends Task {
  labels: TaskLabel[];
  assignedAgent: TaskAssignedAgent | null;
  activeRun: TaskActiveRun | null;
  subtaskCount: number;
  subtaskDoneCount: number;
}

export interface TaskWithDetails extends Task {
  labels: TaskLabel[];
  assignedAgent: TaskAssignedAgent | null;
  activeRun: TaskActiveRun | null;
  subtasks: Task[];
}

export interface TaskListResponse {
  tasks: TaskWithBoardInfo[];
}

export interface TaskDetailResponse {
  task: TaskWithDetails;
}

export interface TaskResponse {
  task: Task;
}

export interface TaskListFilters {
  status?: TaskStatus | null;
  priority?: TaskPriority | null;
  taskLabelId?: string | null;
}

export type CreateTaskRequest = {
  title: string;
  description?: string;
  status?: TaskStatus;
  priority?: TaskPriority;
  dueDate?: string | null;
  remindDaysBeforeDue?: number | null;
  parentTaskId?: string | null;
  assignedAgentId?: string | null;
  labelIds?: string[];
};

/** PATCH never accepts status/sortOrder: moving is the dedicated /move action. */
export type UpdateTaskRequest = {
  title?: string;
  description?: string;
  priority?: TaskPriority;
  dueDate?: string | null;
  remindDaysBeforeDue?: number | null;
  parentTaskId?: string | null;
  assignedAgentId?: string | null;
  labelIds?: string[];
};

export type MoveTaskRequest = {
  status: TaskStatus;
  /** Omitted means top of the column. */
  afterTaskId?: string | null;
};

export interface TaskLabelResponse {
  taskLabel: TaskLabel;
}

export interface TaskLabelManyResponse {
  taskLabels: TaskLabel[];
}

export type CreateTaskLabelRequest = {
  name: string;
  color: string;
};

export type UpdateTaskLabelRequest = Partial<CreateTaskLabelRequest>;

export interface TaskCommentUserAuthor {
  kind: 'user';
  id: string | null;
  name: string | null;
}

export interface TaskCommentAgentAuthor {
  kind: 'agent';
  id: string | null;
  name: string | null;
  icon: string | null;
  tone: string | null;
}

export type TaskCommentAuthor = TaskCommentUserAuthor | TaskCommentAgentAuthor;

export interface TaskComment {
  id: string;
  taskId: string;
  body: string;
  taskRunId: string | null;
  editedAt: string | null;
  createdAt: string;
  author: TaskCommentAuthor;
  canEdit: boolean;
  canDelete: boolean;
}

export interface TaskCommentManyResponse {
  comments: TaskComment[];
}

export interface TaskCommentResponse {
  comment: TaskComment;
}

export interface TaskRunAgent {
  id: string;
  name: string;
  icon: string | null;
  tone: string | null;
}

export interface TaskRunTokenUsage {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
}

export interface TaskRunToolCall {
  toolName: string;
  input: unknown;
  output: unknown;
  error?: string;
}

export interface TaskRunTraceStep {
  text?: string;
  usage: TaskRunTokenUsage;
  toolCalls: TaskRunToolCall[];
}

export interface TaskRunUsage {
  inputTokens: number;
  outputTokens: number;
  credits: number;
}

export interface TaskRun {
  id: string;
  taskId: string;
  status: TaskRunStatus;
  outcome: TaskRunOutcome | null;
  error: string | null;
  agent: TaskRunAgent | null;
  agentVersion: { id: string; versionNumber: number } | null;
  startedBy: { id: string; name: string } | null;
  trace: TaskRunTraceStep[];
  usage: TaskRunUsage | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface TaskRunResponse {
  run: TaskRun;
}

export interface TaskRunManyResponse {
  runs: TaskRun[];
}

export interface CancelAllTaskRunsResponse {
  canceledCount: number;
}
