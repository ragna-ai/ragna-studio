import { describe, expect, it } from 'vitest';
import {
  chatInputActionFor,
  IGNORE_STOP_CLICKS_FOR_MS,
} from '~/features/chat/lib/chat-input-action';
import type { ChatInputBusyState } from '~/features/chat/lib/chat-input-action';

const idle: ChatInputBusyState = { isBusy: false, msSinceBusy: Infinity };
const running: ChatInputBusyState = { isBusy: true, msSinceBusy: 5_000 };

describe('chatInputActionFor', () => {
  it('sends on Enter when not busy', () => {
    expect(chatInputActionFor({ kind: 'enter' }, idle)).toBe('send');
  });

  it('never stops on Enter, however long the reply has run', () => {
    expect(chatInputActionFor({ kind: 'enter' }, running)).toBe('ignore');
    expect(
      chatInputActionFor({ kind: 'enter' }, { isBusy: true, msSinceBusy: 0 }),
    ).toBe('ignore');
  });

  it('stops on Escape while busy and ignores it otherwise', () => {
    expect(chatInputActionFor({ kind: 'escape' }, running)).toBe('stop');
    expect(chatInputActionFor({ kind: 'escape' }, idle)).toBe('ignore');
  });

  it('sends on a button click when not busy, even a double click', () => {
    expect(chatInputActionFor({ kind: 'button', clickCount: 1 }, idle)).toBe(
      'send',
    );
    expect(chatInputActionFor({ kind: 'button', clickCount: 2 }, idle)).toBe(
      'send',
    );
  });

  it('stops on a deliberate button click while busy', () => {
    expect(chatInputActionFor({ kind: 'button', clickCount: 1 }, running)).toBe(
      'stop',
    );
    expect(chatInputActionFor({ kind: 'button', clickCount: 0 }, running)).toBe(
      'stop',
    );
  });

  it('ignores the second click of a double click while busy', () => {
    expect(chatInputActionFor({ kind: 'button', clickCount: 2 }, running)).toBe(
      'ignore',
    );
  });

  it('ignores a stop click right after the reply started', () => {
    const justBelow = {
      isBusy: true,
      msSinceBusy: IGNORE_STOP_CLICKS_FOR_MS - 1,
    };
    const atGrace = { isBusy: true, msSinceBusy: IGNORE_STOP_CLICKS_FOR_MS };

    expect(
      chatInputActionFor({ kind: 'button', clickCount: 1 }, justBelow),
    ).toBe('ignore');
    expect(chatInputActionFor({ kind: 'button', clickCount: 1 }, atGrace)).toBe(
      'stop',
    );
  });

  it('uses a 300ms grace period', () => {
    expect(IGNORE_STOP_CLICKS_FOR_MS).toBe(300);
  });
});
