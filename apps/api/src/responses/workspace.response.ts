import type {
  Workspace,
  WorkspaceAccess,
  WorkspaceRole,
  WorkspaceVisibility,
} from '@repo/database';

interface WorkspaceDto {
  id: string;
  organizationId: string;
  name: string;
  visibility: WorkspaceVisibility;
  createdAt: Date;
  updatedAt: Date;
}

interface AccessibleWorkspaceDto {
  id: string;
  organizationId: string;
  name: string;
  visibility: WorkspaceVisibility;
  workspaceRole: WorkspaceRole;
  createdAt: Date;
  updatedAt: Date;
}

function toWorkspaceDto(workspace: Workspace): WorkspaceDto {
  return {
    id: workspace.id,
    organizationId: workspace.organizationId,
    name: workspace.name,
    visibility: workspace.visibility,
    createdAt: workspace.createdAt,
    updatedAt: workspace.updatedAt,
  };
}

function toAccessibleWorkspaceDto({
  workspace,
  workspaceRole,
}: WorkspaceAccess): AccessibleWorkspaceDto {
  return {
    id: workspace.id,
    organizationId: workspace.organizationId,
    name: workspace.name,
    visibility: workspace.visibility,
    workspaceRole,
    createdAt: workspace.createdAt,
    updatedAt: workspace.updatedAt,
  };
}

export interface WorkspaceResponse {
  workspace: WorkspaceDto;
}

export interface WorkspaceListResponse {
  workspaces: AccessibleWorkspaceDto[];
}

export function toWorkspaceResponse(workspace: Workspace): WorkspaceResponse {
  return { workspace: toWorkspaceDto(workspace) };
}

export function toWorkspaceListResponse(accessList: WorkspaceAccess[]): WorkspaceListResponse {
  return { workspaces: accessList.map(toAccessibleWorkspaceDto) };
}
