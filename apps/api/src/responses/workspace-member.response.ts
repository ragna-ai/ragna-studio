import type { WorkspaceMemberListItem } from '@repo/database';

type WorkspaceMemberDto = WorkspaceMemberListItem;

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

export function toWorkspaceMemberResponse(
  member: WorkspaceMemberListItem,
): WorkspaceMemberResponse {
  return { member: toWorkspaceMemberDto(member) };
}
