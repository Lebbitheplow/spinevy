export type Fetcher = typeof fetch;

/** A failure in a service we depend on; the message is safe to show to the user. */
export class UpstreamError extends Error {
  readonly status: number;
  constructor(message: string, status = 502) { super(message); this.status = status; }
}

export async function getJson(
  fetcher: Fetcher, service: string, url: string, init: RequestInit = {}, timeoutMs = 10_000,
): Promise<{ status: number; body: unknown }> {
  let res: Response;
  try {
    res = await fetcher(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  } catch (cause) {
    const timedOut = cause instanceof Error && cause.name === 'TimeoutError';
    throw new UpstreamError(timedOut ? `${service} took too long to answer.` : `Could not reach ${service}.`);
  }
  if (res.status === 429) throw new UpstreamError(`${service} daily or rate limit reached. Try again later.`, 429);
  if (res.status >= 500) throw new UpstreamError(`${service} is having trouble (${res.status}).`);
  try {
    return { status: res.status, body: await res.json() };
  } catch {
    if (res.status === 404) return { status: 404, body: null };
    throw new UpstreamError(`${service} sent back something unreadable (${res.status}).`);
  }
}
