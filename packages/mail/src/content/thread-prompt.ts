// Plain input shape, so callers don't couple this package to the DB schema.

import type { MailAddress } from '../provider/mail-provider';
import { formatMailAddress } from './mail-address-display';
import { stripQuotedReply } from './quoted-reply';

export interface ThreadPromptMessageInput {
  from: MailAddress;
  date: Date;
  subject: string | null;
  text: string;
}

export interface ThreadPromptOptions {
  /** A proxy for tokens; the caller picks the ratio. */
  maxCharacters: number;
}

const DEFAULT_OPTIONS: ThreadPromptOptions = { maxCharacters: Number.POSITIVE_INFINITY };

/** The newest message alone exceeds the budget. */
export class MessageExceedsPromptBudgetError extends Error {
  constructor(characters: number, maxCharacters: number) {
    super(
      `Message body is ${characters} characters, exceeds the ${maxCharacters} character prompt budget`,
    );
    this.name = 'MessageExceedsPromptBudgetError';
  }
}

export function formatThreadForPrompt(
  messages: ThreadPromptMessageInput[],
  options: ThreadPromptOptions = DEFAULT_OPTIONS,
): string {
  const blocks = messages.map(formatMessageBlock);
  const kept = keepWithinBudget(blocks, options.maxCharacters);
  const droppedCount = blocks.length - kept.length;
  const notice = droppedCount > 0 ? formatDroppedNotice(droppedCount) : '';

  return notice + kept.join('\n\n---\n\n');
}

// Keeps a contiguous, most recent suffix. Throws when the newest message alone doesn't fit.
function keepWithinBudget(blocks: string[], maxCharacters: number): string[] {
  const kept: string[] = [];
  let usedCharacters = 0;

  for (let i = blocks.length - 1; i >= 0; i--) {
    const block = blocks[i];

    if (kept.length === 0) {
      if (block.length > maxCharacters) {
        throw new MessageExceedsPromptBudgetError(block.length, maxCharacters);
      }
      kept.unshift(block);
      usedCharacters += block.length;
      continue;
    }

    if (usedCharacters + block.length <= maxCharacters) {
      kept.unshift(block);
      usedCharacters += block.length;
      continue;
    }

    break;
  }

  return kept;
}

function formatMessageBlock(message: ThreadPromptMessageInput): string {
  const subjectLine = message.subject ? `Subject: ${message.subject}\n` : '';
  const body = stripQuotedReply(message.text).trim();

  return `From: ${formatMailAddress(message.from)}\nDate: ${message.date.toISOString()}\n${subjectLine}\n${body}`;
}

function formatDroppedNotice(count: number): string {
  return `[${count} earlier message${count === 1 ? '' : 's'} omitted for length]\n\n`;
}
