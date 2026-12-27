import type { AgentTemplateListItem } from '@repo/database';

export interface AgentTemplateDto {
  id: string;
  name: string;
  description: string | null;
  aiModel: { displayName: string };
}

function toAgentTemplateDto(template: AgentTemplateListItem): AgentTemplateDto {
  return {
    id: template.id,
    name: template.name,
    description: template.description,
    aiModel: { displayName: template.aiModel.displayName },
  };
}

export interface AgentTemplateListResponse {
  templates: AgentTemplateDto[];
}

export function toAgentTemplateListResponse(
  templates: AgentTemplateListItem[],
): AgentTemplateListResponse {
  return { templates: templates.map(toAgentTemplateDto) };
}
