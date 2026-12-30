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
  /** `?folderId=root` narrows to unfiled documents. */
  .get('/', validDocumentListQuery, async (c) => {
    const workspace = c.get('workspace');
    const query = c.req.valid('query');

    const documents = await listDocuments({ workspaceId: workspace.id, folderId: query.folderId });

    return c.json(toDocumentListResponse(documents));
  })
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
  .get('/:documentId', validDocumentIdParam, async (c) => {
    const workspace = c.get('workspace');
    const param = c.req.valid('param');

    const document = await getDocument({
      workspaceId: workspace.id,
      documentId: param.documentId,
    });

    return c.json(toDocumentResponse(document));
  })
  /** Also the autosave endpoint. */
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
  .delete('/:documentId', validDocumentIdParam, async (c) => {
    const workspace = c.get('workspace');
    const param = c.req.valid('param');

    await deleteDocument({
      workspaceId: workspace.id,
      documentId: param.documentId,
    });

    return c.body(null, StatusCodes.NO_CONTENT);
  })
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
