import { describe, expect, it } from 'vitest';
import { findAutoDraftSenderProblem } from '~/features/email/lib/recipients/auto-draft-sender-address';

const ada = 'ada@example.test';

describe('findAutoDraftSenderProblem', () => {
  it.each([ada, `  ${ada}  `])('takes %j', (address) => {
    expect(findAutoDraftSenderProblem(address, [])).toBeNull();
  });

  it.each(['', '   ', 'ada', 'ada@example', 'ada @example.test'])(
    'refuses %j as no full address',
    (address) => {
      expect(findAutoDraftSenderProblem(address, [])).toBe('invalid');
    },
  );

  it('finds a listed address whatever its capitals and outer spaces', () => {
    const problem = findAutoDraftSenderProblem(' ADA@Example.test ', [ada]);

    expect(problem).toBe('duplicate');
  });
});
