import { toast } from '~/lib/toast';

export interface ConflictMessage {
  /** Identifies the autosave. */
  autosaveId: string;
  /** Autosaves of one record share one message. */
  recordId: string;
  title: string;
  itemName: string | undefined;
  actionLabel: string;
  open: () => void;
  /** The user closed the message. */
  giveUp: () => void;
}

/** By record id: the autosaves each open message stands for. */
const messages = new Map<string, Map<string, () => void>>();

/** Shows that a record the user left was not saved. Returns how to remove this autosave from it. */
export function showConflictMessage({
  autosaveId,
  recordId,
  title,
  itemName,
  actionLabel,
  open,
  giveUp,
}: ConflictMessage): () => void {
  const toastId = `edit-conflict:${recordId}`;
  const autosaves = messages.get(recordId) ?? new Map<string, () => void>();
  messages.set(recordId, autosaves.set(autosaveId, giveUp));
  toast.warning(title, {
    id: toastId,
    description: itemName,
    action: {
      label: actionLabel,
      // Stays until the opened form takes the text over, so it can't get lost on the way.
      onClick: (event) => {
        event.preventDefault();
        open();
      },
    },
    onDismiss: () => [...autosaves.values()].forEach((drop) => drop()),
  });
  return () => {
    autosaves.delete(autosaveId);
    if (autosaves.size === 0) {
      messages.delete(recordId);
      toast.dismiss(toastId);
    }
  };
}
