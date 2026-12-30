import { isRecipientAddress } from '~/features/email/lib/recipients/recipient-address';

export type AutoDraftSenderProblem = 'invalid' | 'duplicate';

export function findAutoDraftSenderProblem(
  address: string,
  listed: readonly string[],
): AutoDraftSenderProblem | null {
  if (!isRecipientAddress(address)) return 'invalid';

  const wanted = address.trim().toLowerCase();
  const isListed = listed.some(
    (entry) => entry.trim().toLowerCase() === wanted,
  );
  return isListed ? 'duplicate' : null;
}
