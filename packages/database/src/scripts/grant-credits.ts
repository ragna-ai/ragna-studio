// Manual grant, the only way credits enter the system.

import { randomUUID } from 'node:crypto';
import { db } from '../db';
import {
  getOrCreateCreditAccountByOrganizationId,
  grantCredits,
} from '../repositories/credit.repo';
import { getOrganizationIdByUserId } from '../repositories/organization.repo';
import { getUserByEmail } from '../repositories/user.repo';

// Parsed by hand: floats would lose or gain micro-credits.
function parseCreditsToMicroCredits(input: string): bigint {
  const match = /^(-?)(\d+)(?:\.(\d{1,6}))?$/.exec(input.trim());
  if (!match) {
    throw new Error(`Invalid credits amount: "${input}". Expected a number like "100" or "31.5".`);
  }

  const [, sign, whole, fraction = ''] = match;
  const microCredits = BigInt(whole) * 1_000_000n + BigInt(fraction.padEnd(6, '0'));
  return sign === '-' ? -microCredits : microCredits;
}

function formatMicroCredits(microCredits: bigint): string {
  const sign = microCredits < 0n ? '-' : '';
  const abs = microCredits < 0n ? -microCredits : microCredits;
  const whole = abs / 1_000_000n;
  const fraction = (abs % 1_000_000n).toString().padStart(6, '0').replace(/0+$/, '');
  return fraction ? `${sign}${whole}.${fraction}` : `${sign}${whole}`;
}

async function main() {
  const [email, creditsArg, description] = process.argv.slice(2);

  if (!email || !creditsArg) {
    console.error(
      'Usage: pnpm --filter @repo/database credits:grant -- <userEmail> <credits> "<description>"',
    );
    process.exit(1);
  }

  const user = await getUserByEmail({ email });
  if (!user) {
    console.error(`No user found with email "${email}".`);
    process.exit(1);
  }

  const organizationId = await getOrganizationIdByUserId({ userId: user.id });
  if (!organizationId) {
    console.error(`User "${email}" has no organization.`);
    process.exit(1);
  }

  const amountMicroCredits = parseCreditsToMicroCredits(creditsArg);
  const account = await getOrCreateCreditAccountByOrganizationId({ organizationId });

  await grantCredits({
    creditAccountId: account.id,
    amountMicroCredits,
    kind: 'grant',
    description: description ?? null,
    idempotencyKey: `grant:${randomUUID()}`,
  });

  const updatedAccount = await db.query.creditAccount.findFirst({ where: { id: account.id } });
  const balanceMicroCredits = updatedAccount?.balanceMicroCredits ?? account.balanceMicroCredits;

  console.log(
    `Granted ${formatMicroCredits(amountMicroCredits)} credits to ${email}. ` +
      `New balance: ${formatMicroCredits(balanceMicroCredits)} credits.`,
  );
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error('Grant failed:', error);
    process.exit(1);
  });
