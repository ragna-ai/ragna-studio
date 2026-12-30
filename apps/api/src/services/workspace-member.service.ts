import {
  deleteWorkspaceMember,
  filterActiveOrganizationMemberUserIds,
  getWorkspaceMember,
  insertWorkspaceMember,
  listWorkspaceMembers,
  updateWorkspaceMemberRole,
  WORKSPACE_MANAGER_ROLE,
  WORKSPACE_VISIBILITY_ORGANIZATION,
  WORKSPACE_VISIBILITY_PERSONAL,
} from '@repo/database';
import type { Workspace, WorkspaceMemberListItem, WorkspaceRole } from '@repo/database';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '../exceptions';

interface WorkspaceMemberContext {
  workspace: Workspace;
  callerWorkspaceRole: WorkspaceRole;
}

function requireNotPersonal(workspace: Workspace): void {
  if (workspace.visibility === WORKSPACE_VISIBILITY_PERSONAL) {
    throw new BadRequestException('A personal workspace has no members');
  }
}

function requireManager(callerWorkspaceRole: WorkspaceRole): void {
  if (callerWorkspaceRole !== WORKSPACE_MANAGER_ROLE) throw new ForbiddenException();
}

/** Organization workspaces are open to every org member, so only manager rows carry meaning. */
function requireRoleAllowedFor(workspace: Workspace, workspaceRole: WorkspaceRole): void {
  if (
    workspace.visibility === WORKSPACE_VISIBILITY_ORGANIZATION &&
    workspaceRole !== WORKSPACE_MANAGER_ROLE
  ) {
    throw new BadRequestException('Organization workspaces only accept the manager role');
  }
}

async function requireWorkspaceMember({
  workspaceId,
  userId,
}: {
  workspaceId: string;
  userId: string;
}): Promise<WorkspaceMemberListItem> {
  const member = await getWorkspaceMember({ workspaceId, userId });
  if (!member) throw new NotFoundException('Workspace member not found');
  return member;
}

/** [GET] /workspace/:workspaceId/members */
export async function listMembersOfWorkspace({
  workspace,
}: {
  workspace: Workspace;
}): Promise<WorkspaceMemberListItem[]> {
  requireNotPersonal(workspace);
  return listWorkspaceMembers({ workspaceId: workspace.id });
}

/** [POST] /workspace/:workspaceId/members. Workspace managers only. */
export async function addMemberToWorkspace({
  workspace,
  callerWorkspaceRole,
  userId,
  workspaceRole,
}: WorkspaceMemberContext & {
  userId: string;
  workspaceRole: WorkspaceRole;
}): Promise<WorkspaceMemberListItem> {
  requireNotPersonal(workspace);
  requireManager(callerWorkspaceRole);
  requireRoleAllowedFor(workspace, workspaceRole);

  const activeUserIds = await filterActiveOrganizationMemberUserIds({
    organizationId: workspace.organizationId,
    userIds: [userId],
  });
  if (activeUserIds.length === 0) {
    throw new BadRequestException('User is not an active member of this organization');
  }

  const inserted = await insertWorkspaceMember({
    workspaceId: workspace.id,
    userId,
    workspaceRole,
  });
  if (!inserted) throw new ConflictException('User is already a member of this workspace');

  return requireWorkspaceMember({ workspaceId: workspace.id, userId });
}

/** [PATCH] /workspace/:workspaceId/members/:userId. Workspace managers only. */
export async function changeWorkspaceMemberRole({
  workspace,
  callerWorkspaceRole,
  userId,
  workspaceRole,
}: WorkspaceMemberContext & {
  userId: string;
  workspaceRole: WorkspaceRole;
}): Promise<WorkspaceMemberListItem> {
  requireNotPersonal(workspace);
  requireManager(callerWorkspaceRole);
  requireRoleAllowedFor(workspace, workspaceRole);

  const updated = await updateWorkspaceMemberRole({
    workspaceId: workspace.id,
    userId,
    workspaceRole,
  });
  if (!updated) throw new NotFoundException('Workspace member not found');

  return requireWorkspaceMember({ workspaceId: workspace.id, userId });
}

/** [DELETE] /workspace/:workspaceId/members/:userId. Workspace managers, or the member leaving. */
export async function removeWorkspaceMember({
  workspace,
  callerWorkspaceRole,
  callerUserId,
  userId,
}: WorkspaceMemberContext & { callerUserId: string; userId: string }): Promise<void> {
  requireNotPersonal(workspace);
  if (callerUserId !== userId) requireManager(callerWorkspaceRole);

  const deleted = await deleteWorkspaceMember({ workspaceId: workspace.id, userId });
  if (!deleted) throw new NotFoundException('Workspace member not found');
}
