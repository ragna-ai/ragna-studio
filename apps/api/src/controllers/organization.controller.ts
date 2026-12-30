import { Hono } from 'hono';
import { StatusCodes } from 'http-status-codes';
import { authMiddleware } from '../middlewares/authMiddleware';
import {
  toOrganizationMemberListResponse,
  toOrganizationResponse,
  toOrganizationUsageResponse,
  toRestoredOrganizationMemberResponse,
  toRestrictedWorkspaceListResponse,
} from '../responses/organization.response';
import {
  deleteOrganizationForUser,
  getOrganizationForUser,
  getUsageByMemberForUser,
  listMembersForUser,
  leaveOrganization,
  listRestrictedWorkspacesForUser,
  removeMemberForUser,
  restoreMemberForUser,
  restoreOrganizationForUser,
  transferOwnershipForUser,
} from '../services/organization.service';
import { validMemberIdParam, validTransferOwnershipBody } from '../validation';

/** The caller's organization is their single membership, so no workspaceGuard. */
export const organizationController = new Hono()
  .basePath('/organization')
  .use(authMiddleware)
  .get('/', async (c) => {
    const user = c.get('user');
    const organization = await getOrganizationForUser({ userId: user.id });
    return c.json(toOrganizationResponse(organization));
  })
  .get('/members', async (c) => {
    const user = c.get('user');
    const members = await listMembersForUser({ userId: user.id });
    return c.json(toOrganizationMemberListResponse(members));
  })
  /** Owner and admins only. */
  .get('/workspaces', async (c) => {
    const user = c.get('user');
    const workspaces = await listRestrictedWorkspacesForUser({ userId: user.id });
    return c.json(toRestrictedWorkspaceListResponse(workspaces));
  })
  /** Owner only; restorable for 30 days. */
  .delete('/', async (c) => {
    const user = c.get('user');
    await deleteOrganizationForUser({ userId: user.id });
    return c.body(null, StatusCodes.NO_CONTENT);
  })
  .post('/restore', async (c) => {
    const user = c.get('user');
    const organization = await restoreOrganizationForUser({ userId: user.id });
    return c.json(toOrganizationResponse(organization));
  })
  /** Owner and admins only. */
  .get('/usage', async (c) => {
    const user = c.get('user');
    const memberUsages = await getUsageByMemberForUser({ userId: user.id });
    return c.json(toOrganizationUsageResponse(memberUsages));
  })
  /** Owner and admins only; the owner cannot be removed. */
  .delete('/members/:memberId', validMemberIdParam, async (c) => {
    const user = c.get('user');
    const { memberId } = c.req.valid('param');
    await removeMemberForUser({ userId: user.id, organizationMemberId: memberId });
    return c.body(null, StatusCodes.NO_CONTENT);
  })
  .post('/members/:memberId/restore', validMemberIdParam, async (c) => {
    const user = c.get('user');
    const { memberId } = c.req.valid('param');
    const member = await restoreMemberForUser({
      userId: user.id,
      organizationMemberId: memberId,
    });
    return c.json(toRestoredOrganizationMemberResponse(member));
  })
  /** The owner cannot leave. */
  .post('/leave', async (c) => {
    const user = c.get('user');
    await leaveOrganization({ userId: user.id });
    return c.body(null, StatusCodes.NO_CONTENT);
  })
  /** Owner only. */
  .post('/transfer-ownership', validTransferOwnershipBody, async (c) => {
    const user = c.get('user');
    const { memberId } = c.req.valid('json');
    await transferOwnershipForUser({ userId: user.id, organizationMemberId: memberId });
    return c.body(null, StatusCodes.NO_CONTENT);
  });
