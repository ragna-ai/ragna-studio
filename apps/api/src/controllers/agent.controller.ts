import type { Context } from 'hono';
import { Hono } from 'hono';
import { StatusCodes } from 'http-status-codes';
import { authMiddleware } from '../middlewares/authMiddleware';
import { singleUploadBodyLimit } from '../middlewares/bodyLimit';
import { workspaceGuard, type WorkspaceGuardEnv } from '../middlewares/workspaceGuard';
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
  type AgentLockViewer,
} from '../services/agent-lock.service';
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
  /** PNG/JPEG only, 2 MB cap. */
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
  /** R2 objects don't cascade with the row, so clean them up first. */
  .delete('/:agentId', validAgentIdParam, async (c) => {
    const workspace = c.get('workspace');
    const param = c.req.valid('param');

    await deleteAgentForWorkspace({ workspaceId: workspace.id, agentId: param.agentId });

    return c.body(null, StatusCodes.NO_CONTENT);
  })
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
  /** `?stopRuns=true` cancels active task runs instead of answering 409. */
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
  /** Locks first when needed. */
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
  .get('/:agentId/versions', validAgentIdParam, async (c) => {
    const workspace = c.get('workspace');
    const param = c.req.valid('param');

    const versions = await listAgentVersionsForWorkspace({
      workspaceId: workspace.id,
      agentId: param.agentId,
    });

    return c.json(toAgentVersionListResponse(versions));
  })
  .get('/:agentId/usage', validAgentIdParam, async (c) => {
    const workspace = c.get('workspace');
    const param = c.req.valid('param');

    const usage = await getAgentUsageForWorkspace({
      workspaceId: workspace.id,
      agentId: param.agentId,
    });

    return c.json(toAgentUsageResponse(usage));
  })
  .get('/:agentId/memory', validAgentIdParam, async (c) => {
    const workspace = c.get('workspace');
    const param = c.req.valid('param');

    const content = await getAgentMemoryForWorkspace({
      workspaceId: workspace.id,
      agentId: param.agentId,
    });

    return c.json(toAgentMemoryResponse(content));
  })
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
