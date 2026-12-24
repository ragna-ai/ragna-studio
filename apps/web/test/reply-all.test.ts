import { describe, expect, it } from 'vitest';
import { canReplyAll } from '~/features/email/lib/recipients/reply-all';

const ME = { email: 'me@example.com', name: 'Me' };
const ADA = { email: 'ada@example.com', name: 'Ada' };
const GRACE = { email: 'grace@example.com', name: null };

describe('canReplyAll', () => {
  it('offers it for another person in To', () => {
    const message = { from: ADA, to: [ME, GRACE], cc: [] };

    expect(canReplyAll(message, ME.email)).toBe(true);
  });

  it('offers it for another person in Cc', () => {
    const message = { from: ADA, to: [ME], cc: [GRACE] };

    expect(canReplyAll(message, ME.email)).toBe(true);
  });

  it('does not count the sender and the user, whatever their case', () => {
    const message = {
      from: ADA,
      to: [{ email: 'ME@Example.com', name: null }],
      cc: [{ email: 'Ada@example.com', name: null }],
    };

    expect(canReplyAll(message, ME.email)).toBe(false);
  });

  it("offers it for the user's own message to two people", () => {
    const message = { from: ME, to: [ADA], cc: [GRACE] };

    expect(canReplyAll(message, ME.email)).toBe(true);
  });

  it("does not offer it for the user's own message to one person", () => {
    const message = { from: ME, to: [ADA, ME], cc: [ADA] };

    expect(canReplyAll(message, ME.email)).toBe(false);
  });
});
