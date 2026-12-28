import { describe, expect, it } from 'vitest';
import { formatAiModelLabel } from '~/features/aimodel/lib/ai-model-label';

describe('formatAiModelLabel', () => {
  it('shows a `local-llm` model as "OAI-Compatible", followed by its display name', () => {
    expect(
      formatAiModelLabel({ provider: 'local-llm', displayName: 'Qwen 3 8B' }),
    ).toBe('OAI-Compatible - Qwen 3 8B');
  });

  it('shortens other providers to their first word', () => {
    expect(
      formatAiModelLabel({
        provider: 'google-genai',
        displayName: 'Gemini 3 Pro',
      }),
    ).toBe('Google - Gemini 3 Pro');
  });
});
