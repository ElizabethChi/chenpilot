import { describe, it, expect, jest, beforeEach, afterEach } from '@jest/globals';
import { SafeBackendClient } from '../../packages/bot/src/commands/services/BackendClient';

function jsonResponse(body: unknown, ok = true, status = 200) {
  return {
    ok,
    status,
    statusText: ok ? 'OK' : 'Error',
    json: async () => body,
  };
}

describe('SafeBackendClient bounded retries for transient backend failures (#1315)', () => {
  let originalFetch: typeof global.fetch;

  beforeEach(() => {
    originalFetch = global.fetch;
    global.fetch = jest.fn() as unknown as typeof global.fetch;
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('retries a transient failure (HTTP 5xx) and succeeds within bounded attempts', async () => {
    const client = new SafeBackendClient('http://backend', {
      retryConfig: { maxAttempts: 3, initialDelayMs: 1, maxDelayMs: 2, backoffMultiplier: 1 },
    });

    (global.fetch as jest.Mock)
      .mockResolvedValueOnce(jsonResponse(null, false, 503))
      .mockResolvedValueOnce(jsonResponse({ ok: true }, true, 200));

    const result = await client.executeCommand('ping', {}, 'user-1');

    expect(result).toEqual({ ok: true });
    expect(global.fetch).toHaveBeenCalledTimes(2);
  });

  it('uses a stable idempotency key across every retry attempt for one call', async () => {
    const client = new SafeBackendClient('http://backend', {
      retryConfig: { maxAttempts: 3, initialDelayMs: 1, maxDelayMs: 2, backoffMultiplier: 1 },
    });

    (global.fetch as jest.Mock)
      .mockResolvedValueOnce(jsonResponse(null, false, 503))
      .mockResolvedValueOnce(jsonResponse(null, false, 503))
      .mockResolvedValueOnce(jsonResponse({ ok: true }, true, 200));

    await client.executeCommand('swap', { amount: 1 }, 'user-1');

    const calls = (global.fetch as jest.Mock).mock.calls;
    expect(calls).toHaveLength(3);
    const keys = calls.map(
      (call) => (call[1] as RequestInit).headers as Record<string, string>
    ).map((headers) => headers['X-Idempotency-Key']);

    expect(keys[0]).toBeTruthy();
    expect(keys[1]).toBe(keys[0]);
    expect(keys[2]).toBe(keys[0]);
  });

  it('uses a different idempotency key for two separate executeCommand calls', async () => {
    const client = new SafeBackendClient('http://backend');
    (global.fetch as jest.Mock).mockResolvedValue(jsonResponse({ ok: true }, true, 200));

    await client.executeCommand('ping', {}, 'user-1');
    await client.executeCommand('ping', {}, 'user-1');

    const calls = (global.fetch as jest.Mock).mock.calls;
    const key1 = (calls[0][1] as RequestInit & { headers: Record<string, string> }).headers['X-Idempotency-Key'];
    const key2 = (calls[1][1] as RequestInit & { headers: Record<string, string> }).headers['X-Idempotency-Key'];
    expect(key1).not.toBe(key2);
  });

  it('does not retry a permanent failure (HTTP 4xx) and fails after a single attempt', async () => {
    const client = new SafeBackendClient('http://backend', {
      retryConfig: { maxAttempts: 3, initialDelayMs: 1, maxDelayMs: 2, backoffMultiplier: 1 },
    });

    (global.fetch as jest.Mock).mockResolvedValue(jsonResponse(null, false, 400));

    await expect(client.executeCommand('ping', {}, 'user-1')).rejects.toMatchObject({
      code: 'BACKEND_ERROR',
    });
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it('exhausts all bounded retry attempts on a persistent transient failure, without exceeding maxAttempts', async () => {
    const client = new SafeBackendClient('http://backend', {
      retryConfig: { maxAttempts: 3, initialDelayMs: 1, maxDelayMs: 2, backoffMultiplier: 1 },
    });

    (global.fetch as jest.Mock).mockResolvedValue(jsonResponse(null, false, 503));

    await expect(client.executeCommand('ping', {}, 'user-1')).rejects.toMatchObject({
      code: 'BACKEND_ERROR',
      details: expect.objectContaining({ attempts: 3 }),
    });
    expect(global.fetch).toHaveBeenCalledTimes(3);
  });

  it('cancels via AbortSignal before a retry attempt without duplicating the already-sent request', async () => {
    const client = new SafeBackendClient('http://backend', {
      retryConfig: { maxAttempts: 3, initialDelayMs: 50, maxDelayMs: 100, backoffMultiplier: 1 },
    });

    const controller = new AbortController();
    (global.fetch as jest.Mock).mockImplementationOnce(async () => {
      // Cancel while the first attempt's backoff delay would be running.
      controller.abort();
      return jsonResponse(null, false, 503);
    });

    await expect(
      client.executeCommand('ping', {}, 'user-1', controller.signal)
    ).rejects.toMatchObject({
      details: expect.objectContaining({ cancelled: true }),
    });

    // Only the one request before cancellation was sent — no duplicate retry fired.
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it('rejects immediately without calling fetch when the signal is already aborted', async () => {
    const client = new SafeBackendClient('http://backend');
    const controller = new AbortController();
    controller.abort();

    await expect(
      client.executeCommand('ping', {}, 'user-1', controller.signal)
    ).rejects.toMatchObject({
      details: expect.objectContaining({ cancelled: true }),
    });
    expect(global.fetch).not.toHaveBeenCalled();
  });
});
