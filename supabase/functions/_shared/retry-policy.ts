export type RetryFetch = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
export type RetryDelay = (milliseconds: number) => Promise<void>;

const RETRYABLE_HTTP_STATUSES = new Set([408, 425, 429, 500, 502, 503, 504]);
const defaultDelay: RetryDelay = (milliseconds) =>
  new Promise((resolve) => setTimeout(resolve, milliseconds));

/**
 * Bounded retry for transient model-provider failures.
 * Performs at most two attempts and never retries non-transient HTTP errors.
 */
export async function fetchWithTransientRetry(
  input: RequestInfo | URL,
  init: RequestInit,
  fetcher: RetryFetch = fetch,
  delay: RetryDelay = defaultDelay,
): Promise<Response> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const response = await fetcher(input, init);
      if (!RETRYABLE_HTTP_STATUSES.has(response.status) || attempt === 1) return response;
      try { await response.body?.cancel(); } catch { /* best-effort response cleanup */ }
    } catch (error) {
      lastError = error;
      if (attempt === 1) throw error;
    }
    await delay(500 * (attempt + 1));
  }
  if (lastError) throw lastError;
  throw new Error("MODEL_PROVIDER_RETRY_EXHAUSTED");
}
