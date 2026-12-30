import { DrizzleQueryError } from 'drizzle-orm';

const POSTGRES_UNIQUE_VIOLATION_CODE = '23505';

/** drizzle wraps driver errors, so the code is on `.cause`. Check here so `instanceof` uses this package's drizzle copy. */
export function isUniqueViolationError(error: unknown): boolean {
  if (!(error instanceof DrizzleQueryError)) {
    return false;
  }

  const cause = error.cause;
  if (typeof cause !== 'object' || cause === null || !('code' in cause)) {
    return false;
  }

  return cause.code === POSTGRES_UNIQUE_VIOLATION_CODE;
}

const POSTGRES_FOREIGN_KEY_VIOLATION_CODE = '23503';

export type ForeignReferenceResource = 'agent' | 'taskLabel' | 'folder' | 'dataset';

/** User-facing name per resource, for "<Label> not found". */
export const FOREIGN_REFERENCE_RESOURCE_LABEL: Readonly<Record<ForeignReferenceResource, string>> =
  {
    agent: 'Agent',
    taskLabel: 'Label',
    folder: 'Folder',
    dataset: 'Dataset',
  };

interface ForeignReferenceErrorOptions {
  resource: ForeignReferenceResource;
  ids: string[];
}

export class ForeignReferenceError extends Error {
  readonly resource: ForeignReferenceResource;
  readonly ids: string[];

  constructor({ resource, ids }: ForeignReferenceErrorOptions) {
    super(`${FOREIGN_REFERENCE_RESOURCE_LABEL[resource]} not found: ${ids.join(', ')}`);
    this.name = 'ForeignReferenceError';
    this.resource = resource;
    this.ids = ids;
  }
}

const FOREIGN_REFERENCE_RESOURCE_BY_CONSTRAINT: Readonly<Record<string, ForeignReferenceResource>> =
  {
    tasks_assigned_agent_workspace_fk: 'agent',
    tasks_to_task_labels_label_workspace_fk: 'taskLabel',
    documents_folder_workspace_fk: 'folder',
    agents_default_dataset_workspace_fk: 'dataset',
  };

/** Null when `error` isn't a foreign-key violation on a workspace-scoped composite constraint. */
export function getForeignReferenceResource(error: unknown): ForeignReferenceResource | null {
  if (error instanceof ForeignReferenceError) {
    return error.resource;
  }
  if (!(error instanceof DrizzleQueryError)) {
    return null;
  }

  const cause = error.cause;
  if (typeof cause !== 'object' || cause === null) {
    return null;
  }
  if (!('code' in cause) || cause.code !== POSTGRES_FOREIGN_KEY_VIOLATION_CODE) {
    return null;
  }
  if (!('constraint' in cause) || typeof cause.constraint !== 'string') {
    return null;
  }

  return FOREIGN_REFERENCE_RESOURCE_BY_CONSTRAINT[cause.constraint] ?? null;
}

export class AgentLockedError extends Error {
  constructor() {
    super('Agent is locked');
    this.name = 'AgentLockedError';
  }
}

export class ChatMessageConflictError extends Error {
  constructor() {
    super('Chat message id belongs to another chat');
    this.name = 'ChatMessageConflictError';
  }
}
