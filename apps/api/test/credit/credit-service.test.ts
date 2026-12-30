import {
  seedAuthenticatedUser,
  seedCreditAccount,
  seedTokenPricedAiModel,
  truncateAllTables,
} from '@repo/testing';
import { beforeEach, describe, expect, test } from 'bun:test';
import { InternalServerErrorException, OutOfCreditsException } from '../../src/exceptions';
import { assertCanSpend } from '../../src/services/credit.service';

// Tested directly, not through a route.
describe('assertCanSpend', () => {
  beforeEach(async () => {
    await truncateAllTables();
  });

  test('refuses a workspace whose owner has no credit account', async () => {
    const { workspaceId } = await seedAuthenticatedUser();

    await expect(assertCanSpend({ workspaceId })).rejects.toBeInstanceOf(OutOfCreditsException);
    await expect(assertCanSpend({ workspaceId })).rejects.toMatchObject({ status: 402 });
  });

  test('refuses a workspace whose account balance is zero', async () => {
    const { userId, workspaceId } = await seedAuthenticatedUser();
    await seedCreditAccount({ userId });

    await expect(assertCanSpend({ workspaceId })).rejects.toBeInstanceOf(OutOfCreditsException);
  });

  test('allows a workspace whose account has a positive balance, pricing unknown', async () => {
    const { userId, workspaceId } = await seedAuthenticatedUser();
    await seedCreditAccount({ userId, balanceMicroCredits: 5_000_000n });

    // The enqueue-time case, before any model is resolved.
    const spendState = await assertCanSpend({ workspaceId });

    expect(spendState?.allowed).toBe(true);
    expect(spendState?.balanceMicroCredits).toBe(5_000_000n);
  });

  // Regression: the gate didn't check model pricing.
  describe('pricing gate (review finding 1)', () => {
    test('refuses a model with a non-token pricing kind, even with a positive balance', async () => {
      const { userId, workspaceId } = await seedAuthenticatedUser();
      await seedCreditAccount({ userId, balanceMicroCredits: 5_000_000n });

      const promise = assertCanSpend({
        workspaceId,
        pricing: { kind: 'image', nanoUsdPerImage: 100 },
      });

      // A configuration problem (500), not out of credits (402).
      await expect(promise).rejects.toBeInstanceOf(InternalServerErrorException);
      await expect(promise).rejects.not.toBeInstanceOf(OutOfCreditsException);
    });

    test('refuses pricing: null (an unpriced model), even with a positive balance', async () => {
      const { userId, workspaceId } = await seedAuthenticatedUser();
      await seedCreditAccount({ userId, balanceMicroCredits: 5_000_000n });

      await expect(assertCanSpend({ workspaceId, pricing: null })).rejects.toBeInstanceOf(
        InternalServerErrorException,
      );
    });

    test('allows a token-priced model with a positive balance', async () => {
      const { userId, workspaceId } = await seedAuthenticatedUser();
      await seedCreditAccount({ userId, balanceMicroCredits: 5_000_000n });
      const { pricing } = await seedTokenPricedAiModel();

      const spendState = await assertCanSpend({ workspaceId, pricing });

      expect(spendState?.allowed).toBe(true);
    });
  });
});
