import type { EditConflictCurrent, ProblemError } from '@repo/api-errors';
import type { WorkflowGraphIssue } from '@repo/workflow';
import { HTTPException } from 'hono/http-exception';
import { ReasonPhrases, StatusCodes } from 'http-status-codes';
import { ProblemException } from './problem-details';

export { HTTPException };

export class UnauthorizedException extends HTTPException {
  constructor(message?: string) {
    super(StatusCodes.UNAUTHORIZED, {
      message: message || ReasonPhrases.UNAUTHORIZED,
    });
  }
}

export class BadRequestException extends HTTPException {
  constructor(message?: string) {
    super(StatusCodes.BAD_REQUEST, {
      message: message || ReasonPhrases.BAD_REQUEST,
    });
  }
}

/** 402 while the organization has no credits left. */
export class OutOfCreditsException extends ProblemException {
  constructor(message?: string) {
    super(StatusCodes.PAYMENT_REQUIRED, { type: 'out-of-credits', message });
  }
}

export class ForbiddenException extends HTTPException {
  constructor(message?: string) {
    super(StatusCodes.FORBIDDEN, {
      message: message || ReasonPhrases.FORBIDDEN,
    });
  }
}

/** 403 while the caller's organization is soft-deleted. */
export class OrganizationDeletedException extends ProblemException {
  constructor() {
    super(StatusCodes.FORBIDDEN, {
      type: 'organization-deleted',
      message: 'This organization is scheduled for deletion.',
    });
  }
}

export class ConflictException extends HTTPException {
  constructor(message?: string) {
    super(StatusCodes.CONFLICT, {
      message: message || ReasonPhrases.CONFLICT,
    });
  }
}

export class NotFoundException extends HTTPException {
  constructor(message?: string) {
    super(StatusCodes.NOT_FOUND, {
      message: message || ReasonPhrases.NOT_FOUND,
    });
  }
}

export class PayloadTooLargeException extends HTTPException {
  constructor(message?: string) {
    super(StatusCodes.REQUEST_TOO_LONG, {
      message: message || ReasonPhrases.REQUEST_TOO_LONG,
    });
  }
}

export class UnsupportedMediaTypeException extends HTTPException {
  constructor(message?: string) {
    super(StatusCodes.UNSUPPORTED_MEDIA_TYPE, {
      message: message || ReasonPhrases.UNSUPPORTED_MEDIA_TYPE,
    });
  }
}

export class UnprocessableEntityException extends HTTPException {
  constructor(message?: string) {
    super(StatusCodes.UNPROCESSABLE_ENTITY, {
      message: message || ReasonPhrases.UNPROCESSABLE_ENTITY,
    });
  }
}

export class InternalServerErrorException extends HTTPException {
  constructor(message?: string) {
    super(StatusCodes.INTERNAL_SERVER_ERROR, {
      message: message || ReasonPhrases.INTERNAL_SERVER_ERROR,
    });
  }
}

/** For request input that fails schema validation. */
export class ValidationException extends ProblemException {
  constructor(message: string, errors: ProblemError[]) {
    super(StatusCodes.UNPROCESSABLE_ENTITY, { type: 'validation', message, errors });
  }
}

export class WorkflowInvalidException extends ProblemException {
  constructor(issues: WorkflowGraphIssue[]) {
    super(StatusCodes.BAD_REQUEST, {
      type: 'workflow-invalid',
      message: 'Workflow definition is invalid',
      errors: issues.map((issue) => ({ rule: issue.code, detail: issue.message })),
    });
  }
}

export class EmailDraftExistsException extends ProblemException {
  constructor(draft: unknown) {
    super(StatusCodes.CONFLICT, {
      type: 'email-draft-exists',
      message: 'Thread already has an active draft',
      draft,
    });
  }
}

export class EditConflictException extends ProblemException {
  constructor({ field, text, version, isReplaceable }: EditConflictCurrent) {
    super(StatusCodes.CONFLICT, {
      type: 'edit-conflict',
      message: 'The text changed since it was loaded',
      current: { field, text, version, isReplaceable },
    });
  }
}

export class SocialPostPublishingException extends ProblemException {
  constructor() {
    super(StatusCodes.CONFLICT, {
      type: 'social-post-publishing',
      message: 'Social post is already being published',
    });
  }
}

export class LinkedinNotConnectedException extends ProblemException {
  constructor() {
    super(StatusCodes.BAD_REQUEST, {
      type: 'linkedin-not-connected',
      message: 'No LinkedIn account connected',
    });
  }
}

export class AgentLockedException extends ProblemException {
  constructor() {
    super(StatusCodes.CONFLICT, {
      type: 'agent-locked',
      message: 'This agent is locked. Unlock it first.',
    });
  }
}

export class AgentAlreadyLockedException extends ProblemException {
  constructor() {
    super(StatusCodes.CONFLICT, {
      type: 'agent-already-locked',
      message: 'This agent is already locked.',
    });
  }
}

export class AgentNotLockedException extends ProblemException {
  constructor() {
    super(StatusCodes.CONFLICT, {
      type: 'agent-not-locked',
      message: 'This agent is not locked.',
    });
  }
}

export class AgentAlreadyApprovedException extends ProblemException {
  constructor() {
    super(StatusCodes.CONFLICT, {
      type: 'agent-already-approved',
      message: 'This agent is already approved for unattended runs.',
    });
  }
}

export class AgentNotApprovedException extends ProblemException {
  constructor() {
    super(StatusCodes.CONFLICT, {
      type: 'agent-not-approved',
      message: 'This agent is not approved for unattended runs.',
    });
  }
}

export class KnowledgeFilesNotReadyException extends ProblemException {
  constructor() {
    super(StatusCodes.CONFLICT, {
      type: 'knowledge-files-not-ready',
      message: 'Every knowledge file must be ready before the agent can be locked.',
    });
  }
}

export class TaskCommentLimitReachedException extends ProblemException {
  constructor() {
    super(StatusCodes.CONFLICT, {
      type: 'task-comment-limit-reached',
      message: 'This task has reached its limit of comments.',
    });
  }
}

export class TaskCommentNotEditableException extends ProblemException {
  constructor() {
    super(StatusCodes.CONFLICT, {
      type: 'task-comment-not-editable',
      message: 'Agent comments cannot be edited.',
    });
  }
}

export class TaskHasNoAgentException extends ProblemException {
  constructor() {
    super(StatusCodes.CONFLICT, {
      type: 'task-has-no-agent',
      message: 'Assign an agent to this task first.',
    });
  }
}

export class TaskRunActiveException extends ProblemException {
  constructor() {
    super(StatusCodes.CONFLICT, {
      type: 'task-run-active',
      message: 'An agent run is working on this task. Stop the run first.',
    });
  }
}

export class TaskRunLimitReachedException extends ProblemException {
  constructor() {
    super(StatusCodes.TOO_MANY_REQUESTS, {
      type: 'task-run-limit-reached',
      message: 'This workspace is already running the maximum number of agent runs.',
    });
  }
}

export class TaskRunsDisabledException extends ProblemException {
  constructor() {
    super(StatusCodes.SERVICE_UNAVAILABLE, {
      type: 'task-runs-disabled',
      message: 'Agent task runs are switched off.',
    });
  }
}

export class AgentHasActiveTaskRunsException extends ProblemException {
  constructor() {
    super(StatusCodes.CONFLICT, {
      type: 'agent-has-active-task-runs',
      message: 'This agent has active task runs. Stop them to unlock.',
    });
  }
}
