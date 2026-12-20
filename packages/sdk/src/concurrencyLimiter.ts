/**
 * Configurable concurrency budget for shared SDK clients (#1233).
 *
 * `RateLimiter` (rateLimiter.ts) bounds *throughput* (requests per second).
 * This bounds *parallelism*: how many requests a shared client may have in
 * flight at once, independent of how fast they're issued. A client shared
 * across a batch job, for instance, can otherwise fire hundreds of requests
 * at once, overwhelming the provider or exhausting local sockets/memory even
 * while staying under a requests-per-second cap.
 *
 * A simple counting semaphore with a FIFO wait queue: no external
 * dependency, and behavior (strict FIFO, no starvation, exact slot
 * accounting) is fully specified by this file rather than a library's.
 */

import { createAbortError, throwIfAborted } from "./abort";
import type { AbortSignalLike } from "./types";

export interface ConcurrencyLimiterOptions {
  /** Maximum number of operations allowed to run at once. Must be >= 1. */
  maxConcurrent: number;
}

interface QueueEntry {
  grant: () => void;
  /** Removes this entry from the queue without granting it a slot. */
  cancel: () => void;
}

/**
 * A counting semaphore: `run` holds up to `maxConcurrent` callers executing
 * at once; anyone over that waits in FIFO order for a slot to free up.
 */
export class ConcurrencyLimiter {
  private readonly maxConcurrent: number;
  private active = 0;
  private readonly queue: QueueEntry[] = [];

  constructor(options: ConcurrencyLimiterOptions) {
    if (!Number.isInteger(options.maxConcurrent) || options.maxConcurrent < 1) {
      throw new Error(
        `maxConcurrent must be an integer >= 1, got ${options.maxConcurrent}`
      );
    }
    this.maxConcurrent = options.maxConcurrent;
  }

  /** Operations currently executing (holding a slot). */
  get activeCount(): number {
    return this.active;
  }

  /** Operations waiting for a free slot. */
  get queuedCount(): number {
    return this.queue.length;
  }

  /**
   * Runs `fn` once a slot is available, releasing the slot when `fn`
   * settles (success or failure) so the next queued caller can proceed.
   *
   * If `signal` aborts while still queued, the wait rejects immediately and
   * the caller never occupies a slot -- an abandoned request does not sit on
   * the budget. Aborting after `fn` has already started does not cancel
   * `fn` itself; it is on `fn` to honor `signal` for its own cancellation.
   * This mirrors `abortableWait`'s own documented split of responsibility
   * elsewhere in the SDK.
   */
  async run<T>(fn: () => Promise<T>, signal?: AbortSignalLike): Promise<T> {
    throwIfAborted(signal);
    await this.acquire(signal);
    try {
      return await fn();
    } finally {
      this.release();
    }
  }

  private acquire(signal?: AbortSignalLike): Promise<void> {
    if (this.active < this.maxConcurrent) {
      this.active++;
      return Promise.resolve();
    }

    return new Promise<void>((resolve, reject) => {
      let settled = false;

      const entry: QueueEntry = {
        grant: () => {
          if (settled) return;
          settled = true;
          cleanup();
          resolve();
        },
        cancel: () => {
          if (settled) return;
          settled = true;
          cleanup();
          const index = this.queue.indexOf(entry);
          if (index !== -1) this.queue.splice(index, 1);
          reject(createAbortError());
        },
      };

      const onAbort = () => entry.cancel();
      const cleanup = () => signal?.removeEventListener?.("abort", onAbort);

      if (signal?.aborted) {
        entry.cancel();
        return;
      }
      signal?.addEventListener?.("abort", onAbort, { once: true });

      this.queue.push(entry);
    });
  }

  private release(): void {
    const next = this.queue.shift();
    if (next) {
      next.grant();
    } else {
      this.active--;
    }
  }
}

export function createConcurrencyLimiter(
  options: ConcurrencyLimiterOptions
): ConcurrencyLimiter {
  return new ConcurrencyLimiter(options);
}
