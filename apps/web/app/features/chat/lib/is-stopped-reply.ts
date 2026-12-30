import {
  isReasoningUIPart,
  isTextUIPart,
  isToolUIPart,
  type UIMessage,
} from 'ai';
import { z } from 'zod';

const stoppedMetadataSchema = z.object({ endedBy: z.literal('stop') });

export function isSavedStoppedReply(message: UIMessage): boolean {
  return stoppedMetadataSchema.safeParse(message.metadata).success;
}

export function hasVisibleContent(message: UIMessage): boolean {
  return message.parts.some(
    (part) =>
      (isTextUIPart(part) && part.text.trim() !== '') ||
      isReasoningUIPart(part) ||
      isToolUIPart(part),
  );
}
