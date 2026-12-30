import type { CreditSpendState } from '@repo/database';
import { createMiddleware } from 'hono/factory';
import { assertCanSpend } from '../services/credit.service';
import type { WorkspaceGuardEnv } from './workspaceGuard';

export type CreditGuardEnv = WorkspaceGuardEnv & {
  Variables: WorkspaceGuardEnv['Variables'] & {
    creditSpendState: CreditSpendState | null;
  };
};

/** Mount after `workspaceGuard`, and per route only: most routes spend nothing. */
export const creditGuard = createMiddleware<CreditGuardEnv>(async (c, next) => {
  const workspace = c.get('workspace');
  c.set('creditSpendState', await assertCanSpend({ workspaceId: workspace.id }));
  await next();
});
