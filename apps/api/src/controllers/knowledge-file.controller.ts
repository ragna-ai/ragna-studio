import { Hono } from 'hono';
import { StatusCodes } from 'http-status-codes';
import { BadRequestException } from '../exceptions';
import { authMiddleware } from '../middlewares/authMiddleware';
import { multiUploadBodyLimit, singleUploadBodyLimit } from '../middlewares/bodyLimit';
import { workspaceGuard } from '../middlewares/workspaceGuard';
import {
  toKnowledgeFileListResponse,
  toKnowledgeFileResponse,
  toUploadedKnowledgeFilesResponse,
} from '../responses/knowledge-file.response';
import {
  deleteKnowledgeFile,
  listKnowledgeFiles,
  renameKnowledgeFile,
  replaceKnowledgeFileFile,
  retryKnowledgeFile,
  uploadKnowledgeFiles,
} from '../services/knowledge-file.service';
import {
  validKnowledgeFileParams,
  validAgentIdParam,
  validRenameKnowledgeFileBody,
} from '../validation';

export const knowledgeFileController = new Hono()
  .basePath('/workspace/:workspaceId/agent/:agentId/context-document')
  .use(authMiddleware)
  .use(workspaceGuard)
  /**
   * [GET] /workspace/:workspaceId/agent/:agentId/context-document
   * List an agent's documents.
   */
  .get('/', validAgentIdParam, async (c) => {
    const workspace = c.get('workspace');
    const param = c.req.valid('param');

    const knowledgeFiles = await listKnowledgeFiles({
      agentId: param.agentId,
      workspaceId: workspace.id,
    });

    return c.json(toKnowledgeFileListResponse(knowledgeFiles));
  })
  /**
   * [POST] /workspace/:workspaceId/agent/:agentId/context-document
   * Upload one or more files in a single multipart request (`files` field).
   */
  .post('/', multiUploadBodyLimit, validAgentIdParam, async (c) => {
    const workspace = c.get('workspace');
    const param = c.req.valid('param');

    const body = await c.req.parseBody({ all: true });
    const filesField = body.files;
    const files = Array.isArray(filesField) ? filesField : filesField ? [filesField] : [];
    const uploadedFiles = files.filter((file): file is File => file instanceof File);

    const documents = await uploadKnowledgeFiles({
      agentId: param.agentId,
      workspaceId: workspace.id,
      files: uploadedFiles,
    });

    return c.json(toUploadedKnowledgeFilesResponse(documents), StatusCodes.CREATED);
  })
  /**
   * [PUT] /workspace/:workspaceId/agent/:agentId/context-document/:documentId/file
   * Replace a document's file (`file` field).
   */
  .put('/:documentId/file', singleUploadBodyLimit, validKnowledgeFileParams, async (c) => {
    const workspace = c.get('workspace');
    const param = c.req.valid('param');

    const body = await c.req.parseBody();
    const file = body.file;

    if (!(file instanceof File)) {
      throw new BadRequestException('A file is required');
    }

    const document = await replaceKnowledgeFileFile({
      agentId: param.agentId,
      workspaceId: workspace.id,
      documentId: param.documentId,
      file,
    });

    return c.json(toKnowledgeFileResponse(document));
  })
  /**
   * [PATCH] /workspace/:workspaceId/agent/:agentId/context-document/:documentId
   * Rename a document.
   */
  .patch('/:documentId', validKnowledgeFileParams, validRenameKnowledgeFileBody, async (c) => {
    const workspace = c.get('workspace');
    const param = c.req.valid('param');
    const body = c.req.valid('json');

    const document = await renameKnowledgeFile({
      agentId: param.agentId,
      workspaceId: workspace.id,
      documentId: param.documentId,
      name: body.name,
    });

    return c.json(toKnowledgeFileResponse(document));
  })
  /**
   * [POST] /workspace/:workspaceId/agent/:agentId/context-document/:documentId/retry
   * Re-enqueue extraction for a failed document.
   */
  .post('/:documentId/retry', validKnowledgeFileParams, async (c) => {
    const workspace = c.get('workspace');
    const param = c.req.valid('param');

    const document = await retryKnowledgeFile({
      agentId: param.agentId,
      workspaceId: workspace.id,
      documentId: param.documentId,
    });

    return c.json(toKnowledgeFileResponse(document), StatusCodes.ACCEPTED);
  })
  /**
   * [DELETE] /workspace/:workspaceId/agent/:agentId/context-document/:documentId
   * Remove a document and its R2 object (best effort).
   */
  .delete('/:documentId', validKnowledgeFileParams, async (c) => {
    const workspace = c.get('workspace');
    const param = c.req.valid('param');

    await deleteKnowledgeFile({
      agentId: param.agentId,
      workspaceId: workspace.id,
      documentId: param.documentId,
    });

    return c.body(null, StatusCodes.NO_CONTENT);
  });
