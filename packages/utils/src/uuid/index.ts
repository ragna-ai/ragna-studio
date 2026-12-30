import { v7 as uuidv7 } from 'uuid';
import { z } from 'zod';

export const createPrimaryId = (): string => uuidv7();

export const primaryIdSchema = z.uuidv7();
