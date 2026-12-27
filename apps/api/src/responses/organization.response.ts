import type {
  CurrentOrganization,
  MemberUsage,
  OrganizationMemberDetails,
  RestrictedWorkspace,
} from '../services/organization.service';

export interface OrganizationDto {
  id: string;
  name: string;
  role: string;
  deletedAt: string | null;
}

export interface OrganizationMemberUserDto {
  name: string;
  email: string;
  image: string | null;
  deletedAt: string | null;
}

export interface OrganizationMemberDto {
  id: string;
  userId: string;
  role: string;
  createdAt: string;
  user: OrganizationMemberUserDto;
}

export interface MemberUsageDto {
  userId: string | null;
  name: string | null;
  eventCount: number;
  credits: number;
}

export interface RestrictedWorkspaceDto {
  id: string;
  name: string;
  memberCount: number;
  isWorkspaceMember: boolean;
  createdAt: Date;
}

/** Sent without an envelope key. */
export type OrganizationResponse = OrganizationDto;

export interface RestoredOrganizationResponse {
  organization: OrganizationDto;
}

export interface OrganizationMemberListResponse {
  members: OrganizationMemberDto[];
}

export interface RestoredOrganizationMemberResponse {
  member: OrganizationMemberDto;
}

export interface OrganizationUsageResponse {
  members: MemberUsageDto[];
}

export interface RestrictedWorkspaceListResponse {
  workspaces: RestrictedWorkspaceDto[];
}

function toOrganizationDto(organization: CurrentOrganization): OrganizationDto {
  return {
    id: organization.id,
    name: organization.name,
    role: organization.role,
    deletedAt: organization.deletedAt,
  };
}

function toOrganizationMemberDto(member: OrganizationMemberDetails): OrganizationMemberDto {
  return {
    id: member.id,
    userId: member.userId,
    role: member.role,
    createdAt: member.createdAt,
    user: {
      name: member.user.name,
      email: member.user.email,
      image: member.user.image,
      deletedAt: member.user.deletedAt,
    },
  };
}

function toMemberUsageDto(usage: MemberUsage): MemberUsageDto {
  return {
    userId: usage.userId,
    name: usage.name,
    eventCount: usage.eventCount,
    credits: usage.credits,
  };
}

function toRestrictedWorkspaceDto(workspace: RestrictedWorkspace): RestrictedWorkspaceDto {
  return {
    id: workspace.id,
    name: workspace.name,
    memberCount: workspace.memberCount,
    isWorkspaceMember: workspace.isWorkspaceMember,
    createdAt: workspace.createdAt,
  };
}

export function toOrganizationResponse(organization: CurrentOrganization): OrganizationResponse {
  return toOrganizationDto(organization);
}

export function toRestoredOrganizationResponse(
  organization: CurrentOrganization,
): RestoredOrganizationResponse {
  return { organization: toOrganizationDto(organization) };
}

export function toOrganizationMemberListResponse(
  members: OrganizationMemberDetails[],
): OrganizationMemberListResponse {
  return { members: members.map(toOrganizationMemberDto) };
}

export function toRestoredOrganizationMemberResponse(
  member: OrganizationMemberDetails,
): RestoredOrganizationMemberResponse {
  return { member: toOrganizationMemberDto(member) };
}

export function toOrganizationUsageResponse(usages: MemberUsage[]): OrganizationUsageResponse {
  return { members: usages.map(toMemberUsageDto) };
}

export function toRestrictedWorkspaceListResponse(
  workspaces: RestrictedWorkspace[],
): RestrictedWorkspaceListResponse {
  return { workspaces: workspaces.map(toRestrictedWorkspaceDto) };
}
