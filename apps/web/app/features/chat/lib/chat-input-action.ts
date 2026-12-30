/** A stop click this soon after the reply started is a leftover of the send click. */
export const IGNORE_STOP_CLICKS_FOR_MS = 300;

export type ChatInputTrigger =
  | { kind: 'enter' }
  | { kind: 'escape' }
  | { kind: 'button'; clickCount: number };

export interface ChatInputBusyState {
  isBusy: boolean;
  msSinceBusy: number;
}

export type ChatInputAction = 'send' | 'stop' | 'ignore';

export function chatInputActionFor(
  trigger: ChatInputTrigger,
  { isBusy, msSinceBusy }: ChatInputBusyState,
): ChatInputAction {
  switch (trigger.kind) {
    case 'enter':
      return isBusy ? 'ignore' : 'send';
    case 'escape':
      return isBusy ? 'stop' : 'ignore';
    case 'button':
      if (!isBusy) return 'send';
      if (trigger.clickCount > 1) return 'ignore';
      return msSinceBusy < IGNORE_STOP_CLICKS_FOR_MS ? 'ignore' : 'stop';
  }
}
