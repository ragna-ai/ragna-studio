export const RECONNECT_BASE_DELAY_MS = 1_000;
export const RECONNECT_MAX_DELAY_MS = 30_000;
export const FAILED_ATTEMPTS_BEFORE_SESSION_CHECK = 3;

/**
 * Delay before reconnect attempt `attempt` (1 for the first retry):
 * exponential from 1s up to 30s, spread over the upper half of the window so
 * clients that dropped together don't reconnect together.
 */
export function reconnectDelayMs(
  attempt: number,
  random: () => number = Math.random,
): number {
  const ceiling = Math.min(
    RECONNECT_MAX_DELAY_MS,
    RECONNECT_BASE_DELAY_MS * 2 ** (attempt - 1),
  );
  return Math.round(ceiling / 2 + (random() * ceiling) / 2);
}
