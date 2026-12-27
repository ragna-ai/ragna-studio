import { Hono } from 'hono';
import { StatusCodes } from 'http-status-codes';
import { WorkflowInvalidException } from '../exceptions';
import { authMiddleware } from '../middlewares/authMiddleware';
import { creditGuard } from '../middlewares/creditGuard';
import { workspaceGuard } from '../middlewares/workspaceGuard';
import { toMessageResponse } from '../responses/message.response';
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
  /**
   * [GET] /workspace/:workspaceId/workflow
   * Lists the workspace's workflows, paginated.
   */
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
  /**
   * [POST] /workspace/:workspaceId/workflow
   * Creates a new workflow.
   */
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
  /**
   * [GET] /workspace/:workspaceId/workflow/:workflowId
   */
  .get('/:workflowId', validWorkflowIdParam, async (c) => {
    const workspace = c.get('workspace');
    const param = c.req.valid('param');

    const workflow = await getWorkflowForWorkspace({
      workspaceId: workspace.id,
      workflowId: param.workflowId,
    });

    return c.json(toWorkflowDetailResponse(workflow));
  })
  /**
   * [PATCH] /workspace/:workspaceId/workflow/:workflowId
   * Updates any of name/description/definition.
   */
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
  /**
   * [DELETE] /workspace/:workspaceId/workflow/:workflowId
   */
  .delete('/:workflowId', validWorkflowIdParam, async (c) => {
    const workspace = c.get('workspace');
    const param = c.req.valid('param');

    await deleteWorkflowForWorkspace({ workspaceId: workspace.id, workflowId: param.workflowId });

    return c.json(toMessageResponse('Workflow deleted successfully'));
  })
  /**
   * [POST] /workspace/:workspaceId/workflow/:workflowId/publish
   * Validates and publishes a workflow's current definition.
   */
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
  /**
   * [GET] /workspace/:workspaceId/workflow/:workflowId/run
   * Lists every run of the workflow, latest first. Not paginated: see
   * listWorkflowRuns in workflow.service.ts.
   */
  .get('/:workflowId/run', validWorkflowIdParam, async (c) => {
    const workspace = c.get('workspace');
    const param = c.req.valid('param');

    const runs = await listWorkflowRuns({
      workspaceId: workspace.id,
      workflowId: param.workflowId,
    });

    return c.json(toWorkflowRunListResponse(runs));
  })
  /**
   * [POST] /workspace/:workspaceId/workflow/:workflowId/run
   * Enqueues a run of the workflow's published definition. Gated by
   * creditGuard: this is the one route in this controller that spends
   * credits, so the guard is mounted here only, not with `.use()` on the
   * whole controller.
   */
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

    return c.json(toWorkflowRunResponse(result.run));
  })
  /**
   * [GET] /workspace/:workspaceId/workflow/:workflowId/run/:runId
   * Gets a specific workflow run, including its steps.
   */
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
  /**
   * [POST] /workspace/:workspaceId/workflow/:workflowId/run/:runId/cancel
   * Cancels a pending or running run.
   */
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
