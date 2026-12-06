import type { UIMessage } from 'ai';
import { describe, expect, it } from 'vitest';
import { groupMessageParts } from '~/features/chat/lib/group-message-parts';

type Part = UIMessage['parts'][number];

const emptyReasoning: Part = { type: 'reasoning', text: '', state: 'done' };
const text: Part = { type: 'text', text: 'Hello' };

function tool(approval?: { id: string }): Part {
  return {
    type: 'tool-search',
    toolCallId: 'call-1',
    state: 'output-available',
    input: {},
    output: {},
    approval,
  } as Part;
}

describe('groupMessageParts', () => {
  it('keeps finished empty reasoning as its own group without tools', () => {
    const items = groupMessageParts([emptyReasoning, text]);

    expect(items).toEqual([
      { type: 'toolGroup', members: [emptyReasoning] },
      text,
    ]);
  });

  it('keeps empty reasoning between tool calls in the tool run', () => {
    const first = tool();
    const second = tool();

    const items = groupMessageParts([first, emptyReasoning, second]);

    expect(items).toEqual([
      { type: 'toolGroup', members: [first, emptyReasoning, second] },
    ]);
  });

  it('ends a run at a text part', () => {
    const items = groupMessageParts([emptyReasoning, text, emptyReasoning]);

    expect(items.map((item) => item.type)).toEqual([
      'toolGroup',
      'text',
      'toolGroup',
    ]);
  });

  it('skips step-start parts without ending a run', () => {
    const items = groupMessageParts([
      emptyReasoning,
      { type: 'step-start' },
      tool(),
    ]);

    expect(items).toHaveLength(1);
  });

  it('keeps approval tool calls separate', () => {
    const approval = tool({ id: 'a1' });

    const items = groupMessageParts([emptyReasoning, approval, tool()]);

    expect(items.map((item) => item.type)).toEqual([
      'toolGroup',
      'toolApproval',
      'toolGroup',
    ]);
  });
});
