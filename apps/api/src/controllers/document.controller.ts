import { Hono } from 'hono';
import { StatusCodes } from 'http-status-codes';
import { authMiddleware } from '../middlewares/authMiddleware';
import { workspaceGuard } from '../middlewares/workspaceGuard';
import { toDocumentListResponse, toDocumentResponse } from '../responses/document.response';
import {
  createDocumentForUser,
  deleteDocument,
  exportDocument,
  getDocument,
  listDocuments,
  updateDocumentForUser,
} from '../services/document.service';
import { buildAttachmentContentDisposition } from '../utils/content-disposition';
import {
  validCreateDocumentBody,
  validDocumentExportQuery,
  validDocumentIdParam,
  validDocumentListQuery,
  validUpdateDocumentBody,
} from '../validation';

export const documentController = new Hono()
  .basePath('/workspace/:workspaceId/document')
  .use(authMiddleware)
  .use(workspaceGuard)
  /**
   * [GET] /workspace/:workspaceId/document
   * List a workspace's documents, most recently updated first.
   * `?folderId=root` narrows to unfiled documents, `?folderId=<id>` to one folder.
   */
  .get('/', validDocumentListQuery, async (c) => {
    const workspace = c.get('workspace');
    const query = c.req.valid('query');

    const documents = await listDocuments({ workspaceId: workspace.id, folderId: query.folderId });

    return c.json(toDocumentListResponse(documents));
  })
  /**
   * [POST] /workspace/:workspaceId/document
   * Create a document. Human-created: sets createdByUserId.
   */
  .post('/', validCreateDocumentBody, async (c) => {
    const user = c.get('user');
    const workspace = c.get('workspace');
    const body = c.req.valid('json');

    const document = await createDocumentForUser({
      workspaceId: workspace.id,
      userId: user.id,
      title: body.title,
      content: body.content,
      folderId: body.folderId,
    });

    return c.json(toDocumentResponse(document), StatusCodes.CREATED);
  })
  /**
   * [GET] /workspace/:workspaceId/document/:documentId
   */
  .get('/:documentId', validDocumentIdParam, async (c) => {
    const workspace = c.get('workspace');
    const param = c.req.valid('param');

    const document = await getDocument({
      workspaceId: workspace.id,
      documentId: param.documentId,
    });

    return c.json(toDocumentResponse(document));
  })
  /**
   * [PATCH] /workspace/:workspaceId/document/:documentId
   * Updates title/content/folderId. Also doubles as the autosave endpoint
   * (debounced client-side). With `expectedContentVersion`, an outdated save
   * answers 409 edit-conflict.
   */
  .patch('/:documentId', validDocumentIdParam, validUpdateDocumentBody, async (c) => {
    const workspace = c.get('workspace');
    const param = c.req.valid('param');
    const body = c.req.valid('json');

    const document = await updateDocumentForUser({
      workspaceId: workspace.id,
      documentId: param.documentId,
      title: body.title,
      content: body.content,
      folderId: body.folderId,
      expectedContentVersion: body.expectedContentVersion,
    });

    return c.json(toDocumentResponse(document));
  })
  /**
   * [DELETE] /workspace/:workspaceId/document/:documentId
   */
  .delete('/:documentId', validDocumentIdParam, async (c) => {
    const workspace = c.get('workspace');
    const param = c.req.valid('param');

    await deleteDocument({
      workspaceId: workspace.id,
      documentId: param.documentId,
    });

    return c.body(null, StatusCodes.NO_CONTENT);
  })
  /**
   * [GET] /workspace/:workspaceId/document/:documentId/export
   * Downloads the document as Markdown, plain text, PDF, or Word (docx).
   */
  .get('/:documentId/export', validDocumentIdParam, validDocumentExportQuery, async (c) => {
    const workspace = c.get('workspace');
    const param = c.req.valid('param');
    const query = c.req.valid('query');

    const file = await exportDocument({
      workspaceId: workspace.id,
      documentId: param.documentId,
      format: query.format,
    });

    return c.body(new Uint8Array(file.bytes), 200, {
      'Content-Type': file.contentType,
      'Content-Disposition': buildAttachmentContentDisposition(file.filename),
    });
  });
