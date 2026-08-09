const BASE_DELAY_MS = 10_000;
const MAX_DELAY_MS = 60 * 60 * 1000;
const JITTER_RATIO = 0.2;

/**
 * Delay before retry number `attempt` (1 = first retry): 10s, 20s, 40s ... capped at 1h,
 * with ±20% jitter so a recovering endpoint isn't hit by a synchronized burst.
 */
export function retryDelayMs(attempt: number, random: () => number = Math.random): number {
  const exponential = Math.min(BASE_DELAY_MS * 2 ** Math.max(0, attempt - 1), MAX_DELAY_MS);
  const jitter = exponential * JITTER_RATIO * (random() * 2 - 1);
  return Math.round(exponential + jitter);
}

/** Retry on network errors, timeouts, 408, 429 and 5xx. 410 Gone means "stop sending". */
export function isRetryable(statusCode: number | null): boolean {
  if (statusCode === null) return true;
  if (statusCode === 410) return false;
  return statusCode === 408 || statusCode === 429 || statusCode >= 500;
}
