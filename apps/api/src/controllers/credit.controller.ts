import { Hono } from 'hono';
import { authMiddleware } from '../middlewares/authMiddleware';
import { toCreditBalanceResponse, toCreditUsageListResponse } from '../responses/credit.response';
import { getCreditBalanceForUser, listCreditUsageForUser } from '../services/credit.service';
import { validPaginationQuery } from '../validation';

/** Credits belong to the account, so no `workspaceGuard`. */
export const creditController = new Hono()
  .basePath('/credit')
  .use(authMiddleware)
  .get('/balance', async (c) => {
    const user = c.get('user');

    const balance = await getCreditBalanceForUser({ userId: user.id });

    return c.json(toCreditBalanceResponse(balance));
  })
  .get('/usage', validPaginationQuery, async (c) => {
    const user = c.get('user');
    const query = c.req.valid('query');

    const usagePage = await listCreditUsageForUser({
      userId: user.id,
      page: query.page,
      limit: query.limit,
      sort: query.sort,
    });

    return c.json(toCreditUsageListResponse(usagePage));
  });
