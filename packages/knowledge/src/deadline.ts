/** Longest engine work on one file, AI SDK retries included. */
export const KNOWLEDGE_INGEST_TIMEOUT_MS = 10 * 60_000;

/** Aborts when the caller's signal does or the time is up. */
export function withDeadline(
  signal?: AbortSignal,
  timeoutMs: number = KNOWLEDGE_INGEST_TIMEOUT_MS,
): AbortSignal {
  const deadline = AbortSignal.timeout(timeoutMs);
  return signal ? AbortSignal.any([signal, deadline]) : deadline;
}
