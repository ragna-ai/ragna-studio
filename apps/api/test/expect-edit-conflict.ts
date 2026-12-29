import { problemTypeUri } from '@repo/api-errors';
import { expect } from 'bun:test';
import { StatusCodes } from 'http-status-codes';
import * as z from 'zod';

const editConflictProblemSchema = z.strictObject({
  type: z.literal(problemTypeUri('edit-conflict')),
  title: z.literal('Text was changed elsewhere'),
  status: z.literal(StatusCodes.CONFLICT),
  detail: z.string(),
  current: z.strictObject({
    field: z.enum(['content', 'title', 'description']),
    text: z.string(),
    version: z.number(),
    isReplaceable: z.boolean(),
  }),
});

export type EditConflict = z.infer<typeof editConflictProblemSchema>['current'];

/** A 409 `edit-conflict` problem that carries the stored text. */
export async function expectEditConflict(response: Response, current: EditConflict) {
  expect(response.status).toBe(StatusCodes.CONFLICT);
  const problem = editConflictProblemSchema.parse(await response.json());
  expect(problem.current).toEqual(current);
}
