import { getMemoryByAgentId, upsertMemory } from '@repo/database';
import * as z from 'zod';
import type { ToolDefinition, ToolFailure, ToolOutput } from './tool-definition';

// Flat object, not a union: Anthropic's input_schema needs a top-level "type": "object".
const memoryInputSchema = z.object({
  action: z
    .enum(['append', 'replace'])
    .describe(
      '`append` adds a new fact to the end of the memory document. `replace` swaps existing text (use an empty `new` to delete a fact).',
    ),
  text: z
    .string()
    .optional()
    .describe(
      'For `append`: a durable fact about the user or their work, worth remembering in future conversations. Do not save transient or trivial details.',
    ),
  old: z
    .string()
    .optional()
    .describe(
      'For `replace`: the exact existing text to find. Quote enough surrounding context that it matches exactly one place in the document.',
    ),
  new: z
    .string()
    .optional()
    .describe('For `replace`: the replacement text. Leave empty to delete the matched text.'),
});

const memoryOutputSchema = z.strictObject({ ok: z.literal(true) });

type MemoryInput = z.infer<typeof memoryInputSchema>;
type MemoryFailureStatus = 'invalid_input' | 'not_found' | 'ambiguous';
type MemoryFailure = ToolFailure<MemoryFailureStatus>;
type MemoryOutput = ToolOutput<typeof memoryOutputSchema, MemoryFailureStatus>;
type Edit = { content: string } | MemoryFailure;

export interface MemoryToolOptions {
  agentId: string;
}

export const memoryToolDefinition = ({
  agentId,
}: MemoryToolOptions): ToolDefinition<
  typeof memoryInputSchema,
  typeof memoryOutputSchema,
  MemoryFailureStatus
> => ({
  name: 'memory',
  description:
    'Use this tool to save or update durable, long-term facts about the user or their work in your persistent memory. The whole document is shown to you again at the start of every future conversation. `append` adds a new fact; `replace` edits or removes one you saved earlier.',
  inputSchema: memoryInputSchema,
  outputSchema: memoryOutputSchema,
  access: 'write',
  execute: (input) => applyMemoryEdit(agentId, input),
});

// Safe because tool calls within a turn run sequentially.
async function applyMemoryEdit(agentId: string, input: MemoryInput): Promise<MemoryOutput> {
  const memory = await getMemoryByAgentId({ agentId });
  const content = memory?.content ?? '';

  let edit: Edit;

  if (input.action === 'append') {
    if (!input.text) {
      return { status: 'invalid_input', message: '`append` requires `text`.' };
    }
    edit = appendText(content, input.text);
  } else {
    if (!input.old) {
      return { status: 'invalid_input', message: '`replace` requires `old`.' };
    }
    edit = replaceText(content, input.old, input.new ?? '');
  }

  if ('status' in edit) {
    return edit;
  }

  await upsertMemory({ agentId, content: edit.content });

  return { ok: true };
}

function appendText(content: string, text: string): Edit {
  return { content: content.length === 0 ? text : `${content}\n\n${text}` };
}

// A unique match forces the model to quote unambiguous context.
function replaceText(content: string, oldText: string, newText: string): Edit {
  const occurrences = countOccurrences(content, oldText);

  if (occurrences === 0) {
    return { status: 'not_found', message: 'Text not found in memory document.' };
  }

  if (occurrences > 1) {
    return {
      status: 'ambiguous',
      message: `Text appears ${occurrences} times in memory document. Include more surrounding context so it matches only one place.`,
    };
  }

  return { content: content.replace(oldText, newText) };
}

function countOccurrences(content: string, needle: string): number {
  let count = 0;
  let index = content.indexOf(needle);

  while (index !== -1) {
    count += 1;
    index = content.indexOf(needle, index + needle.length);
  }

  return count;
}
