// Shared "Name <email>" rendering.

import type { MailAddress } from '../provider/mail-provider';

export function formatMailAddress(address: MailAddress): string {
  return address.name ? `${address.name} <${address.address}>` : address.address;
}
