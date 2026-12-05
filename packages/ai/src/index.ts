// packages/ai/src/index.ts

export {
  convertToModelMessages,
  createUIMessageStream,
  createUIMessageStreamResponse,
  generateImage,
  // generateObject, // generateObject is deprecated in favor of generateText with a structured output schema
  generateText,
  hasToolCall,
  isToolUIPart,
  Output,
  safeValidateUIMessages,
  smoothStream,
  stepCountIs,
  streamText,
  tool,
  toUIMessageStream,
} from 'ai';
export type { ModelMessage, SystemModelMessage, ToolSet } from 'ai';
// Consumers defining their own AI SDK tools (e.g. workflow executors) need
// the same zod this package's own tool schemas use, without a direct zod
// dependency of their own.
export * as z from 'zod';
export * from './agent-file-read';
export * from './client';
export * from './services';
export * from './tools';
export * from './types';
export * from './untrusted-content';
