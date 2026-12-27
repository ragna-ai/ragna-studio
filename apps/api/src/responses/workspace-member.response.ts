import type { WorkspaceMemberListItem, WorkspaceRole } from '@repo/database';

export interface WorkspaceMemberDto {
  userId: string;
  workspaceRole: WorkspaceRole;
  createdAt: Date;
  name: string;
  email: string;
  image: string | null;
}

export interface WorkspaceMemberListResponse {
  members: WorkspaceMemberDto[];
}

export interface WorkspaceMemberResponse {
  member: WorkspaceMemberDto;
}

function toWorkspaceMemberDto(member: WorkspaceMemberListItem): WorkspaceMemberDto {
  return {
    userId: member.userId,
    workspaceRole: member.workspaceRole,
    createdAt: member.createdAt,
    name: member.name,
    email: member.email,
    image: member.image,
  };
}

export function toWorkspaceMemberListResponse(
  members: WorkspaceMemberListItem[],
): WorkspaceMemberListResponse {
  return { members: members.map(toWorkspaceMemberDto) };
}

export function toWorkspaceMemberResponse(
  member: WorkspaceMemberListItem,
): WorkspaceMemberResponse {
  return { member: toWorkspaceMemberDto(member) };
}
