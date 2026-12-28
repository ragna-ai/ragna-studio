import { describe, expect, it } from 'vitest';
import { formatAiModelLabel } from '~/features/aimodel/lib/ai-model-label';

describe('formatAiModelLabel', () => {
  it('shows a local model as "Local", followed by its display name', () => {
    expect(
      formatAiModelLabel({ provider: 'local-llm', displayName: 'Qwen 3 8B' }),
    ).toBe('Local - Qwen 3 8B');
  });
});
