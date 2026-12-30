import type { Context } from 'hono';
import { Hono } from 'hono';
import { StatusCodes } from 'http-status-codes';
import { authMiddleware } from '../middlewares/authMiddleware';
import { singleUploadBodyLimit } from '../middlewares/bodyLimit';
import { workspaceGuard } from '../middlewares/workspaceGuard';
import type { WorkspaceGuardEnv } from '../middlewares/workspaceGuard';
import {
  toAgentLockResponse,
  toAgentUsageResponse,
  toAgentVersionListResponse,
} from '../responses/agent-lock.response';
import {
  toAgentDetailResponse,
  toAgentImageUploadResponse,
  toAgentListResponse,
  toAgentMemoryResponse,
  toAgentResponse,
} from '../responses/agent.response';
import {
  approveAgentForWorkspace,
  getAgentUsageForWorkspace,
  listAgentVersionsForWorkspace,
  lockAgentForWorkspace,
  revokeAgentApprovalForWorkspace,
  unlockAgentForWorkspace,
} from '../services/agent-lock.service';
import type { AgentLockViewer } from '../services/agent-lock.service';
import { uploadAgentImage } from '../services/agent-image.service';
import { BadRequestException } from '../exceptions';
import {
  createAgentForWorkspace,
  createAgentFromTemplateForWorkspace,
  deleteAgentForWorkspace,
  getAgentForWorkspace,
  getAgentMemoryForWorkspace,
  listAgentsForWorkspace,
  replaceAgentMemoryForWorkspace,
  updateAgentForWorkspace,
} from '../services/agent.service';
import {
  validAgentFromTemplateBody,
  validAgentIdParam,
  validAgentMemoryBody,
  validCreateAgentBody,
  validAgentListQuery,
  validUnlockAgentQuery,
  validUpdateAgentBody,
} from '../validation';

function getLockViewer(c: Context<WorkspaceGuardEnv>): AgentLockViewer {
  return {
    userId: c.get('user').id,
    workspaceRole: c.get('workspaceRole'),
    organizationRole: c.get('organizationRole'),
  };
}

export const agentController = new Hono<WorkspaceGuardEnv>()
  .basePath('/workspace/:workspaceId/agent')
  .use(authMiddleware)
  .use(workspaceGuard)
  /**
   * [GET] /workspace/:workspaceId/agent
   * List a workspace's agents, paginated.
   */
  .get('/', validAgentListQuery, async (c) => {
    const workspace = c.get('workspace');
    const query = c.req.valid('query');

    const agentList = await listAgentsForWorkspace({
      workspaceId: workspace.id,
      page: query.page,
      limit: query.limit,
      sort: query.sort,
      searchQuery: query.searchQuery,
    });

    return c.json(toAgentListResponse(agentList));
  })
  /**
   * [POST] /workspace/:workspaceId/agent
   * Create an agent in this workspace.
   */
  .post('/', validCreateAgentBody, async (c) => {
    const user = c.get('user');
    const workspace = c.get('workspace');
    const body = c.req.valid('json');

    const savedAgent = await createAgentForWorkspace({
      workspaceId: workspace.id,
      userId: user.id,
      name: body.name,
      description: body.description,
      aiModelId: body.aiModelId,
      systemPrompt: body.systemPrompt,
      context: body.context,
      toolGrants: body.toolGrants,
      defaultDatasetId: body.defaultDatasetId,
      icon: body.icon,
      tone: body.tone,
      imageMediaId: body.imageMediaId,
      settings: body.settings,
    });

    return c.json(toAgentResponse(savedAgent), StatusCodes.CREATED);
  })
  /**
   * [POST] /workspace/:workspaceId/agent/from-template
   * Create an agent in this workspace from an agent template.
   */
  .post('/from-template', validAgentFromTemplateBody, async (c) => {
    const user = c.get('user');
    const workspace = c.get('workspace');
    const body = c.req.valid('json');

    const savedAgent = await createAgentFromTemplateForWorkspace({
      workspaceId: workspace.id,
      userId: user.id,
      templateId: body.templateId,
    });

    return c.json(toAgentResponse(savedAgent), StatusCodes.CREATED);
  })
  /**
   * [POST] /workspace/:workspaceId/agent/image-upload
   * Uploads an image to use as an agent's mark. Multipart upload: a `file` field.
   * PNG/JPEG only, 2 MB cap. Saved onto the agent via PATCH `imageMediaId`.
   */
  .post('/image-upload', singleUploadBodyLimit, async (c) => {
    const workspace = c.get('workspace');

    const body = await c.req.parseBody();
    const file = body.file;

    if (!(file instanceof File)) {
      throw new BadRequestException('A file is required');
    }

    const uploadedImage = await uploadAgentImage({ workspaceId: workspace.id, file });

    return c.json(toAgentImageUploadResponse(uploadedImage), StatusCodes.CREATED);
  })
  /**
   * [GET] /workspace/:workspaceId/agent/:agentId
   */
  .get('/:agentId', validAgentIdParam, async (c) => {
    const workspace = c.get('workspace');
    const param = c.req.valid('param');

    const agentDetail = await getAgentForWorkspace({
      workspaceId: workspace.id,
      agentId: param.agentId,
      viewer: getLockViewer(c),
    });

    return c.json(toAgentDetailResponse(agentDetail));
  })
  /**
   * [PATCH] /workspace/:workspaceId/agent/:agentId
   * Partial update. Never moves the agent to another workspace.
   */
  .patch('/:agentId', validAgentIdParam, validUpdateAgentBody, async (c) => {
    const user = c.get('user');
    const workspace = c.get('workspace');
    const param = c.req.valid('param');
    const body = c.req.valid('json');

    const savedAgent = await updateAgentForWorkspace({
      userId: user.id,
      workspaceId: workspace.id,
      agentId: param.agentId,
      name: body.name,
      description: body.description,
      aiModelId: body.aiModelId,
      systemPrompt: body.systemPrompt,
      context: body.context,
      toolGrants: body.toolGrants,
      defaultDatasetId: body.defaultDatasetId,
      icon: body.icon,
      tone: body.tone,
      imageMediaId: body.imageMediaId,
      settings: body.settings,
    });

    return c.json(toAgentResponse(savedAgent));
  })
  /**
   * [DELETE] /workspace/:workspaceId/agent/:agentId
   * Its documents cascade at the DB level, but their R2 objects don't, so
   * those are cleaned up first (best effort) before the row disappears.
   */
  .delete('/:agentId', validAgentIdParam, async (c) => {
    const workspace = c.get('workspace');
    const param = c.req.valid('param');

    await deleteAgentForWorkspace({ workspaceId: workspace.id, agentId: param.agentId });

    return c.body(null, StatusCodes.NO_CONTENT);
  })
  /**
   * [POST] /workspace/:workspaceId/agent/:agentId/lock
   * Freezes the agent's configuration as a new version.
   */
  .post('/:agentId/lock', validAgentIdParam, async (c) => {
    const workspace = c.get('workspace');
    const param = c.req.valid('param');

    const lock = await lockAgentForWorkspace({
      workspaceId: workspace.id,
      agentId: param.agentId,
      viewer: getLockViewer(c),
    });

    return c.json(toAgentLockResponse(lock));
  })
  /**
   * [DELETE] /workspace/:workspaceId/agent/:agentId/lock
   * 409 agent-has-active-task-runs while the agent has active task runs, unless ?stopRuns=true
   * cancels them first.
   */
  .delete('/:agentId/lock', validAgentIdParam, validUnlockAgentQuery, async (c) => {
    const workspace = c.get('workspace');
    const param = c.req.valid('param');
    const query = c.req.valid('query');

    const lock = await unlockAgentForWorkspace({
      workspaceId: workspace.id,
      agentId: param.agentId,
      viewer: getLockViewer(c),
      stopRuns: query.stopRuns ?? false,
    });

    return c.json(toAgentLockResponse(lock));
  })
  /**
   * [POST] /workspace/:workspaceId/agent/:agentId/unattended-approval
   * Approves the locked configuration for unattended runs, locking first when needed.
   */
  .post('/:agentId/unattended-approval', validAgentIdParam, async (c) => {
    const workspace = c.get('workspace');
    const param = c.req.valid('param');

    const lock = await approveAgentForWorkspace({
      workspaceId: workspace.id,
      agentId: param.agentId,
      viewer: getLockViewer(c),
    });

    return c.json(toAgentLockResponse(lock));
  })
  /**
   * [DELETE] /workspace/:workspaceId/agent/:agentId/unattended-approval
   */
  .delete('/:agentId/unattended-approval', validAgentIdParam, async (c) => {
    const workspace = c.get('workspace');
    const param = c.req.valid('param');

    const lock = await revokeAgentApprovalForWorkspace({
      workspaceId: workspace.id,
      agentId: param.agentId,
      viewer: getLockViewer(c),
    });

    return c.json(toAgentLockResponse(lock));
  })
  /**
   * [GET] /workspace/:workspaceId/agent/:agentId/versions
   */
  .get('/:agentId/versions', validAgentIdParam, async (c) => {
    const workspace = c.get('workspace');
    const param = c.req.valid('param');

    const versions = await listAgentVersionsForWorkspace({
      workspaceId: workspace.id,
      agentId: param.agentId,
    });

    return c.json(toAgentVersionListResponse(versions));
  })
  /**
   * [GET] /workspace/:workspaceId/agent/:agentId/usage
   * What an unlock touches: published workflows and open tasks that use the agent.
   */
  .get('/:agentId/usage', validAgentIdParam, async (c) => {
    const workspace = c.get('workspace');
    const param = c.req.valid('param');

    const usage = await getAgentUsageForWorkspace({
      workspaceId: workspace.id,
      agentId: param.agentId,
    });

    return c.json(toAgentUsageResponse(usage));
  })
  /**
   * [GET] /workspace/:workspaceId/agent/:agentId/memory
   */
  .get('/:agentId/memory', validAgentIdParam, async (c) => {
    const workspace = c.get('workspace');
    const param = c.req.valid('param');

    const content = await getAgentMemoryForWorkspace({
      workspaceId: workspace.id,
      agentId: param.agentId,
    });

    return c.json(toAgentMemoryResponse(content));
  })
  /**
   * [PUT] /workspace/:workspaceId/agent/:agentId/memory
   * Replaces the memory document for this agent.
   */
  .put('/:agentId/memory', validAgentIdParam, validAgentMemoryBody, async (c) => {
    const workspace = c.get('workspace');
    const param = c.req.valid('param');
    const body = c.req.valid('json');

    const content = await replaceAgentMemoryForWorkspace({
      workspaceId: workspace.id,
      agentId: param.agentId,
      content: body.content,
    });

    return c.json(toAgentMemoryResponse(content));
  });
