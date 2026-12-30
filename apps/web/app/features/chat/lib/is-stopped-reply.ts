import { isReasoningUIPart, isTextUIPart, isToolUIPart } from 'ai';
import type { UIMessage } from 'ai';
import { z } from 'zod';

const stoppedMetadataSchema = z.object({ endedBy: z.literal('stop') });

/** True when the server saved this message as a reply the user stopped. */
export function isSavedStoppedReply(message: UIMessage): boolean {
  return stoppedMetadataSchema.safeParse(message.metadata).success;
}

/** True when the message shows something: text, reasoning or a tool call. */
export function hasVisibleContent(message: UIMessage): boolean {
  return message.parts.some(
    (part) =>
      (isTextUIPart(part) && part.text.trim() !== '') ||
      isReasoningUIPart(part) ||
      isToolUIPart(part),
  );
}
