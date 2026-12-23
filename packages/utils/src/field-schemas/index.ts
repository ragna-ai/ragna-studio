import * as z from 'zod';

export const USER_NAME_MAX_LENGTH = 100;
export const ORGANIZATION_NAME_MAX_LENGTH = 100;

export const userNameSchema = z.string().trim().min(1).max(USER_NAME_MAX_LENGTH);
export const organizationNameSchema = z.string().trim().min(1).max(ORGANIZATION_NAME_MAX_LENGTH);
