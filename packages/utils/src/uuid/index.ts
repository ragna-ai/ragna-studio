import { v7 as uuidv7 } from 'uuid';
import { z } from 'zod';

export const createPrimaryId = (): string => uuidv7();

/** Validates ids made by `createPrimaryId`. */
export const primaryIdSchema = z.uuidv7();
