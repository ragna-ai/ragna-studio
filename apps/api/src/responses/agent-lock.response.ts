import type { AgentUsage } from '@repo/database';
import type { AgentLock, AgentLockUser, AgentVersionRow } from '../services/agent-lock.service';

export interface AgentLockUserDto {
  id: string;
  name: string;
}

export interface AgentLockApprovalDto {
  approvedBy: AgentLockUserDto | null;
  approvedAt: Date;
}

export interface AgentLockDto {
  versionId: string;
  versionNumber: number;
  lockedBy: AgentLockUserDto | null;
  lockedAt: Date;
  approval: AgentLockApprovalDto | null;
}

export interface AgentVersionDto {
  id: string;
  versionNumber: number;
  lockedAt: Date;
  approvedAt: Date | null;
  revokedAt: Date | null;
  unlockedAt: Date | null;
  lockedBy: AgentLockUserDto | null;
  approvedBy: AgentLockUserDto | null;
  revokedBy: AgentLockUserDto | null;
  unlockedBy: AgentLockUserDto | null;
}

function toAgentLockUserDto(user: AgentLockUser | null): AgentLockUserDto | null {
  return user ? { id: user.id, name: user.name } : null;
}

export function toAgentLockDto(lock: AgentLock | null): AgentLockDto | null {
  if (!lock) return null;

  return {
    versionId: lock.versionId,
    versionNumber: lock.versionNumber,
    lockedBy: toAgentLockUserDto(lock.lockedBy),
    lockedAt: lock.lockedAt,
    approval: lock.approval
      ? {
          approvedBy: toAgentLockUserDto(lock.approval.approvedBy),
          approvedAt: lock.approval.approvedAt,
        }
      : null,
  };
}

function toAgentVersionDto(version: AgentVersionRow): AgentVersionDto {
  return {
    id: version.id,
    versionNumber: version.versionNumber,
    lockedAt: version.lockedAt,
    approvedAt: version.approvedAt,
    revokedAt: version.revokedAt,
    unlockedAt: version.unlockedAt,
    lockedBy: toAgentLockUserDto(version.lockedBy),
    approvedBy: toAgentLockUserDto(version.approvedBy),
    revokedBy: toAgentLockUserDto(version.revokedBy),
    unlockedBy: toAgentLockUserDto(version.unlockedBy),
  };
}

export interface AgentLockResponse {
  lock: AgentLockDto | null;
}

export function toAgentLockResponse(lock: AgentLock | null): AgentLockResponse {
  return { lock: toAgentLockDto(lock) };
}

export interface AgentVersionListResponse {
  versions: AgentVersionDto[];
}

export function toAgentVersionListResponse(versions: AgentVersionRow[]): AgentVersionListResponse {
  return { versions: versions.map(toAgentVersionDto) };
}

export interface AgentUsageResponse {
  workflowCount: number;
  assignedTaskCount: number;
}

export function toAgentUsageResponse(usage: AgentUsage): AgentUsageResponse {
  return { workflowCount: usage.workflowCount, assignedTaskCount: usage.assignedTaskCount };
}
