import { Hono } from 'hono';
import { StatusCodes } from 'http-status-codes';
import { WorkflowInvalidException } from '../exceptions';
import { authMiddleware } from '../middlewares/authMiddleware';
import { creditGuard } from '../middlewares/creditGuard';
import { workspaceGuard } from '../middlewares/workspaceGuard';
import {
  toWorkflowDetailResponse,
  toWorkflowListResponse,
  toWorkflowResponse,
  toWorkflowRunDetailResponse,
  toWorkflowRunListResponse,
  toWorkflowRunResponse,
} from '../responses/workflow.response';
import {
  cancelWorkflowRun,
  createWorkflowForUser,
  deleteWorkflowForWorkspace,
  getWorkflowForWorkspace,
  getWorkflowRun,
  listWorkflowRuns,
  listWorkflows,
  publishWorkflowForWorkspace,
  startWorkflowRun,
  updateWorkflowForWorkspace,
} from '../services/workflow.service';
import {
  validCreateWorkflowBody,
  validPaginationQuery,
  validRunWorkflowBody,
  validUpdateWorkflowBody,
  validWorkflowIdParam,
  validWorkflowRunIdParam,
} from '../validation';

export const workflowController = new Hono()
  .basePath('/workspace/:workspaceId/workflow')
  .use(authMiddleware)
  .use(workspaceGuard)
  .get('/', validPaginationQuery, async (c) => {
    const workspace = c.get('workspace');
    const query = c.req.valid('query');

    const workflowPage = await listWorkflows({
      workspaceId: workspace.id,
      page: query.page,
      limit: query.limit,
      sort: query.sort,
    });

    return c.json(toWorkflowListResponse(workflowPage));
  })
  .post('/', validCreateWorkflowBody, async (c) => {
    const user = c.get('user');
    const workspace = c.get('workspace');
    const body = c.req.valid('json');

    const workflow = await createWorkflowForUser({
      workspaceId: workspace.id,
      userId: user.id,
      name: body.name,
      description: body.description,
      definition: body.definition,
    });

    return c.json(toWorkflowResponse(workflow), StatusCodes.CREATED);
  })
  .get('/:workflowId', validWorkflowIdParam, async (c) => {
    const workspace = c.get('workspace');
    const param = c.req.valid('param');

    const workflow = await getWorkflowForWorkspace({
      workspaceId: workspace.id,
      workflowId: param.workflowId,
    });

    return c.json(toWorkflowDetailResponse(workflow));
  })
  .patch('/:workflowId', validWorkflowIdParam, validUpdateWorkflowBody, async (c) => {
    const workspace = c.get('workspace');
    const param = c.req.valid('param');
    const body = c.req.valid('json');

    const workflow = await updateWorkflowForWorkspace({
      workspaceId: workspace.id,
      workflowId: param.workflowId,
      name: body.name,
      description: body.description,
      definition: body.definition,
    });

    return c.json(toWorkflowResponse(workflow));
  })
  .delete('/:workflowId', validWorkflowIdParam, async (c) => {
    const workspace = c.get('workspace');
    const param = c.req.valid('param');

    await deleteWorkflowForWorkspace({ workspaceId: workspace.id, workflowId: param.workflowId });

    return c.body(null, StatusCodes.NO_CONTENT);
  })
  .post('/:workflowId/publish', validWorkflowIdParam, async (c) => {
    const workspace = c.get('workspace');
    const param = c.req.valid('param');

    const result = await publishWorkflowForWorkspace({
      workspaceId: workspace.id,
      workflowId: param.workflowId,
    });

    if (!result.published) throw new WorkflowInvalidException(result.issues);

    return c.json(toWorkflowResponse(result.workflow));
  })
  /** Not paginated. */
  .get('/:workflowId/run', validWorkflowIdParam, async (c) => {
    const workspace = c.get('workspace');
    const param = c.req.valid('param');

    const runs = await listWorkflowRuns({
      workspaceId: workspace.id,
      workflowId: param.workflowId,
    });

    return c.json(toWorkflowRunListResponse(runs));
  })
  /** The only route here that spends credits, so `creditGuard` is mounted per route. */
  .post('/:workflowId/run', creditGuard, validWorkflowIdParam, validRunWorkflowBody, async (c) => {
    const user = c.get('user');
    const workspace = c.get('workspace');
    const param = c.req.valid('param');
    const body = c.req.valid('json');

    const result = await startWorkflowRun({
      workspaceId: workspace.id,
      userId: user.id,
      workflowId: param.workflowId,
      input: body.input,
    });

    if (!result.started) throw new WorkflowInvalidException(result.issues);

    return c.json(toWorkflowRunResponse(result.run), StatusCodes.CREATED);
  })
  .get('/:workflowId/run/:runId', validWorkflowRunIdParam, async (c) => {
    const workspace = c.get('workspace');
    const param = c.req.valid('param');

    const run = await getWorkflowRun({
      workspaceId: workspace.id,
      workflowId: param.workflowId,
      runId: param.runId,
    });

    return c.json(toWorkflowRunDetailResponse(run));
  })
  .post('/:workflowId/run/:runId/cancel', validWorkflowRunIdParam, async (c) => {
    const workspace = c.get('workspace');
    const param = c.req.valid('param');

    const run = await cancelWorkflowRun({
      workspaceId: workspace.id,
      workflowId: param.workflowId,
      runId: param.runId,
    });

    return c.json(toWorkflowRunDetailResponse(run));
  });
