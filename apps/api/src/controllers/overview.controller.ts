import { Hono } from 'hono';
import { authMiddleware } from '../middlewares/authMiddleware';
import { workspaceGuard } from '../middlewares/workspaceGuard';
import { toWorkspaceOverviewResponse } from '../responses/overview.response';
import { getWorkspaceOverview } from '../services/overview.service';

export const overviewController = new Hono()
  .basePath('/workspace/:workspaceId/overview')
  .use(authMiddleware)
  .use(workspaceGuard)
  /** Due tasks cover a fixed window around today. */
  .get('/', async (c) => {
    const user = c.get('user');
    const workspace = c.get('workspace');

    const overview = await getWorkspaceOverview({ workspaceId: workspace.id, userId: user.id });

    return c.json(toWorkspaceOverviewResponse(overview));
  });
