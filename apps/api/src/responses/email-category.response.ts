import type { EmailCategory } from '@repo/database';

export interface EmailCategoryDto {
  id: string;
  accountId: string;
  name: string;
  description: string;
  color: string;
  autoDraft: boolean;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
}

export interface EmailCategoryResponse {
  category: EmailCategoryDto;
}

export interface EmailCategoryListResponse {
  categories: EmailCategoryDto[];
}

function toEmailCategoryDto(category: EmailCategory): EmailCategoryDto {
  return {
    id: category.id,
    accountId: category.accountId,
    name: category.name,
    description: category.description,
    color: category.color,
    autoDraft: category.autoDraft,
    createdAt: category.createdAt,
    updatedAt: category.updatedAt,
    deletedAt: category.deletedAt,
  };
}

export function toEmailCategoryResponse(category: EmailCategory): EmailCategoryResponse {
  return { category: toEmailCategoryDto(category) };
}

export function toEmailCategoryListResponse(
  categories: EmailCategory[],
): EmailCategoryListResponse {
  return { categories: categories.map(toEmailCategoryDto) };
}
