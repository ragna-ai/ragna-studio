import { Hono } from 'hono';
import { StatusCodes } from 'http-status-codes';
import { authMiddleware } from '../middlewares/authMiddleware';
import { workspaceGuard } from '../middlewares/workspaceGuard';
import {
  toDatasetListResponse,
  toDatasetResponse,
  toDatasetRowListResponse,
  toDatasetRowResponse,
} from '../responses/dataset.response';
import {
  createDatasetForUser,
  createDatasetRowForUser,
  deleteDataset,
  deleteDatasetRow,
  exportDataset,
  getDataset,
  listDatasetRows,
  listDatasets,
  moveDatasetRowForUser,
  updateDatasetForUser,
  updateDatasetRowForUser,
} from '../services/dataset.service';
import { buildAttachmentContentDisposition } from '../utils/content-disposition';
import {
  validCreateDatasetBody,
  validCreateDatasetRowBody,
  validDatasetExportQuery,
  validDatasetIdParam,
  validDatasetRowIdParam,
  validMoveDatasetRowBody,
  validPaginationQuery,
  validUpdateDatasetBody,
  validUpdateDatasetRowBody,
} from '../validation';

export const datasetController = new Hono()
  .basePath('/workspace/:workspaceId/dataset')
  .use(authMiddleware)
  .use(workspaceGuard)
  .get('/', validPaginationQuery, async (c) => {
    const workspace = c.get('workspace');
    const query = c.req.valid('query');

    const datasetPage = await listDatasets({
      workspaceId: workspace.id,
      page: query.page,
      limit: query.limit,
      sort: query.sort,
    });

    return c.json(toDatasetListResponse(datasetPage));
  })
  .post('/', validCreateDatasetBody, async (c) => {
    const user = c.get('user');
    const workspace = c.get('workspace');
    const body = c.req.valid('json');

    const dataset = await createDatasetForUser({
      workspaceId: workspace.id,
      userId: user.id,
      name: body.name,
      description: body.description,
      columns: body.columns,
    });

    return c.json(toDatasetResponse(dataset), StatusCodes.CREATED);
  })
  .get('/:datasetId', validDatasetIdParam, async (c) => {
    const workspace = c.get('workspace');
    const param = c.req.valid('param');

    const dataset = await getDataset({
      workspaceId: workspace.id,
      datasetId: param.datasetId,
    });

    return c.json(toDatasetResponse(dataset));
  })
  .patch('/:datasetId', validDatasetIdParam, validUpdateDatasetBody, async (c) => {
    const workspace = c.get('workspace');
    const param = c.req.valid('param');
    const body = c.req.valid('json');

    const dataset = await updateDatasetForUser({
      workspaceId: workspace.id,
      datasetId: param.datasetId,
      name: body.name,
      description: body.description,
      columns: body.columns,
    });

    return c.json(toDatasetResponse(dataset));
  })
  .delete('/:datasetId', validDatasetIdParam, async (c) => {
    const workspace = c.get('workspace');
    const param = c.req.valid('param');

    await deleteDataset({ workspaceId: workspace.id, datasetId: param.datasetId });

    return c.body(null, StatusCodes.NO_CONTENT);
  })
  .get('/:datasetId/export', validDatasetIdParam, validDatasetExportQuery, async (c) => {
    const workspace = c.get('workspace');
    const param = c.req.valid('param');
    const query = c.req.valid('query');

    const file = await exportDataset({
      workspaceId: workspace.id,
      datasetId: param.datasetId,
      format: query.format,
    });

    return c.body(new Uint8Array(file.bytes), 200, {
      'Content-Type': file.contentType,
      'Content-Disposition': buildAttachmentContentDisposition(file.filename),
    });
  })
  .get('/:datasetId/row', validDatasetIdParam, async (c) => {
    const workspace = c.get('workspace');
    const param = c.req.valid('param');

    const rows = await listDatasetRows({
      workspaceId: workspace.id,
      datasetId: param.datasetId,
    });

    return c.json(toDatasetRowListResponse(rows));
  })
  .post('/:datasetId/row', validDatasetIdParam, validCreateDatasetRowBody, async (c) => {
    const workspace = c.get('workspace');
    const param = c.req.valid('param');
    const body = c.req.valid('json');

    const row = await createDatasetRowForUser({
      workspaceId: workspace.id,
      datasetId: param.datasetId,
      data: body.data,
    });

    return c.json(toDatasetRowResponse(row), StatusCodes.CREATED);
  })
  .patch('/:datasetId/row/:rowId', validDatasetRowIdParam, validUpdateDatasetRowBody, async (c) => {
    const workspace = c.get('workspace');
    const param = c.req.valid('param');
    const body = c.req.valid('json');

    const row = await updateDatasetRowForUser({
      workspaceId: workspace.id,
      datasetId: param.datasetId,
      rowId: param.rowId,
      data: body.data,
    });

    return c.json(toDatasetRowResponse(row));
  })
  .delete('/:datasetId/row/:rowId', validDatasetRowIdParam, async (c) => {
    const workspace = c.get('workspace');
    const param = c.req.valid('param');

    await deleteDatasetRow({
      workspaceId: workspace.id,
      datasetId: param.datasetId,
      rowId: param.rowId,
    });

    return c.body(null, StatusCodes.NO_CONTENT);
  })
  /** Omitted afterRowId means top of the dataset. */
  .post(
    '/:datasetId/row/:rowId/move',
    validDatasetRowIdParam,
    validMoveDatasetRowBody,
    async (c) => {
      const workspace = c.get('workspace');
      const param = c.req.valid('param');
      const body = c.req.valid('json');

      const row = await moveDatasetRowForUser({
        workspaceId: workspace.id,
        datasetId: param.datasetId,
        rowId: param.rowId,
        afterRowId: body.afterRowId,
      });

      return c.json(toDatasetRowResponse(row));
    },
  );
