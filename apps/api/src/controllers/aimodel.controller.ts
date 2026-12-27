import { Hono } from 'hono';
import { authMiddleware } from '../middlewares/authMiddleware';
import { toAiModelListResponse } from '../responses/ai-model.response';
import { listAiModels } from '../services/ai-model.service';

export const aiModelController = new Hono()
  .basePath('/aimodel')
  .use(authMiddleware)
  /**
   * [GET] /aimodel
   * Get all AI models
   */
  .get('/', async (c) => {
    const aiModelList = await listAiModels();

    return c.json(toAiModelListResponse(aiModelList));
  });
