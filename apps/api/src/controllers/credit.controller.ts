import { Hono } from 'hono';
import { authMiddleware } from '../middlewares/authMiddleware';
import { toCreditBalanceResponse, toCreditUsageListResponse } from '../responses/credit.response';
import { getCreditBalanceForUser, listCreditUsageForUser } from '../services/credit.service';
import { validPaginationQuery } from '../validation';

/**
 * Credits belong to the account, not to a workspace, so these are
 * user-global routes: `authMiddleware` only, no
 * `workspaceGuard`.
 */
export const creditController = new Hono()
  .basePath('/credit')
  .use(authMiddleware)
  /**
   * [GET] /credit/balance
   */
  .get('/balance', async (c) => {
    const user = c.get('user');

    const balance = await getCreditBalanceForUser({ userId: user.id });

    return c.json(toCreditBalanceResponse(balance));
  })
  /**
   * [GET] /credit/usage
   * Paginated history of what the user's account has spent credits on.
   */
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
