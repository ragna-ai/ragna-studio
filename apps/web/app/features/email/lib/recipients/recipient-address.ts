import * as z from 'zod';

const recipientAddressSchema = z.email();

/** A quoted part counts as one unit, so the separators inside it don't split. */
const RECIPIENT_ENTRY_PATTERN = /(?:"(?:\\.|[^"\\])*"|"[^]*$|[^",;\r\n])+/g;

/** `Name <address>`, the way mail apps copy a recipient. */
const NAMED_RECIPIENT_PATTERN = /^(?:"(?:\\.|[^"\\])*"|[^"<>]*)\s*<([^<>]*)>$/;

export interface RecipientCommit {
  /** The given array itself when nothing was added. */
  recipients: string[];
  rest: string;
}

export interface RecipientPaste {
  text: string;
  selectionStart: number;
  selectionEnd: number;
  pasted: string;
}

/** Surrounding spaces are ignored. */
export function isRecipientAddress(value: string): boolean {
  return recipientAddressSchema.safeParse(value.trim()).success;
}

export function splitRecipientText(text: string): string[] {
  const entries = text.match(RECIPIENT_ENTRY_PATTERN) ?? [];
  return entries.map((entry) => entry.trim()).filter(Boolean);
}

function addressOf(entry: string): string {
  const named = NAMED_RECIPIENT_PATTERN.exec(entry);
  return (named?.[1] ?? entry).trim();
}

/** Adds each address only once. */
export function commitRecipientText(
  recipients: string[],
  text: string,
): RecipientCommit {
  const known = new Set(recipients.map((address) => address.toLowerCase()));
  const added: string[] = [];
  const invalid: string[] = [];

  for (const entry of splitRecipientText(text)) {
    const address = addressOf(entry);
    if (!isRecipientAddress(address)) {
      invalid.push(entry);
    } else if (!known.has(address.toLowerCase())) {
      known.add(address.toLowerCase());
      added.push(address);
    }
  }

  return {
    recipients: added.length > 0 ? recipients.concat(added) : recipients,
    rest: invalid.join(', '),
  };
}

/** Null leaves the paste alone. */
export function pastedRecipientList({
  text,
  selectionStart,
  selectionEnd,
  pasted,
}: RecipientPaste): string | null {
  const entries = splitRecipientText(pasted);
  const isList =
    entries.length > 1 &&
    entries.some((entry) => isRecipientAddress(addressOf(entry)));
  if (!isList) return null;

  const before = text.slice(0, selectionStart);
  const separator = isRecipientAddress(addressOf(before.trim())) ? ', ' : '';
  return `${before}${separator}${pasted}${text.slice(selectionEnd)}`;
}
