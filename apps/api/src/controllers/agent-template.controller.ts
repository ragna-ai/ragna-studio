import { Hono } from 'hono';
import { authMiddleware } from '../middlewares/authMiddleware';
import { toAgentTemplateListResponse } from '../responses/agent-template.response';
import { listAgentTemplatesForUser } from '../services/agent.service';

export const agentTemplateController = new Hono()
  .basePath('/agent-template')
  .use(authMiddleware)
  /**
   * [GET] /agent-template
   * List every agent template with its model display name.
   */
  .get('/', async (c) => {
    const templates = await listAgentTemplatesForUser();

    return c.json(toAgentTemplateListResponse(templates));
  });
