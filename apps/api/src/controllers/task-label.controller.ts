import { Hono } from 'hono';
import { StatusCodes } from 'http-status-codes';
import { authMiddleware } from '../middlewares/authMiddleware';
import { workspaceGuard } from '../middlewares/workspaceGuard';
import { toTaskLabelListResponse, toTaskLabelResponse } from '../responses/task-label.response';
import {
  createTaskLabelForWorkspace,
  deleteTaskLabelForWorkspace,
  listTaskLabelsForWorkspace,
  updateTaskLabelForWorkspace,
} from '../services/task-label.service';
import {
  validCreateTaskLabelBody,
  validTaskLabelIdParam,
  validUpdateTaskLabelBody,
} from '../validation';

export const taskLabelController = new Hono()
  .basePath('/workspace/:workspaceId/task-label')
  .use(authMiddleware)
  .use(workspaceGuard)
  .get('/', async (c) => {
    const workspace = c.get('workspace');

    const taskLabels = await listTaskLabelsForWorkspace({ workspaceId: workspace.id });

    return c.json(toTaskLabelListResponse(taskLabels));
  })
  .post('/', validCreateTaskLabelBody, async (c) => {
    const workspace = c.get('workspace');
    const body = c.req.valid('json');

    const taskLabel = await createTaskLabelForWorkspace({
      workspaceId: workspace.id,
      name: body.name,
      color: body.color,
    });

    return c.json(toTaskLabelResponse(taskLabel), StatusCodes.CREATED);
  })
  .patch('/:taskLabelId', validTaskLabelIdParam, validUpdateTaskLabelBody, async (c) => {
    const workspace = c.get('workspace');
    const param = c.req.valid('param');
    const body = c.req.valid('json');

    const taskLabel = await updateTaskLabelForWorkspace({
      workspaceId: workspace.id,
      taskLabelId: param.taskLabelId,
      name: body.name,
      color: body.color,
    });

    return c.json(toTaskLabelResponse(taskLabel));
  })
  /** Cascades the join rows only. */
  .delete('/:taskLabelId', validTaskLabelIdParam, async (c) => {
    const workspace = c.get('workspace');
    const param = c.req.valid('param');

    await deleteTaskLabelForWorkspace({
      workspaceId: workspace.id,
      taskLabelId: param.taskLabelId,
    });

    return c.body(null, StatusCodes.NO_CONTENT);
  });
