import type { Workspace, WorkspaceRole } from '@repo/database';
import { getWorkspaceAccess } from '@repo/database';
import { logger } from '@repo/logger';
import { primaryIdSchema, tryCatch } from '@repo/utils';
import { createMiddleware } from 'hono/factory';
import { InternalServerErrorException, NotFoundException } from '../exceptions';
import type { AuthEnv } from './authMiddleware';

export type WorkspaceGuardEnv = AuthEnv & {
  Variables: AuthEnv['Variables'] & {
    workspace: Workspace;
    workspaceRole: WorkspaceRole;
    /** Comma-separated, for rank checks above the workspace roles. */
    organizationRole: string;
  };
};

/** Mount after `authMiddleware`. A malformed or unknown id both 404. */
export const workspaceGuard = createMiddleware<WorkspaceGuardEnv>(async (c, next) => {
  const user = c.get('user');
  const workspaceId = c.req.param('workspaceId');

  const { success: validationSuccess, data: validWorkspaceId } =
    primaryIdSchema.safeParse(workspaceId);

  if (!validationSuccess) {
    throw new NotFoundException('Workspace not found');
  }

  const { error, data: access } = await tryCatch(() =>
    getWorkspaceAccess({ workspaceId: validWorkspaceId, userId: user.id }),
  );

  if (error !== null) {
    logger.error('Failed to load workspace', error);
    throw new InternalServerErrorException('Failed to load workspace');
  }

  if (!access) {
    throw new NotFoundException('Workspace not found');
  }

  c.set('workspace', access.workspace);
  c.set('workspaceRole', access.workspaceRole);
  c.set('organizationRole', access.organizationRole);
  await next();
});
