interface ErrorDetails {
  code?: unknown;
  message?: unknown;
  status?: unknown;
}

const TRANSIENT_ERROR_CODES: unknown[] = ['ECONNRESET', 'ETIMEDOUT', 'ENOTFOUND'];

function isTransientError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) {
    return false;
  }
  const { code, message, status }: ErrorDetails = error;
  const isTimeout = typeof message === 'string' && message.includes('timeout');
  return TRANSIENT_ERROR_CODES.includes(code) || isTimeout || Number(status) >= 500;
}

export function retryExpoBackoff<T>(
  fn: () => Promise<T>,
  maxRetries = 3,
  initialDelay = 1000,
  maxDelay = 30000,
  shouldRetry: (error: unknown) => boolean = isTransientError,
): Promise<T> {
  let attempt = 0;

  const executeWithBackoff = async (): Promise<T> => {
    try {
      return await fn();
    } catch (error) {
      if (attempt >= maxRetries || !shouldRetry(error)) {
        throw error;
      }

      attempt++;
      const delay = Math.min(initialDelay * 2 ** (attempt - 1), maxDelay);

      await new Promise((resolve) => setTimeout(resolve, delay));
      return executeWithBackoff();
    }
  };

  return executeWithBackoff();
}
