import { describe, expect, it } from 'vitest';
import {
  RECONNECT_BASE_DELAY_MS,
  RECONNECT_MAX_DELAY_MS,
  reconnectDelayMs,
} from '~/composables/websocket-reconnect';

describe('reconnectDelayMs', () => {
  it('stays within the upper half of the exponential window', () => {
    for (const [attempt, ceiling] of [
      [1, 1_000],
      [2, 2_000],
      [3, 4_000],
      [5, 16_000],
    ] as const) {
      expect(reconnectDelayMs(attempt, () => 0)).toBe(ceiling / 2);
      expect(reconnectDelayMs(attempt, () => 1)).toBe(ceiling);
    }
  });

  it('never exceeds the maximum delay', () => {
    expect(reconnectDelayMs(10, () => 1)).toBe(RECONNECT_MAX_DELAY_MS);
    expect(reconnectDelayMs(50, () => 1)).toBe(RECONNECT_MAX_DELAY_MS);
  });

  it('starts at the base delay', () => {
    expect(reconnectDelayMs(1, () => 1)).toBe(RECONNECT_BASE_DELAY_MS);
  });

  it('spreads clients that drop together', () => {
    const delays = new Set(
      Array.from({ length: 20 }, () => reconnectDelayMs(4)),
    );
    expect(delays.size).toBeGreaterThan(1);
  });
});
