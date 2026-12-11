import type { UIMessage } from 'ai';
import { describe, expect, test } from 'vitest';
import {
  hasVisibleContent,
  isSavedStoppedReply,
} from '../app/features/chat/lib/is-stopped-reply';

function assistantMessage(
  parts: UIMessage['parts'],
  metadata?: unknown,
): UIMessage {
  return { id: 'm1', role: 'assistant', parts, metadata };
}

describe('isSavedStoppedReply', () => {
  test('is false without metadata', () => {
    expect(isSavedStoppedReply(assistantMessage([]))).toBe(false);
  });

  test('is false for other metadata', () => {
    expect(isSavedStoppedReply(assistantMessage([], { model: 'x' }))).toBe(
      false,
    );
  });

  test('is true when the reply ended by stop', () => {
    expect(isSavedStoppedReply(assistantMessage([], { endedBy: 'stop' }))).toBe(
      true,
    );
  });

  test('is false for a wrong endedBy type', () => {
    expect(isSavedStoppedReply(assistantMessage([], { endedBy: 1 }))).toBe(
      false,
    );
  });
});

describe('hasVisibleContent', () => {
  test('is false without parts or with only blank text', () => {
    expect(hasVisibleContent(assistantMessage([]))).toBe(false);
    expect(
      hasVisibleContent(assistantMessage([{ type: 'text', text: '  ' }])),
    ).toBe(false);
    expect(hasVisibleContent(assistantMessage([{ type: 'step-start' }]))).toBe(
      false,
    );
  });

  test('is true for text, reasoning and tool parts', () => {
    expect(
      hasVisibleContent(assistantMessage([{ type: 'text', text: 'hi' }])),
    ).toBe(true);
    expect(
      hasVisibleContent(assistantMessage([{ type: 'reasoning', text: '' }])),
    ).toBe(true);
    expect(
      hasVisibleContent(
        assistantMessage([
          {
            type: 'tool-search',
            toolCallId: 't1',
            state: 'input-available',
            input: {},
          },
        ]),
      ),
    ).toBe(true);
  });
});
