import { describe, expect, it } from 'vitest';
import {
  collectParticipantNames,
  toNamedParticipants,
} from '~/features/email/lib/recipients/participant-names';

const NAMES = collectParticipantNames([
  { email: 'Petra@Example.com', name: 'Petra Schäfer' },
  { email: 'ben@example.com', name: null },
]);

describe('toNamedParticipants', () => {
  it('keeps the known name of an address, whatever its case', () => {
    expect(toNamedParticipants(['petra@example.com'], NAMES)).toEqual([
      { email: 'petra@example.com', name: 'Petra Schäfer' },
    ]);
  });

  it('gives an address without a known name none', () => {
    expect(
      toNamedParticipants(['ben@example.com', 'new@example.com'], NAMES),
    ).toEqual([
      { email: 'ben@example.com', name: null },
      { email: 'new@example.com', name: null },
    ]);
  });
});
