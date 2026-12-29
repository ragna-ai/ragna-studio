import type { ReasoningUIPart, ToolUIPart, UIMessage } from 'ai';
import { isReasoningUIPart, isStaticToolUIPart } from 'ai';

export type GroupMember = ToolUIPart | ReasoningUIPart;

/**
 * Sentinel type slotted into the same v-if/v-else-if chain as real parts;
 * deliberately not `tool-group` since that literal also matches ToolUIPart's
 * `` `tool-${string}` `` type and would defeat discrimination.
 */
export interface ToolGroupItem {
  type: 'toolGroup';
  members: GroupMember[];
}

/** A tool call that asks the user first stays visible; a collapsed group would hide it. */
export interface ToolApprovalItem {
  type: 'toolApproval';
  part: ToolUIPart;
}

export type RenderItem =
  | UIMessage['parts'][number]
  | ToolGroupItem
  | ToolApprovalItem;

/** Folds tool calls and reasoning into one group; only text/file parts end a run. */
export function groupMessageParts(parts: UIMessage['parts']): RenderItem[] {
  const items: RenderItem[] = [];
  for (const part of parts) {
    if (part.type === 'step-start') continue;

    if (isStaticToolUIPart(part) && part.approval !== undefined) {
      items.push({ type: 'toolApproval', part });
      continue;
    }

    if (isStaticToolUIPart(part) || isReasoningUIPart(part)) {
      const last = items.at(-1);
      if (last?.type === 'toolGroup') {
        last.members.push(part);
        continue;
      }
      items.push({ type: 'toolGroup', members: [part] });
      continue;
    }

    items.push(part);
  }
  return items;
}
