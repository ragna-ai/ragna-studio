import type { Executor } from './types';

export const executeTrigger: Executor = async (_node, ctx) => ({ output: ctx.input });
