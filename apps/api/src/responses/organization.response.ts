import type {
  OrganizationMemberResponse,
  OrganizationResponse,
} from '../services/organization.service';

// The same bodies as the GET routes, whose interfaces still live in the service.
type OrganizationDto = OrganizationResponse;
type OrganizationMemberDto = OrganizationMemberResponse;

export interface RestoredOrganizationResponse {
  organization: OrganizationDto;
}

export interface RestoredOrganizationMemberResponse {
  member: OrganizationMemberDto;
}

function toOrganizationDto(organization: OrganizationResponse): OrganizationDto {
  return {
    id: organization.id,
    name: organization.name,
    role: organization.role,
    deletedAt: organization.deletedAt,
  };
}

function toOrganizationMemberDto(member: OrganizationMemberResponse): OrganizationMemberDto {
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

export function toRestoredOrganizationResponse(
  organization: OrganizationResponse,
): RestoredOrganizationResponse {
  return { organization: toOrganizationDto(organization) };
}

export function toRestoredOrganizationMemberResponse(
  member: OrganizationMemberResponse,
): RestoredOrganizationMemberResponse {
  return { member: toOrganizationMemberDto(member) };
}
