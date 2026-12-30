import { problemDetailsSchema, problemTypeUri, validationRuleSchema } from '@repo/api-errors';
import type { ProblemError } from '@repo/api-errors';
import { expect } from 'bun:test';
import { StatusCodes } from 'http-status-codes';

type ExpectedIssue = Pick<ProblemError, 'pointer' | 'rule'>;

/** A 422 `validation` problem that names the broken field and rule. */
export async function expectValidationProblem(response: Response, issue: ExpectedIssue) {
  expect(response.status).toBe(StatusCodes.UNPROCESSABLE_ENTITY);
  const problem = problemDetailsSchema.parse(await response.json());
  expect(problem.type).toBe(problemTypeUri('validation'));
  expect(problem.errors).toContainEqual({
    rule: validationRuleSchema.parse(issue.rule),
    pointer: issue.pointer,
    detail: expect.any(String),
  });
}
