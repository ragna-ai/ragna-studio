/** Local copy of NotificationDataMap: the web bundle must not import the server queue package. */
export interface NotificationDataMap {
  workflow_run_succeeded: {
    workflowId: string;
    runId: string;
    workflowName: string;
    workspaceId: string;
  };
  workflow_run_failed: {
    workflowId: string;
    runId: string;
    workflowName: string;
    workspaceId: string;
  };
  task_reminder_due: {
    taskId: string;
    workspaceId: string;
    taskNumber: number;
    taskTitle: string;
  };
  /** Snapshotted at emit time. The presenter truncates it. */
  video_generation_succeeded: {
    genVideoId: string;
    workspaceId: string;
    prompt: string;
  };
  video_generation_failed: {
    genVideoId: string;
    workspaceId: string;
    prompt: string;
  };
  /** One notification per batch. */
  image_generation_succeeded: {
    genImageIds: string[];
    workspaceId: string;
    prompt: string;
  };
  image_generation_failed: {
    genImageIds: string[];
    workspaceId: string;
    prompt: string;
  };
  integration_needs_reauth: {
    connectionId: string;
    provider: 'google' | 'microsoft' | 'linkedin';
  };
}

export type NotificationType = keyof NotificationDataMap;

export interface Notification {
  id: string;
  userId: string;
  type: string;
  data: Record<string, unknown> | null;
  readAt: string | null;
  createdAt: string;
}

export interface NotificationManyResponse {
  notifications: Notification[];
  count: number;
}

export interface NotificationResponse {
  notification: Notification;
}

export interface NotificationUnreadResponse {
  count: number;
}
