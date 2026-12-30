import {
  ABOUT_BLANK,
  problemDetailsSchema,
  problemTypeFromUri,
  workflowRuleSchema,
  type ProblemDetails,
  type ProblemType,
  type WorkflowRule,
} from '@repo/api-errors';
import type enUK from '../../i18n/locales/en-UK.json';

type JsonKeyPaths<T> = {
  [K in keyof T & string]: T[K] extends string
    ? K
    : `${K}.${JsonKeyPaths<T[K]>}`;
}[keyof T & string];

export type MessageKey = JsonKeyPaths<typeof enUK>;

export const PROBLEM_MESSAGE_KEYS: Record<ProblemType, MessageKey> = {
  validation: 'problem.type.validation',
  'out-of-credits': 'credit.outOfCredits',
  'organization-deleted': 'problem.type.organizationDeleted',
  'linkedin-not-connected': 'social.toast.linkedinNotConnected',
  'workflow-invalid': 'problem.type.workflowInvalid',
  'email-draft-exists': 'problem.type.emailDraftExists',
  'social-post-publishing': 'social.toast.alreadyPublishing',
  'agent-locked': 'problem.type.agentLocked',
  'agent-already-locked': 'problem.type.agentAlreadyLocked',
  'agent-not-locked': 'problem.type.agentNotLocked',
  'agent-already-approved': 'problem.type.agentAlreadyApproved',
  'agent-not-approved': 'problem.type.agentNotApproved',
  'knowledge-files-not-ready': 'problem.type.knowledgeFilesNotReady',
  'task-comment-limit-reached': 'problem.type.taskCommentLimitReached',
  'task-comment-not-editable': 'problem.type.taskCommentNotEditable',
  'task-has-no-agent': 'problem.type.taskHasNoAgent',
  'task-run-active': 'problem.type.taskRunActive',
  'task-run-limit-reached': 'problem.type.taskRunLimitReached',
  'task-runs-disabled': 'problem.type.taskRunsDisabled',
  'agent-has-active-task-runs': 'problem.type.agentHasActiveTaskRuns',
  'edit-conflict': 'problem.type.editConflict',
};

export const WORKFLOW_RULE_MESSAGE_KEYS: Record<WorkflowRule, MessageKey> = {
  triggerCount: 'problem.workflowRule.triggerCount',
  unknownEdgeNode: 'problem.workflowRule.unknownEdgeNode',
  conditionHandle: 'problem.workflowRule.conditionHandle',
  cycle: 'problem.workflowRule.cycle',
};

interface ErrorWithData {
  data?: unknown;
}

/** An ofetch error and a `ChatStreamError` both carry the problem body on `data`. */
export function parseProblem(error: unknown): ProblemDetails | null {
  if (typeof error !== 'object' || error === null) return null;
  const { data }: ErrorWithData = error;
  const parsed = problemDetailsSchema.safeParse(data);
  return parsed.success ? parsed.data : null;
}

/** A failed chat stream carries only the type URI as its error message. */
export function getProblemType(error: unknown): ProblemType | null {
  const problem = parseProblem(error);
  if (problem) return problemTypeFromUri(problem.type);
  if (error instanceof Error && error.message !== ABOUT_BLANK) {
    return problemTypeFromUri(error.message);
  }
  return null;
}

function translateWorkflowRules(problem: ProblemDetails): string | null {
  const { t } = useNuxtApp().$i18n;
  const messages = new Set<string>();
  for (const { rule } of problem.errors ?? []) {
    const parsedRule = workflowRuleSchema.safeParse(rule);
    if (!parsedRule.success) continue;
    messages.add(t(WORKFLOW_RULE_MESSAGE_KEYS[parsedRule.data]));
  }
  return messages.size > 0 ? [...messages].join(' ') : null;
}

export function toErrorMessage(error: unknown, fallback: string): string {
  const type = getProblemType(error);
  if (!type) return fallback;
  const problem = parseProblem(error);
  if (problem && problem.status >= 500) return fallback;
  if (type === 'workflow-invalid' && problem) {
    const ruleMessages = translateWorkflowRules(problem);
    if (ruleMessages) return ruleMessages;
  }
  return useNuxtApp().$i18n.t(PROBLEM_MESSAGE_KEYS[type]);
}

export function isNotFoundError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'status' in error &&
    error.status === 404
  );
}
