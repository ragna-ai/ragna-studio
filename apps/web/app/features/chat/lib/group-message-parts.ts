import type { ReasoningUIPart, ToolUIPart, UIMessage } from 'ai';
import { isReasoningUIPart, isStaticToolUIPart } from 'ai';

export type GroupMember = ToolUIPart | ReasoningUIPart;

/** Not `tool-group`: that matches ToolUIPart's `tool-${string}` and breaks discrimination. */
export interface ToolGroupItem {
  type: 'toolGroup';
  members: GroupMember[];
}

/** Stays visible, since a collapsed group would hide the question. */
export interface ToolApprovalItem {
  type: 'toolApproval';
  part: ToolUIPart;
}

export type RenderItem =
  | UIMessage['parts'][number]
  | ToolGroupItem
  | ToolApprovalItem;

/** Only text and file parts end a run. */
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
